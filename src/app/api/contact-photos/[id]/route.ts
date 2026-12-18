import { readFile } from "node:fs/promises";
import { getCurrentUser } from "@/lib/auth/session";
import { contactScope } from "@/lib/contacts/card";
import { prisma } from "@/lib/db";
import { attachmentFilePath } from "@/lib/whatsapp/media";

/** Serves a Kundenkarte photo only to users who may see the contact. Never cached publicly. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await context.params;
  const photo = await prisma.contactPhoto.findFirst({
    where: { id, contact: contactScope(user) },
  });
  if (!photo) return new Response("Not found", { status: 404 });
  try {
    const data = await readFile(attachmentFilePath(photo.storagePath));
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": photo.mimeType,
        "content-disposition": "inline",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
