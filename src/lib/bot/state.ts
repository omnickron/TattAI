/**
 * Whether the chatbot may act in a chat. It is switched off per chat when a
 * person replies (takeover) or manually, and globally via the master switch.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

export type BotDisabledReason =
  | "HUMAN_TAKEOVER"
  | "MANUAL"
  | "BOT_HANDOVER"
  | "CUSTOMER_MESSAGE"
  | "BOOKED"
  | "NO_CAMPAIGN"
  | "KNOWN_CUSTOMER"
  | "CAMPAIGN_BOT_OFF";

export const BOT_REASON_LABELS: Record<BotDisabledReason, string> = {
  HUMAN_TAKEOVER: "Chat von einem Menschen übernommen",
  MANUAL: "Auf „manuell betreut“ gestellt",
  BOT_HANDOVER: "Bot hat an einen Menschen übergeben",
  CUSTOMER_MESSAGE: "Broadcast oder Automation an Kunden – Antworten betreut das Team",
  BOOKED: "Termin gebucht – der Bot kümmert sich nur noch um Absagen und Verschiebungen",
  NO_CAMPAIGN: "Ohne Kampagne – der Bot ist nur für Kampagnen-Anfragen da",
  KNOWN_CUSTOMER: "Bestandskunde hat erneut angefragt – bitte selbst klären",
  CAMPAIGN_BOT_OFF: "Bot ist für diese Kampagne ausgeschaltet",
};

/**
 * The bot only ever talks to inquiries from a (Meta) campaign until their first appointment
 * (decision of 19.12.2026). Contacts without a campaign, booked customers and replies to
 * broadcasts/automations (always customers) are never handled by the bot.
 */
export const botAllowedWhere = {
  campaign: { kind: "META", botEnabled: true },
  consultations: { none: {} },
} satisfies Prisma.LeadWhereInput;

export async function isBotAllowed(db: Pick<PrismaClient, "lead">, leadId: string) {
  return (await db.lead.count({ where: { id: leadId, ...botAllowedWhere } })) > 0;
}

/** Why the bot may never act in this chat (null = it may). */
export async function botNotAllowedReason(
  db: Pick<PrismaClient, "lead">,
  leadId: string,
): Promise<BotDisabledReason | null> {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: {
      campaign: { select: { kind: true, botEnabled: true } },
      _count: { select: { consultations: true } },
    },
  });
  if (!lead) return null;
  if (lead.campaign.kind !== "META") return "NO_CAMPAIGN";
  if (lead._count.consultations > 0) return "BOOKED";
  if (!lead.campaign.botEnabled) return "CAMPAIGN_BOT_OFF";
  return null;
}

/** After the bot cancelled an appointment it may arrange a new one for this long. */
export const REBOOK_WINDOW_MS = 3 * 24 * 3600_000;

/**
 * After the first booking the bot only handles requests to cancel or move the appointment
 * (decision of 27.12.2026): while the chat is off only because of the booking (no person took
 * it over), the campaign bot and the master switch are on, and there is an upcoming
 * consultation – or the bot itself cancelled one recently and may book a new one.
 */
