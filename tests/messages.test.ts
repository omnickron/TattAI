import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { contactIdFor } from "@/lib/contacts/contacts";
import { broadcastRecipients, filterWhere } from "@/lib/messages/groups";
import {
  BroadcastError,
  cancelBroadcast,
  planAutomations,
  queueBroadcast,
} from "@/lib/messages/sending";
import type { SendTemplateInput, WhatsAppClient } from "@/lib/whatsapp/client";
import { dispatchMessages, type MessagingDeps } from "@/lib/whatsapp/messaging";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();

class FakeWhatsApp implements WhatsAppClient {
  readonly mock = true;
  sent: SendTemplateInput[] = [];
  async sendTemplate(input: SendTemplateInput) {
    this.sent.push(input);
    return { messageId: `wamid.${this.sent.length}` };
  }
  async sendText() {
    return { messageId: "wamid.text" };
  }
  async submitTemplate() {
    return { id: "t1", status: "APPROVED" as const };
  }
  async updateTemplate() {
    return { status: "APPROVED" as const };
  }
}

// Monday 14.12.2026, 10:00 Berlin (send time)
const MON_10 = new Date("2026-12-14T09:00:00Z");
const DAY = 24 * 3600_000;
let clock: Date;
let wa: FakeWhatsApp;
let deps: MessagingDeps;
let templateId: string;
let tattooerId: string;
let phoneNo = 0;

async function person(name: string, opts: { sessionAt?: Date; attended?: boolean } = {}) {
  const phone = `+49151000000${String(++phoneNo).padStart(2, "0")}`;
  const contactId = await contactIdFor(prisma, { name, phoneE164: phone });
  const lead = await prisma.lead.create({
    data: {
      source: "META_LEAD_AD",
      name,
      phoneE164: phone,
      phoneValid: true,
      contactId,
      campaignId: "gewinnspiel",
    },
  });
  let sessionId: string | null = null;
  if (opts.sessionAt) {
    const c = await prisma.consultation.create({
      data: {
        leadId: lead.id,
        tattooerId,
        startsAt: new Date(opts.sessionAt.getTime() - 30 * DAY),
        endsAt: new Date(opts.sessionAt.getTime() - 30 * DAY),
        status: "HELD",
        tattooBooked: true,
        tattooBookings: {
          create: {
            date: opts.sessionAt,
            startsAt: opts.sessionAt,
            amountCents: 20000,
            attendance: opts.attended === false ? null : "ATTENDED",
          },
        },
      },
      include: { tattooBookings: true },
    });
    sessionId = c.tattooBookings[0].id;
  }
  return { contactId, leadId: lead.id, sessionId };
}

beforeEach(async () => {
  await resetDatabase(prisma);
  phoneNo = 0;
  clock = MON_10;
  wa = new FakeWhatsApp();
  deps = { prisma, whatsapp: wa, now: () => clock, random: () => 0 };
  const t = await prisma.whatsAppTemplate.create({
    data: {
      purpose: "BROADCAST",
      name: "abgeheilt",
      category: "MARKETING",
      bodyText: "Hallo {{Vorname}}, wie ist dein Tattoo bei {{Tätowierer}} abgeheilt?",
      status: "APPROVED",
      approvedName: "abgeheilt",
      approvedText: "Hallo {{Vorname}}, wie ist dein Tattoo bei {{Tätowierer}} abgeheilt?",
    },
  });
  templateId = t.id;
  const u = await prisma.user.create({
    data: {
      name: "Kim Novak",
      email: "kim@example.com",
      role: "TATTOOER",
      tattooerProfile: { create: {} },
    },
    include: { tattooerProfile: true },
  });
  tattooerId = u.tattooerProfile!.id;
  await prisma.appSettings.create({ data: { id: 1, studioName: "Ink Studio" } });
  await prisma.messagingSettings.create({
    data: {
      id: 1,
      sendingEnabled: true,
      sendTimes: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, time: "10:00" })),
      maxPerBatch: 10,
      maxPerDay: 20,
      minGapSeconds: 0,
      maxGapSeconds: 0,
      firstContactImmediate: false,
    },
  });
});

