import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { StatTile } from "@/components/stat-tile";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardTitle,
  cn,
  Field,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { CAMPAIGN_STATUS_LABELS, listCampaigns } from "@/lib/campaigns/campaigns";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE, formatDate } from "@/lib/format";
import { formatEuro } from "@/lib/outcomes/money";
import { loadReport } from "@/lib/reports/load";
import { periodPresets } from "@/lib/reports/presets";
import { rate } from "@/lib/reports/report";
import { isLocalDate, localDateOf } from "@/lib/time";
import {
  addFormAction,
  moveFormAction,
  removeFormAction,
  setFallbackAction,
  updateCampaignAction,
} from "../actions";
import { BotTab } from "./bot-tab";
import { CallsTab } from "./calls-tab";
import { FairnessTab } from "./fairness-tab";
import { LeadsTab } from "./leads-tab";
import { MessagesTab } from "./messages-tab";
import { CAMPAIGN_TABS, CampaignTabs, DIRECT_TABS, type CampaignTab } from "./tabs";

export const metadata: Metadata = { title: "Kampagne" };

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)} %`);

export default async function CampaignPage({ params, searchParams }: PageProps<"/campaigns/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { forms: { orderBy: { createdAt: "asc" } } },
  });
  if (!campaign) notFound();
  const direct = campaign.kind === "DIRECT";
  const tabs = direct ? DIRECT_TABS : CAMPAIGN_TABS.map((t) => t.key);
  const requested = CAMPAIGN_TABS.find((t) => t.key === str("tab"))?.key;
  const tab: CampaignTab = requested && tabs.includes(requested) ? requested : "uebersicht";
  const status = CAMPAIGN_STATUS_LABELS[campaign.status];
  // Migrated campaigns ("Gewinnspiel") are newer than their first leads
  const firstLead = await prisma.lead.findFirst({
    where: { campaignId: campaign.id },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  const since =
    firstLead && firstLead.createdAt < campaign.createdAt
      ? firstLead.createdAt
      : campaign.createdAt;

  return (
    <>
      <p className="mb-1 text-sm">
        <Link href="/campaigns" className="text-ink-soft hover:text-ink">
          ← Kampagnen
        </Link>
      </p>
      <PageHeader
        title={campaign.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {direct ? (
              <span>Von Hand angelegte Kontakte – ohne Erstnachrichten und ohne Fairness.</span>
            ) : (
              <Badge tone={status.tone}>{status.label}</Badge>
            )}
            {campaign.isFallback && <Badge tone="blue">Neue Formulare landen hier</Badge>}
            {!direct && <span>Seit {formatDate(since)}</span>}
            {campaign.description && <span>· {campaign.description}</span>}
          </span>
        }
        actions={
          <ButtonLink href={`/leads?campaign=${campaign.id}`} variant="secondary">
            Gebuchte Kontakte
          </ButtonLink>
        }
      />
      <CampaignTabs id={campaign.id} active={tab} tabs={tabs}>
        {tab === "uebersicht" && (
          <Overview campaignId={campaign.id} from={str("from")} to={str("to")} />
        )}
        {tab === "leads" && (
          <LeadsTab
            campaignId={campaign.id}
            params={{
              q: str("q"),
              status: str("status"),
              manuell: str("manuell"),
              page: str("page"),
            }}
          />
        )}
        {tab === "anrufliste" && (
          <CallsTab campaignId={campaign.id} reasonParam={str("grund")} booked={str("gebucht")} />
        )}
        {tab === "nachrichten" && <MessagesTab campaignId={campaign.id} />}
        {tab === "bot" && <BotTab campaign={campaign} />}
        {tab === "fairness" && <FairnessTab campaignId={campaign.id} />}
        {tab === "einstellungen" && <Settings campaign={campaign} />}
      </CampaignTabs>
    </>
  );
}

async function Overview({
  campaignId,
  from: f,
  to: t,
}: {
  campaignId: string;
  from: string;
  to: string;
}) {
  const now = new Date();
  const today = localDateOf(now, APP_TIMEZONE);
  const presets = periodPresets(today);
  let from = isLocalDate(f) ? f : presets[1].from;
  let to = isLocalDate(t) ? t : today;
  if (from > to) [from, to] = [to, from];
  const report = await loadReport(prisma, {
    from,
    to,
    campaign: campaignId,
    now,
    timeZone: APP_TIMEZONE,
  });
  const m = report.totals;
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-1">
        {presets.map((p) => (
          <Link
            key={p.label}
            href={`/campaigns/${campaignId}?from=${p.from}&to=${p.to}`}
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
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Leads" value={m.leads} />
        <StatTile label="Beratung gebucht" value={m.booked} sub={pct(rate(m.booked, m.leads))} />
        <StatTile label="Stattgefunden" value={m.held} sub={`${m.noShow} No-Show`} />
        <StatTile
          label="Abschlüsse"
          value={m.won}
          sub={`${pct(rate(m.wonFromConsultation, m.held))} der Beratungen`}
        />
        <StatTile label="Offen" value={m.open} sub="noch keine Entscheidung" />
        <StatTile label="Umsatz" value={formatEuro(m.revenueCents)} />
      </div>
      <p className="mt-3 text-xs text-ink-soft">
        Leads mit Eingang im gewählten Zeitraum und was daraus wurde.{" "}
        <Link
          href={`/admin/dashboard?from=${from}&to=${to}&campaign=${campaignId}`}
          className="underline"
        >
          Ausführliche Auswertung
        </Link>
      </p>
    </>
  );
}

async function Settings({
  campaign,
}: {
  campaign: {
    id: string;
    name: string;
    description: string | null;
    status: "ACTIVE" | "PAUSED" | "ARCHIVED";
    isFallback: boolean;
    forms: Array<{ metaFormId: string; label: string | null; autoAssigned: boolean }>;
  };
}) {
  const campaigns = (await listCampaigns(prisma)).filter((c) => c.kind === "META");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardTitle>Kampagne</CardTitle>
        <ActionForm action={updateCampaignAction.bind(null, campaign.id)} className="space-y-3">
          <Field label="Name" htmlFor="c-name">
            <Input id="c-name" name="name" defaultValue={campaign.name} required />
          </Field>
          <Field label="Beschreibung (optional)" htmlFor="c-description">
            <Input
              id="c-description"
              name="description"
              defaultValue={campaign.description ?? ""}
            />
          </Field>
          <Field
            label="Status"
            htmlFor="c-status"
            hint="Pausiert: neue Leads werden gespeichert, bekommen aber keine automatischen Nachrichten. Beendet: bleibt nur in der Auswertung."
          >
            <Select id="c-status" name="status" defaultValue={campaign.status}>
              <option value="ACTIVE">Aktiv</option>
              <option value="PAUSED">Pausiert</option>
              <option value="ARCHIVED">Beendet</option>
            </Select>
          </Field>
          <Button type="submit">Speichern</Button>
        </ActionForm>
      </Card>

      <Card>
        <CardTitle>Meta-Formulare</CardTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Leads aus diesen Lead-Formularen gehören zu dieser Kampagne. Die Formular-ID findest du im
          Meta-Werbeanzeigenmanager bei der Anzeige unter „Instant-Formular“.
        </p>
        {campaign.forms.length === 0 ? (
          <p className="mb-3 text-sm text-ink-soft">Noch kein Formular zugeordnet.</p>
        ) : (
          <ul className="mb-4 divide-y divide-line text-sm">
            {campaign.forms.map((f) => (
              <li key={f.metaFormId} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{f.label || "Formular"}</span>
                  <span className="font-mono text-xs text-ink-soft">{f.metaFormId}</span>
                  {f.autoAssigned && <Badge tone="amber">automatisch zugeordnet</Badge>}
                </div>
                <ActionForm
                  action={moveFormAction.bind(null, f.metaFormId)}
                  className="grid items-start gap-2 *:mt-0! sm:grid-cols-[1fr_1fr_auto]"
                >
                  <Input
                    name="label"
                    defaultValue={f.label ?? ""}
                    placeholder="Bezeichnung"
                    aria-label="Bezeichnung des Formulars"
                  />
                  <Select name="campaignId" defaultValue={campaign.id} aria-label="Kampagne">
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  <Button type="submit" variant="secondary">
                    Speichern
                  </Button>
                </ActionForm>
                <ActionForm
                  action={removeFormAction.bind(null, f.metaFormId)}
                  confirm="Zuordnung wirklich entfernen?"
                >
                  <Button type="submit" variant="ghost" className="px-2 py-1 text-xs text-red-600">
                    Zuordnung entfernen
                  </Button>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <ActionForm
          action={addFormAction.bind(null, campaign.id)}
          className="grid gap-2 border-t border-line pt-3 *:mt-0! sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <Field label="Formular-ID" htmlFor="form-id">
            <Input id="form-id" name="metaFormId" inputMode="numeric" required />
          </Field>
          <Field label="Bezeichnung" htmlFor="form-label">
            <Input id="form-label" name="label" placeholder="z. B. Gewinnspiel-Formular" />
          </Field>
          <Button type="submit" variant="secondary">
            Zuordnen
          </Button>
        </ActionForm>
      </Card>

      <Card className="lg:col-span-2">
        <CardTitle>Neue, noch nicht zugeordnete Formulare</CardTitle>
        {campaign.isFallback ? (
          <p className="text-sm text-ink-soft">
            Kommt ein Lead aus einem Formular, das noch keiner Kampagne zugeordnet ist, landet er in{" "}
            <strong className="text-ink">dieser</strong> Kampagne. Das Formular erscheint dann oben
            mit „automatisch zugeordnet“, und du kannst es verschieben.
          </p>
        ) : (
          <ActionForm action={setFallbackAction.bind(null, campaign.id)} className="space-y-3">
            <p className="text-sm text-ink-soft">
              Leads aus Formularen, die noch keiner Kampagne zugeordnet sind, landen zurzeit in
              einer anderen Kampagne.
            </p>
            <Button type="submit" variant="secondary">
              Neue Formulare hier aufnehmen
            </Button>
          </ActionForm>
        )}
      </Card>
    </div>
  );
}
