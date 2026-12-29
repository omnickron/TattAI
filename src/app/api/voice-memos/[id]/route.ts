import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { audioFileResponse, playableCopy } from "@/lib/media/audio-response";
import { voiceFilePath } from "@/lib/whatsapp/voice";

/** Plays a voice memo in the app (signed-in team members only), as m4a for every browser. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await context.params;
  const memo = await prisma.voiceMemo.findUnique({ where: { id } });
  if (!memo) return new Response("Not found", { status: 404 });
  const original = voiceFilePath(memo.storagePath);
  let file = original;
  let contentType = "audio/ogg";
  try {
    file = await playableCopy(original);
    contentType = "audio/mp4";
  } catch (err) {
    // Without ffmpeg (or a broken file) the original ogg is still served
    console.error("[voice-memos] playback copy failed:", err instanceof Error ? err.message : err);
  }
  return audioFileResponse(request, file, {
    contentType,
    cacheControl: "private, max-age=3600",
  });
}
