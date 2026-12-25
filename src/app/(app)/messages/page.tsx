import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import {
  Badge,
  Button,
  Card,
  CardTitle,
  cn,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import {
  customerWhere,
  describeFilter,
  groupWhere,
  parseGroupFilter,
  reachableWhere,
} from "@/lib/messages/groups";
import { AUTOMATION_TRIGGER_LABELS } from "@/lib/messages/sending";
import { ActionButton } from "../admin/billing/buttons";
import {
  createAutomation,
  createGroup,
  deleteAutomation,
  sendBroadcast,
  stopBroadcast,
  toggleAutomation,
  updateAutomation,
} from "./actions";
import { FilterFields } from "./filter-fields";

export const metadata: Metadata = { title: "Nachrichten" };

const TABS = [
  { key: "broadcasts", label: "Broadcasts" },
  { key: "automationen", label: "Automationen" },
  { key: "gruppen", label: "Gruppen" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function MessagesPage({ searchParams }: PageProps<"/messages">) {
  await requireAdmin();
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : "broadcasts";

  const now = new Date();
  const [groups, templates, tattooers, campaigns, customerCount] = await Promise.all([
    prisma.contactGroup.findMany({ orderBy: { name: "asc" } }),
    prisma.whatsAppTemplate.findMany({
      where: { purpose: "BROADCAST" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, approvedName: true, approvedText: true, bodyText: true },
    }),
    prisma.tattooerProfile.findMany({
      where: { user: { active: true } },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    prisma.campaign.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    prisma.contact.count({ where: { AND: [customerWhere, reachableWhere] } }),
  ]);
  const groupStats = await Promise.all(
    groups.map(async (g) => {
      const where = groupWhere(g, now);
      const [contacts, customers] = await Promise.all([
        prisma.contact.count({ where }),
        prisma.contact.count({ where: { AND: [where, customerWhere, reachableWhere] } }),
      ]);
      return { ...g, filterParsed: parseGroupFilter(g.filter), contacts, customers };
    }),
  );
  const tattooerList = tattooers.map((t) => ({ id: t.id, name: t.user.name }));
  const names = {
    tattooers: new Map(tattooerList.map((t) => [t.id, t.name])),
    campaigns: new Map(campaigns.map((c) => [c.id, c.name])),
  };
  const approved = templates.filter((t) => t.approvedName);

  const groupSelect = (defaultValue?: string | null) => (
    <Select id="groupId" name="groupId" defaultValue={defaultValue ?? ""}>
      <option value="">Alle Kunden ({customerCount})</option>
      {groupStats.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name} ({g.customers} {g.customers === 1 ? "Kunde" : "Kunden"})
        </option>
      ))}
    </Select>
  );
  const templateSelect = (defaultValue?: string) => (
    <Select id="templateId" name="templateId" required defaultValue={defaultValue ?? ""}>
      <option value="" disabled>
        Text wählen …
      </option>
      {approved.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name} – {(t.approvedText ?? "").slice(0, 60)}
        </option>
      ))}
    </Select>
  );
  const noTemplates = (
    <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
      Noch kein genehmigter Text. Lege unter{" "}
      <Link href="/admin/whatsapp/templates" className="underline">
        WhatsApp → Texte
      </Link>{" "}
      einen Text der Art „Broadcast &amp; Automation“ an (Kategorie Marketing) und reiche ihn bei
      Meta ein.
    </p>
  );

  return (
    <>
      <PageHeader
        title="Nachrichten"
        description="Nachrichten an Kunden außerhalb der Kampagnen. Es gehen nur Nachrichten an Kunden, die bei mindestens einem Tattoo-Termin waren – die Einwilligung holt ihr vor Ort ein."
      />
      <nav
        className="mb-5 flex gap-1 overflow-x-auto border-b border-line"
        aria-label="Nachrichten"
      >
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "broadcasts" ? "/messages" : `/messages?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium",
              tab === t.key
                ? "border-ink text-ink"
                : "border-transparent text-ink-soft hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "broadcasts" && (
        <BroadcastsTab
          form={
            approved.length === 0 ? (
              noTemplates
            ) : (
              <ActionForm
                action={sendBroadcast}
                confirm="Broadcast jetzt an alle Empfänger planen? Er geht zu den nächsten Sendezeiten raus."
              >
                <Field label="Name (nur für euch)" htmlFor="name">
                  <Input
                    id="name"
                    name="name"
                    required
                    maxLength={80}
                    placeholder="z. B. Flash Day März"
                  />
                </Field>
                <Field label="Empfänger" htmlFor="groupId">
                  {groupSelect()}
                </Field>
                <Field
                  label="Text"
                  htmlFor="templateId"
                  hint="Nur von Meta genehmigte Texte der Art „Broadcast & Automation“."
                >
                  {templateSelect()}
                </Field>
                <Button type="submit">Broadcast senden</Button>
              </ActionForm>
            )
          }
        />
      )}

      {tab === "automationen" && (
        <AutomationsTab
          groupSelect={groupSelect}
          templateSelect={templateSelect}
          noTemplates={approved.length === 0 ? noTemplates : null}
          groupNames={new Map(groups.map((g) => [g.id, g.name]))}
        />
      )}

      {tab === "gruppen" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <Card>
            <CardTitle>Gruppen</CardTitle>
            {groupStats.length === 0 ? (
              <EmptyState>Noch keine Gruppe.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {groupStats.map((g) => (
                  <li key={g.id}>
                    <Link
                      href={`/messages/groups/${g.id}`}
                      className="flex flex-wrap items-center gap-2 py-3 hover:text-ink"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{g.name}</span>
                        <span className="block text-xs text-ink-soft">
                          {g.filterParsed ? describeFilter(g.filterParsed, names) : "von Hand"}
                        </span>
                      </span>
                      <Badge tone={g.filterParsed ? "blue" : "gray"}>
                        {g.filterParsed ? "automatisch" : "von Hand"}
                      </Badge>
                      <span className="text-sm tabular-nums text-ink-soft">
                        {g.contacts} Kontakte · {g.customers} Kunden
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <div className="space-y-4">
            <Card>
              <CardTitle>Gruppe von Hand</CardTitle>
              <ActionForm action={createGroup}>
                <input type="hidden" name="kind" value="manual" />
                <Field
                  label="Name"
                  htmlFor="manual-name"
                  hint="Kontakte fügst du auf der Kundenkarte hinzu."
                >
                  <Input
                    id="manual-name"
                    name="name"
                    required
                    maxLength={80}
                    placeholder="z. B. Stammkunden"
                  />
                </Field>
                <Button type="submit" variant="secondary">
                  Anlegen
                </Button>
              </ActionForm>
            </Card>
            <Card>
              <CardTitle>Automatische Gruppe</CardTitle>
              <ActionForm action={createGroup}>
                <input type="hidden" name="kind" value="filter" />
                <Field
                  label="Name"
                  htmlFor="filter-name"
                  hint="Alle Kontakte, die zum Filter passen – immer aktuell."
                >
                  <Input
                    id="filter-name"
                    name="name"
                    required
                    maxLength={80}
                    placeholder="z. B. Fineline-Fans"
                  />
                </Field>
                <FilterFields tattooers={tattooerList} campaigns={campaigns} />
                <Button type="submit" variant="secondary">
                  Anlegen
                </Button>
              </ActionForm>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

async function BroadcastsTab({ form }: { form: React.ReactNode }) {
  const broadcasts = await prisma.broadcast.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { group: { select: { name: true } }, template: { select: { name: true } } },
  });
  const counts = await prisma.outboundMessage.groupBy({
    by: ["broadcastId", "status"],
    where: { broadcastId: { in: broadcasts.map((b) => b.id) } },
    _count: true,
  });
  const countOf = (id: string, status: string) =>
    counts.find((c) => c.broadcastId === id && c.status === status)?._count ?? 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <Card>
        <CardTitle>Bisherige Broadcasts</CardTitle>
        {broadcasts.length === 0 ? (
          <EmptyState>Noch kein Broadcast verschickt.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {broadcasts.map((b) => {
              const queued = countOf(b.id, "QUEUED");
              const sent = countOf(b.id, "SENT");
              const failed = countOf(b.id, "FAILED");
              const state = b.cancelledAt
                ? { label: "gestoppt", tone: "gray" as const }
                : queued > 0
                  ? { label: "wird gesendet", tone: "amber" as const }
                  : { label: "fertig", tone: "green" as const };
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-2 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{b.name}</span>
                    <span className="block text-xs text-ink-soft">
                      {formatDateTime(b.createdAt)} · {b.group?.name ?? "Alle Kunden"} · Text{" "}
                      {b.template?.name ?? "gelöscht"}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums text-ink-soft">
                    {sent}/{b.recipientCount} gesendet
                    {failed > 0 && <span className="text-red-700"> · {failed} Fehler</span>}
                  </span>
                  <Badge tone={state.tone}>{state.label}</Badge>
                  {!b.cancelledAt && queued > 0 && (
                    <ActionButton
                      action={stopBroadcast.bind(null, b.id)}
                      confirm={`Broadcast stoppen? ${queued} Nachrichten werden nicht mehr gesendet.`}
                      variant="danger"
                    >
                      Stoppen
                    </ActionButton>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card className="h-fit">
        <CardTitle>Neuer Broadcast</CardTitle>
        {form}
        <p className="mt-3 text-xs text-ink-soft">
          Die Nachrichten gehen zu den Sendezeiten raus, mit Abstand zwischen den Nachrichten. Sie
          zählen nicht ins Tageslimit; Erstnachrichten der Kampagnen gehen immer vor. Antworten
          landen in „Chats“; der Bot antwortet dort nicht.
        </p>
      </Card>
    </div>
  );
}

async function AutomationsTab({
  groupSelect,
  templateSelect,
  noTemplates,
  groupNames,
}: {
  groupSelect: (v?: string | null) => React.ReactNode;
  templateSelect: (v?: string) => React.ReactNode;
  noTemplates: React.ReactNode;
  groupNames: Map<string, string>;
}) {
  const automations = await prisma.automation.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      template: { select: { name: true, approvedName: true } },
      _count: { select: { outboundMessages: { where: { status: "SENT" } } } },
    },
  });
  const triggerSelect = (v?: string) => (
    <Select id="trigger" name="trigger" defaultValue={v ?? "AFTER_SESSION"}>
      {Object.entries(AUTOMATION_TRIGGER_LABELS).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </Select>
  );
  const fields = (a?: (typeof automations)[number]) => (
    <>
      <Field label="Name" htmlFor="name">
        <Input
          id="name"
          name="name"
          required
          maxLength={80}
          defaultValue={a?.name}
          placeholder="z. B. Wie ist es abgeheilt?"
        />
      </Field>
      <div className="space-y-4">
        <Field label="Tage" htmlFor="daysAfter">
          <Input
            id="daysAfter"
            className="w-28"
            name="daysAfter"
            type="number"
            min={1}
            max={3650}
            required
            defaultValue={a?.daysAfter ?? 30}
          />
        </Field>
        <Field label="Auslöser" htmlFor="trigger">
          {triggerSelect(a?.trigger)}
        </Field>
      </div>
      <Field label="Empfänger" htmlFor="groupId">
        {groupSelect(a?.groupId)}
      </Field>
      <Field label="Text" htmlFor="templateId">
        {templateSelect(a?.templateId)}
      </Field>
    </>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <Card>
        <CardTitle>Automationen</CardTitle>
        {automations.length === 0 ? (
          <EmptyState>Noch keine Automation.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {automations.map((a) => (
              <li key={a.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{a.name}</span>
                    <span className="block text-xs text-ink-soft">
                      {a.daysAfter} {AUTOMATION_TRIGGER_LABELS[a.trigger]} ·{" "}
                      {a.groupId ? groupNames.get(a.groupId) : "Alle Kunden"} · Text{" "}
                      {a.template.name}
                      {!a.template.approvedName && " (noch nicht genehmigt)"} ·{" "}
                      {a._count.outboundMessages} gesendet
                    </span>
                  </span>
                  <Badge tone={a.active ? "green" : "gray"}>{a.active ? "aktiv" : "aus"}</Badge>
                  <ActionButton action={toggleAutomation.bind(null, a.id, !a.active)}>
                    {a.active ? "Ausschalten" : "Einschalten"}
                  </ActionButton>
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-ink-soft">Bearbeiten</summary>
                  <div className="mt-3 space-y-3">
                    <ActionForm action={updateAutomation.bind(null, a.id)}>
                      {fields(a)}
                      <Button type="submit" variant="secondary">
                        Speichern
                      </Button>
                    </ActionForm>
                    <ActionButton
                      action={deleteAutomation.bind(null, a.id)}
                      confirm="Automation löschen?"
                      variant="danger"
                    >
                      Löschen
                    </ActionButton>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="h-fit">
        <CardTitle>Neue Automation</CardTitle>
        {noTemplates ?? (
          <ActionForm action={createAutomation}>
            {fields()}
            <Button type="submit">Anlegen</Button>
          </ActionForm>
        )}
        <p className="mt-3 text-xs text-ink-soft">
          Zählt ab dem Tattoo-Termin, bei dem der Kunde erschienen ist. Termine, die länger als eine
          Woche über der Frist liegen, bekommen nachträglich keine Nachricht.
        </p>
      </Card>
    </div>
  );
}
