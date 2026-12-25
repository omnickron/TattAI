import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import {
  Badge,
  Button,
  Card,
  CardTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { CAMPAIGN_STATUS_LABELS, DIRECT_CAMPAIGN_ID } from "@/lib/campaigns/campaigns";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE, formatDate } from "@/lib/format";
import { formatEuro } from "@/lib/outcomes/money";
import { loadReport } from "@/lib/reports/load";
import { addDays, localDateOf } from "@/lib/time";
import { createCampaignAction } from "./actions";

export const metadata: Metadata = { title: "Kampagnen" };

export default async function CampaignsPage() {
  await requireAdmin();
  const now = new Date();
  const today = localDateOf(now, APP_TIMEZONE);
  const [campaigns, recent, allTime] = await Promise.all([
    prisma.campaign.findMany({
      where: { kind: "META" },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      include: { _count: { select: { forms: true } } },
    }),
    loadReport(prisma, { from: addDays(today, -29), to: today, now, timeZone: APP_TIMEZONE }),
    loadReport(prisma, { from: "2020-01-01", to: today, now, timeZone: APP_TIMEZONE }),
  ]);
  const metricsOf = (r: typeof recent, id: string) =>
    r.byCampaign.find((c) => c.key === id)?.metrics;

  return (
    <>
      <PageHeader
        title="Kampagnen"
        description="Jede Kampagne hat eigene Meta-Formulare, Erstnachrichten, Bot-Wissen und Fairness. Alle laufen über dieselbe WhatsApp-Nummer."
      />

      {campaigns.length === 0 ? (
        <EmptyState>Noch keine Kampagne angelegt.</EmptyState>
      ) : (
        <ul className="mb-6 grid gap-3 md:grid-cols-2">
          {campaigns.map((c) => {
            const status = CAMPAIGN_STATUS_LABELS[c.status];
            const m30 = metricsOf(recent, c.id);
            const all = metricsOf(allTime, c.id);
            return (
              <li key={c.id}>
                <Link
                  href={`/campaigns/${c.id}`}
                  className="block rounded-xl border border-line bg-surface p-4 transition-colors hover:border-ink/30"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                    <Badge tone={status.tone}>{status.label}</Badge>
                    {c.isFallback && <Badge tone="blue">Neue Formulare</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    Seit {formatDate(c.createdAt)} · {c._count.forms}{" "}
                    {c._count.forms === 1 ? "Formular" : "Formulare"}
                  </p>
                  <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[
                      ["Leads 30 T.", m30?.leads ?? 0],
                      ["Leads gesamt", all?.leads ?? 0],
                      ["Beratungen", all?.booked ?? 0],
                      ["Umsatz", formatEuro(all?.revenueCents ?? 0)],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="min-w-0 rounded-lg bg-muted/60 px-1 py-2">
                        <dd className="truncate text-sm font-semibold tabular-nums">{value}</dd>
                        <dt className="truncate text-[11px] text-ink-soft">{label}</dt>
                      </div>
                    ))}
                  </dl>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mb-6 text-sm text-ink-soft">
        Von Hand angelegte Kontakte gehören zu{" "}
        <Link href={`/campaigns/${DIRECT_CAMPAIGN_ID}`} className="underline">
          „Ohne Kampagne“
        </Link>{" "}
        – dort stellt ihr ihre Erinnerungen und Nachrichten nach dem Termin ein.
      </p>

      <Card className="max-w-xl">
        <CardTitle>Neue Kampagne</CardTitle>
        <ActionForm action={createCampaignAction} className="space-y-3">
          <Field label="Name" htmlFor="campaign-name">
            <Input id="campaign-name" name="name" placeholder="z. B. Winter-Flash 2027" required />
          </Field>
          <Field label="Beschreibung (optional)" htmlFor="campaign-description">
            <Input
              id="campaign-description"
              name="description"
              placeholder="Angebot, Zielgruppe …"
            />
          </Field>
          {campaigns.length > 0 && (
            <Field
              label="Einstellungen übernehmen von"
              htmlFor="campaign-copy"
              hint="Kopiert Nachrichten, Sprachnachricht, Bot-Zusatzwissen und Fairness – keine Formulare und keine Leads."
            >
              <Select id="campaign-copy" name="copyFrom" defaultValue="">
                <option value="">Leer anfangen</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Button type="submit">Kampagne anlegen</Button>
        </ActionForm>
      </Card>
    </>
  );
}
