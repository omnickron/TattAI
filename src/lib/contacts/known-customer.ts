/**
 * Inquiries of people who are already in the system (decisions of 19.12.2026).
 * - A person who already had an appointment (consultation or tattoo) and fills in another
 *   form is not contacted automatically: no opening messages, bot paused, and the responsible
 *   tattooer (otherwise the admins) is notified to clarify it by hand.
 * - A person who only inquired before (also after an opt-out) is treated as new; the older
 *   inquiry's pending opening messages and follow-ups stop so nothing is sent twice.
 * Worker-safe: no auth imports.
 */
import type { PrismaClient } from "@/generated/prisma/client";

/** Tattooer responsible for a known customer, or null (then the admins are). */
async function responsibleTattooer(prisma: PrismaClient, contactId: string, now: Date) {
  const active = { user: { active: true } };
  const upcoming = await prisma.consultation.findFirst({
    where: {
      lead: { contactId },
      status: "SCHEDULED",
      endsAt: { gt: now },
      tattooer: active,
    },
    orderBy: { startsAt: "asc" },
    select: { tattooerId: true },
  });
  if (upcoming) return upcoming.tattooerId;
  const contact = await prisma.contact.findUnique({
    where: { id: contactId },
    select: { favoriteTattooer: { select: { id: true, user: { select: { active: true } } } } },
  });
  if (contact?.favoriteTattooer?.user.active) return contact.favoriteTattooer.id;
  const last = await prisma.consultation.findFirst({
    where: { lead: { contactId }, tattooer: active },
    orderBy: { startsAt: "desc" },
    select: { tattooerId: true },
  });
  return last?.tattooerId ?? null;
}

/**
 * Before a new form inquiry is created: is the person a known customer (had an appointment)?
 * Returns the fields for the new lead.
 */
export async function knownCustomerFields(
  prisma: PrismaClient,
  contactId: string | null,
  now = new Date(),
) {
  if (!contactId) return null;
  const had = await prisma.consultation.count({
    where: { lead: { contactId, isTest: false } },
  });
  if (!had) return null;
  return {
    knownCustomerAt: now,
    assignedTattooerId: await responsibleTattooer(prisma, contactId, now),
    botEnabled: false,
    botDisabledAt: now,
    botDisabledReason: "KNOWN_CUSTOMER",
    botDisabledById: null,
  };
}

/** Older inquiries of the person stop their automatic opening messages and follow-ups. */
export async function stopOlderOpenings(prisma: PrismaClient, leadId: string) {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { contactId: true, createdAt: true },
  });
  if (!lead?.contactId) return 0;
  const { count } = await prisma.outboundMessage.updateMany({
    where: {
      status: "QUEUED",
      kind: { in: ["FIRST_CONTACT", "INTRO_MESSAGE", "FOLLOW_UP"] },
      lead: { contactId: lead.contactId, id: { not: leadId }, createdAt: { lte: lead.createdAt } },
    },
    data: { status: "CANCELLED" },
  });
  return count;
}
