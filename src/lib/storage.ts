import type { Coupon, JackpotKind, Selections, Slip, StrategyId, StrategyRun } from "../domain/types";
import { pruneHistory, type OddsHistory } from "../domain/drift";
import type { Results } from "../domain/results";
import { DEFAULT_PRIZES, RULES, type PrizeTable } from "../domain/jackpot";

const KEY_SESSION = "sp.session.v1";
const KEY_SLIPS = "sp.slips.v1";
const KEY_ODDS = "sp.odds.v1";
const KEY_ROUNDS = "sp.rounds.v1";
const MAX_ROUNDS = 40;

export interface KindState {
  coupon: Coupon;
  selections: Selections;
  excluded: string[];
  strategy: StrategyId | "custom";
  doubles: number;
  /** Legs whose picks you locked: Generate, the budget optimiser and other tools leave them as they are. */
  locked?: string[];
  /** Your own notes per leg (fixture id → text), kept with the coupon. */
  notes?: Record<string, string>;
}

export interface Session {
  kind: JackpotKind;
  view: string;
  byKind: Partial<Record<JackpotKind, KindState>>;
  savedAt: string;
}

function safeGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

const fullListeners = new Set<() => void>();
/** Be told when a save failed because this browser's storage is full (after trying to make room). */
export function onStorageFull(cb: () => void): () => void {
  fullListeners.add(cb);
  return () => fullListeners.delete(cb);
}

const isQuotaError = (e: unknown) =>
  e instanceof DOMException && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014);

/**
 * Save a value. When storage is full, the odds-drift history (the least important thing kept: it rebuilds from
 * later odds refreshes) is dropped to make room and the save is tried once more; if it still fails, listeners are
 * told, so the app can say so instead of claiming it saved. Storage that is simply unavailable (a private window)
 * fails quietly: the app keeps working in memory for the visit.
 */
function safeSet(key: string, value: unknown): boolean {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(key, text);
    return true;
  } catch (e) {
    if (!isQuotaError(e)) return false;
    if (key !== KEY_ODDS) {
      try {
        localStorage.removeItem(KEY_ODDS);
        localStorage.setItem(key, text);
        return true;
      } catch {
        /* still full */
      }
    }
    fullListeners.forEach((l) => l());
    return false;
  }
}

export function loadSession(): Session | null {
  const s = safeGet<Session>(KEY_SESSION);
  if (!s || typeof s !== "object" || !s.byKind) return null;
  return s;
}

export function saveSession(s: Session): void {
  safeSet(KEY_SESSION, s);
}

export function loadLocalSlips(): Slip[] {
  const s = safeGet<unknown[]>(KEY_SLIPS);
  // Older or hand-edited entries that the screens can't use are left out rather than crashing a dialog.
  return Array.isArray(s) ? repairAll(s) : [];
}

export function saveLocalSlip(slip: Slip): Slip[] {
  const all = [slip, ...loadLocalSlips().filter((s) => s.id !== slip.id)].slice(0, 200);
  safeSet(KEY_SLIPS, all);
  return all;
}

export function deleteLocalSlip(id: string): Slip[] {
  const all = loadLocalSlips().filter((s) => s.id !== id);
  safeSet(KEY_SLIPS, all);
  return all;
}

/** Merge local and remote slips; the most recently updated copy wins. */
export function mergeSlips(a: Slip[], b: Slip[]): Slip[] {
  const map = new Map<string, Slip>();
  for (const s of [...a, ...b]) {
    const cur = map.get(s.id);
    if (!cur || cur.updatedAt < s.updatedAt) map.set(s.id, s);
  }
  return [...map.values()].sort((x, y) => (x.updatedAt < y.updatedAt ? 1 : -1));
}

export function loadOddsHistory(): OddsHistory {
  const h = safeGet<OddsHistory>(KEY_ODDS);
  return h && typeof h === "object" ? pruneHistory(h) : {};
}

export function saveOddsHistory(h: OddsHistory): void {
  safeSet(KEY_ODDS, pruneHistory(h));
}

