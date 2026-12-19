import "server-only";
import { botNotAllowedReason } from "@/lib/bot/state";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getLeadForUser } from "@/lib/leads/queries";
import { reconnectTemplates } from "@/lib/whatsapp/reconnect";
import { renderTemplate } from "@/lib/whatsapp/template-text";

/** Everything the chat panel needs for one contact (null: not found or no access). */
export async function loadChatPanel(user: CurrentUser, leadId: string) {
  const lead = await getLeadForUser(user, leadId);
  if (!lead) return null;
  // Opening the chat counts as read ("Neue Nachricht")
  if (lead.manualUnreadAt)
    await prisma.lead.update({ where: { id: lead.id }, data: { manualUnreadAt: null } });
  const [messaging, app, templates] = await Promise.all([
    prisma.messagingSettings.findUnique({
      where: { id: 1 },
      select: { pausedAt: true, botGloballyEnabled: true },
    }),
    prisma.appSettings.findUnique({ where: { id: 1 }, select: { studioName: true } }),
    reconnectTemplates(prisma),
  ]);
  const values = {
    Vorname: lead.name.trim().split(/\s+/)[0] || lead.name,
    Name: lead.name,
    Studio: app?.studioName || "unser Studio",
  };
  return {
    lead,
    props: {
      leadId: lead.id,
      hasPhone: Boolean(lead.phoneE164 && lead.phoneValid),
      sendingPaused: Boolean(messaging?.pausedAt),
      bot: {
        enabled: lead.botEnabled,
        globallyEnabled: messaging?.botGloballyEnabled ?? true,
        disabledAt: lead.botDisabledAt,
        disabledReason: lead.botDisabledReason,
        handoverNote: lead.botHandoverNote,
        disabledBy: lead.botDisabledBy?.name ?? null,
        notAllowed: await botNotAllowedReason(prisma, lead.id),
      },
      messages: lead.messages,
      planned: lead.outboundMessages,
      optOut: lead.whatsappOptOut,
      consent: lead.whatsappConsent,
      lastInboundAt: lead.lastInboundAt,
      reconnect: templates.map((t) => ({
        id: t.id,
        name: t.name,
        preview: renderTemplate(t.approvedText ?? "", values),
      })),
    },
  };
}
