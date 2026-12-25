import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import {
  Badge,
  Button,
  Card,
  CardTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  customerWhere,
  describeFilter,
  groupWhere,
  parseGroupFilter,
  reachableWhere,
} from "@/lib/messages/groups";
import { ActionButton } from "../../../admin/billing/buttons";
import { deleteGroup, removeFromGroup, updateGroup } from "../../actions";
import { FilterFields } from "../../filter-fields";

export const metadata: Metadata = { title: "Gruppe" };

const LIMIT = 200;

export default async function GroupPage({ params }: PageProps<"/messages/groups/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const group = await prisma.contactGroup.findUnique({ where: { id } });
  if (!group) notFound();
  const filter = parseGroupFilter(group.filter);
  const where = groupWhere(group);
  const [contacts, total, customerIds, tattooers, campaigns] = await Promise.all([
    prisma.contact.findMany({
      where,
      orderBy: { name: "asc" },
      take: LIMIT,
      select: {
        id: true,
        name: true,
        phoneE164: true,
        leads: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } },
      },
    }),
    prisma.contact.count({ where }),
    prisma.contact
      .findMany({ where: { AND: [where, customerWhere, reachableWhere] }, select: { id: true } })
      .then((r) => new Set(r.map((c) => c.id))),
    prisma.tattooerProfile.findMany({
      where: { user: { active: true } },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    prisma.campaign.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const tattooerList = tattooers.map((t) => ({ id: t.id, name: t.user.name }));

  return (
    <>
      <Link href="/messages?tab=gruppen" className="mb-2 inline-block text-sm text-ink-soft">
        ← Alle Gruppen
      </Link>
      <PageHeader
        title={group.name}
        description={
          filter
            ? `Automatisch: ${describeFilter(filter, {
                tattooers: new Map(tattooerList.map((t) => [t.id, t.name])),
                campaigns: new Map(campaigns.map((c) => [c.id, c.name])),
              })}`
            : "Von Hand – Kontakte fügst du auf der Kundenkarte hinzu."
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardTitle
            action={
              <span className="text-sm text-ink-soft">
                {total} Kontakte · {customerIds.size} Kunden erreichbar
              </span>
            }
          >
            Kontakte
          </CardTitle>
          {contacts.length === 0 ? (
            <EmptyState>Keine Kontakte in dieser Gruppe.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {contacts.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-2.5">
                  <span className="min-w-0 flex-1">
                    {c.leads[0] ? (
                      <Link
                        href={`/leads/${c.leads[0].id}`}
                        className="font-medium hover:underline"
                      >
                        {c.name}
                      </Link>
                    ) : (
                      <span className="font-medium">{c.name}</span>
                    )}
                    <span className="block text-xs text-ink-soft">
                      {c.phoneE164 ?? "keine Nummer"}
                    </span>
                  </span>
                  {customerIds.has(c.id) ? (
                    <Badge tone="green">Kunde</Badge>
                  ) : (
                    <Badge>kein Broadcast</Badge>
                  )}
                  {!filter && (
                    <ActionButton action={removeFromGroup.bind(null, group.id, c.id)}>
                      Entfernen
                    </ActionButton>
                  )}
                </li>
              ))}
            </ul>
          )}
          {total > LIMIT && (
            <p className="mt-2 text-xs text-ink-soft">
              Die ersten {LIMIT} von {total} Kontakten.
            </p>
          )}
        </Card>
        <div className="space-y-4">
          <Card>
            <CardTitle>Bearbeiten</CardTitle>
            <ActionForm action={updateGroup.bind(null, group.id)}>
              <Field label="Name" htmlFor="name">
                <Input id="name" name="name" required maxLength={80} defaultValue={group.name} />
              </Field>
              {filter && (
                <FilterFields filter={filter} tattooers={tattooerList} campaigns={campaigns} />
              )}
              <Button type="submit" variant="secondary">
                Speichern
              </Button>
            </ActionForm>
          </Card>
          <Card>
            <CardTitle>Gruppe löschen</CardTitle>
            <p className="mb-3 text-sm text-ink-soft">
              Die Kontakte bleiben erhalten; nur die Gruppe verschwindet.
            </p>
            <ActionButton
              action={deleteGroup.bind(null, group.id)}
              confirm={`Gruppe „${group.name}“ löschen?`}
              variant="danger"
            >
              Löschen
            </ActionButton>
          </Card>
        </div>
      </div>
    </>
  );
}
