"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { isLocalDate, parseTimeOfDay } from "@/lib/time";
import {
  loadMessagingSettings,
  pauseSending,
  replanQueuedIntroMessages,
} from "@/lib/whatsapp/messaging";
import { parseSendTimes } from "@/lib/whatsapp/throttle";

const ok = (message: string): ActionState => {
  revalidatePath("/admin/whatsapp");
  return { ok: true, message };
};

export async function setSendingEnabled(enabled: boolean): Promise<ActionState> {
  await requireAdmin();
  await loadMessagingSettings(prisma);
  await prisma.messagingSettings.update({ where: { id: 1 }, data: { sendingEnabled: enabled } });
  return ok(
    enabled ? "Automatischer Versand eingeschaltet." : "Automatischer Versand ausgeschaltet.",
  );
}

export async function pauseSendingAction(): Promise<ActionState> {
  await requireAdmin();
  await pauseSending(prisma, "Manuell pausiert");
  return ok("Versand pausiert.");
}

export async function resumeSending(): Promise<ActionState> {
  await requireAdmin();
  await prisma.messagingSettings.update({
    where: { id: 1 },
    data: { pausedAt: null, pausedReason: null },
  });
  return ok("Versand wird fortgesetzt.");
}

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const settingsSchema = z
  .object({
    batchWindowMinutes: int(5, 600),
    maxPerBatch: int(1, 1000),
    maxPerDay: int(1, 10000),
    minGapSeconds: int(5, 3600),
    maxGapSeconds: int(5, 3600),
    warmupStartDate: z.string().optional().default(""),
    warmupStartPerDay: int(1, 10000),
    warmupIncreasePerDay: int(0, 10000),
    noResponseAfterHours: int(1, 24 * 30),
  })
  .refine((v) => v.maxGapSeconds >= v.minGapSeconds, {
    message: "Der maximale Abstand muss ≥ dem minimalen sein.",
  });

export async function updateMessagingSettings(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const v = parsed.data;

  // Send times: one text field per weekday, e.g. "10:00, 13:00, 17:00"
  const raw: Array<{ weekday: number; time: string }> = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    const value = String(formData.get(`times_${weekday}`) ?? "");
    for (const part of value.split(/[,;\s]+/).filter(Boolean)) {
      if (parseTimeOfDay(part) === null)
        return { ok: false, message: `Ungültige Uhrzeit „${part}“.` };
      raw.push({ weekday, time: part });
    }
  }
  if (v.warmupStartDate && !isLocalDate(v.warmupStartDate))
    return { ok: false, message: "Ungültiges Startdatum." };
  await loadMessagingSettings(prisma);
  await prisma.messagingSettings.update({
    where: { id: 1 },
    data: {
      ...v,
      sendTimes: parseSendTimes(raw) as unknown as Prisma.InputJsonValue,
      warmupStartDate: v.warmupStartDate ? new Date(`${v.warmupStartDate}T00:00:00Z`) : null,
    },
  });
  return ok("Gespeichert.");
}

/** First contact: template, right away or at send times, quiet hours. */
export async function updateFirstContactSettings(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const templateId = String(formData.get("firstContactTemplateId") ?? "");
  const start = String(formData.get("quietHoursStart") ?? "21:00");
  const end = String(formData.get("quietHoursEnd") ?? "08:00");
  if (templateId) {
    const t = await prisma.whatsAppTemplate.findFirst({
      where: { id: templateId, purpose: "FIRST_CONTACT" },
    });
    if (!t) return { ok: false, message: "Template für den Erstkontakt nicht gefunden." };
  }
  for (const t of [start, end])
    if (parseTimeOfDay(t) === null) return { ok: false, message: `Ungültige Uhrzeit „${t}“.` };
  await loadMessagingSettings(prisma);
  await prisma.messagingSettings.update({
    where: { id: 1 },
    data: {
      firstContactTemplateId: templateId || null,
      firstContactImmediate: formData.get("firstContactImmediate") === "on",
      quietHoursEnabled: formData.get("quietHoursEnabled") === "on",
      quietHoursStart: start,
      quietHoursEnd: end,
    },
  });
  return ok("Gespeichert.");
}

