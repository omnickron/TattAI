import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge, Button, Card, CardTitle, cn, Field, Input, Select } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/session";
import { loadCustomerCard } from "@/lib/contacts/card";
import { TATTOO_INTEREST_LABELS } from "@/lib/contacts/contacts";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { PLATFORM_LABELS } from "@/lib/labels";
import { formatEuro } from "@/lib/outcomes/money";
import { sessionRevenueCents } from "@/lib/outcomes/session-revenue";
import { contactGroups } from "@/lib/messages/contact-groups";
import { ActionButton } from "../../admin/billing/buttons";
import { addToGroup, removeFromGroup } from "../../messages/actions";
import { deleteContactPhotoAction, updateContactCard } from "./contact-actions";
import { PhotoUploader } from "./photo-uploader";

const CONSULTATION_LABELS = {
  SCHEDULED: { label: "geplant", tone: "blue" },
  HELD: { label: "stattgefunden", tone: "green" },
  NO_SHOW: { label: "nicht erschienen", tone: "red" },
  CANCELLED: { label: "abgesagt", tone: "gray" },
} as const;

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/60 p-3">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold tabular-nums">{value}</p>
      {sub && <p className="truncate text-xs text-ink-soft">{sub}</p>}
    </div>
  );
}

/**
 * Kundenkarte (decision of 18.12.2026): the person behind this inquiry with all inquiries,
 * appointments, revenue, favourite tattooer, style, interest, origin, Instagram and photos.
 */
