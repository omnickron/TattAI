import Link from "next/link";
import { cn } from "@/components/ui";

export const CAMPAIGN_TABS = [
  { key: "uebersicht", label: "Übersicht" },
  { key: "nachrichten", label: "Nachrichten" },
  { key: "bot", label: "Bot" },
  { key: "fairness", label: "Fairness" },
  { key: "einstellungen", label: "Einstellungen & Formulare" },
] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number]["key"];

/** "Ohne Kampagne" has no opening messages, bot notes or forms. */
export const DIRECT_TABS: readonly CampaignTab[] = ["uebersicht", "nachrichten", "fairness"];

export function CampaignTabs({
  id,
  active,
  tabs = CAMPAIGN_TABS.map((t) => t.key),
}: {
  id: string;
  active: CampaignTab;
  tabs?: readonly CampaignTab[];
}) {
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line" aria-label="Kampagne">
      {CAMPAIGN_TABS.filter((t) => tabs.includes(t.key)).map((t) => (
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
