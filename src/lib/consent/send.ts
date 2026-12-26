/**
 * "Einverständniserklärung senden" on the contact page: the customer gets a short text with
 * their own link via WhatsApp. Inside the 24-hour window as free text (studio's text from the
 * consent settings), otherwise with an approved template of purpose "Einverständniserklärung".
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import { APP_TIMEZONE } from "@/lib/format";
import { WhatsAppApiError, type WhatsAppClient } from "@/lib/whatsapp/client";
import { templateValues } from "@/lib/whatsapp/messaging";
import { replyWindow, ReplyError, sendFreeText } from "@/lib/whatsapp/replies";
import {
  ALLOWED_VARIABLES,
  compileTemplate,
  renderTemplate,
  type TemplateVariable,
} from "@/lib/whatsapp/template-text";
import { consentLinkFor, consentUrl, ConsentError } from "./records";

export const DEFAULT_CONSENT_MESSAGE =
  "Hallo {{Vorname}}, bitte füll vor deinem Tattoo-Termin am {{TattooDatum}} kurz unsere Einverständniserklärung aus:\n{{Link}}\n\nDanke und bis bald! {{Studio}}";

const dayFmt = new Intl.DateTimeFormat("de-DE", {
  timeZone: APP_TIMEZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});
const timeFmt = new Intl.DateTimeFormat("de-DE", {
  timeZone: APP_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
});

export async function sendConsentLink(
  deps: { prisma: PrismaClient; whatsapp: WhatsAppClient; now?: () => Date; appUrl?: string },
  user: CurrentUser,
  bookingId: string,
): Promise<{ via: "text" | "template" }> {
  const { prisma, whatsapp } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const token = await consentLinkFor(prisma, user, bookingId);
  const booking = await prisma.tattooBooking.findUniqueOrThrow({
    where: { id: bookingId },
    select: {
      date: true,
      startsAt: true,
      consultation: { select: { id: true, lead: true } },
    },
  });
  const lead = booking.consultation.lead;
  if (!lead.phoneE164 || !lead.phoneValid) throw new ConsentError("Keine gültige WhatsApp-Nummer.");
  if (lead.whatsappOptOut)
    throw new ConsentError("Der Kunde möchte keine WhatsApp-Nachrichten mehr (Opt-out).");

  const values: Partial<Record<TemplateVariable, string>> = {
    ...(await templateValues(
      { prisma, whatsapp, now: () => now },
      { leadId: lead.id, consultationId: booking.consultation.id },
    )),
    TattooDatum: dayFmt.format(booking.startsAt ?? booking.date),
    TattooUhrzeit: booking.startsAt ? timeFmt.format(booking.startsAt) : "nach Absprache",
    Link: consentUrl(token, deps.appUrl),
  };

  if (replyWindow(lead.lastInboundAt, now).open) {
    const form = await prisma.consentForm.findUnique({ where: { id: 1 } });
    let text = renderTemplate(form?.messageText || DEFAULT_CONSENT_MESSAGE, values);
    if (!text.includes(values.Link!)) text += `\n${values.Link}`;
    try {
      await sendFreeText(
        { prisma, whatsapp, now: () => now },
        {
          leadId: lead.id,
          text,
          author: { userId: user.id },
        },
      );
      return { via: "text" };
    } catch (err) {
      // Window closed after all (WhatsApp knows best): try the template below
      if (!(err instanceof ReplyError && err.code === "WINDOW_CLOSED")) {
        if (err instanceof ReplyError) throw new ConsentError(err.message);
        throw err;
      }
    }
  }

  const template = await prisma.whatsAppTemplate.findFirst({
    where: { purpose: "CONSENT", approvedName: { not: null }, approvedText: { not: null } },
    orderBy: { updatedAt: "desc" },
  });
  if (!template?.approvedName || !template.approvedText)
    throw new ConsentError(
      "Der Kunde hat in den letzten 24 Stunden nicht geschrieben – dafür braucht es eine von Meta genehmigte Vorlage „Einverständniserklärung“ (WhatsApp → Vorlagen, mit {{Link}}). Bis dahin: Link kopieren und selbst schicken.",
    );
  const compiled = compileTemplate(template.approvedText, ALLOWED_VARIABLES.CONSENT);
  if (!compiled.ok) throw new ConsentError(`Vorlage fehlerhaft: ${compiled.error}`);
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
    console.error(`[consent] template to lead ${lead.id} failed (code ${code}):`, err);
    throw new ConsentError(
      code
        ? `Senden fehlgeschlagen (WhatsApp-Fehler ${code}). Bitte später erneut versuchen.`
        : "Senden fehlgeschlagen. Bitte später erneut versuchen.",
    );
  }
  await prisma.$transaction([
    prisma.message.create({
      data: {
        leadId: lead.id,
        direction: "OUTBOUND",
        waMessageId: messageId,
        templateName: template.approvedName,
        body: renderTemplate(template.approvedText, values),
        status: "sent",
        sentById: user.id,
        sentAt: now,
      },
    }),
    prisma.lead.update({ where: { id: lead.id }, data: { lastOutboundAt: now } }),
  ]);
  return { via: "template" };
}
