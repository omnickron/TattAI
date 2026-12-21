/**
 * Call list (admins only): customers worth a personal call, put together by the app and
 * sorted by priority. A customer shows up for one or more reasons; the strongest reason
 * sets the priority. Customers with a booked consultation or tattoo, an opt-out, an
 * invalid number or a recent call ("snoozed") do not show up.
 */
import type { PrismaClient } from "@/generated/prisma/client";

export type CallReason =
  | "ALMOST_BOOKED" // the bot offered times, then the customer went quiet
  | "SAID_LATER" // "ich melde mich" / "muss überlegen" – and did not
  | "HANDOVER" // the bot handed over and nobody marked it as done
  | "CANCELLED" // consultation cancelled or no-show, nothing new booked
  | "WENT_QUIET" // conversation well under way, then silence
  | "UNREACHABLE"; // WhatsApp cannot deliver – a call is the only way

export const CALL_REASONS: Record<CallReason, { label: string; score: number; hint: string }> = {
  ALMOST_BOOKED: {
    label: "Fast gebucht",
    score: 90,
    hint: "Termine wurden angeboten, dann kam nichts mehr.",
  },
  SAID_LATER: {
    label: "Wollte sich melden",
    score: 80,
    hint: "Hat gesagt, er/sie meldet sich – ist nicht passiert.",
  },
  HANDOVER: {
    label: "Übergabe offen",
    score: 75,
    hint: "Der Bot hat übergeben, noch nicht erledigt.",
  },
  CANCELLED: {
    label: "Abgesagt / nicht erschienen",
    score: 70,
    hint: "Beratung abgesagt oder nicht erschienen, kein neuer Termin.",
  },
  WENT_QUIET: {
    label: "Gespräch abgebrochen",
    score: 60,
    hint: "War schon im Gespräch über die Idee, dann Funkstille.",
  },
  UNREACHABLE: {
    label: "Per WhatsApp nicht erreichbar",
    score: 50,
    hint: "WhatsApp-Nachrichten kommen nicht an – nur per Anruf erreichbar.",
  },
};

/** Customer said they would get back (German chat phrases). */
const LATER_PATTERN =
  /(melde? mich|meld mich|melde ich mich|ich überleg|ich ueberleg|muss (noch )?(überlegen|ueberlegen|schauen|gucken|nachdenken)|später|spaeter|nächste woche|naechste woche|gebe? (dir |euch )?bescheid|sag (dir |euch )?bescheid|komme? (darauf |drauf )?zurück)/i;

const DAY = 24 * 3600_000;
/** Only activity of the last weeks counts (older leads are cold). */
export const CALL_LIST_MAX_AGE_DAYS = 45;
/** Hidden after a call: reached / not reached. */
export const SNOOZE_REACHED_DAYS = 30;

export interface CallCandidate {
  status: string;
  lastInboundAt: Date | null;
  botHandoverAt: Date | null;
  botHandoverResolvedAt: Date | null;
  tattooSummary: unknown;
  messages: Array<{
    direction: "INBOUND" | "OUTBOUND";
    body: string | null;
    status: string | null;
    errorCode: number | null;
    sentAt: Date;
  }>;
  botModes: string[]; // modes of the bot turns, newest first
  consultations: Array<{ status: string; startsAt: Date; rescheduled: boolean }>;
}

/** Why this customer should be called (empty: not on the list). Newest data first. */
export function callReasons(c: CallCandidate, now: Date): CallReason[] {
  const reasons: CallReason[] = [];
  const msgs = c.messages; // newest first
  const last = msgs[0];
  const inbound = msgs.filter((m) => m.direction === "INBOUND");
  const lastInbound = inbound[0];
  const quietFor = last ? now.getTime() - last.sentAt.getTime() : 0;
  const customerQuiet = last?.direction === "OUTBOUND" && quietFor >= DAY;
  const upcoming = c.consultations.some((x) => x.status === "SCHEDULED" && x.startsAt > now);
  if (upcoming) return [];

  if (c.botHandoverAt && !c.botHandoverResolvedAt) reasons.push("HANDOVER");

  if (c.status === "IN_CHAT" && customerQuiet && c.botModes.includes("abschluss"))
    reasons.push("ALMOST_BOOKED");

  const saidLater =
    (lastInbound?.body && LATER_PATTERN.test(lastInbound.body)) || c.botModes[0] === "rueckzug";
  if (
    saidLater &&
    lastInbound &&
    now.getTime() - lastInbound.sentAt.getTime() >= 2 * DAY &&
    ["IN_CHAT", "CONSULTATION_DONE", "NO_RESPONSE"].includes(c.status)
  )
    reasons.push("SAID_LATER");

  const lostConsultation = c.consultations.find(
    (x) =>
      (x.status === "NO_SHOW" || (x.status === "CANCELLED" && !x.rescheduled)) &&
      now.getTime() - x.startsAt.getTime() < CALL_LIST_MAX_AGE_DAYS * DAY,
  );
  if (lostConsultation && ["CANCELLED", "NO_SHOW", "IN_CHAT"].includes(c.status))
    reasons.push("CANCELLED");

  const wellUnderWay = inbound.length >= 3 || Boolean(c.tattooSummary);
  if (c.status === "IN_CHAT" && customerQuiet && wellUnderWay && !reasons.includes("ALMOST_BOOKED"))
    reasons.push("WENT_QUIET");

  const undeliverable = msgs.some(
    (m) => m.direction === "OUTBOUND" && m.status === "failed" && m.errorCode === 131026,
  );
  if (undeliverable && inbound.length === 0) reasons.push("UNREACHABLE");

  return reasons.sort((a, b) => CALL_REASONS[b].score - CALL_REASONS[a].score);
}