export async function appointmentChangeAllowed(
  db: Pick<PrismaClient, "lead" | "messagingSettings">,
  leadId: string,
  now = new Date(),
): Promise<boolean> {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: {
      botDisabledReason: true,
      whatsappOptOut: true,
      botRebookUntil: true,
      campaign: { select: { kind: true, botEnabled: true } },
      consultations: {
        where: { status: "SCHEDULED", walkIn: false, startsAt: { gt: now } },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!lead || lead.botDisabledReason !== "BOOKED" || lead.whatsappOptOut) return false;
  if (lead.campaign.kind !== "META" || !lead.campaign.botEnabled) return false;
  if (!lead.consultations.length && !(lead.botRebookUntil && lead.botRebookUntil > now))
    return false;
  return isBotGloballyEnabled(db);
}

/**
 * The bot just booked the first appointment: the turn that booked it may still finish
 * (save the tattoo idea, send the confirmation). New customer messages never start a turn.
 */
export const BOOKING_FINISH_MS = 10 * 60_000;
export function finishingBooking(
  lead: { botDisabledReason: string | null; botDisabledAt: Date | null; whatsappOptOut: boolean },
  now = new Date(),
) {
  return (
    lead.botDisabledReason === "BOOKED" &&
    !lead.whatsappOptOut &&
    lead.botDisabledAt != null &&
    now.getTime() - lead.botDisabledAt.getTime() < BOOKING_FINISH_MS
  );
}

/** Reasons for which the bot is off because the chat is outside its scope (not a takeover). */
const OUT_OF_SCOPE: readonly string[] = ["BOOKED", "NO_CAMPAIGN", "CUSTOMER_MESSAGE"];

/** A person took the chat over from the bot (shown as "Manuell" in lists). */
export function manuallyHandled(lead: { botEnabled: boolean; botDisabledReason: string | null }) {
  return !lead.botEnabled && !OUT_OF_SCOPE.includes(lead.botDisabledReason ?? "MANUAL");
}

export const manuallyHandledWhere = {
  botEnabled: false,
  OR: [{ botDisabledReason: null }, { botDisabledReason: { notIn: [...OUT_OF_SCOPE] } }],
} satisfies Prisma.LeadWhereInput;

/** Data to switch the bot off for good when the chat leaves the bot's scope. */
export const botOffData = (reason: BotDisabledReason, now: Date) => ({
  botEnabled: false,
  botDisabledAt: now,
  botDisabledReason: reason,
  botDisabledById: null,
});

type Db = Pick<PrismaClient, "lead" | "botDelivery" | "messagingSettings">;

/** Queues an event for the bot webhook (delivered with retries by the worker). */
export async function enqueueBotEvent(
  db: Pick<PrismaClient, "botDelivery">,
  event: string,
  leadId: string | null,
  data: Record<string, unknown>,
) {
  return db.botDelivery.create({
    data: { event, leadId, payload: { event, ...data } as Prisma.InputJsonValue },
  });
}

export async function isBotGloballyEnabled(
  db: Pick<PrismaClient, "messagingSettings">,
): Promise<boolean> {
  const s = await db.messagingSettings.findUnique({
    where: { id: 1 },
    select: { botGloballyEnabled: true },
  });
  return s?.botGloballyEnabled ?? true;
}

/** Bot may act in this chat: master switch on, chat not taken over, no opt-out. */
export function botActiveFor(
  lead: { botEnabled: boolean; whatsappOptOut: boolean },
  globallyEnabled: boolean,
): boolean {
  return globallyEnabled && lead.botEnabled && !lead.whatsappOptOut;
}

/** Switches the bot for one chat on or off and informs the bot. Idempotent. */
export async function setBotEnabled(
  db: Db,
  leadId: string,
  enabled: boolean,
  opts: { userId?: string | null; reason?: BotDisabledReason; now?: Date } = {},
) {
  const now = opts.now ?? new Date();
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, botEnabled: true },
  });
  if (!lead || lead.botEnabled === enabled) return false;
  // Never back on outside the bot's scope (no campaign, already booked)
  if (enabled && !(await isBotAllowed(db, leadId))) return false;
  await db.lead.update({
    where: { id: leadId },
    data: enabled
      ? { botEnabled: true, botDisabledAt: null, botDisabledReason: null, botDisabledById: null }
      : {
          botEnabled: false,
          botDisabledAt: now,
          botDisabledReason: opts.reason ?? "MANUAL",
          botDisabledById: opts.userId ?? null,
        },
  });
  await enqueueBotEvent(db, enabled ? "chat.bot_enabled" : "chat.bot_disabled", leadId, {
    leadId,
    reason: enabled ? null : (opts.reason ?? "MANUAL"),
    at: now.toISOString(),
  });
  return true;
}
