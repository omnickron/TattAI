import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardTitle,
  Field,
  Input,
  PageHeader,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { loadConsultationOptions } from "@/lib/consultation-options";
import { LEAD_RETENTION_MONTHS } from "@/lib/leads/retention";
import {
  updateConsultationSettings,
  updateManualMessagePush,
  updatePushScope,
  updateStudioSettings,
} from "./actions";
import { TeamupCard } from "./teamup-card";
import { StartPageCard } from "../../settings/start-page-card";
import { setting } from "@/lib/integrations/store";

export const metadata: Metadata = { title: "Einstellungen" };

export default async function SettingsPage() {
  const admin = await requireAdmin();
  const [me, settings, failedEvents] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: admin.id },
      select: { pushAllAppointments: true },
    }),
    prisma.appSettings.findUnique({ where: { id: 1 } }),
    prisma.webhookEvent.findMany({
      where: { status: { in: ["FAILED", "DEAD"] } },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
  ]);
  const mockMode = setting("META_GRAPH_MOCK") === "true";
  const consultation = await loadConsultationOptions(prisma);
  const phoneSkipDayReminder =
    (
      await prisma.appSettings.findUnique({
        where: { id: 1 },
        select: { phoneSkipDayReminder: true },
      })
    )?.phoneSkipDayReminder ?? false;

  return (
    <>
      <PageHeader title="Einstellungen" />
      <div className="grid gap-4 lg:grid-cols-2">
        <StartPageCard user={admin} />
        <Card>
          <CardTitle>Deine Push-Benachrichtigungen</CardTitle>
          <p className="mb-3 text-sm text-ink-soft">
            Push-Nachricht, wenn eine Beratung gebucht, verschoben, abgesagt oder neu zugeteilt
            wird. Gilt nur für dich; Tätowierer bekommen immer die zu ihren eigenen Beratungen.
            Änderungen, die du selbst machst, melden wir dir nicht.
          </p>
          <ActionForm action={updatePushScope}>
            <fieldset className="space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="pushScope"
                  value="all"
                  defaultChecked={me.pushAllAppointments}
                />
                Alle Beratungen im Studio
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="pushScope"
                  value="own"
                  defaultChecked={!me.pushAllAppointments}
                />
                Nur meine eigenen Beratungen
              </label>
            </fieldset>
            <p className="text-xs text-ink-soft">
              Push-Nachrichten kommen nur auf Geräten an, auf denen du sie über die Glocke im Menü
              erlaubt hast (iPhone: NEEDL über „Zum Home-Bildschirm“ installieren).
            </p>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>

        <Card>
          <CardTitle>Push: neue Nachrichten (manuell betreut)</CardTitle>
          <p className="mb-3 text-sm text-ink-soft">
            Schreibt ein Kunde, der manuell betreut wird, kommt eine Push-Nachricht an alle Admins
            und – falls der Kunde schon einem Tätowierer zugewiesen ist – auch an diesen. In der
            Übersicht erscheint die Nachricht zusätzlich, bis jemand den Kontakt öffnet.
          </p>
          <ActionForm action={updateManualMessagePush}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="pushManualMessages"
                defaultChecked={settings?.pushManualMessages ?? true}
                className="h-4 w-4 accent-violet-600"
              />
              Push-Nachrichten dafür senden (für das ganze Studio)
            </label>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>

        <Card>
          <CardTitle
            action={
              settings?.consentCheckboxKey ? (
                <Badge tone="green">eingerichtet</Badge>
              ) : (
                <Badge tone="amber">nicht eingerichtet</Badge>
              )
            }
          >
            WhatsApp-Einwilligung (Meta-Formular)
          </CardTitle>
          <p className="mb-3 text-sm text-ink-soft">
            Diesen Text bestätigen eure Kundinnen und Kunden im Lead-Formular. Er wird bei jedem
            neuen Lead mit Zeitpunkt gespeichert. Eingerichtet wird er vom Betreiber von NEEDL,
            passend zum Formular bei Meta – Änderungswünsche bitte dort melden.
          </p>
          {settings?.consentText ? (
            <blockquote className="whitespace-pre-wrap rounded-lg bg-muted/60 p-3 text-sm">
              {settings.consentText}
            </blockquote>
          ) : (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Noch kein Wortlaut hinterlegt – bis dahin wird keine Einwilligung gespeichert.
            </p>
          )}
        </Card>

        <Card>
          <CardTitle>Einverständniserklärung</CardTitle>
          <p className="mb-3 text-sm text-ink-soft">
            Das Formular, das Kunden vor dem Tattoo-Termin online ausfüllen und unterschreiben:
            Texte, Eingabefelder, Ja/Nein-Fragen und Unterschrift.
          </p>
          <ButtonLink href="/admin/consent" variant="secondary">
            Formular bearbeiten
          </ButtonLink>
        </Card>

        <Card>
          <CardTitle>Studio</CardTitle>
          <ActionForm action={updateStudioSettings}>
            <Field
              label="Name des Studios"
              htmlFor="studioName"
              hint="Platzhalter {{Studio}} in WhatsApp-Texten."
            >
              <Input id="studioName" name="studioName" defaultValue={settings?.studioName ?? ""} />
            </Field>
            <Field
              label="Adresse für Beratungen vor Ort"
              htmlFor="studioAddress"
              hint="Wird als Ort in die Kalendereinträge geschrieben. Telefonberatungen bekommen keinen Ort."
            >
              <Input
                id="studioAddress"
                name="studioAddress"
                defaultValue={settings?.studioAddress ?? ""}
                placeholder="Straße Nr., PLZ Ort"
              />
            </Field>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>

        <Card>
          <CardTitle>Beratung</CardTitle>
          <p className="mb-4 text-sm text-ink-soft">
            Welche Beratungsformen ihr anbietet. Nur diese stehen beim Buchen zur Auswahl, und nur
            diese bietet der Bot an.
          </p>
          <ActionForm action={updateConsultationSettings}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="onSite"
                defaultChecked={consultation.modes.includes("ON_SITE")}
              />
              Vor Ort im Studio
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="phone"
                defaultChecked={consultation.modes.includes("PHONE")}
              />
              Telefonisch (für Kunden, die nicht anreisen können)
            </label>
            <label className="flex items-start gap-2 pl-6 text-sm">
              <input
                type="checkbox"
                name="phoneSkipDayReminder"
                defaultChecked={phoneSkipDayReminder}
                className="mt-1"
              />
              <span>
                Bei Telefonberatungen keine Erinnerung 24 Stunden vorher
                <span className="block text-xs text-ink-soft">
                  Spätere Erinnerungen (z. B. 2 Stunden vorher) gehen weiterhin raus.
                </span>
              </span>
            </label>
            <label className="flex items-center gap-2 border-t border-line pt-3 text-sm">
              <input type="checkbox" name="free" defaultChecked={consultation.free} />
              Die Beratung ist kostenlos (der Bot darf das sagen)
            </label>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>

        <Card>
          <CardTitle>Datenschutz</CardTitle>
          <p className="text-sm text-ink-soft">
            Leads ohne Beratung oder Termin werden {LEAD_RETENTION_MONTHS} Monate nach der letzten
            Aktivität (Anlage, Nachricht, Statusänderung) automatisch mit Chat, Notizen und Bildern
            gelöscht. Kunden mit Termin bleiben erhalten. Einzelne Leads löscht ihr auf der
            Lead-Seite.
          </p>
        </Card>

        <TeamupCard />

        <Card>
          <CardTitle>Meta-Anbindung</CardTitle>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-soft">Modus</dt>
              <dd>
                {mockMode ? (
                  <Badge tone="amber">Beispieldaten</Badge>
                ) : (
                  <Badge tone="green">Live</Badge>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-soft">Webhook-URL</dt>
              <dd className="min-w-0 break-all text-right font-mono text-xs">
                {(process.env.APP_URL ?? "") + "/api/webhooks/meta"}
              </dd>
            </div>
          </dl>
          <h3 className="mb-2 mt-5 text-sm font-semibold">Fehlgeschlagene Lead-Abrufe</h3>
          {failedEvents.length === 0 ? (
            <p className="text-sm text-ink-soft">Keine.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {failedEvents.map((e) => (
                <li key={e.id} className="py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all font-mono text-xs">{e.externalId}</span>
                    <Badge tone={e.status === "DEAD" ? "red" : "amber"}>
                      {e.status === "DEAD" ? "aufgegeben" : `Versuch ${e.attempts}`}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-soft">
                    {e.lastError} · {formatDateTime(e.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
