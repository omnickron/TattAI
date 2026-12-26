import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createProfileRequest } from "@/lib/profiles/requests";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const now = new Date("2026-12-26T12:00:00Z");

beforeEach(() => resetDatabase(prisma));
afterAll(() => prisma.$disconnect());

async function kimWithProfile(over: { published?: boolean; requestsEnabled?: boolean } = {}) {
  const user = await prisma.user.create({
    data: {
      name: "Kim",
      email: "kim@example.com",
      role: "TATTOOER",
      tattooerProfile: { create: {} },
    },
    include: { tattooerProfile: true },
  });
  await prisma.publicProfile.create({
    data: {
      tattooerId: user.tattooerProfile!.id,
      slug: "kim",
      displayName: "Kim",
      published: over.published ?? true,
      requestsEnabled: over.requestsEnabled ?? true,
    },
  });
  return user.tattooerProfile!.id;
}

const form = {
  slug: "kim",
  name: "Lena Berg",
  phone: "0151 23456789",
  email: "",
  idea: "Kleine Rose am Handgelenk",
  consent: true,
  website: "",
};

describe("Termin anfragen on a public profile", () => {
  it("creates contact and inquiry in the campaign Profil, assigned to the tattooer", async () => {
    const kim = await kimWithProfile();
    expect(await createProfileRequest({ prisma }, form, now)).toEqual({ ok: true });
    const lead = await prisma.lead.findFirstOrThrow({ include: { campaign: true } });
    expect(lead).toMatchObject({
      source: "PROFILE",
      campaignId: "profile",
      assignedTattooerId: kim,
      phoneE164: "+4915123456789",
      status: "NEW",
      whatsappConsent: true,
      tattooSummary: { notes: "Kleine Rose am Handgelenk" },
    });
    expect(lead.campaign).toMatchObject({ name: "Profil", botEnabled: false });
    expect(lead.contactId).toBeTruthy();
    // Same person again within the hour: no second inquiry
    await createProfileRequest({ prisma }, form, new Date(now.getTime() + 60_000));
    expect(await prisma.lead.count()).toBe(1);
  });

  it("needs consent and a valid number, and ignores bots", async () => {
    await kimWithProfile();
    expect(await createProfileRequest({ prisma }, { ...form, consent: false }, now)).toMatchObject({
      ok: false,
    });
    expect(await createProfileRequest({ prisma }, { ...form, phone: "123" }, now)).toMatchObject({
      ok: false,
    });
    expect(await createProfileRequest({ prisma }, { ...form, website: "spam" }, now)).toEqual({
      ok: true,
    });
    expect(await prisma.lead.count()).toBe(0);
  });

  it("refuses unpublished profiles and switched off requests", async () => {
    await kimWithProfile({ requestsEnabled: false });
    expect(await createProfileRequest({ prisma }, form, now)).toMatchObject({ ok: false });
    expect(await prisma.lead.count()).toBe(0);
  });
});