/** Bot: night rest and extra random wait before answering. */
export async function updateBotTiming(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const start = String(formData.get("botQuietStart") ?? "22:00");
  const end = String(formData.get("botQuietEnd") ?? "08:00");
  for (const t of [start, end])
    if (parseTimeOfDay(t) === null) return { ok: false, message: `Ungültige Uhrzeit „${t}“.` };
  const min = Number(formData.get("botReplyDelayMinSeconds"));
  const max = Number(formData.get("botReplyDelayMaxSeconds"));
  if (![min, max].every((n) => Number.isInteger(n) && n >= 0 && n <= 3600))
    return { ok: false, message: "Wartezeit: 0 bis 3600 Sekunden." };
  if (max < min) return { ok: false, message: "„Bis“ muss mindestens so groß sein wie „von“." };
  await loadMessagingSettings(prisma);
  await prisma.messagingSettings.update({
    where: { id: 1 },
    data: {
      botQuietEnabled: formData.get("botQuietEnabled") === "on",
      botQuietStart: start,
      botQuietEnd: end,
      botReplyDelayMinSeconds: min,
      botReplyDelayMaxSeconds: max,
    },
  });
  return ok("Gespeichert.");
}

export async function addFollowUpStep(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const delayHours = Number(formData.get("delayHours"));
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(delayHours) || delayHours < 1 || delayHours > 24 * 30) {
    return { ok: false, message: "Wartezeit: 1 bis 720 Stunden." };
  }
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: "FOLLOW_UP" },
  });
  if (!t) return { ok: false, message: "Bitte ein Nachfass-Template wählen." };
  const count = await prisma.followUpStep.count();
  await prisma.followUpStep.create({ data: { position: count + 1, delayHours, templateId } });
  return ok("Schritt hinzugefügt.");
}

export async function deleteFollowUpStep(id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.$transaction(async (tx) => {
    await tx.followUpStep.delete({ where: { id } });
    const rest = await tx.followUpStep.findMany({ orderBy: { position: "asc" } });
    // Renumber in two passes to avoid unique conflicts.
    for (const [i, s] of rest.entries())
      await tx.followUpStep.update({ where: { id: s.id }, data: { position: 1000 + i } });
    for (const [i, s] of rest.entries())
      await tx.followUpStep.update({ where: { id: s.id }, data: { position: i + 1 } });
  });
  return ok("Schritt entfernt.");
}

export async function addReminderRule(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const hoursBefore = Number(formData.get("hoursBefore"));
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(hoursBefore) || hoursBefore < 1 || hoursBefore > 24 * 14) {
    return { ok: false, message: "Abstand: 1 bis 336 Stunden vor dem Termin." };
  }
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: "REMINDER" },
  });
  if (!t) return { ok: false, message: "Bitte ein Erinnerungs-Template wählen." };
  if (await prisma.reminderRule.findUnique({ where: { hoursBefore } })) {
    return { ok: false, message: "Für diesen Abstand gibt es schon eine Erinnerung." };
  }
  const phone = await phoneTemplateFrom(formData);
  if (!phone.ok) return phone.state;
  await prisma.reminderRule.create({
    data: { hoursBefore, templateId, phoneTemplateId: phone.id },
  });
  return ok("Erinnerung hinzugefügt.");
}

/** Optional own text for phone consultations ("" = same template as on site). */
async function phoneTemplateFrom(
  formData: FormData,
): Promise<{ ok: true; id: string | null } | { ok: false; state: ActionState }> {
  const id = String(formData.get("phoneTemplateId") ?? "");
  if (!id) return { ok: true, id: null };
  const t = await prisma.whatsAppTemplate.findFirst({ where: { id, purpose: "REMINDER" } });
  if (!t)
    return {
      ok: false,
      state: { ok: false, message: "Bitte ein Erinnerungs-Template für Telefonberatungen wählen." },
    };
  return { ok: true, id: t.id };
}

/** Changes the text for phone consultations of an existing reminder. */
export async function updateReminderPhoneTemplate(
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const phone = await phoneTemplateFrom(formData);
  if (!phone.ok) return phone.state;
  await prisma.reminderRule.update({ where: { id }, data: { phoneTemplateId: phone.id } });
  return ok(
    phone.id
      ? "Gespeichert. Telefonberatungen bekommen ab jetzt diese Erinnerung."
      : "Gespeichert. Telefonberatungen bekommen dieselbe Erinnerung wie vor Ort.",
  );
}

export async function deleteReminderRule(id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.reminderRule.delete({ where: { id } });
  return ok("Erinnerung entfernt.");
}

export async function cancelOutbound(id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.outboundMessage.updateMany({
    where: { id, status: "QUEUED" },
    data: { status: "CANCELLED" },
  });
  return ok("Nachricht aus der Warteschlange entfernt.");
}

export async function setBotGloballyEnabled(enabled: boolean): Promise<ActionState> {
  await requireAdmin();
  await loadMessagingSettings(prisma);
  await prisma.messagingSettings.update({
    where: { id: 1 },
    data: { botGloballyEnabled: enabled },
  });
  return ok(
    enabled
      ? "Bot für alle Chats eingeschaltet (außer übernommene)."
      : "Bot für alle Chats ausgeschaltet.",
  );
}

