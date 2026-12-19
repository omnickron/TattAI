import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { leadScope } from "@/lib/auth/scope";
import { openHandoverWhere } from "@/lib/bot/handover";
import { processWebhookEvent, recordLeadgenEvents } from "@/lib/leads/meta-ingest";
import { MockLeadFetcher } from "@/lib/meta/graph";
import type { MetaLeadFetcher, MetaWebhookPayload } from "@/lib/meta/types";
import type { PushPayload, PushSender } from "@/lib/push";
import { planMessages } from "@/lib/whatsapp/messaging";
import type { WhatsAppClient } from "@/lib/whatsapp/client";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const PHONE = "+49 151 23456789";
const NOW = new Date("2026-12-14T09:00:00Z");

class FakePush implements PushSender {
  readonly configured = true;
  sent: Array<{ endpoint: string; payload: PushPayload }> = [];
  async send(sub: { endpoint: string }, payload: PushPayload) {
    this.sent.push({ endpoint: sub.endpoint, payload });
    return { gone: false };
  }
}

const noWhatsApp = {} as WhatsAppClient;

/** Every inquiry comes from the same phone number. */
const samePhone: MetaLeadFetcher = {
  fetchLead: async (id) => {
    const data = await new MockLeadFetcher().fetchLead(id);
    return {
      ...data,
      field_data: (data.field_data ?? []).map((f) =>
        f.name === "phone_number" ? { ...f, values: [PHONE] } : f,
      ),
    };
  },
};

function payload(id: string): MetaWebhookPayload {
  return {
    object: "page",
    entry: [
      {
        id: "page-1",
        time: 1767225600,
        changes: [{ field: "leadgen", value: { leadgen_id: id, page_id: "page-1", form_id: "f" } }],
      },
    ],
  };
}

let push: FakePush;
async function ingest(id: string) {
  const { newEventIds } = await recordLeadgenEvents(prisma, payload(id));
  for (const e of newEventIds)
    await processWebhookEvent(
      { prisma, fetcher: samePhone, defaultCountry: "DE", now: () => NOW, push },
      e,
    );
  return prisma.lead.findUniqueOrThrow({ where: { metaLeadId: id } });
}

async function tattooer(name: string) {
  const u = await prisma.user.create({
    data: {
      name,
      email: `${name}@example.com`,
      role: "TATTOOER",
      tattooerProfile: { create: {} },
      pushSubscriptions: {
        create: { endpoint: `https://push.test/${name}`, p256dh: "p", auth: "a" },
      },
    },
    include: { tattooerProfile: true },
  });
  return u.tattooerProfile!.id;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  push = new FakePush();
  await prisma.appSettings.create({
    data: { id: 1, consentCheckboxKey: "whatsapp_consent", consentText: "Einwilligung" },
  });
  const t = await prisma.whatsAppTemplate.create({
    data: {
      purpose: "FIRST_CONTACT",
      name: "erstkontakt",
      bodyText: "Hallo {{Vorname}}",
      status: "APPROVED",
      approvedName: "erstkontakt",
      approvedText: "Hallo {{Vorname}}",
    },
  });
  await prisma.campaign.update({
    where: { id: "gewinnspiel" },
    data: { firstContactTemplateId: t.id },
  });
  await prisma.messagingSettings.create({ data: { id: 1, sendingEnabled: true } });
});

afterAll(() => prisma.$disconnect());

describe("inquiries of people already in the system", () => {
  it("a known customer gets nothing automatic; the tattooer is notified and sees it", async () => {
    const kim = await tattooer("kim");
    const first = await ingest("lead-1");
    await prisma.consultation.create({
      data: {
        leadId: first.id,
        tattooerId: kim,
        startsAt: new Date("2026-11-02T10:00:00Z"),
        endsAt: new Date("2026-11-02T10:30:00Z"),
        status: "HELD",
      },
    });

    const second = await ingest("lead-2");
    expect(second.contactId).toBe(first.contactId);
    expect(second).toMatchObject({
      knownCustomerAt: NOW,
      assignedTattooerId: kim,
      botEnabled: false,
      botDisabledReason: "KNOWN_CUSTOMER",
    });
    expect(second.botHandoverNote).toMatch(/Bestandskunde/);
    expect(push.sent.map((p) => p.endpoint)).toEqual(["https://push.test/kim"]);

    // No opening messages for the new inquiry
    await planMessages({ prisma, whatsapp: noWhatsApp, now: () => NOW });
    expect(await prisma.outboundMessage.count({ where: { leadId: second.id } })).toBe(0);

    // Kim sees the inquiry and its handover, another tattooer does not
    const other = await tattooer("alex");
    const sees = async (id: string) =>
      prisma.lead.count({
        where: {
          AND: [
            leadScope({ role: "TATTOOER", tattooerProfile: { id } }),
            openHandoverWhere({ isAdmin: false, tattooerId: id }),
            { id: second.id },
          ],
        },
      });
    expect(await sees(kim)).toBe(1);
    expect(await sees(other)).toBe(0);
  });

  it("without a responsible tattooer the admins are notified", async () => {
    const kim = await tattooer("kim");
    await prisma.user.updateMany({ where: { role: "TATTOOER" }, data: { active: false } });
    await prisma.user.create({
      data: {
        name: "Chefin",
        email: "admin@example.com",
        role: "ADMIN",
        pushSubscriptions: {
          create: { endpoint: "https://push.test/admin", p256dh: "p", auth: "a" },
        },
      },
    });
    const first = await ingest("lead-1");
    await prisma.consultation.create({
      data: {
        leadId: first.id,
        tattooerId: kim,
        startsAt: new Date("2026-11-02T10:00:00Z"),
        endsAt: new Date("2026-11-02T10:30:00Z"),
      },
    });
    const second = await ingest("lead-2");
    expect(second.assignedTattooerId).toBeNull();
    expect(push.sent.map((p) => p.endpoint)).toEqual(["https://push.test/admin"]);
  });

  it("someone who only inquired before (also after STOP) is contacted again, once", async () => {
    const first = await ingest("lead-1");
    await planMessages({ prisma, whatsapp: noWhatsApp, now: () => NOW });
    expect(await prisma.outboundMessage.count({ where: { leadId: first.id } })).toBe(1);
    await prisma.lead.update({
      where: { id: first.id },
      data: { whatsappOptOut: true, status: "OPTED_OUT" },
    });

    const second = await ingest("lead-2");
    expect(second).toMatchObject({ knownCustomerAt: null, botEnabled: true });
    // The older inquiry's pending first contact stops, the new one gets its own
    expect(
      await prisma.outboundMessage.findFirstOrThrow({ where: { leadId: first.id } }),
    ).toMatchObject({ status: "CANCELLED" });
    await planMessages({ prisma, whatsapp: noWhatsApp, now: () => NOW });
    expect(
      await prisma.outboundMessage.count({
        where: { leadId: second.id, kind: "FIRST_CONTACT", status: "QUEUED" },
      }),
    ).toBe(1);
    expect(push.sent).toHaveLength(0);
  });
});
