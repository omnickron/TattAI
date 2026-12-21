"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE } from "@/lib/format";
import { recordCall } from "@/lib/leads/call-list";
import { BookingError, bookConsultation, createManualConsultation } from "@/lib/scheduling/booking";
import { schedulingDeps } from "@/lib/scheduling/deps";
import { isLocalDate, isQuarterHour, parseTimeOfDay, zonedTimeToUtc } from "@/lib/time";

/** After a call from the call list: reached, not reached, or take off the list. */
export async function recordCallAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const result = String(formData.get("result") ?? "");
  if (result !== "REACHED" && result !== "NOT_REACHED" && result !== "REMOVE")
    return { ok: false, message: "Bitte ein Ergebnis wählen." };
  const exists = await prisma.lead.findFirst({
    where: { id: leadId, isTest: false },
    select: { id: true },
  });
  if (!exists) return { ok: false, message: "Kontakt nicht gefunden." };
  await recordCall(prisma, {
    leadId,
    userId: user.id,
    result,
    note: String(formData.get("note") ?? ""),
  });
  revalidatePath("/campaigns", "layout");
  revalidatePath(`/leads/${leadId}`);
  return {
    ok: true,
    message:
      result === "REACHED"
        ? "Gespeichert – 30 Tage ausgeblendet."
        : result === "NOT_REACHED"
          ? "Versuch gezählt – bleibt auf der Liste."
          : "Von der Liste genommen.",
  };
}

const slotLabel = new Intl.DateTimeFormat("de-DE", {
  timeZone: APP_TIMEZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Reached on the phone and booked: creates the consultation (fair choice or the chosen
 * person) and records the call as reached, with the appointment in the note.
 */
export async function bookFromCallAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const date = String(formData.get("date") ?? "");
  const minute = parseTimeOfDay(String(formData.get("start") ?? ""));
  if (!isLocalDate(date) || minute === null || !isQuarterHour(minute) || minute >= 1440)
    return { ok: false, message: "Bitte Datum und Uhrzeit (Viertelstunden) wählen." };
  const startsAt = zonedTimeToUtc(date, minute, APP_TIMEZONE);
  const mode = formData.get("mode") === "PHONE" ? "PHONE" : "ON_SITE";
  const tattooerId = String(formData.get("tattooerId") ?? "");
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, isTest: false },
    select: { id: true },
  });
  if (!lead) return { ok: false, message: "Kontakt nicht gefunden." };
  let booked;
  try {
    booked = tattooerId
      ? await createManualConsultation(schedulingDeps(), {
          leadId,
          tattooerId,
          startsAt,
          mode,
          createdById: user.id,
          ignoreCalendarBusy: formData.get("force") === "1",
        })
      : await bookConsultation(schedulingDeps(), {
          leadId,
          startsAt,
          mode,
          createdById: user.id,
        });
  } catch (err) {
    if (err instanceof BookingError && err.code === "CALENDAR_BUSY")
      return { ok: false, confirm: true, message: err.message };
    if (err instanceof BookingError) return { ok: false, message: err.message };
    console.error("[calls] booking failed:", err);
    return { ok: false, message: "Unerwarteter Fehler beim Buchen." };
  }
  const who = await prisma.tattooerProfile.findUnique({
    where: { id: booked.tattooerId },
    select: { user: { select: { name: true } } },
  });
  const extra = String(formData.get("note") ?? "").trim();
  await recordCall(prisma, {
    leadId,
    userId: user.id,
    result: "REACHED",
    note: `Beratung gebucht: ${slotLabel.format(booked.startsAt)} Uhr bei ${who?.user.name ?? "?"}${extra ? ` – ${extra}` : ""}`,
  });
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/calendar");
  // The customer leaves the list (upcoming consultation): confirm at the top of the page
  const booked_lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { name: true, campaignId: true },
  });
  const name = booked_lead?.name;
  redirect(
    `/campaigns/${booked_lead?.campaignId ?? ""}?tab=anrufliste&gebucht=${encodeURIComponent(
      `${name ?? "Kunde"}: Beratung am ${slotLabel.format(booked.startsAt)} Uhr bei ${who?.user.name ?? "?"}`,
    )}`,
  );
}
