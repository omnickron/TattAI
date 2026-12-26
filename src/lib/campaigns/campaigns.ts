/**
 * Campaigns (decision of 18.12.2026): several campaigns run at the same time over one
 * WhatsApp number. A lead belongs to exactly one campaign, found through its Meta lead form.
 * Contacts created by hand belong to the system campaign "Ohne Kampagne" (id "direct").
 */
import type { CampaignStatus, PrismaClient } from "@/generated/prisma/client";

/** System campaign for contacts created by hand ("Ohne Kampagne"). */
export const DIRECT_CAMPAIGN_ID = "direct";
/** "Profil": requests from the public tattooer profiles (system row, always there). */
export const PROFILE_CAMPAIGN_ID = "profile";

export const CAMPAIGN_STATUS_LABELS: Record<
  CampaignStatus,
  { label: string; tone: "green" | "amber" | "gray" }
> = {
  ACTIVE: { label: "Aktiv", tone: "green" },
  PAUSED: { label: "Pausiert", tone: "amber" },
  ARCHIVED: { label: "Beendet", tone: "gray" },
};

type Db = Pick<PrismaClient, "campaign" | "campaignForm">;

/**
 * Campaign of a new Meta lead: the campaign its form is assigned to. An unknown form is
 * assigned to the fallback campaign (and shows up there, so the admin can move it).
 */
export async function campaignForForm(
  prisma: Db,
  metaFormId: string | null,
  label?: string | null,
): Promise<string> {
  if (metaFormId) {
    const form = await prisma.campaignForm.findUnique({ where: { metaFormId } });
    if (form) return form.campaignId;
  }
  const fallback =
    (await prisma.campaign.findFirst({ where: { kind: "META", isFallback: true } })) ??
    (await prisma.campaign.findFirst({
      where: { kind: "META", status: { not: "ARCHIVED" }, NOT: { id: PROFILE_CAMPAIGN_ID } },
      orderBy: { createdAt: "desc" },
    }));
  if (!fallback) return DIRECT_CAMPAIGN_ID;
  if (metaFormId) {
    await prisma.campaignForm.upsert({
      where: { metaFormId },
      update: {},
      create: { metaFormId, campaignId: fallback.id, label: label ?? null, autoAssigned: true },
    });
    // A concurrent lead may have assigned it first: use whatever is stored now
    const stored = await prisma.campaignForm.findUnique({ where: { metaFormId } });
    if (stored) return stored.campaignId;
  }
  return fallback.id;
}

/** Campaigns for the menu and pickers: Meta campaigns (newest first), "Ohne Kampagne" last. */
export async function listCampaigns(
  prisma: Pick<PrismaClient, "campaign">,
  opts: { includeArchived?: boolean } = {},
) {
  const rows = await prisma.campaign.findMany({
    where: opts.includeArchived ? {} : { status: { not: "ARCHIVED" } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      kind: true,
      status: true,
      isFallback: true,
      firstContactTemplateId: true,
    },
  });
  return [...rows.filter((c) => c.kind === "META"), ...rows.filter((c) => c.kind !== "META")];
}
