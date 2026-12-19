import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, CardTitle, cn, Field, Select } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { MESSAGE_STATUS_LABELS, OUTBOUND_KIND_LABELS } from "@/lib/whatsapp/labels";
import { replyWindow } from "@/lib/whatsapp/replies";
import {
  resendMessageAction,
  retryOutboundAction,
  sendReconnectAction,
  sendReplyAction,
} from "./actions";
import { ActionButton } from "../../admin/billing/buttons";
import { ReplyForm } from "./reply-form";
import { BotToggle } from "./bot-toggle";
import { setBotEnabledAction } from "./actions";
import { BOT_REASON_LABELS, type BotDisabledReason } from "@/lib/bot/state";

type ChatMessage = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  body: string | null;
  templateName: string | null;
  status: string | null;
  errorCode: number | null;
  errorDetail?: string | null;
  resentAt?: Date | null;
  sentAt: Date;
  sentBy: { name: string } | null;
  sentByBot: boolean;
  voiceMemoId?: string | null;
  voiceMemo?: { transcript: string | null } | null;
  audioStatus?: string | null;
};

type Planned = {
  id: string;
  kind: keyof typeof OUTBOUND_KIND_LABELS;
  status: "QUEUED" | "SENT" | "FAILED" | "CANCELLED";
  step: number;
  notBefore: Date;
  lastError: string | null;
  template: { name: string } | null;
};

