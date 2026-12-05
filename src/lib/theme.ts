import { useSyncExternalStore } from "react";

/**
 * Light / dark appearance. "system" follows the device setting and changes with it. The resolved theme is set as
 * `data-theme` on <html>; index.css swaps the colour tokens for it. index.html applies the saved choice before
 * the app loads so the page never flashes the wrong colours.
 */
export type ThemePref = "system" | "light" | "dark";
export type Theme = "light" | "dark";

const KEY = "sp.theme.v1";
const listeners = new Set<() => void>();

function saved(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    /* storage unavailable */
  }
  return "system";
}

const systemDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

let pref: ThemePref = saved();
let snapshot = { pref, theme: resolve(pref) };

function resolve(p: ThemePref): Theme {
  return p === "system" ? (systemDark() ? "dark" : "light") : p;
}

function apply() {
  const theme = resolve(pref);
  if (snapshot.pref !== pref || snapshot.theme !== theme) snapshot = { pref, theme };
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }
  listeners.forEach((l) => l());
}

apply();
if (typeof matchMedia === "function") {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener?.("change", () => pref === "system" && apply());
}

export function setThemePref(next: ThemePref): void {
  pref = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* keep for this visit */
  }
  apply();
}

export function getTheme(): { pref: ThemePref; theme: Theme } {
  return snapshot;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** The saved preference and the theme actually showing; re-renders when either changes. */
export function useTheme(): { pref: ThemePref; theme: Theme } {
  return useSyncExternalStore(subscribe, getTheme, getTheme);
}
