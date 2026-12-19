"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/lib/action-state";
import { leadScope, requireAdmin, requireUser } from "@/lib/auth/session";
import { relinkLead } from "@/lib/contacts/contacts";
import { removeContactIfEmpty } from "@/lib/contacts/photos";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE } from "@/lib/format";
import { LEAD_STATUS_ORDER } from "@/lib/labels";
import { statusAfterOptOut } from "@/lib/leads/opt-out";
import { pinLead, unpinLead } from "@/lib/leads/pins";
import { normalizePhone } from "@/lib/phone";
import {
  BookingError,
  bookConsultation,
  cancelConsultation,
  moveConsultation,
  reassignConsultation,
  updateConsultationMode,
} from "@/lib/scheduling/booking";
import { schedulingDeps } from "@/lib/scheduling/deps";
import {
  processCalendarDeletions,
  queueLeadEventDeletions,
} from "@/lib/scheduling/session-calendar";
import { defaultPhoneCountry } from "@/lib/settings";
import { isLocalDate, isQuarterHour, parseTimeOfDay, zonedTimeToUtc } from "@/lib/time";
import { botNotAllowedReason, botOffData, setBotEnabled } from "@/lib/bot/state";
import { createWhatsAppClient } from "@/lib/whatsapp/client";
import { cancelQueued, retryFailedOutbound } from "@/lib/whatsapp/messaging";
import { resendFailedMessage, ResendError } from "@/lib/whatsapp/resend";
import { ReconnectError, sendReconnectTemplate } from "@/lib/whatsapp/reconnect";
import { deleteLeadFiles } from "@/lib/whatsapp/media";
import { ReplyError, sendManualReply } from "@/lib/whatsapp/replies";

const leadSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt.").max(200),
  phone: z.string().trim().max(50),
  email: z.union([z.literal(""), z.email("E-Mail-Adresse ist ungültig.").trim().max(200)]),
  status: z.enum(LEAD_STATUS_ORDER as [string, ...string[]]),
});

export async function updateLead(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = leadSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };

  const { name, phone, email, status } = parsed.data;
  const whatsappOptOut = formData.get("whatsappOptOut") === "on";
  const current = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { status: true, whatsappOptOut: true, phoneE164: true },
  });
  if (!current) return { ok: false, message: "Lead nicht gefunden." };
  // Newly opted out without choosing another status: "Gestoppt" (early phases only)
  const optOutStatus =
    whatsappOptOut && !current.whatsappOptOut && status === current.status
      ? statusAfterOptOut(current.status)
      : null;
  const nextStatus = (optOutStatus ?? status) as (typeof LEAD_STATUS_ORDER)[number];

  const normalized = normalizePhone(phone, defaultPhoneCountry());
  await prisma.lead.update({
    where: { id: leadId },
    data: {
      name,
      phoneRaw: normalized.raw || null,
      phoneE164: normalized.e164,
      phoneValid: normalized.valid,
      email: email ? email.toLowerCase() : null,
      whatsappOptOut,
      status: nextStatus,
      ...(current.status !== nextStatus ? { statusChangedAt: new Date() } : {}),
    },
  });
  // Other number: the inquiry may belong to another person now (same number = same contact)
  if (normalized.e164 !== current.phoneE164) await relinkLead(prisma, leadId);
  if (whatsappOptOut)
    await cancelQueued(prisma, leadId, [
      "FIRST_CONTACT",
      "INTRO_MESSAGE",
      "FOLLOW_UP",
      "REMINDER",
      "AFTER_CONSULTATION",
    ]);
  // Corrected number: messages that failed with the old one are sent again
  const retried =
    normalized.valid && !whatsappOptOut && normalized.e164 !== current.phoneE164
      ? await retryFailedOutbound(prisma, { leadId })
      : 0;
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  return {
    ok: true,
    message:
      normalized.valid || !phone
        ? `Gespeichert.${retried ? ` ${retried === 1 ? "1 fehlgeschlagene Nachricht wird" : `${retried} fehlgeschlagene Nachrichten werden`} mit der neuen Nummer erneut gesendet.` : ""}`
        : "Gespeichert. Hinweis: Telefonnummer ist ungültig.",
  };
}

