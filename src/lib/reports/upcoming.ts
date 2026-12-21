/**
 * Revenue outlook: planned revenue still to come, by month or week of the tattoo session.
 * Counts open sessions from today on (not cancelled, attendance not recorded yet) with their
 * planned price, split by origin: "normal" appointments (contacts without a campaign) and
 * appointments that came from a campaign.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { addDays, DEFAULT_TIME_ZONE, localDateOf, startOfLocalDay, startOfWeek } from "../time";

export type OutlookGranularity = "month" | "week";

export interface OutlookFigures {
  sessions: number;
  plannedCents: number;
  depositCents: number;
  /** Sessions without a deposit */
  withoutDeposit: number;
  /** Sessions without a planned price yet (count with 0 €) */
  missingPrice: number;
  /** Appointments of contacts without a campaign */
  normal: { sessions: number; plannedCents: number };
  /** Appointments of contacts from a campaign */
  campaigns: { sessions: number; plannedCents: number };
}

export interface OutlookPeriod extends OutlookFigures {
  /** First day of the period (local date): 1st of the month or Monday */
  start: string;
}

export interface OutlookSource {
  campaignId: string;
  name: string;
  normal: boolean;
  sessions: number;
  plannedCents: number;
  depositCents: number;
  withoutDeposit: number;
}

export interface RevenueOutlook {
  granularity: OutlookGranularity;
  periods: OutlookPeriod[];
  /** Sessions after the shown periods */
  later: OutlookFigures;
  total: OutlookFigures;
  /** Whole horizon (shown periods and later) by campaign, largest first */
  bySource: OutlookSource[];
}

export const emptyFigures = (): OutlookFigures => ({
  sessions: 0,
  plannedCents: 0,
  depositCents: 0,
  withoutDeposit: 0,
  missingPrice: 0,
  normal: { sessions: 0, plannedCents: 0 },
  campaigns: { sessions: 0, plannedCents: 0 },
});

type Row = { amountCents: number | null; depositCents: number | null; normal: boolean };

function add(f: OutlookFigures, s: Row) {
  const planned = s.amountCents ?? 0;
  f.sessions++;
  f.plannedCents += planned;
  f.depositCents += s.depositCents ?? 0;
  if (!s.depositCents) f.withoutDeposit++;
  if (s.amountCents == null) f.missingPrice++;
  const part = s.normal ? f.normal : f.campaigns;
  part.sessions++;
  part.plannedCents += planned;
}

/** First day of the month containing the local date. */
const monthStart = (localDate: string) => `${localDate.slice(0, 7)}-01`;

function addMonths(monthFirst: string, n: number) {
  const [y, m] = monthFirst.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export async function loadRevenueOutlook(
  prisma: Pick<PrismaClient, "tattooBooking">,
  opts: {
    now: Date;
    granularity?: OutlookGranularity;
    /** Number of periods shown (default: 6 months or 12 weeks) */
    count?: number;
    campaign?: string | null;
    tattooerId?: string | null;
    timeZone?: string;
  },
): Promise<RevenueOutlook> {
  const tz = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const granularity = opts.granularity ?? "month";
  const today = localDateOf(opts.now, tz);
  const count = opts.count ?? (granularity === "month" ? 6 : 12);
  const periodOf = granularity === "month" ? monthStart : startOfWeek;
  const first = periodOf(today);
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
    select: {
      date: true,
      amountCents: true,
      depositCents: true,
      consultation: {
        select: {
          lead: { select: { campaign: { select: { id: true, name: true, kind: true } } } },
        },
      },
    },
  });
  const periods: OutlookPeriod[] = Array.from({ length: count }, (_, i) => ({
    start: granularity === "month" ? addMonths(first, i) : addDays(first, i * 7),
    ...emptyFigures(),
  }));
  const byStart = new Map(periods.map((p) => [p.start, p]));
  const later = emptyFigures();
  const total = emptyFigures();
  const sources = new Map<string, OutlookSource>();
  for (const s of sessions) {
    const campaign = s.consultation.lead.campaign;
    const row: Row = { ...s, normal: campaign.kind === "DIRECT" };
    add(byStart.get(periodOf(localDateOf(s.date, tz))) ?? later, row);
    add(total, row);
    const src = sources.get(campaign.id) ?? {
      campaignId: campaign.id,
      name: campaign.name,
      normal: row.normal,
      sessions: 0,
      plannedCents: 0,
      depositCents: 0,
      withoutDeposit: 0,
    };
    src.sessions++;
    src.plannedCents += s.amountCents ?? 0;
    src.depositCents += s.depositCents ?? 0;
    if (!s.depositCents) src.withoutDeposit++;
    sources.set(campaign.id, src);
  }
  const bySource = [...sources.values()].sort(
    (a, b) => b.plannedCents - a.plannedCents || b.sessions - a.sessions,
  );
  return { granularity, periods, later, total, bySource };
}
