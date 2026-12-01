import { readFile } from "node:fs/promises";
import { getCurrentUser, leadScope } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { attachmentFilePath } from "@/lib/whatsapp/media";

/** A customer's audio message, only for the admin and the assigned tattooer. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await context.params;
  const message = await prisma.message.findFirst({
    where: { id, audioStatus: "STORED", lead: leadScope(user) },
    select: { audioPath: true },
  });
  if (!message?.audioPath) return new Response("Not found", { status: 404 });
  try {
    const data = await readFile(attachmentFilePath(message.audioPath));
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": "audio/mp4",
        "content-length": String(data.length),
        "accept-ranges": "none",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
