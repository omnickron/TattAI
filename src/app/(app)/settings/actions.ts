"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { isStartPage, START_PAGES } from "@/lib/users/start-page";

export async function setStartPageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const value = formData.get("startPage");
  if (!isStartPage(value)) return { ok: false, message: "Bitte Übersicht oder Kalender wählen." };
  await prisma.user.update({ where: { id: user.id }, data: { startPage: value } });
  revalidatePath("/settings");
  revalidatePath("/admin/settings");
  const label = START_PAGES.find((p) => p.value === value)!.label;
  return { ok: true, message: `Die App startet ab jetzt mit: ${label}.` };
}