/** Sends a failed automatic message again (admin or the lead's tattooer). */
export async function retryOutboundAction(outboundId: string): Promise<ActionState> {
  const user = await requireUser();
  const o = await prisma.outboundMessage.findFirst({
    where: { id: outboundId, lead: leadScope(user) },
    select: { leadId: true, lead: { select: { phoneValid: true, whatsappOptOut: true } } },
  });
  if (!o) return { ok: false, message: "Nachricht nicht gefunden." };
  if (o.lead.whatsappOptOut)
    return { ok: false, message: "Der Kunde hat WhatsApp-Nachrichten abbestellt (Opt-out)." };
  if (!o.lead.phoneValid)
    return { ok: false, message: "Die Telefonnummer ist ungültig – bitte erst korrigieren." };
  const count = await retryFailedOutbound(prisma, { outboundId });
  revalidatePath(`/leads/${o.leadId}`);
  revalidatePath("/chats");
  revalidatePath("/admin/whatsapp");
  return count
    ? { ok: true, message: "Wird erneut gesendet (zur nächsten möglichen Zeit)." }
    : { ok: false, message: "Die Nachricht ist nicht mehr fehlgeschlagen." };
}

const noteSchema = z.object({ body: z.string().trim().min(1, "Notiz ist leer.").max(5000) });

export async function addLeadNote(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const parsed = noteSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };

  const lead = await prisma.lead.findFirst({
    where: { AND: [leadScope(user), { id: leadId }] },
    select: { id: true },
  });
  if (!lead) return { ok: false, message: "Kein Zugriff auf diesen Lead." };

  await prisma.leadNote.create({ data: { leadId, authorId: user.id, body: parsed.data.body } });
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  return { ok: true, message: "Notiz gespeichert." };
}

/** Permanently deletes a lead incl. notes, messages and consultations (GDPR). */
export async function deleteLead(leadId: string): Promise<ActionState> {
  await requireAdmin();
  // Calendar entries contain customer data: queue their removal before the lead is gone.
  await queueLeadEventDeletions(prisma, leadId);
  const contactId = (
    await prisma.lead.findUnique({ where: { id: leadId }, select: { contactId: true } })
  )?.contactId;
  await prisma.lead.delete({ where: { id: leadId } }).catch(() => null);
  await deleteLeadFiles(leadId);
  // Last inquiry of the person: the contact (Kundenkarte, photos) goes as well
  await removeContactIfEmpty(prisma, contactId);
  await processCalendarDeletions(schedulingDeps()).catch((err) =>
    console.error("[calendar] deletions:", err),
  );
  revalidatePath("/leads");
  redirect("/leads");
}

// ---------------------------------------------------------------------------
// Consultations
// ---------------------------------------------------------------------------

function bookingMessage(err: unknown): ActionState {
  if (err instanceof BookingError) return { ok: false, message: err.message };
  console.error("[booking]", err);
  return { ok: false, message: "Unerwarteter Fehler beim Buchen." };
}

const bookSchema = z.object({
  slot: z.string().min(1, "Bitte einen Termin auswählen."),
  mode: z.enum(["ON_SITE", "PHONE"]),
  tattooerId: z.string().optional().default(""),
});

export async function bookConsultationAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = bookSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const startsAt = new Date(parsed.data.slot);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, message: "Ungültiger Termin." };

  let booked: Awaited<ReturnType<typeof bookConsultation>>;
  try {
    booked = await bookConsultation(schedulingDeps(), {
      leadId,
      startsAt,
      mode: parsed.data.mode,
      tattooerId: parsed.data.tattooerId || undefined,
      createdById: user.id,
    });
  } catch (err) {
    return bookingMessage(err);
  }
  // The booking form disappears after booking, so the confirmation is shown via the URL.
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  redirect(`/leads/${leadId}?booked=${booked.id}`);
}

/** Admin or the assigned tattooer may manage a consultation. */
async function requireConsultationAccess(consultationId: string) {
  const user = await requireUser();
  const c = await prisma.consultation.findUnique({ where: { id: consultationId } });
  if (!c) return null;
  if (user.role !== "ADMIN" && c.tattooerId !== user.tattooerProfile?.id) return null;
  return { user, consultation: c };
}

