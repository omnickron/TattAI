"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  assignForm,
  CampaignError,
  createCampaign,
  removeForm,
  setFallbackCampaign,
  updateCampaign,
} from "@/lib/campaigns/manage";

const STATUSES = ["ACTIVE", "PAUSED", "ARCHIVED"] as const;

function done(message: string, campaignId?: string): ActionState {
  revalidatePath("/campaigns", "layout");
  if (campaignId) revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true, message };
}

async function run(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CampaignError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function createCampaignAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  let id: string;
  try {
    ({ id } = await createCampaign(prisma, {
      name: String(formData.get("name") ?? ""),
      description: String(formData.get("description") ?? ""),
    }));
  } catch (err) {
    if (err instanceof CampaignError) return { ok: false, message: err.message };
    throw err;
  }
  revalidatePath("/campaigns", "layout");
  redirect(`/campaigns/${id}?tab=einstellungen`);
}

export async function updateCampaignAction(
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const status = String(formData.get("status") ?? "ACTIVE");
  if (!(STATUSES as readonly string[]).includes(status))
    return { ok: false, message: "Bitte einen Status wählen." };
  return run(async () => {
    await updateCampaign(prisma, id, {
      name: String(formData.get("name") ?? ""),
      description: String(formData.get("description") ?? ""),
      status: status as (typeof STATUSES)[number],
    });
    return done("Gespeichert.", id);
  });
}

export async function setFallbackAction(id: string): Promise<ActionState> {
  await requireAdmin();
  return run(async () => {
    await setFallbackCampaign(prisma, id);
    return done("Neue Formulare landen jetzt in dieser Kampagne.", id);
  });
}

export async function addFormAction(
  campaignId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  return run(async () => {
    await assignForm(prisma, {
      campaignId,
      metaFormId: String(formData.get("metaFormId") ?? ""),
      label: String(formData.get("label") ?? ""),
    });
    return done("Formular zugeordnet. Neue Leads daraus landen in dieser Kampagne.", campaignId);
  });
}

export async function moveFormAction(
  metaFormId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const campaignId = String(formData.get("campaignId") ?? "");
  return run(async () => {
    await assignForm(prisma, {
      campaignId,
      metaFormId,
      label: String(formData.get("label") ?? ""),
    });
    return done("Gespeichert. Neue Leads aus diesem Formular landen in der gewählten Kampagne.");
  });
}

export async function removeFormAction(metaFormId: string): Promise<ActionState> {
  await requireAdmin();
  await removeForm(prisma, metaFormId);
  return done(
    "Zuordnung entfernt. Neue Leads aus diesem Formular landen in der Kampagne für neue Formulare.",
  );
}
