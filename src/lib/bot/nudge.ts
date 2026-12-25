/**
 * The bot asks once more when a customer goes quiet in the chat (decision of 02.12.2026):
 * the bot wrote last, the customer has not answered for 8 hours, the 24-hour window is
 * still open and no consultation is booked yet. Once per silence – a new customer message
 * allows the next one. Never during the bot's night rest.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { runBotTurn, type BrainDeps } from "./brain";
import { checkGuard } from "./guard";
import { botAllowedWhere, isBotGloballyEnabled } from "./state";
import { quietUntil } from "../whatsapp/throttle";
import { DEFAULT_TIME_ZONE } from "../time";
import { BOT_EVENT } from "./inbox";

export const NUDGE_AFTER_MS = 8 * 3600_000;
/** Do not start a nudge when the 24-hour window closes within this time. */
const WINDOW_MARGIN_MS = 30 * 60_000;
const WINDOW_MS = 24 * 3600_000;

/** Chats that qualify for a nudge right now. */
export async function dueNudges(prisma: PrismaClient, now: Date, limit = 10) {
  const leads = await prisma.lead.findMany({
    where: {
      isTest: false,
      botEnabled: true,
      whatsappOptOut: false,
      status: "IN_CHAT",
      // Window still open for a while
      lastInboundAt: { gt: new Date(now.getTime() - WINDOW_MS + WINDOW_MARGIN_MS) },
      // Only inquiries from a campaign without any appointment yet (see botAllowedWhere)
      ...botAllowedWhere,
    },
    select: {
      id: true,
      lastInboundAt: true,
      botNudgeAt: true,
      messages: {
        orderBy: { sentAt: "desc" },
        take: 1,
        select: { direction: true, sentByBot: true, sentAt: true },
      },
      botTurns: { orderBy: { createdAt: "desc" }, take: 1, select: { mode: true, outcome: true } },
    },
  });
  return leads
    .filter((l) => {
      const last = l.messages[0];
      // The bot wrote last and the customer has been quiet for 8 hours since
      if (!last || last.direction !== "OUTBOUND" || !last.sentByBot) return false;
      if (now.getTime() - last.sentAt.getTime() < NUDGE_AFTER_MS) return false;
      // Once per silence
      if (l.botNudgeAt && l.lastInboundAt && l.botNudgeAt > l.lastInboundAt) return false;
      // Not after "later / no" or a handover
      const turn = l.botTurns[0];
      if (turn?.mode === "rueckzug" || turn?.outcome === "handover") return false;
      return true;
    })
    .slice(0, limit)
    .map((l) => l.id);
}

export async function processBotNudges(deps: BrainDeps, limit = 5) {
  const { prisma } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const result = { nudged: 0, silent: 0, skipped: 0 };
  if (!(await isBotGloballyEnabled(prisma))) return result;
  const settings = await prisma.messagingSettings.findUnique({ where: { id: 1 } });
  if (
    settings?.botQuietEnabled &&
    quietUntil(
      now,
      settings.botQuietStart,
      settings.botQuietEnd,
      deps.timeZone ?? DEFAULT_TIME_ZONE,
    )
  )
    return result;

  for (const leadId of await dueNudges(prisma, now, limit)) {
    // A customer message is waiting for the normal answer: no nudge
    const pending = await prisma.botDelivery.count({
      where: { leadId, event: BOT_EVENT, status: { in: ["PENDING", "FAILED"] } },
    });
    const guard = await checkGuard(prisma, leadId, now, deps.timeZone);
    // Mark first: a nudge is tried at most once per silence, even if it fails
    await prisma.lead.update({ where: { id: leadId }, data: { botNudgeAt: now } });
    if (pending || !guard.ok) {
      result.skipped++;
      continue;
    }
    const r = await runBotTurn(deps, leadId, { nudge: true });
    if (r.outcome === "sent") result.nudged++;
    else if (r.outcome === "silent") result.silent++;
    else result.skipped++;
  }
  return result;
}
