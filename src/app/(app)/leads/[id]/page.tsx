import type { Metadata } from "next";
import { botNotAllowedReason, manuallyHandled } from "@/lib/bot/state";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { SubNavLayout } from "@/components/sub-nav";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge, Button, Card, CardTitle, Field, Input, Select, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDateTime, formatPhone } from "@/lib/format";
import { LEAD_STATUS_LABELS, LEAD_STATUS_ORDER, PLATFORM_LABELS } from "@/lib/labels";
import { getLeadForUser } from "@/lib/leads/queries";
import { reconnectTemplates } from "@/lib/whatsapp/reconnect";
import { renderTemplate } from "@/lib/whatsapp/template-text";
import { ActionButton } from "../../admin/billing/buttons";
import {
  addLeadNote,
  changeLeadCampaignAction,
  deleteLead,
  pinLeadAction,
  unpinLeadAction,
  updateLead,
} from "./actions";
import { listCampaigns } from "@/lib/campaigns/campaigns";
import { ChatSection } from "./chat";
import { CustomerCard, CustomerCardEdit, CustomerPhotos } from "./customer-card";
import { TattooAppointments } from "./tattoo-appointments";
import { TattooIdea } from "./tattoo-idea";
import { ConsultationsSection } from "./consultations";

export const metadata: Metadata = { title: "Kunde" };

