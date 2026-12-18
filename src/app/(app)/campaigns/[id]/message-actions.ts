"use server";

/**
 * Automatic WhatsApp messages of one campaign (decision of 18.12.2026): first contact,
 * further opening messages, voice memo after the reply, follow-ups, reminders and messages
 * after the consultation. All actions take the campaign id bound as first argument.
 */
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { replanQueuedIntroMessages } from "@/lib/whatsapp/messaging";

const ok = (campaignId: string, message: string): ActionState => {
  revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true, message };
};

async function campaignExists(id: string) {
  return Boolean(await prisma.campaign.findUnique({ where: { id }, select: { id: true } }));
}

const NOT_FOUND: ActionState = { ok: false, message: "Kampagne nicht gefunden." };

/** First contact template and voice memo after the first reply. */
export async function updateCampaignOpening(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  if (!(await campaignExists(campaignId))) return NOT_FOUND;
  const templateId = String(formData.get("firstContactTemplateId") ?? "");
  const voiceMemoId = String(formData.get("firstReplyVoiceMemoId") ?? "");
  if (templateId) {
    const t = await prisma.whatsAppTemplate.findFirst({
      where: { id: templateId, purpose: "FIRST_CONTACT" },
    });
    if (!t) return { ok: false, message: "Template für den Erstkontakt nicht gefunden." };
  }
  if (voiceMemoId && !(await prisma.voiceMemo.findUnique({ where: { id: voiceMemoId } })))
    return { ok: false, message: "Sprachnachricht nicht gefunden." };
  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      firstContactTemplateId: templateId || null,
      firstReplyVoiceMemoId: voiceMemoId || null,
    },
  });
  return ok(campaignId, "Gespeichert.");
}

/** Note when already planned opening messages were re-planned. */
const replanned = (count: number) =>
  count
    ? ` ${count === 1 ? "1 schon geplante Erstnachricht wird" : `${count} schon geplante Erstnachrichten werden`} mit den neuen Einstellungen neu eingeplant.`
    : "";

/** Adds a further opening message after the first contact (always sent, bot waits for it). */
export async function addIntroStep(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  if (!(await campaignExists(campaignId))) return NOT_FOUND;
  const minDelayMinutes = Number(formData.get("minDelayMinutes"));
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(minDelayMinutes) || minDelayMinutes < 0 || minDelayMinutes > 2880)
    return { ok: false, message: "Abstand: 0 bis 2880 Minuten." };
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: { in: ["FIRST_CONTACT", "FOLLOW_UP"] } },
  });
  if (!t) return { ok: false, message: "Bitte ein Template wählen." };
  const last = await prisma.introStep.findFirst({
    where: { campaignId },
    orderBy: { position: "desc" },
  });
  await prisma.introStep.create({
    data: {
      campaignId,
      position: (last?.position ?? 1) + 1,
      templateId,
      minDelayMinutes,
      atSendTime: formData.get("atSendTime") === "on",
    },
  });
  const count = await replanQueuedIntroMessages(prisma, campaignId);
  return ok(campaignId, `Erstnachricht hinzugefügt.${replanned(count)}`);
}

/** Removes an opening message; the following ones move up. */
export async function deleteIntroStep(campaignId: string, id: string): Promise<ActionState> {
  await requireAdmin();
  const step = await prisma.introStep.findFirst({ where: { id, campaignId } });
  if (!step) return { ok: false, message: "Nicht gefunden." };
  const rest = await prisma.introStep.findMany({
    where: { campaignId, position: { gt: step.position } },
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
  const count = await replanQueuedIntroMessages(prisma, campaignId);
  return ok(campaignId, `Erstnachricht entfernt.${replanned(count)}`);
}

/** Switches an opening message between "at the next send time" and "right after the delay". */
export async function toggleIntroStepSendTime(
  campaignId: string,
  id: string,
): Promise<ActionState> {
  await requireAdmin();
  const step = await prisma.introStep.findFirst({ where: { id, campaignId } });
  if (!step) return { ok: false, message: "Nicht gefunden." };
  await prisma.introStep.update({ where: { id }, data: { atSendTime: !step.atSendTime } });
  const count = await replanQueuedIntroMessages(prisma, campaignId);
  return ok(
    campaignId,
    (step.atSendTime
      ? "Geht jetzt direkt nach der Wartezeit raus."
      : "Geht jetzt zur nächsten Sendezeit raus.") + replanned(count),
  );
}

export async function addFollowUpStep(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  if (!(await campaignExists(campaignId))) return NOT_FOUND;
  const delayHours = Number(formData.get("delayHours"));
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(delayHours) || delayHours < 1 || delayHours > 24 * 30) {
    return { ok: false, message: "Wartezeit: 1 bis 720 Stunden." };
  }
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: "FOLLOW_UP" },
  });
  if (!t) return { ok: false, message: "Bitte ein Nachfass-Template wählen." };
  const count = await prisma.followUpStep.count({ where: { campaignId } });
  await prisma.followUpStep.create({
    data: { campaignId, position: count + 1, delayHours, templateId },
  });
  return ok(campaignId, "Schritt hinzugefügt.");
}

