import { retryOutboundAction } from "../../leads/[id]/actions";
import { manuallyHandledWhere } from "@/lib/bot/state";
import { ActionButton } from "../billing/buttons";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Field,
  Input,
  PageHeader,
  TimeSelect,
} from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE, formatDateTime } from "@/lib/format";
import { WEEKDAY_LABELS } from "@/lib/labels-time";
import { localDateOf, startOfLocalDay } from "@/lib/time";
import { isWhatsAppMock } from "@/lib/whatsapp/client";
import { listCampaigns } from "@/lib/campaigns/campaigns";
import { OUTBOUND_KIND_LABELS, OUTBOUND_STATUS_LABELS } from "@/lib/whatsapp/labels";
import { loadMessagingSettings, throttleConfig } from "@/lib/whatsapp/messaging";
import { activeBatch, dailyLimit, nextSendTime, parseSendTimes } from "@/lib/whatsapp/throttle";
import {
  cancelOutbound,
  pauseSendingAction,
  resumeSending,
  setBotGloballyEnabled,
  setSendingEnabled,
  updateBotTiming,
  updateFirstContactSettings,
  updateMessagingSettings,
} from "./actions";
import { WhatsAppTabs } from "./tabs";
import { ConnectCard } from "./connect-card";
import { signupConfig } from "@/lib/whatsapp/embedded-signup";
import { setting } from "@/lib/integrations/store";

export const metadata: Metadata = { title: "WhatsApp" };

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-ink-soft">{hint}</p>}
    </div>
  );
}

