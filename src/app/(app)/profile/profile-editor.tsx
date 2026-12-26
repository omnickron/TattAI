"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PublicProfileView, type ProfileViewData } from "@/components/profile/public-profile-view";
import { Button, Card, CardTitle, cn, Field, Input, Textarea } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";
import { deleteProfileImageAction, moveProfileImageAction, saveProfileAction } from "./actions";

type Form = {
  slug: string;
  displayName: string;
  headline: string;
  bio: string;
  styles: string[];
  accentColor: string;
  theme: "LIGHT" | "DARK";
  font: ProfileViewData["font"];
  instagram: string;
  studioName: string;
  studioAddress: string;
  studioWebsite: string;
  requestsEnabled: boolean;
  published: boolean;
};

// Kept here (not imported from the server module) so the client bundle stays small
const FONTS: Array<{ value: Form["font"]; label: string; css: string }> = [
  { value: "MODERN", label: "Modern", css: "var(--font-body)" },
  { value: "CLASSIC", label: "Klassisch", css: "var(--font-profile-classic)" },
  { value: "BOLD", label: "Kräftig", css: "var(--font-display)" },
  { value: "MONO", label: "Schreibmaschine", css: "var(--font-profile-mono)" },
  { value: "SCRIPT", label: "Handschrift", css: "var(--font-profile-script)" },
];
const STYLE_SUGGESTIONS = [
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
const COLORS = ["#111111", "#b45309", "#be123c", "#7c3aed", "#0f766e", "#1d4ed8", "#a16207"];

/** Settings of the own public profile with a live preview of the page. */
export function ProfileEditor({
  origin,
  initial,
  avatarUrl,
  gallery,
}: {
  origin: string;
  initial: Form;
  avatarUrl: string | null;
  gallery: ProfileViewData["gallery"];
}) {
  const [form, setForm] = useState<Form>(initial);
  const [state, setState] = useState<ActionState>(null);
  const [saving, startSaving] = useTransition();
  const [newStyle, setNewStyle] = useState("");
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const toggleStyle = (s: string) =>
    set(
      "styles",
      form.styles.includes(s) ? form.styles.filter((x) => x !== s) : [...form.styles, s],
    );
  const url = `${origin}/@${initial.slug}`;

  const preview: ProfileViewData = {
    displayName: form.displayName,
    headline: form.headline || null,
    bio: form.bio || null,
    styles: form.styles,
    accentColor: /^#[0-9a-f]{6}$/i.test(form.accentColor) ? form.accentColor : "#111111",
    theme: form.theme,
    font: form.font,
    instagram: form.instagram.replace(/^@/, "") || null,
    studioName: form.studioName || null,
    studioAddress: form.studioAddress || null,
    studioWebsite: form.studioWebsite || null,
    avatarUrl,
    gallery,
  };

  const requestPreview = form.requestsEnabled ? (
    <span className="block w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-center font-medium text-[var(--on-accent)]">
      Termin anfragen
    </span>
  ) : undefined;

  const save = () =>
    startSaving(async () => {
      setState(await saveProfileAction(form));
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        <Card>
          <CardTitle>Sichtbarkeit</CardTitle>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(e) => set("published", e.target.checked)}
              className="size-4"
            />
            <span>
              <span className="font-medium">Profil öffentlich</span>
              <span className="block text-ink-soft">
                Jeder mit dem Link sieht die Seite. Aus: nur du und der Admin (Vorschau).
              </span>
            </span>
          </label>
          <label className="mt-3 flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={form.requestsEnabled}
              onChange={(e) => set("requestsEnabled", e.target.checked)}
              className="size-4"
            />
            <span>
              <span className="font-medium">„Termin anfragen“ anzeigen</span>
              <span className="block text-ink-soft">
                Anfragen landen in der Kampagne „Profil“ bei dir; der Kunde bekommt die
                Erstnachricht per WhatsApp.
              </span>
            </span>
          </label>
          <div className="mt-4">
            <Field
              label="Adresse"
              htmlFor="slug"
              hint={`Dein Link: ${origin}/@${form.slug || "…"}`}
            >
              <div className="flex items-center gap-1">
                <span className="text-sm text-ink-soft">/@</span>
                <Input
                  id="slug"
                  value={form.slug}
                  onChange={(e) => set("slug", e.target.value.toLowerCase())}
                  maxLength={30}
                />
              </div>
            </Field>
          </div>
          {initial.published && (
            <p className="mt-3 text-sm">
              <a href={url} target="_blank" rel="noreferrer" className="underline">
                Profil öffnen
              </a>
              {" · "}
              <button
                type="button"
                className="underline"
                onClick={() => void navigator.clipboard?.writeText(url)}
              >
                Link kopieren
              </button>
            </p>
          )}
        </Card>

        <Card>
          <CardTitle>Über dich</CardTitle>
          <div className="space-y-4">
            <Field label="Name" htmlFor="displayName">
              <Input
                id="displayName"
                value={form.displayName}
                maxLength={60}
                onChange={(e) => set("displayName", e.target.value)}
              />
            </Field>
            <Field label="Kurzbeschreibung" htmlFor="headline" hint="Eine Zeile unter dem Namen.">
              <Input
                id="headline"
                value={form.headline}
                maxLength={100}
                placeholder="z. B. Fineline & Blackwork in Berlin"
                onChange={(e) => set("headline", e.target.value)}
              />
            </Field>
            <Field label="Über mich" htmlFor="bio">
              <Textarea
                id="bio"
                rows={5}
                value={form.bio}
                maxLength={1500}
                onChange={(e) => set("bio", e.target.value)}
              />
            </Field>
            <Field label="Instagram" htmlFor="instagram">
              <Input
                id="instagram"
                value={form.instagram}
                placeholder="@deinname"
                onChange={(e) => set("instagram", e.target.value)}
              />
            </Field>
            <div>
              <p className="mb-2 text-sm font-medium">Stilrichtungen</p>
              <div className="flex flex-wrap gap-2">
                {[
                  ...STYLE_SUGGESTIONS,
                  ...form.styles.filter((s) => !STYLE_SUGGESTIONS.includes(s)),
                ].map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={form.styles.includes(s)}
                    onClick={() => toggleStyle(s)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-sm",
                      form.styles.includes(s)
                        ? "border-ink bg-ink text-paper"
                        : "border-line text-ink-soft hover:text-ink",
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <Input
                  value={newStyle}
                  maxLength={30}
                  placeholder="Eigener Stil"
                  aria-label="Eigener Stil"
                  onChange={(e) => setNewStyle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (newStyle.trim() && !form.styles.includes(newStyle.trim()))
                        set("styles", [...form.styles, newStyle.trim()]);
                      setNewStyle("");
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    if (newStyle.trim() && !form.styles.includes(newStyle.trim()))
                      set("styles", [...form.styles, newStyle.trim()]);
                    setNewStyle("");
                  }}
                >
                  Hinzufügen
                </Button>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Bilder</CardTitle>
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt="" className="size-16 rounded-full object-cover" />
              ) : (
                <div className="size-16 rounded-full bg-muted" />
              )}
              <ImageUpload
                avatar
                label={avatarUrl ? "Profilbild ändern" : "Profilbild hochladen"}
              />
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-medium">Arbeiten ({gallery.length})</p>
                <ImageUpload label="Bilder hinzufügen" multiple />
              </div>
              {gallery.length === 0 ? (
                <p className="text-sm text-ink-soft">Noch keine Bilder.</p>
              ) : (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {gallery.map((img, i) => (
                    <li
                      key={img.id}
                      className="group relative aspect-square overflow-hidden rounded-md bg-muted"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt="" className="size-full object-cover" />
                      <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 p-1 text-xs text-white">
                        <ImageAction
                          label="←"
                          title="Nach vorne"
                          disabled={i === 0}
                          run={() => moveProfileImageAction(img.id, -1)}
                        />
                        <ImageAction
                          label="Entfernen"
                          title="Entfernen"
                          confirm="Bild entfernen?"
                          run={() => deleteProfileImageAction(img.id)}
                        />
                        <ImageAction
                          label="→"
                          title="Nach hinten"
                          disabled={i === gallery.length - 1}
                          run={() => moveProfileImageAction(img.id, 1)}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-ink-soft">
                Nur Bilder, die du hier hochlädst, werden öffentlich. Kundenfotos aus NEEDL bleiben
                privat.
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Aussehen</CardTitle>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium">Akzentfarbe</p>
              <div className="flex flex-wrap items-center gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Farbe ${c}`}
                    aria-pressed={form.accentColor === c}
                    onClick={() => set("accentColor", c)}
                    className={cn(
                      "size-8 rounded-full ring-offset-2 ring-offset-surface",
                      form.accentColor === c && "ring-2 ring-ink",
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Eigene Farbe"
                  value={form.accentColor}
                  onChange={(e) => set("accentColor", e.target.value)}
                  className="size-8 cursor-pointer rounded-full border border-line bg-transparent"
                />
              </div>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Hintergrund</p>
              <Segmented
                options={[
                  { value: "LIGHT", label: "Hell" },
                  { value: "DARK", label: "Dunkel" },
                ]}
                value={form.theme}
                onChange={(v) => set("theme", v)}
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Schrift</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {FONTS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    aria-pressed={form.font === f.value}
                    onClick={() => set("font", f.value)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left",
                      form.font === f.value ? "border-ink bg-muted" : "border-line hover:bg-muted",
                    )}
                  >
                    <span className="block text-lg" style={{ fontFamily: f.css }}>
                      Aa Tattoo
                    </span>
                    <span className="text-xs text-ink-soft">{f.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Studio (optional)</CardTitle>
          <div className="space-y-4">
            <Field label="Name des Studios" htmlFor="studioName">
              <Input
                id="studioName"
                value={form.studioName}
                maxLength={80}
                onChange={(e) => set("studioName", e.target.value)}
              />
            </Field>
            <Field label="Adresse" htmlFor="studioAddress">
              <Textarea
                id="studioAddress"
                rows={2}
                value={form.studioAddress}
                maxLength={200}
                onChange={(e) => set("studioAddress", e.target.value)}
              />
            </Field>
            <Field label="Website" htmlFor="studioWebsite">
              <Input
                id="studioWebsite"
                value={form.studioWebsite}
                placeholder="https://"
                maxLength={200}
                onChange={(e) => set("studioWebsite", e.target.value)}
              />
            </Field>
          </div>
        </Card>

        <details className="rounded-xl border border-line bg-surface lg:hidden">
          <summary className="cursor-pointer p-4 text-sm font-medium">Vorschau anzeigen</summary>
          <div className="overflow-hidden rounded-b-xl border-t border-line">
            <PublicProfileView data={preview} action={requestPreview} />
          </div>
        </details>

        <div className="sticky bottom-4 z-10 flex items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-sm">
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Speichert …" : "Speichern"}
          </Button>
          {state && (
            <p
              role="status"
              className={cn(
                "text-sm",
                state.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600",
              )}
            >
              {state.message}
            </p>
          )}
        </div>
      </div>

      <div className="hidden lg:block">
        <div className="sticky top-6">
          <p className="mb-2 text-sm font-medium text-ink-soft">Vorschau</p>
          <div className="h-[720px] overflow-y-auto rounded-[2rem] border-8 border-ink/90 shadow-lg">
            <PublicProfileView data={preview} action={requestPreview} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-4 py-1.5 font-medium",
            value === o.value ? "bg-surface shadow-sm" : "text-ink-soft hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ImageAction({
  label,
  title,
  run,
  disabled,
  confirm: confirmText,
}: {
  label: string;
  title: string;
  run: () => Promise<ActionState>;
  disabled?: boolean;
  confirm?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      title={title}
      disabled={disabled || pending}
      onClick={() => {
        if (confirmText && !window.confirm(confirmText)) return;
        start(async () => {
          await run();
        });
      }}
      className="rounded px-1.5 py-0.5 hover:bg-white/20 disabled:opacity-30"
    >
      {label}
    </button>
  );
}

/** Uploads pictures as raw request bodies (JPG, PNG or WebP up to 10 MB each). */
function ImageUpload({
  label,
  avatar,
  multiple,
}: {
  label: string;
  avatar?: boolean;
  multiple?: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: File[]) {
    setBusy(true);
    setError(null);
    try {
      for (const file of files) {
        const res = await fetch(`/api/profile/images${avatar ? "?avatar=1" : ""}`, {
          method: "POST",
          headers: { "content-type": file.type || "application/octet-stream" },
          body: file,
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setError(json.error ?? "Upload fehlgeschlagen.");
          break;
        }
      }
      router.refresh();
    } catch {
      setError("Upload fehlgeschlagen. Bitte erneut versuchen.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={multiple}
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) void upload(files);
        }}
      />
      <Button
        type="button"
        variant="secondary"
        className="px-3 py-1.5 text-sm"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? "Lädt hoch …" : label}
      </Button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
