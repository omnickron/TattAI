import type { PublicProfile, PublicProfileImage } from "@/generated/prisma/client";
import type { ProfileViewData } from "@/components/profile/public-profile-view";

export const profileImageUrl = (id: string) => `/api/profile-images/${id}`;

/** Stored profile → what the page shows. */
export function toViewData(
  profile: PublicProfile & { images: PublicProfileImage[] },
): ProfileViewData {
  return {
    displayName: profile.displayName,
    headline: profile.headline,
    bio: profile.bio,
    styles: profile.styles,
    accentColor: profile.accentColor,
    theme: profile.theme,
    font: profile.font,
    instagram: profile.instagram,
    studioName: profile.studioName,
    studioAddress: profile.studioAddress,
    studioWebsite: profile.studioWebsite,
    avatarUrl: profile.avatarImageId ? profileImageUrl(profile.avatarImageId) : null,
    gallery: profile.images
      .filter((i) => i.inGallery)
      .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime())
      .map((i) => ({ id: i.id, url: profileImageUrl(i.id), caption: i.caption })),
  };
}
