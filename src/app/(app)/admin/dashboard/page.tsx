import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ColumnChart, FunnelChart, StackedColumnChart } from "@/components/charts";
import {
  Button,
  ButtonLink,
  Card,
  CardTitle,
  cn,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE, formatDate } from "@/lib/format";
import { formatEuro } from "@/lib/outcomes/money";
import { loadConsultationStats } from "@/lib/reports/consultations";
import { loadReport } from "@/lib/reports/load";
import { periodPresets as presets } from "@/lib/reports/presets";
import {
  loadRevenueOutlook,
  type OutlookFigures,
  type RevenueOutlook,
} from "@/lib/reports/upcoming";
import { StatTile as Tile } from "@/components/stat-tile";
import { ConsultationAnalysis } from "./consultation-analysis";
import { rate, type Metrics } from "@/lib/reports/report";
import { addDays, isLocalDate, localDateOf, startOfLocalDay } from "@/lib/time";

export const metadata: Metadata = { title: "Auswertung" };

const pct = (v: number | null) =>
  v === null
    ? "–"
    : new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 0 }).format(v);

function MetricsTable({
  rows,
  first,
  showLeads,
  showConversion = false,
}: {
  rows: Array<{ key: string; label: ReactNode; metrics: Metrics }>;
  first: string;
  showLeads: boolean;
  /** Extra column: share of booked consultations that became a tattoo appointment */
  showConversion?: boolean;
}) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-soft">
            <th className="px-4 py-2 font-medium sm:pl-0">{first}</th>
            {showLeads && <th className="px-2 py-2 text-right font-medium">Leads</th>}
            <th className="px-2 py-2 text-right font-medium">Beratung gebucht</th>
            <th className="px-2 py-2 text-right font-medium">Stattgefunden</th>
            <th className="px-2 py-2 text-right font-medium">No-Show</th>
            <th className="px-2 py-2 text-right font-medium">Abschlüsse</th>
            <th
              className="px-2 py-2 text-right font-medium"
              title="Abschlüsse aus Beratungen je stattgefundene Beratung (ohne Tattoos ohne Beratung)"
            >
              Abschlussquote
            </th>
            {showConversion && (
              <th
                className="px-2 py-2 text-right font-medium"
                title="Anteil der gebuchten Beratungen, aus denen ein Tattoo-Termin wurde (inkl. No-Shows und Absagen)"
              >
                Beratung → Tattoo
              </th>
            )}
            <th className="px-4 py-2 text-right font-medium sm:pr-0">Umsatz</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(({ key, label, metrics: m }) => (
            <tr key={key}>
              <td className="px-4 py-2 sm:pl-0">{label}</td>
              {showLeads && <td className="px-2 py-2 text-right tabular-nums">{m.leads}</td>}
              <td className="px-2 py-2 text-right tabular-nums">{m.booked}</td>
              <td className="px-2 py-2 text-right tabular-nums">{m.held}</td>
              <td className="px-2 py-2 text-right tabular-nums">{m.noShow}</td>
              <td className="px-2 py-2 text-right tabular-nums">
                {m.won}
                {m.walkIns > 0 && (
                  <span className="block text-xs text-ink-soft">davon {m.walkIns} Laufk.</span>
                )}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {pct(rate(m.wonFromConsultation, m.held))}
              </td>
              {showConversion && (
                <td className="px-2 py-2 text-right font-medium tabular-nums">
                  {pct(rate(m.wonFromConsultation, m.booked))}
                </td>
              )}
              <td className="px-4 py-2 text-right font-medium tabular-nums sm:pr-0">
                {formatEuro(m.revenueCents, true)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function DashboardPage({ searchParams }: PageProps<"/admin/dashboard">) {
  await requireAdmin();
  const params = await searchParams;
  const now = new Date();
  const today = localDateOf(now, APP_TIMEZONE);
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  let from = isLocalDate(str("from")) ? str("from") : addDays(today, -29);
  let to = isLocalDate(str("to")) ? str("to") : today;
  if (from > to) [from, to] = [to, from];
  const campaign = str("campaign") || null;
  const tattooerId = str("tattooer") || null;
  const outlookWeeks = str("ausblick") === "wochen";

  const [report, consultationStats, upcoming, campaigns, tattooers] = await Promise.all([
    loadReport(prisma, { from, to, campaign, tattooerId, now, timeZone: APP_TIMEZONE }),
    loadConsultationStats(prisma, { from, to, campaign, tattooerId, now, timeZone: APP_TIMEZONE }),
    loadRevenueOutlook(prisma, {
      now,
      granularity: outlookWeeks ? "week" : "month",
      campaign,
      tattooerId,
      timeZone: APP_TIMEZONE,
    }),
    prisma.campaign.findMany({
      orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
      select: { id: true, name: true, kind: true },
    }),
    prisma.tattooerProfile.findMany({
      select: { id: true, user: { select: { name: true, active: true } } },
    }),
  ]);
  const tattooerName = new Map(tattooers.map((t) => [t.id, t.user.name]));

  const t = report.totals;
  const qs = (over: Record<string, string>) =>
    `/admin/dashboard?${new URLSearchParams({
      from,
      to,
      ...(campaign ? { campaign } : {}),
      ...(tattooerId ? { tattooer: tattooerId } : {}),
      ...(outlookWeeks ? { ausblick: "wochen" } : {}),
      ...over,
    })}`;

  return (
    <>
      <PageHeader
        title="Auswertung"
        description={`Leads mit Eingang ${formatDate(startOfLocalDay(from, APP_TIMEZONE))} – ${formatDate(startOfLocalDay(to, APP_TIMEZONE))} und was daraus wurde (auch wenn Beratung oder Tattoo später stattfinden).`}
      />

      <div className="mb-3 flex flex-wrap gap-1">
        {presets(today).map((p) => (
          <Link
            key={p.label}
            href={qs({ from: p.from, to: p.to })}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium",
              p.from === from && p.to === to
                ? "bg-ink text-paper"
                : "text-ink-soft hover:bg-muted hover:text-ink",
            )}
          >
            {p.label}
          </Link>
        ))}
      </div>
      {/* Phones: dates side by side, filters and button below */}
      <form className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-[auto_auto_1fr_1fr_auto] [&>*]:min-w-0">
        <Input type="date" name="from" defaultValue={from} aria-label="Von" />
        <Input type="date" name="to" defaultValue={to} aria-label="Bis" />
        <Select
          name="campaign"
          defaultValue={campaign ?? ""}
          aria-label="Kampagne"
          className="col-span-2 sm:col-span-1"
        >
          <option value="">Alle Kampagnen</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select
          name="tattooer"
          defaultValue={tattooerId ?? ""}
          aria-label="Tätowierer"
          className="col-span-2 sm:col-span-1"
        >
          <option value="">Alle Tätowierer</option>
          {tattooers.map((x) => (
            <option key={x.id} value={x.id}>
              {x.user.name}
              {x.user.active ? "" : " (inaktiv)"}
            </option>
          ))}
        </Select>
        <div className="col-span-2 flex gap-2 sm:col-span-1">
          <Button type="submit">Anzeigen</Button>
          {(campaign || tattooerId) && (
            <ButtonLink href={`/admin/dashboard?from=${from}&to=${to}`} variant="ghost">
              Filter zurücksetzen
            </ButtonLink>
          )}
        </div>
      </form>

      <RevenueOutlookCard
        data={upcoming}
        monthsHref={qs({ ausblick: "" })}
        weeksHref={qs({ ausblick: "wochen" })}
      />

      {tattooerId && (
        <p className="mb-4 text-sm text-ink-soft">
          Gefiltert nach {tattooerName.get(tattooerId)}: Es zählen nur Leads mit Beratung oder
          Tattoo bei dieser Person – und davon nur ihr eigener Teil (Termine, Abschlüsse, Umsatz).
        </p>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Leads"
          value={t.leads}
          sub={tattooerId ? "mit Beratung bei dieser Person" : undefined}
        />
        <Tile
          label="Beratung gebucht"
          value={t.booked}
          sub={`${pct(rate(t.booked, t.leads))} der Leads`}
        />
        <Tile
          label="Tattoo-Abschlüsse"
          value={t.won}
          sub={`${pct(rate(t.wonFromConsultation, t.held))} der stattgefundenen Beratungen${t.walkIns ? ` · ${t.walkIns} ohne Beratung` : ""}`}
        />
        <Tile
          label="Umsatz"
          value={formatEuro(t.revenueCents, true)}
          sub={`davon bereits gestochen: ${formatEuro(t.revenueRealizedCents, true)}`}
        />
        <Tile
          label="Umsatz pro Lead"
          value={t.leads ? formatEuro(Math.round(t.revenueCents / t.leads), true) : "–"}
        />
        <Tile
          label="Umsatz pro Abschluss"
          value={t.won ? formatEuro(Math.round(t.revenueCents / t.won), true) : "–"}
        />
        <Tile
          label="Tattoo-Termine"
          value={t.sessions}
          sub="vergebene Sitzungen (ohne abgesagte)"
        />
        <Tile
          label="Offene Punkte"
          value={t.open + t.missingAttendance + t.missingAmounts}
          sub={`${t.open} Ergebnisse fehlen · ${t.missingAttendance} Erscheinen offen · ${t.missingAmounts} Beträge fehlen`}
          tone={t.open + t.missingAttendance + t.missingAmounts > 0 ? "warn" : undefined}
        />
      </div>
      {t.open > 0 && (
        <p className="mb-4 text-sm">
          <Link href="/consultations" className="font-medium underline underline-offset-2">
            {t.open} Beratung{t.open === 1 ? "" : "en"} ohne Ergebnis
          </Link>{" "}
          – die Zahlen sind erst vollständig, wenn alle Ergebnisse eingetragen sind.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardTitle>Vom Lead zum Tattoo</CardTitle>
          <FunnelChart
            steps={[
              { label: "Leads", value: t.leads },
              { label: "Beratung gebucht", value: t.booked, note: pct(rate(t.booked, t.leads)) },
              { label: "Beratung stattgefunden", value: t.held, note: pct(rate(t.held, t.booked)) },
              {
                label: "Tattoo gebucht",
                value: t.wonFromConsultation,
                note: pct(rate(t.wonFromConsultation, t.held)),
              },
            ]}
          />
          <p className="mt-3 text-xs text-ink-soft">
            Prozent = Anteil der vorherigen Stufe. No-Shows: {t.noShow} (
            {pct(rate(t.noShow, t.booked))} der gebuchten).
          </p>
        </Card>
        <Card className="space-y-6">
          <ColumnChart
            title={`Leads pro ${report.granularity === "week" ? "Woche" : "Monat"}`}
            data={report.series.map((s) => ({
              key: s.key,
              label: s.label,
              tooltip: report.granularity === "week" ? `Woche ab ${s.label}` : s.label,
              value: s.metrics.leads,
            }))}
            format={(v) => String(v)}
          />
          <ColumnChart
            title={`Umsatz nach ${report.granularity === "week" ? "Lead-Woche" : "Lead-Monat"}`}
            data={report.series.map((s) => ({
              key: s.key,
              label: s.label,
              tooltip: report.granularity === "week" ? `Woche ab ${s.label}` : s.label,
              value: s.metrics.revenueCents,
            }))}
            format={(v) => formatEuro(v, true)}
          />
        </Card>

        <ConsultationAnalysis
          totals={consultationStats.totals}
          byMode={consultationStats.byMode.map((r) => ({
            ...r,
            label: r.key === "PHONE" ? "Telefon" : "Vor Ort",
          }))}
        />

        <Card className="lg:col-span-2">
          <CardTitle>Nach Kampagne</CardTitle>
          {report.byCampaign.length === 0 ? (
            <p className="text-sm text-ink-soft">Keine Leads im Zeitraum.</p>
          ) : (
            <MetricsTable
              first="Kampagne"
              showLeads
              rows={report.byCampaign.map((c) => ({
                key: c.key,
                label: (
                  <span>
                    {c.label}
                    <span className="block text-xs text-ink-soft">
                      Umsatz pro Lead:{" "}
                      {c.metrics.leads
                        ? formatEuro(Math.round(c.metrics.revenueCents / c.metrics.leads), true)
                        : "–"}
                    </span>
                  </span>
                ),
                metrics: c.metrics,
              }))}
            />
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Nach Tätowierer</CardTitle>
          {report.byTattooer.length === 0 ? (
            <p className="text-sm text-ink-soft">Noch keine Beratungen zu diesen Leads.</p>
          ) : (
            <MetricsTable
              first="Tätowierer"
              showLeads={false}
              showConversion
              rows={report.byTattooer.map((x) => ({
                key: x.key,
                label: tattooerName.get(x.key) ?? "Unbekannt",
                metrics: x.metrics,
              }))}
            />
          )}
        </Card>
      </div>
    </>
  );
}

/** ISO calendar week of a local date (YYYY-MM-DD). */
function isoWeek(localDate: string) {
  const [y, m, d] = localDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  return Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);
}

const dayMonth = (localDate: string) => `${localDate.slice(8, 10)}.${localDate.slice(5, 7)}.`;

const MONTH = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });
const monthName = (localDate: string) => MONTH.format(new Date(`${localDate}T12:00:00Z`));

function periodLabels(o: RevenueOutlook, start: string, index: number) {
  if (o.granularity === "month") {
    const name = monthName(start);
    const year = start.slice(0, 4);
    const sameYear = year === o.periods[0].start.slice(0, 4);
    return {
      title: `${name}${sameYear ? "" : ` ${year}`}`,
      sub: index === 0 ? "ab heute" : null,
      axis: `${name.slice(0, 3)}${sameYear ? "" : ` ${year.slice(2)}`}`,
      tooltip: `${name} ${year}`,
    };
  }
  const kw = `KW ${isoWeek(start)}`;
  const range = `${dayMonth(start)} – ${dayMonth(addDays(start, 6))}`;
  return {
    title: index === 0 ? "Diese Woche" : index === 1 ? "Nächste Woche" : kw,
    sub: index < 2 ? `${range} · ${kw}` : range,
    axis: dayMonth(start),
    tooltip: `${kw} (ab ${dayMonth(start)})`,
  };
}

/** One line of figures under a period: split by origin, deposits, open points. */
function FigureLine({ f }: { f: OutlookFigures }) {
  const parts = [
    `${f.sessions} Termin${f.sessions === 1 ? "" : "e"}`,
    `normal ${formatEuro(f.normal.plannedCents, true)}`,
    `Kampagnen ${formatEuro(f.campaigns.plannedCents, true)}`,
    `Anzahlung ${formatEuro(f.depositCents, true)}`,
  ];
  return (
    <p className="text-xs text-ink-soft">
      {parts.join(" · ")}
      {f.withoutDeposit > 0 && <> · {f.withoutDeposit} ohne Anzahlung</>}
      {f.missingPrice > 0 && (
        <span className="text-amber-700 dark:text-amber-400"> · {f.missingPrice} ohne Preis</span>
      )}
    </p>
  );
}

/**
 * Revenue outlook for the whole studio: planned revenue of open tattoo sessions by month or
 * week, split into normal appointments and appointments from campaigns (independent of the
 * lead period above; campaign and tattooer filters apply).
 */
function RevenueOutlookCard({
  data,
  monthsHref,
  weeksHref,
}: {
  data: RevenueOutlook;
  monthsHref: string;
  weeksHref: string;
}) {
  const { periods, later, total, bySource } = data;
  const open = total.plannedCents - total.depositCents;
  const rows = [
    ...periods.map((p, i) => ({ key: p.start, ...periodLabels(data, p.start, i), f: p })),
    ...(later.sessions > 0
      ? [
          {
            key: "later",
            title: "Später",
            sub:
              data.granularity === "month"
                ? `ab ${monthName(addMonthsLabel(periods[periods.length - 1].start))}`
                : `ab ${dayMonth(addDays(periods[periods.length - 1].start, 7))}`,
            f: later,
          },
        ]
      : []),
  ];
  const toggle = (href: string, active: boolean, label: string) => (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "rounded-md px-2.5 py-1 text-sm font-medium",
        active ? "bg-ink text-paper" : "text-ink-soft hover:bg-muted hover:text-ink",
      )}
    >
      {label}
    </Link>
  );
  return (
    <Card className="mb-5">
      <CardTitle
        action={
          <span className="flex gap-1">
            {toggle(monthsHref, data.granularity === "month", "Monate")}
            {toggle(weeksHref, data.granularity === "week", "Wochen")}
          </span>
        }
      >
        Umsatz-Ausblick
      </CardTitle>
      <p className="-mt-1 mb-4 text-sm text-ink-soft">
        Alle offenen Tattoo-Termine ab heute mit ihrem voraussichtlichen Preis – normale Termine und
        Termine aus Kampagnen. Der Zeitraum oben gilt hier nicht; Kampagne und Tätowierer schon.
      </p>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Erwartet"
          value={formatEuro(total.plannedCents, true)}
          sub={`normal ${formatEuro(total.normal.plannedCents, true)} · Kampagnen ${formatEuro(total.campaigns.plannedCents, true)}`}
        />
        <Tile
          label="Anzahlungen erhalten"
          value={formatEuro(total.depositCents, true)}
          sub={`${pct(rate(total.depositCents, total.plannedCents))} vom Erwarteten`}
        />
        <Tile
          label="Noch offen"
          value={formatEuro(Math.max(0, open), true)}
          sub="Erwartet minus Anzahlungen"
        />
        <Tile
          label="Termine"
          value={total.sessions}
          sub={`${total.withoutDeposit} ohne Anzahlung${total.missingPrice ? ` · ${total.missingPrice} ohne Preis` : ""}`}
          tone={total.missingPrice > 0 ? "warn" : undefined}
        />
      </div>
      {total.sessions === 0 ? (
        <p className="text-sm text-ink-soft">Keine offenen Tattoo-Termine.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <div className="space-y-6">
            <StackedColumnChart
              title={`Erwarteter Umsatz pro ${data.granularity === "month" ? "Monat" : "Woche"}`}
              series={[
                { key: "normal", label: "Normale Termine" },
                { key: "campaigns", label: "Aus Kampagnen" },
              ]}
              data={periods.map((p, i) => {
                const l = periodLabels(data, p.start, i);
                return {
                  key: p.start,
                  label: l.axis,
                  tooltip: l.tooltip,
                  values: [p.normal.plannedCents, p.campaigns.plannedCents],
                };
              })}
              format={(v) => formatEuro(v, true)}
              emptyLabel="In diesem Zeitraum nichts geplant"
            />
            <div>
              <p className="mb-1 text-sm font-medium">Nach Herkunft</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="py-2 pr-2 font-medium">Herkunft</th>
                    <th className="px-2 py-2 text-right font-medium">Termine</th>
                    <th className="px-2 py-2 text-right font-medium">Anzahlung</th>
                    <th className="py-2 pl-2 text-right font-medium">Erwartet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {bySource.map((s) => (
                    <tr key={s.campaignId}>
                      <td className="py-2 pr-2">
                        {s.normal ? "Normale Termine" : s.name}
                        <span className="block text-xs text-ink-soft">
                          {s.normal ? "ohne Kampagne" : "Kampagne"}
                          {s.withoutDeposit > 0 && ` · ${s.withoutDeposit} ohne Anzahlung`}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{s.sessions}</td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {formatEuro(s.depositCents, true)}
                      </td>
                      <td className="py-2 pl-2 text-right font-medium tabular-nums">
                        {formatEuro(s.plannedCents, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <ul className="divide-y divide-line self-start">
            {rows
              .filter((r) => r.f.sessions > 0)
              .map((r) => (
                <li key={r.key} className="py-2.5 first:pt-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-medium">
                      {r.title}
                      {r.sub && <span className="font-normal text-ink-soft"> · {r.sub}</span>}
                    </p>
                    <p className="text-sm font-semibold tabular-nums">
                      {formatEuro(r.f.plannedCents, true)}
                    </p>
                  </div>
                  <FigureLine f={r.f} />
                </li>
              ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** 1st of the month after the given month start (for the "Später" label). */
function addMonthsLabel(monthFirst: string) {
  const [y, m] = monthFirst.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}
