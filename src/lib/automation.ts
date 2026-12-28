import { DEFAULT_AUTOMATION, type AutomationSettings } from "../domain/automation";
import { applyFetchedResults } from "../domain/results";
import { RULES } from "../domain/jackpot";
import { safeSources, type SourceLink } from "../domain/parser";
import { api } from "./api";
import { loadRounds, saveRoundResults, type StoredRound } from "./storage";

const KEY = "sp.automation.v1";

export function loadAutomation(): AutomationSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!raw || typeof raw !== "object") return DEFAULT_AUTOMATION;
    const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {});
    return {
      closeReminders: raw.closeReminders === true,
      autoResults: raw.autoResults === true,
      autoOdds: raw.autoOdds === true,
      fired: Array.isArray(raw.fired) ? raw.fired.filter((k: unknown) => typeof k === "string").slice(-200) : [],
      lastResults: obj(raw.lastResults),
      lastOdds: obj(raw.lastOdds),
    };
  } catch {
    return DEFAULT_AUTOMATION;
  }
}

export function saveAutomation(s: AutomationSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}

export type NotifyPermission = "granted" | "denied" | "default" | "unsupported";

export function notificationPermission(): NotifyPermission {
  return typeof Notification === "undefined" ? "unsupported" : (Notification.permission as NotifyPermission);
}

export async function requestNotifications(): Promise<NotifyPermission> {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission !== "default") return Notification.permission as NotifyPermission;
  try {
    return (await Notification.requestPermission()) as NotifyPermission;
  } catch {
    return "denied";
  }
}

/**
 * Show a system notification when allowed. Uses the service worker when there is one, since Android Chrome
 * only shows notifications through it; falls back to the page Notification API. Returns whether one was shown.
 */
export async function notify(title: string, body: string, tag: string): Promise<boolean> {
  if (notificationPermission() !== "granted") return false;
  const options: NotificationOptions = { body, tag, icon: "/icon-192.png", badge: "/icon-192.png" };
  try {
    const reg = typeof navigator !== "undefined" && navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) {
      await reg.showNotification(title, options);
      return true;
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export interface FetchedRound {
  rounds: Record<string, StoredRound>;
  /** Results filled that you hadn't entered. */
  filled: number;
  payoutsFilled: number;
  sources: SourceLink[];
  settled: boolean;
}

/**
 * Look up full-time scores and published payouts for a stored round and save them. Fills only legs you haven't
 * entered and payouts you haven't set; only kicked-off matches with a final score count. Shared by the Results
 * dialog and the automatic check.
 *
 * The search can take up to a minute, so the round is read again from storage once it returns: anything entered
 * in the meantime (by hand, or by another lookup) is kept, and only what is still empty is filled.
 */
export async function fetchRoundResults(round: StoredRound, now = Date.now()): Promise<FetchedRound> {
  const rules = RULES[round.coupon.kind];
  const fx = round.coupon.fixtures;
  const raw = await api.results(round.coupon.kind, fx.map((f) => ({ home: f.home, away: f.away, kickoff: f.kickoff })));
  const got = applyFetchedResults(raw, fx, [rules.legs, ...rules.subTiers], now);
  const latest = loadRounds()[round.coupon.id] ?? round;
  const fresh = Object.fromEntries(Object.entries(got.results).filter(([id]) => !latest.results[id]));
  const freshPayouts = Object.fromEntries(Object.entries(got.payouts).filter(([t]) => !latest.payouts[Number(t)]));
  const results = { ...latest.results, ...fresh };
  const rounds = saveRoundResults(round.coupon.id, results, { ...latest.payouts, ...freshPayouts });
  return {
    rounds,
    filled: Object.keys(fresh).length,
    payoutsFilled: Object.keys(freshPayouts).length,
    sources: safeSources(raw.sources),
    settled: fx.every((f) => results[f.id]),
  };
}
