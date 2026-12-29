/**
 * Serves audio files to the app's players. Safari (iPhone) only plays media when the server
 * answers byte-range requests with 206 Partial Content, so ranges are supported here.
 */
import { execFile } from "node:child_process";
import { open, rename, rm, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { audioPlaybackArgs } from "../whatsapp/inbound-audio";

const run = promisify(execFile);

/** Parses a single "bytes=a-b" range; null = whole file, "invalid" = not satisfiable. */
export function parseRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    // Suffix range: the last n bytes
    const n = Number(m[2]);
    if (n === 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

export async function audioFileResponse(
  request: Request,
  file: string,
  opts: { contentType: string; cacheControl: string },
): Promise<Response> {
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const base = {
    "content-type": opts.contentType,
    "accept-ranges": "bytes",
    "cache-control": opts.cacheControl,
    "x-content-type-options": "nosniff",
  };
  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid")
    return new Response(null, {
      status: 416,
      headers: { ...base, "content-range": `bytes */${size}` },
    });
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  const length = size === 0 ? 0 : end - start + 1;
  const data = new Uint8Array(length);
  if (length > 0) {
    const fh = await open(file, "r");
    try {
      await fh.read(data, 0, length, start);
    } finally {
      await fh.close();
    }
  }
  return new Response(data, {
    status: range ? 206 : 200,
    headers: {
      ...base,
      "content-length": String(length),
      ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}

/**
 * An m4a (AAC) copy of an audio file for playback in the app – ogg/opus does not play on
 * every iPhone. Created once next to the original and reused.
 */
export async function playableCopy(file: string, ffmpeg = "ffmpeg"): Promise<string> {
  const target = `${file}.play.m4a`;
  try {
    await stat(target);
    return target;
  } catch {}
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp.m4a`;
  try {
    await run(ffmpeg, audioPlaybackArgs(file, tmp), { timeout: 60_000 });
    await rename(tmp, target);
    return target;
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}
