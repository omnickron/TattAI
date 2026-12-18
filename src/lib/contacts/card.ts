/** Data of the Kundenkarte (contact with all inquiries, appointments and revenue). */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { leadScope, type ScopeUser } from "@/lib/auth/scope";
import { sessionRevenueCents } from "@/lib/outcomes/session-revenue";
import { styleSuggestion } from "./contacts";

/**
 * Everything the Kundenkarte shows. Tattooers only see the inquiries they may see (their own
 * consultations), so revenue and appointments are limited to those as well.
 */
export async function loadCustomerCard(prisma: PrismaClient, user: ScopeUser, contactId: string) {
  const contact = await prisma.contact.findUnique({
    where: { id: contactId },
    include: {
      favoriteTattooer: { select: { id: true, user: { select: { name: true } } } },
      photos: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!contact) return null;
  const leadWhere: Prisma.LeadWhereInput = { AND: [leadScope(user), { contactId }] };
  const leads = await prisma.lead.findMany({
    where: leadWhere,
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      status: true,
      source: true,
      metaPlatform: true,
      createdAt: true,
      tattooSummary: true,
      campaign: { select: { id: true, name: true, kind: true } },
      attachments: {
        where: { status: "STORED", mimeType: { startsWith: "image/" } },
        select: { id: true, caption: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
      consultations: {
        where: user.role === "ADMIN" ? {} : { tattooerId: user.tattooerProfile?.id ?? "-" },
        orderBy: { startsAt: "desc" },
        select: {
          id: true,
          leadId: true,
          startsAt: true,
          status: true,
          walkIn: true,
          tattooBooked: true,
          tattooerId: true,
          tattooer: { select: { user: { select: { name: true } } } },
          tattooBookings: {
            orderBy: { date: "desc" },
            select: {
              id: true,
              sessionNumber: true,
              date: true,
              startsAt: true,
              amountCents: true,
              depositCents: true,
              finalAmountCents: true,
              attendance: true,
              cancelled: true,
              depositKept: true,
            },
          },
        },
      },
    },
  });
  if (!leads.length) return null;

  const consultations = leads.flatMap((l) => l.consultations);
  const sessions = consultations.flatMap((c) =>
    c.tattooBookings.map((s) => ({
      ...s,
      leadId: c.leadId,
      tattooerId: c.tattooerId,
      tattooer: c.tattooer.user.name,
    })),
  );
  const revenueCents = sessions.reduce((sum, s) => sum + (sessionRevenueCents(s) ?? 0), 0);

  // Favourite: set by hand, else most sessions the customer came to, else most consultations
  const tally = new Map<string, { name: string; sessions: number; consultations: number }>();
  for (const c of consultations) {
    const t = tally.get(c.tattooerId) ?? {
      name: c.tattooer.user.name,
      sessions: 0,
      consultations: 0,
    };
    if (!c.walkIn && c.status === "HELD") t.consultations++;
    t.sessions += c.tattooBookings.filter((s) => s.attendance === "ATTENDED").length;
    tally.set(c.tattooerId, t);
  }
  const ranked = [...tally.entries()]
    .filter(([, t]) => t.sessions + t.consultations > 0)
    .sort((a, b) => b[1].sessions - a[1].sessions || b[1].consultations - a[1].consultations);
  const favorite = contact.favoriteTattooer
    ? { id: contact.favoriteTattooer.id, name: contact.favoriteTattooer.user.name, manual: true }
    : ranked[0]
      ? { id: ranked[0][0], name: ranked[0][1].name, manual: false }
      : null;

  const first = leads[0];
  return {
    contact,
    leads,
    consultations,
    sessions,
    revenueCents,
    favorite,
    styleSuggestion: styleSuggestion([...leads].reverse().map((l) => l.tattooSummary)),
    origin: {
      campaign: first.campaign.name,
      source: first.source,
      platform: first.metaPlatform,
      at: first.createdAt,
    },
    photos: [
      ...contact.photos.map((p) => ({
        id: p.id,
        src: `/api/contact-photos/${p.id}`,
        caption: p.caption,
        at: p.createdAt,
        own: true,
      })),
      ...leads.flatMap((l) =>
        l.attachments.map((a) => ({
          id: a.id,
          src: `/api/attachments/${a.id}`,
          caption: a.caption,
          at: a.createdAt,
          own: false,
        })),
      ),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()),
  };
}

export type CustomerCard = NonNullable<Awaited<ReturnType<typeof loadCustomerCard>>>;

/** Contacts a user may see: those with at least one inquiry the user may see. */
export function contactScope(user: ScopeUser): Prisma.ContactWhereInput {
  return { leads: { some: leadScope(user) } };
}
