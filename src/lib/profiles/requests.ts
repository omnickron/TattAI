/**
 * "Termin anfragen" on a public tattooer profile (decision of 26.12.2026): creates the contact
 * (same number = same person) and a new inquiry in the fixed campaign "Profil", assigned to
 * that tattooer. The bot is off there; the first contact template of the campaign goes out
 * like for Meta leads, because the form collects the WhatsApp consent.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { PROFILE_CAMPAIGN_ID } from "@/lib/campaigns/campaigns";
import { contactIdFor } from "@/lib/contacts/contacts";
import { knownCustomerFields, stopOlderOpenings } from "@/lib/contacts/known-customer";
import { normalizePhone } from "@/lib/phone";
import { pushToUsers, type PushSender } from "@/lib/push";

export const profileConsentText = (name: string) =>
  `Ich bin einverstanden, dass mich ${name} bzw. das Studio unter der angegebenen Nummer per WhatsApp kontaktiert, um meine Anfrage zu besprechen und einen Beratungstermin zu vereinbaren. Ich kann die Einwilligung jederzeit widerrufen, z. B. mit „STOP“ per WhatsApp.`;

export interface ProfileRequestInput {
  slug: string;
  name: string;
  phone: string;
  email: string;
  idea: string;
  consent: boolean;
  /** Hidden field; filled only by bots */
  website: string;
}

export type ProfileRequestResult = { ok: true } | { ok: false; message: string };

/** The fixed campaign exists after the migration; re-created if someone removed it. */
async function ensureProfileCampaign(prisma: PrismaClient) {
  await prisma.campaign.upsert({
    where: { id: PROFILE_CAMPAIGN_ID },
    update: {},
    create: { id: PROFILE_CAMPAIGN_ID, name: "Profil", kind: "META", botEnabled: false },
  });
}

export async function createProfileRequest(
  deps: { prisma: PrismaClient; push?: PushSender },
  input: ProfileRequestInput,
  now = new Date(),
): Promise<ProfileRequestResult> {
  const { prisma } = deps;
  // Bots fill the hidden field: pretend success, store nothing
  if (input.website.trim()) return { ok: true };
  const profile = await prisma.publicProfile.findFirst({
    where: {
      slug: input.slug,
      published: true,
      requestsEnabled: true,
      tattooer: { user: { active: true } },
    },
    select: { displayName: true, tattooerId: true, tattooer: { select: { userId: true } } },
  });
  if (!profile) return { ok: false, message: "Anfragen sind hier gerade nicht möglich." };

  const name = input.name.trim().slice(0, 100);
  if (!name) return { ok: false, message: "Bitte gib deinen Namen an." };
  const phone = normalizePhone(input.phone);
  if (!phone.valid) return { ok: false, message: "Bitte gib eine gültige Handynummer an." };
  const email = input.email.trim().toLowerCase().slice(0, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { ok: false, message: "Die E-Mail-Adresse ist ungültig." };
  if (!input.consent)
    return {
      ok: false,
      message: "Bitte bestätige, dass wir dich per WhatsApp kontaktieren dürfen.",
    };

  // The same person asked this tattooer within the last hour: no second inquiry
  const recent = await prisma.lead.findFirst({
    where: {
      source: "PROFILE",
      phoneE164: phone.e164,
      assignedTattooerId: profile.tattooerId,
      createdAt: { gte: new Date(now.getTime() - 60 * 60_000) },
    },
    select: { id: true },
  });
  if (recent) return { ok: true };

  await ensureProfileCampaign(prisma);
  const contactId = await contactIdFor(prisma, { name, phoneE164: phone.e164, email });
  const known = await knownCustomerFields(prisma, contactId, now);
  const idea = input.idea.trim().slice(0, 2000);
  const lead = await prisma.lead.create({
    data: {
      source: "PROFILE",
      campaignId: PROFILE_CAMPAIGN_ID,
      contactId,
      name,
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      phoneValid: true,
      email: email || null,
      whatsappConsent: true,
      whatsappConsentAt: now,
      whatsappConsentText: profileConsentText(profile.displayName),
      tattooSummary: idea ? { notes: idea } : undefined,
      status: "NEW",
      ...known,
      // Always the tattooer whose profile it is
      assignedTattooerId: profile.tattooerId,
    },
    select: { id: true },
  });
  await stopOlderOpenings(prisma, lead.id);
  if (deps.push)
    await pushToUsers(prisma, deps.push, [profile.tattooer.userId], {
      title: "Neue Anfrage über dein Profil",
      body: idea ? `${name}: ${idea.slice(0, 120)}` : name,
      url: `/leads/${lead.id}`,
      tag: `profile-request-${lead.id}`,
    }).catch((err) => console.error("[profile-request] push failed:", err));
  return { ok: true };
}
