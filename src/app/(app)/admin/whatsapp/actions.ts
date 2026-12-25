"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { isLocalDate, parseTimeOfDay } from "@/lib/time";
import { loadMessagingSettings, pauseSending } from "@/lib/whatsapp/messaging";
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

/** First contact (all campaigns): right away or at send times, quiet hours. */
export async function updateFirstContactSettings(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const start = String(formData.get("quietHoursStart") ?? "21:00");
  const end = String(formData.get("quietHoursEnd") ?? "08:00");
  for (const t of [start, end])
    if (parseTimeOfDay(t) === null) return { ok: false, message: `Ungültige Uhrzeit „${t}“.` };
  await loadMessagingSettings(prisma);
  await prisma.messagingSettings.update({
    where: { id: 1 },
    data: {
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
