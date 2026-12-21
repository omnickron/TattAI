import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadUpcomingRevenue } from "@/lib/reports/upcoming";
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
  opts: { isTest?: boolean; status?: "HELD" | "SCHEDULED" } = {},
) {
  const lead = await prisma.lead.create({
    data: { source: "MANUAL", name: "Kunde", campaignId: "gewinnspiel", isTest: opts.isTest },
  });
  await prisma.consultation.create({
    data: {
      leadId: lead.id,
      tattooerId,
      startsAt: new Date(Date.UTC(2026, 11, 1, 8 + ++n)),
      endsAt: new Date(Date.UTC(2026, 11, 1, 8 + n, 30)),
      status: opts.status ?? "HELD",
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

describe("planned revenue by week", () => {
  it("sums open sessions from today on by the week they take place", async () => {
    await tattoo(kim, [
      { day: "2026-12-21", attended: true }, // already tattooed: not planned anymore
      { day: "2026-12-22" }, // yesterday, attendance missing: not "to come"
      { day: "2026-12-23", deposit: 5000 }, // today
      { day: "2026-12-27" }, // Sunday, same week
      { day: "2026-12-28", amount: null }, // next week, no price yet
      { day: "2027-01-04", cancelled: true },
    ]);
    await tattoo(sam, [{ day: "2027-01-05", amount: 45000 }, { day: "2027-06-01" }]);
    await tattoo(sam, [{ day: "2026-12-24" }], { isTest: true });

    const r = await loadUpcomingRevenue(prisma, { now: NOW, weeks: 3 });
    expect(r.weeks).toEqual([
      { week: "2026-12-21", sessions: 2, plannedCents: 60000, depositCents: 5000, missingPrice: 0 },
      { week: "2026-12-28", sessions: 1, plannedCents: 0, depositCents: 0, missingPrice: 1 },
      { week: "2027-01-04", sessions: 1, plannedCents: 45000, depositCents: 0, missingPrice: 0 },
    ]);
    expect(r.later).toEqual({ sessions: 1, plannedCents: 30000, depositCents: 0, missingPrice: 0 });
    expect(r.total.plannedCents).toBe(135000);

    const onlyKim = await loadUpcomingRevenue(prisma, { now: NOW, weeks: 3, tattooerId: kim });
    expect(onlyKim.total).toEqual({
      sessions: 3,
      plannedCents: 60000,
      depositCents: 5000,
      missingPrice: 1,
    });
  });
});
