"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { completeEmbeddedSignup, SignupError } from "@/lib/whatsapp/embedded-signup";

export async function completeSignupAction(input: {
  code: string;
  wabaId: string;
  phoneNumberId: string;
}): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin();
  try {
    const r = await completeEmbeddedSignup(
      {
        prisma,
        user: { id: admin.id, name: admin.name },
        appUrl: process.env.APP_URL ?? "http://localhost:3000",
      },
      input,
    );
    revalidatePath("/admin/whatsapp");
    return {
      ok: true,
      message: r.registered
        ? "WhatsApp ist verbunden. Legt jetzt unter „Vorlagen“ eure Vorlagen an."
        : `WhatsApp ist verbunden, aber die Nummer ließ sich nicht registrieren (${r.note}). Bitte im WhatsApp Manager prüfen.`,
    };
  } catch (err) {
    if (err instanceof SignupError) return { ok: false, message: err.message };
    console.error("[signup] failed:", err);
    return { ok: false, message: "Verbinden fehlgeschlagen. Bitte später erneut versuchen." };
  }
}
