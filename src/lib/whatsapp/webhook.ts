/**
 * Processing of WhatsApp Cloud API webhooks: inbound messages, delivery
 * statuses, template reviews and quality/account signals. Idempotent.
 */
import { queueFirstReplyVoiceMemo } from "./voice";
import { notifyManualMessage } from "../leads/manual-messages";
import type { PushSender } from "../push";
import { statusAfterOptOut } from "../leads/opt-out";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { handOverChat } from "../bot/handover";
import {
  appointmentChangeAllowed,
  botNotAllowedReason,
  enqueueBotEvent,
  isBotGloballyEnabled,
} from "../bot/state";

import { classifyError } from "./client";
import { cancelQueued, isOptOut, pauseSending, waitingForIntroMessages } from "./messaging";

export const CAMPAIGN_BOT_OFF_REASON =
  "Kunde hat geantwortet – der Bot ist in dieser Kampagne aus, bitte selbst antworten.";
export const GLOBAL_BOT_OFF_REASON =
  "Kunde hat geantwortet – der Bot ist gerade ausgeschaltet, bitte selbst antworten.";

export const WHATSAPP_PROVIDER = "whatsapp";

interface WaMessage {
  id: string;
  from: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { id?: string; caption?: string; mime_type?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  document?: { id?: string; caption?: string; filename?: string; mime_type?: string };
}

interface WaStatus {
  id: string;
  status: "sent" | "delivered" | "read" | "failed" | string;
  timestamp?: string;
  errors?: Array<{
    code?: number;
    title?: string;
    message?: string;
    error_data?: { details?: string };
  }>;
}

interface WaChange {
  field?: string;
  value?: {
    messages?: WaMessage[];
    statuses?: WaStatus[];
    contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
    event?: string;
    message_template_id?: number | string;
    message_template_name?: string;
    reason?: string | null;
    current_limit?: string;
    [key: string]: unknown;
  };
}

export interface WaWebhookPayload {
  object?: string;
  entry?: Array<{ id?: string; changes?: WaChange[] }>;
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

function messageText(m: WaMessage): string {
  if (m.text?.body) return m.text.body;
  if (m.button?.text) return m.button.text;
  if (m.interactive?.button_reply?.title) return m.interactive.button_reply.title;
  if (m.interactive?.list_reply?.title) return m.interactive.list_reply.title;
  if (m.image) return m.image.caption ? `[Bild] ${m.image.caption}` : "[Bild]";
  if (m.document) return `[Dokument] ${m.document.filename ?? ""}`.trim();
  if (m.audio) return "[Sprachnachricht]";
  return `[${m.type ?? "Nachricht"}]`;
}

/** The opening messages (which announce the voice memo) reached the customer, and it is not sent yet. */
async function openingMessagesReached(prisma: PrismaClient, leadId: string, inboundId: string) {
  const inbound = await prisma.message.findUniqueOrThrow({
    where: { id: inboundId },
    select: { sentAt: true },
  });
  // The last opening message (it announces the memo) must have reached the customer
  const lastOpening = await prisma.message.findFirst({
    where: {
      leadId,
      direction: "OUTBOUND",
      sentAt: { lte: inbound.sentAt },
      outbound: { kind: { in: ["FIRST_CONTACT", "INTRO_MESSAGE"] } },
    },
    orderBy: { sentAt: "desc" },
    select: { status: true },
  });
  if (!lastOpening || lastOpening.status === "failed") return false;
  // Already sent (automatically or by the team): not twice
  const memoSent = await prisma.message.count({
    where: { leadId, direction: "OUTBOUND", voiceMemoId: { not: null } },
  });
  return memoSent === 0;
}

async function handleInbound(prisma: PrismaClient, m: WaMessage, now: Date, push?: PushSender) {
  const e164 = `+${m.from.replace(/^\+/, "")}`;
  const lead = await prisma.lead.findFirst({
    where: { phoneE164: e164 },
    orderBy: { createdAt: "desc" },
  });
  if (!lead) {
    // Unknown sender: keep it for review instead of dropping it.
    await prisma.webhookEvent.createMany({
      data: [
        {
          provider: "whatsapp_unknown_sender",
          externalId: m.id,
          payload: m as unknown as Prisma.InputJsonValue,
          status: "PROCESSED",
        },
      ],
      skipDuplicates: true,
    });
    return "unknown";
  }
  const sentAt = m.timestamp ? new Date(Number(m.timestamp) * 1000) : now;
  const body = messageText(m);
  let messageId: string;
  try {
    messageId = (
      await prisma.message.create({
        data: {
          leadId: lead.id,
          direction: "INBOUND",
          waMessageId: m.id,
          body,
          status: "received",
          payload: m as unknown as Prisma.InputJsonValue,
          // Audio is downloaded by the worker for playback in the chat
          ...(m.audio?.id ? { audioWaMediaId: m.audio.id, audioStatus: "PENDING" } : {}),
          sentAt,
        },
      })
    ).id;
  } catch (err) {
    if (isUniqueViolation(err)) return "duplicate";
    throw err;
  }

  const optOut = isOptOut(m.text?.body);
  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      lastInboundAt: sentAt,
      ...(optOut ? { whatsappOptOut: true } : {}),
      ...(optOut && statusAfterOptOut(lead.status)
        ? { status: "OPTED_OUT", statusChangedAt: now }
        : !optOut && ["NEW", "CONTACTED", "NO_RESPONSE"].includes(lead.status)
          ? { status: "IN_CHAT", statusChangedAt: now }
          : {}),
    },
  });
  // A reply stops the follow-up sequence; an opt-out stops everything.
  await cancelQueued(
    prisma,
    lead.id,
    optOut
      ? ["FIRST_CONTACT", "INTRO_MESSAGE", "FOLLOW_UP", "REMINDER", "AFTER_CONSULTATION"]
      : ["FIRST_CONTACT", "FOLLOW_UP"],
  );

  // Handled by hand: show the message once in the app and push it to the team
  await notifyManualMessage(prisma, lead, body, now, push);

  // First reply after the LAST opening message: the configured voice memo follows (worker,
  // before the bot; once per contact). A reply while further opening messages are still to
  // come (e.g. a reaction to the first contact) does not count – the later opening message
  // announces the memo. A late reply (e.g. to the follow-up) still gets it, as long as the
  // announcing opening message was delivered – otherwise the customer never heard of it.
  if (
    !optOut &&
    !lead.whatsappOptOut &&
    !(await waitingForIntroMessages(prisma, lead.id, now)) &&
    (await openingMessagesReached(prisma, lead.id, messageId))
  )
    await queueFirstReplyVoiceMemo(prisma, lead.id);

  // Images/documents (e.g. reference pictures) are downloaded by the worker.
  const media = m.image ?? m.document;
  const attachmentIds: string[] = [];
  if (media?.id) {
    // Reference images belong to the customer's next consultation (if one is booked)
    const upcoming = await prisma.consultation.findFirst({
      where: { leadId: lead.id, status: "SCHEDULED", walkIn: false, endsAt: { gt: now } },
      orderBy: { startsAt: "asc" },
      select: { id: true },
    });
    const created = await prisma.leadAttachment.upsert({
      where: { waMediaId: media.id },
      update: {},
      create: {
        leadId: lead.id,
        messageId,
        waMediaId: media.id,
        mimeType: media.mime_type ?? null,
        fileName: m.document?.filename ?? null,
        caption: media.caption ?? null,
        consultationId: upcoming?.id ?? null,
      },
    });
    attachmentIds.push(created.id);
  }

  // Bot switched off for the whole campaign or studio-wide (master switch): the first reply
  // goes straight to the team (handover with push); later messages arrive as "handled by
  // hand" messages (decisions of 21./22.12.2026).
  const eligible = lead.botEnabled && !lead.whatsappOptOut && !optOut;
  const notAllowed = eligible ? await botNotAllowedReason(prisma, lead.id) : null;
  const globally = await isBotGloballyEnabled(prisma);
  if (eligible && notAllowed === "CAMPAIGN_BOT_OFF") {
    await handOverChat({ prisma, push }, lead.id, CAMPAIGN_BOT_OFF_REASON, now);
  } else if (eligible && !notAllowed && !globally) {
    await handOverChat({ prisma, push }, lead.id, GLOBAL_BOT_OFF_REASON, now);
  }
  // Forward to the chatbot only while it is active in this chat – or, after a booking, so it
  // can handle a request to cancel or move the appointment (decision of 27.12.2026)
  else if (
    (eligible && !notAllowed && globally) ||
    (!optOut && (await appointmentChangeAllowed(prisma, lead.id, now)))
  ) {
    await enqueueBotEvent(prisma, "message.received", lead.id, {
      leadId: lead.id,
      message: {
        id: messageId,
        type: m.type ?? "text",
        text: body,
        attachmentIds,
        sentAt: sentAt.toISOString(),
      },
    });
  }
  return optOut ? "opt-out" : "stored";
}

