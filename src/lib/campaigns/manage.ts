/** Creating and editing campaigns and their Meta lead forms (admin). */
import type { CampaignStatus, PrismaClient } from "@/generated/prisma/client";
import { DIRECT_CAMPAIGN_ID } from "./campaigns";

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

async function metaCampaign(prisma: Db, id: string) {
  const c = await prisma.campaign.findUnique({ where: { id } });
  if (!c) throw new CampaignError("Kampagne nicht gefunden.");
  if (c.kind !== "META" || c.id === DIRECT_CAMPAIGN_ID)
    throw new CampaignError("„Ohne Kampagne“ lässt sich hier nicht ändern.");
  return c;
}

export async function updateCampaign(
  prisma: Db,
  id: string,
  input: { name: string; description?: string; status: CampaignStatus },
) {
  const c = await metaCampaign(prisma, id);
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