/** A real coupon kept after kickoff so it can be settled, with any results entered for it. */
export interface StoredRound {
  coupon: Coupon;
  results: Results;
  /** Prize per winning line by tier, as published after the round. */
  payouts: Record<number, number>;
  updatedAt: string;
}

export function loadRounds(): Record<string, StoredRound> {
  const r = safeGet<Record<string, StoredRound>>(KEY_ROUNDS);
  return r && typeof r === "object" ? r : {};
}

function saveRounds(rounds: Record<string, StoredRound>): Record<string, StoredRound> {
  // Keep the most recent coupons by first kickoff.
  const kept = Object.entries(rounds)
    .sort(([, a], [, b]) => (b.coupon.fixtures[0]?.kickoff ?? "").localeCompare(a.coupon.fixtures[0]?.kickoff ?? ""))
    .slice(0, MAX_ROUNDS);
  const out = Object.fromEntries(kept);
  safeSet(KEY_ROUNDS, out);
  return out;
}

/** Remember a real (non-sample) coupon so it can be settled after kickoff. Existing results are kept. */
export function rememberCoupon(coupon: Coupon): void {
  if (coupon.fixtures.length === 0 || coupon.fixtures.every((f) => f.source === "seed")) return;
  const rounds = loadRounds();
  const cur = rounds[coupon.id];
  rounds[coupon.id] = { coupon, results: cur?.results ?? {}, payouts: cur?.payouts ?? {}, updatedAt: new Date().toISOString() };
  saveRounds(rounds);
}

export function saveRoundResults(couponId: string, results: Results, payouts: Record<number, number>): Record<string, StoredRound> {
  const rounds = loadRounds();
  const cur = rounds[couponId];
  if (!cur) return rounds;
  rounds[couponId] = { ...cur, results, payouts, updatedAt: new Date().toISOString() };
  return saveRounds(rounds);
}

const KEY_RUNS = "sp.strategy-history.v1";
export const MAX_RUNS = 100;

export function loadRuns(): StrategyRun[] {
  const r = safeGet<StrategyRun[]>(KEY_RUNS);
  return Array.isArray(r) ? r : [];
}

export function saveRun(run: StrategyRun): StrategyRun[] {
  const all = mergeRuns([run], loadRuns());
  safeSet(KEY_RUNS, all);
  return all;
}

/** Union by id, newest first, capped. */
export function mergeRuns(a: StrategyRun[], b: StrategyRun[]): StrategyRun[] {
  const map = new Map<string, StrategyRun>();
  for (const r of [...a, ...b]) if (!map.has(r.id)) map.set(r.id, r);
  return [...map.values()].sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, MAX_RUNS);
}

/** Keep a round entered by hand (coupon plus results). Replaces any earlier copy with the same id. */
export function saveSettledRound(coupon: Coupon, results: Results, payouts: Record<number, number> = {}): Record<string, StoredRound> {
  const rounds = loadRounds();
  rounds[coupon.id] = { coupon, results, payouts, updatedAt: new Date().toISOString() };
  return saveRounds(rounds);
}

export function deleteRound(couponId: string): Record<string, StoredRound> {
  const rounds = loadRounds();
  delete rounds[couponId];
  return saveRounds(rounds);
}

const KEY_BANKROLL = "sp.bankroll.v1";

export interface BankrollSettings {
  /** Monthly spending limit in KES; null = none. */
  monthlyLimit: number | null;
}

export function loadBankroll(): BankrollSettings {
  const b = safeGet<BankrollSettings>(KEY_BANKROLL);
  const n = Number(b?.monthlyLimit);
  return { monthlyLimit: Number.isFinite(n) && n > 0 ? n : null };
}

export function saveBankroll(b: BankrollSettings): void {
  safeSet(KEY_BANKROLL, b);
}

// ---------- Backup and restore ----------

const KEY_PRIZES = "sp.prizes.v1";
export const BACKUP_SCHEMA = "sportspredicta.backup/v1";

export interface Backup {
  schema: typeof BACKUP_SCHEMA;
  exportedAt: string;
  slips: Slip[];
  runs: StrategyRun[];
  rounds: Record<string, StoredRound>;
  bankroll: BankrollSettings;
  prizes: unknown;
}

