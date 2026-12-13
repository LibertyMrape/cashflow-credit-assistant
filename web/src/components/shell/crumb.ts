"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * The label of the last breadcrumb on detail pages (an application reference, a merchant
 * name). Pages publish it with useCrumb(label); the header reads it with useCrumbLabel().
 */
let label: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (label === next) return;
  label = next;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useCrumbLabel() {
  return useSyncExternalStore(
    subscribe,
    () => label,
    () => null,
  );
}

export function useCrumb(next: string | null | undefined) {
  useEffect(() => {
    set(next ?? null);
    return () => set(null);
  }, [next]);
}
