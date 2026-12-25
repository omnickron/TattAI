import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { emptyFigures, loadRevenueOutlook } from "@/lib/reports/upcoming";
import { startOfLocalDay } from "@/lib/time";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
// Wednesday 23.12.2026, 10:00 Berlin
const NOW = new Date("2026-12-23T09:00:00Z");
let kim: string;
let sam: string;
let n = 0;

async function tattooer(name: string) {
  const u = await prisma.user.create({
    data: { name, email: `${name}@example.com`, role: "TATTOOER", tattooerProfile: { create: {} } },
    include: { tattooerProfile: true },
  });
  return u.tattooerProfile!.id;
}

/** A won consultation with sessions on the given local days. */
async function tattoo(
  tattooerId: string,
  sessions: Array<{
    day: string;
    amount?: number | null;
    deposit?: number;
    cancelled?: boolean;
    attended?: boolean;
  }>,
  opts: { isTest?: boolean; campaignId?: string } = {},
) {
  const lead = await prisma.lead.create({
    data: {
      source: "MANUAL",
      name: "Kunde",
      campaignId: opts.campaignId ?? "gewinnspiel",
      isTest: opts.isTest,
    },
  });
  await prisma.consultation.create({
    data: {
      leadId: lead.id,
      tattooerId,
      startsAt: new Date(Date.UTC(2026, 11, 1, 8 + ++n)),
      endsAt: new Date(Date.UTC(2026, 11, 1, 8 + n, 30)),
      status: "HELD",
      tattooBooked: true,
      tattooBookings: {
        create: sessions.map((s, i) => ({
          sessionNumber: i + 1,
          date: startOfLocalDay(s.day),
          amountCents: s.amount === undefined ? 30000 : s.amount,
          depositCents: s.deposit ?? null,
          cancelled: s.cancelled ?? false,
          attendance: s.attended ? "ATTENDED" : null,
        })),
      },
    },
  });
}

beforeEach(async () => {
  await resetDatabase(prisma);
  kim = await tattooer("kim");
  sam = await tattooer("sam");
});

afterAll(() => prisma.$disconnect());

const fig = (f: Partial<ReturnType<typeof emptyFigures>>) => ({ ...emptyFigures(), ...f });

describe("revenue outlook", () => {
  it("sums open sessions from today on by the week they take place", async () => {
    await tattoo(kim, [
      { day: "2026-12-21", attended: true }, // already tattooed: not planned anymore
      { day: "2026-12-22" }, // yesterday, attendance missing: not "to come"
      { day: "2026-12-23", deposit: 5000 }, // today
      { day: "2026-12-27" }, // Sunday, same week
      { day: "2026-12-28", amount: null }, // next week, no price yet
      { day: "2027-01-04", cancelled: true },
    ]);
    await tattoo(sam, [{ day: "2027-01-05", amount: 45000 }, { day: "2027-06-01" }], {
      campaignId: "direct",
    });
    await tattoo(sam, [{ day: "2026-12-24" }], { isTest: true });

    const r = await loadRevenueOutlook(prisma, { now: NOW, granularity: "week", count: 3 });
    expect(r.periods).toEqual([
      {
        start: "2026-12-21",
        ...fig({
          sessions: 2,
          plannedCents: 60000,
          depositCents: 5000,
          withoutDeposit: 1,
          campaigns: { sessions: 2, plannedCents: 60000 },
        }),
      },
      {
        start: "2026-12-28",
        ...fig({
          sessions: 1,
          withoutDeposit: 1,
          missingPrice: 1,
          campaigns: { sessions: 1, plannedCents: 0 },
        }),
      },
      {
        start: "2027-01-04",
        ...fig({
          sessions: 1,
          plannedCents: 45000,
          withoutDeposit: 1,
          normal: { sessions: 1, plannedCents: 45000 },
        }),
      },
    ]);
    expect(r.later).toEqual(
      fig({
        sessions: 1,
        plannedCents: 30000,
        withoutDeposit: 1,
        normal: { sessions: 1, plannedCents: 30000 },
      }),
    );
    expect(r.total.plannedCents).toBe(135000);
    expect(r.bySource.map((s) => [s.name, s.normal, s.sessions, s.plannedCents])).toEqual([
      ["Ohne Kampagne", true, 2, 75000],
      ["Gewinnspiel", false, 3, 60000],
    ]);

    const onlyKim = await loadRevenueOutlook(prisma, { now: NOW, tattooerId: kim });
    expect(onlyKim.total).toMatchObject({ sessions: 3, plannedCents: 60000, depositCents: 5000 });
  });

  it("groups by calendar month, starting with the current month", async () => {
    await tattoo(kim, [
      { day: "2026-12-30", deposit: 10000 },
      { day: "2027-01-01" },
      { day: "2027-01-31", deposit: 5000 },
      { day: "2027-03-15" },
    ]);
    const r = await loadRevenueOutlook(prisma, { now: NOW, count: 3 });
    expect(r.granularity).toBe("month");
    expect(
      r.periods.map((p) => [p.start, p.sessions, p.plannedCents, p.depositCents, p.withoutDeposit]),
    ).toEqual([
      ["2026-12-01", 1, 30000, 10000, 0],
      ["2027-01-01", 2, 60000, 5000, 1],
      ["2027-02-01", 0, 0, 0, 0],
    ]);
    expect(r.later.sessions).toBe(1);
  });
});
