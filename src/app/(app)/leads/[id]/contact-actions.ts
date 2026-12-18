"use server";

import { revalidatePath } from "next/cache";
import type { TattooInterest } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { contactScope } from "@/lib/contacts/card";
import { cleanInstagram } from "@/lib/contacts/contacts";
import { deleteContactPhoto } from "@/lib/contacts/photos";
import { prisma } from "@/lib/db";

const INTERESTS: TattooInterest[] = ["YES", "MAYBE", "NO"];

/** Kundenkarte: interest, style, Instagram, favourite tattooer (everyone who sees the contact). */
export async function updateContactCard(
  contactId: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const contact = await prisma.contact.findFirst({
    where: { AND: [{ id: contactId }, contactScope(user)] },
  });
  if (!contact) return { ok: false, message: "Kontakt nicht gefunden." };
  const interest = String(formData.get("moreTattoos") ?? "");
  const instagram = cleanInstagram(String(formData.get("instagram") ?? ""));
  if (instagram === "invalid") return { ok: false, message: "Instagram-Name ist ungültig." };
  const favorite = String(formData.get("favoriteTattooerId") ?? "");
  if (favorite && !(await prisma.tattooerProfile.findUnique({ where: { id: favorite } })))
    return { ok: false, message: "Tätowierer nicht gefunden." };
  await prisma.contact.update({
    where: { id: contactId },
    data: {
      moreTattoos: INTERESTS.includes(interest as TattooInterest)
        ? (interest as TattooInterest)
        : null,
      style:
        String(formData.get("style") ?? "")
          .trim()
          .slice(0, 100) || null,
      instagram,
      favoriteTattooerId: favorite || null,
    },
  });
  revalidatePath("/leads/[id]", "page");
  return { ok: true, message: "Kundenkarte gespeichert." };
}

/** Deletes a photo: the admin, or whoever uploaded it. */
export async function deleteContactPhotoAction(photoId: string): Promise<ActionState> {
  const user = await requireUser();
  const photo = await prisma.contactPhoto.findFirst({
    where: { id: photoId, contact: contactScope(user) },
  });
  if (!photo) return { ok: false, message: "Foto nicht gefunden." };
  if (user.role !== "ADMIN" && photo.uploadedById !== user.id)
    return { ok: false, message: "Nur eigene Fotos können gelöscht werden." };
  await deleteContactPhoto(prisma, photoId);
  revalidatePath("/leads/[id]", "page");
  return { ok: true, message: "Foto gelöscht." };
}