const AFTER_CONDITIONS = [
  "HELD",
  "TATTOO_BOOKED",
  "UNDECIDED",
  "NO_TATTOO",
  "NO_SHOW",
  "SESSION_ATTENDED",
  "SESSION_NO_SHOW",
] as const;

export async function addAfterRule(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const hoursAfter = Number(formData.get("hoursAfter"));
  const condition = String(formData.get("condition") ?? "") as (typeof AFTER_CONDITIONS)[number];
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(hoursAfter) || hoursAfter < 0 || hoursAfter > 24 * 30) {
    return { ok: false, message: "Abstand: 0 bis 720 Stunden nach dem Termin." };
  }
  if (!AFTER_CONDITIONS.includes(condition))
    return { ok: false, message: "Bitte einen Anlass wählen." };
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: "AFTER_CONSULTATION" },
  });
  if (!t) return { ok: false, message: "Bitte ein Template „Nach dem Termin“ wählen." };
  if (
    await prisma.afterConsultationRule.findUnique({
      where: { hoursAfter_condition: { hoursAfter, condition } },
    })
  ) {
    return { ok: false, message: "Diese Nachricht gibt es für diesen Anlass und Abstand schon." };
  }
  await prisma.afterConsultationRule.create({ data: { hoursAfter, condition, templateId } });
  return ok("Nachricht nach dem Termin hinzugefügt.");
}

export async function deleteAfterRule(id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.$transaction([
    prisma.outboundMessage.updateMany({
      where: { afterRuleId: id, status: "QUEUED" },
      data: { status: "CANCELLED" },
    }),
    prisma.afterConsultationRule.delete({ where: { id } }),
  ]);
  return ok("Nachricht nach dem Termin entfernt.");
}

/** Note for the operator when already planned opening messages were re-planned. */
const replanned = (count: number) =>
  count
    ? ` ${count === 1 ? "1 schon geplante Erstnachricht wird" : `${count} schon geplante Erstnachrichten werden`} mit den neuen Einstellungen neu eingeplant.`
    : "";

/** Adds a further opening message after the first contact (always sent, bot waits for it). */
export async function addIntroStep(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const minDelayMinutes = Number(formData.get("minDelayMinutes"));
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(minDelayMinutes) || minDelayMinutes < 0 || minDelayMinutes > 2880)
    return { ok: false, message: "Abstand: 0 bis 2880 Minuten." };
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: { in: ["FIRST_CONTACT", "FOLLOW_UP"] } },
  });
  if (!t) return { ok: false, message: "Bitte ein Template wählen." };
  const last = await prisma.introStep.findFirst({ orderBy: { position: "desc" } });
  await prisma.introStep.create({
    data: {
      position: (last?.position ?? 1) + 1,
      templateId,
      minDelayMinutes,
      atSendTime: formData.get("atSendTime") === "on",
    },
  });
  return ok(`Erstnachricht hinzugefügt.${replanned(await replanQueuedIntroMessages(prisma))}`);
}

/** Removes an opening message; the following ones move up. */
export async function deleteIntroStep(id: string): Promise<ActionState> {
  await requireAdmin();
  const step = await prisma.introStep.findUnique({ where: { id } });
  if (!step) return { ok: false, message: "Nicht gefunden." };
  const rest = await prisma.introStep.findMany({
    where: { position: { gt: step.position } },
    orderBy: { position: "asc" },
  });
  await prisma.$transaction([
    prisma.introStep.delete({ where: { id } }),
    // Two passes avoid clashes with the unique position
    ...rest.map((r) =>
      prisma.introStep.update({ where: { id: r.id }, data: { position: -r.position } }),
    ),
    ...rest.map((r) =>
      prisma.introStep.update({ where: { id: r.id }, data: { position: r.position - 1 } }),
    ),
  ]);
  return ok(`Erstnachricht entfernt.${replanned(await replanQueuedIntroMessages(prisma))}`);
}

/** Switches an opening message between "at the next send time" and "right after the delay". */
export async function toggleIntroStepSendTime(id: string): Promise<ActionState> {
  await requireAdmin();
  const step = await prisma.introStep.findUnique({ where: { id } });
  if (!step) return { ok: false, message: "Nicht gefunden." };
  await prisma.introStep.update({ where: { id }, data: { atSendTime: !step.atSendTime } });
  const count = await replanQueuedIntroMessages(prisma);
  return ok(
    (step.atSendTime
      ? "Geht jetzt direkt nach der Wartezeit raus."
      : "Geht jetzt zur nächsten Sendezeit raus.") + replanned(count),
  );
}
