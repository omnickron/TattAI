import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { profileFontVariables } from "@/app/fonts";
import { PublicProfileView } from "@/components/profile/public-profile-view";
import { prisma } from "@/lib/db";
import { profileConsentText } from "@/lib/profiles/requests";
import { profileImageUrl, toViewData } from "@/lib/profiles/view";
import { RequestForm } from "./request-form";

// Public tattooer profile, reached as /@<slug> (see src/lib/site/routing.ts). No login.
const loadProfile = cache((slug: string) =>
  prisma.publicProfile.findFirst({
    where: { slug, published: true, tattooer: { user: { active: true } } },
    include: { images: true },
  }),
);

export async function generateMetadata({
  params,
}: PageProps<"/public-profile/[slug]">): Promise<Metadata> {
  const profile = await loadProfile((await params).slug);
  if (!profile) return { title: "Profil nicht gefunden" };
  const description =
    profile.headline ?? (profile.styles.length ? profile.styles.join(" · ") : undefined);
  return {
    title: { absolute: profile.displayName },
    description,
    openGraph: {
      title: profile.displayName,
      description,
      images: profile.avatarImageId ? [profileImageUrl(profile.avatarImageId)] : undefined,
    },
  };
}

export default async function PublicProfilePage({ params }: PageProps<"/public-profile/[slug]">) {
  const profile = await loadProfile((await params).slug);
  if (!profile) notFound();
  return (
    <div className={profileFontVariables}>
      <PublicProfileView
        data={toViewData(profile)}
        className="min-h-dvh"
        action={
          profile.requestsEnabled ? (
            <RequestForm
              slug={profile.slug}
              consentText={profileConsentText(profile.displayName)}
            />
          ) : undefined
        }
      />
    </div>
  );
}