async function handleStatus(prisma: PrismaClient, s: WaStatus, now: Date) {
  const message = await prisma.message.findUnique({ where: { waMessageId: s.id } });
  if (!message) return;
  const rank = STATUS_RANK[s.status] ?? 0;
  if (rank > (STATUS_RANK[message.status ?? ""] ?? 0)) {
    const code = s.errors?.[0]?.code ?? null;
    const e = s.errors?.[0];
    // Meta's own words, e.g. why a media file could not be delivered
    const detail = e
      ? [e.title ?? e.message, e.error_data?.details]
          .filter((x, i, all) => x && all.indexOf(x) === i)
          .join(" – ")
          .slice(0, 500) || null
      : null;
    await prisma.message.update({
      where: { id: message.id },
      data: { status: s.status, errorCode: code, errorDetail: detail },
    });
    if (s.status === "failed") {
      if (message.outboundId) {
        await prisma.outboundMessage.update({
          where: { id: message.outboundId },
          data: {
            status: "FAILED",
            lastError: `${code ?? ""} ${s.errors?.[0]?.title ?? ""}`.trim(),
          },
        });
      }
      if (classifyError(code) === "PAUSE") {
        await pauseSending(
          prisma,
          `Zustellfehler ${code}: ${s.errors?.[0]?.title ?? "unbekannt"}`,
          now,
        );
      }
    }
  }
}

