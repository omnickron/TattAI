import { SubNavLayout } from "@/components/sub-nav";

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
    <SubNavLayout label="Kampagne" items={items}>
      {children}
    </SubNavLayout>
  );
}
