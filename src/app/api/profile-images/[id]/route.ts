import { readFile } from "node:fs/promises";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { attachmentFilePath } from "@/lib/whatsapp/media";

/**
 * Pictures of public profiles: for everyone while the profile is published; otherwise only
 * for its owner and the admin (preview).
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const image = await prisma.publicProfileImage.findUnique({
    where: { id },
    include: { profile: { select: { published: true, tattooerId: true } } },
  });
  if (!image) return new Response("Not found", { status: 404 });
  if (!image.profile.published) {
    const user = await getCurrentUser();
    const allowed =
      user && (user.role === "ADMIN" || user.tattooerProfile?.id === image.profile.tattooerId);
    if (!allowed) return new Response("Not found", { status: 404 });
  }
  try {
    const data = await readFile(attachmentFilePath(image.storagePath));
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": image.mimeType,
        "content-disposition": "inline",
        // File names are random and never change: safe to cache, but not while unpublished
        "cache-control": image.profile.published ? "public, max-age=86400" : "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
