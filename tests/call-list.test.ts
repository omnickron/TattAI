import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  callPriority,
  callReasons,
  loadCallList,
  recordCall,
  type CallCandidate,
} from "@/lib/leads/call-list";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());
beforeEach(() => resetDatabase(prisma));

const NOW = new Date("2026-12-03T12:00:00Z");
const h = (hours: number) => new Date(NOW.getTime() - hours * 3600_000);
const msg = (direction: "INBOUND" | "OUTBOUND", body: string, hoursAgo: number, extra = {}) => ({
  direction,
  body,
  status: direction === "INBOUND" ? "received" : "read",
  errorCode: null,
  sentAt: h(hoursAgo),
  ...extra,
});
const base = (over: Partial<CallCandidate>): CallCandidate => ({
  status: "IN_CHAT",
  lastInboundAt: null,
  botHandoverAt: null,
  botHandoverResolvedAt: null,
  tattooSummary: null,
  messages: [],
  botModes: [],
  consultations: [],
  ...over,
});

describe("call list rules", () => {
  it("finds 'almost booked' when times were offered and the customer went quiet", () => {
    const c = base({
      messages: [
        msg("OUTBOUND", "Mo., 18.11. – 14:00 Uhr / Do. 17:00 – was passt dir besser?", 30),
        msg("INBOUND", "Eine Rose am Unterarm", 31),
      ],
      botModes: ["abschluss", "beratung"],
    });
    expect(callReasons(c, NOW)).toEqual(["ALMOST_BOOKED"]);
    // Not yet: quiet for less than a day
    expect(callReasons({ ...c, messages: [msg("OUTBOUND", "x", 5), ...c.messages] }, NOW)).toEqual(
      [],
    );
  });

  it("finds customers who said they would get back – after two days", () => {
    const c = base({
      messages: [
        msg("OUTBOUND", "Alles klar!", 70),
        msg("INBOUND", "Ich melde mich nächste Woche", 71),
      ],
    });
    expect(callReasons(c, NOW)).toEqual(["SAID_LATER"]);
    const fresh = base({ messages: [msg("INBOUND", "Muss noch überlegen", 10)] });
    expect(callReasons(fresh, NOW)).toEqual([]);
  });

  it("finds open handovers, cancellations, stalled chats and unreachable numbers", () => {
    expect(callReasons(base({ botHandoverAt: h(5) }), NOW)).toEqual(["HANDOVER"]);
    expect(
      callReasons(
        base({
          status: "CANCELLED",
          consultations: [{ status: "CANCELLED", startsAt: h(48), rescheduled: false }],
        }),
        NOW,
      ),
    ).toEqual(["CANCELLED"]);
    expect(
      callReasons(
        base({
          messages: [
            msg("OUTBOUND", "Wie groß soll es werden?", 40),
            msg("INBOUND", "c", 41),
            msg("INBOUND", "b", 42),
            msg("INBOUND", "a", 43),
          ],
        }),
        NOW,
      ),
    ).toEqual(["WENT_QUIET"]);
    expect(
      callReasons(
        base({
          status: "CONTACTED",
          messages: [msg("OUTBOUND", "Hey", 20, { status: "failed", errorCode: 131026 })],
        }),
        NOW,
      ),
    ).toEqual(["UNREACHABLE"]);
  });

  it("never lists customers with an upcoming consultation", () => {
    expect(
      callReasons(
        base({
          botHandoverAt: h(5),
          consultations: [
            {
              status: "SCHEDULED",
              startsAt: new Date(NOW.getTime() + 3600_000),
              rescheduled: false,
            },
          ],
        }),
        NOW,
      ),
    ).toEqual([]);
  });

  it("ranks by reason and freshness", () => {
    expect(callPriority(["ALMOST_BOOKED"], h(24), NOW)).toBeGreaterThan(
      callPriority(["ALMOST_BOOKED"], h(24 * 20), NOW),
    );
    expect(callPriority(["ALMOST_BOOKED"], h(24), NOW)).toBeGreaterThan(
      callPriority(["WENT_QUIET"], h(24), NOW),
    );
  });
});

describe("call list from the database", () => {
  it("lists, orders and hides customers after a call", async () => {
    const admin = await prisma.user.create({
      data: { name: "Nick", email: "n@example.com", role: "ADMIN" },
    });
    const lead = async (name: string, data: Record<string, unknown>) =>
      prisma.lead.create({
        data: {
          source: "META_LEAD_AD",
          name,
          phoneE164: "+4915112345678",
          phoneValid: true,
          status: "IN_CHAT",
          ...data,
        },
      });
    const almost = await lead("Anna", {});
    await prisma.message.createMany({
      data: [
        { leadId: almost.id, direction: "INBOUND", body: "Rose", sentAt: h(31) },
        {
          leadId: almost.id,
          direction: "OUTBOUND",
          body: "Zwei Zeiten …",
          sentByBot: true,
          sentAt: h(30),
        },
      ],
    });
    await prisma.botTurn.create({
      data: { leadId: almost.id, outcome: "sent", mode: "abschluss" },
    });
    const later = await lead("Ben", {});
    await prisma.message.create({
      data: { leadId: later.id, direction: "INBOUND", body: "Ich melde mich", sentAt: h(80) },
    });
    await lead("Test", { isTest: true, botHandoverAt: h(1) });
    await lead("Opt-out", { whatsappOptOut: true, botHandoverAt: h(1) });

    let list = await loadCallList(prisma, NOW);
    expect(list.map((x) => [x.name, x.reasons[0]])).toEqual([
      ["Anna", "ALMOST_BOOKED"],
      ["Ben", "SAID_LATER"],
    ]);

    await recordCall(prisma, {
      leadId: almost.id,
      userId: admin.id,
      result: "NOT_REACHED",
      note: "Mailbox",
      now: NOW,
    });
    // Not reached: stays on the list, the attempt is counted
    list = await loadCallList(prisma, NOW);
    expect(list.map((x) => x.name)).toEqual(["Anna", "Ben"]);
    const anna = list.find((x) => x.name === "Anna")!;
    expect([anna.callAttempts, anna.lastCallAt]).toEqual([1, NOW]);
    // Reached: hidden for 30 days
    await recordCall(prisma, { leadId: almost.id, userId: admin.id, result: "REACHED", now: NOW });
    list = await loadCallList(prisma, NOW);
    expect(list.map((x) => x.name)).toEqual(["Ben"]);
    const notes = await prisma.leadNote.findMany({ where: { leadId: almost.id } });
    expect(notes.map((n) => n.body).sort()).toEqual([
      "Angerufen – erreicht.",
      "Angerufen – nicht erreicht: Mailbox",
    ]);
  });
});
