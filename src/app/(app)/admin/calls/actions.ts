"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { recordCall } from "@/lib/leads/call-list";

/** After a call from the call list: reached, not reached, or take off the list. */
export async function recordCallAction(
  leadId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireAdmin();
  const result = String(formData.get("result") ?? "");
  if (result !== "REACHED" && result !== "NOT_REACHED" && result !== "REMOVE")
    return { ok: false, message: "Bitte ein Ergebnis wählen." };
  const exists = await prisma.lead.findFirst({
    where: { id: leadId, isTest: false },
    select: { id: true },
  });
  if (!exists) return { ok: false, message: "Kontakt nicht gefunden." };
  await recordCall(prisma, {
    leadId,
    userId: user.id,
    result,
    note: String(formData.get("note") ?? ""),
  });
  revalidatePath("/admin/calls");
  revalidatePath(`/leads/${leadId}`);
  return {
    ok: true,
    message:
      result === "REACHED"
        ? "Gespeichert – 30 Tage ausgeblendet."
        : result === "NOT_REACHED"
          ? "Gespeichert – in 2 Tagen wieder auf der Liste."
          : "Von der Liste genommen.",
  };
}
