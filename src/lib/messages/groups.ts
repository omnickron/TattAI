/**
 * Contact groups and recipients for broadcasts and automations (decisions of 18.12.2026).
 * Worker-safe: no auth imports.
 */
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

const DAY = 24 * 3600_000;

/** Filter of an automatic group. All set conditions must match. */
export const groupFilterSchema = z.object({
  customersOnly: z.boolean().optional(),
  moreTattoos: z.array(z.enum(["YES", "MAYBE", "NO"])).optional(),
  // Part of the style set on the Kundenkarte (case-insensitive)
  style: z.string().trim().max(100).optional(),
  // Had a tattoo session with this tattooer that the customer came to
  tattooerId: z.string().optional(),
  // Has an inquiry in this campaign
  campaignId: z.string().optional(),
  // Last tattoo session at least this many days ago and none planned since
  lastSessionDaysMin: z.number().int().min(1).max(3650).optional(),
});
export type GroupFilter = z.infer<typeof groupFilterSchema>;

export function parseGroupFilter(value: unknown): GroupFilter | null {
  if (value == null) return null;
  const parsed = groupFilterSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

const attendedSession = { attendance: "ATTENDED", cancelled: false } as const;

/** Customers: contacts who came to at least one tattoo session. */
export const customerWhere: Prisma.ContactWhereInput = {
  leads: {
    some: { isTest: false, consultations: { some: { tattooBookings: { some: attendedSession } } } },
  },
};

/** Contacts that can get a WhatsApp message (number known, nobody opted out). */
export const reachableWhere: Prisma.ContactWhereInput = {
  phoneE164: { not: null },
  leads: { none: { whatsappOptOut: true } },
};

export function filterWhere(f: GroupFilter, now = new Date()): Prisma.ContactWhereInput {
  const and: Prisma.ContactWhereInput[] = [];
  if (f.customersOnly) and.push(customerWhere);
  if (f.moreTattoos?.length) and.push({ moreTattoos: { in: f.moreTattoos } });
  if (f.style) and.push({ style: { contains: f.style, mode: "insensitive" } });
  if (f.tattooerId)
    and.push({
      leads: {
        some: {
          consultations: {
            some: { tattooBookings: { some: attendedSession }, tattooerId: f.tattooerId },
          },
        },
      },
    });
  if (f.campaignId) and.push({ leads: { some: { campaignId: f.campaignId } } });
  if (f.lastSessionDaysMin) {
    const cutoff = new Date(now.getTime() - f.lastSessionDaysMin * DAY);
    and.push(customerWhere, {
      leads: {
        none: {
          consultations: {
            some: { tattooBookings: { some: { cancelled: false, date: { gt: cutoff } } } },
          },
        },
      },
    });
  }
  return { AND: and };
}

/** Contacts of a group: hand-picked members or everyone matching the filter. */
export function groupWhere(
  group: { id: string; filter: Prisma.JsonValue | null },
  now = new Date(),
): Prisma.ContactWhereInput {
  const filter = parseGroupFilter(group.filter);
  return filter ? filterWhere(filter, now) : { groups: { some: { groupId: group.id } } };
}

/** Short German description of a filter (for lists). */
export function describeFilter(
  f: GroupFilter,
  names: { tattooers: Map<string, string>; campaigns: Map<string, string> },
): string {
  const parts: string[] = [];
  if (f.customersOnly) parts.push("Kunden");
  if (f.moreTattoos?.length) {
    const l = { YES: "will mehr", MAYBE: "vielleicht", NO: "eher nicht" } as const;
    parts.push(`Weitere Tattoos: ${f.moreTattoos.map((v) => l[v]).join(", ")}`);
  }
  if (f.style) parts.push(`Stil enthält „${f.style}“`);
  if (f.tattooerId) parts.push(`Tattoo bei ${names.tattooers.get(f.tattooerId) ?? "?"}`);
  if (f.campaignId) parts.push(`Kampagne ${names.campaigns.get(f.campaignId) ?? "?"}`);
  if (f.lastSessionDaysMin) parts.push(`letztes Tattoo vor ≥ ${f.lastSessionDaysMin} Tagen`);
  return parts.length ? parts.join(" · ") : "alle Kontakte";
}

/** The inquiry whose chat a message to the contact goes to: the newest one with a valid number. */
export async function chatLeadFor(prisma: PrismaClient, contactId: string) {
  return prisma.lead.findFirst({
    where: { contactId, isTest: false, phoneValid: true, phoneE164: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
}

/** Recipients of a broadcast: reachable customers in the group (or all customers). */
export async function broadcastRecipients(
  prisma: PrismaClient,
  groupId: string | null,
  now = new Date(),
) {
  const group = groupId ? await prisma.contactGroup.findUnique({ where: { id: groupId } }) : null;
  if (groupId && !group) return [];
  return prisma.contact.findMany({
    where: { AND: [customerWhere, reachableWhere, ...(group ? [groupWhere(group, now)] : [])] },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

/** Whether a contact is (still) a reachable customer in the group. */
export async function isRecipient(
  prisma: PrismaClient,
  contactId: string,
  groupId: string | null,
  now = new Date(),
) {
  const group = groupId ? await prisma.contactGroup.findUnique({ where: { id: groupId } }) : null;
  if (groupId && !group) return false;
  const n = await prisma.contact.count({
    where: {
      AND: [
        { id: contactId },
        customerWhere,
        reachableWhere,
        ...(group ? [groupWhere(group, now)] : []),
      ],
    },
  });
  return n > 0;
}
