import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { campaignForForm } from "@/lib/campaigns/campaigns";
import {
  assignForm,
  CampaignError,
  copyCampaign,
  createCampaign,
  setFallbackCampaign,
  updateCampaign,
} from "@/lib/campaigns/manage";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("campaigns", () => {
  it("moves a form to another campaign; new leads from it follow", async () => {
    const winter = await createCampaign(prisma, { name: "  Winter   Flash " });
    expect(winter.name).toBe("Winter Flash");
    expect(winter.isFallback).toBe(false); // "Gewinnspiel" already takes new forms
    expect(await campaignForForm(prisma, "123456789")).toBe("gewinnspiel");
    await assignForm(prisma, { metaFormId: "123456789", campaignId: winter.id, label: "Winter" });
    expect(await campaignForForm(prisma, "123456789")).toBe(winter.id);
    const form = await prisma.campaignForm.findUnique({ where: { metaFormId: "123456789" } });
    expect(form).toMatchObject({ autoAssigned: false, label: "Winter" });
  });

  it("checks new form ids and protects the system campaign", async () => {
    const winter = await createCampaign(prisma, { name: "Winter" });
    await expect(
      assignForm(prisma, { metaFormId: "abc", campaignId: winter.id }),
    ).rejects.toBeInstanceOf(CampaignError);
    await expect(
      assignForm(prisma, { metaFormId: "123456", campaignId: "direct" }),
    ).rejects.toBeInstanceOf(CampaignError);
    await expect(
      updateCampaign(prisma, "direct", { name: "X", status: "ACTIVE" }),
    ).rejects.toBeInstanceOf(CampaignError);
  });

  it("has exactly one campaign for new forms, which cannot be ended", async () => {
    const winter = await createCampaign(prisma, { name: "Winter" });
    await expect(
      updateCampaign(prisma, "gewinnspiel", { name: "Gewinnspiel", status: "ARCHIVED" }),
    ).rejects.toBeInstanceOf(CampaignError);
    await setFallbackCampaign(prisma, winter.id);
    const fallbacks = await prisma.campaign.findMany({ where: { isFallback: true } });
    expect(fallbacks.map((c) => c.id)).toEqual([winter.id]);
    expect(await campaignForForm(prisma, "999999")).toBe(winter.id);
    await updateCampaign(prisma, "gewinnspiel", { name: "Gewinnspiel", status: "ARCHIVED" });
  });

  it("puts contacts without a form into the default campaign", async () => {
    const lead = await prisma.lead.create({ data: { source: "MANUAL", name: "Walk-in" } });
    expect(lead.campaignId).toBe("direct");
  });

  it("copies messages, voice memo, bot notes and fairness, but no forms", async () => {
    const t = await prisma.whatsAppTemplate.create({
      data: { purpose: "FIRST_CONTACT", name: "erst", bodyText: "Hey" },
    });
    const r = await prisma.whatsAppTemplate.create({
      data: { purpose: "REMINDER", name: "erinnerung", bodyText: "Bis morgen" },
    });
    const memo = await prisma.voiceMemo.create({
      data: { name: "Hallo", storagePath: "x.ogg", sizeBytes: 1 },
    });
    const user = await prisma.user.create({
      data: {
        name: "Alex",
        email: "alex@example.com",
        role: "TATTOOER",
        tattooerProfile: { create: {} },
      },
      include: { tattooerProfile: true },
    });
    await prisma.campaign.update({
      where: { id: "gewinnspiel" },
      data: {
        firstContactTemplateId: t.id,
        firstReplyVoiceMemoId: memo.id,
        botNotes: "15 % Gutschein",
        fairnessWindowDays: 14,
        introSteps: { create: { position: 2, templateId: t.id, minDelayMinutes: 30 } },
        reminderRules: { create: { hoursBefore: 24, templateId: r.id } },
        fairnessShares: { create: { tattooerId: user.tattooerProfile!.id, weight: 0 } },
        forms: { create: { metaFormId: "555555" } },
      },
    });
    const copy = await copyCampaign(prisma, "gewinnspiel", { name: "Winter" });
    const full = await prisma.campaign.findUniqueOrThrow({
      where: { id: copy.id },
      include: { introSteps: true, reminderRules: true, fairnessShares: true, forms: true },
    });
    expect(full).toMatchObject({
      name: "Winter",
      status: "ACTIVE",
      isFallback: false,
      firstContactTemplateId: t.id,
      firstReplyVoiceMemoId: memo.id,
      botNotes: "15 % Gutschein",
      fairnessWindowDays: 14,
    });
    expect(full.introSteps).toMatchObject([{ position: 2, minDelayMinutes: 30 }]);
    expect(full.reminderRules).toMatchObject([{ hoursBefore: 24, templateId: r.id }]);
    expect(full.fairnessShares).toMatchObject([{ weight: 0 }]);
    expect(full.forms).toEqual([]);
    await expect(copyCampaign(prisma, "direct", { name: "X" })).rejects.toBeInstanceOf(
      CampaignError,
    );
  });
});
