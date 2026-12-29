import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { audioFileResponse, parseRange } from "@/lib/media/audio-response";

describe("audio byte ranges (Safari needs 206)", () => {
  it("parses ranges", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(parseRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("invalid");
    expect(parseRange("items=0-1", 100)).toBeNull();
  });

  it("answers range requests with partial content", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "audio-"));
    const file = path.join(dir, "a.m4a");
    await writeFile(file, Buffer.from("0123456789"));
    const opts = { contentType: "audio/mp4", cacheControl: "no-store" };

    const part = await audioFileResponse(
      new Request("http://x/a", { headers: { range: "bytes=0-1" } }),
      file,
      opts,
    );
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-1/10");
    expect(await part.text()).toBe("01");

    const whole = await audioFileResponse(new Request("http://x/a"), file, opts);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(await whole.text()).toBe("0123456789");

    const bad = await audioFileResponse(
      new Request("http://x/a", { headers: { range: "bytes=20-" } }),
      file,
      opts,
    );
    expect(bad.status).toBe(416);
    expect((await audioFileResponse(new Request("http://x/a"), `${file}.x`, opts)).status).toBe(
      404,
    );
  });
});
