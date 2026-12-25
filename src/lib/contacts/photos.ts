/**
 * Photos on the Kundenkarte, e.g. the finished tattoo. Stored privately under
 * MEDIA_STORAGE_DIR/contacts/<contactId>/ and only served through an authorised route.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@/generated/prisma/client";
import { attachmentFilePath, mediaStorageDir } from "@/lib/whatsapp/media";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export class PhotoError extends Error {}

function contactDir(contactId: string, storageDir = mediaStorageDir()) {
  if (!/^[a-z0-9_]+$/i.test(contactId)) throw new PhotoError("Ungültiger Kontakt.");
  return path.join(/* turbopackIgnore: true */ storageDir, "contacts", contactId);
}

/** Saves an uploaded photo and returns its row. */
export async function saveContactPhoto(
  prisma: Pick<PrismaClient, "contactPhoto">,
  input: {
    contactId: string;
    data: Buffer;
    mimeType: string;
    caption?: string | null;
    uploadedById?: string | null;
  },
  storageDir = mediaStorageDir(),
) {
  const ext = TYPES[input.mimeType];
  if (!ext) throw new PhotoError("Bitte ein Foto als JPG, PNG oder WebP hochladen.");
  if (!input.data.length) throw new PhotoError("Die Datei ist leer.");
  if (input.data.length > MAX_PHOTO_BYTES) throw new PhotoError("Das Foto ist größer als 10 MB.");
  const dir = contactDir(input.contactId, storageDir);
  await mkdir(dir, { recursive: true });
  const storagePath = path.join("contacts", input.contactId, `${randomUUID()}.${ext}`);
  await writeFile(attachmentFilePath(storagePath, storageDir), input.data);
  return prisma.contactPhoto.create({
    data: {
      contactId: input.contactId,
      storagePath,
      mimeType: input.mimeType,
      sizeBytes: input.data.length,
      caption: input.caption?.trim().slice(0, 200) || null,
      uploadedById: input.uploadedById ?? null,
    },
  });
}

/** Deletes one photo (row and file). */
export async function deleteContactPhoto(
  prisma: Pick<PrismaClient, "contactPhoto">,
  id: string,
  storageDir = mediaStorageDir(),
) {
  const photo = await prisma.contactPhoto.findUnique({ where: { id } });
  if (!photo) return false;
  await prisma.contactPhoto.delete({ where: { id } });
  await rm(attachmentFilePath(photo.storagePath, storageDir), { force: true }).catch(() => {});
  return true;
}

/** Deletes a contact without inquiries together with its photo files (GDPR). */
export async function removeContactIfEmpty(
  prisma: Pick<PrismaClient, "contact">,
  contactId: string | null | undefined,
  storageDir = mediaStorageDir(),
) {
  if (!contactId) return false;
  const res = await prisma.contact.deleteMany({ where: { id: contactId, leads: { none: {} } } });
  if (!res.count) return false;
  await rm(contactDir(contactId, storageDir), { recursive: true, force: true }).catch(() => {});
  return true;
}
