import type { Coupon } from "./types";
import type { Results } from "./results";
import { roundsAwaitingResults } from "./results";
import { RULES } from "./jackpot";

/** Opt-in background helpers. All off by default; each one is switched on from "Reminders & updates". */
export interface AutomationSettings {
  /** Notify 2 hours and 15 minutes before the first kickoff of a real coupon. */
  closeReminders: boolean;
  /** Look up results once a round has finished, then notify. */
  autoResults: boolean;
  /** Refresh market odds for the loaded coupon every few hours while it is open (feeds odds drift). */
  autoOdds: boolean;
  /** Reminder keys already shown, so each fires once. */
  fired: string[];
  /** Last automatic attempt per coupon id (ISO), for results and for odds. */
  lastResults: Record<string, string>;
  lastOdds: Record<string, string>;
}

export const DEFAULT_AUTOMATION: AutomationSettings = {
  closeReminders: false,
  autoResults: false,
  autoOdds: false,
  fired: [],
  lastResults: {},
  lastOdds: {},
};

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** Minimum time between automatic lookups for the same coupon (each one is a Gemini search). */
export const RESULTS_RETRY_MS = 3 * HOUR;
export const ODDS_REFRESH_MS = 3 * HOUR;

export interface Reminder {
  key: string;
  title: string;
  body: string;
}

const isReal = (c: Coupon) => c.fixtures.length > 0 && c.fixtures.some((f) => f.source !== "seed");
const firstKickoff = (c: Coupon) => {
  const known = c.fixtures.filter((f) => !f.kickoffEstimated).map((f) => new Date(f.kickoff).getTime());
  return known.length ? Math.min(...known) : null;
};

/**
 * Coupon-closing reminders due now for a real coupon: one 2 hours before the first kickoff and one 15 minutes
 * before. A reminder whose window has passed (for example the app was closed) is skipped, never sent late.
 */
export function dueCloseReminders(coupon: Coupon, now: number, fired: string[]): Reminder[] {
  if (!isReal(coupon)) return [];
  const ko = firstKickoff(coupon);
  if (ko === null || now >= ko) return [];
  const name = RULES[coupon.kind].name;
  const out: Reminder[] = [];
  const windows: [string, number, number, string][] = [
    ["2h", ko - 2 * HOUR, ko - 15 * MINUTE, "about 2 hours"],
    ["15m", ko - 15 * MINUTE, ko, "15 minutes"],
  ];
  for (const [tag, from, to, label] of windows) {
    const key = `close-${tag}:${coupon.id}`;
    if (now >= from && now < to && !fired.includes(key)) {
      out.push({ key, title: `${name} closes in ${label}`, body: `${coupon.title}: place your slip before the first kickoff.` });
    }
  }
  return out;
}

/** Finished rounds still missing results whose last automatic lookup (if any) was long enough ago. */
export function roundsToCheck<T extends { coupon: Coupon; results: Results }>(
  rounds: T[],
  now: number,
  last: Record<string, string>,
): T[] {
  return roundsAwaitingResults(rounds, now).filter((r) => {
    const at = last[r.coupon.id];
    return !at || now - new Date(at).getTime() >= RESULTS_RETRY_MS;
  });
}

/** Whether the loaded coupon is due an automatic odds refresh: real, not yet kicked off, not refreshed lately. */
export function oddsRefreshDue(coupon: Coupon, now: number, last: Record<string, string>): boolean {
  if (!isReal(coupon)) return false;
  const ko = firstKickoff(coupon);
  if (ko !== null && now >= ko) return false;
  const at = last[coupon.id];
  return !at || now - new Date(at).getTime() >= ODDS_REFRESH_MS;
}

/** Keep the bookkeeping small: forget reminder keys and timestamps for coupons no longer around. */
export function pruneAutomation(s: AutomationSettings, couponIds: string[]): AutomationSettings {
  const keep = new Set(couponIds);
  const pick = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).filter(([id]) => keep.has(id)));
  return { ...s, fired: s.fired.filter((k) => keep.has(k.slice(k.indexOf(":") + 1))), lastResults: pick(s.lastResults), lastOdds: pick(s.lastOdds) };
}
