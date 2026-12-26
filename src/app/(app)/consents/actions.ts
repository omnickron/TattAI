"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { consentLinkFor, consentUrl, ConsentError } from "@/lib/consent/records";
import { prisma } from "@/lib/db";
import { sendConsentLink } from "@/lib/consent/send";
import { createWhatsAppClient } from "@/lib/whatsapp/client";

export async function consentLinkAction(
  bookingId: string,
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const user = await requireUser();
  try {
    const token = await consentLinkFor(prisma, user, bookingId);
    revalidatePath("/leads/[id]", "page");
    return { ok: true, url: consentUrl(token) };
  } catch (err) {
    if (err instanceof ConsentError) return { ok: false, message: err.message };
    throw err;
  }
}

export async function sendConsentAction(
  bookingId: string,
): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  try {
    const r = await sendConsentLink({ prisma, whatsapp: createWhatsAppClient() }, user, bookingId);
    revalidatePath("/leads/[id]", "page");
    return {
      ok: true,
      message:
        r.via === "text"
          ? "Per WhatsApp gesendet."
          : "Per WhatsApp gesendet (mit der Vorlage, weil das 24-Stunden-Fenster zu ist).",
    };
  } catch (err) {
    if (err instanceof ConsentError) return { ok: false, message: err.message };
    throw err;
  }
}
