import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { WhatsAppApiError, type WhatsAppClient } from "@/lib/whatsapp/client";
import { reconnectTemplates, sendReconnectTemplate } from "@/lib/whatsapp/reconnect";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-12-02T12:00:00Z");
type Sent = { to: string; name: string; parameters: string[] };
let sent: Sent[];
let fail: number | null;
const whatsapp: WhatsAppClient = {
  mock: true,
  sendTemplate: async (input) => {
    if (fail) throw new WhatsAppApiError("x", fail, 400);
    sent.push({ to: input.to, name: input.name, parameters: input.parameters });
    return { messageId: `wamid.r${sent.length}` };
  },
  sendText: async () => ({ messageId: "t" }),
  submitTemplate: async () => ({ id: "1", status: "APPROVED" }),
  updateTemplate: async () => ({ status: "APPROVED" }),
};
const deps = { prisma, whatsapp, now: () => NOW };

let userId: string;
let leadId: string;
let templateId: string;
beforeEach(async () => {
  await resetDatabase(prisma);
  sent = [];
  fail = null;
  userId = (
    await prisma.user.create({ data: { name: "Nick", email: "n@example.com", role: "ADMIN" } })
  ).id;
  await prisma.appSettings.create({ data: { id: 1, studioName: "Black Rose" } });
  leadId = (
    await prisma.lead.create({
      data: {
        source: "META_LEAD_AD",
        name: "Lena Müller",
        phoneE164: "+4915112345678",
        phoneValid: true,
        whatsappConsent: true,
        status: "IN_CHAT",
        // Window closed long ago
        lastInboundAt: new Date(NOW.getTime() - 5 * 24 * 3600_000),
      },
    })
  ).id;
  const text =
    "Hey {{Vorname}}, hier ist {{Studio}} 👋 Melde dich gern kurz, du wolltest uns ja noch schreiben.";
  templateId = (
    await prisma.whatsAppTemplate.create({
      data: {
        purpose: "FOLLOW_UP",
        name: "wieder_melden",
        bodyText: text,
        status: "APPROVED",
        approvedName: "wieder_melden_v2",
        approvedText: text,
      },
    })
  ).id;
  // Reminders are not offered (they need a consultation)
  await prisma.whatsAppTemplate.create({
    data: {
      purpose: "REMINDER",
      name: "erinnerung",
      bodyText: "Hi {{Vorname}}, bis morgen!",
      status: "APPROVED",
      approvedName: "erinnerung",
      approvedText: "Hi {{Vorname}}, bis morgen!",
    },
  });
  // Not approved yet: not offered
  await prisma.whatsAppTemplate.create({
    data: {
      purpose: "RECONNECT",
      name: "motiv_frage",
      bodyText: "x {{Vorname}} y",
      status: "PENDING",
    },
  });
});

describe("Wieder anschreiben", () => {
  it("offers approved follow-up templates and sends one with the customer's values", async () => {
    expect((await reconnectTemplates(prisma)).map((t) => t.name)).toEqual(["wieder_melden"]);
    const msg = await sendReconnectTemplate(deps, { leadId, templateId, userId });
    expect(sent).toEqual([
      { to: "+4915112345678", name: "wieder_melden_v2", parameters: ["Lena", "Black Rose"] },
    ]);
    expect([msg.body, msg.templateName, msg.sentById]).toEqual([
      "Hey Lena, hier ist Black Rose 👋 Melde dich gern kurz, du wolltest uns ja noch schreiben.",
      "wieder_melden_v2",
      userId,
    ]);
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect([lead.botEnabled, lead.botDisabledReason, lead.lastOutboundAt]).toEqual([
      false,
      "HUMAN_TAKEOVER",
      NOW,
    ]);
  });

  it("refuses after an opt-out and explains Meta errors", async () => {
    fail = 132001;
    await expect(sendReconnectTemplate(deps, { leadId, templateId, userId })).rejects.toThrow(
      /kennt diese Vorlage nicht/,
    );
    expect(await prisma.message.count()).toBe(0);
    await prisma.lead.update({ where: { id: leadId }, data: { whatsappOptOut: true } });
    await expect(sendReconnectTemplate(deps, { leadId, templateId, userId })).rejects.toThrow(
      /Opt-out/,
    );
  });
});
