"use client";

import { useSyncExternalStore } from "react";

/**
 * Theme without a provider: the choice lives in localStorage ("light", "dark" or absent for
 * system) and the applied theme is the `dark` class on <html>, set before first paint by the
 * inline script in the root layout.
 */
export type ThemeChoice = "light" | "dark" | "system";

const KEY = "theme";
const EVENT = "cca-theme";

export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('${KEY}');var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}})()`;

function readChoice(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

function apply(choice: ThemeChoice) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* private mode: still apply for this page */
  }
  apply(choice);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readChoice() === "system") apply("system");
    cb();
  };
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  mql.addEventListener("change", onSystem);
  return () => {
    obs.disconnect();
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
    mql.removeEventListener("change", onSystem);
  };
}

/** The saved choice and the theme actually applied (null during server render). */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readChoice, () => "system" as ThemeChoice);
  const resolved = useSyncExternalStore(
    subscribe,
    () => (document.documentElement.classList.contains("dark") ? "dark" : "light"),
    () => null,
  );
  return { theme, resolvedTheme: resolved, setTheme };
}
