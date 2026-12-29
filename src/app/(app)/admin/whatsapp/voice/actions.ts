"use server";

import { rm } from "node:fs/promises";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { voiceFilePath } from "@/lib/whatsapp/voice";

const PATH = "/admin/whatsapp/voice";

export async function deleteVoiceMemo(id: string): Promise<ActionState> {
  await requireAdmin();
  const memo = await prisma.voiceMemo.findUnique({ where: { id } });
  if (!memo) return { ok: false, message: "Nicht gefunden." };
  await prisma.voiceMemo.delete({ where: { id } });
  await rm(voiceFilePath(memo.storagePath), { force: true }).catch(() => undefined);
  await rm(`${voiceFilePath(memo.storagePath)}.play.m4a`, { force: true }).catch(() => undefined);
  revalidatePath(PATH);
  return { ok: true, message: "Sprachnachricht gelöscht." };
}

/** What is said in the recording (read by the bot), also for memos already sent. */
export async function updateVoiceMemoTranscript(
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const transcript = String(formData.get("transcript") ?? "")
    .trim()
    .slice(0, 2000);
  const fallbackText = String(formData.get("fallbackText") ?? "")
    .trim()
    .slice(0, 1000);
  await prisma.voiceMemo.update({
    where: { id },
    data: { transcript: transcript || null, fallbackText: fallbackText || null },
  });
  revalidatePath(PATH);
  return { ok: true, message: "Gespeichert." };
}