export function ChatSection({
  leadId,
  messages: latestFirst,
  planned,
  optOut,
  consent,
  lastInboundAt,
  reconnect,
  hasPhone,
  sendingPaused,
  bot,
  panel = false,
}: {
  /** Messenger layout (page "Chats"): fills its box, messages scroll, reply area at the bottom */
  panel?: boolean;
  bot: {
    enabled: boolean;
    globallyEnabled: boolean;
    disabledAt: Date | null;
    disabledReason: string | null;
    handoverNote?: string | null;
    disabledBy: string | null;
    /** The bot may never act here (no campaign, already booked) */
    notAllowed?: string | null;
  };
  leadId: string;
  hasPhone: boolean;
  sendingPaused: boolean;
  messages: ChatMessage[];
  planned: Planned[];
  optOut: boolean;
  consent: boolean;
  lastInboundAt: Date | null;
  /** Approved "Wieder anschreiben" templates (text with the customer's values) */
  reconnect: Array<{ id: string; name: string; preview: string }>;
}) {
  const messages = [...latestFirst].reverse();
  const reply = replyWindow(lastInboundAt, new Date());
  const windowOpen = reply.open;
  return (
    <Card
      id="chat"
      className={cn(
        "scroll-mt-24",
        panel && "flex h-full min-h-0 flex-col overflow-hidden p-3 sm:p-4",
      )}
    >
      {!panel && (
        <CardTitle
          action={
            optOut ? (
              <Badge tone="red">Opt-out</Badge>
            ) : !consent ? (
              <Badge tone="amber">ohne Einwilligung</Badge>
            ) : windowOpen ? (
              <Badge tone="green">24-h-Fenster offen</Badge>
            ) : undefined
          }
        >
          Chatverlauf
        </CardTitle>
      )}
      <div
        className={cn(
          "flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2",
          panel ? "mb-2" : "mb-4",
        )}
      >
        {bot.notAllowed ? (
          <span className="text-sm font-medium">Team betreut den Chat</span>
        ) : (
          <BotToggle
            enabled={bot.enabled}
            action={setBotEnabledAction.bind(null, leadId, !bot.enabled)}
          />
        )}
        <p
          className={cn(
            "text-xs text-ink-soft",
            // Messenger view on phones: the switch says enough while the bot answers
            panel && bot.enabled && bot.globallyEnabled && "hidden md:block",
          )}
        >
          {bot.notAllowed
            ? `${BOT_REASON_LABELS[bot.notAllowed as BotDisabledReason]}.`
            : !bot.globallyEnabled
              ? "Der Bot ist für alle Chats ausgeschaltet (WhatsApp-Einstellungen)."
              : bot.enabled
                ? "Der Bot beantwortet Nachrichten in diesem Chat. Einschalten, wenn du den Kunden selbst betreust."
                : `${BOT_REASON_LABELS[(bot.disabledReason ?? "MANUAL") as BotDisabledReason]}${
                    bot.disabledBy ? ` von ${bot.disabledBy}` : ""
                  }${bot.disabledAt ? ` am ${formatDateTime(bot.disabledAt)}` : ""}.`}
          {!bot.enabled && bot.disabledReason === "BOT_HANDOVER" && bot.handoverNote && (
            <span className="block font-medium text-ink">Grund: {bot.handoverNote}</span>
          )}
        </p>
      </div>
      {/* In the panel the newest messages are visible first (column-reverse starts at the end) */}
      <div
        className={cn(panel && "-mx-1 flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-1")}
      >
        {messages.length === 0 ? (
          <p className="text-sm text-ink-soft">Noch keine Nachrichten.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {messages.map((m) => (
              <li
                key={m.id}
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap rounded-lg p-2",
                  m.direction === "INBOUND" ? "mr-auto bg-muted" : "ml-auto bg-ink text-paper",
                  // Not delivered: clearly marked (stays in the chat after a resend, but faded)
                  m.direction === "OUTBOUND" &&
                    m.status === "failed" &&
                    (m.resentAt ? "opacity-50" : "ring-2 ring-red-500"),
                )}
              >
                {m.body ?? `[${m.templateName ?? "Nachricht"}]`}
                {m.voiceMemoId && (
                  <audio
                    controls
                    preload="none"
                    src={`/api/voice-memos/${m.voiceMemoId}`}
                    className="mt-1 h-8 w-full max-w-64"
                  />
                )}
                {m.audioStatus === "STORED" && (
                  <audio
                    controls
                    preload="none"
                    src={`/api/messages/${m.id}/audio`}
                    className="mt-1 h-8 w-full max-w-64"
                  />
                )}
                {m.audioStatus === "PENDING" && (
                  <span className="mt-1 block text-xs opacity-70">
                    Wird geladen – gleich hier abspielbar (Seite neu laden).
                  </span>
                )}
                {m.audioStatus === "FAILED" && (
                  <span className="mt-1 block text-xs text-red-600">
                    Die Sprachnachricht konnte nicht geladen werden.
                  </span>
                )}
                {m.voiceMemo?.transcript && (
                  <span className="mt-1 block text-xs italic opacity-80">
                    „{m.voiceMemo.transcript}“
                  </span>
                )}
                <span className="mt-1 block text-[11px] opacity-70">
                  {formatDateTime(m.sentAt)}
                  {m.direction === "OUTBOUND" &&
                    (m.sentBy ? ` · ${m.sentBy.name}` : m.sentByBot ? " · Bot" : " · automatisch")}
                  {m.direction === "OUTBOUND" && m.templateName && ` · ${m.templateName}`}
                  {m.direction === "OUTBOUND" &&
                    m.status &&
                    ` · ${MESSAGE_STATUS_LABELS[m.status] ?? m.status}`}
                  {m.errorCode && ` (Fehler ${m.errorCode})`}
                  {m.errorDetail && <span className="block">Meta: {m.errorDetail}</span>}
                  {m.resentAt && (
                    <span className="block">Erneut gesendet am {formatDateTime(m.resentAt)}</span>
                  )}
                </span>
                {m.direction === "OUTBOUND" && m.status === "failed" && !m.resentAt && (
                  // The button keeps its own colours on the dark bubble
                  <span className="mt-2 flex justify-end whitespace-normal text-ink">
                    <ActionButton action={resendMessageAction.bind(null, m.id)}>
                      Erneut senden
                    </ActionButton>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={cn("shrink-0 border-t border-line", panel ? "mt-2 pt-2" : "mt-4 pt-3")}>
        {!hasPhone ? (
          <p className="text-sm text-ink-soft">
            Keine gültige WhatsApp-Nummer – Antworten nicht möglich.
          </p>
        ) : optOut ? (
          <p className="text-sm text-ink-soft">
            Der Kunde hat sich abgemeldet (Opt-out). Bitte nicht mehr per WhatsApp schreiben.
          </p>
        ) : windowOpen ? (
          <>
            <p className="mb-2 text-xs text-ink-soft">
              Freie Antworten sind bis {formatDateTime(reply.closesAt)} möglich (24 Stunden nach der
              letzten Nachricht des Kunden).
              {sendingPaused && " Hinweis: Der automatische Versand ist gerade pausiert."}
            </p>
            {bot.enabled && (
              <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">
                Wenn du antwortest, übernimmst du den Chat – der Bot schaltet sich hier ab.
              </p>
            )}
            <ReplyForm action={sendReplyAction.bind(null, leadId)} />
          </>
        ) : (
          <>
            <p className="mb-3 text-sm text-ink-soft">
              {lastInboundAt
                ? `Das 24-Stunden-Fenster ist seit ${formatDateTime(reply.closesAt)} geschlossen.`
                : "Der Kunde hat noch nicht geschrieben."}{" "}
              WhatsApp erlaubt jetzt nur genehmigte Vorlagen. Antwortet der Kunde darauf, kannst du
              wieder frei schreiben.
            </p>
            {reconnect.length > 0 ? (
              <ActionForm action={sendReconnectAction.bind(null, leadId)}>
                <Field label="Wieder anschreiben" htmlFor="reconnect-template">
                  <Select id="reconnect-template" name="templateId" defaultValue={reconnect[0].id}>
                    {reconnect.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}: {t.preview}
                      </option>
                    ))}
                  </Select>
                </Field>
                {bot.enabled && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    Damit übernimmst du den Chat – der Bot schaltet sich hier ab.
                  </p>
                )}
                <Button type="submit">Vorlage senden</Button>
              </ActionForm>
            ) : (
              <p className="text-xs text-ink-soft">
                Noch keine genehmigte Nachfass-Vorlage. Lege unter WhatsApp → Texte eine Vorlage mit
                dem Zweck „Nachfassen“ an und reiche sie bei Meta ein.
              </p>
            )}
          </>
        )}
      </div>

      {planned.length > 0 && (
        <details
          open={!panel}
          className={cn(
            "group shrink-0 border-t border-line",
            panel ? "mt-2 max-h-40 overflow-y-auto pt-2" : "mt-4 pt-3",
          )}
        >
          <summary className="mb-1 cursor-pointer list-none text-xs font-semibold uppercase tracking-wide text-ink-soft [&::-webkit-details-marker]:hidden">
            Automatische Nachrichten ({planned.length})
            {planned.some((p) => p.status === "FAILED") && (
              <span className="ml-2 normal-case text-red-600">fehlgeschlagen</span>
            )}
          </summary>
          <ul className="space-y-1 text-sm">
            {planned.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <Badge tone={p.status === "FAILED" ? "red" : "blue"}>
                  {p.status === "FAILED" ? "fehlgeschlagen" : "geplant"}
                </Badge>
                <span>
                  {OUTBOUND_KIND_LABELS[p.kind]}
                  {(p.kind === "FOLLOW_UP" || p.kind === "INTRO_MESSAGE") && ` ${p.step}`}
                  {p.kind === "REMINDER" && ` (${p.step} h vorher)`}
                  {p.kind === "AFTER_CONSULTATION" && ` (${p.step} h danach)`}
                </span>
                <span className="text-xs text-ink-soft">
                  {p.status === "FAILED"
                    ? p.lastError
                    : `frühestens ${formatDateTime(p.notBefore)}, zur nächsten Sendezeit`}
                </span>
                {p.status === "FAILED" && (
                  <ActionButton action={retryOutboundAction.bind(null, p.id)}>
                    Erneut senden
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
