import Link from "next/link";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge, Button, ButtonLink, EmptyState, Input, Select } from "@/components/ui";
import type { LeadStatus } from "@/generated/prisma/client";
import { requireUser } from "@/lib/auth/session";
import { manuallyHandled } from "@/lib/bot/state";
import { formatDateTime, formatPhone } from "@/lib/format";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER, PLATFORM_LABELS } from "@/lib/labels";
import { listCampaignInquiries, type CampaignLeadFilters } from "@/lib/leads/queries";

function href(campaignId: string, f: CampaignLeadFilters, page: number) {
  const params = new URLSearchParams({ tab: "leads" });
  if (f.q) params.set("q", f.q);
  if (f.status) params.set("status", f.status);
  if (f.manual) params.set("manuell", "1");
  if (page > 1) params.set("page", String(page));
  return `/campaigns/${campaignId}?${params}`;
}

/** Leads of a campaign: every inquiry from its forms, also people without a booking. */
export async function LeadsTab({
  campaignId,
  params,
}: {
  campaignId: string;
  params: { q: string; status: string; manuell: string; page: string };
}) {
  const user = await requireUser();
  const page = Number.parseInt(params.page, 10);
  const filters: CampaignLeadFilters = {
    q: params.q.trim() || undefined,
    status: LEAD_STATUS_ORDER.includes(params.status as LeadStatus)
      ? (params.status as LeadStatus)
      : undefined,
    manual: params.manuell === "1" || undefined,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
  const { inquiries, total, pages, statusCounts, manualCount } = await listCampaignInquiries(
    user,
    campaignId,
    filters,
  );
  const hasFilters = Boolean(filters.q || filters.status || filters.manual);

  return (
    <>
      <p className="mb-4 text-sm text-ink-soft">
        Alle Anfragen aus dieser Kampagne ({total}
        {hasFilters ? ", gefiltert" : ""}). Wer eine Beratung oder einen Tattoo-Termin bucht,
        erscheint zusätzlich unter{" "}
        <Link href="/leads" className="underline">
          Kontakte
        </Link>
        .
      </p>

      <form className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]" role="search">
        <input type="hidden" name="tab" value="leads" />
        <Input
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder="Name, Telefon oder E-Mail suchen"
          aria-label="Suche"
        />
        <Select name="status" defaultValue={filters.status ?? ""} aria-label="Status">
          <option value="">Alle Status</option>
          {LEAD_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]} ({statusCounts[s] ?? 0})
            </option>
          ))}
        </Select>
        <div className="flex gap-2">
          <Button type="submit" className="flex-1">
            Filtern
          </Button>
          {hasFilters && (
            <ButtonLink href={href(campaignId, { page: 1 }, 1)} variant="ghost">
              Zurücksetzen
            </ButtonLink>
          )}
        </div>
        <label className="inline-flex items-center gap-2 text-sm sm:col-span-3">
          <input
            type="checkbox"
            name="manuell"
            value="1"
            defaultChecked={filters.manual}
            className="h-4 w-4 accent-violet-600"
          />
          Nur manuell betreut ({manualCount})
        </label>
      </form>

      {inquiries.length === 0 ? (
        <EmptyState>
          {hasFilters
            ? "Keine Anfragen für diese Filter gefunden."
            : "Aus dieser Kampagne sind noch keine Anfragen eingegangen."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {inquiries.map((i) => (
            <li key={i.id}>
              <Link
                href={`/leads/${i.id}${i.manualUnreadAt ? "?tab=kontakt#chat" : ""}`}
                className="grid gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/60 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto] md:items-center"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{i.contact?.name ?? i.name}</span>
                  {i.metaPlatform && (
                    <span className="block text-xs text-ink-soft">
                      {PLATFORM_LABELS[i.metaPlatform]}
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
                  {formatPhone(i.phoneE164, i.phoneRaw)}
                  {!i.phoneValid && <Badge tone="red">ungültig</Badge>}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <LeadStatusBadge status={i.status} />
                  {i._count.consultations > 0 && <Badge tone="green">Kontakt</Badge>}
                  {manuallyHandled(i) && <Badge tone="violet">Manuell betreut</Badge>}
                  {i.manualUnreadAt && <Badge tone="red">Neue Nachricht</Badge>}
                </span>
                <span className="text-xs text-ink-soft tabular-nums md:text-right">
                  {formatDateTime(i.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Seiten">
          {filters.page > 1 ? (
            <ButtonLink href={href(campaignId, filters, filters.page - 1)} variant="secondary">
              ← Zurück
            </ButtonLink>
          ) : (
            <span />
          )}
          <span className="text-ink-soft">
            Seite {filters.page} von {pages}
          </span>
          {filters.page < pages ? (
            <ButtonLink href={href(campaignId, filters, filters.page + 1)} variant="secondary">
              Weiter →
            </ButtonLink>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
