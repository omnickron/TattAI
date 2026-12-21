/**
 * Planned revenue still to come, by week of the tattoo session: open sessions from today on
 * (not cancelled, attendance not recorded yet), counted with their planned price.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, DEFAULT_TIME_ZONE, localDateOf, startOfLocalDay, startOfWeek } from "../time";

export interface UpcomingWeek {
  /** Monday of the week (local date) */
  week: string;
  sessions: number;
  plannedCents: number;
  depositCents: number;
  /** Sessions without a planned price yet */
  missingPrice: number;
}

export interface UpcomingRevenue {
  weeks: UpcomingWeek[];
  /** Sessions after the shown weeks */
  later: Omit<UpcomingWeek, "week">;
  total: Omit<UpcomingWeek, "week">;
}

const empty = () => ({ sessions: 0, plannedCents: 0, depositCents: 0, missingPrice: 0 });

function add(
  into: Omit<UpcomingWeek, "week">,
  s: { amountCents: number | null; depositCents: number | null },
) {
  into.sessions++;
  into.plannedCents += s.amountCents ?? 0;
  into.depositCents += s.depositCents ?? 0;
  if (s.amountCents == null) into.missingPrice++;
}

export async function loadUpcomingRevenue(
  prisma: Pick<PrismaClient, "tattooBooking">,
  opts: {
    now: Date;
    weeks?: number;
    campaign?: string | null;
    tattooerId?: string | null;
    timeZone?: string;
  },
): Promise<UpcomingRevenue> {
  const tz = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const today = localDateOf(opts.now, tz);
  const firstWeek = startOfWeek(today);
  const count = opts.weeks ?? 12;
  const sessions = await prisma.tattooBooking.findMany({
    where: {
      cancelled: false,
      attendance: null,
      date: { gte: startOfLocalDay(today, tz) },
      consultation: {
        status: "HELD",
        tattooBooked: true,
        ...(opts.tattooerId ? { tattooerId: opts.tattooerId } : {}),
        lead: { isTest: false, ...(opts.campaign ? { campaignId: opts.campaign } : {}) },
      },
    },
    select: { date: true, amountCents: true, depositCents: true },
  });
  const weeks: UpcomingWeek[] = Array.from({ length: count }, (_, i) => ({
    week: addDays(firstWeek, i * 7),
    ...empty(),
  }));
  const byWeek = new Map(weeks.map((w) => [w.week, w]));
  const later = empty();
  const total = empty();
  for (const s of sessions) {
    const week = byWeek.get(startOfWeek(localDateOf(s.date, tz)));
    add(week ?? later, s);
    add(total, s);
  }
  return { weeks, later, total };
}
