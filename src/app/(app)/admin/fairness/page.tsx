import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { listCampaigns } from "@/lib/campaigns/campaigns";
import { prisma } from "@/lib/db";

/** Fairness is set per campaign now (decision of 18.12.2026); old links lead there. */
export default async function FairnessRedirect() {
  await requireAdmin();
  const campaigns = await listCampaigns(prisma);
  const target = campaigns.find((c) => c.isFallback) ?? campaigns[0];
  redirect(target ? `/campaigns/${target.id}?tab=fairness` : "/campaigns");
}