/** Everything worth keeping from this device: saved slips, strategy history, rounds, bankroll and prize settings. */
export function exportBackup(now = new Date()): Backup {
  return {
    schema: BACKUP_SCHEMA,
    exportedAt: now.toISOString(),
    slips: loadLocalSlips(),
    runs: loadRuns(),
    rounds: loadRounds(),
    bankroll: loadBankroll(),
    prizes: safeGet<unknown>(KEY_PRIZES),
  };
}

export interface RestoreSummary {
  slips: number;
  runs: number;
  rounds: number;
  /** True when the backup's spending limit or prize pools were applied (this device had none). */
  settings: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const STRATEGY_IDS = new Set(["favorites", "balanced", "bold", "custom"]);
/**
 * A slip the screens can use as it is. Restoring one puts its `excluded` and `strategy` straight into the jackpot
 * state and grades its `lines` leg by leg, so those must be well formed too, not only the picks.
 */
export const isSlip = (v: unknown): v is Slip =>
  isObj(v) &&
  typeof v.name === "string" &&
  typeof v.strategy === "string" &&
  STRATEGY_IDS.has(v.strategy) &&
  Array.isArray(v.excluded) &&
  v.excluded.every((x) => typeof x === "string") &&
  hasSlipCore(v);

/** The parts of a slip that can't be guessed: identity, jackpot, picks and any reduced lines. */
function hasSlipCore(v: Record<string, unknown>): boolean {
  return (
    typeof v.id === "string" &&
    (v.kind === "MJP17" || v.kind === "MID13") &&
    typeof v.couponId === "string" &&
    typeof v.updatedAt === "string" &&
    isObj(v.selections) &&
    Object.values(v.selections).every((p) => Array.isArray(p) && p.every((o) => o === "1" || o === "X" || o === "2")) &&
    (v.lines === undefined ||
      (Array.isArray(v.lines) &&
        v.lines.length > 0 &&
        v.lines.every((l) => typeof l === "string" && l.length === RULES[v.kind as JackpotKind].legs && /^[1X2]+$/.test(l))))
  );
}

/**
 * A stored or restored slip made usable: a missing name, strategy or exclusion list (older or hand-edited data)
 * gets a safe default instead of losing the slip; one whose picks, jackpot or reduced lines are wrong is left out.
 */
export function repairSlip(v: unknown): Slip | null {
  if (!isObj(v) || !hasSlipCore(v)) return null;
  const fixed = {
    ...v,
    name: typeof v.name === "string" && v.name.trim() ? v.name : "Slip",
    strategy: typeof v.strategy === "string" && STRATEGY_IDS.has(v.strategy) ? v.strategy : "custom",
    excluded: Array.isArray(v.excluded) ? v.excluded.filter((x): x is string => typeof x === "string") : [],
  };
  return isSlip(fixed) ? fixed : null;
}
const repairAll = (list: unknown[]) => list.map(repairSlip).filter((s): s is Slip => s !== null);
const isRun = (v: unknown): v is StrategyRun => isObj(v) && typeof v.id === "string" && typeof v.at === "string" && typeof v.strategy === "string";
const isPrice = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 1;
/** A stored fixture must have the fields the screens format: text names and kickoff, numeric odds, list-shaped form. */
export const isFixture = (f: unknown) =>
  isObj(f) &&
  typeof f.id === "string" &&
  typeof f.home === "string" &&
  typeof f.away === "string" &&
  typeof f.kickoff === "string" &&
  typeof f.league === "string" &&
  isObj(f.odds) &&
  [f.odds.home, f.odds.draw, f.odds.away].every(isPrice) &&
  Array.isArray(f.homeForm) &&
  Array.isArray(f.awayForm) &&
  Array.isArray(f.h2h);
const isRound = (v: unknown): v is StoredRound =>
  isObj(v) &&
  isObj(v.coupon) &&
  typeof v.coupon.id === "string" &&
  (v.coupon.kind === "MJP17" || v.coupon.kind === "MID13") &&
  Array.isArray(v.coupon.fixtures) &&
  v.coupon.fixtures.length > 0 &&
  v.coupon.fixtures.every(isFixture) &&
  isObj(v.results) &&
  Object.values(v.results).every((r) => r === "1" || r === "X" || r === "2");

/** Prize pools from a backup: tier → non-negative KES, at least one tier. */
function validPools(v: unknown): Record<number, number> | null {
  if (!isObj(v)) return null;
  const out: Record<number, number> = {};
  for (const [k, n] of Object.entries(v)) {
    const tier = Number(k);
    if (!Number.isInteger(tier) || tier < 1 || typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    out[tier] = n;
  }
  return Object.keys(out).length ? out : null;
}

const samePools = (a: Record<number, number> | undefined, b: Record<number, number>) =>
  !!a && Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => a[Number(k)] === v);

/**
 * Merge a backup into this device. Nothing is deleted: slips and rounds keep whichever copy was updated
 * last, strategy history is combined, and settings only fill in what this device doesn't have.
 */
export function restoreBackup(input: unknown): RestoreSummary {
  if (!isObj(input) || input.schema !== BACKUP_SCHEMA) throw new Error("This isn't a SportsPredicta backup file.");
  const slips = repairAll(Array.isArray(input.slips) ? input.slips : []);
  const runs = (Array.isArray(input.runs) ? input.runs : []).filter(isRun);
  const rounds = Object.values(isObj(input.rounds) ? input.rounds : {}).filter(isRound);

  const beforeSlips = new Map(loadLocalSlips().map((s) => [s.id, s.updatedAt]));
  const mergedSlips = mergeSlips(loadLocalSlips(), slips).slice(0, 200);
  safeSet(KEY_SLIPS, mergedSlips);
  const slipCount = mergedSlips.filter((s) => beforeSlips.get(s.id) !== s.updatedAt).length;

  const beforeRuns = new Set(loadRuns().map((r) => r.id));
  const mergedRuns = mergeRuns(loadRuns(), runs);
  safeSet(KEY_RUNS, mergedRuns);
  const runCount = mergedRuns.filter((r) => !beforeRuns.has(r.id)).length;

  const current = loadRounds();
  let roundCount = 0;
  for (const r of rounds) {
    const cur = current[r.coupon.id];
    if (!cur || (r.updatedAt ?? "") > (cur.updatedAt ?? "")) {
      current[r.coupon.id] = { coupon: r.coupon, results: r.results, payouts: isObj(r.payouts) ? r.payouts : {}, updatedAt: r.updatedAt ?? new Date().toISOString() };
      roundCount++;
    }
  }
  saveRounds(current);

  let settings = false;
  const limit = isObj(input.bankroll) ? Number(input.bankroll.monthlyLimit) : NaN;
  if (loadBankroll().monthlyLimit === null && Number.isFinite(limit) && limit > 0) {
    saveBankroll({ monthlyLimit: limit });
    settings = true;
  }
  // Prize pools: the app saves the defaults on first start, so "this device has none" means "still the defaults".
  // A jackpot's pools are taken from the backup only then, so figures entered on this device are never replaced.
  const incoming = isObj(input.prizes) ? input.prizes : {};
  const local = { ...DEFAULT_PRIZES, ...(safeGet<Record<string, PrizeTable>>(KEY_PRIZES) ?? {}) } as Record<JackpotKind, PrizeTable>;
  let prizesChanged = false;
  for (const kind of Object.keys(DEFAULT_PRIZES) as JackpotKind[]) {
    const pools = validPools(isObj(incoming[kind]) ? (incoming[kind] as Record<string, unknown>).pools : undefined);
    const untouched = samePools(local[kind]?.pools, DEFAULT_PRIZES[kind].pools);
    if (pools && untouched && !samePools(pools, DEFAULT_PRIZES[kind].pools)) {
      local[kind] = { pools };
      prizesChanged = true;
    }
  }
  if (prizesChanged) {
    safeSet(KEY_PRIZES, local);
    settings = true;
  }
  return { slips: slipCount, runs: runCount, rounds: roundCount, settings };
}