afterAll(() => prisma.$disconnect());

describe("groups", () => {
  it("finds contacts by filter and only customers as broadcast recipients", async () => {
    const lena = await person("Lena", { sessionAt: new Date("2026-10-01T10:00:00Z") });
    const mia = await person("Mia", { sessionAt: new Date("2026-12-01T10:00:00Z") });
    await person("Tom"); // never had a tattoo session: no customer
    await person("Ben", { sessionAt: new Date("2026-12-20T10:00:00Z"), attended: false });
    await prisma.contact.update({
      where: { id: lena.contactId },
      data: { moreTattoos: "YES", style: "Fineline" },
    });

    const byFilter = (f: Parameters<typeof filterWhere>[0]) =>
      prisma.contact
        .findMany({
          where: filterWhere(f, clock),
          select: { name: true },
          orderBy: { name: "asc" },
        })
        .then((r) => r.map((c) => c.name));
    expect(await byFilter({ customersOnly: true })).toEqual(["Lena", "Mia"]);
    expect(await byFilter({ moreTattoos: ["YES"], style: "fine" })).toEqual(["Lena"]);
    expect(await byFilter({ tattooerId })).toEqual(["Lena", "Mia"]);
    expect(await byFilter({ lastSessionDaysMin: 60 })).toEqual(["Lena"]);

    expect((await broadcastRecipients(prisma, null, clock)).map((c) => c.name)).toEqual([
      "Lena",
      "Mia",
    ]);
    // Manual group: only its members, and only customers among them
    const g = await prisma.contactGroup.create({ data: { name: "VIP" } });
    const tom = await prisma.contact.findFirstOrThrow({ where: { name: "Tom" } });
    await prisma.contactGroupMember.createMany({
      data: [
        { groupId: g.id, contactId: mia.contactId },
        { groupId: g.id, contactId: tom.id },
      ],
    });
    expect((await broadcastRecipients(prisma, g.id, clock)).map((c) => c.name)).toEqual(["Mia"]);

    // Opted out in any inquiry: not reachable
    await prisma.lead.update({ where: { id: mia.leadId }, data: { whatsappOptOut: true } });
    expect((await broadcastRecipients(prisma, g.id, clock)).length).toBe(0);
  });
});

describe("broadcasts", () => {
  it("queues one message per customer, sends at the send time and hands the chat over", async () => {
    const lena = await person("Lena", { sessionAt: new Date("2026-10-01T10:00:00Z") });
    await person("Mia", { sessionAt: new Date("2026-11-01T10:00:00Z") });
    await person("Tom");

    const b = await queueBroadcast(
      prisma,
      { name: "Weihnachten", groupId: null, templateId },
      clock,
    );
    expect(b.recipientCount).toBe(2);
    const r = await dispatchMessages(deps);
    expect(r.sent).toBe(2);
    expect(wa.sent.map((s) => s.parameters)).toEqual([
      ["Lena", "unser Team"],
      ["Mia", "unser Team"],
    ]);
    const chat = await prisma.lead.findUniqueOrThrow({ where: { id: lena.leadId } });
    expect(chat.botEnabled).toBe(false);
    expect(chat.botDisabledReason).toBe("CUSTOMER_MESSAGE");
    const msgs = await prisma.message.findMany({ where: { leadId: lena.leadId } });
    expect(msgs[0].body).toContain("Hallo Lena");
  });

  it("is not limited by the daily or batch limit", async () => {
    await prisma.messagingSettings.update({
      where: { id: 1 },
      data: { maxPerDay: 1, maxPerBatch: 1 },
    });
    for (const n of ["Lena", "Mia", "Ida"])
      await person(n, { sessionAt: new Date("2026-10-01T10:00:00Z") });
    await queueBroadcast(prisma, { name: "Weihnachten", groupId: null, templateId }, clock);
    expect((await dispatchMessages(deps)).sent).toBe(3);
  });

  it("refuses unapproved texts and empty groups, and can be stopped", async () => {
    await expect(
      queueBroadcast(prisma, { name: "x", groupId: null, templateId }, clock),
    ).rejects.toBeInstanceOf(BroadcastError);
    await person("Lena", { sessionAt: new Date("2026-10-01T10:00:00Z") });
    const draft = await prisma.whatsAppTemplate.create({
      data: { purpose: "BROADCAST", name: "entwurf", bodyText: "Hallo" },
    });
    await expect(
      queueBroadcast(prisma, { name: "x", groupId: null, templateId: draft.id }, clock),
    ).rejects.toThrow("genehmigt");

    clock = new Date("2026-12-14T07:00:00Z"); // 08:00, before the send time
    const b = await queueBroadcast(prisma, { name: "x", groupId: null, templateId }, clock);
    await cancelBroadcast(prisma, b.id, clock);
    clock = MON_10;
    expect((await dispatchMessages(deps)).sent).toBe(0);
    expect(await prisma.outboundMessage.count({ where: { status: "CANCELLED" } })).toBe(1);
  });
});

