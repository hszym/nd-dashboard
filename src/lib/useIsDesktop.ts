"use client";

import { useSyncExternalStore } from "react";

/** Wide screens (Tailwind `lg`) get the desktop layout; everything narrower keeps the swipe UI. */
const QUERY = "(min-width: 1024px)";

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/**
 * True on a desktop-width screen. Only for places whose structure differs between the two
 * (swipe pager vs tabs, carousel vs grid); plain styling uses `lg:` classes instead.
 * The server render (and first paint) assumes mobile.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  );
}