export async function cancelConsultationAction(consultationId: string): Promise<ActionState> {
  const access = await requireConsultationAccess(consultationId);
  if (!access) return { ok: false, message: "Kein Zugriff auf diesen Termin." };
  try {
    const { calendarEventRemoved } = await cancelConsultation(schedulingDeps(), consultationId, {
      byUserId: access.user.id,
    });
    revalidatePath(`/leads/${access.consultation.leadId}`);
    return {
      ok: true,
      message: calendarEventRemoved
        ? "Termin abgesagt."
        : "Termin abgesagt. Der Kalendereintrag konnte nicht gelöscht werden – bitte manuell entfernen.",
    };
  } catch (err) {
    return bookingMessage(err);
  }
}

export async function reassignConsultationAction(
  consultationId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const admin = await requireAdmin();
  const tattooerId = String(formData.get("tattooerId") ?? "");
  if (!tattooerId) return { ok: false, message: "Bitte eine Person auswählen." };
  try {
    const c = await reassignConsultation(schedulingDeps(), consultationId, tattooerId, {
      byUserId: admin.id,
    });
    revalidatePath(`/leads/${c.leadId}`);
    return { ok: true, message: "Termin umverteilt." };
  } catch (err) {
    return bookingMessage(err);
  }
}

export async function changeConsultationModeAction(
  consultationId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const access = await requireConsultationAccess(consultationId);
  if (!access) return { ok: false, message: "Kein Zugriff auf diesen Termin." };
  const mode = formData.get("mode");
  if (mode !== "ON_SITE" && mode !== "PHONE")
    return { ok: false, message: "Ungültige Beratungsform." };
  const { calendarUpdated } = await updateConsultationMode(schedulingDeps(), consultationId, mode);
  revalidatePath(`/leads/${access.consultation.leadId}`);
  return {
    ok: true,
    message: calendarUpdated
      ? "Beratungsform geändert."
      : "Geändert, aber der Kalendereintrag konnte nicht aktualisiert werden.",
  };
}

// ---------------------------------------------------------------------------
// Manual WhatsApp replies
// ---------------------------------------------------------------------------

export type ReplyState = { ok: boolean; message: string; text?: string } | null;

export async function sendReplyAction(
  leadId: string,
  _prev: ReplyState,
  formData: FormData,
): Promise<ReplyState> {
  const user = await requireUser();
  const text = String(formData.get("text") ?? "");
  const lead = await prisma.lead.findFirst({
    where: { AND: [leadScope(user), { id: leadId }] },
    select: { id: true },
  });
  if (!lead) return { ok: false, message: "Kein Zugriff auf diesen Lead.", text };
  try {
    await sendManualReply(
      { prisma, whatsapp: createWhatsAppClient() },
      { leadId, userId: user.id, text },
    );
  } catch (err) {
    if (err instanceof ReplyError) return { ok: false, message: err.message, text };
    console.error("[whatsapp] manual reply failed:", err);
    return { ok: false, message: "Unerwarteter Fehler beim Senden.", text };
  }
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  return { ok: true, message: "Gesendet." };
}

// ---------------------------------------------------------------------------
// Chatbot switch
// ---------------------------------------------------------------------------

/** Admin or a tattooer with access switches the bot for this chat on or off. */
export async function setBotEnabledAction(leadId: string, enabled: boolean): Promise<ActionState> {
  const user = await requireUser();
  const lead = await prisma.lead.findFirst({
    where: { AND: [leadScope(user), { id: leadId }] },
    select: { id: true },
  });
  if (!lead) return { ok: false, message: "Kein Zugriff auf diesen Lead." };
  const changed = await setBotEnabled(prisma, leadId, enabled, {
    userId: user.id,
    reason: "MANUAL",
  });
  if (enabled && !changed && (await botNotAllowedReason(prisma, leadId)))
    return {
      ok: false,
      message: "Der Bot ist nur für Kampagnen-Anfragen bis zur ersten Terminbuchung da.",
    };
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  return {
    ok: true,
    message: enabled
      ? "Nicht mehr manuell betreut – der Bot antwortet wieder."
      : "Manuell betreut – der Bot antwortet in diesem Chat nicht mehr.",
  };
}

