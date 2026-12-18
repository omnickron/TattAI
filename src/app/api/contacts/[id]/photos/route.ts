import { getCurrentUser } from "@/lib/auth/session";
import { contactScope } from "@/lib/contacts/card";
import { MAX_PHOTO_BYTES, PhotoError, saveContactPhoto } from "@/lib/contacts/photos";
import { prisma } from "@/lib/db";

/**
 * Photo upload for the Kundenkarte (admin and tattooers who see the contact). The raw file is
 * the request body; an optional caption comes URL-encoded in the X-Caption header.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Bitte anmelden." }, { status: 401 });
  const { id } = await context.params;
  const contact = await prisma.contact.findFirst({
    where: { AND: [{ id }, contactScope(user)] },
    select: { id: true },
  });
  if (!contact) return Response.json({ error: "Kontakt nicht gefunden." }, { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_PHOTO_BYTES)
    return Response.json({ error: "Das Foto ist größer als 10 MB." }, { status: 413 });
  try {
    const photo = await saveContactPhoto(prisma, {
      contactId: contact.id,
      data: Buffer.from(await request.arrayBuffer()),
      mimeType: (request.headers.get("content-type") ?? "").split(";")[0].trim(),
      caption: decodeURIComponent(request.headers.get("x-caption") ?? ""),
      uploadedById: user.id,
    });
    return Response.json({ id: photo.id });
  } catch (err) {
    if (err instanceof PhotoError) return Response.json({ error: err.message }, { status: 400 });
    console.error("[contact-photo] upload failed:", err);
    return Response.json({ error: "Upload fehlgeschlagen." }, { status: 500 });
  }
}
