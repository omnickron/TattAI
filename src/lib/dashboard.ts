import { loadHandovers } from "./bot/handover";
import { loadManualUnread } from "./leads/manual-messages";
import { loadPinnedLeads } from "./leads/pins";
import { loadDueFollowUps } from "./outcomes/follow-up";
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { leadScope, type CurrentUser } from "./auth/session";
import { prisma } from "./db";
import { APP_TIMEZONE } from "./format";
import { summaryLines } from "./scheduling/event-content";
import { addDays, localDateOf, startOfLocalDay, startOfWeek } from "./time";

const DAY = 24 * 3600_000;

/** Tattoo idea for the day view: summary lines without the reference-image count. */
function ideaLines(summary: unknown) {
  return summaryLines(summary).filter((l) => !l.startsWith("Referenzbilder"));
}

/** Everything the start page needs, scoped to the user (admin: all, tattooer: own). */
export async function loadDashboard(user: CurrentUser, now = new Date()) {
  const isAdmin = user.role === "ADMIN";
  const own: Prisma.ConsultationWhereInput = isAdmin
    ? { lead: { isTest: false } }
    : { lead: { isTest: false }, tattooerId: user.tattooerProfile?.id ?? "__none__" };
  const today = localDateOf(now, APP_TIMEZONE);
  const dayStart = startOfLocalDay(today, APP_TIMEZONE);
  const dayEnd = startOfLocalDay(addDays(today, 1), APP_TIMEZONE);
  const weekStartDate = startOfWeek(today);
  const weekStart = startOfLocalDay(weekStartDate, APP_TIMEZONE);
  const weekEnd = startOfLocalDay(addDays(weekStartDate, 7), APP_TIMEZONE);

  const sessionScope = (from: Date, to: Date): Prisma.TattooBookingWhereInput => ({
    cancelled: false,
    consultation: { ...own, status: "HELD", tattooBooked: true },
    OR: [{ startsAt: { gte: from, lt: to } }, { startsAt: null, date: { gte: from, lt: to } }],
  });

  const [
    openOutcomes,
    openCount,
    todayConsultations,
    todaySessions,
    weekConsultations,
    weekSessions,
    recentAuto,
  ] = await Promise.all([
    prisma.consultation.findMany({
      where: { ...own, status: "SCHEDULED", endsAt: { lte: now } },
      orderBy: { startsAt: "desc" },
      take: 3,
      include: {
        lead: { select: { id: true, name: true } },
        tattooer: { include: { user: { select: { name: true } } } },
        tattooBookings: true,
      },
    }),
    prisma.consultation.count({ where: { ...own, status: "SCHEDULED", endsAt: { lte: now } } }),
    prisma.consultation.findMany({
      where: {
        ...own,
        status: { not: "CANCELLED" },
        walkIn: false,
        startsAt: { gte: dayStart, lt: dayEnd },
      },
      orderBy: { startsAt: "asc" },
      include: {
        lead: {
          select: {
            id: true,
            name: true,
            phoneE164: true,
            tattooSummary: true,
            attachments: {
              where: { status: { in: ["STORED", "PENDING"] } },
              orderBy: { createdAt: "desc" },
              take: 8,
              select: { id: true, status: true, mimeType: true, caption: true },
            },
          },
        },
        tattooer: { include: { user: { select: { name: true } } } },
      },
    }),
    prisma.tattooBooking.findMany({
      where: sessionScope(dayStart, dayEnd),
      orderBy: [{ startsAt: "asc" }],
      include: {
        consultation: {
          select: {
            outcomeNote: true,
            lead: {
              select: {
                id: true,
                name: true,
                phoneE164: true,
                tattooSummary: true,
                attachments: {
                  where: { status: { in: ["STORED", "PENDING"] } },
                  orderBy: { createdAt: "desc" },
                  take: 8,
                  select: { id: true, status: true, mimeType: true, caption: true },
                },
              },
            },
            tattooer: { select: { user: { select: { name: true } } } },
          },
        },
      },
    }),
    prisma.consultation.findMany({
      where: {
        ...own,
        status: { not: "CANCELLED" },
        walkIn: false,
        startsAt: { gte: weekStart, lt: weekEnd },
      },
      select: { startsAt: true },
    }),
    prisma.tattooBooking.findMany({
      where: sessionScope(weekStart, weekEnd),
      select: { startsAt: true, date: true },
    }),
    // Latest chat replies of the bot to leads in scope (automatic template messages such as
    // first contact, follow-ups and reminders don't count)
    prisma.message.findMany({
      where: { direction: "OUTBOUND", sentByBot: true, lead: leadScope(user) },
      orderBy: { sentAt: "desc" },
      take: 60,
      select: { leadId: true, sentAt: true },
    }),
  ]);

  // Today: one timeline of consultations and tattoo sessions
  type Item = {
    id: string;
    kind: "CONSULTATION" | "TATTOO";
    start: Date | null;
    end: Date | null;
    leadId: string;
    leadName: string;
    phone: string | null;
    tattooerName: string;
    mode: "ON_SITE" | "PHONE" | null;
    status: string;
    /** What is planned / what the customer wants (tattoo idea from the chat) */
    idea: string[];
    /** Tattoo session: number and notes from booking and consultation */
    sessionNumber: number | null;
    notes: string[];
    attachments: Array<{
      id: string;
      status: string;
      mimeType: string | null;
      caption: string | null;
    }>;
  };
  const items: Item[] = [
    ...todayConsultations.map((c) => ({
      id: c.id,
      kind: "CONSULTATION" as const,
      start: c.startsAt,
      end: c.endsAt,
      leadId: c.lead.id,
      leadName: c.lead.name,
      phone: c.lead.phoneE164,
      tattooerName: c.tattooer.user.name,
      mode: c.mode,
      status: c.status,
      idea: ideaLines(c.lead.tattooSummary),
      sessionNumber: null,
      notes: [],
      attachments: c.lead.attachments,
    })),
    ...todaySessions.map((s) => ({
      id: s.id,
      kind: "TATTOO" as const,
      start: s.startsAt,
      end: s.endsAt,
      leadId: s.consultation.lead.id,
      leadName: s.consultation.lead.name,
      phone: s.consultation.lead.phoneE164,
      tattooerName: s.consultation.tattooer.user.name,
      mode: null,
      status: "TATTOO",
      idea: ideaLines(s.consultation.lead.tattooSummary),
      sessionNumber: s.sessionNumber,
      notes: [
        s.note?.trim() ? s.note.trim() : null,
        s.consultation.outcomeNote?.trim()
          ? `Aus der Beratung: ${s.consultation.outcomeNote.trim()}`
          : null,
      ].filter((x): x is string => Boolean(x)),
      attachments: s.consultation.lead.attachments,
    })),
  ].sort((a, b) => (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0));
  const timed = items.filter((i) => i.start && i.end);
  const currentId = timed.find((i) => i.start! <= now && i.end! > now)?.id ?? null;
  const nextId = timed.find((i) => i.start! > now)?.id ?? null;

  // This week, per local day
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStartDate, i));
  const perDay = days.map((d) => ({
    date: d,
    consultations: weekConsultations.filter((c) => localDateOf(c.startsAt, APP_TIMEZONE) === d)
      .length,
    tattoos: weekSessions.filter((s) => localDateOf(s.startsAt ?? s.date, APP_TIMEZONE) === d)
      .length,
  }));

  // Last 5 leads contacted automatically/by the bot, with their latest chat message
  const leadIds: string[] = [];
  for (const m of recentAuto) {
    if (!leadIds.includes(m.leadId)) leadIds.push(m.leadId);
    if (leadIds.length === 5) break;
  }
  const contactLeads = await prisma.lead.findMany({
    where: { id: { in: leadIds } },
    select: {
      id: true,
      name: true,
      status: true,
      botEnabled: true,
      botDisabledReason: true,
      // Latest message of the actual chat (customer, bot or tattooer) – no automatic messages
      messages: {
        where: { NOT: { direction: "OUTBOUND", sentByBot: false, sentById: null } },
        orderBy: { sentAt: "desc" },
        take: 1,
        select: {
          body: true,
          direction: true,
          sentAt: true,
          sentByBot: true,
          sentById: true,
          templateName: true,
        },
      },
    },
  });
  const contacts = leadIds
    .map((id) => contactLeads.find((l) => l.id === id))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));

  const followUps = await loadDueFollowUps(
    prisma,
    { isAdmin, tattooerId: user.tattooerProfile?.id ?? null },
    now,
    APP_TIMEZONE,
  );
  const handovers = await loadHandovers(prisma, {
    isAdmin,
    tattooerId: user.tattooerProfile?.id ?? null,
  });
  const manualUnread = await loadManualUnread(prisma, {
    isAdmin,
    tattooerId: user.tattooerProfile?.id ?? null,
  });
  const pinned = isAdmin ? await loadPinnedLeads(prisma) : [];
  // Admin: automatic WhatsApp messages are switched off or paused while some are waiting
  const sending = isAdmin
    ? await Promise.all([
        prisma.messagingSettings.findUnique({
          where: { id: 1 },
          select: { sendingEnabled: true, pausedAt: true, pausedReason: true },
        }),
        prisma.outboundMessage.count({ where: { status: "QUEUED" } }),
      ]).then(([s, queued]) =>
        queued && (!s?.sendingEnabled || s.pausedAt)
          ? { queued, paused: Boolean(s?.pausedAt), reason: s?.pausedReason ?? null }
          : null,
      )
    : null;
  return {
    isAdmin,
    sending,
    handovers,
    manualUnread,
    pinned,
    followUps,
    openOutcomes,
    openCount,
    today: { items, currentId, nextId, dayStart },
    week: {
      start: weekStart,
      end: new Date(weekEnd.getTime() - DAY),
      days: perDay,
      consultations: weekConsultations.length,
      tattoos: weekSessions.length,
      today,
    },
    contacts,
  };
}
