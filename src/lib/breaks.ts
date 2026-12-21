import { useSyncExternalStore } from "react";

/**
 * "Take a break": a self-chosen pause from betting. While it runs, the app keeps showing coupons, results and
 * history, but pauses the steps that place a bet (SMS codes, Export, marking slips as placed). A break can be
 * extended but not ended early: that is what makes it useful.
 */
const KEY = "sp.break.v1";
const listeners = new Set<() => void>();
const DAY = 86_400_000;
export const BREAK_DAYS = [1, 7, 30] as const;

function read(): string | null {
  try {
    const v = localStorage.getItem(KEY);
    return v && !Number.isNaN(Date.parse(v)) ? v : null;
  } catch {
    return null;
  }
}

/** When the current break ends (ISO), or null when there is none. */
export function breakUntil(now = Date.now()): string | null {
  const v = read();
  return v && Date.parse(v) > now ? v : null;
}

/** Start a break of `days`, or extend the current one; never shortens it. Returns the end time. */
export function startBreak(days: number, now = Date.now()): string {
  const current = breakUntil(now);
  const end = new Date(Math.max(now + days * DAY, current ? Date.parse(current) : 0)).toISOString();
  try {
    localStorage.setItem(KEY, end);
    memory = null;
  } catch {
    memory = end; // storage unavailable: the break lasts for this visit
  }
  listeners.forEach((l) => l());
  return end;
}

// Only for browsers where saving failed; otherwise storage is the single source of truth.
let memory: string | null = null;
const snapshot = () => breakUntil() ?? (memory && Date.parse(memory) > Date.now() ? memory : null);

function subscribe(cb: () => void) {
  listeners.add(cb);
  // Another tab starting a break applies here too.
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  // Re-check every minute so a break that ends while the app is open lifts on its own.
  const timer = setInterval(cb, 60_000);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
    clearInterval(timer);
  };
}

/** The end of the current break (ISO), or null; re-renders when a break starts or ends. */
export function useBreak(): string | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
