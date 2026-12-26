"use client";

import { useActionState, useState } from "react";
import type { ProfileRequestResult } from "@/lib/profiles/requests";
import { requestAppointmentAction } from "./actions";

const field =
  "w-full rounded-xl border border-current/20 bg-transparent px-4 py-3 outline-none focus:border-[var(--accent)]";

/** "Termin anfragen": opens a short form; the studio answers via WhatsApp. */
export function RequestForm({ slug, consentText }: { slug: string; consentText: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ProfileRequestResult | null, FormData>(
    requestAppointmentAction.bind(null, slug),
    null,
  );

  if (state?.ok)
    return (
      <div role="status" className="rounded-xl border border-[var(--accent)] p-4 text-center">
        <p className="font-medium">Danke für deine Anfrage!</p>
        <p className="mt-1 text-sm opacity-75">Wir melden uns per WhatsApp bei dir.</p>
      </div>
    );

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="block w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-center font-medium text-[var(--on-accent)] hover:opacity-90"
      >
        Termin anfragen
      </button>
    );

  return (
    <form action={action} className="space-y-3 text-left">
      <input
        name="name"
        required
        maxLength={100}
        placeholder="Dein Name"
        autoComplete="name"
        className={field}
      />
      <input
        name="phone"
        required
        type="tel"
        placeholder="Handynummer (WhatsApp)"
        autoComplete="tel"
        className={field}
      />
      <input
        name="email"
        type="email"
        placeholder="E-Mail (optional)"
        autoComplete="email"
        className={field}
      />
      <textarea
        name="idea"
        rows={3}
        maxLength={2000}
        placeholder="Deine Idee: Motiv, Körperstelle, Größe … (optional)"
        className={field}
      />
      {/* Honeypot: invisible for people, filled by bots */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <label className="flex items-start gap-3 text-sm">
        <input
          name="consent"
          type="checkbox"
          required
          className="mt-1 size-4 accent-[var(--accent)]"
        />
        <span className="opacity-80">{consentText}</span>
      </label>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-red-500">
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="block w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-center font-medium text-[var(--on-accent)] hover:opacity-90 disabled:opacity-60"
      >
        {pending ? "Wird gesendet …" : "Anfrage senden"}
      </button>
    </form>
  );
}
