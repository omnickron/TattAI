"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn, EmptyState } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";
import { addFavoriteItem, checkItem, deleteFavorite, deleteItem } from "./actions";

/** Runs a server action, refreshes the page and keeps the last message. */
function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>(null);
  const run = (fn: () => Promise<ActionState>) =>
    start(async () => {
      setState(await fn());
      router.refresh();
    });
  return { pending, state, run };
}

function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p
      role="status"
      className={cn(
        "mt-2 text-xs",
        state.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600",
      )}
    >
      {state.message}
    </p>
  );
}

export function FavoriteChips({
  favorites,
  onList,
  editable,
}: {
  favorites: { id: string; name: string }[];
  onList: string[];
  editable: boolean;
}) {
  const { pending, state, run } = useAction();
  if (favorites.length === 0)
    return <p className="text-sm text-ink-soft">Noch keine häufigen Artikel.</p>;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {favorites.map((f) => {
          const listed = onList.includes(f.name.toLowerCase());
          return editable ? (
            <span
              key={f.id}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-1 pr-1 pl-3 text-sm"
            >
              {f.name}
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => deleteFavorite(f.id))}
                aria-label={`${f.name} entfernen`}
                className="rounded-full px-1.5 text-ink-soft hover:bg-muted hover:text-ink"
              >
                ×
              </button>
            </span>
          ) : (
            <button
              key={f.id}
              type="button"
              disabled={pending || listed}
              onClick={() => run(() => addFavoriteItem(f.name))}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm font-medium",
                listed
                  ? "border-line bg-muted text-ink-soft"
                  : "border-line bg-surface hover:bg-muted",
              )}
            >
              {listed ? `✓ ${f.name}` : `+ ${f.name}`}
            </button>
          );
        })}
      </div>
      <Status state={state} />
    </div>
  );
}

type Row = {
  id: string;
  name: string;
  quantity: string | null;
  by: string;
  own: boolean;
  createdAt: string;
  doneAt: string | null;
  doneBy: string | null;
};

const day = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Europe/Berlin",
  }).format(new Date(iso));

export function OrderRows({
  rows,
  isAdmin,
  empty,
}: {
  rows: Row[];
  isAdmin: boolean;
  empty: string;
}) {
  const { pending, state, run } = useAction();
  if (rows.length === 0) return empty ? <EmptyState>{empty}</EmptyState> : null;
  return (
    <div>
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const done = Boolean(r.doneAt);
          return (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              {isAdmin ? (
                <input
                  type="checkbox"
                  checked={done}
                  disabled={pending}
                  onChange={(e) => run(() => checkItem(r.id, e.target.checked))}
                  aria-label={`${r.name} ${done ? "wieder öffnen" : "abhaken"}`}
                  className="size-5 shrink-0 accent-current"
                />
              ) : (
                <span
                  aria-hidden
                  className={cn(
                    "size-5 shrink-0 rounded border border-line text-center text-xs leading-[18px]",
                    done && "bg-muted",
                  )}
                >
                  {done ? "✓" : ""}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-medium", done && "text-ink-soft line-through")}>
                  {r.name}
                  {r.quantity && <span className="font-normal text-ink-soft"> · {r.quantity}</span>}
                </p>
                <p className="text-xs text-ink-soft">
                  {r.own ? "Von dir" : `Von ${r.by}`} am {day(r.createdAt)}
                  {done && r.doneAt && ` · abgehakt ${day(r.doneAt)}`}
                  {done && r.doneBy && ` von ${r.doneBy}`}
                </p>
              </div>
              {r.own && !done && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => deleteItem(r.id))}
                  className="rounded-lg px-2 py-1 text-sm text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
                >
                  Löschen
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Status state={state} />
    </div>
  );
}
