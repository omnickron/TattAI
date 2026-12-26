import { createPrismaClient } from "@/lib/prisma-client";

/** Prisma client for the dedicated test database (never the dev database). */
export function createTestPrisma() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL must be set for integration tests");
  return createPrismaClient(url);
}

export async function resetDatabase(prisma: ReturnType<typeof createTestPrisma>) {
  await prisma.$executeRawUnsafe(`
    TRUNCATE "WebhookEvent", "LeadNote", "Message", "TattooBooking", "Consultation", "Lead",
             "AppSettings", "FairnessShare", "AvailabilityRule",
             "AvailabilityException", "TattooerProfile", "User", "OutboundMessage", "FollowUpStep",
             "ReminderRule", "WhatsAppTemplate", "MessagingSettings", "LeadAttachment", "BotDelivery", "ContentItem", "Invoice", "BotKnowledge", "BillingSettings", "BotTurn", "BotSettings", "PushSubscription", "BotEvalRun", "IntegrationSetting", "IntegrationSettingLog",
             "CalendarEventDeletion", "AfterConsultationRule", "VoiceMemo", "VoiceMemoSend",
             "Campaign", "CampaignForm", "Contact", "ContactPhoto", "ContactGroup",
             "ContactGroupMember", "Broadcast", "Automation", "OrderItem", "OrderFavorite", "ConsentForm"
             RESTART IDENTITY CASCADE
  `);
  // System campaign "Ohne Kampagne" (default of Lead.campaignId) and the fallback campaign
  await prisma.$executeRawUnsafe(`
    INSERT INTO "Campaign" ("id", "name", "kind", "isFallback", "updatedAt")
    VALUES ('direct', 'Ohne Kampagne', 'DIRECT', false, now()),
           ('gewinnspiel', 'Gewinnspiel', 'META', true, now())
  `);
}
