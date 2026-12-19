/**
 * When WhatsApp reports an automatic voice memo as not delivered, the chat must not go
 * silent: the memo's fallback text goes out instead (window open, no opt-out, bot active);
 * without a fallback text, or if it cannot be sent, the chat is handed over to the team.
 * Voice memos a person sent by hand are left to that person (the chat shows the failure).
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { handOverChat } from "../bot/handover";
import { botActiveFor, isBotAllowed, isBotGloballyEnabled } from "../bot/state";
import type { PushSender } from "../push";
import type { WhatsAppClient } from "./client";
import { replyWindow, sendBotReply } from "./replies";

/** Only failures from the last day are handled (older chats have moved on). */
const MAX_AGE_MS = 24 * 3600_000;

export async function processVoiceFallbacks(
  deps: { prisma: PrismaClient; whatsapp: WhatsAppClient; push?: PushSender; now?: () => Date },
  limit = 20,
) {
  const { prisma } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const failed = await prisma.message.findMany({
    where: {
      direction: "OUTBOUND",
      voiceMemoId: { not: null },
      status: "failed",
      sentById: null,
      resentAt: null,
      voiceFallbackAt: null,
      sentAt: { gt: new Date(now.getTime() - MAX_AGE_MS) },
    },
    orderBy: { sentAt: "asc" },
    take: limit,
    include: {
      voiceMemo: { select: { name: true, fallbackText: true } },
      lead: {
        select: { id: true, botEnabled: true, whatsappOptOut: true, lastInboundAt: true },
      },
    },
  });
  const result = { texted: 0, handedOver: 0, skipped: 0 };
  const globallyOn = await isBotGloballyEnabled(prisma);
  for (const m of failed) {
    // Handled once, whatever happens below
    await prisma.message.update({ where: { id: m.id }, data: { voiceFallbackAt: now } });
    const lead = m.lead;
    if (
      lead.whatsappOptOut ||
      !botActiveFor(lead, globallyOn) ||
      !(await isBotAllowed(prisma, lead.id))
    ) {
      // The team handles this chat already (or the customer opted out)
      result.skipped++;
      continue;
    }
    const name = m.voiceMemo?.name ?? "Sprachnachricht";
    const text = m.voiceMemo?.fallbackText?.trim();
    if (text && replyWindow(lead.lastInboundAt, now).open) {
      try {
        await sendBotReply(
          { prisma, whatsapp: deps.whatsapp, now: () => now },
          {
            leadId: lead.id,
            text,
          },
        );
        result.texted++;
        continue;
      } catch (err) {
        console.error(
          `[voice] fallback text for lead ${lead.id} failed:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    await handOverChat(
      { prisma, push: deps.push },
      lead.id,
      `Sprachnachricht „${name}“ ist nicht angekommen – bitte selbst schreiben`,
      now,
    );
    result.handedOver++;
  }
  return result;
}
