import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { WhatsAppClient } from "@/lib/whatsapp/client";
import {
  createVoiceMemo,
  parseDuration,
  processVoiceMemoSends,
  sendVoiceMemo,
  VoiceError,
  voiceFilePath,
} from "@/lib/whatsapp/voice";
import { processWhatsAppWebhook } from "@/lib/whatsapp/webhook";
import { botLead } from "@/lib/bot/service";
import { voiceMemoText } from "@/lib/bot/voice-text";
import { processVoiceFallbacks } from "@/lib/whatsapp/voice-fallback";
import type { CalendarClient } from "@/lib/google/calendar";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const dir = mkdtempSync(path.join(tmpdir(), "needl-voice-"));
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await prisma.$disconnect();
});

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

class FakeWhatsApp implements WhatsAppClient {
  readonly mock = true;
  uploads = 0;
  mimeTypes: string[] = [];
  uploaded: Uint8Array[] = [];
  audio: Array<{ to: string; mediaId: string; voice: boolean }> = [];
  async sendTemplate() {
    return { messageId: "t" };
  }
  async sendText() {
    return { messageId: "x" };
  }
  async submitTemplate() {
    return { id: "1", status: "APPROVED" as const };
  }
  async updateTemplate() {
    return { status: "APPROVED" as const };
  }
  async uploadMedia(file: { mimeType: string; data: Uint8Array }) {
    this.mimeTypes.push(file.mimeType);
    this.uploaded.push(file.data);
    this.uploads++;
    return `media-${this.uploads}`;
  }
  async sendAudio(input: { to: string; mediaId: string; voice: boolean }) {
    this.audio.push(input);
    return { messageId: `wamid.audio-${this.audio.length}` };
  }
}

let wa: FakeWhatsApp;
const NOW = new Date("2026-11-21T12:00:00Z");

/** A stored memo without running ffmpeg (file content does not matter here). */
async function memo(name = "Begrüßung") {
  return prisma.voiceMemo.create({
    data: { name, storagePath: "voice/test.ogg", sizeBytes: 3, durationSeconds: 12 },
  });
}

async function lead(overrides: Record<string, unknown> = {}) {
  return prisma.lead.create({
    data: {
      source: "META_LEAD_AD",
      campaignId: "gewinnspiel",
      name: "Lena",
      phoneE164: "+4915112345678",
      phoneValid: true,
      whatsappConsent: true,
      status: "CONTACTED",
      ...overrides,
    },
  });
}

const inbound = (id: string, text: string, at = NOW) => ({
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
                timestamp: String(Math.floor(at.getTime() / 1000)),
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

beforeEach(async () => {
  await resetDatabase(prisma);
  wa = new FakeWhatsApp();
  // The file the tests send: a real ogg/opus note that still carries iPhone (MP4) tags,
  // like recordings converted before the metadata fix
  const { mkdirSync, existsSync: exists } = await import("node:fs");
  mkdirSync(path.join(dir, "voice"), { recursive: true });
  if (!exists(path.join(dir, "voice", "test.ogg"))) {
    const m4a = path.join(dir, "voice", "src.m4a");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-metadata",
      "title=iPhone",
      "-c:a",
      "aac",
      m4a,
    ]);
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      m4a,
      "-ac",
      "1",
      "-c:a",
      "libopus",
      path.join(dir, "voice", "test.ogg"),
    ]);
  }
});

