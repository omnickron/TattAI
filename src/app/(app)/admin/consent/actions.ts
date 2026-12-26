"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { ConsentError, saveConsentForm } from "@/lib/consent/records";

export async function saveConsentFormAction(input: {
  title: string;
  fields: unknown;
  messageText: string;
}): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  try {
    await saveConsentForm(prisma, input);
  } catch (err) {
    if (err instanceof ConsentError) return { ok: false, message: err.message };
    throw err;
  }
  revalidatePath("/admin/consent");
  return { ok: true, message: "Gespeichert." };
}
