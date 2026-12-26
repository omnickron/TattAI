import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  deleteProfileImage,
  MAX_PROFILE_IMAGE_BYTES,
  ProfileImageError,
  saveProfileImage,
} from "@/lib/profiles/profile";

/**
 * Picture upload for the own public profile. Raw file as body; ?avatar=1 for the profile
 * picture (replaces the previous one), otherwise the picture joins the gallery.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user?.tattooerProfile) return Response.json({ error: "Bitte anmelden." }, { status: 401 });
  const profile = await prisma.publicProfile.findUnique({
    where: { tattooerId: user.tattooerProfile.id },
    select: { id: true, avatarImageId: true },
  });
  if (!profile) return Response.json({ error: "Profil nicht gefunden." }, { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_PROFILE_IMAGE_BYTES)
    return Response.json({ error: "Das Bild ist größer als 10 MB." }, { status: 413 });
  const avatar = new URL(request.url).searchParams.get("avatar") === "1";
  try {
    const image = await saveProfileImage(prisma, {
      profileId: profile.id,
      data: Buffer.from(await request.arrayBuffer()),
      mimeType: (request.headers.get("content-type") ?? "").split(";")[0].trim(),
      inGallery: !avatar,
    });
    if (avatar) {
      // The former avatar goes away unless it is also in the gallery
      const old = profile.avatarImageId
        ? await prisma.publicProfileImage.findUnique({ where: { id: profile.avatarImageId } })
        : null;
      if (old && !old.inGallery)
        await deleteProfileImage(prisma, { profileId: profile.id, imageId: old.id });
      await prisma.publicProfile.update({
        where: { id: profile.id },
        data: { avatarImageId: image.id },
      });
    }
    return Response.json({ id: image.id });
  } catch (err) {
    if (err instanceof ProfileImageError)
      return Response.json({ error: err.message }, { status: 400 });
    console.error("[profile-image] upload failed:", err);
    return Response.json({ error: "Upload fehlgeschlagen." }, { status: 500 });
  }
}
