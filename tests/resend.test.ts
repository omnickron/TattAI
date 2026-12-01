import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { WhatsAppClient } from "@/lib/whatsapp/client";
import { resendFailedMessage } from "@/lib/whatsapp/resend";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

const NOW = new Date("2026-12-01T12:00:00Z");
const texts: string[] = [];
const whatsapp: WhatsAppClient = {
  mock: true,
  sendTemplate: async () => ({ messageId: "t" }),
  sendText: async ({ body }) => {
    texts.push(body);
    return { messageId: `wamid.${texts.length}` };
  },
  submitTemplate: async () => ({ id: "1", status: "APPROVED" }),
  updateTemplate: async () => ({ status: "APPROVED" }),
};
const deps = { prisma, whatsapp, now: () => NOW };

let userId: string;
beforeEach(async () => {
  await resetDatabase(prisma);
  texts.length = 0;
  userId = (
    await prisma.user.create({ data: { name: "Chefin", email: "c@example.com", role: "ADMIN" } })
  ).id;
});

async function lead(lastInboundAt: Date | null) {
  return prisma.lead.create({
    data: {
      source: "MANUAL",
      name: "Lena",
      phoneE164: "+4915112345678",
      phoneValid: true,
      status: "IN_CHAT",
      lastInboundAt,
      botEnabled: false,
    },
  });
}

describe("resending failed messages from the chat", () => {
  it("sends a failed text again inside the window, once", async () => {
    const l = await lead(new Date(NOW.getTime() - 3600_000));
    const failed = await prisma.message.create({
      data: {
        leadId: l.id,
        direction: "OUTBOUND",
        body: "Passt Freitag?",
        status: "failed",
        errorCode: 131000,
      },
    });
    expect(await resendFailedMessage(deps, { messageId: failed.id, userId })).toBe("sent");
    expect(texts).toEqual(["Passt Freitag?"]);
    expect((await prisma.message.findUniqueOrThrow({ where: { id: failed.id } })).resentAt).toEqual(
      NOW,
    );
    expect(await prisma.message.count({ where: { leadId: l.id } })).toBe(2);
    await expect(resendFailedMessage(deps, { messageId: failed.id, userId })).rejects.toThrow(
      /schon erneut/,
    );
  });

  it("explains the closed 24-hour window and leaves the message as it is", async () => {
    const l = await lead(new Date(NOW.getTime() - 30 * 3600_000));
    const failed = await prisma.message.create({
      data: { leadId: l.id, direction: "OUTBOUND", body: "Hallo", status: "failed" },
    });
    await expect(resendFailedMessage(deps, { messageId: failed.id, userId })).rejects.toThrow(
      /24-Stunden-Fenster/,
    );
    expect(
      (await prisma.message.findUniqueOrThrow({ where: { id: failed.id } })).resentAt,
    ).toBeNull();
  });

  it("queues a failed automatic template message again", async () => {
    const l = await lead(null);
    const t = await prisma.whatsAppTemplate.create({
      data: { purpose: "FIRST_CONTACT", name: "erstkontakt", bodyText: "x", status: "APPROVED" },
    });
    const o = await prisma.outboundMessage.create({
      data: {
        leadId: l.id,
        kind: "FIRST_CONTACT",
        templateId: t.id,
        status: "FAILED",
        notBefore: NOW,
        dedupeKey: `first:${l.id}`,
      },
    });
    const failed = await prisma.message.create({
      data: {
        leadId: l.id,
        direction: "OUTBOUND",
        templateName: "erstkontakt",
        status: "failed",
        outboundId: o.id,
      },
    });
    expect(await resendFailedMessage(deps, { messageId: failed.id, userId })).toBe("queued");
    expect((await prisma.outboundMessage.findUniqueOrThrow({ where: { id: o.id } })).status).toBe(
      "QUEUED",
    );
    expect((await prisma.message.findUniqueOrThrow({ where: { id: failed.id } })).resentAt).toEqual(
      NOW,
    );
  });
});
