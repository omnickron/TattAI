/**
 * Broadcasts and automations: queue template messages to customers. The WhatsApp dispatcher
 * sends them like other bulk messages (send times, daily limit, gaps between messages).
 * Worker-safe: no auth imports.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { broadcastRecipients, chatLeadFor, isRecipient } from "./groups";

const DAY = 24 * 3600_000;
/** Automations still go out this long after they were due (e.g. worker was down). */
const AUTOMATION_MAX_LATE_MS = 7 * DAY;

export const AUTOMATION_TRIGGER_LABELS = {
  AFTER_SESSION: "Tage nach jedem Tattoo-Termin",
  SINCE_LAST_SESSION: "Tage nach dem letzten Tattoo (wenn kein neues gebucht ist)",
} as const;

export class BroadcastError extends Error {}

/** Creates a broadcast and queues one message per recipient. Returns the broadcast. */
export async function queueBroadcast(
  prisma: PrismaClient,
  input: { name: string; groupId: string | null; templateId: string; createdById?: string | null },
  now = new Date(),
) {
  const template = await prisma.whatsAppTemplate.findUnique({ where: { id: input.templateId } });
  if (!template || template.purpose !== "BROADCAST")
    throw new BroadcastError("Bitte einen Text der Art „Broadcast & Automation“ wählen.");
  if (!template.approvedName)
    throw new BroadcastError("Der Text ist noch nicht von Meta genehmigt.");
  const contacts = await broadcastRecipients(prisma, input.groupId, now);
  if (contacts.length === 0)
    throw new BroadcastError("Keine Empfänger – die Gruppe enthält keine Kunden.");

  const broadcast = await prisma.broadcast.create({
    data: {
      name: input.name,
      groupId: input.groupId,
      templateId: template.id,
      createdById: input.createdById ?? null,
    },
  });
  const rows = [];
  for (const c of contacts) {
    const lead = await chatLeadFor(prisma, c.id);
    if (!lead) continue;
    rows.push({
      leadId: lead.id,
      kind: "BROADCAST" as const,
      broadcastId: broadcast.id,
      dedupeKey: `broadcast:${broadcast.id}:${c.id}`,
      templateId: template.id,
      notBefore: now,
    });
  }
  await prisma.outboundMessage.createMany({ data: rows, skipDuplicates: true });
  return prisma.broadcast.update({
    where: { id: broadcast.id },
    data: { recipientCount: rows.length },
  });
}

/** Stops a broadcast: messages not sent yet are cancelled. */
export async function cancelBroadcast(prisma: PrismaClient, id: string, now = new Date()) {
  await prisma.$transaction([
    prisma.broadcast.update({ where: { id }, data: { cancelledAt: now } }),
    prisma.outboundMessage.updateMany({
      where: { broadcastId: id, status: "QUEUED" },
      data: { status: "CANCELLED" },
    }),
  ]);
}

/** Local time of a session (its slot, or the day). */
const sessionTime = (s: { startsAt: Date | null; date: Date }) => s.startsAt ?? s.date;

/** No later tattoo session (planned or done) of the contact. */
async function isLatestSession(
  prisma: PrismaClient,
  contactId: string,
  session: { id: string; date: Date },
) {
  const later = await prisma.tattooBooking.count({
    where: {
      id: { not: session.id },
      cancelled: false,
      date: { gt: session.date },
      consultation: { lead: { contactId } },
    },
  });
  return later === 0;
}

/** Queues due automation messages (idempotent per automation and session). */
export async function planAutomations(prisma: PrismaClient, now = new Date()) {
  const automations = await prisma.automation.findMany({
    where: { active: true, template: { approvedName: { not: null } } },
  });
  let planned = 0;
  for (const a of automations) {
    const offset = a.daysAfter * DAY;
    // Sessions whose message is due now (± one day slack for sessions without a time)
    const sessions = await prisma.tattooBooking.findMany({
      where: {
        attendance: "ATTENDED",
        cancelled: false,
        date: {
          gte: new Date(now.getTime() - offset - AUTOMATION_MAX_LATE_MS - DAY),
          lte: new Date(now.getTime() - offset + DAY),
        },
        consultation: { lead: { isTest: false, contactId: { not: null } } },
      },
      select: {
        id: true,
        date: true,
        startsAt: true,
        consultationId: true,
        consultation: { select: { lead: { select: { contactId: true } } } },
      },
    });
    const existing = new Set(
      (
        await prisma.outboundMessage.findMany({
          where: { automationId: a.id, dedupeKey: { in: sessions.map((s) => key(a.id, s.id)) } },
          select: { dedupeKey: true },
        })
      ).map((o) => o.dedupeKey),
    );
    for (const s of sessions) {
      if (existing.has(key(a.id, s.id))) continue;
      const due = new Date(sessionTime(s).getTime() + offset);
      if (due > now || due.getTime() < now.getTime() - AUTOMATION_MAX_LATE_MS) continue;
      const contactId = s.consultation.lead.contactId!;
      if (a.trigger === "SINCE_LAST_SESSION" && !(await isLatestSession(prisma, contactId, s)))
        continue;
      if (!(await isRecipient(prisma, contactId, a.groupId, now))) continue;
      const lead = await chatLeadFor(prisma, contactId);
      if (!lead) continue;
      const { count } = await prisma.outboundMessage.createMany({
        data: [
          {
            leadId: lead.id,
            consultationId: s.consultationId,
            kind: "AUTOMATION",
            automationId: a.id,
            dedupeKey: key(a.id, s.id),
            templateId: a.templateId,
            notBefore: due,
          },
        ],
        skipDuplicates: true,
      });
      planned += count;
    }
  }
  return planned;
}

const key = (automationId: string, sessionId: string) => `automation:${automationId}:${sessionId}`;

/** Re-check right before sending (called by the dispatcher). */
export async function messageStillWanted(
  prisma: PrismaClient,
  o: {
    kind: string;
    leadId: string;
    dedupeKey: string;
    broadcastId?: string | null;
    automationId?: string | null;
  },
  now = new Date(),
): Promise<boolean> {
  const lead = await prisma.lead.findUnique({
    where: { id: o.leadId },
    select: { contactId: true },
  });
  if (!lead?.contactId) return false;
  if (o.kind === "BROADCAST") {
    if (!o.broadcastId) return false;
    const b = await prisma.broadcast.findUnique({ where: { id: o.broadcastId } });
    if (!b || b.cancelledAt) return false;
    return isRecipient(prisma, lead.contactId, b.groupId, now);
  }
  if (!o.automationId) return false;
  const a = await prisma.automation.findUnique({ where: { id: o.automationId } });
  if (!a?.active) return false;
  const sessionId = o.dedupeKey.split(":")[2];
  const s = await prisma.tattooBooking.findUnique({
    where: { id: sessionId },
    select: { id: true, date: true, attendance: true, cancelled: true },
  });
  if (!s || s.cancelled || s.attendance !== "ATTENDED") return false;
  if (a.trigger === "SINCE_LAST_SESSION" && !(await isLatestSession(prisma, lead.contactId, s)))
    return false;
  return isRecipient(prisma, lead.contactId, a.groupId, now);
}
