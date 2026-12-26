"use client";

import Link from "next/link";
import { Button } from "@/components/ui";
import { useState, useTransition } from "react";
import { consentLinkAction, sendConsentAction } from "@/app/(app)/consents/actions";

type Session = {
  id: string;
  sessionNumber: number;
  date: Date;
  cancelled: boolean;
  consentRecords: { id: string; token: string; submittedAt: Date | null }[];
};

const day = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short" });

/** "Einverständnis" per tattoo appointment: create/copy the customer's link, open the result. */
export function ConsentLinks({
  sessions,
  canEdit,
  phoneE164,
}: {
  sessions: Session[];
  canEdit: boolean;
  phoneE164: string | null;
}) {
  const active = sessions.filter((s) => !s.cancelled);
  if (!active.length) return null;
  return (
    <div className="rounded-lg border border-line p-3 text-sm">
      <p className="mb-2 font-medium">Einverständniserklärung</p>
      <ul className="space-y-2">
        {active.map((s) => (
          <ConsentRow
            key={s.id}
            session={s}
            canEdit={canEdit}
            phoneE164={phoneE164}
            multi={active.length > 1}
          />
        ))}
      </ul>
    </div>
  );
}

function ConsentRow({
  session,
  canEdit,
  phoneE164,
  multi,
}: {
  session: Session;
  canEdit: boolean;
  phoneE164: string | null;
  multi: boolean;
}) {
  const done = session.consentRecords.find((r) => r.submittedAt);
  const [url, setUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const label = multi ? `Termin ${session.sessionNumber} (${day.format(session.date)}): ` : "";

  const getLink = () =>
    start(async () => {
      const r = await consentLinkAction(session.id);
      if (!r.ok) return setMsg(r.message);
      setUrl(r.url);
      try {
        await navigator.clipboard.writeText(r.url);
        setMsg("Link kopiert.");
      } catch {
        setMsg(null);
      }
    });

  if (done)
    return (
      <li className="flex flex-wrap items-center gap-2">
        <span>
          {label}
          <span className="text-emerald-700">✓ ausgefüllt am {day.format(done.submittedAt!)}</span>
        </span>
        <Link href={`/consents/${done.id}`} className="underline">
          ansehen
        </Link>
      </li>
    );

  const send = () =>
    start(async () => {
      const r = await sendConsentAction(session.id);
      setMsg(r.message);
    });

  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span>
          {label}
          <span className="text-ink-soft">
            {session.consentRecords.length
              ? "Link erzeugt, noch nicht ausgefüllt"
              : "noch nicht ausgefüllt"}
          </span>
        </span>
        {canEdit && phoneE164 && (
          <Button type="button" onClick={send} disabled={pending} className="px-3 py-1 text-xs">
            {pending ? "…" : "Einverständniserklärung senden"}
          </Button>
        )}
        {canEdit && (
          <button type="button" onClick={getLink} disabled={pending} className="underline">
            Link kopieren
          </button>
        )}
      </div>
      {url && (
        <input
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
          className="w-full rounded border border-line bg-muted px-2 py-1 text-xs"
        />
      )}
      {msg && <p className="text-xs text-ink-soft">{msg}</p>}
    </li>
  );
}
