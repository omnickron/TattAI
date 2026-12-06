/**
 * "Wieder anschreiben": when the 24-hour window is closed, WhatsApp only lets approved
 * templates through. A person picks an approved follow-up template ("Nachfassen", or one of
 * the older purpose "Wieder anschreiben") in the chat and
 * sends it right away; when the customer answers, the window is open again. The person
 * takes the chat over (bot off), as with a manual reply.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { setBotEnabled } from "../bot/state";
import { WhatsAppApiError, type WhatsAppClient } from "./client";
import { templateValues } from "./messaging";
import { ALLOWED_VARIABLES, compileTemplate, renderTemplate } from "./template-text";

export class ReconnectError extends Error {}

/** Templates offered for writing to a customer again: the follow-up texts (decision 06.12.2026). */
export const RECONNECT_PURPOSES = ["FOLLOW_UP", "RECONNECT"] as const;

/** Approved templates for "Wieder anschreiben" (for the chat). */
export async function reconnectTemplates(prisma: Pick<PrismaClient, "whatsAppTemplate">) {
  return prisma.whatsAppTemplate.findMany({
    where: {
      purpose: { in: [...RECONNECT_PURPOSES] },
      approvedName: { not: null },
      approvedText: { not: null },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, approvedText: true },
  });
}

export async function sendReconnectTemplate(
  deps: { prisma: PrismaClient; whatsapp: WhatsAppClient; now?: () => Date; timeZone?: string },
  input: { leadId: string; templateId: string; userId: string },
) {
  const { prisma, whatsapp } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const lead = await prisma.lead.findUnique({ where: { id: input.leadId } });
  if (!lead) throw new ReconnectError("Kontakt nicht gefunden.");
  if (!lead.phoneE164 || !lead.phoneValid)
    throw new ReconnectError("Keine gültige WhatsApp-Nummer.");
  if (lead.whatsappOptOut)
    throw new ReconnectError("Der Kunde möchte keine WhatsApp-Nachrichten mehr (Opt-out).");
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: input.templateId, purpose: { in: [...RECONNECT_PURPOSES] } },
  });
  if (!template?.approvedName || !template.approvedText)
    throw new ReconnectError("Diese Vorlage ist (noch) nicht von Meta genehmigt.");
  const compiled = compileTemplate(template.approvedText, ALLOWED_VARIABLES.RECONNECT);
  if (!compiled.ok) throw new ReconnectError(`Vorlage fehlerhaft: ${compiled.error}`);
  const values = await templateValues(
    { prisma, whatsapp, now: () => now, timeZone: deps.timeZone },
    { leadId: lead.id, consultationId: null },
  );

  let messageId: string;
  try {
    ({ messageId } = await whatsapp.sendTemplate({
      to: lead.phoneE164,
      name: template.approvedName,
      language: template.language,
      parameters: compiled.value.variables.map((v) => values[v] ?? ""),
    }));
  } catch (err) {
    const code = err instanceof WhatsAppApiError ? err.code : null;
    console.error(
      `[whatsapp] reconnect template to lead ${lead.id} failed (code ${code}):`,
      err instanceof Error ? err.message : err,
    );
    throw new ReconnectError(
      code === 132001
        ? "Meta kennt diese Vorlage nicht (mehr) – bitte unter WhatsApp → Vorlagen den Status abrufen bzw. neu einreichen."
        : code
          ? `Senden fehlgeschlagen (WhatsApp-Fehler ${code}). Bitte später erneut versuchen.`
          : "Senden fehlgeschlagen. Bitte später erneut versuchen.",
    );
  }

  const [message] = await prisma.$transaction([
    prisma.message.create({
      data: {
        leadId: lead.id,
        direction: "OUTBOUND",
        waMessageId: messageId,
        templateName: template.approvedName,
        body: renderTemplate(template.approvedText, values),
        status: "sent",
        sentById: input.userId,
        sentAt: now,
      },
    }),
    prisma.lead.update({ where: { id: lead.id }, data: { lastOutboundAt: now } }),
  ]);
  // A person writes to the customer: the bot stays out of this chat
  await setBotEnabled(prisma, lead.id, false, {
    userId: input.userId,
    reason: "HUMAN_TAKEOVER",
    now,
  });
  return message;
}
