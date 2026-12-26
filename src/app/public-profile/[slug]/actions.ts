"use server";

import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { createProfileRequest, type ProfileRequestResult } from "@/lib/profiles/requests";
import { createPushSender } from "@/lib/push";

// Simple per-address limit against form spam (per process; enough for one small server)
const hits = new Map<string, number[]>();
const LIMIT = 5;
const WINDOW_MS = 60 * 60_000;

export async function requestAppointmentAction(
  slug: string,
  _prev: ProfileRequestResult | null,
  formData: FormData,
): Promise<ProfileRequestResult> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "?";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT)
    return { ok: false, message: "Zu viele Anfragen – bitte versuch es später noch einmal." };
  hits.set(ip, [...recent, now]);

  const text = (k: string) => String(formData.get(k) ?? "");
  return createProfileRequest(
    { prisma, push: createPushSender() },
    {
      slug,
      name: text("name"),
      phone: text("phone"),
      email: text("email"),
      idea: text("idea"),
      consent: formData.get("consent") === "on",
      website: text("website"),
    },
  );
}
