/** Creating and editing campaigns and their Meta lead forms (admin). */
import type { CampaignStatus, PrismaClient } from "@/generated/prisma/client";
import { DIRECT_CAMPAIGN_ID, PROFILE_CAMPAIGN_ID } from "./campaigns";

export class CampaignError extends Error {}

type Db = Pick<PrismaClient, "campaign" | "campaignForm" | "$transaction">;

const cleanName = (name: string) => {
  const n = name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!n) throw new CampaignError("Bitte einen Namen eingeben.");
  return n;
};

/** Meta form ids are numeric strings. */
export function cleanFormId(raw: string) {
  const id = raw.trim();
  if (!/^\d{5,25}$/.test(id))
    throw new CampaignError(
      "Die Formular-ID besteht nur aus Ziffern (aus dem Meta-Werbeanzeigenmanager).",
    );
  return id;
}

export async function createCampaign(prisma: Db, input: { name: string; description?: string }) {
  const name = cleanName(input.name);
  const isFirst = !(await prisma.campaign.findFirst({ where: { kind: "META" } }));
  return prisma.campaign.create({
    data: {
      name,
      description: input.description?.trim() || null,
      // The first Meta campaign also takes leads from forms nobody assigned yet
      isFallback: isFirst,
    },
  });
}

/**
 * New campaign as a copy of an existing one: opening messages, voice memo, follow-ups,
 * reminders, messages after the consultation, bot notes and fairness. Meta forms are not
 * copied (a form belongs to exactly one campaign). The source must be a Meta campaign.
 */
export async function copyCampaign(
  prisma: PrismaClient,
  sourceId: string,
  input: { name: string; description?: string },
) {
  const name = cleanName(input.name);
  const src = await prisma.campaign.findUnique({
    where: { id: sourceId },
    include: {
      introSteps: true,
      followUpSteps: true,
      reminderRules: true,
      afterConsultationRules: true,
      fairnessShares: true,
    },
  });
  if (!src || src.kind !== "META") throw new CampaignError("Vorlage-Kampagne nicht gefunden.");
  return prisma.$transaction(async (tx) => {
    const c = await tx.campaign.create({
      data: {
        name,
        description: input.description?.trim() || null,
        firstContactTemplateId: src.firstContactTemplateId,
        firstReplyVoiceMemoId: src.firstReplyVoiceMemoId,
        botNotes: src.botNotes,
        botEnabled: src.botEnabled,
        fairnessWindowDays: src.fairnessWindowDays,
      },
    });
    const campaignId = c.id;
    await tx.introStep.createMany({
      data: src.introSteps.map((s) => ({
        campaignId,
        position: s.position,
        templateId: s.templateId,
        minDelayMinutes: s.minDelayMinutes,
        atSendTime: s.atSendTime,
      })),
    });
    await tx.followUpStep.createMany({
      data: src.followUpSteps.map((s) => ({
        campaignId,
        position: s.position,
        delayHours: s.delayHours,
        templateId: s.templateId,
      })),
    });
    await tx.reminderRule.createMany({
      data: src.reminderRules.map((r) => ({
        campaignId,
        hoursBefore: r.hoursBefore,
        templateId: r.templateId,
        phoneTemplateId: r.phoneTemplateId,
      })),
    });
    await tx.afterConsultationRule.createMany({
      data: src.afterConsultationRules.map((r) => ({
        campaignId,
        hoursAfter: r.hoursAfter,
        condition: r.condition,
        templateId: r.templateId,
      })),
    });
    await tx.fairnessShare.createMany({
      data: src.fairnessShares.map((f) => ({
        campaignId,
        tattooerId: f.tattooerId,
        weight: f.weight,
      })),
    });
    return c;
  });
}

async function metaCampaign(prisma: Db, id: string) {
  const c = await prisma.campaign.findUnique({ where: { id } });
  if (!c) throw new CampaignError("Kampagne nicht gefunden.");
  if (c.kind !== "META" || c.id === DIRECT_CAMPAIGN_ID)
    throw new CampaignError("„Ohne Kampagne“ lässt sich hier nicht ändern.");
  return c;
}

/** Extra knowledge for the bot in chats of this campaign. */
export async function updateBotNotes(prisma: Db, id: string, notes: string) {
  await metaCampaign(prisma, id);
  const botNotes = notes.trim().slice(0, 6000) || null;
  return prisma.campaign.update({ where: { id }, data: { botNotes } });
}

/** Bot on/off for a whole campaign (off: every customer reply is handed over to the team). */
export async function setCampaignBot(prisma: PrismaClient, id: string, enabled: boolean) {
  const campaign = await prisma.campaign.findUnique({ where: { id }, select: { kind: true } });
  if (!campaign || campaign.kind !== "META")
    throw new CampaignError("Der Bot lässt sich nur für Meta-Kampagnen schalten.");
  return prisma.campaign.update({ where: { id }, data: { botEnabled: enabled } });
}

export async function updateCampaign(
  prisma: Db,
  id: string,
  input: { name: string; description?: string; status: CampaignStatus },
) {
  const c = await metaCampaign(prisma, id);
  if (c.id === PROFILE_CAMPAIGN_ID && input.status === "ARCHIVED")
    throw new CampaignError("Die Kampagne „Profil“ gibt es immer – pausieren geht, beenden nicht.");
  if (c.isFallback && input.status === "ARCHIVED")
    throw new CampaignError(
      "Diese Kampagne nimmt Leads aus nicht zugeordneten Formularen auf. Bitte zuerst eine andere Kampagne dafür wählen.",
    );
  return prisma.campaign.update({
    where: { id },
    data: {
      name: cleanName(input.name),
      description: input.description?.trim() || null,
      status: input.status,
    },
  });
}

/** Leads from forms no campaign claims go to this campaign (exactly one). */
export async function setFallbackCampaign(prisma: Db, id: string) {
  const c = await metaCampaign(prisma, id);
  if (c.id === PROFILE_CAMPAIGN_ID)
    throw new CampaignError("„Profil“ nimmt nur Anfragen von den Profilseiten auf.");
  if (c.status === "ARCHIVED")
    throw new CampaignError("Eine beendete Kampagne kann keine neuen Leads aufnehmen.");
  await prisma.$transaction([
    prisma.campaign.updateMany({ where: { isFallback: true }, data: { isFallback: false } }),
    prisma.campaign.update({ where: { id }, data: { isFallback: true } }),
  ]);
}

/** Assigns a Meta lead form to a campaign (new or moved). Existing leads stay where they are. */
export async function assignForm(
  prisma: Db,
  input: { metaFormId: string; campaignId: string; label?: string | null },
) {
  await metaCampaign(prisma, input.campaignId);
  if (input.campaignId === PROFILE_CAMPAIGN_ID)
    throw new CampaignError("„Profil“ nimmt keine Meta-Formulare auf.");
  // Forms already known (from a lead) keep their id as Meta sent it; new ones are checked
  const known = await prisma.campaignForm.findUnique({
    where: { metaFormId: input.metaFormId.trim() },
  });
  const metaFormId = known ? known.metaFormId : cleanFormId(input.metaFormId);
  const label = input.label?.trim().slice(0, 80) || null;
  return prisma.campaignForm.upsert({
    where: { metaFormId },
    update: {
      campaignId: input.campaignId,
      autoAssigned: false,
      ...(input.label !== undefined ? { label } : {}),
    },
    create: { metaFormId, campaignId: input.campaignId, label },
  });
}

export async function removeForm(prisma: Db, metaFormId: string) {
  await prisma.campaignForm.delete({ where: { metaFormId } });
}
