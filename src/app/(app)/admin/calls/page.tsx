import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge, Button, cn, EmptyState, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE, formatDateTime, formatRelative } from "@/lib/format";
import { CALL_REASONS, loadCallList, priorityLevel, type CallReason } from "@/lib/leads/call-list";
import { bookFromCallAction, recordCallAction } from "./actions";
import { BookFromCall } from "./book-form";
import { loadConsultationOptions, MODE_OPTION_LABELS } from "@/lib/consultation-options";
import { localDateOf } from "@/lib/time";

export const metadata: Metadata = { title: "Anrufliste" };

export default async function CallListPage({ searchParams }: PageProps<"/admin/calls">) {
  await requireAdmin();
  const params = await searchParams;
  const now = new Date();
  const [all, tattooers, consultation] = await Promise.all([
    loadCallList(prisma, now),
    prisma.tattooerProfile.findMany({
      where: { user: { active: true } },
      orderBy: { user: { name: "asc" } },
      select: { id: true, user: { select: { name: true } } },
    }),
    loadConsultationOptions(prisma),
  ]);
  const today = localDateOf(now, APP_TIMEZONE);
  const modes = consultation.modes.map((m) => ({ value: m, label: MODE_OPTION_LABELS[m] }));
  const people = tattooers.map((t) => ({ id: t.id, name: t.user.name }));
  const reason =
    typeof params.grund === "string" && params.grund in CALL_REASONS
      ? (params.grund as CallReason)
      : null;
  const items = reason ? all.filter((x) => x.reasons.includes(reason)) : all;
  const counts = new Map<CallReason, number>();
  for (const x of all) for (const r of x.reasons) counts.set(r, (counts.get(r) ?? 0) + 1);

  return (
    <>
      <PageHeader
        title="Anrufliste"
        description="Kunden, bei denen sich ein persönlicher Anruf lohnt – von NEEDL zusammengestellt, wichtigste oben. Nach dem Anruf kurz eintragen, wie es lief."
      />

      {typeof params.gebucht === "string" && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          ✅ Gebucht – {params.gebucht.slice(0, 200)}
        </p>
      )}

      <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Grund">
        <Link
          href="/admin/calls"
          role="tab"
          aria-selected={!reason}
          className={cn(
            "rounded-full border px-3 py-1 text-sm",
            !reason ? "border-ink bg-ink text-paper" : "border-line text-ink-soft hover:text-ink",
          )}
        >
          Alle ({all.length})
        </Link>
        {(Object.keys(CALL_REASONS) as CallReason[])
          .filter((r) => counts.get(r))
          .map((r) => (
            <Link
              key={r}
              href={`/admin/calls?grund=${r}`}
              role="tab"
              aria-selected={reason === r}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                reason === r
                  ? "border-ink bg-ink text-paper"
                  : "border-line text-ink-soft hover:text-ink",
              )}
            >
              {CALL_REASONS[r].label} ({counts.get(r)})
            </Link>
          ))}
      </div>

      {items.length === 0 ? (
        <EmptyState>Gerade niemand zum Anrufen – gut gemacht.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {items.map((x) => {
            const level = priorityLevel(x.priority);
            return (
              <li key={x.id} className="rounded-xl border border-line bg-surface p-4">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <Badge tone={level.tone}>{level.label}</Badge>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/chats?id=${x.id}`}
                        className="font-semibold underline-offset-2 hover:underline"
                      >
                        {x.name}
                      </Link>
                      <LeadStatusBadge status={x.status} />
                      {x.pinned && <Badge tone="amber">📌</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {x.reasons.map((r) => (
                        <span key={r} title={CALL_REASONS[r].hint}>
                          <Badge tone={r === x.reasons[0] ? "violet" : "gray"}>
                            {CALL_REASONS[r].label}
                          </Badge>
                        </span>
                      ))}
                    </div>
                    <p className="mt-1 text-sm text-ink-soft">{CALL_REASONS[x.reasons[0]].hint}</p>
                    {x.handoverNote && <p className="mt-1 text-sm">Übergabe: {x.handoverNote}</p>}
                    {x.idea && <p className="mt-1 text-sm">Idee: {x.idea}</p>}
                    {x.lastInboundText && (
                      <p className="mt-1 line-clamp-2 text-sm italic text-ink-soft">
                        Zuletzt vom Kunden: „{x.lastInboundText}“
                      </p>
                    )}
                    <p className="mt-1 text-xs text-ink-soft">
                      Letzte Nachricht {formatRelative(x.lastActivity, now)}
                    </p>
                    {x.callAttempts > 0 && x.lastCallAt && (
                      <p className="mt-1.5">
                        <Badge tone="amber">
                          📞 {x.callAttempts}× angerufen, nicht erreicht · zuletzt{" "}
                          {formatDateTime(x.lastCallAt)}
                        </Badge>
                      </p>
                    )}
                  </div>
                  <a
                    href={`tel:${x.phoneE164}`}
                    className="inline-flex items-center gap-2 rounded-lg bg-ink px-3.5 py-2 text-sm font-medium tabular-nums text-paper hover:bg-ink/85"
                  >
                    📞 {x.phoneE164}
                  </a>
                </div>
                <ActionForm
                  action={recordCallAction.bind(null, x.id)}
                  className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3"
                >
                  <Input
                    name="note"
                    placeholder="Notiz zum Anruf (optional)"
                    maxLength={1000}
                    className="min-w-48 flex-1"
                    aria-label="Notiz zum Anruf"
                  />
                  <Button type="submit" name="result" value="REACHED">
                    Erreicht
                  </Button>
                  <Button type="submit" name="result" value="NOT_REACHED" variant="secondary">
                    Nicht erreicht
                  </Button>
                  <Button type="submit" name="result" value="REMOVE" variant="ghost">
                    Entfernen
                  </Button>
                </ActionForm>
                <BookFromCall
                  action={bookFromCallAction.bind(null, x.id)}
                  tattooers={people}
                  modes={modes}
                  today={today}
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
