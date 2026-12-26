import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import {
  consentLinkFor,
  consentForToken,
  saveConsentForm,
  submitConsent,
} from "@/lib/consent/records";
import { sendConsentLink } from "@/lib/consent/send";
import { MockWhatsAppClient } from "@/lib/whatsapp/client";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const now = new Date("2026-12-26T12:00:00Z");
const sig = "data:image/png;base64,iVBORw0KGgo=";

beforeEach(() => resetDatabase(prisma));
afterAll(() => prisma.$disconnect());

async function setup(lastInboundAt: Date | null) {
  const user = await prisma.user.create({
    data: {
      name: "Kim Novak",
      email: "kim@example.com",
      role: "TATTOOER",
      tattooerProfile: { create: {} },
    },
    include: { tattooerProfile: true },
  });
  const lead = await prisma.lead.create({
    data: {
      source: "MANUAL",
      name: "Lena Berg",
      phoneRaw: "015123456789",
      phoneE164: "+4915123456789",
      phoneValid: true,
      lastInboundAt,
    },
  });
  const c = await prisma.consultation.create({
    data: {
      leadId: lead.id,
      tattooerId: user.tattooerProfile!.id,
      startsAt: new Date("2026-12-20T10:00:00Z"),
      endsAt: new Date("2026-12-20T10:30:00Z"),
      status: "HELD",
      tattooBooked: true,
    },
  });
  const booking = await prisma.tattooBooking.create({
    data: { consultationId: c.id, date: new Date("2027-01-10T00:00:00Z") },
  });
  return { user: user as unknown as CurrentUser, booking, lead };
}

describe("online consent form", () => {
  it("creates one link per appointment and stores the first submission only", async () => {
    const { user, booking } = await setup(null);
    const token = await consentLinkFor(prisma, user, booking.id);
    expect(await consentLinkFor(prisma, user, booking.id)).toBe(token);
    const page = await consentForToken(prisma, token);
    expect(page).toMatchObject({ submitted: false, customerName: "Lena Berg" });

    const answers = {
      name: "Lena Berg",
      address: "Hauptstr. 1",
      birthdate: "1995-04-12",
      health: "no",
      signature: sig,
    };
    expect(await submitConsent(prisma, token, { ...answers, signature: "" })).toMatchObject({
      ok: false,
    });
    expect(await submitConsent(prisma, token, answers, { now })).toEqual({ ok: true });
    expect(await submitConsent(prisma, token, answers)).toMatchObject({ ok: false });
    const rec = await prisma.consentRecord.findFirstOrThrow();
    expect(rec).toMatchObject({ signature: sig, submittedAt: now });
    expect(rec.answers).toMatchObject({ birthdate: "1995-04-12", health: "no" });
    // A new link after submission is a new record
    expect(await consentLinkFor(prisma, user, booking.id)).not.toBe(token);
  });

  it("refuses other tattooers", async () => {
    const { booking } = await setup(null);
    const other = {
      id: "x",
      role: "TATTOOER",
      tattooerProfile: { id: "other" },
    } as unknown as CurrentUser;
    await expect(consentLinkFor(prisma, other, booking.id)).rejects.toThrow("nicht dein Termin");
  });

  it("sends the studio's text inside the 24-hour window, else needs a template", async () => {
    const open = await setup(new Date(now.getTime() - 3600_000));
    await saveConsentForm(prisma, {
      title: "Erklärung",
      fields: [{ id: "n", type: "input", label: "Name", required: true }],
      messageText: "Hi {{Vorname}}, hier: {{Link}}",
    });
    const wa = new MockWhatsAppClient();
    expect(
      await sendConsentLink(
        { prisma, whatsapp: wa, now: () => now, appUrl: "https://app.test" },
        open.user,
        open.booking.id,
      ),
    ).toEqual({ via: "text" });
    expect(wa.sent[0].body).toMatch(/^Hi Lena, hier: https:\/\/app\.test\/sign\/[\w-]+$/);
    expect(await prisma.message.count({ where: { leadId: open.lead.id } })).toBe(1);

    await prisma.lead.update({ where: { id: open.lead.id }, data: { lastInboundAt: null } });
    await expect(
      sendConsentLink({ prisma, whatsapp: wa, now: () => now }, open.user, open.booking.id),
    ).rejects.toThrow("Vorlage");
  });
});