async function handleTemplateStatus(prisma: PrismaClient, v: NonNullable<WaChange["value"]>) {
  const metaId = v.message_template_id ? String(v.message_template_id) : null;
  const template = metaId
    ? await prisma.whatsAppTemplate.findFirst({ where: { metaTemplateId: metaId } })
    : null;
  if (!template) return;
  const event = String(v.event ?? "").toUpperCase();
  if (event === "APPROVED") {
    await prisma.whatsAppTemplate.update({
      where: { id: template.id },
      data: {
        status: "APPROVED",
        approvedText: template.submittedText ?? template.bodyText,
        approvedName: template.submittedName ?? template.name,
        approvedAt: new Date(),
        rejectedReason: null,
      },
    });
  } else if (event === "REJECTED") {
    await prisma.whatsAppTemplate.update({
      where: { id: template.id },
      data: {
        status: template.approvedText ? "APPROVED" : "REJECTED",
        rejectedReason: v.reason ?? "abgelehnt",
      },
    });
  } else if (["PAUSED", "DISABLED", "FLAGGED"].includes(event)) {
    await prisma.whatsAppTemplate.update({
      where: { id: template.id },
      data: { status: "PAUSED", rejectedReason: v.reason ?? event },
    });
  }
}

async function handleQuality(prisma: PrismaClient, v: NonNullable<WaChange["value"]>, now: Date) {
  const event = String(v.event ?? "").toUpperCase();
  if (["FLAGGED", "DOWNGRADE"].includes(event)) {
    await pauseSending(
      prisma,
      `Meta meldet sinkende Qualität der Nummer (${event}${v.current_limit ? `, Limit ${v.current_limit}` : ""}). Bitte Texte und Abstände prüfen.`,
      now,
    );
  }
}

async function handleAccount(prisma: PrismaClient, v: NonNullable<WaChange["value"]>, now: Date) {
  const event = String(v.event ?? "").toUpperCase();
  if (/VIOLATION|DISABLED|BANNED|RESTRICT/.test(event)) {
    await pauseSending(prisma, `Meta meldet ein Problem mit dem WhatsApp-Konto (${event}).`, now);
  }
}

/** Processes one webhook delivery. Safe to call repeatedly with the same payload. */
export async function processWhatsAppWebhook(
  prisma: PrismaClient,
  payload: WaWebhookPayload,
  now = new Date(),
  opts: { push?: PushSender } = {},
) {
  const results: string[] = [];
  if (payload?.object !== "whatsapp_business_account") return results;
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (!v) continue;
      if (change.field === "messages") {
        for (const m of v.messages ?? [])
          results.push(await handleInbound(prisma, m, now, opts.push));
        for (const s of v.statuses ?? []) {
          await handleStatus(prisma, s, now);
          results.push(`status:${s.status}`);
        }
        continue;
      }
      // Other events: deduplicate by content hash.
      const externalId = createHash("sha256").update(JSON.stringify(change)).digest("hex");
      const stored = await prisma.webhookEvent.createMany({
        data: [
          {
            provider: WHATSAPP_PROVIDER,
            externalId,
            payload: change as unknown as Prisma.InputJsonValue,
            status: "PROCESSED",
            processedAt: now,
          },
        ],
        skipDuplicates: true,
      });
      if (!stored.count) {
        results.push("duplicate");
        continue;
      }
      if (change.field === "message_template_status_update") await handleTemplateStatus(prisma, v);
      else if (change.field === "phone_number_quality_update") await handleQuality(prisma, v, now);
      else if (change.field === "account_update") await handleAccount(prisma, v, now);
      results.push(change.field ?? "unknown");
    }
  }
  return results;
}