export default async function WhatsAppPage() {
  await requireAdmin();
  const signup = signupConfig();
  const phoneNumberId = setting("WHATSAPP_PHONE_NUMBER_ID") ?? null;
  const settings = await loadMessagingSettings(prisma);
  const now = new Date();
  const cfg = throttleConfig(settings, APP_TIMEZONE);
  const sendTimes = parseSendTimes(settings.sendTimes);
  const today = localDateOf(now, APP_TIMEZONE);

  const [campaigns, sentTodayByKind, queuedByKind, queue, failures, botStats, takenOver] =
    await Promise.all([
      listCampaigns(prisma),
      prisma.outboundMessage.groupBy({
        by: ["kind"],
        where: { status: "SENT", sentAt: { gte: startOfLocalDay(today, APP_TIMEZONE) } },
        _count: { _all: true },
      }),
      prisma.outboundMessage.groupBy({
        by: ["kind"],
        where: { status: "QUEUED" },
        _count: { _all: true },
      }),
      prisma.outboundMessage.findMany({
        where: { status: "QUEUED" },
        orderBy: [{ notBefore: "asc" }],
        take: 15,
        include: {
          lead: { select: { id: true, name: true } },
          template: { select: { approvedName: true, name: true } },
        },
      }),
      prisma.outboundMessage.findMany({
        where: { status: "FAILED" },
        orderBy: { updatedAt: "desc" },
        take: 10,
        include: { lead: { select: { id: true, name: true } } },
      }),
      prisma.botDelivery.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.lead.count({ where: manuallyHandledWhere }),
    ]);
  const batch = activeBatch(now, cfg);
  const next = nextSendTime(now, cfg);
  const limit = dailyLimit(today, cfg);
  const queued = Object.fromEntries(queuedByKind.map((q) => [q.kind, q._count._all]));
  // Automatic template messages only (bot replies and manual chat messages don't count)
  const sent = Object.fromEntries(sentTodayByKind.map((q) => [q.kind, q._count._all]));
  const sentToday = Object.values(sent).reduce((sum, n) => sum + (n ?? 0), 0);
  const workerStale =
    !settings.lastWorkerRunAt || now.getTime() - settings.lastWorkerRunAt.getTime() > 5 * 60_000;
  const botCount = Object.fromEntries(botStats.map((b) => [b.status, b._count._all]));
  const botConfigured = Boolean(
    process.env.BOT_WEBHOOK_URL && process.env.BOT_WEBHOOK_SECRET && process.env.BOT_API_KEY,
  );
  const firstContactMissing = campaigns.some(
    (c) => c.kind === "META" && c.status === "ACTIVE" && !c.firstContactTemplateId,
  );

  return (
    <>
      <PageHeader
        title="WhatsApp"
        description="Versand über eure eine WhatsApp-Nummer – gestaffelt, damit sie nicht als Spam auffällt. Die Nachrichten selbst stellt ihr pro Kampagne ein."
      />
      <WhatsAppTabs active="sending" />
      {signup && (
        <ConnectCard
          config={signup}
          connected={phoneNumberId && !isWhatsAppMock() ? { phoneNumberId } : null}
        />
      )}

      {isWhatsAppMock() && (
        <p className="mb-4 rounded-lg border border-dashed border-line p-3 text-sm text-ink-soft">
          Beispiel-Modus: Es werden keine echten WhatsApp-Nachrichten verschickt.
        </p>
      )}
      {settings.pausedAt && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <div>
            <p className="font-semibold">
              Versand pausiert seit {formatDateTime(settings.pausedAt)}
            </p>
            <p>{settings.pausedReason}</p>
          </div>
          <ActionForm
            action={resumeSending}
            confirm="Ursache geprüft? Versand wirklich fortsetzen?"
          >
            <Button type="submit">Versand fortsetzen</Button>
          </ActionForm>
        </div>
      )}

      <Section title="Überblick" description="Status des Versands und was als Nächstes rausgeht.">
        <Card>
          <CardTitle
            action={
              settings.sendingEnabled ? (
                settings.pausedAt ? (
                  <Badge tone="red">pausiert</Badge>
                ) : (
                  <Badge tone="green">aktiv</Badge>
                )
              ) : (
                <Badge>aus</Badge>
              )
            }
          >
            Status
          </CardTitle>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat
              label="Automatische Nachrichten heute"
              value={`${sentToday} / ${limit}`}
              hint={`${sent.FIRST_CONTACT ?? 0} Erstkontakt · ${sent.INTRO_MESSAGE ?? 0} weitere Erstn. · ${sent.FOLLOW_UP ?? 0} Nachf. · ${(sent.REMINDER ?? 0) + (sent.AFTER_CONSULTATION ?? 0)} Erinn./nach Termin${settings.warmupStartDate ? " · Aufwärmphase aktiv" : ""}`}
            />
            <Stat
              label="Sendezeit"
              value={
                batch
                  ? "läuft"
                  : next
                    ? new Intl.DateTimeFormat("de-DE", {
                        timeZone: APP_TIMEZONE,
                        weekday: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(next)
                    : "–"
              }
              hint={
                batch
                  ? `bis ${new Intl.DateTimeFormat("de-DE", { timeZone: APP_TIMEZONE, hour: "2-digit", minute: "2-digit" }).format(batch.end)}`
                  : "nächste"
              }
            />
            <Stat
              label="In der Warteschlange"
              value={Object.values(queued).reduce((sum, n) => sum + (n ?? 0), 0)}
              hint={`${(queued.FIRST_CONTACT ?? 0) + (queued.INTRO_MESSAGE ?? 0)} Erstn. · ${queued.FOLLOW_UP ?? 0} Nachf. · ${queued.REMINDER ?? 0} Erinn.`}
            />
          </div>
          <p className="mb-3 text-xs text-ink-soft">
            Gezählt werden die Vorlagen-Nachrichten, die NEEDL von sich aus verschickt. Nur für sie
            gilt das Tageslimit; Antworten des Bots und Nachrichten aus dem Chat zählen nicht.
          </p>
          {workerStale && (
            <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">
              Der Hintergrund-Dienst lief zuletzt{" "}
              {settings.lastWorkerRunAt ? formatDateTime(settings.lastWorkerRunAt) : "noch nie"}.
              Ohne ihn wird nichts verschickt (<code>npm run worker</code>).
            </p>
          )}
          {firstContactMissing && (
            <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">
              In mindestens einer aktiven Kampagne ist noch kein Erstkontakt ausgewählt.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <ActionForm
              action={setSendingEnabled.bind(null, !settings.sendingEnabled)}
              confirm={
                settings.sendingEnabled ? undefined : "Automatischen Versand wirklich einschalten?"
              }
            >
              <Button type="submit" variant={settings.sendingEnabled ? "secondary" : "primary"}>
                {settings.sendingEnabled ? "Versand ausschalten" : "Versand einschalten"}
              </Button>
            </ActionForm>
            {settings.sendingEnabled && !settings.pausedAt && (
              <ActionForm action={pauseSendingAction}>
                <Button type="submit" variant="danger">
                  Sofort pausieren
                </Button>
              </ActionForm>
            )}
          </div>
        </Card>

        <Card>
          <CardTitle>Warteschlange</CardTitle>
          {queue.length === 0 ? (
            <p className="text-sm text-ink-soft">Nichts geplant.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {queue.map((q) => (
                <li key={q.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <Link
                      href={`/leads/${q.lead.id}?tab=kontakt#chat`}
                      className="font-medium hover:underline"
                    >
                      {q.lead.name}
                    </Link>
                    <span className="block text-xs text-ink-soft">
                      {OUTBOUND_KIND_LABELS[q.kind]}
                      {(q.kind === "FOLLOW_UP" || q.kind === "INTRO_MESSAGE") && ` ${q.step}`}
                      {q.kind === "REMINDER" && ` ${q.step} h vorher`}
                      {q.kind === "AFTER_CONSULTATION" && ` ${q.step} h danach`} · ab{" "}
                      {formatDateTime(q.notBefore)}
                      {q.lastError && ` · ${q.lastError}`}
                    </span>
                  </span>
                  <ActionForm action={cancelOutbound.bind(null, q.id)}>
                    <Button type="submit" variant="ghost" className="px-2 py-1 text-xs">
                      Entfernen
                    </Button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          {failures.length > 0 && (
            <>
              <h3 className="mb-1 mt-4 text-sm font-semibold">Zuletzt fehlgeschlagen</h3>
              <ul className="divide-y divide-line text-xs">
                {failures.map((f) => (
                  <li key={f.id} className="py-1.5">
                    <Link
                      href={`/leads/${f.lead.id}?tab=kontakt#chat`}
                      className="font-medium hover:underline"
                    >
                      {f.lead.name}
                    </Link>{" "}
                    <Badge tone={OUTBOUND_STATUS_LABELS.FAILED.tone}>
                      {OUTBOUND_KIND_LABELS[f.kind]}
                    </Badge>{" "}
                    <span className="text-ink-soft">{f.lastError}</span>{" "}
                    <ActionButton action={retryOutboundAction.bind(null, f.id)}>
                      Erneut senden
                    </ActionButton>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </Section>

      <Section
        title="Erstkontakt"
        description="Welche Nachrichten ein Lead bekommt, stellt ihr pro Kampagne ein – hier nur, wann der Erstkontakt rausgeht."
      >
        <Card>
          <CardTitle>Zeitpunkt des Erstkontakts</CardTitle>
          <ActionForm action={updateFirstContactSettings} className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="firstContactImmediate"
                defaultChecked={settings.firstContactImmediate}
              />
              Sofort nach dem Ausfüllen senden (sonst zur nächsten Sendezeit)
            </label>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="quietHoursEnabled"
                  defaultChecked={settings.quietHoursEnabled}
                />
                Ruhezeit beachten: keine Sofort-Nachrichten von
              </label>
              <TimeSelect
                name="quietHoursStart"
                defaultValue={settings.quietHoursStart}
                aria-label="Ruhezeit Beginn"
              />
              <span className="text-ink-soft">bis</span>
              <TimeSelect
                name="quietHoursEnd"
                defaultValue={settings.quietHoursEnd}
                aria-label="Ruhezeit Ende"
              />
            </div>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>
        <Card>
          <CardTitle>Nachrichten pro Kampagne</CardTitle>
          <p className="mb-3 text-sm text-ink-soft">
            Erstnachrichten, Sprachnachricht, Nachfassen, Erinnerungen und Nachrichten nach dem
            Termin:
          </p>
          <ul className="divide-y divide-line text-sm">
            {campaigns.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                <Link
                  href={`/campaigns/${c.id}?tab=nachrichten`}
                  className="font-medium hover:underline"
                >
                  {c.name}
                </Link>
                <span className="text-xs text-ink-soft">
                  {c.kind === "DIRECT"
                    ? "nur Erinnerungen und nach dem Termin"
                    : c.firstContactTemplateId
                      ? "Erstkontakt eingerichtet"
                      : "kein Erstkontakt"}
                  {c.status !== "ACTIVE" && c.kind !== "DIRECT" && " · nicht aktiv"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </Section>

      <Section title="Chatbot" description="Bot ein- und ausschalten, Nachtruhe und Antwortzeiten.">
        <Card className="lg:col-span-2">
          <CardTitle
            action={
              settings.botGloballyEnabled ? <Badge tone="green">aktiv</Badge> : <Badge>aus</Badge>
            }
          >
            Chatbot
          </CardTitle>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start">
            <div className="space-y-1 text-sm text-ink-soft">
              <p>
                Der Bot beantwortet Kundennachrichten über die Bot-Schnittstelle. Sobald jemand im
                Chat selbst antwortet, schaltet er sich dort ab; pro Chat lässt er sich auf der
                Lead-Seite ein- und ausschalten. Ist der Bot überall aus, geht jede Kundenantwort
                sofort als Übergabe an euch (Meldung in der App und Push).
              </p>
              <p>
                Anbindung:{" "}
                {botConfigured
                  ? "eingerichtet"
                  : "noch nicht eingerichtet (BOT_API_KEY, BOT_WEBHOOK_URL, BOT_WEBHOOK_SECRET)"}{" "}
                · Chats ohne Bot: {takenOver} · Ereignisse: {botCount.PROCESSED ?? 0} zugestellt,{" "}
                {botCount.PENDING ?? 0} offen, {botCount.FAILED ?? 0} mit Fehler,{" "}
                {botCount.DEAD ?? 0} verworfen
              </p>
            </div>
            <ActionForm
              action={setBotGloballyEnabled.bind(null, !settings.botGloballyEnabled)}
              confirm={
                settings.botGloballyEnabled
                  ? "Bot wirklich für alle Chats ausschalten? Kundenantworten gehen dann direkt an euch."
                  : undefined
              }
            >
              <Button type="submit" variant={settings.botGloballyEnabled ? "danger" : "primary"}>
                {settings.botGloballyEnabled ? "Bot überall ausschalten" : "Bot wieder einschalten"}
              </Button>
            </ActionForm>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Antwortzeiten des Bots</CardTitle>
          <ActionForm action={updateBotTiming} className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="botQuietEnabled"
                  defaultChecked={settings.botQuietEnabled}
                />
                Nachtruhe: keine Antworten von
              </label>
              <TimeSelect
                name="botQuietStart"
                defaultValue={settings.botQuietStart}
                aria-label="Nachtruhe Beginn"
              />
              <span className="text-ink-soft">bis</span>
              <TimeSelect
                name="botQuietEnd"
                defaultValue={settings.botQuietEnd}
                aria-label="Nachtruhe Ende"
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <span>Zusätzliche Wartezeit vor jeder Antwort: zufällig</span>
              <Input
                name="botReplyDelayMinSeconds"
                type="number"
                min={0}
                max={3600}
                defaultValue={settings.botReplyDelayMinSeconds}
                aria-label="Wartezeit von (Sekunden)"
                className="w-24"
              />
              <span className="text-ink-soft">bis</span>
              <Input
                name="botReplyDelayMaxSeconds"
                type="number"
                min={0}
                max={3600}
                defaultValue={settings.botReplyDelayMaxSeconds}
                aria-label="Wartezeit bis (Sekunden)"
                className="w-24"
              />
              <span className="text-ink-soft">Sekunden</span>
            </div>
            <p className="text-xs text-ink-soft">
              Der Bot wartet immer 20 Sekunden, ob noch etwas nachkommt, dann zusätzlich die
              Wartezeit. Nachrichten in der Nachtruhe beantwortet er an deren Ende, gestaffelt um
              dieselbe Wartezeit.
            </p>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>
      </Section>

      <Section
        title="Sendezeiten und Schutz vor Spam"
        description="Wann gesammelte Nachrichten rausgehen und wie viele – damit die Nummer nicht als Spam auffällt."
      >
        <Card className="lg:col-span-2">
          <CardTitle>Sendezeiten und Staffelung</CardTitle>
          <ActionForm action={updateMessagingSettings}>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="text-sm text-ink-soft">
                  Weitere Erstnachrichten (wenn „zur Sendezeit“), Nachfassen und Nachrichten nach
                  dem Termin gehen nur ab diesen Uhrzeiten raus; die Erstansprache nur, wenn sie
                  nicht sofort gesendet wird. Mehrere Uhrzeiten mit Komma trennen, leer = an diesem
                  Tag nicht.
                </p>
                {Object.entries(WEEKDAY_LABELS).map(([n, label]) => (
                  <div key={n} className="grid grid-cols-[6.5rem_1fr] items-center gap-2">
                    <label htmlFor={`times_${n}`} className="text-sm">
                      {label}
                    </label>
                    <Input
                      id={`times_${n}`}
                      name={`times_${n}`}
                      placeholder="z. B. 10:00, 13:00, 17:00"
                      defaultValue={sendTimes
                        .filter((s) => s.weekday === Number(n))
                        .map((s) => s.time)
                        .join(", ")}
                    />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 self-start">
                <Field
                  label="Dauer einer Sendezeit (Min.)"
                  htmlFor="batchWindowMinutes"
                  hint="Danach wartet der Rest bis zur nächsten."
                >
                  <Input
                    id="batchWindowMinutes"
                    name="batchWindowMinutes"
                    type="number"
                    min={5}
                    defaultValue={settings.batchWindowMinutes}
                  />
                </Field>
                <Field label="Max. pro Sendezeit" htmlFor="maxPerBatch">
                  <Input
                    id="maxPerBatch"
                    name="maxPerBatch"
                    type="number"
                    min={1}
                    defaultValue={settings.maxPerBatch}
                  />
                </Field>
                <Field
                  label="Abstand min. (Sek.)"
                  htmlFor="minGapSeconds"
                  hint="Zufälliger Abstand zwischen zwei Nachrichten."
                >
                  <Input
                    id="minGapSeconds"
                    name="minGapSeconds"
                    type="number"
                    min={5}
                    defaultValue={settings.minGapSeconds}
                  />
                </Field>
                <Field label="Abstand max. (Sek.)" htmlFor="maxGapSeconds">
                  <Input
                    id="maxGapSeconds"
                    name="maxGapSeconds"
                    type="number"
                    min={5}
                    defaultValue={settings.maxGapSeconds}
                  />
                </Field>
                <Field
                  label="Max. pro Tag"
                  htmlFor="maxPerDay"
                  hint="Alle Nachrichten inkl. Erinnerungen."
                >
                  <Input
                    id="maxPerDay"
                    name="maxPerDay"
                    type="number"
                    min={1}
                    defaultValue={settings.maxPerDay}
                  />
                </Field>
                <Field
                  label="„Keine Antwort“ nach (Std.)"
                  htmlFor="noResponseAfterHours"
                  hint="Nach dem letzten Nachfassen."
                >
                  <Input
                    id="noResponseAfterHours"
                    name="noResponseAfterHours"
                    type="number"
                    min={1}
                    defaultValue={settings.noResponseAfterHours}
                  />
                </Field>
                <div className="col-span-2 rounded-lg bg-muted/60 p-3">
                  <p className="mb-2 text-sm font-medium">Aufwärmphase für eine neue Nummer</p>
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Start" htmlFor="warmupStartDate" hint="leer = aus">
                      <Input
                        id="warmupStartDate"
                        name="warmupStartDate"
                        type="date"
                        defaultValue={settings.warmupStartDate?.toISOString().slice(0, 10) ?? ""}
                      />
                    </Field>
                    <Field label="Pro Tag anfangs" htmlFor="warmupStartPerDay">
                      <Input
                        id="warmupStartPerDay"
                        name="warmupStartPerDay"
                        type="number"
                        min={1}
                        defaultValue={settings.warmupStartPerDay}
                      />
                    </Field>
                    <Field label="+ pro Tag" htmlFor="warmupIncreasePerDay">
                      <Input
                        id="warmupIncreasePerDay"
                        name="warmupIncreasePerDay"
                        type="number"
                        min={0}
                        defaultValue={settings.warmupIncreasePerDay}
                      />
                    </Field>
                  </div>
                </div>
              </div>
            </div>
            <Button type="submit">Speichern</Button>
          </ActionForm>
        </Card>
      </Section>
    </>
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
      <div className="grid gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}
