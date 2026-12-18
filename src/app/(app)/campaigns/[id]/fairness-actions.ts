"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { DIRECT_CAMPAIGN_ID } from "@/lib/campaigns/campaigns";
import { prisma } from "@/lib/db";
import { normalizeShares } from "@/lib/scheduling/fairness";

/** Shares and evaluation window of one campaign (only its consultations count). */
export async function updateFairness(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  if (campaignId === DIRECT_CAMPAIGN_ID)
    return { ok: false, message: "Ohne Kampagne gibt es keine faire Verteilung." };
  if (!(await prisma.campaign.findUnique({ where: { id: campaignId } })))
    return { ok: false, message: "Kampagne nicht gefunden." };
  const windowDays = Number(formData.get("windowDays"));
  if (!Number.isInteger(windowDays) || windowDays < 7 || windowDays > 365) {
    return { ok: false, message: "Zeitraum muss zwischen 7 und 365 Tagen liegen." };
  }

  const profiles = await prisma.tattooerProfile.findMany({
    where: { user: { active: true } },
    select: { id: true },
  });
  const raw = profiles.map((p) => {
    const value = Number(String(formData.get(`share_${p.id}`) ?? "").replace(",", "."));
    return Number.isFinite(value) && value >= 0 ? value : NaN;
  });
  if (raw.some(Number.isNaN)) return { ok: false, message: "Anteile müssen Zahlen ≥ 0 sein." };
  if (raw.every((v) => v === 0))
    return { ok: false, message: "Mindestens ein Anteil muss größer als 0 sein." };

  // Store normalised percentages so the saved values always sum to 100.
  const shares = normalizeShares(raw);
  await prisma.$transaction([
    ...profiles.map((p, i) =>
      prisma.fairnessShare.upsert({
        where: { campaignId_tattooerId: { campaignId, tattooerId: p.id } },
        update: { weight: Math.round(shares[i] * 1000) / 10 },
        create: { campaignId, tattooerId: p.id, weight: Math.round(shares[i] * 1000) / 10 },
      }),
    ),
    prisma.campaign.update({ where: { id: campaignId }, data: { fairnessWindowDays: windowDays } }),
  ]);
  revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true, message: "Gespeichert. Anteile wurden auf 100 % normiert." };
}