export async function moveConsultationAction(
  consultationId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const access = await requireConsultationAccess(consultationId);
  if (!access) return { ok: false, message: "Kein Zugriff auf diesen Termin." };
  const date = String(formData.get("date") ?? "");
  const minutes = parseTimeOfDay(String(formData.get("time") ?? ""));
  if (!isLocalDate(date) || minutes === null || !isQuarterHour(minutes) || minutes >= 1440) {
    return { ok: false, message: "Bitte Datum und Uhrzeit (Viertelstunden) wählen." };
  }
  try {
    await moveConsultation(
      schedulingDeps(),
      consultationId,
      zonedTimeToUtc(date, minutes, APP_TIMEZONE),
      { byUserId: access.user.id },
    );
  } catch (err) {
    return bookingMessage(err);
  }
  revalidatePath(`/leads/${access.consultation.leadId}`);
  revalidatePath("/calendar");
  return { ok: true, message: "Beratung verschoben. Kalender und Erinnerungen wurden angepasst." };
}

// ---------------------------------------------------------------------------
// Admin pin board
// ---------------------------------------------------------------------------

/** Admin pins a customer to the overview with a note and an optional day. */
export async function pinLeadAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const note = String(formData.get("pinNote") ?? "").trim();
  const due = String(formData.get("pinDueOn") ?? "").trim();
  if (!note) return { ok: false, message: "Bitte eine Notiz eingeben." };
  if (due && !isLocalDate(due)) return { ok: false, message: "Ungültiges Datum." };
  await pinLead(prisma, { leadId, note, dueOn: due || null, userId: user.id });
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  revalidatePath("/");
  return { ok: true, message: "Angepinnt – steht jetzt in der Übersicht." };
}

/** Admin marks a pin as done (removes it from the overview). */
export async function unpinLeadAction(leadId: string): Promise<ActionState> {
  const user = await requireAdmin();
  await unpinLead(prisma, { leadId, userId: user.id });
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  revalidatePath("/");
  return { ok: true, message: "Erledigt." };
}

/** "Erneut senden" on a failed message in the chat (admin or the lead's tattooer). */
export async function resendMessageAction(messageId: string): Promise<ActionState> {
  const user = await requireUser();
  const m = await prisma.message.findFirst({
    where: { id: messageId, lead: leadScope(user) },
    select: { leadId: true },
  });
  if (!m) return { ok: false, message: "Nachricht nicht gefunden." };
  try {
    const result = await resendFailedMessage(
      { prisma, whatsapp: createWhatsAppClient() },
      { messageId, userId: user.id },
    );
    revalidatePath(`/leads/${m.leadId}`);
    revalidatePath("/chats");
    return {
      ok: true,
      message:
        result === "queued" ? "Wird erneut gesendet (zur nächsten möglichen Zeit)." : "Gesendet.",
    };
  } catch (err) {
    if (err instanceof ResendError) return { ok: false, message: err.message };
    console.error("[whatsapp] resend failed:", err);
    return { ok: false, message: "Senden fehlgeschlagen. Bitte später erneut versuchen." };
  }
}

/** "Wieder anschreiben": sends an approved template when the 24-hour window is closed. */
export async function sendReconnectAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const templateId = String(formData.get("templateId") ?? "");
  if (!templateId) return { ok: false, message: "Bitte eine Vorlage auswählen." };
  const lead = await prisma.lead.findFirst({
    where: { AND: [leadScope(user), { id: leadId }] },
    select: { id: true },
  });
  if (!lead) return { ok: false, message: "Kein Zugriff auf diesen Kontakt." };
  try {
    await sendReconnectTemplate(
      { prisma, whatsapp: createWhatsAppClient() },
      { leadId, templateId, userId: user.id },
    );
  } catch (err) {
    if (err instanceof ReconnectError) return { ok: false, message: err.message };
    console.error("[whatsapp] reconnect failed:", err);
    return { ok: false, message: "Senden fehlgeschlagen. Bitte später erneut versuchen." };
  }
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/chats");
  return {
    ok: true,
    message: "Gesendet. Sobald der Kunde antwortet, kannst du hier wieder frei schreiben.",
  };
}

/** Admin: moves the contact's inquiry to another campaign (e.g. a wrongly assigned form). */
export async function changeLeadCampaignAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const campaignId = String(formData.get("campaignId") ?? "");
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return { ok: false, message: "Bitte eine Kampagne wählen." };
  await prisma.lead.update({
    where: { id: leadId },
    data: {
      campaignId,
      // Without a campaign the bot never answers
      ...(campaign.kind !== "META" ? botOffData("NO_CAMPAIGN", new Date()) : {}),
    },
  });
  revalidatePath(`/leads/${leadId}`);
  return { ok: true, message: `Zur Kampagne „${campaign.name}“ verschoben.` };
}
