import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Field, Input, Select } from "@/components/ui";
import { DIRECT_CAMPAIGN_ID } from "@/lib/campaigns/campaigns";
import { prisma } from "@/lib/db";
import { AFTER_CONDITION_LABELS, SESSION_CONDITIONS } from "@/lib/whatsapp/labels";
import { AfterRuleForm } from "./after-rule-form";
import {
  addAfterRule,
  addFollowUpStep,
  addIntroStep,
  addReminderRule,
  deleteAfterRule,
  deleteFollowUpStep,
  deleteIntroStep,
  deleteReminderRule,
  toggleIntroStepSendTime,
  updateCampaignOpening,
  updateReminderPhoneTemplate,
} from "./message-actions";

const smallButton = "px-2 py-1 text-xs";

/** Automatic WhatsApp messages of one campaign: opening, follow-ups, reminders, after. */
export async function MessagesTab({ campaignId }: { campaignId: string }) {
  const [campaign, templates, memos] = await Promise.all([
    prisma.campaign.findUniqueOrThrow({
      where: { id: campaignId },
      include: {
        introSteps: { orderBy: { position: "asc" }, include: { template: true } },
        followUpSteps: { orderBy: { position: "asc" }, include: { template: true } },
        reminderRules: {
          orderBy: { hoursBefore: "desc" },
          include: { template: true, phoneTemplate: true },
        },
        afterConsultationRules: {
          orderBy: [{ condition: "asc" }, { hoursAfter: "asc" }],
          include: { template: true },
        },
      },
    }),
    prisma.whatsAppTemplate.findMany({ orderBy: [{ purpose: "asc" }, { name: "asc" }] }),
    prisma.voiceMemo.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, name: true } }),
  ]);
  const byPurpose = (p: string) => templates.filter((t) => t.purpose === p);
  const introTemplates = [...byPurpose("FIRST_CONTACT"), ...byPurpose("FOLLOW_UP")];
  const { introSteps, followUpSteps: steps, reminderRules: reminders } = campaign;
  const afterRules = campaign.afterConsultationRules;
  const direct = campaign.id === DIRECT_CAMPAIGN_ID;
  const firstTemplate = templates.find((t) => t.id === campaign.firstContactTemplateId);
  const pausedNote = campaign.status !== "ACTIVE" && !direct;
  const memo = memos.find((m) => m.id === campaign.firstReplyVoiceMemoId);
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const openingSummary = [
    firstTemplate ? `Vorlage „${firstTemplate.name}“` : "Kein Erstkontakt eingestellt",
    memo ? `Sprachnachricht „${memo.name}“` : "keine Sprachnachricht",
  ].join(" · ");
  const introSummary = introSteps.length
    ? count(introSteps.length, "weitere Nachricht", "weitere Nachrichten")
    : "Keine weiteren Erstnachrichten";
  const followUpSummary = steps.length
    ? `${count(steps.length, "Schritt", "Schritte")}: nach ${steps.map((s) => `${s.delayHours} Std.`).join(", ")}`
    : "Kein Nachfassen";
  const reminderSummary = reminders.length
    ? `${reminders.map((r) => `${r.hoursBefore} Std.`).join(", ")} vorher`
    : "Keine Erinnerungen";
  const afterSummary = afterRules.length
    ? count(afterRules.length, "Nachricht", "Nachrichten")
    : "Keine Nachrichten nach dem Termin";

  return (
    <>
      {pausedNote && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Die Kampagne ist {campaign.status === "PAUSED" ? "pausiert" : "archiviert"}: Neue Leads
          bekommen keine Erstnachrichten und kein Nachfassen. Erinnerungen und Nachrichten nach dem
          Termin gehen weiter raus.
        </p>
      )}
      <p className="mb-4 text-sm text-ink-soft">
        Texte legt ihr unter{" "}
        <Link href="/admin/whatsapp/templates" className="underline">
          WhatsApp → Texte (Templates)
        </Link>{" "}
        an, Sprachnachrichten unter{" "}
        <Link href="/admin/whatsapp/voice" className="underline">
          WhatsApp → Sprachnachrichten
        </Link>
        . Sendezeiten und Limits gelten für alle Kampagnen gemeinsam (eine Nummer).
      </p>

      {!direct && (
        <Section
          title="Ablauf nach dem Lead-Formular"
          description="Welche Nachrichten ein neuer Lead dieser Kampagne bekommt – und wann der Bot übernimmt."
        >
          <CollapsibleCard
            title="1. Erstkontakt und Sprachnachricht"
            summary={openingSummary}
            active={Boolean(firstTemplate)}
          >
            <ActionForm
              action={updateCampaignOpening.bind(null, campaignId)}
              className="grid items-start gap-3 *:mt-0! sm:grid-cols-2"
            >
              <Field
                label="Erstkontakt (Template)"
                htmlFor="firstContactTemplateId"
                hint="Wann er rausgeht (sofort oder zur Sendezeit, Ruhezeit), stellt ihr unter WhatsApp ein."
              >
                <Select
                  id="firstContactTemplateId"
                  name="firstContactTemplateId"
                  defaultValue={campaign.firstContactTemplateId ?? ""}
                >
                  <option value="">– keins (kein automatischer Erstkontakt) –</option>
                  {byPurpose("FIRST_CONTACT").map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} {t.approvedText ? "" : "(noch nicht genehmigt)"}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Sprachnachricht nach der ersten Antwort"
                htmlFor="firstReplyVoiceMemoId"
                hint="Geht nach der ersten Antwort auf die Erstnachrichten raus, vor dem Bot – einmal pro Kunde."
              >
                <Select
                  id="firstReplyVoiceMemoId"
                  name="firstReplyVoiceMemoId"
                  defaultValue={campaign.firstReplyVoiceMemoId ?? ""}
                >
                  <option value="">Keine (aus)</option>
                  {memos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {campaign.firstContactTemplateId && !firstTemplate?.approvedText && (
                <p className="text-sm text-amber-700 sm:col-span-2 dark:text-amber-400">
                  Das gewählte Template ist noch nicht von Meta genehmigt.
                </p>
              )}
              <div className="sm:col-span-2">
                <Button type="submit">Speichern</Button>
              </div>
            </ActionForm>
          </CollapsibleCard>

          <CollapsibleCard
            title="2. Weitere Erstnachrichten"
            summary={introSummary}
            active={introSteps.length > 0}
          >
            <p className="mb-3 text-sm text-ink-soft">
              Nach dem Erstkontakt (Nachricht 1) gehen diese Nachrichten nacheinander raus – je nach
              Einstellung zur nächsten Sendezeit oder direkt nach der Wartezeit (dann gilt die
              Ruhezeit). Sie gehen immer raus, auch wenn der Kunde schon geantwortet hat. Der Bot
              antwortet erst nach der letzten. Ohne Einträge antwortet er sofort.
            </p>
            {introSteps.length > 0 && (
              <ol className="mb-3 divide-y divide-line text-sm">
                {introSteps.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{s.position}.</span>{" "}
                      {s.atSendTime
                        ? `frühestens ${s.minDelayMinutes} Min. nach Nachricht ${s.position - 1}, zur nächsten Sendezeit`
                        : `${s.minDelayMinutes} Min. nach Nachricht ${s.position - 1}, direkt`}{" "}
                      · <span className="text-ink-soft">{s.template.name}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <ActionForm action={toggleIntroStepSendTime.bind(null, campaignId, s.id)}>
                        <Button type="submit" variant="ghost" className={smallButton}>
                          {s.atSendTime ? "Direkt senden" : "Zur Sendezeit"}
                        </Button>
                      </ActionForm>
                      <ActionForm action={deleteIntroStep.bind(null, campaignId, s.id)}>
                        <Button type="submit" variant="ghost" className={smallButton}>
                          Entfernen
                        </Button>
                      </ActionForm>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <ActionForm
              action={addIntroStep.bind(null, campaignId)}
              className="grid grid-cols-[7rem_1fr] items-start gap-2 space-y-0"
            >
              <Field label="Nach (Min.)" htmlFor="minDelayMinutes">
                <Input
                  id="minDelayMinutes"
                  name="minDelayMinutes"
                  type="number"
                  min={0}
                  defaultValue={60}
                />
              </Field>
              <Field label="Template" htmlFor="intro-template">
                <Select id="intro-template" name="templateId" disabled={!introTemplates.length}>
                  {introTemplates.length === 0 && <option value="">– noch keine Vorlage –</option>}
                  {introTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} {t.approvedText ? "" : "(noch nicht genehmigt)"}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" name="atSendTime" defaultChecked />
                Zur nächsten Sendezeit senden (sonst direkt nach der Wartezeit)
              </label>
              <div className="col-span-2">
                <Button type="submit" variant="secondary" disabled={!introTemplates.length}>
                  Nachricht {introSteps.length + 2} hinzufügen
                </Button>
              </div>
            </ActionForm>
          </CollapsibleCard>

          <CollapsibleCard
            title="3. Nachfassen ohne Antwort"
            summary={followUpSummary}
            active={steps.length > 0}
          >
            {steps.length === 0 ? (
              <p className="mb-3 text-sm text-ink-soft">Kein Nachfassen eingerichtet.</p>
            ) : (
              <ol className="mb-3 divide-y divide-line text-sm">
                {steps.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{s.position}.</span> {s.delayHours} Std. nach
                      der{" "}
                      {s.position === 1
                        ? introSteps.length
                          ? "letzten Erstnachricht"
                          : "Erstansprache"
                        : "vorigen Nachricht"}{" "}
                      · <span className="text-ink-soft">{s.template.name}</span>
                    </span>
                    <ActionForm action={deleteFollowUpStep.bind(null, campaignId, s.id)}>
                      <Button type="submit" variant="ghost" className={smallButton}>
                        Entfernen
                      </Button>
                    </ActionForm>
                  </li>
                ))}
              </ol>
            )}
            <p className="mb-3 text-xs text-ink-soft">
              Antwortet der Kunde, entfallen alle weiteren Schritte. Nachfass-Nachrichten gehen
              ebenfalls nur zu den Sendezeiten raus.
            </p>
            <ActionForm
              action={addFollowUpStep.bind(null, campaignId)}
              className="grid grid-cols-[7rem_1fr] items-end gap-2 space-y-0"
            >
              <Field label="Nach (Std.)" htmlFor="delayHours">
                <Input id="delayHours" name="delayHours" type="number" min={1} defaultValue={24} />
              </Field>
              <Field label="Template" htmlFor="follow-template">
                <Select id="follow-template" name="templateId">
                  {byPurpose("FOLLOW_UP").map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="col-span-2">
                <Button type="submit" variant="secondary">
                  Schritt hinzufügen
                </Button>
              </div>
            </ActionForm>
          </CollapsibleCard>
        </Section>
      )}

      <Section
        title="Termine"
        description={
          direct
            ? "Erinnerungen vor und Nachrichten nach der Beratung für Kontakte ohne Kampagne (von Hand angelegt)."
            : "Erinnerungen vor und Nachrichten nach der Beratung für Leads dieser Kampagne."
        }
      >
        <CollapsibleCard
          title="Erinnerungen vor dem Termin"
          summary={reminderSummary}
          active={reminders.length > 0}
        >
          {reminders.length === 0 ? (
            <p className="mb-3 text-sm text-ink-soft">Keine Erinnerungen eingerichtet.</p>
          ) : (
            <ul className="mb-3 divide-y divide-line text-sm">
              {reminders.map((r) => (
                <li key={r.id} className="space-y-2 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {r.hoursBefore} Std. vorher ·{" "}
                      <span className="text-ink-soft">
                        {r.phoneTemplate
                          ? `Vor Ort: ${r.template.name} · Telefon: ${r.phoneTemplate.name}`
                          : r.template.name}
                      </span>
                    </span>
                    <ActionForm action={deleteReminderRule.bind(null, campaignId, r.id)}>
                      <Button type="submit" variant="ghost" className={smallButton}>
                        Entfernen
                      </Button>
                    </ActionForm>
                  </div>
                  <ActionForm
                    action={updateReminderPhoneTemplate.bind(null, campaignId, r.id)}
                    className="flex flex-wrap items-end gap-2 space-y-0"
                  >
                    <Select
                      name="phoneTemplateId"
                      defaultValue={r.phoneTemplateId ?? ""}
                      aria-label={`Erinnerung ${r.hoursBefore} Std. vorher bei Telefonberatung`}
                      className="w-auto min-w-0 flex-1 text-xs"
                    >
                      <option value="">Telefonberatung: gleiche Nachricht</option>
                      {byPurpose("REMINDER").map((t) => (
                        <option key={t.id} value={t.id}>
                          Telefonberatung: {t.name}
                        </option>
                      ))}
                    </Select>
                    <Button type="submit" variant="secondary" className={smallButton}>
                      Speichern
                    </Button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <p className="mb-3 text-xs text-ink-soft">
            Erinnerungen gehen pünktlich raus (auch außerhalb der Sendezeiten), halten aber den
            Abstand ein. Für Telefonberatungen könnt ihr je Erinnerung eine eigene Vorlage wählen
            (z. B. ohne Adresse, mit „Wir rufen dich an“).
          </p>
          <ActionForm
            action={addReminderRule.bind(null, campaignId)}
            className="grid grid-cols-[7rem_1fr] items-end gap-2 space-y-0"
          >
            <Field label="Std. vorher" htmlFor="hoursBefore">
              <Input id="hoursBefore" name="hoursBefore" type="number" min={1} defaultValue={24} />
            </Field>
            <Field label="Template" htmlFor="reminder-template">
              <Select id="reminder-template" name="templateId">
                {byPurpose("REMINDER").map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="col-span-2">
              <Field label="Bei Telefonberatung" htmlFor="reminder-phone-template">
                <Select id="reminder-phone-template" name="phoneTemplateId" defaultValue="">
                  <option value="">Gleiche Nachricht wie vor Ort</option>
                  {byPurpose("REMINDER").map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="col-span-2">
              <Button type="submit" variant="secondary">
                Erinnerung hinzufügen
              </Button>
            </div>
          </ActionForm>
        </CollapsibleCard>

        <CollapsibleCard
          title="Nach dem Termin"
          summary={afterSummary}
          active={afterRules.length > 0}
        >
          {afterRules.length === 0 ? (
            <p className="mb-3 text-sm text-ink-soft">
              Keine Nachrichten nach dem Termin eingerichtet.
            </p>
          ) : (
            <ul className="mb-3 divide-y divide-line text-sm">
              {afterRules.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    {r.hoursAfter === 0 ? "Direkt" : `${r.hoursAfter} Std.`} nach{" "}
                    {(SESSION_CONDITIONS as readonly string[]).includes(r.condition)
                      ? "dem Tattoo-Termin"
                      : "der Beratung"}{" "}
                    · {AFTER_CONDITION_LABELS[r.condition]} ·{" "}
                    <span className="text-ink-soft">{r.template.name}</span>
                  </span>
                  <ActionForm action={deleteAfterRule.bind(null, campaignId, r.id)}>
                    <Button type="submit" variant="ghost" className={smallButton}>
                      Entfernen
                    </Button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <p className="mb-3 text-xs text-ink-soft">
            Wahlweise nach dem Beratungstermin (je nach Ergebnis) oder nach einem Tattoo-Termin (je
            nach Erscheinen), z. B. Pflegehinweise oder die Bitte um eine Bewertung. Gesendet wird
            zu den Sendezeiten und innerhalb der Limits. Passt das Ergebnis beim Versand nicht mehr
            (z. B. korrigiert), entfällt die Nachricht; mehr als 7 Tage überfällige Nachrichten
            werden nicht mehr verschickt.
          </p>
          <AfterRuleForm
            action={addAfterRule.bind(null, campaignId)}
            templates={byPurpose("AFTER_CONSULTATION").map((t) => ({ id: t.id, name: t.name }))}
          />
        </CollapsibleCard>
      </Section>
    </>
  );
}

/**
 * Card that starts folded: title, one-line summary and whether it is in use (aktiv/aus);
 * "Einstellungen" opens the settings. Native <details>, so it stays open across refreshes.
 */
function CollapsibleCard({
  title,
  summary,
  active,
  children,
}: {
  title: string;
  summary: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="group min-w-0 rounded-xl border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{title}</span>
            <Badge tone={active ? "green" : "gray"}>{active ? "aktiv" : "aus"}</Badge>
          </span>
          <span className="block truncate text-sm text-ink-soft">{summary}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-soft group-hover:text-ink">
          <span className="hidden sm:inline">Einstellungen</span>
          <svg
            aria-hidden
            viewBox="0 0 20 20"
            className="h-4 w-4 transition-transform group-open:rotate-180"
            fill="currentColor"
          >
            <path d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" />
          </svg>
        </span>
      </summary>
      <div className="border-t border-line p-4 sm:p-5">{children}</div>
    </details>
  );
}

/** A titled block of cards on the page. */
function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-10">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mb-3 text-sm text-ink-soft">{description}</p>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
