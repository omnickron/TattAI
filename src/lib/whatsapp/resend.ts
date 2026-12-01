/**
 * "Erneut senden" on a failed message in the chat: automatic template messages are
 * queued again, voice memos and free texts go out right away (only inside the
 * 24-hour window – WhatsApp's rule). The failed message stays in the chat, marked.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { WhatsAppClient } from "./client";
import { retryFailedOutbound } from "./messaging";
import { ReplyError, resendText } from "./replies";
import { sendVoiceMemo, VoiceError } from "./voice";

export class ResendError extends Error {}

export async function resendFailedMessage(
  deps: { prisma: PrismaClient; whatsapp: WhatsAppClient; now?: () => Date },
  input: { messageId: string; userId: string },
): Promise<"queued" | "sent"> {
  const { prisma } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const m = await prisma.message.findUnique({ where: { id: input.messageId } });
  if (!m || m.direction !== "OUTBOUND") throw new ResendError("Nachricht nicht gefunden.");
  if (m.status !== "failed") throw new ResendError("Die Nachricht ist nicht fehlgeschlagen.");
  if (m.resentAt) throw new ResendError("Die Nachricht wurde schon erneut gesendet.");

  let result: "queued" | "sent";
  if (m.outboundId) {
    // Automatic template message: back into the queue (next possible send time)
    const lead = await prisma.lead.findUniqueOrThrow({
      where: { id: m.leadId },
      select: { phoneValid: true, whatsappOptOut: true },
    });
    if (lead.whatsappOptOut)
      throw new ResendError("Der Kunde hat WhatsApp-Nachrichten abbestellt (Opt-out).");
    if (!lead.phoneValid)
      throw new ResendError("Die Telefonnummer ist ungültig – bitte erst korrigieren.");
    const count = await retryFailedOutbound(prisma, { outboundId: m.outboundId }, now);
    if (!count) throw new ResendError("Die Nachricht wird schon erneut gesendet.");
    result = "queued";
  } else if (m.voiceMemoId) {
    try {
      await sendVoiceMemo(prisma, deps.whatsapp, {
        leadId: m.leadId,
        voiceMemoId: m.voiceMemoId,
        byUserId: input.userId,
        byHand: true,
        now,
      });
    } catch (err) {
      if (err instanceof VoiceError) throw new ResendError(err.message);
      throw err;
    }
    result = "sent";
  } else if (m.body && !m.templateName) {
    try {
      await resendText(
        { prisma, whatsapp: deps.whatsapp, now: () => now },
        { leadId: m.leadId, userId: input.userId, text: m.body },
      );
    } catch (err) {
      if (err instanceof ReplyError) throw new ResendError(err.message);
      throw err;
    }
    result = "sent";
  } else {
    throw new ResendError("Diese Nachricht lässt sich nicht erneut senden.");
  }
  await prisma.message.update({ where: { id: m.id }, data: { resentAt: now } });
  return result;
}
