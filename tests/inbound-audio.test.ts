import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { downloadPendingAudio } from "@/lib/whatsapp/inbound-audio";
import type { MediaDownloader } from "@/lib/whatsapp/media";
import { processWhatsAppWebhook } from "@/lib/whatsapp/webhook";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
const dir = mkdtempSync(path.join(tmpdir(), "needl-audio-"));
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

const NOW = new Date("2026-12-01T10:00:00Z");
const audioPayload = (id: string) => ({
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
                type: "audio",
                audio: { id: `media-${id}`, mime_type: "audio/ogg; codecs=opus", voice: true },
              },
            ],
          },
        },
      ],
    },
  ],
});

/** A real ogg/opus voice note, like WhatsApp delivers it. */
function oggVoiceNote() {
  const file = path.join(dir, "voice.ogg");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=300:duration=1",
    "-c:a",
    "libopus",
    file,
  ]);
  return readFileSync(file);
}

beforeEach(async () => {
  await resetDatabase(prisma);
  await prisma.lead.create({
    data: {
      source: "META_LEAD_AD",
      name: "Lena",
      phoneE164: "+4915112345678",
      phoneValid: true,
      status: "IN_CHAT",
    },
  });
});

describe("audio messages from customers", () => {
  it("marks them for download with a readable text", async () => {
    await processWhatsAppWebhook(prisma, audioPayload("wamid.a1"), NOW);
    const m = await prisma.message.findFirstOrThrow();
    expect([m.body, m.audioWaMediaId, m.audioStatus]).toEqual([
      "[Sprachnachricht]",
      "media-wamid.a1",
      "PENDING",
    ]);
  });

  it.skipIf(!hasFfmpeg)("downloads and converts them to m4a for every browser", async () => {
    await processWhatsAppWebhook(prisma, audioPayload("wamid.a1"), NOW);
    const data = oggVoiceNote();
    const downloader: MediaDownloader = {
      download: async () => ({ data, mimeType: "audio/ogg" }),
    };
    expect(await downloadPendingAudio(prisma, downloader, { dir })).toEqual({ stored: 1 });
    const m = await prisma.message.findFirstOrThrow();
    expect(m.audioStatus).toBe("STORED");
    const file = path.join(dir, m.audioPath!);
    expect(existsSync(file)).toBe(true);
    // MP4 container ("ftyp" box)
    expect(readFileSync(file).subarray(4, 8).toString()).toBe("ftyp");
    expect(existsSync(file.replace(/\.m4a$/, ".upload"))).toBe(false);
  });

  it("gives up on files that are no audio", async () => {
    await processWhatsAppWebhook(prisma, audioPayload("wamid.a2"), NOW);
    const downloader: MediaDownloader = {
      download: async () => ({ data: Buffer.from("x"), mimeType: "image/png" }),
    };
    await downloadPendingAudio(prisma, downloader, { dir });
    const m = await prisma.message.findFirstOrThrow();
    expect([m.audioStatus, m.audioError]).toEqual(["FAILED", "Kein Audio: image/png"]);
  });
});
