/**
 * Contacts (decision of 18.12.2026): one contact per person, every form inquiry is a Lead of
 * the contact in its campaign. Inquiries with the same phone number belong to the same
 * contact; inquiries without a number get a contact of their own.
 */
import type { PrismaClient, TattooInterest } from "@/generated/prisma/client";
import { removeContactIfEmpty } from "./photos";

type Db = Pick<PrismaClient, "contact" | "lead">;

export const TATTOO_INTEREST_LABELS: Record<TattooInterest, string> = {
  YES: "Ja, will mehr",
  MAYBE: "Vielleicht",
  NO: "Eher nicht",
};

function isUniqueViolation(err: unknown) {
  return (err as { code?: string })?.code === "P2002";
}

/** The contact for these details: the one with the same number, otherwise a new one. */
export async function contactIdFor(
  prisma: Pick<PrismaClient, "contact">,
  data: { name: string; phoneE164?: string | null; email?: string | null },
): Promise<string> {
  const phoneE164 = data.phoneE164 || null;
  if (phoneE164) {
    const existing = await prisma.contact.findUnique({ where: { phoneE164 } });
    if (existing) {
      // Fill gaps, never overwrite what someone entered
      if (!existing.email && data.email)
        await prisma.contact.update({ where: { id: existing.id }, data: { email: data.email } });
      return existing.id;
    }
  }
  try {
    const c = await prisma.contact.create({
      data: { name: data.name.slice(0, 200), phoneE164, email: data.email || null },
    });
    return c.id;
  } catch (err) {
    // Created at the same moment by another request
    if (phoneE164 && isUniqueViolation(err)) {
      return (await prisma.contact.findUniqueOrThrow({ where: { phoneE164 } })).id;
    }
    throw err;
  }
}

/** Links one inquiry to the contact of its (possibly changed) phone number. */
export async function relinkLead(prisma: Db, leadId: string) {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { id: true, name: true, phoneE164: true, email: true, contactId: true, isTest: true },
  });
  if (!lead || lead.isTest) return null;
  const old = lead.contactId
    ? await prisma.contact.findUnique({
        where: { id: lead.contactId },
        include: { _count: { select: { leads: true } } },
      })
    : null;
  if (old && (old.phoneE164 ?? null) === (lead.phoneE164 ?? null)) return old.id;
  // The only inquiry of its contact and the new number is free: the contact moves along
  if (old && old._count.leads === 1 && lead.phoneE164) {
    const taken = await prisma.contact.findUnique({ where: { phoneE164: lead.phoneE164 } });
    if (!taken) {
      await prisma.contact.update({ where: { id: old.id }, data: { phoneE164: lead.phoneE164 } });
      return old.id;
    }
  }
  const contactId = await contactIdFor(prisma, lead);
  await prisma.lead.update({ where: { id: lead.id }, data: { contactId } });
  if (old) await removeContactIfEmpty(prisma, old.id);
  return contactId;
}

/** Worker safety net: inquiries created without a contact (e.g. by older code paths). */
export async function linkLeadsWithoutContact(prisma: Db, limit = 200) {
  const leads = await prisma.lead.findMany({
    where: { contactId: null, isTest: false },
    select: { id: true },
    take: limit,
  });
  for (const l of leads) await relinkLead(prisma, l.id);
  return leads.length;
}

/** Style from the tattoo idea the bot or the team saved (newest inquiry first). */
export function styleSuggestion(summaries: unknown[]): string | null {
  for (const s of summaries) {
    if (!s || typeof s !== "object") continue;
    const v = (s as Record<string, unknown>).stil ?? (s as Record<string, unknown>).style;
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/** "@name", "instagram.com/name" or "name" → "name" (null if empty or invalid). */
export function cleanInstagram(input: string): string | null | "invalid" {
  const v = input
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/.*$/, "");
  if (!v) return null;
  return /^[a-z0-9._]{1,30}$/i.test(v) ? v : "invalid";
}
