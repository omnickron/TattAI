"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const THRESHOLD = 60; // px of horizontal travel that switches the period

/**
 * Swipe left/right (touch) to open the next/previous day or week. The content follows the
 * finger a little so the gesture is visible; vertical scrolling stays untouched.
 */
export function SwipeNav({
  prevHref,
  nextHref,
  children,
}: {
  prevHref: string;
  nextHref: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const start = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);
  const [dx, setDx] = useState(0);

  useEffect(() => {
    router.prefetch(prevHref);
    router.prefetch(nextHref);
  }, [router, prevHref, nextHref]);

  return (
    <div
      className="touch-pan-y"
      style={{
        transform: dx ? `translateX(${dx}px)` : undefined,
        transition: dx ? undefined : "transform 150ms ease-out",
      }}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) return;
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, horizontal: null };
      }}
      onTouchMove={(e) => {
        const s = start.current;
        if (!s) return;
        const x = e.touches[0].clientX - s.x;
        const y = e.touches[0].clientY - s.y;
        // Decide once per gesture whether it is a horizontal swipe or a scroll
        if (s.horizontal === null && Math.abs(x) + Math.abs(y) > 10)
          s.horizontal = Math.abs(x) > Math.abs(y) * 1.5;
        if (s.horizontal) setDx(Math.max(-120, Math.min(120, x * 0.5)));
      }}
      onTouchEnd={(e) => {
        const s = start.current;
        start.current = null;
        setDx(0);
        if (!s?.horizontal) return;
        const x = e.changedTouches[0].clientX - s.x;
        if (x <= -THRESHOLD) router.push(nextHref);
        else if (x >= THRESHOLD) router.push(prevHref);
      }}
      onTouchCancel={() => {
        start.current = null;
        setDx(0);
      }}
    >
      {children}
    </div>
  );
}
