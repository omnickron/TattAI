"use server";

import { headers } from "next/headers";
import { submitConsent } from "@/lib/consent/records";
import { prisma } from "@/lib/db";

export async function submitConsentAction(
  token: string,
  _prev: { ok: boolean; message?: string } | null,
  formData: FormData,
) {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip");
  const input: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string") input[k] = v;
  return submitConsent(prisma, token, input, { ip });
}
