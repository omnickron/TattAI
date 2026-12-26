import type { CSSProperties, ReactNode } from "react";
import { textColorOn } from "@/lib/tattooer-colors";

export type ProfileFontName = "MODERN" | "CLASSIC" | "BOLD" | "MONO" | "SCRIPT";

export interface ProfileViewData {
  displayName: string;
  headline: string | null;
  bio: string | null;
  styles: string[];
  accentColor: string;
  theme: "LIGHT" | "DARK";
  font: ProfileFontName;
  instagram: string | null;
  studioName: string | null;
  studioAddress: string | null;
  studioWebsite: string | null;
  avatarUrl: string | null;
  gallery: Array<{ id: string; url: string; caption: string | null }>;
}

/** Heading and body font per choice; the variables come from src/app/fonts.ts. */
const FONTS: Record<ProfileFontName, { heading: string; body: string; headingClass?: string }> = {
  MODERN: { heading: "var(--font-body)", body: "var(--font-body)" },
  CLASSIC: { heading: "var(--font-profile-classic)", body: "var(--font-body)" },
  BOLD: {
    heading: "var(--font-display)",
    body: "var(--font-body)",
    headingClass: "uppercase tracking-wide",
  },
  MONO: { heading: "var(--font-profile-mono)", body: "var(--font-profile-mono)" },
  SCRIPT: { heading: "var(--font-profile-script)", body: "var(--font-body)" },
};

/**
 * The public profile page of a tattooer (link in bio): picture, name, styles, about, work
 * and optionally the studio. Pure markup, used for the public page and the live preview.
 */
export function PublicProfileView({
  data,
  action,
  footer,
  className = "min-h-full",
}: {
  data: ProfileViewData;
  className?: string;
  /** "Termin anfragen" (step 2) */
  action?: ReactNode;
  footer?: ReactNode;
}) {
  const dark = data.theme === "DARK";
  const font = FONTS[data.font];
  const style = {
    "--accent": data.accentColor,
    "--on-accent": textColorOn(data.accentColor),
    fontFamily: font.body,
  } as CSSProperties;
  const heading = { fontFamily: font.heading } as CSSProperties;
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const card = dark ? "bg-zinc-900" : "bg-zinc-50";

  return (
    <div
      style={style}
      className={`${className} ${dark ? "bg-zinc-950 text-zinc-100" : "bg-white text-zinc-900"}`}
    >
      <div className="mx-auto max-w-xl px-5 pt-10 pb-8">
        <header className="flex flex-col items-center text-center">
          {data.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={data.avatarUrl}
              alt=""
              className="size-28 rounded-full object-cover ring-4 ring-[var(--accent)]/30"
            />
          ) : (
            <div
              aria-hidden
              className="flex size-28 items-center justify-center rounded-full bg-[var(--accent)] text-4xl font-semibold text-[var(--on-accent)]"
              style={heading}
            >
              {data.displayName.slice(0, 1).toUpperCase() || "?"}
            </div>
          )}
          <h1
            className={`mt-4 text-3xl font-semibold ${font.headingClass ?? ""} ${data.font === "SCRIPT" ? "text-5xl" : ""}`}
            style={heading}
          >
            {data.displayName || "Dein Name"}
          </h1>
          {data.headline && <p className={`mt-1 ${muted}`}>{data.headline}</p>}
          {data.styles.length > 0 && (
            <ul className="mt-4 flex flex-wrap justify-center gap-2" aria-label="Stilrichtungen">
              {data.styles.map((s) => (
                <li
                  key={s}
                  className="rounded-full border border-[var(--accent)] px-3 py-1 text-sm"
                >
                  {s}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 flex w-full flex-col gap-2">
            {action}
            {data.instagram && (
              <a
                href={`https://instagram.com/${data.instagram}`}
                target="_blank"
                rel="noreferrer"
                className={`block rounded-xl border px-4 py-3 text-center font-medium ${dark ? "border-zinc-700 hover:bg-zinc-900" : "border-zinc-300 hover:bg-zinc-50"}`}
              >
                Instagram · @{data.instagram}
              </a>
            )}
          </div>
        </header>

        {data.bio && (
          <section className="mt-10">
            <h2 className={`mb-2 text-xl font-semibold ${font.headingClass ?? ""}`} style={heading}>
              Über mich
            </h2>
            <p className="leading-relaxed whitespace-pre-line">{data.bio}</p>
          </section>
        )}

        {data.gallery.length > 0 && (
          <section className="mt-10">
            <h2 className={`mb-3 text-xl font-semibold ${font.headingClass ?? ""}`} style={heading}>
              Arbeiten
            </h2>
            <ul className="grid grid-cols-3 gap-1.5">
              {data.gallery.map((img) => (
                <li key={img.id} className={`aspect-square overflow-hidden rounded-md ${card}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.caption ?? ""}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {(data.studioName || data.studioAddress) && (
          <section className={`mt-10 rounded-xl p-4 ${card}`}>
            <h2 className={`text-sm font-semibold uppercase tracking-wide ${muted}`}>Studio</h2>
            {data.studioName && <p className="mt-1 font-medium">{data.studioName}</p>}
            {data.studioAddress && (
              <p className={`whitespace-pre-line ${muted}`}>{data.studioAddress}</p>
            )}
            {data.studioWebsite && (
              <a
                href={data.studioWebsite}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block underline underline-offset-2"
              >
                {data.studioWebsite.replace(/^https?:\/\//, "").replace(/\/$/, "")}
              </a>
            )}
          </section>
        )}

        {footer && <footer className={`mt-12 text-center text-xs ${muted}`}>{footer}</footer>}
      </div>
    </div>
  );
}