describe("voice memos", () => {
  it.skipIf(!hasFfmpeg)("converts a recording to an ogg/opus voice note", async () => {
    const wav = path.join(dir, "in.wav");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      wav,
    ]);
    const m = await createVoiceMemo(prisma, {
      name: "Hallo",
      data: new Uint8Array(readFileSync(wav)),
      dir,
    });
    const file = voiceFilePath(m.storagePath, dir);
    expect(file.endsWith(".ogg")).toBe(true);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file).subarray(0, 4).toString()).toBe("OggS");
    expect(m.durationSeconds).toBe(2);
    await expect(
      createVoiceMemo(prisma, { name: "kaputt", data: new Uint8Array([1, 2, 3]), dir }),
    ).rejects.toBeInstanceOf(VoiceError);
  });

  it("reads the duration from ffmpeg output", () => {
    expect(parseDuration("  Duration: 00:01:05.40, start: 0")).toBe(65);
    expect(parseDuration("nothing")).toBeNull();
  });

  it("sends only inside the 24-hour window and stores the memo in the chat", async () => {
    const m = await memo();
    const closed = await lead({ lastInboundAt: new Date(NOW.getTime() - 25 * 3600_000) });
    await expect(
      sendVoiceMemo(prisma, wa, { leadId: closed.id, voiceMemoId: m.id, now: NOW, dir }),
    ).rejects.toThrow(/24 Stunden/);

    await prisma.lead.update({
      where: { id: closed.id },
      data: { lastInboundAt: new Date(NOW.getTime() - 3600_000) },
    });
    const msg = await sendVoiceMemo(prisma, wa, {
      leadId: closed.id,
      voiceMemoId: m.id,
      now: NOW,
      dir,
    });
    expect(wa.audio).toEqual([{ to: "+4915112345678", mediaId: "media-1", voice: true }]);
    // Meta needs the codec, otherwise the delivery fails with 131053
    expect(wa.mimeTypes).toEqual(["audio/ogg; codecs=opus"]);
    // ... and a file without the source's MP4 tags (else: "application/octet-stream")
    const sent = Buffer.from(wa.uploaded[0]);
    expect(sent.subarray(0, 4).toString()).toBe("OggS");
    expect(sent.includes("M4A")).toBe(false);
    expect(sent.includes("iPhone")).toBe(false);
    expect(readFileSync(path.join(dir, "voice", "test.ogg")).includes("M4A")).toBe(true);
    expect([msg.body, msg.voiceMemoId, msg.direction]).toEqual([
      "🎤 Sprachnachricht: Begrüßung",
      m.id,
      "OUTBOUND",
    ]);
    // The uploaded file is reused
    await sendVoiceMemo(prisma, wa, { leadId: closed.id, voiceMemoId: m.id, now: NOW, dir });
    expect(wa.uploads).toBe(1);
  });

  /** An automatic template message the customer received (or not: status "failed"). */
  async function templateSent(
    leadId: string,
    kind: "FIRST_CONTACT" | "INTRO_MESSAGE" | "FOLLOW_UP",
    minutesAgo: number,
    status = "delivered",
  ) {
    const o = await prisma.outboundMessage.create({
      data: {
        leadId,
        kind,
        dedupeKey: `${kind}:${leadId}:${minutesAgo}`,
        notBefore: NOW,
        status: status === "failed" ? "FAILED" : "SENT",
      },
    });
    await prisma.message.create({
      data: {
        leadId,
        direction: "OUTBOUND",
        templateName: kind.toLowerCase(),
        status,
        outboundId: o.id,
        sentAt: new Date(NOW.getTime() - minutesAgo * 60_000),
      },
    });
  }

  async function memoAfterFirstReply() {
    const m = await memo();
    await prisma.campaign.update({
      where: { id: "gewinnspiel" },
      data: { firstReplyVoiceMemoId: m.id },
    });
    return m;
  }

  it("is not sent when the first reply answers a follow-up (opening messages never arrived)", async () => {
    await memoAfterFirstReply();
    const l = await lead();
    await templateSent(l.id, "FIRST_CONTACT", 3000, "failed");
    await templateSent(l.id, "INTRO_MESSAGE", 2000, "failed");
    await templateSent(l.id, "FOLLOW_UP", 30);
    await processWhatsAppWebhook(prisma, inbound("wamid.f1", "👍"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(0);
  });

  it("still goes out when the customer only replies to the follow-up (announced earlier)", async () => {
    await memoAfterFirstReply();
    const l = await lead();
    await templateSent(l.id, "FIRST_CONTACT", 3000);
    await templateSent(l.id, "INTRO_MESSAGE", 2000);
    await templateSent(l.id, "FOLLOW_UP", 30);
    await processWhatsAppWebhook(prisma, inbound("wamid.f2", "Hab keine Sprachnachricht?"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(1);
  });

  it("is not planned again once the team sent a voice memo by hand", async () => {
    const m = await memoAfterFirstReply();
    const l = await lead();
    await templateSent(l.id, "FIRST_CONTACT", 3000);
    await templateSent(l.id, "INTRO_MESSAGE", 2000);
    await prisma.message.create({
      data: {
        leadId: l.id,
        direction: "OUTBOUND",
        body: "🎤 Sprachnachricht",
        status: "read",
        voiceMemoId: m.id,
        sentAt: new Date(NOW.getTime() - 60 * 60_000),
      },
    });
    await processWhatsAppWebhook(prisma, inbound("wamid.f3", "Danke!"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(0);
  });

  it("goes out automatically once, after the customer's first reply", async () => {
    const m = await memoAfterFirstReply();
    const l = await lead();
    await templateSent(l.id, "FIRST_CONTACT", 120);
    await templateSent(l.id, "INTRO_MESSAGE", 30);
    await processWhatsAppWebhook(prisma, inbound("wamid.in1", "Hi!"), NOW);
    await processWhatsAppWebhook(prisma, inbound("wamid.in2", "Noch was"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(1);
    expect(await processVoiceMemoSends(prisma, wa, NOW, dir)).toEqual({ sent: 1 });
    expect(await processVoiceMemoSends(prisma, wa, NOW, dir)).toEqual({ sent: 0 });
    expect(wa.audio).toHaveLength(1);
    const chat = await prisma.message.findMany({
      where: { leadId: l.id, direction: "OUTBOUND", voiceMemoId: { not: null } },
    });
    expect(chat.map((c) => c.voiceMemoId)).toEqual([m.id]);
  });

  it("waits for a reply after the last opening message (not a reaction to the first)", async () => {
    await memoAfterFirstReply();
    const t = await prisma.whatsAppTemplate.create({
      data: { purpose: "FIRST_CONTACT", name: "zweitkontakt", bodyText: "Hey" },
    });
    await prisma.introStep.create({
      data: { campaignId: "gewinnspiel", position: 1, templateId: t.id },
    });
    const l = await lead();
    const first = await prisma.outboundMessage.create({
      data: {
        leadId: l.id,
        kind: "FIRST_CONTACT",
        dedupeKey: `fc:${l.id}`,
        notBefore: NOW,
        status: "SENT",
        sentAt: new Date(NOW.getTime() - 120 * 60_000),
      },
    });
    await prisma.message.create({
      data: {
        leadId: l.id,
        direction: "OUTBOUND",
        templateName: "erstkontakt",
        status: "read",
        outboundId: first.id,
        sentAt: new Date(NOW.getTime() - 120 * 60_000),
      },
    });
    // Reaction to the first contact while the second opening message is still to come
    await processWhatsAppWebhook(prisma, inbound("wamid.r1", "👍"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(0);

    // The second opening message announces the memo; the 👍 to it triggers it
    const intro = await prisma.outboundMessage.create({
      data: {
        leadId: l.id,
        kind: "INTRO_MESSAGE",
        step: 1,
        dedupeKey: `intro:${l.id}`,
        notBefore: NOW,
        status: "SENT",
        sentAt: new Date(NOW.getTime() + 60_000),
      },
    });
    await prisma.message.create({
      data: {
        leadId: l.id,
        direction: "OUTBOUND",
        templateName: "zweitkontakt",
        status: "read",
        outboundId: intro.id,
        sentAt: new Date(NOW.getTime() + 60_000),
      },
    });
    const later = new Date(NOW.getTime() + 2 * 60_000);
    await processWhatsAppWebhook(prisma, inbound("wamid.r2", "👍", later), later);
    expect(await prisma.voiceMemoSend.count()).toBe(1);
  });

  it("shows the bot what was said in a sent voice memo", async () => {
    expect(voiceMemoText({ name: "Giveaway", transcript: " 2. Platz, 15 % Rabatt " })).toBe(
      "[Sprachnachricht] 2. Platz, 15 % Rabatt",
    );
    expect(voiceMemoText({ name: "Giveaway", transcript: null })).toBe(
      "[Sprachnachricht „Giveaway“ – Inhalt unbekannt]",
    );
    const m = await prisma.voiceMemo.create({
      data: {
        name: "Giveaway",
        storagePath: "voice/test.ogg",
        sizeBytes: 3,
        transcript: "Du hast den 2. Platz gemacht und bekommst 15 % Rabatt.",
      },
    });
    const l = await lead({ lastInboundAt: new Date(NOW.getTime() - 60_000) });
    await sendVoiceMemo(prisma, wa, { leadId: l.id, voiceMemoId: m.id, now: NOW, dir });
    const view = await botLead(
      { prisma, calendar: {} as CalendarClient, whatsapp: wa, now: () => NOW },
      l.id,
    );
    expect(view.recentMessages.map((x) => x.text)).toEqual([
      "[Sprachnachricht] Du hast den 2. Platz gemacht und bekommst 15 % Rabatt.",
    ]);
  });

  it("drops planned voice memos for contacts handled by hand", async () => {
    const m = await memo();
    const l = await lead({ lastInboundAt: new Date(NOW.getTime() - 60_000), botEnabled: false });
    await prisma.voiceMemoSend.create({
      data: { leadId: l.id, voiceMemoId: m.id, dedupeKey: `first-reply:${l.id}` },
    });
    expect(await processVoiceMemoSends(prisma, wa, NOW, dir)).toEqual({ sent: 0 });
    expect(wa.audio).toHaveLength(0);
    expect((await prisma.voiceMemoSend.findFirstOrThrow()).status).toBe("CANCELLED");
  });

  it("does not send after an opt-out or when switched off", async () => {
    const m = await memo();
    await lead();
    // Switched off: nothing planned
    await processWhatsAppWebhook(prisma, inbound("wamid.a", "Hallo"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(0);

    await resetDatabase(prisma);
    const m2 = await memo();
    await prisma.campaign.update({
      where: { id: "gewinnspiel" },
      data: { firstReplyVoiceMemoId: m2.id },
    });
    await lead();
    await processWhatsAppWebhook(prisma, inbound("wamid.b", "STOP"), NOW);
    expect(await prisma.voiceMemoSend.count()).toBe(0);
    expect(m).toBeTruthy();
  });
});

describe("voice memos that WhatsApp could not deliver", () => {
  async function failedMemo(opts: { fallbackText?: string; botEnabled?: boolean; inbound?: Date }) {
    const m = await prisma.voiceMemo.create({
      data: {
        name: "Giveaway",
        storagePath: "voice/test.ogg",
        sizeBytes: 3,
        fallbackText: opts.fallbackText ?? null,
      },
    });
    const l = await lead({
      lastInboundAt: opts.inbound ?? new Date(NOW.getTime() - 3600_000),
      botEnabled: opts.botEnabled ?? true,
    });
    await prisma.message.create({
      data: {
        leadId: l.id,
        direction: "OUTBOUND",
        body: "🎤 Sprachnachricht: Giveaway",
        voiceMemoId: m.id,
        status: "failed",
        errorCode: 131053,
        sentAt: new Date(NOW.getTime() - 60_000),
      },
    });
    return l;
  }

  it("tells the bot it did not arrive", () => {
    expect(voiceMemoText({ name: "Giveaway", transcript: "15 %" }, "failed")).toContain(
      "NICHT angekommen",
    );
  });

  it("sends the fallback text once, else hands the chat over", async () => {
    const texts: string[] = [];
    const client = Object.assign(new FakeWhatsApp(), {
      sendText: async ({ body }: { body: string }) => {
        texts.push(body);
        return { messageId: `wamid.f${texts.length}` };
      },
    });
    const withText = await failedMemo({ fallbackText: "2. Platz – 15 % für dich!" });
    expect(await processVoiceFallbacks({ prisma, whatsapp: client, now: () => NOW })).toEqual({
      texted: 1,
      handedOver: 0,
      skipped: 0,
    });
    expect(texts).toEqual(["2. Platz – 15 % für dich!"]);
    expect(await processVoiceFallbacks({ prisma, whatsapp: client, now: () => NOW })).toEqual({
      texted: 0,
      handedOver: 0,
      skipped: 0,
    });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: withText.id } })).botEnabled).toBe(
      true,
    );

    await resetDatabase(prisma);
    const without = await failedMemo({});
    expect(await processVoiceFallbacks({ prisma, whatsapp: client, now: () => NOW })).toMatchObject(
      {
        handedOver: 1,
      },
    );
    const handed = await prisma.lead.findUniqueOrThrow({ where: { id: without.id } });
    expect([handed.botEnabled, handed.botHandoverNote]).toEqual([
      false,
      "Sprachnachricht „Giveaway“ ist nicht angekommen – bitte selbst schreiben",
    ]);

    // Handled by hand already: nothing
    await resetDatabase(prisma);
    await failedMemo({ fallbackText: "x", botEnabled: false });
    expect(await processVoiceFallbacks({ prisma, whatsapp: client, now: () => NOW })).toMatchObject(
      {
        skipped: 1,
      },
    );
  });
});
