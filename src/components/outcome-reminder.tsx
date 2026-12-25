"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const SHOWN_KEY = "needl-outcome-reminder";

/**
 * Popup on app start for tattooers with overdue consultation outcomes. Once per app start
 * (sessionStorage), never on the consultations page itself.
 */
export function OutcomeReminder({ count, oldestDays }: { count: number; oldestDays: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (pathname.startsWith("/consultations")) return;
    try {
      if (sessionStorage.getItem(SHOWN_KEY)) return;
      sessionStorage.setItem(SHOWN_KEY, "1");
    } catch {
      // Private mode without storage: show it anyway
    }
    ref.current?.showModal();
    // Only on the first page of the app start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      aria-labelledby="outcome-reminder-title"
      className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl backdrop:bg-black/40"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <h2 id="outcome-reminder-title" className="text-lg font-semibold">
        Offene Beratungen
      </h2>
      <p className="mt-2 text-sm text-ink-soft">
        {count === 1
          ? "Bei einer Beratung fehlt noch das Ergebnis"
          : `Bei ${count} Beratungen fehlt noch das Ergebnis`}
        {oldestDays >= 1 &&
          ` – die älteste ist ${oldestDays} ${oldestDays === 1 ? "Tag" : "Tage"} her`}
        . Bitte trag ein, wie es gelaufen ist und ob ein Tattoo-Termin daraus wurde, damit
        Auswertung und Abrechnung stimmen.
      </p>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={close}
          className="rounded-lg px-4 py-2 text-sm font-medium text-ink-soft hover:bg-muted hover:text-ink"
        >
          Später
        </button>
        <Link
          href="/consultations"
          onClick={close}
          className="rounded-lg bg-ink px-4 py-2 text-center text-sm font-medium text-paper hover:opacity-90"
        >
          Zu meinen offenen Beratungen
        </Link>
      </div>
    </dialog>
  );
}
