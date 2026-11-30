import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadPinnedLeads, pinLead, unpinLead } from "@/lib/leads/pins";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());
beforeEach(() => resetDatabase(prisma));

async function setup() {
  const admin = await prisma.user.create({
    data: { name: "Chefin", email: "chefin@example.com", role: "ADMIN" },
  });
  const lead = (name: string) =>
    prisma.lead.create({ data: { source: "MANUAL", name, status: "IN_CHAT" } });
  return { admin, a: await lead("Anna"), b: await lead("Ben"), c: await lead("Cem") };
}

describe("admin pin board", () => {
  it("pins with note and day, sorts by day and records notes", async () => {
    const { admin, a, b, c } = await setup();
    await pinLead(prisma, { leadId: a.id, note: "Zurückrufen", dueOn: null, userId: admin.id });
    await pinLead(prisma, {
      leadId: b.id,
      note: "Anrufen wegen Termin",
      dueOn: "2026-12-03",
      userId: admin.id,
    });
    await pinLead(prisma, {
      leadId: c.id,
      note: "Foto anfragen",
      dueOn: "2026-12-01",
      userId: admin.id,
    });
    expect((await loadPinnedLeads(prisma)).map((l) => l.name)).toEqual(["Cem", "Ben", "Anna"]);

    // Changing keeps the pin date, done removes it
    const first = await prisma.lead.findUniqueOrThrow({ where: { id: b.id } });
    await pinLead(prisma, {
      leadId: b.id,
      note: "Anrufen am Nachmittag",
      dueOn: null,
      userId: admin.id,
    });
    const changed = await prisma.lead.findUniqueOrThrow({ where: { id: b.id } });
    expect([changed.pinNote, changed.pinDueOn, changed.pinnedAt]).toEqual([
      "Anrufen am Nachmittag",
      null,
      first.pinnedAt,
    ]);
    expect(await unpinLead(prisma, { leadId: b.id, userId: admin.id })).toBe(true);
    expect(await unpinLead(prisma, { leadId: b.id, userId: admin.id })).toBe(false);
    expect((await loadPinnedLeads(prisma)).map((l) => l.name)).toEqual(["Cem", "Anna"]);

    const notes = await prisma.leadNote.findMany({
      where: { leadId: b.id },
      orderBy: { createdAt: "asc" },
    });
    expect(notes.map((n) => n.body)).toEqual([
      "Angepinnt: Anrufen wegen Termin (am 03.12.2026)",
      "Pin geändert: Anrufen am Nachmittag",
      "Pin erledigt: Anrufen am Nachmittag.",
    ]);
  });

  it("needs a note", async () => {
    const { admin, a } = await setup();
    await expect(
      pinLead(prisma, { leadId: a.id, note: "  ", dueOn: null, userId: admin.id }),
    ).rejects.toThrow(/Notiz/);
  });
});