const LEAD_TABS = [
  { key: "uebersicht", label: "Übersicht" },
  { key: "kontakt", label: "Kontakt" },
  { key: "bearbeiten", label: "Bearbeiten" },
] as const;
type LeadTab = (typeof LEAD_TABS)[number]["key"];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default async function LeadPage({ params, searchParams }: PageProps<"/leads/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const lead = await getLeadForUser(user, id);
  if (!lead) notFound();
  const requested = LEAD_TABS.find((t) => t.key === query.tab)?.key;
  const tab: LeadTab = requested ?? "uebersicht";
  // Opening the chat counts as read for "Neue Nachrichten" (manually handled contacts)
  if (tab === "kontakt" && lead.manualUnreadAt)
    await prisma.lead.update({ where: { id: lead.id }, data: { manualUnreadAt: null } });
  const isAdmin = user.role === "ADMIN";
  const campaignOptions = isAdmin ? await listCampaigns(prisma, { includeArchived: true }) : [];
  const studioName =
    (await prisma.appSettings.findUnique({ where: { id: 1 }, select: { studioName: true } }))
      ?.studioName || "unser Studio";
  // "Wieder anschreiben" templates, with the customer's values filled in for the preview
  const reconnect = (await reconnectTemplates(prisma)).map((t) => ({
    id: t.id,
    name: t.name,
    preview: renderTemplate(t.approvedText ?? "", {
      Vorname: lead.name.trim().split(/\s+/)[0] || lead.name,
      Name: lead.name,
      Studio: studioName,
    }),
  }));
  const messaging = await prisma.messagingSettings.findUnique({
    where: { id: 1 },
    select: { pausedAt: true, botGloballyEnabled: true },
  });

  return (
    <>
      <Link href="/leads" className="text-sm text-ink-soft hover:text-ink">
        ← Alle Kontakte
      </Link>
      <div className="mb-5 mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{lead.name}</h1>
        <LeadStatusBadge status={lead.status} />
        {lead.pinnedAt && <Badge tone="amber">📌 Angepinnt</Badge>}
        {manuallyHandled(lead) && (
          <a href={`/leads/${lead.id}?tab=kontakt#chat`}>
            <Badge tone="violet">Manuell betreut</Badge>
          </a>
        )}
      </div>

      <SubNavLayout
        label="Kunde"
        items={LEAD_TABS.map((t) => ({
          ...t,
          href: t.key === "uebersicht" ? `/leads/${lead.id}` : `/leads/${lead.id}?tab=${t.key}`,
          current: t.key === tab,
        }))}
      >
        {tab === "uebersicht" && (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0">
            <div className="space-y-4">
              {lead.contactId && (
                <CustomerCard user={user} contactId={lead.contactId} currentLeadId={lead.id} />
              )}
              <TattooAppointments
                user={user}
                consultations={lead.consultations}
                phoneE164={lead.phoneE164}
              />
              <ConsultationsSection
                user={user}
                leadId={lead.id}
                consultations={lead.consultations.filter((c) => !c.walkIn)}
                bookDate={typeof query.bookDate === "string" ? query.bookDate : undefined}
                bookedId={typeof query.booked === "string" ? query.booked : undefined}
                savedId={typeof query.saved === "string" ? query.saved : undefined}
              />
              <Card>
                <CardTitle>Notizen</CardTitle>
                <ActionForm action={addLeadNote.bind(null, lead.id)}>
                  <Textarea
                    name="body"
                    placeholder="Notiz hinzufügen …"
                    required
                    maxLength={5000}
                  />
                  <Button type="submit" variant="secondary">
                    Notiz speichern
                  </Button>
                </ActionForm>
                {lead.notes.length > 0 && (
                  <ul className="mt-4 divide-y divide-line">
                    {lead.notes.map((n) => (
                      <li key={n.id} className="py-3 text-sm">
                        <p className="whitespace-pre-wrap">{n.body}</p>
                        <p className="mt-1 text-xs text-ink-soft">
                          {n.author?.name ?? "Unbekannt"} · {formatDateTime(n.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <div className="space-y-4">
              <Card>
                <CardTitle>Kontakt</CardTitle>
                <dl>
                  <Row label="Telefon">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {lead.phoneE164 ? (
                        <a
                          className="underline-offset-2 hover:underline"
                          href={`tel:${lead.phoneE164}`}
                        >
                          {lead.phoneE164}
                        </a>
                      ) : (
                        formatPhone(lead.phoneE164, lead.phoneRaw)
                      )}
                      {!lead.phoneValid && <Badge tone="red">ungültig</Badge>}
                    </span>
                  </Row>
                  <Row label="E-Mail">
                    {lead.email ? (
                      <a
                        className="underline-offset-2 hover:underline"
                        href={`mailto:${lead.email}`}
                      >
                        {lead.email}
                      </a>
                    ) : (
                      "–"
                    )}
                  </Row>
                  <Row label="Instagram">
                    {lead.contact?.instagram ? (
                      <a
                        className="underline-offset-2 hover:underline"
                        href={`https://instagram.com/${lead.contact.instagram}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        @{lead.contact.instagram}
                      </a>
                    ) : (
                      <Link
                        href={`/leads/${lead.id}?tab=bearbeiten`}
                        className="text-ink-soft underline-offset-2 hover:underline"
                      >
                        eintragen
                      </Link>
                    )}
                  </Row>
                  <Row label="WhatsApp-Einwilligung">
                    {lead.whatsappConsent ? (
                      <span
                        className="text-emerald-700 dark:text-emerald-400"
                        title={`Erteilt am ${formatDateTime(lead.whatsappConsentAt)}`}
                      >
                        ✓ ja
                      </span>
                    ) : (
                      <span className="text-red-600">✗ nein</span>
                    )}
                  </Row>
                  <Row label="Eingang">{formatDateTime(lead.createdAt)}</Row>
                  {isAdmin && <Row label="Status seit">{formatDateTime(lead.statusChangedAt)}</Row>}
                </dl>
              </Card>
              <Card>
                <CardTitle>Herkunft</CardTitle>
                <dl>
                  <Row label="Quelle">
                    {lead.source === "META_LEAD_AD"
                      ? "Meta Lead-Formular"
                      : lead.source === "PROFILE"
                        ? "Profilseite (Termin anfragen)"
                        : "Manuell"}
                  </Row>
                  {lead.metaPlatform && (
                    <Row label="Plattform">
                      {PLATFORM_LABELS[lead.metaPlatform] ?? lead.metaPlatform}
                    </Row>
                  )}
                  <Row label="Kampagne">
                    {isAdmin && lead.campaign.kind === "META" ? (
                      <Link href={`/campaigns/${lead.campaign.id}`} className="underline">
                        {lead.campaign.name}
                      </Link>
                    ) : (
                      lead.campaign.name
                    )}
                  </Row>
                  {lead.metaCampaignName && (
                    <Row label="Meta-Kampagne">{lead.metaCampaignName}</Row>
                  )}
                  <Row label="Anzeigengruppe">{lead.metaAdsetName ?? lead.metaAdsetId ?? "–"}</Row>
                  <Row label="Anzeige">{lead.metaAdName ?? lead.metaAdId ?? "–"}</Row>
                  {lead.metaLeadId && (
                    <Row label="Meta-Lead-ID">
                      <span className="font-mono text-xs">{lead.metaLeadId}</span>
                    </Row>
                  )}
                </dl>
              </Card>
              {isAdmin && (
                <Card
                  className={
                    lead.pinnedAt
                      ? "border-amber-300 bg-amber-50/60 dark:bg-amber-950/30"
                      : undefined
                  }
                >
                  <CardTitle
                    action={
                      lead.pinnedAt ? (
                        <ActionButton
                          action={unpinLeadAction.bind(null, lead.id)}
                          confirm="Pin als erledigt markieren?"
                        >
                          Erledigt
                        </ActionButton>
                      ) : undefined
                    }
                  >
                    📌 {lead.pinnedAt ? "Angepinnt" : "In der Übersicht anpinnen"}
                  </CardTitle>
                  <ActionForm action={pinLeadAction.bind(null, lead.id)}>
                    <Field label="Notiz" htmlFor="pinNote">
                      <Input
                        id="pinNote"
                        name="pinNote"
                        defaultValue={lead.pinNote ?? ""}
                        placeholder="z. B. Anrufen wegen Termin"
                        maxLength={300}
                        required
                      />
                    </Field>
                    <Field label="Am (optional)" htmlFor="pinDueOn">
                      <Input
                        id="pinDueOn"
                        name="pinDueOn"
                        type="date"
                        defaultValue={lead.pinDueOn?.toISOString().slice(0, 10) ?? ""}
                      />
                    </Field>
                    <Button type="submit" variant={lead.pinnedAt ? "secondary" : "primary"}>
                      {lead.pinnedAt ? "Pin ändern" : "Anpinnen"}
                    </Button>
                  </ActionForm>
                </Card>
              )}
            </div>
          </div>
        )}

        {tab === "kontakt" && (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0">
            <div className="space-y-4">
              <ChatSection
                leadId={lead.id}
                hasPhone={Boolean(lead.phoneE164 && lead.phoneValid)}
                sendingPaused={Boolean(messaging?.pausedAt)}
                bot={{
                  enabled: lead.botEnabled,
                  globallyEnabled: messaging?.botGloballyEnabled ?? true,
                  disabledAt: lead.botDisabledAt,
                  disabledReason: lead.botDisabledReason,
                  handoverNote: lead.botHandoverNote,
                  disabledBy: lead.botDisabledBy?.name ?? null,
                  notAllowed: await botNotAllowedReason(prisma, lead.id),
                }}
                messages={lead.messages}
                planned={lead.outboundMessages}
                optOut={lead.whatsappOptOut}
                consent={lead.whatsappConsent}
                reconnect={reconnect}
                lastInboundAt={lead.lastInboundAt}
              />
            </div>
            <div className="space-y-4">
              <Card>
                <CardTitle>Tattoo-Idee</CardTitle>
                <TattooIdea summary={lead.tattooSummary} attachments={lead.attachments} />
              </Card>
              {lead.contactId && <CustomerPhotos user={user} contactId={lead.contactId} />}
            </div>
          </div>
        )}

        {tab === "bearbeiten" && (
          <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <div className="space-y-4">
              {lead.contactId && <CustomerCardEdit user={user} contactId={lead.contactId} />}
            </div>
            <div className="space-y-4">
              {isAdmin && (
                <Card>
                  <CardTitle>Kontaktdaten und Status</CardTitle>
                  <ActionForm action={updateLead.bind(null, lead.id)}>
                    <Field label="Name" htmlFor="name">
                      <Input
                        id="name"
                        name="name"
                        defaultValue={lead.name}
                        required
                        maxLength={200}
                      />
                    </Field>
                    <Field
                      label="Telefon"
                      htmlFor="phone"
                      hint="Wird ins internationale Format umgewandelt."
                    >
                      <Input
                        id="phone"
                        name="phone"
                        type="tel"
                        defaultValue={lead.phoneE164 ?? lead.phoneRaw ?? ""}
                      />
                    </Field>
                    <Field label="E-Mail" htmlFor="email">
                      <Input id="email" name="email" type="email" defaultValue={lead.email ?? ""} />
                    </Field>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name="whatsappOptOut"
                        defaultChecked={lead.whatsappOptOut}
                      />
                      Keine automatischen WhatsApp-Nachrichten
                    </label>
                    <Field label="Status" htmlFor="status">
                      <Select id="status" name="status" defaultValue={lead.status}>
                        {LEAD_STATUS_ORDER.map((s) => (
                          <option key={s} value={s}>
                            {LEAD_STATUS_LABELS[s]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Button type="submit">Speichern</Button>
                  </ActionForm>
                </Card>
              )}
              {isAdmin && (
                <Card>
                  <CardTitle>Kampagne</CardTitle>
                  <ActionForm action={changeLeadCampaignAction.bind(null, lead.id)}>
                    <p className="text-sm text-ink-soft">
                      Zu welcher Kampagne diese Anfrage zählt (Auswertung, Fairness).
                    </p>
                    <div className="flex gap-2">
                      <Select
                        name="campaignId"
                        defaultValue={lead.campaign.id}
                        aria-label="Kampagne ändern"
                        className="min-w-0 flex-1"
                      >
                        {campaignOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                      <Button type="submit" variant="secondary">
                        Ändern
                      </Button>
                    </div>
                  </ActionForm>
                </Card>
              )}
              {isAdmin && (
                <Card className="border-red-200 dark:border-red-900">
                  <CardTitle>Lead löschen</CardTitle>
                  <p className="mb-3 text-sm text-ink-soft">
                    Löscht den Lead endgültig mit allen Notizen, Nachrichten und Terminen (DSGVO).
                  </p>
                  <ActionForm
                    action={deleteLead.bind(null, lead.id)}
                    confirm={`Lead „${lead.name}“ wirklich endgültig löschen?`}
                  >
                    <Button type="submit" variant="danger">
                      Endgültig löschen
                    </Button>
                  </ActionForm>
                </Card>
              )}
            </div>
          </div>
        )}
      </SubNavLayout>
    </>
  );
}
