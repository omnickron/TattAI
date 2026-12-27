import type { Metadata } from "next";
import { manuallyHandled } from "@/lib/bot/state";
import Link from "next/link";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import {
  Badge,
  Button,
  ButtonLink,
  cn,
  EmptyState,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime, formatPhone } from "@/lib/format";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER, PLATFORM_LABELS } from "@/lib/labels";
import { listLeads, parseLeadFilters, type LeadFilters } from "@/lib/leads/queries";

export const metadata: Metadata = { title: "Kontakte" };

function pageHref(filters: LeadFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  if (filters.campaign) params.set("campaign", filters.campaign);
  if (filters.view === "customers") params.set("ansicht", "kunden");
  if (filters.manual) params.set("manuell", "1");
  if (filters.hideContacted) params.set("ohneKontaktiert", "1");
  if (filters.withLeads) params.set("leads", "1");
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/leads?${qs}` : "/leads";
}

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  const user = await requireUser();
  const filters = parseLeadFilters(await searchParams);
  const { contacts, total, pages, statusCounts, campaigns, manualCount } = await listLeads(
    user,
    filters,
  );
  const isAdmin = user.role === "ADMIN";
  const hasFilters = Boolean(
    filters.q || filters.status || filters.campaign || filters.manual || filters.hideContacted,
  );

  return (
    <>
      <PageHeader
        title="Kontakte"
        description={
          isAdmin
            ? `${total} ${total === 1 ? "Kontakt" : "Kontakte"}${hasFilters ? " (gefiltert)" : ""}${
                filters.withLeads ? " – mit allen Leads" : " – mit Termin oder von Hand angelegt"
              }`
            : filters.view === "customers"
              ? "Deine Kunden mit gebuchtem Tattoo"
              : "Kontakte mit Beratungsterminen bei dir"
        }
      />

      {isAdmin && (
        <div
          role="tablist"
          aria-label="Ansicht"
          className="mb-4 inline-grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm"
        >
          {[
            { leads: undefined, label: "Kontakte" },
            { leads: true as const, label: "Auch Leads" },
          ].map((v) => {
            const active = Boolean(filters.withLeads) === Boolean(v.leads);
            return (
              <Link
                key={v.label}
                role="tab"
                aria-selected={active}
                href={pageHref({ ...filters, withLeads: v.leads }, 1)}
                className={cn(
                  "rounded-md px-4 py-1.5 text-center font-medium",
                  active ? "bg-surface shadow-sm" : "text-ink-soft hover:text-ink",
                )}
              >
                {v.label}
              </Link>
            );
          })}
        </div>
      )}

      {!isAdmin && (
        <div
          role="tablist"
          aria-label="Ansicht"
          className="mb-4 inline-grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm"
        >
          {[
            { key: undefined, label: "Alle Kontakte" },
            { key: "customers" as const, label: "Kunden" },
          ].map((v) => {
            const active = filters.view === v.key;
            return (
              <Link
                key={v.label}
                role="tab"
                aria-selected={active}
                href={pageHref({ ...filters, view: v.key }, 1)}
                className={cn(
                  "rounded-md px-4 py-1.5 text-center font-medium",
                  active ? "bg-surface shadow-sm" : "text-ink-soft hover:text-ink",
                )}
              >
                {v.label}
              </Link>
            );
          })}
        </div>
      )}

      <form className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" role="search">
        {filters.view === "customers" && <input type="hidden" name="ansicht" value="kunden" />}
        {filters.withLeads && <input type="hidden" name="leads" value="1" />}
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
        <Select name="campaign" defaultValue={filters.campaign ?? ""} aria-label="Kampagne">
          <option value="">Alle Kampagnen</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.count})
            </option>
          ))}
        </Select>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm sm:col-span-4 sm:row-start-2">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              name="manuell"
              value="1"
              defaultChecked={filters.manual}
              className="h-4 w-4 accent-violet-600"
            />
            Nur manuell betreut ({manualCount})
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              name="ohneKontaktiert"
              value="1"
              defaultChecked={filters.hideContacted}
              className="h-4 w-4 accent-ink"
            />
            „Kontaktiert“ ausblenden
          </label>
        </div>
        <div className="flex gap-2">
          <Button type="submit" className="flex-1">
            Filtern
          </Button>
          {hasFilters && (
            <ButtonLink
              href={pageHref({ page: 1, view: filters.view, withLeads: filters.withLeads }, 1)}
              variant="ghost"
            >
              Zurücksetzen
            </ButtonLink>
          )}
        </div>
      </form>

      {contacts.length === 0 ? (
        <EmptyState>
          {hasFilters
            ? "Keine Kontakte für diese Filter gefunden."
            : filters.view === "customers"
              ? "Noch keine Kunden mit gebuchtem Tattoo."
              : isAdmin
                ? "Noch keine Kontakte eingegangen."
                : "Dir sind noch keine Kontakte zugeordnet. Sie erscheinen hier, sobald du Beratungstermine hast."}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,2fr)] gap-4 border-b border-line bg-muted/60 px-4 py-2 text-xs font-medium uppercase tracking-wide text-ink-soft md:grid">
            <span>Name</span>
            <span>Telefon</span>
            <span>Anfragen</span>
          </div>
          <ul className="divide-y divide-line">
            {contacts.map((c) => {
              const lead = c.latest;
              return (
                <li
                  key={c.contactId}
                  className="grid gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,2fr)] md:items-start"
                >
                  <span className="min-w-0">
                    <Link
                      href={`/leads/${lead.id}`}
                      className="block truncate font-medium hover:underline"
                    >
                      {c.name}
                    </Link>
                    {c.email && (
                      <span className="block truncate text-xs text-ink-soft">{c.email}</span>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums">
                    {formatPhone(lead.phoneE164, lead.phoneRaw)}
                    {!lead.phoneValid && <Badge tone="red">ungültig</Badge>}
                    {!lead.whatsappConsent && lead.phoneValid && (
                      <Badge tone="amber">ohne Einwilligung</Badge>
                    )}
                  </span>
                  <ul className="space-y-1">
                    {c.inquiries.map((i) => (
                      <li key={i.id}>
                        <Link
                          href={`/leads/${i.id}${i.manualUnreadAt ? "?tab=kontakt#chat" : ""}`}
                          className="-mx-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-1 text-sm hover:bg-muted/60"
                        >
                          <span className="min-w-0 truncate">
                            {[i.campaign.name, i.metaPlatform && PLATFORM_LABELS[i.metaPlatform]]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <LeadStatusBadge status={i.status} />
                          {manuallyHandled(i) && <Badge tone="violet">Manuell betreut</Badge>}
                          {i.manualUnreadAt && <Badge tone="red">Neue Nachricht</Badge>}
                          <span className="ml-auto text-xs text-ink-soft tabular-nums">
                            {formatDateTime(i.createdAt)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Seiten">
          {filters.page > 1 ? (
            <ButtonLink href={pageHref(filters, filters.page - 1)} variant="secondary">
              ← Zurück
            </ButtonLink>
          ) : (
            <span />
          )}
          <span className="text-ink-soft">
            Seite {filters.page} von {pages}
          </span>
          {filters.page < pages ? (
            <ButtonLink href={pageHref(filters, filters.page + 1)} variant="secondary">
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
