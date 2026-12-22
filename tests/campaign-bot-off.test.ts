import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { PushPayload, PushSender } from "@/lib/push";
import { botNotAllowedReason, setBotEnabled } from "@/lib/bot/state";
import {
  CAMPAIGN_BOT_OFF_REASON,
  GLOBAL_BOT_OFF_REASON,
  processWhatsAppWebhook,
} from "@/lib/whatsapp/webhook";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-12-21T10:00:00Z");

class FakePush implements PushSender {
  readonly configured = true;
  sent: Array<{ endpoint: string; payload: PushPayload }> = [];
  async send(sub: { endpoint: string }, payload: PushPayload) {
    this.sent.push({ endpoint: sub.endpoint, payload });
    return { gone: false };
  }
}

const inbound = (id: string, text: string) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: {
            messages: [
              {
                id,
                from: "4915112345678",
                timestamp: String(Math.floor(NOW.getTime() / 1000)),
                type: "text",
                text: { body: text },
              },
            ],
          },
        },
      ],
    },
  ],
});

async function user(name: string, role: "ADMIN" | "TATTOOER") {
  const u = await prisma.user.create({
    data: {
      name,
      email: `${name.toLowerCase()}@example.com`,
      role,
      pushSubscriptions: { create: { endpoint: `https://push/${name}`, p256dh: "k", auth: "a" } },
      ...(role === "TATTOOER" ? { tattooerProfile: { create: {} } } : {}),
    },
    include: { tattooerProfile: true },
  });
  return u;
}

function lead() {
  return prisma.lead.create({
    data: {
      source: "META_LEAD_AD",
      name: "Lena",
      phoneE164: "+4915112345678",
      phoneValid: true,
      whatsappConsent: true,
      status: "CONTACTED",
      campaignId: "gewinnspiel",
    },
  });
}

describe("bot switched off for a campaign or studio-wide (21./22.12.2026)", () => {
  beforeEach(() => resetDatabase(prisma));

  it("hands the first customer reply straight over to the team, without the bot", async () => {
    await prisma.campaign.update({ where: { id: "gewinnspiel" }, data: { botEnabled: false } });
    await user("Admin", "ADMIN");
    const l = await lead();
    const push = new FakePush();
    await processWhatsAppWebhook(prisma, inbound("wamid.1", "Hi, ich hab Interesse"), NOW, {
      push,
    });
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: l.id } });
    expect(after.botEnabled).toBe(false);
    expect(after.botDisabledReason).toBe("BOT_HANDOVER");
    expect(after.botHandoverNote).toBe(CAMPAIGN_BOT_OFF_REASON);
    expect(await prisma.botDelivery.count({ where: { event: "message.received" } })).toBe(0);
    expect(push.sent).toHaveLength(1);
    expect(push.sent[0].payload.url).toBe(`/leads/${l.id}?tab=kontakt#chat`);
    // Nobody can switch the bot back on in that chat
    expect(await botNotAllowedReason(prisma, l.id)).toBe("CAMPAIGN_BOT_OFF");
    expect(await setBotEnabled(prisma, l.id, true)).toBe(false);
  });

  it("hands over the same way when the bot is off studio-wide (master switch)", async () => {
    await prisma.messagingSettings.upsert({
      where: { id: 1 },
      update: { botGloballyEnabled: false },
      create: { id: 1, botGloballyEnabled: false },
    });
    await user("Admin", "ADMIN");
    const l = await lead();
    const push = new FakePush();
    await processWhatsAppWebhook(prisma, inbound("wamid.1", "Hallo"), NOW, { push });
    const after = await prisma.lead.findUniqueOrThrow({ where: { id: l.id } });
    expect(after.botDisabledReason).toBe("BOT_HANDOVER");
    expect(after.botHandoverNote).toBe(GLOBAL_BOT_OFF_REASON);
    expect(push.sent).toHaveLength(1);
    expect(await prisma.botDelivery.count({ where: { event: "message.received" } })).toBe(0);
  });

  it("forwards replies to the bot while the campaign bot is on", async () => {
    const l = await lead();
    await processWhatsAppWebhook(prisma, inbound("wamid.1", "Hi"), NOW, {});
    expect(
      await prisma.botDelivery.count({ where: { leadId: l.id, event: "message.received" } }),
    ).toBe(1);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: l.id } })).botEnabled).toBe(true);
  });
});
