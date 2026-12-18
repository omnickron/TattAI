import Link from "next/link";
import { cn } from "@/components/ui";

export const CAMPAIGN_TABS = [
  { key: "uebersicht", label: "Übersicht" },
  { key: "einstellungen", label: "Einstellungen & Formulare" },
] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number]["key"];

export function CampaignTabs({ id, active }: { id: string; active: CampaignTab }) {
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Kampagne">
      {CAMPAIGN_TABS.map((t) => (
        <Link
          key={t.key}
          href={t.key === "uebersicht" ? `/campaigns/${id}` : `/campaigns/${id}?tab=${t.key}`}
          aria-current={active === t.key ? "page" : undefined}
          className={cn(
            "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium",
            active === t.key
              ? "border-ink text-ink"
              : "border-transparent text-ink-soft hover:text-ink",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
