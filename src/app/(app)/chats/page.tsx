import type { Metadata } from "next";
import Link from "next/link";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge, Button, ButtonLink, cn, EmptyState, Input, PageHeader } from "@/components/ui";
import { leadScope, requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { CHAT_FILTERS, listChats, parseChatFilter, type ChatFilter } from "@/lib/leads/chats";

export const metadata: Metadata = { title: "Chats" };

function href(filter: ChatFilter, q: string, page = 1) {
  const p = new URLSearchParams();
  if (filter !== "alle") p.set("filter", filter);
  if (q) p.set("q", q);
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `/chats?${s}` : "/chats";
}

function Initials({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-ink-soft"
    >
      {letters || "?"}
    </span>
  );
}

export default async function ChatsPage({ searchParams }: PageProps<"/chats">) {
  const user = await requireUser();
  const params = await searchParams;
  const filter = parseChatFilter(params.filter);
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const page = Math.max(1, Number.parseInt(String(params.page ?? "1"), 10) || 1);
  const now = new Date();
  const { chats, total, pages } = await listChats(prisma, {
    leadScope: leadScope(user),
    scope: { isAdmin: user.role === "ADMIN", tattooerId: user.tattooerProfile?.id ?? null },
    filter,
    q: q || undefined,
    page,
    now,
  });

  return (
    <>
      <PageHeader
        title="Chats"
        description={`${total} ${total === 1 ? "Unterhaltung" : "Unterhaltungen"} – die neueste oben`}
      />

      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter">
        {(Object.keys(CHAT_FILTERS) as ChatFilter[]).map((f) => (
          <Link
            key={f}
            role="tab"
            aria-selected={filter === f}
            href={href(f, q)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              filter === f
                ? "border-ink bg-ink text-paper"
                : "border-line text-ink-soft hover:text-ink",
            )}
          >
            {CHAT_FILTERS[f]}
          </Link>
        ))}
      </div>

      <form className="mb-4 flex gap-2" role="search">
        {filter !== "alle" && <input type="hidden" name="filter" value={filter} />}
        <Input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name oder Telefon suchen"
          aria-label="Suche"
        />
        <Button type="submit" variant="secondary">
          Suchen
        </Button>
      </form>

      {chats.length === 0 ? (
        <EmptyState>
          {filter === "alle" && !q
            ? "Noch keine Unterhaltungen."
            : "Keine Unterhaltungen für diesen Filter."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {chats.map((c) => {
            const last = c.last;
            const unread = Boolean(c.manualUnreadAt);
            const who =
              last?.direction === "INBOUND"
                ? ""
                : last?.sentByBot
                  ? "Bot: "
                  : last?.sentBy
                    ? last.sentById === user.id
                      ? "Du: "
                      : `${last.sentBy.name.split(/\s+/)[0]}: `
                    : "Automatisch: ";
            const text = last?.body ?? (last?.templateName ? `[Vorlage ${last.templateName}]` : "");
            return (
              <li key={c.id}>
                <Link
                  href={`/leads/${c.id}#chat`}
                  className={cn(
                    "flex items-center gap-3 px-4 py-3 hover:bg-muted/50",
                    unread && "bg-violet-50/60 dark:bg-violet-950/20",
                  )}
                >
                  <Initials name={c.name} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className={cn("truncate", unread ? "font-semibold" : "font-medium")}>
                        {c.name}
                      </span>
                      {last && (
                        <span
                          className={cn(
                            "ml-auto shrink-0 text-xs tabular-nums",
                            unread ? "font-semibold text-violet-700" : "text-ink-soft",
                          )}
                        >
                          {formatRelative(last.sentAt, now)}
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        "block truncate text-sm",
                        unread ? "text-ink" : "text-ink-soft",
                        last?.status === "failed" && "text-red-600",
                      )}
                    >
                      {last?.status === "failed" && "⚠ "}
                      {who}
                      {text}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      <LeadStatusBadge status={c.status} />
                      {unread && <Badge tone="violet">Neue Nachricht</Badge>}
                      {c.handoverOpen && <Badge tone="red">Braucht euch</Badge>}
                      {!c.botEnabled && <Badge tone="violet">Manuell betreut</Badge>}
                      {c.whatsappOptOut && <Badge tone="red">Opt-out</Badge>}
                      {c.windowOpen && !c.whatsappOptOut && <Badge tone="green">24 h offen</Badge>}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Seiten">
          {page > 1 ? (
            <ButtonLink href={href(filter, q, page - 1)} variant="secondary">
              ← Zurück
            </ButtonLink>
          ) : (
            <span />
          )}
          <span className="text-ink-soft">
            Seite {page} von {pages}
          </span>
          {page < pages ? (
            <ButtonLink href={href(filter, q, page + 1)} variant="secondary">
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
