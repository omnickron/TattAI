import type { Metadata } from "next";
import { manuallyHandled } from "@/lib/bot/state";
import Link from "next/link";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge, Button, ButtonLink, cn, Input } from "@/components/ui";
import { leadScope, requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { loadChatPanel } from "@/lib/leads/chat-panel";
import { CHAT_FILTERS, listChats, parseChatFilter, type ChatFilter } from "@/lib/leads/chats";
import { ChatSection } from "../leads/[id]/chat";

export const metadata: Metadata = { title: "Chats" };

function href(filter: ChatFilter, q: string, page = 1, id?: string) {
  const p = new URLSearchParams();
  if (filter !== "alle") p.set("filter", filter);
  if (q) p.set("q", q);
  if (page > 1) p.set("page", String(page));
  if (id) p.set("id", id);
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
  // The open chat (right side); loading it also marks it as read
  const selectedId = typeof params.id === "string" ? params.id : null;
  const selected = selectedId ? await loadChatPanel(user, selectedId) : null;
  const { chats, total, pages } = await listChats(prisma, {
    leadScope: leadScope(user),
    scope: { isAdmin: user.role === "ADMIN", tattooerId: user.tattooerProfile?.id ?? null },
    filter,
    q: q || undefined,
    page,
    now,
  });

  const list = (
    <>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Chats</h1>
        <span className="text-xs text-ink-soft">{total} Unterhaltungen</span>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter">
        {(Object.keys(CHAT_FILTERS) as ChatFilter[]).map((f) => (
          <Link
            key={f}
            role="tab"
            aria-selected={filter === f}
            href={href(f, q, 1, selectedId ?? undefined)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs",
              filter === f
                ? "border-ink bg-ink text-paper"
                : "border-line text-ink-soft hover:text-ink",
            )}
          >
            {CHAT_FILTERS[f]}
          </Link>
        ))}
      </div>
      <form className="mb-2 flex gap-2" role="search">
        {filter !== "alle" && <input type="hidden" name="filter" value={filter} />}
        {selectedId && <input type="hidden" name="id" value={selectedId} />}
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

      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-line bg-surface">
        {chats.length === 0 ? (
          <p className="p-4 text-sm text-ink-soft">
            {filter === "alle" && !q
              ? "Noch keine Unterhaltungen."
              : "Keine Unterhaltungen für diesen Filter."}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {chats.map((c) => {
              const last = c.last;
              const active = c.id === selectedId;
              const unread = Boolean(c.manualUnreadAt) && !active;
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
              const text =
                last?.body ?? (last?.templateName ? `[Vorlage ${last.templateName}]` : "");
              return (
                <li key={c.id}>
                  <Link
                    href={href(filter, q, page, c.id)}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50",
                      unread && "bg-violet-50/60 dark:bg-violet-950/20",
                      active && "bg-muted",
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
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        <LeadStatusBadge status={c.status} />
                        {unread && <Badge tone="violet">Neu</Badge>}
                        {c.handoverOpen && <Badge tone="red">Braucht euch</Badge>}
                        {manuallyHandled(c) && <Badge tone="violet">Manuell</Badge>}
                        {c.whatsappOptOut && <Badge tone="red">Opt-out</Badge>}
                        {c.windowOpen && !c.whatsappOptOut && <Badge tone="green">24 h</Badge>}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 && (
          <nav
            className="flex items-center justify-between border-t border-line p-2 text-xs"
            aria-label="Seiten"
          >
            {page > 1 ? (
              <ButtonLink href={href(filter, q, page - 1, selectedId ?? undefined)} variant="ghost">
                ← Zurück
              </ButtonLink>
            ) : (
              <span />
            )}
            <span className="text-ink-soft">
              Seite {page} von {pages}
            </span>
            {page < pages ? (
              <ButtonLink href={href(filter, q, page + 1, selectedId ?? undefined)} variant="ghost">
                Weiter →
              </ButtonLink>
            ) : (
              <span />
            )}
          </nav>
        )}
      </div>
    </>
  );

  const lead = selected?.lead;
  return (
    // Messenger layout: list on the left, the open chat large on the right; on phones one at a time
    <div className="grid h-[calc(100dvh-9.5rem)] gap-4 lg:h-[calc(100dvh-5rem)] lg:grid-cols-[22rem_minmax(0,1fr)]">
      <aside className={cn("min-h-0 flex-col", selected ? "hidden lg:flex" : "flex")}>{list}</aside>
      <section className={cn("min-h-0 flex-col", selected ? "flex" : "hidden lg:flex")}>
        {selected && lead ? (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link
                href={href(filter, q, page)}
                className="text-sm text-ink-soft hover:text-ink lg:hidden"
              >
                ← Chats
              </Link>
              <h2 className="text-lg font-semibold">{lead.name}</h2>
              <LeadStatusBadge status={lead.status} />
              {lead.phoneE164 && (
                <a
                  href={`tel:${lead.phoneE164}`}
                  className="text-sm tabular-nums text-ink-soft hover:text-ink"
                >
                  {lead.phoneE164}
                </a>
              )}
              <Link
                href={`/leads/${lead.id}`}
                className="ml-auto text-sm underline-offset-2 hover:underline"
              >
                Kontakt öffnen →
              </Link>
            </div>
            <div className="min-h-0 flex-1">
              <ChatSection {...selected.props} panel />
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-line text-sm text-ink-soft">
            {selectedId ? "Chat nicht gefunden." : "Wähle links einen Chat."}
          </div>
        )}
      </section>
    </div>
  );
}
