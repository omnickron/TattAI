import type { ReactNode } from "react";
import { cn } from "./ui";

/** Key figure tile (reports). */
export function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "warn";
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-surface p-4",
        tone === "warn" && "border-amber-300 dark:border-amber-800",
      )}
    >
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-soft">{sub}</p>}
    </div>
  );
}
