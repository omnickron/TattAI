/**
 * Audio and voice messages from customers: the worker downloads them from WhatsApp and
 * converts them to m4a (AAC), which every browser plays – WhatsApp's ogg/opus does not
 * play on every iPhone. Stored privately next to the customer's other files.
 */
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { PrismaClient } from "@/generated/prisma/client";
import { MAX_MEDIA_BYTES, mediaStorageDir, type MediaDownloader } from "./media";

const run = promisify(execFile);
const MAX_ATTEMPTS = 5;

/** ffmpeg arguments: any audio → mono AAC in an m4a container. */
export function audioPlaybackArgs(input: string, output: string) {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    input,
    "-vn",
    "-ac",
    "1",
    "-c:a",
    "aac",
    "-b:a",
    "64k",
    "-movflags",
    "+faststart",
    output,
  ];
}

class PermanentAudioError extends Error {}

export async function downloadPendingAudio(
  prisma: PrismaClient,
  downloader: MediaDownloader,
  opts: { dir?: string; ffmpeg?: string; limit?: number } = {},
) {
  const dir = opts.dir ?? mediaStorageDir();
  const pending = await prisma.message.findMany({
    where: { audioStatus: "PENDING", audioWaMediaId: { not: null } },
    orderBy: { sentAt: "asc" },
    take: opts.limit ?? 10,
    select: { id: true, leadId: true, audioWaMediaId: true, audioAttempts: true },
  });
  let stored = 0;
  for (const msg of pending) {
    const folder = path.join(/* turbopackIgnore: true */ dir, msg.leadId);
    const source = path.join(/* turbopackIgnore: true */ folder, `audio-${msg.id}.upload`);
    const relative = path.join(/* turbopackIgnore: true */ msg.leadId, `audio-${msg.id}.m4a`);
    const target = path.join(/* turbopackIgnore: true */ dir, relative);
    try {
      const { data, mimeType } = await downloader.download(msg.audioWaMediaId!);
      if (!mimeType.startsWith("audio/"))
        throw new PermanentAudioError(`Kein Audio: ${mimeType || "unbekannt"}`);
      if (data.length > MAX_MEDIA_BYTES) throw new PermanentAudioError("Datei zu groß");
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(source, data, { mode: 0o600 });
      try {
        await run(opts.ffmpeg ?? "ffmpeg", audioPlaybackArgs(source, target), { timeout: 60_000 });
      } catch (err) {
        await rm(target, { force: true });
        const text = err instanceof Error ? err.message : String(err);
        if (/ENOENT/.test(text)) throw new Error("ffmpeg fehlt auf dem Server");
        throw new PermanentAudioError("Audio konnte nicht umgewandelt werden");
      }
      await prisma.message.update({
        where: { id: msg.id },
        data: {
          audioStatus: "STORED",
          audioPath: relative,
          audioAttempts: { increment: 1 },
          audioError: null,
        },
      });
      stored++;
    } catch (err) {
      const attempts = msg.audioAttempts + 1;
      const final = err instanceof PermanentAudioError || attempts >= MAX_ATTEMPTS;
      await prisma.message.update({
        where: { id: msg.id },
        data: {
          audioAttempts: attempts,
          audioStatus: final ? "FAILED" : "PENDING",
          audioError: (err instanceof Error ? err.message : String(err)).slice(0, 300),
        },
      });
    } finally {
      await rm(source, { force: true });
    }
  }
  return { stored };
}
