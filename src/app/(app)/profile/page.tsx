import type { Metadata } from "next";
import { headers } from "next/headers";
import { profileFontVariables } from "@/app/fonts";
import { PageHeader } from "@/components/ui";
import { requireTattooer } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { suggestSlug, slugProblem } from "@/lib/profiles/profile";
import { toViewData } from "@/lib/profiles/view";
import { ProfileEditor } from "./profile-editor";

export const metadata: Metadata = { title: "Mein Profil" };

/** A free address for a new profile: "kim", else "kim-2", "kim-3", … */
async function freeSlug(name: string): Promise<string> {
  let base = suggestSlug(name);
  if (slugProblem(base)) base = `tattoo-${base}`.slice(0, 30).replace(/-+$/, "");
  if (slugProblem(base)) base = "tattoo-artist";
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base.slice(0, 26)}-${n}`;
    if (!(await prisma.publicProfile.findUnique({ where: { slug }, select: { id: true } })))
      return slug;
  }
}

export default async function ProfileSettingsPage() {
  const user = await requireTattooer();
  const tattooerId = user.tattooerProfile.id;
  let profile = await prisma.publicProfile.findUnique({
    where: { tattooerId },
    include: { images: true },
  });
  if (!profile) {
    profile = await prisma.publicProfile.create({
      data: { tattooerId, slug: await freeSlug(user.name), displayName: user.name },
      include: { images: true },
    });
  }
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const view = toViewData(profile);

  return (
    <>
      <PageHeader
        title="Mein Profil"
        description="Deine öffentliche Seite, z. B. für die Instagram-Bio: wer du bist, deine Stile und deine Arbeiten."
      />
      <div className={profileFontVariables}>
        <ProfileEditor
          origin={origin}
          initial={{
            slug: profile.slug,
            displayName: profile.displayName,
            headline: profile.headline ?? "",
            bio: profile.bio ?? "",
            styles: profile.styles,
            accentColor: profile.accentColor,
            theme: profile.theme,
            font: profile.font,
            instagram: profile.instagram ?? "",
            studioName: profile.studioName ?? "",
            studioAddress: profile.studioAddress ?? "",
            studioWebsite: profile.studioWebsite ?? "",
            requestsEnabled: profile.requestsEnabled,
            published: profile.published,
          }}
          avatarUrl={view.avatarUrl}
          gallery={view.gallery}
        />
      </div>
    </>
  );
}
