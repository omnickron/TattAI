/**
 * Public tattooer profiles (decision of 26.12.2026): validation of the settings and the
 * pictures. The page itself lives at /@<slug> (rewritten to /profil/<slug>).
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { PrismaClient, ProfileFont, ProfileTheme } from "@/generated/prisma/client";
import { attachmentFilePath, mediaStorageDir } from "@/lib/whatsapp/media";

export const PROFILE_FONTS: Array<{ value: ProfileFont; label: string }> = [
  { value: "MODERN", label: "Modern" },
  { value: "CLASSIC", label: "Klassisch" },
  { value: "BOLD", label: "Kräftig" },
  { value: "MONO", label: "Schreibmaschine" },
  { value: "SCRIPT", label: "Handschrift" },
];

export const PROFILE_THEMES: Array<{ value: ProfileTheme; label: string }> = [
  { value: "LIGHT", label: "Hell" },
  { value: "DARK", label: "Dunkel" },
];

/** Suggestions to tap; the tattooer may add own styles too. */
export const STYLE_SUGGESTIONS = [
  "Fineline",
  "Blackwork",
  "Realistic",
  "Black & Grey",
  "Neo Traditional",
  "Traditional",
  "Japanese",
  "Dotwork",
  "Ornamental",
  "Watercolor",
  "Lettering",
  "Minimal",
  "Geometric",
  "Cover-up",
];

/** First path segments the app uses itself; never valid as a profile address. */
const RESERVED = new Set([
  "admin",
  "api",
  "app",
  "calendar",
  "campaigns",
  "consultations",
  "chats",
  "content",
  "launch",
  "leads",
  "login",
  "logout",
  "messages",
  "needl",
  "operator",
  "orders",
  "profil",
  "settings",
  "start",
  "studio",
  "team",
]);

/** "Kim Novák" → "kim-novak". */
export function suggestSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

export function slugProblem(slug: string): string | null {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/.test(slug))
    return "Adresse: 3–30 Zeichen, nur Kleinbuchstaben, Ziffern und Bindestrich.";
  if (RESERVED.has(slug)) return "Diese Adresse ist reserviert – bitte eine andere wählen.";
  return null;
}

/** "@kim.tattoo", "instagram.com/kim.tattoo/" → "kim.tattoo"; null when invalid/empty. */
export function normalizeInstagram(value: string): string | null {
  const v = value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
  return /^[a-z0-9._]{1,30}$/i.test(v) ? v.toLowerCase() : null;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

export const profileSchema = z.object({
  slug: z.string().trim().toLowerCase(),
  displayName: z.string().trim().min(1, "Bitte einen Namen angeben.").max(60),
  headline: optionalText(100),
  bio: optionalText(1500),
  styles: z.array(z.string().trim().min(1).max(30)).max(12),
  accentColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-f]{6}$/i, "Farbe ist ungültig.")
    .transform((v) => v.toLowerCase()),
  theme: z.enum(["LIGHT", "DARK"]),
  font: z.enum(["MODERN", "CLASSIC", "BOLD", "MONO", "SCRIPT"]),
  instagram: z.string(),
  studioName: optionalText(80),
  studioAddress: optionalText(200),
  studioWebsite: optionalText(200).refine(
    (v) => v === null || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v),
    "Website bitte mit https:// angeben.",
  ),
  requestsEnabled: z.boolean(),
  published: z.boolean(),
});

export type ProfileInput = z.input<typeof profileSchema>;

export type ProfileData = Omit<z.output<typeof profileSchema>, "instagram"> & {
  instagram: string | null;
};

/** Validates the form; returns the data to store or a message for the user. */
export function parseProfile(
  input: ProfileInput,
): { ok: true; data: ProfileData } | { ok: false; message: string } {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const problem = slugProblem(parsed.data.slug);
  if (problem) return { ok: false, message: problem };
  let instagram: string | null = null;
  if (parsed.data.instagram.trim()) {
    instagram = normalizeInstagram(parsed.data.instagram);
    if (!instagram) return { ok: false, message: "Instagram-Name ist ungültig." };
  }
  const styles = [...new Set(parsed.data.styles)];
  return { ok: true, data: { ...parsed.data, styles, instagram } };
}

// --- Pictures -----------------------------------------------------------------------------

export const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_GALLERY_IMAGES = 30;
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export class ProfileImageError extends Error {}

export async function saveProfileImage(
  prisma: Pick<PrismaClient, "publicProfileImage">,
  input: { profileId: string; data: Buffer; mimeType: string; inGallery: boolean },
  storageDir = mediaStorageDir(),
) {
  const ext = TYPES[input.mimeType];
  if (!ext) throw new ProfileImageError("Bitte ein Bild als JPG, PNG oder WebP hochladen.");
  if (!input.data.length) throw new ProfileImageError("Die Datei ist leer.");
  if (input.data.length > MAX_PROFILE_IMAGE_BYTES)
    throw new ProfileImageError("Das Bild ist größer als 10 MB.");
  if (!/^[a-z0-9_]+$/i.test(input.profileId)) throw new ProfileImageError("Ungültiges Profil.");
  if (input.inGallery) {
    const count = await prisma.publicProfileImage.count({
      where: { profileId: input.profileId, inGallery: true },
    });
    if (count >= MAX_GALLERY_IMAGES)
      throw new ProfileImageError(`Höchstens ${MAX_GALLERY_IMAGES} Bilder in der Galerie.`);
  }
  const storagePath = path.join("profiles", input.profileId, `${randomUUID()}.${ext}`);
  await mkdir(path.dirname(attachmentFilePath(storagePath, storageDir)), { recursive: true });
  await writeFile(attachmentFilePath(storagePath, storageDir), input.data);
  const last = await prisma.publicProfileImage.findFirst({
    where: { profileId: input.profileId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return prisma.publicProfileImage.create({
    data: {
      profileId: input.profileId,
      storagePath,
      mimeType: input.mimeType,
      sizeBytes: input.data.length,
      inGallery: input.inGallery,
      position: (last?.position ?? -1) + 1,
    },
  });
}

export async function deleteProfileImage(
  prisma: Pick<PrismaClient, "publicProfileImage" | "publicProfile">,
  input: { profileId: string; imageId: string },
  storageDir = mediaStorageDir(),
) {
  const image = await prisma.publicProfileImage.findFirst({
    where: { id: input.imageId, profileId: input.profileId },
  });
  if (!image) return false;
  await prisma.publicProfileImage.delete({ where: { id: image.id } });
  await prisma.publicProfile.updateMany({
    where: { id: input.profileId, avatarImageId: image.id },
    data: { avatarImageId: null },
  });
  await rm(attachmentFilePath(image.storagePath, storageDir), { force: true }).catch(() => {});
  return true;
}

/** Moves a gallery picture one place up or down. */
export async function moveProfileImage(
  prisma: Pick<PrismaClient, "publicProfileImage" | "$transaction">,
  input: { profileId: string; imageId: string; direction: -1 | 1 },
) {
  const images = await prisma.publicProfileImage.findMany({
    where: { profileId: input.profileId, inGallery: true },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const i = images.findIndex((x) => x.id === input.imageId);
  const j = i + input.direction;
  if (i < 0 || j < 0 || j >= images.length) return false;
  [images[i], images[j]] = [images[j], images[i]];
  await prisma.$transaction(
    images.map((x, position) =>
      prisma.publicProfileImage.update({ where: { id: x.id }, data: { position } }),
    ),
  );
  return true;
}
