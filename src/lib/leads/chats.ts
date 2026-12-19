/**
 * "Chats": all WhatsApp conversations, the one with the newest message first – like the
 * chat list in WhatsApp. Admins see all, tattooers the customers they have
 * consultations with (same scope as the contact list).
 */
import { manuallyHandledWhere } from "@/lib/bot/state";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { openHandoverWhere } from "../bot/handover";
import { replyWindow } from "../whatsapp/replies";

export const CHATS_PAGE_SIZE = 50;

export const CHAT_FILTERS = {
  alle: "Alle",
  neu: "Neue Nachricht",
  hilfe: "Braucht euch",
  manuell: "Manuell betreut",
  offen: "24 h offen",
} as const;
export type ChatFilter = keyof typeof CHAT_FILTERS;

export function parseChatFilter(value: unknown): ChatFilter {
  return typeof value === "string" && value in CHAT_FILTERS ? (value as ChatFilter) : "alle";
}

function filterWhere(
  filter: ChatFilter,
  scope: { isAdmin: boolean; tattooerId: string | null },
  now: Date,
): Prisma.LeadWhereInput {
  switch (filter) {
    case "neu":
      return { manualUnreadAt: { not: null } };
    case "hilfe":
      return openHandoverWhere(scope);
    case "manuell":
      return manuallyHandledWhere;
    case "offen":
      return { lastInboundAt: { gt: new Date(now.getTime() - 24 * 3600_000) } };
    default:
      return {};
  }
}

export async function listChats(
  prisma: Pick<PrismaClient, "message" | "lead">,
  input: {
    leadScope: Prisma.LeadWhereInput;
    scope: { isAdmin: boolean; tattooerId: string | null };
    filter: ChatFilter;
    q?: string;
    page: number;
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  const leadWhere: Prisma.LeadWhereInput = {
    AND: [
      input.leadScope,
      { isTest: false },
      filterWhere(input.filter, input.scope, now),
      input.q
        ? {
            OR: [
              { name: { contains: input.q, mode: "insensitive" } },
              { phoneE164: { contains: input.q.replace(/\D/g, "").replace(/^0+/, "") || input.q } },
            ],
          }
        : {},
    ],
  };
  // Conversations ordered by their newest message
  const where: Prisma.MessageWhereInput = { lead: leadWhere };
  const [groups, totalGroups] = await Promise.all([
    prisma.message.groupBy({
      by: ["leadId"],
      where,
      _max: { sentAt: true },
      orderBy: { _max: { sentAt: "desc" } },
      skip: (input.page - 1) * CHATS_PAGE_SIZE,
      take: CHATS_PAGE_SIZE,
    }),
    prisma.message.groupBy({ by: ["leadId"], where }),
  ]);
  const ids = groups.map((g) => g.leadId);
  const leads = await prisma.lead.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      status: true,
      botEnabled: true,
      botDisabledReason: true,
      manualUnreadAt: true,
      botHandoverAt: true,
      botHandoverResolvedAt: true,
      whatsappOptOut: true,
      lastInboundAt: true,
      messages: {
        orderBy: { sentAt: "desc" },
        take: 1,
        select: {
          body: true,
          templateName: true,
          direction: true,
          status: true,
          sentAt: true,
          sentByBot: true,
          sentById: true,
          sentBy: { select: { name: true } },
          voiceMemoId: true,
          audioStatus: true,
        },
      },
    },
  });
  const byId = new Map(leads.map((l) => [l.id, l]));
  const chats = ids
    .map((id) => byId.get(id))
    .filter((l): l is NonNullable<typeof l> => Boolean(l))
    .map((l) => ({
      ...l,
      last: l.messages[0] ?? null,
      windowOpen: replyWindow(l.lastInboundAt, now).open,
      handoverOpen: Boolean(l.botHandoverAt && !l.botHandoverResolvedAt),
    }));
  return {
    chats,
    total: totalGroups.length,
    pages: Math.max(1, Math.ceil(totalGroups.length / CHATS_PAGE_SIZE)),
  };
}