export async function deleteFollowUpStep(campaignId: string, id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.$transaction(async (tx) => {
    await tx.followUpStep.deleteMany({ where: { id, campaignId } });
    const rest = await tx.followUpStep.findMany({
      where: { campaignId },
      orderBy: { position: "asc" },
    });
    // Renumber in two passes to avoid unique conflicts.
    for (const [i, s] of rest.entries())
      await tx.followUpStep.update({ where: { id: s.id }, data: { position: 1000 + i } });
    for (const [i, s] of rest.entries())
      await tx.followUpStep.update({ where: { id: s.id }, data: { position: i + 1 } });
  });
  return ok(campaignId, "Schritt entfernt.");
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

export async function addReminderRule(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  if (!(await campaignExists(campaignId))) return NOT_FOUND;
  const hoursBefore = Number(formData.get("hoursBefore"));
  const templateId = String(formData.get("templateId") ?? "");
  if (!Number.isInteger(hoursBefore) || hoursBefore < 1 || hoursBefore > 24 * 14) {
    return { ok: false, message: "Abstand: 1 bis 336 Stunden vor dem Termin." };
  }
  const t = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, purpose: "REMINDER" },
  });
  if (!t) return { ok: false, message: "Bitte ein Erinnerungs-Template wählen." };
  if (
    await prisma.reminderRule.findUnique({
      where: { campaignId_hoursBefore: { campaignId, hoursBefore } },
    })
  ) {
    return { ok: false, message: "Für diesen Abstand gibt es schon eine Erinnerung." };
  }
  const phone = await phoneTemplateFrom(formData);
  if (!phone.ok) return phone.state;
  await prisma.reminderRule.create({
    data: { campaignId, hoursBefore, templateId, phoneTemplateId: phone.id },
  });
  return ok(campaignId, "Erinnerung hinzugefügt.");
}

/** Changes the text for phone consultations of an existing reminder. */
export async function updateReminderPhoneTemplate(
  campaignId: string,
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const phone = await phoneTemplateFrom(formData);
  if (!phone.ok) return phone.state;
  await prisma.reminderRule.updateMany({
    where: { id, campaignId },
    data: { phoneTemplateId: phone.id },
  });
  return ok(
    campaignId,
    phone.id
      ? "Gespeichert. Telefonberatungen bekommen ab jetzt diese Erinnerung."
      : "Gespeichert. Telefonberatungen bekommen dieselbe Erinnerung wie vor Ort.",
  );
}

export async function deleteReminderRule(campaignId: string, id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.reminderRule.deleteMany({ where: { id, campaignId } });
  return ok(campaignId, "Erinnerung entfernt.");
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

export async function addAfterRule(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  if (!(await campaignExists(campaignId))) return NOT_FOUND;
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
      where: { campaignId_hoursAfter_condition: { campaignId, hoursAfter, condition } },
    })
  ) {
    return { ok: false, message: "Diese Nachricht gibt es für diesen Anlass und Abstand schon." };
  }
  await prisma.afterConsultationRule.create({
    data: { campaignId, hoursAfter, condition, templateId },
  });
  return ok(campaignId, "Nachricht nach dem Termin hinzugefügt.");
}

export async function deleteAfterRule(campaignId: string, id: string): Promise<ActionState> {
  await requireAdmin();
  const rule = await prisma.afterConsultationRule.findFirst({ where: { id, campaignId } });
  if (!rule) return { ok: false, message: "Nicht gefunden." };
  await prisma.$transaction([
    prisma.outboundMessage.updateMany({
      where: { afterRuleId: id, status: "QUEUED" },
      data: { status: "CANCELLED" },
    }),
    prisma.afterConsultationRule.delete({ where: { id } }),
  ]);
  return ok(campaignId, "Nachricht nach dem Termin entfernt.");
}
