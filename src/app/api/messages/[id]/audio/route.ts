import { getCurrentUser, leadScope } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { audioFileResponse } from "@/lib/media/audio-response";
import { attachmentFilePath } from "@/lib/whatsapp/media";

/** A customer's audio message, only for the admin and the assigned tattooer. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await context.params;
  const message = await prisma.message.findFirst({
    where: { id, audioStatus: "STORED", lead: leadScope(user) },
    select: { audioPath: true },
  });
  if (!message?.audioPath) return new Response("Not found", { status: 404 });
  return audioFileResponse(request, attachmentFilePath(message.audioPath), {
    contentType: "audio/mp4",
    cacheControl: "private, no-store",
  });
}
