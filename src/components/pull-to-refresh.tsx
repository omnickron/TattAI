"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/** Pull distance (px) that triggers the refresh. */
const THRESHOLD = 70;
const MAX_PULL = 110;

/** Installed app (home screen): browsers offer no pull-to-refresh there. */
function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** A scrollable box between the finger and the page that is not at its top (e.g. a chat). */
function insideScrolledBox(target: EventTarget | null) {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    const style = getComputedStyle(el);
    if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
      // column-reverse boxes (chat) start at the bottom: scrollTop is 0 there, but negative
      // when scrolled up – only "at the very top" counts
      const reversed = style.flexDirection === "column-reverse";
      const atTop = reversed
        ? Math.abs(el.scrollTop) + el.clientHeight >= el.scrollHeight - 1
        : el.scrollTop <= 0;
      if (!atTop) return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * "Nach unten ziehen zum Aktualisieren" for the installed app: pulling down at the top of
 * the page reloads the page's data (server components), like a native app.
 */
export function PullToRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [refreshing, startRefresh] = useTransition();
  const start = useRef<{ y: number; x: number } | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    if (!isStandalone()) return;
    const onStart = (e: TouchEvent) => {
      if (window.scrollY > 0 || e.touches.length !== 1 || insideScrolledBox(e.target)) {
        start.current = null;
        return;
      }
      start.current = { y: e.touches[0].clientY, x: e.touches[0].clientX };
    };
    const onMove = (e: TouchEvent) => {
      if (!start.current) return;
      const dy = e.touches[0].clientY - start.current.y;
      const dx = Math.abs(e.touches[0].clientX - start.current.x);
      if (dy <= 0 || dx > dy) {
        if (pullRef.current) setPull((pullRef.current = 0));
        return;
      }
      // Resistance: the indicator moves slower than the finger
      const value = Math.min(MAX_PULL, dy * 0.5);
      pullRef.current = value;
      setPull(value);
    };
    const onEnd = () => {
      if (pullRef.current >= THRESHOLD * 0.75) startRefresh(() => router.refresh());
      start.current = null;
      setPull((pullRef.current = 0));
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  const visible = pull > 4 || refreshing;
  const ready = pull >= THRESHOLD * 0.75;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center"
      style={{
        transform: `translateY(${refreshing ? 56 : Math.max(0, pull - 10)}px)`,
        transition: pull ? "none" : "transform 200ms ease-out",
        opacity: visible ? 1 : 0,
      }}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface shadow-md">
        <svg
          viewBox="0 0 24 24"
          className={refreshing ? "size-5 animate-spin" : "size-5"}
          style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" className={ready ? "text-ink" : ""} />
        </svg>
        <span className="sr-only">{refreshing ? "Wird aktualisiert" : ""}</span>
      </span>
    </div>
  );
}
