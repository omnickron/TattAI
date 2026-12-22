import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listedContactWhere } from "@/lib/leads/contact-filter";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
beforeEach(() => resetDatabase(prisma));
afterAll(() => prisma.$disconnect());

async function person(name: string, source: "META_LEAD_AD" | "MANUAL") {
  const contact = await prisma.contact.create({ data: { name } });
  return prisma.lead.create({
    data: {
      source,
      name,
      contactId: contact.id,
      campaignId: source === "MANUAL" ? "direct" : "gewinnspiel",
    },
  });
}

describe("main contact list (decision of 22.12.2026)", () => {
  it("lists booked people and everyone created by hand, not plain inquiries", async () => {
    const tattooer = await prisma.user.create({
      data: {
        name: "T",
        email: "t@example.com",
        role: "TATTOOER",
        tattooerProfile: { create: {} },
      },
      include: { tattooerProfile: true },
    });
    const booked = await person("Gebucht", "META_LEAD_AD");
    await prisma.consultation.create({
      data: {
        leadId: booked.id,
        tattooerId: tattooer.tattooerProfile!.id,
        startsAt: new Date("2026-12-28T10:00:00Z"),
        endsAt: new Date("2026-12-28T10:30:00Z"),
      },
    });
    await person("Von Hand", "MANUAL");
    await person("Nur Anfrage", "META_LEAD_AD");

    const listed = await prisma.lead.findMany({
      where: listedContactWhere,
      select: { name: true },
    });
    expect(listed.map((l) => l.name).sort()).toEqual(["Gebucht", "Von Hand"]);
  });
});
