import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { loadCustomerCard } from "@/lib/contacts/card";
import {
  cleanInstagram,
  contactIdFor,
  linkLeadsWithoutContact,
  relinkLead,
  styleSuggestion,
} from "@/lib/contacts/contacts";
import { PhotoError, removeContactIfEmpty, saveContactPhoto } from "@/lib/contacts/photos";
import { purgeStaleLeads } from "@/lib/leads/retention";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const PHONE = "+4915112345678";

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(() => prisma.$disconnect());

async function lead(data: Record<string, unknown> = {}) {
  return prisma.lead.create({
    data: { source: "META_LEAD_AD", name: "Lena", phoneE164: PHONE, phoneValid: true, ...data },
  });
}

async function tattooer(name: string) {
  const u = await prisma.user.create({
    data: {
      name,
      email: `${name}@example.com`,
      role: "TATTOOER",
      tattooerProfile: { create: {} },
    },
    include: { tattooerProfile: true },
  });
  return u.tattooerProfile!.id;
}

describe("contacts", () => {
  it("puts inquiries with the same number into one contact", async () => {
    const a = await contactIdFor(prisma, { name: "Lena", phoneE164: PHONE });
    const b = await contactIdFor(prisma, { name: "Lena M.", phoneE164: PHONE, email: "l@x.de" });
    expect(b).toBe(a);
    expect(await prisma.contact.findUnique({ where: { id: a } })).toMatchObject({
      name: "Lena",
      email: "l@x.de",
    });
    const c = await contactIdFor(prisma, { name: "Ohne Nummer" });
    const d = await contactIdFor(prisma, { name: "Ohne Nummer" });
    expect(c).not.toBe(d);
  });

  it("links leftovers and follows a changed number", async () => {
    const first = await lead({ campaignId: "gewinnspiel" });
    const second = await lead({ campaignId: "direct", phoneE164: "+4915199999999" });
    expect(await linkLeadsWithoutContact(prisma)).toBe(2);
    const [x, y] = await Promise.all(
      [first, second].map((l) => prisma.lead.findUniqueOrThrow({ where: { id: l.id } })),
    );
    expect(x.contactId).not.toBe(y.contactId);

    // Second inquiry gets the number of the first: same person, its old contact is removed
    await prisma.lead.update({ where: { id: second.id }, data: { phoneE164: PHONE } });
    expect(await relinkLead(prisma, second.id)).toBe(x.contactId);
    expect(await prisma.contact.findUnique({ where: { id: y.contactId! } })).toBeNull();

    // Only inquiry of a contact and a free number: the contact keeps its id
    const third = await lead({ phoneE164: "+4915177777777" });
    const own = await relinkLead(prisma, third.id);
    await prisma.lead.update({ where: { id: third.id }, data: { phoneE164: "+4915188888888" } });
    expect(await relinkLead(prisma, third.id)).toBe(own);
    expect(await prisma.contact.findUnique({ where: { id: own! } })).toMatchObject({
      phoneE164: "+4915188888888",
    });
  });

  it("removes the contact with the last inquiry (retention)", async () => {
    const contactId = await contactIdFor(prisma, { name: "Lena", phoneE164: PHONE });
    const old = new Date("2020-01-01T00:00:00Z");
    await lead({ contactId, createdAt: old, statusChangedAt: old });
    const res = await purgeStaleLeads(prisma, {
      now: new Date("2026-12-18T00:00:00Z"),
      deleteFiles: async () => {},
    });
    expect(res.deleted).toBe(1);
    expect(await prisma.contact.count()).toBe(0);
    expect(await removeContactIfEmpty(prisma, "ct_missing")).toBe(false);
  });

  it("cleans Instagram names and suggests the style from the tattoo idea", () => {
    expect(cleanInstagram("@lena.ink")).toBe("lena.ink");
    expect(cleanInstagram("https://www.instagram.com/lena_ink/")).toBe("lena_ink");
    expect(cleanInstagram("")).toBeNull();
    expect(cleanInstagram("lena ink!")).toBe("invalid");
    expect(styleSuggestion([null, { stil: " Fineline " }, { stil: "Old School" }])).toBe(
      "Fineline",
    );
  });
});