describe("automations", () => {
  it("sends X days after each attended session, once per session", async () => {
    // Session 30 days before the clock; another one too recent; one not attended
    const lena = await person("Lena", {
      sessionAt: new Date(MON_10.getTime() - 30 * DAY - 3600_000),
    });
    await person("Mia", { sessionAt: new Date(MON_10.getTime() - 10 * DAY) });
    await person("Ben", { sessionAt: new Date(MON_10.getTime() - 30 * DAY), attended: false });
    await prisma.automation.create({
      data: { name: "Abgeheilt?", trigger: "AFTER_SESSION", daysAfter: 30, templateId },
    });

    expect(await planAutomations(prisma, clock)).toBe(1);
    expect(await planAutomations(prisma, clock)).toBe(0);
    const r = await dispatchMessages(deps);
    expect(r.sent).toBe(1);
    expect(wa.sent[0].parameters).toEqual(["Lena", "Kim"]);
    const o = await prisma.outboundMessage.findFirstOrThrow({ where: { kind: "AUTOMATION" } });
    expect(o.leadId).toBe(lena.leadId);
  });

  it("does not send old sessions retroactively and respects later sessions", async () => {
    // 60 days ago: far past the 30-day mark (more than a week late)
    await person("Alt", { sessionAt: new Date(MON_10.getTime() - 60 * DAY) });
    const lena = await person("Lena", { sessionAt: new Date(MON_10.getTime() - 90 * DAY) });
    await prisma.automation.create({
      data: {
        name: "Lange nicht gesehen",
        trigger: "SINCE_LAST_SESSION",
        daysAfter: 90,
        templateId,
      },
    });
    // Lena has another session planned: no "long time no see" message
    const c = await prisma.consultation.findFirstOrThrow({ where: { leadId: lena.leadId } });
    const later = await prisma.tattooBooking.create({
      data: { consultationId: c.id, sessionNumber: 2, date: new Date(MON_10.getTime() + 5 * DAY) },
    });
    expect(await planAutomations(prisma, clock)).toBe(0);
    await prisma.tattooBooking.update({ where: { id: later.id }, data: { cancelled: true } });
    expect(await planAutomations(prisma, clock)).toBe(1);
  });

  it("cancels the message when the automation is switched off", async () => {
    clock = new Date("2026-12-14T07:00:00Z");
    await person("Lena", { sessionAt: new Date(clock.getTime() - 30 * DAY) });
    const a = await prisma.automation.create({
      data: { name: "Abgeheilt?", trigger: "AFTER_SESSION", daysAfter: 30, templateId },
    });
    expect(await planAutomations(prisma, clock)).toBe(1);
    await prisma.automation.update({ where: { id: a.id }, data: { active: false } });
    clock = MON_10;
    const r = await dispatchMessages(deps);
    expect(r.sent).toBe(0);
    expect(r.cancelled).toBe(1);
  });
});
