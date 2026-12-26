"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireTattooer } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  deleteProfileImage,
  moveProfileImage,
  parseProfile,
  type ProfileInput,
} from "@/lib/profiles/profile";

async function ownProfile() {
  const user = await requireTattooer();
  return prisma.publicProfile.findUniqueOrThrow({
    where: { tattooerId: user.tattooerProfile.id },
    select: { id: true, slug: true },
  });
}

export async function saveProfileAction(input: ProfileInput): Promise<ActionState> {
  const profile = await ownProfile();
  const parsed = parseProfile(input);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const taken = await prisma.publicProfile.findFirst({
    where: { slug: parsed.data.slug, NOT: { id: profile.id } },
    select: { id: true },
  });
  if (taken) return { ok: false, message: "Diese Adresse ist schon vergeben." };
  await prisma.publicProfile.update({ where: { id: profile.id }, data: parsed.data });
  revalidatePath("/profile");
  revalidatePath(`/public-profile/${profile.slug}`);
  revalidatePath(`/public-profile/${parsed.data.slug}`);
  return {
    ok: true,
    message: parsed.data.published
      ? "Gespeichert – dein Profil ist öffentlich."
      : "Gespeichert. Das Profil ist noch nicht öffentlich.",
  };
}

export async function deleteProfileImageAction(imageId: string): Promise<ActionState> {
  const profile = await ownProfile();
  await deleteProfileImage(prisma, { profileId: profile.id, imageId });
  revalidatePath("/profile");
  return { ok: true, message: "Bild entfernt." };
}

export async function moveProfileImageAction(
  imageId: string,
  direction: -1 | 1,
): Promise<ActionState> {
  const profile = await ownProfile();
  await moveProfileImage(prisma, { profileId: profile.id, imageId, direction });
  revalidatePath("/profile");
  return { ok: true, message: "Reihenfolge geändert." };
}