describe("Kundenkarte", () => {
  it("sums revenue over all inquiries, finds the favourite and limits tattooers", async () => {
    const alex = await tattooer("alex");
    const kim = await tattooer("kim");
    const contactId = await contactIdFor(prisma, { name: "Lena", phoneE164: PHONE });
    const a = await lead({
      contactId,
      campaignId: "gewinnspiel",
      tattooSummary: { stil: "Fineline" },
    });
    const b = await lead({ contactId, campaignId: "direct" });
    const at = (d: string) => new Date(`2026-11-${d}T10:00:00Z`);
    const ca = await prisma.consultation.create({
      data: {
        leadId: a.id,
        tattooerId: alex,
        startsAt: at("02"),
        endsAt: at("02"),
        status: "HELD",
        tattooBooked: true,
        tattooBookings: {
          create: [
            { date: at("10"), amountCents: 30000, finalAmountCents: 35000, attendance: "ATTENDED" },
            { date: at("20"), amountCents: 20000, depositCents: 5000, attendance: "NO_SHOW" },
          ],
        },
      },
    });
    await prisma.consultation.create({
      data: {
        leadId: b.id,
        tattooerId: kim,
        startsAt: at("05"),
        endsAt: at("05"),
        status: "HELD",
        tattooBookings: { create: [{ date: at("25"), amountCents: 10000, cancelled: true }] },
      },
    });
    const admin = { id: "admin", role: "ADMIN" } as unknown as CurrentUser;
    const card = (await loadCustomerCard(prisma, admin, contactId))!;
    expect(card.leads).toHaveLength(2);
    expect(card.revenueCents).toBe(35000 + 5000);
    expect(card.favorite).toMatchObject({ id: alex, manual: false });
    expect(card.styleSuggestion).toBe("Fineline");
    expect(card.origin.campaign).toBe("Gewinnspiel");

    await prisma.contact.update({ where: { id: contactId }, data: { favoriteTattooerId: kim } });
    expect((await loadCustomerCard(prisma, admin, contactId))!.favorite).toMatchObject({
      id: kim,
      manual: true,
    });

    // Kim only sees the inquiry with her consultation
    const kimUser = { id: "kim", role: "TATTOOER", tattooerProfile: { id: kim } };
    const limited = (await loadCustomerCard(prisma, kimUser as unknown as CurrentUser, contactId))!;
    expect(limited.leads.map((l) => l.id)).toEqual([b.id]);
    expect(limited.revenueCents).toBe(0);
    expect(limited.consultations.some((c) => c.id === ca.id)).toBe(false);
  });

  it("stores photos privately and checks the type", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "needl-photos-"));
    try {
      const contactId = await contactIdFor(prisma, { name: "Lena", phoneE164: PHONE });
      await lead({ contactId });
      const photo = await saveContactPhoto(
        prisma,
        { contactId, data: Buffer.from([1, 2, 3]), mimeType: "image/jpeg", caption: "Fertig" },
        dir,
      );
      expect(photo.storagePath).toMatch(new RegExp(`^contacts/${contactId}/.+\\.jpg$`));
      expect(await readdir(path.join(dir, "contacts", contactId))).toHaveLength(1);
      await expect(
        saveContactPhoto(prisma, { contactId, data: Buffer.from("x"), mimeType: "text/html" }, dir),
      ).rejects.toBeInstanceOf(PhotoError);
      // Contact still has an inquiry: stays; without inquiries it goes with its files
      expect(await removeContactIfEmpty(prisma, contactId, dir)).toBe(false);
      await prisma.lead.deleteMany();
      expect(await removeContactIfEmpty(prisma, contactId, dir)).toBe(true);
      expect(await prisma.contactPhoto.count()).toBe(0);
      await expect(readdir(path.join(dir, "contacts", contactId))).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
