import { PullToRefresh } from "@/components/pull-to-refresh";
import { missingAttendanceWhere } from "@/lib/outcomes/attendance";
import type { ReactNode } from "react";
import Link from "next/link";
import { AppNav, type NavGroup } from "@/components/app-nav";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { Logo } from "@/components/logo";
import { dueFollowUpWhere } from "@/lib/outcomes/follow-up";
import { openHandoverWhere } from "@/lib/bot/handover";
import { manualUnreadWhere } from "@/lib/leads/manual-messages";
import { APP_TIMEZONE } from "@/lib/format";
import { ViewSwitch } from "@/components/view-switch";
import { PushToggle } from "@/components/push-toggle";
import { isOperator } from "@/lib/auth/operator";
import { loadWorkerHealth } from "@/lib/worker/health";
import { vapidPublicKey } from "@/lib/push";
import { signOutAction } from "./actions";
import { OutcomeReminder } from "@/components/outcome-reminder";
import { needsOutcomeReminder } from "@/lib/outcomes/overdue";
import { listCampaigns } from "@/lib/campaigns/campaigns";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN";
  // Past consultations still waiting for their outcome
  const openOutcomes = await prisma.consultation.count({
    where: {
      status: "SCHEDULED",
      endsAt: { lte: new Date() },
      lead: { isTest: false },
      ...(isAdmin ? {} : { tattooerId: user.tattooerProfile?.id ?? "__none__" }),
    },
  });
  // Tattooers (also admins who tattoo): popup when their own outcomes are overdue
  const ownProfileId = user.tattooerProfile?.id ?? null;
  const ownOpen = ownProfileId
    ? await prisma.consultation.aggregate({
        where: {
          status: "SCHEDULED",
          endsAt: { lte: new Date() },
          lead: { isTest: false },
          tattooerId: ownProfileId,
        },
        _count: true,
        _min: { endsAt: true },
      })
    : null;
  const reminder =
    ownOpen &&
    needsOutcomeReminder({ count: ownOpen._count, oldestEndsAt: ownOpen._min.endsAt }, new Date())
      ? {
          count: ownOpen._count,
          oldestDays: Math.floor(
            (new Date().getTime() - ownOpen._min.endsAt!.getTime()) / 86_400_000,
          ),
        }
      : null;
  // Tattoo sessions that are over without "erschienen / nicht erschienen"
  const openAttendance = await prisma.tattooBooking.count({
    where: missingAttendanceWhere(
      new Date(),
      isAdmin ? null : (user.tattooerProfile?.id ?? "__none__"),
    ),
  });
  // Chats the bot handed over that nobody has picked up yet
  const handovers = await prisma.lead.count({
    where: openHandoverWhere({ isAdmin, tattooerId: user.tattooerProfile?.id ?? null }),
  });
  // New messages from contacts handled by hand, not opened yet
  const manualUnread = await prisma.lead.count({
    where: manualUnreadWhere({ isAdmin, tattooerId: user.tattooerProfile?.id ?? null }),
  });
  // Admin: open entries on the order list
  const openOrders = isAdmin ? await prisma.orderItem.count({ where: { doneAt: null } }) : 0;
  const followUps = await prisma.consultation.count({
    where: dueFollowUpWhere(
      new Date(),
      { isAdmin, tattooerId: user.tattooerProfile?.id ?? null },
      APP_TIMEZONE,
    ),
  });
  // Operator: background worker down or failing
  const workerProblem =
    isOperator(user) && !user.viewingAsTattooer
      ? (await loadWorkerHealth(prisma)).state !== "ok"
      : false;
  const campaigns = isAdmin ? await listCampaigns(prisma) : [];
  // Main menu (decision of 18.12.2026): daily work first, campaigns as their own section
  const groups: NavGroup[] = [
    {
      items: [
        {
          href: "/",
          label: "Übersicht",
          icon: "home",
          badge: handovers + manualUnread + followUps,
        },
        { href: "/calendar", label: "Kalender", icon: "calendar" },
        {
          href: "/consultations",
          label: "Beratungen",
          icon: "consultations",
          badge: openOutcomes + openAttendance,
        },
        { href: "/chats", label: "Chats", icon: "whatsapp", badge: manualUnread },
        { href: "/leads", label: "Kontakte", icon: "leads" },
        ...(user.tattooerProfile
          ? [
              { href: "/availability", label: "Verfügbarkeit", icon: "availability" as const },
              { href: "/profile", label: "Mein Profil", icon: "profile" as const },
            ]
          : []),
        { href: "/orders", label: "Bestellliste", icon: "orders", badge: openOrders },
      ],
    },
    ...(isAdmin
      ? [
          {
            label: "Marketing",
            items: [
              {
                href: "/campaigns",
                label: "Kampagnen",
                icon: "campaigns" as const,
                children: campaigns
                  .filter((c) => c.kind === "META")
                  .map((c) => ({
                    href: `/campaigns/${c.id}`,
                    label: c.name,
                    muted: c.status !== "ACTIVE",
                  })),
              },
              { href: "/messages", label: "Nachrichten", icon: "messages" as const },
              { href: "/content", label: "Content", icon: "content" as const },
            ],
          },
          {
            label: "Studio",
            items: [
              { href: "/admin/dashboard", label: "Auswertung", icon: "report" as const },
              { href: "/admin/tattooers", label: "Team", icon: "tattooers" as const },
              {
                href: "/admin/availability",
                label: "Verfügbarkeiten",
                icon: "availability" as const,
              },
              { href: "/admin/billing", label: "Abrechnung", icon: "billing" as const },
              { href: "/admin/bot", label: "Studio-Wissen", icon: "bot" as const },
              { href: "/admin/whatsapp", label: "WhatsApp", icon: "whatsapp" as const },
              { href: "/admin/settings", label: "Einstellungen", icon: "settings" as const },
            ],
          },
        ]
      : [
          {
            items: [
              { href: "/content", label: "Content", icon: "content" as const },
              { href: "/settings", label: "Einstellungen", icon: "settings" as const },
            ],
          },
        ]),
    ...(isOperator(user) && !user.viewingAsTattooer
      ? [
          {
            label: "Betreiber",
            items: [
              {
                href: "/operator/bot",
                label: "Bot-Betrieb",
                icon: "bot" as const,
                badge: workerProblem ? 1 : 0,
              },
              { href: "/operator/zugaenge", label: "Zugänge", icon: "operator" as const },
              {
                href: "/operator/rechnungsdaten",
                label: "Rechnungsdaten",
                icon: "billing" as const,
              },
              { href: "/operator/admins", label: "Studio-Admins", icon: "tattooers" as const },
            ],
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-dvh">
      <AppNav
        groups={groups}
        logo={
          <Link href="/" className="text-xl" aria-label="NEEDL – Übersicht">
            <Logo />
          </Link>
        }
        userName={user.name}
        userRole={
          isOperator(user) && user.tattooerProfile ? (
            <ViewSwitch current={user.viewingAsTattooer ? "tattooer" : "admin"} />
          ) : isAdmin ? (
            "Admin"
          ) : (
            "Tätowierer"
          )
        }
        signOut={
          <div className="flex items-center">
            <PushToggle publicKey={vapidPublicKey()} />
            <form action={signOutAction}>
              <button
                type="submit"
                title="Abmelden"
                aria-label="Abmelden"
                className="rounded-lg p-2 text-ink-soft hover:bg-muted hover:text-ink"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-[18px]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />
                </svg>
              </button>
            </form>
          </div>
        }
      />
      <PullToRefresh />
      {reminder && <OutcomeReminder count={reminder.count} oldestDays={reminder.oldestDays} />}
      <div className="lg:pl-60 print:pl-0">
        <main className="mx-auto max-w-6xl has-[[data-flush]]:mx-0 has-[[data-flush]]:max-w-none px-4 py-6 pb-16 sm:px-6 lg:px-8 lg:py-8 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