export async function CustomerCard({
  user,
  contactId,
  currentLeadId,
}: {
  user: CurrentUser;
  contactId: string;
  currentLeadId: string;
}) {
  const card = await loadCustomerCard(prisma, user, contactId);
  if (!card) return null;
  const { contact } = card;
  const groups = user.role === "ADMIN" ? await contactGroups(contact.id) : null;
  const appointments = [
    ...card.consultations
      .filter((c) => !c.walkIn)
      .map((c) => ({
        id: c.id,
        at: c.startsAt,
        title: "Beratung",
        who: c.tattooer.user.name,
        badge: CONSULTATION_LABELS[c.status],
        amount: null as number | null,
        leadId: c.leadId,
      })),
    ...card.sessions.map((s) => ({
      id: s.id,
      at: s.startsAt ?? s.date,
      title: `Tattoo-Sitzung ${s.sessionNumber}`,
      who: s.tattooer,
      badge: s.cancelled
        ? CONSULTATION_LABELS.CANCELLED
        : s.attendance === "ATTENDED"
          ? { label: "erschienen", tone: "green" as const }
          : s.attendance === "NO_SHOW"
            ? CONSULTATION_LABELS.NO_SHOW
            : CONSULTATION_LABELS.SCHEDULED,
      amount: sessionRevenueCents(s),
      leadId: s.leadId,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const sessionCount = card.sessions.filter((s) => !s.cancelled).length;
  const openCount = card.sessions.filter((s) => !s.cancelled && !s.attendance).length;
  const origin = card.origin;

  return (
    <Card>
      <CardTitle
        action={
          card.leads.length > 1 ? (
            <Badge tone="blue">{card.leads.length} Anfragen</Badge>
          ) : undefined
        }
      >
        Kundenkarte
      </CardTitle>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile
          label="Umsatz gesamt"
          value={formatEuro(card.revenueCents)}
          sub={`${sessionCount} ${sessionCount === 1 ? "Sitzung" : "Sitzungen"}${
            openCount > 0 ? `, ${openCount} geplant` : ""
          }`}
        />
        <Tile
          label="Lieblings-Tätowierer"
          value={card.favorite?.name ?? "–"}
          sub={card.favorite ? (card.favorite.manual ? "festgelegt" : "die meisten Termine") : ""}
        />
        <Tile
          label="Weitere Tattoos"
          value={contact.moreTattoos ? TATTOO_INTEREST_LABELS[contact.moreTattoos] : "–"}
        />
        <Tile
          label="Kunde seit"
          value={formatDate(origin.at)}
          sub={[
            origin.campaign,
            origin.platform ? (PLATFORM_LABELS[origin.platform] ?? origin.platform) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      </div>

      {card.leads.length > 1 && (
        <section className="mb-4">
          <h3 className="mb-1 text-sm font-semibold">Anfragen</h3>
          <ul className="divide-y divide-line text-sm">
            {card.leads.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  {l.id === currentLeadId ? (
                    <span className="font-medium">{l.campaign.name} (diese)</span>
                  ) : (
                    <Link href={`/leads/${l.id}`} className="font-medium hover:underline">
                      {l.campaign.name}
                    </Link>
                  )}
                  <span className="text-ink-soft"> · {formatDate(l.createdAt)}</span>
                </span>
                <LeadStatusBadge status={l.status} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mb-4">
        <h3 className="mb-1 text-sm font-semibold">Alle Termine</h3>
        {appointments.length === 0 ? (
          <p className="text-sm text-ink-soft">Noch keine Termine.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {appointments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  <span className="font-medium">{a.title}</span>
                  <span className="text-ink-soft">
                    {" "}
                    · {formatDateTime(a.at)} · {a.who}
                  </span>
                  {a.leadId !== currentLeadId && (
                    <Link href={`/leads/${a.leadId}`} className="ml-1 text-xs underline">
                      andere Anfrage
                    </Link>
                  )}
                </span>
                <span className="flex items-center gap-2">
                  {a.amount != null && (
                    <span className="tabular-nums text-ink-soft">{formatEuro(a.amount)}</span>
                  )}
                  <Badge tone={a.badge.tone}>{a.badge.label}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {groups && groups.member.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold">Gruppen</h3>
          <div className="flex flex-wrap gap-2">
            {groups.member.map((g) => (
              <Link key={g.id} href={`/messages/groups/${g.id}`}>
                <Badge tone={g.automatic ? "blue" : "gray"}>{g.name}</Badge>
              </Link>
            ))}
          </div>
        </section>
      )}
    </Card>
  );
}

/** Photos of the person: own uploads and reference images from the chat. */
export async function CustomerPhotos({
  user,
  contactId,
}: {
  user: CurrentUser;
  contactId: string;
}) {
  const card = await loadCustomerCard(prisma, user, contactId);
  if (!card) return null;
  const { contact } = card;
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Fotos</h2>
        <PhotoUploader contactId={contact.id} />
      </div>
      {card.photos.length === 0 ? (
        <p className="text-sm text-ink-soft">
          Noch keine Fotos. Referenzbilder aus dem Chat erscheinen hier automatisch.
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {card.photos.map((p) => (
            <li key={p.id} className="group relative">
              <a href={p.src} target="_blank" rel="noreferrer">
                {/* Private files from an authorised route; next/image would cache them */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.src}
                  alt={p.caption ?? (p.own ? "Foto" : "Referenzbild aus dem Chat")}
                  className="aspect-square w-full rounded-lg border border-line object-cover"
                  loading="lazy"
                />
              </a>
              <span className="mt-0.5 block truncate text-[11px] text-ink-soft">
                {p.caption || (p.own ? "Foto" : "aus dem Chat")} · {formatDate(p.at)}
              </span>
              {p.own && (
                <span className="absolute right-1 top-1">
                  <ActionButton
                    action={deleteContactPhotoAction.bind(null, p.id)}
                    variant="danger"
                    confirm="Foto löschen?"
                  >
                    ✕
                  </ActionButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** "Bearbeiten": the hand-kept facts of the customer card and the manual groups. */
export async function CustomerCardEdit({
  user,
  contactId,
}: {
  user: CurrentUser;
  contactId: string;
}) {
  const [card, tattooers] = await Promise.all([
    loadCustomerCard(prisma, user, contactId),
    prisma.tattooerProfile.findMany({
      where: { user: { active: true } },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    }),
  ]);
  if (!card) return null;
  const { contact } = card;
  const groups = user.role === "ADMIN" ? await contactGroups(contact.id) : null;
  return (
    <Card>
      <CardTitle>Kundenkarte</CardTitle>
      <ActionForm
        action={updateContactCard.bind(null, contact.id)}
        className="grid items-start gap-3 *:mt-0! sm:grid-cols-2"
      >
        <Field label="Interesse an weiteren Tattoos" htmlFor="moreTattoos">
          <Select id="moreTattoos" name="moreTattoos" defaultValue={contact.moreTattoos ?? ""}>
            <option value="">Unbekannt</option>
            {Object.entries(TATTOO_INTEREST_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Stil"
          htmlFor="style"
          hint={
            card.styleSuggestion && card.styleSuggestion !== contact.style
              ? `Vorschlag aus der Tattoo-Idee: ${card.styleSuggestion}`
              : undefined
          }
        >
          <Input
            id="style"
            name="style"
            defaultValue={contact.style ?? ""}
            placeholder={card.styleSuggestion ?? "z. B. Fineline, Realistic"}
            maxLength={100}
          />
        </Field>
        <Field label="Lieblings-Tätowierer" htmlFor="favoriteTattooerId">
          <Select
            id="favoriteTattooerId"
            name="favoriteTattooerId"
            defaultValue={contact.favoriteTattooerId ?? ""}
          >
            <option value="">Automatisch (die meisten Termine)</option>
            {tattooers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.user.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Instagram"
          htmlFor="instagram"
          hint={
            contact.instagram ? (
              <a
                href={`https://instagram.com/${contact.instagram}`}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                instagram.com/{contact.instagram}
              </a>
            ) : undefined
          }
        >
          <Input
            id="instagram"
            name="instagram"
            defaultValue={contact.instagram ? `@${contact.instagram}` : ""}
            placeholder="@name"
            maxLength={60}
          />
        </Field>
        <div className={cn("sm:col-span-2")}>
          <Button type="submit" variant="secondary">
            Speichern
          </Button>
        </div>
      </ActionForm>
      {groups && (
        <section className="mt-5 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-semibold">Gruppen</h3>
          <div className="flex flex-wrap items-center gap-2">
            {groups.member.length === 0 && (
              <span className="text-sm text-ink-soft">In keiner Gruppe.</span>
            )}
            {groups.member.map((g) => (
              <span key={g.id} className="inline-flex items-center gap-1">
                <Link href={`/messages/groups/${g.id}`}>
                  <Badge tone={g.automatic ? "blue" : "gray"}>{g.name}</Badge>
                </Link>
                {!g.automatic && (
                  <ActionButton action={removeFromGroup.bind(null, g.id, contact.id)}>
                    ✕
                  </ActionButton>
                )}
              </span>
            ))}
          </div>
          {groups.addable.length > 0 && (
            <ActionForm action={addToGroup.bind(null, contact.id)} className="mt-2">
              <div className="flex gap-2">
                <Select name="groupId" aria-label="Gruppe" defaultValue="" required>
                  <option value="" disabled>
                    Zu Gruppe hinzufügen …
                  </option>
                  {groups.addable.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
                <Button type="submit" variant="secondary">
                  Hinzufügen
                </Button>
              </div>
            </ActionForm>
          )}
        </section>
      )}
    </Card>
  );
}
