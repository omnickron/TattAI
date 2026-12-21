import Link from "next/link";
import { cn } from "@/components/ui";

export const CAMPAIGN_TABS = [
  { key: "uebersicht", label: "Übersicht" },
  { key: "leads", label: "Leads" },
  { key: "anrufliste", label: "Anrufliste" },
  { key: "nachrichten", label: "Nachrichten" },
  { key: "bot", label: "Bot" },
  { key: "fairness", label: "Fairness" },
  { key: "einstellungen", label: "Einstellungen & Formulare" },
] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number]["key"];

/** "Ohne Kampagne" has no opening messages, bot notes or forms. */
export const DIRECT_TABS: readonly CampaignTab[] = [
  "uebersicht",
  "leads",
  "anrufliste",
  "nachrichten",
  "fairness",
];

/**
 * Campaign sub menu: a second menu on the left on large screens,
 * a scrollable row of chips above the content on phones.
 */
export function CampaignTabs({
  id,
  active,
  tabs = CAMPAIGN_TABS.map((t) => t.key),
  children,
}: {
  id: string;
  active: CampaignTab;
  tabs?: readonly CampaignTab[];
  children: React.ReactNode;
}) {
  const items = CAMPAIGN_TABS.filter((t) => tabs.includes(t.key)).map((t) => ({
    ...t,
    href: t.key === "uebersicht" ? `/campaigns/${id}` : `/campaigns/${id}?tab=${t.key}`,
    current: active === t.key,
  }));
  return (
    <div data-flush className="lg:flex lg:items-start lg:gap-8">
      <nav
        aria-label="Kampagne"
        className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:sticky lg:top-8 lg:mx-0 lg:mb-0 lg:w-52 lg:shrink-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:border-r lg:border-line lg:px-0 lg:pr-4 lg:pb-0"
      >
        {items.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.current ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap lg:rounded-lg lg:border-0 lg:px-3 lg:py-2",
              t.current
                ? "border-ink bg-ink text-paper lg:bg-muted lg:text-ink"
                : "border-line bg-surface text-ink-soft hover:text-ink lg:bg-transparent lg:hover:bg-muted",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="max-w-6xl min-w-0 flex-1">{children}</div>
    </div>
  );
}