/** Priority 0–100: strongest reason, a little more for further reasons, less when older. */
export function callPriority(reasons: CallReason[], lastActivity: Date | null, now: Date) {
  if (!reasons.length) return 0;
  const base = CALL_REASONS[reasons[0]].score + (reasons.length - 1) * 3;
  const ageDays = lastActivity ? (now.getTime() - lastActivity.getTime()) / DAY : 30;
  // Fresh leads are easier to win back: up to −20 after four weeks
  return Math.max(1, Math.round(base - Math.min(20, ageDays * 0.7)));
}

export function priorityLevel(p: number): { label: string; tone: "red" | "amber" | "gray" } {
  if (p >= 75) return { label: "Hoch", tone: "red" };
  if (p >= 55) return { label: "Mittel", tone: "amber" };
  return { label: "Niedrig", tone: "gray" };
}

export async function loadCallList(
  prisma: PrismaClient,
  now = new Date(),
  opts: { campaignId?: string } = {},
) {
  const since = new Date(now.getTime() - CALL_LIST_MAX_AGE_DAYS * DAY);
  const leads = await prisma.lead.findMany({
    where: {
      isTest: false,
      // Shown per campaign (decision of 21.12.2026)
      ...(opts.campaignId ? { campaignId: opts.campaignId } : {}),
      whatsappOptOut: false,
      phoneValid: true,
      phoneE164: { not: null },
      status: { notIn: ["TATTOO_BOOKED", "NO_TATTOO", "INVALID", "OPTED_OUT", "NEW"] },
      OR: [{ callSnoozedUntil: null }, { callSnoozedUntil: { lte: now } }],
      updatedAt: { gte: since },
    },
    select: {
      id: true,
      name: true,
      phoneE164: true,
      status: true,
      createdAt: true,
      lastInboundAt: true,
      lastCallAt: true,
      callAttempts: true,
      botHandoverAt: true,
      botHandoverResolvedAt: true,
      botHandoverNote: true,
      tattooSummary: true,
      pinnedAt: true,
      messages: {
        orderBy: { sentAt: "desc" },
        take: 30,
        select: { direction: true, body: true, status: true, errorCode: true, sentAt: true },
      },
      botTurns: { orderBy: { createdAt: "desc" }, take: 20, select: { mode: true } },
      consultations: {
        orderBy: { startsAt: "desc" },
        select: { status: true, startsAt: true, rescheduled: true },
      },
    },
  });
  return leads
    .map((l) => {
      const candidate: CallCandidate = {
        ...l,
        botModes: l.botTurns.map((t) => t.mode).filter((m): m is string => Boolean(m)),
      };
      const reasons = callReasons(candidate, now);
      const lastActivity = l.messages[0]?.sentAt ?? l.createdAt;
      const lastInbound = l.messages.find((m) => m.direction === "INBOUND");
      return {
        id: l.id,
        name: l.name,
        phoneE164: l.phoneE164!,
        status: l.status,
        reasons,
        priority: callPriority(reasons, lastActivity, now),
        lastActivity,
        lastInboundText: lastInbound?.body ?? null,
        lastCallAt: l.lastCallAt,
        callAttempts: l.callAttempts,
        handoverNote: l.botHandoverAt && !l.botHandoverResolvedAt ? l.botHandoverNote : null,
        idea: summaryLine(l.tattooSummary),
        pinned: Boolean(l.pinnedAt),
      };
    })
    .filter((x) => x.reasons.length > 0)
    .sort((a, b) => b.priority - a.priority || b.lastActivity.getTime() - a.lastActivity.getTime());
}

/** "Rose · Unterarm · fineline" from the stored tattoo idea. */
function summaryLine(summary: unknown): string | null {
  if (!summary || typeof summary !== "object") return null;
  const s = summary as Record<string, unknown>;
  const parts = [s.motiv ?? s.motif, s.stelle ?? s.placement, s.stil ?? s.style]
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim());
  return parts.length ? parts.join(" · ") : null;
}

/**
 * After a call: reached (hidden 30 days), not reached (stays on the list, the attempt is
 * counted), or remove for good.
 */
export async function recordCall(
  prisma: Pick<PrismaClient, "lead" | "leadNote" | "$transaction">,
  input: {
    leadId: string;
    userId: string;
    result: "REACHED" | "NOT_REACHED" | "REMOVE";
    note?: string;
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  const days =
    input.result === "REACHED" ? SNOOZE_REACHED_DAYS : input.result === "REMOVE" ? 3650 : null;
  const label =
    input.result === "REACHED"
      ? "Angerufen – erreicht"
      : input.result === "NOT_REACHED"
        ? "Angerufen – nicht erreicht"
        : "Von der Anrufliste genommen";
  const note = input.note?.trim().slice(0, 1000);
  await prisma.$transaction([
    prisma.lead.update({
      where: { id: input.leadId },
      data: {
        ...(days !== null ? { callSnoozedUntil: new Date(now.getTime() + days * DAY) } : {}),
        ...(input.result === "REMOVE" ? {} : { lastCallAt: now, callAttempts: { increment: 1 } }),
      },
    }),
    prisma.leadNote.create({
      data: {
        leadId: input.leadId,
        authorId: input.userId,
        body: note ? `${label}: ${note}` : `${label}.`,
      },
    }),
  ]);
}
