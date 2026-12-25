import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

/** The call list moved into each campaign (21.12.2026): old links go to the main campaign. */
export default async function OldCallListPage() {
  await requireAdmin();
  const campaign = await prisma.campaign.findFirst({
    where: { kind: "META" },
    orderBy: [{ isFallback: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  redirect(campaign ? `/campaigns/${campaign.id}?tab=anrufliste` : "/campaigns");
}
