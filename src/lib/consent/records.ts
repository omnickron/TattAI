/** Consent form storage, links per tattoo appointment and the customer's submission. */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import {
  checkAnswers,
  checkFormFields,
  DEFAULT_FIELDS,
  parseFields,
  type ConsentField,
} from "./form";

export class ConsentError extends Error {}

export const consentUrl = (
  token: string,
  appUrl = process.env.APP_URL ?? "http://localhost:3000",
) => `${appUrl.replace(/\/$/, "")}/sign/${token}`;

/** The studio's form; the default blocks until the studio saved its own. */
export async function loadConsentForm(prisma: PrismaClient) {
  const row = await prisma.consentForm.findUnique({ where: { id: 1 } });
  const fields = row ? parseFields(row.fields) : [];
  return {
    title: row?.title ?? "Einverständniserklärung",
    messageText: row?.messageText ?? null,
    fields: row ? fields : DEFAULT_FIELDS,
    saved: Boolean(row),
  };
}

export async function saveConsentForm(
  prisma: PrismaClient,
  input: { title: string; fields: unknown; messageText?: string },
) {
  const title = input.title.trim().slice(0, 120) || "Einverständniserklärung";
  const r = checkFormFields(input.fields);
  if (!r.ok) throw new ConsentError(r.message);
  if (!r.fields.some((f) => f.type !== "text"))
    throw new ConsentError("Das Formular braucht mindestens ein Feld zum Ausfüllen.");
  const messageText = input.messageText?.trim().slice(0, 1000) || null;
  if (messageText && !messageText.includes("{{Link}}"))
    throw new ConsentError("Die WhatsApp-Nachricht muss {{Link}} enthalten.");
  const data = { title, fields: r.fields as unknown as object, messageText };
  await prisma.consentForm.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
}

/** A link for this tattoo appointment (the open one is reused). Admin or the own tattooer. */
export async function consentLinkFor(prisma: PrismaClient, user: CurrentUser, bookingId: string) {
  const booking = await prisma.tattooBooking.findUnique({
    where: { id: bookingId },
    select: { cancelled: true, consultation: { select: { tattooerId: true } } },
  });
  if (!booking) throw new ConsentError("Tattoo-Termin nicht gefunden.");
  if (user.role !== "ADMIN" && booking.consultation.tattooerId !== user.tattooerProfile?.id)
    throw new ConsentError("Das ist nicht dein Termin.");
  if (booking.cancelled) throw new ConsentError("Der Termin ist abgesagt.");
  const open = await prisma.consentRecord.findFirst({
    where: { tattooBookingId: bookingId, submittedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (open) return open.token;
  const token = randomBytes(18).toString("base64url");
  await prisma.consentRecord.create({
    data: { token, tattooBookingId: bookingId, createdById: user.id },
  });
  return token;
}

/** What the public page shows for a link. */
export async function consentForToken(prisma: PrismaClient, token: string) {
  const rec = await prisma.consentRecord.findUnique({
    where: { token },
    select: {
      submittedAt: true,
      tattooBooking: {
        select: {
          date: true,
          startsAt: true,
          cancelled: true,
          consultation: {
            select: {
              lead: { select: { name: true } },
              tattooer: { select: { user: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });
  if (!rec || rec.tattooBooking.cancelled) return null;
  const form = await loadConsentForm(prisma);
  return {
    submitted: Boolean(rec.submittedAt),
    customerName: rec.tattooBooking.consultation.lead.name,
    tattooerName: rec.tattooBooking.consultation.tattooer.user.name,
    date: rec.tattooBooking.startsAt ?? rec.tattooBooking.date,
    ...form,
  };
}

export async function submitConsent(
  prisma: PrismaClient,
  token: string,
  input: Record<string, string>,
  meta: { ip?: string | null; now?: Date } = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  const rec = await prisma.consentRecord.findUnique({
    where: { token },
    select: { id: true, submittedAt: true, tattooBooking: { select: { cancelled: true } } },
  });
  if (!rec || rec.tattooBooking.cancelled)
    return { ok: false, message: "Dieser Link ist nicht mehr gültig." };
  if (rec.submittedAt) return { ok: false, message: "Das Formular wurde bereits abgeschickt." };
  const form = await loadConsentForm(prisma);
  const r = checkAnswers(form.fields, input);
  if (!r.ok) return r;
  // Only the first submission counts (two tabs at once)
  const { count } = await prisma.consentRecord.updateMany({
    where: { id: rec.id, submittedAt: null },
    data: {
      submittedAt: meta.now ?? new Date(),
      formTitle: form.title,
      fields: form.fields as unknown as object,
      answers: r.answers,
      signature: r.signature,
      submittedIp: meta.ip?.slice(0, 64) ?? null,
    },
  });
  if (!count) return { ok: false, message: "Das Formular wurde bereits abgeschickt." };
  return { ok: true };
}

/** A submitted record for the app (admin or the tattooer of the appointment). */
export async function consentRecordForUser(prisma: PrismaClient, user: CurrentUser, id: string) {
  const rec = await prisma.consentRecord.findUnique({
    where: { id },
    include: {
      tattooBooking: {
        select: {
          sessionNumber: true,
          date: true,
          startsAt: true,
          consultation: {
            select: {
              tattooerId: true,
              lead: { select: { id: true, name: true } },
              tattooer: { select: { user: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });
  if (!rec?.submittedAt) return null;
  const c = rec.tattooBooking.consultation;
  if (user.role !== "ADMIN" && c.tattooerId !== user.tattooerProfile?.id) return null;
  return { ...rec, fields: parseFields(rec.fields) as ConsentField[] };
}
