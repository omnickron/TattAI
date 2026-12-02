import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listChats } from "@/lib/leads/chats";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());
beforeEach(() => resetDatabase(prisma));

const NOW = new Date("2026-12-02T12:00:00Z");
const ago = (h: number) => new Date(NOW.getTime() - h * 3600_000);

async function lead(name: string, data: Record<string, unknown> = {}) {
  return prisma.lead.create({
    data: { source: "META_LEAD_AD", name, status: "IN_CHAT", ...data },
  });
}
const msg = (leadId: string, h: number, direction: "INBOUND" | "OUTBOUND", body: string) =>
  prisma.message.create({ data: { leadId, direction, body, sentAt: ago(h) } });

const admin = { isAdmin: true, tattooerId: null };
const run = (filter: Parameters<typeof listChats>[1]["filter"], extra = {}) =>
  listChats(prisma, {
    leadScope: { isTest: false },
    scope: admin,
    filter,
    page: 1,
    now: NOW,
    ...extra,
  });

describe("chat list", () => {
  it("shows the newest conversation first with its last message and hints", async () => {
    const a = await lead("Anna", { lastInboundAt: ago(30) });
    const b = await lead("Ben", {
      lastInboundAt: ago(1),
      botEnabled: false,
      manualUnreadAt: ago(1),
    });
    const c = await lead("Cem");
    await lead("Ohne Chat");
    await lead("Test", { isTest: true }).then((t) => msg(t.id, 0, "INBOUND", "x"));
    await msg(a.id, 30, "INBOUND", "Hallo");
    await msg(a.id, 2, "OUTBOUND", "Wie sieht's aus?");
    await msg(b.id, 1, "INBOUND", "Passt Freitag?");
    await msg(c.id, 5, "OUTBOUND", "Erstkontakt");

    const all = await run("alle");
    expect(all.total).toBe(3);
    expect(all.chats.map((x) => [x.name, x.last?.body, x.windowOpen])).toEqual([
      ["Ben", "Passt Freitag?", true],
      ["Anna", "Wie sieht's aus?", false],
      ["Cem", "Erstkontakt", false],
    ]);
    expect((await run("neu")).chats.map((x) => x.name)).toEqual(["Ben"]);
    expect((await run("manuell")).chats.map((x) => x.name)).toEqual(["Ben"]);
    expect((await run("offen")).chats.map((x) => x.name)).toEqual(["Ben"]);
    expect((await run("alle", { q: "ann" })).chats.map((x) => x.name)).toEqual(["Anna"]);
  });

  it("lists open handovers and respects the tattooer's scope", async () => {
    const a = await lead("Anna", { botHandoverAt: ago(1), botEnabled: false });
    const b = await lead("Ben", { botHandoverAt: ago(2), botHandoverResolvedAt: ago(1) });
    await msg(a.id, 1, "INBOUND", "Hilfe");
    await msg(b.id, 2, "INBOUND", "Danke");
    expect((await run("hilfe")).chats.map((x) => x.name)).toEqual(["Anna"]);
    const none = await listChats(prisma, {
      leadScope: { id: "__none__" },
      scope: { isAdmin: false, tattooerId: "t1" },
      filter: "alle",
      page: 1,
      now: NOW,
    });
    expect(none.total).toBe(0);
  });
});
