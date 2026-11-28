import type { Fixture, Selections, Slip } from "./types";
import { RULES, combinations, type JackpotRules } from "./jackpot";
import { gradeSlip, type Results } from "./results";

/**
 * Prize won by a slip once every result is in. Each combination line pays only the highest tier it
 * reaches, at the published prize per winning line. Unknown payouts count as 0.
 */
export function slipWinnings(
  selections: Selections,
  fixtures: Fixture[],
  results: Results,
  rules: JackpotRules,
  payouts: Record<number, number>,
): number {
  const g = gradeSlip(selections, fixtures, results, rules);
  const tiers = [rules.legs, ...rules.subTiers].sort((a, b) => b - a);
  let won = 0;
  tiers.forEach((t, i) => {
    const above = i === 0 ? 0 : g.linesAtTier[tiers[i - 1]];
    won += (g.linesAtTier[t] - above) * (payouts[t] ?? 0);
  });
  return won;
}

/** Stake for a slip at the jackpot's price per line. */
export function slipStake(slip: Pick<Slip, "kind" | "selections">, fixtures?: Fixture[]): number {
  const rules = RULES[slip.kind];
  const lines = fixtures
    ? combinations(slip.selections, fixtures)
    : Object.values(slip.selections).reduce((a, p) => a * Math.max(1, p.length), 1);
  return lines * rules.stake;
}

/** A round as the bankroll needs it: the coupon's fixtures plus any results and payouts entered. */
export interface SettlementRound {
  fixtures: Fixture[];
  results: Results;
  payouts: Record<number, number>;
}

export interface LedgerEntry {
  slipId: string;
  name: string;
  kind: Slip["kind"];
  couponId: string;
  placedAt: string;
  stake: number;
  /** pending: results not all in, or the coupon isn't on this device. */
  status: "pending" | "settled";
  /** Prize won; 0 while pending. */
  won: number;
  /** True when the round is settled but some tier this slip reached has no payout entered. */
  payoutMissing: boolean;
}

/** Every slip marked as placed, newest first, graded against the rounds kept on this device. */
export function buildLedger(slips: Slip[], rounds: Record<string, SettlementRound>): LedgerEntry[] {
  return slips
    .filter((s): s is Slip & { placedAt: string } => typeof s.placedAt === "string")
    .map((s) => {
      const rules = RULES[s.kind];
      const round = rounds[s.couponId];
      const settled = Boolean(round && round.fixtures.length > 0 && round.fixtures.every((f) => round.results[f.id]));
      let won = 0;
      let payoutMissing = false;
      if (round && settled) {
        won = slipWinnings(s.selections, round.fixtures, round.results, rules, round.payouts);
        const g = gradeSlip(s.selections, round.fixtures, round.results, rules);
        payoutMissing = g.tierHit !== null && !(round.payouts[g.tierHit] > 0);
      }
      return {
        slipId: s.id,
        name: s.name,
        kind: s.kind,
        couponId: s.couponId,
        placedAt: s.placedAt,
        stake: s.stake ?? slipStake(s, round?.fixtures),
        status: settled ? ("settled" as const) : ("pending" as const),
        won,
        payoutMissing,
      };
    })
    .sort((a, b) => (a.placedAt < b.placedAt ? 1 : -1));
}

/** "2026-11" for a timestamp, in Nairobi time (UTC+3), which is when SportPesa's month turns over. */
export function monthKey(iso: string | number | Date): string {
  const d = new Date(new Date(iso).getTime() + 3 * 3_600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export interface PeriodSummary {
  staked: number;
  won: number;
  net: number;
  placed: number;
  pending: number;
}

export function summarize(entries: LedgerEntry[]): PeriodSummary {
  const staked = entries.reduce((s, e) => s + e.stake, 0);
  const won = entries.reduce((s, e) => s + e.won, 0);
  return { staked, won, net: won - staked, placed: entries.length, pending: entries.filter((e) => e.status === "pending").length };
}

/** Entries grouped by month, newest month first. */
export function byMonth(entries: LedgerEntry[]): { month: string; summary: PeriodSummary }[] {
  const groups = new Map<string, LedgerEntry[]>();
  for (const e of entries) {
    const k = monthKey(e.placedAt);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([month, list]) => ({ month, summary: summarize(list) }));
}

export interface LimitCheck {
  /** Spent this month before the new stake. */
  spent: number;
  limit: number | null;
  /** Left this month before the new stake; null without a limit. */
  remaining: number | null;
  /** True when adding `extra` would go past the limit. */
  exceeds: boolean;
}

export function checkLimit(entries: LedgerEntry[], limit: number | null, extra = 0, now: Date | number = Date.now()): LimitCheck {
  const month = monthKey(now);
  const spent = entries.filter((e) => monthKey(e.placedAt) === month).reduce((s, e) => s + e.stake, 0);
  if (!limit || limit <= 0) return { spent, limit: null, remaining: null, exceeds: false };
  return { spent, limit, remaining: Math.max(0, limit - spent), exceeds: spent + extra > limit };
}

/** Mark a slip as placed (or not). Returns a copy without undefined fields, so it can be stored in Firestore. */
export function setPlaced(slip: Slip, placed: boolean, at = new Date().toISOString(), fixtures?: Fixture[]): Slip {
  const { placedAt: _p, stake: _s, ...rest } = slip;
  void _p;
  void _s;
  return placed ? { ...rest, placedAt: at, stake: slipStake(slip, fixtures), updatedAt: at } : { ...rest, updatedAt: at };
}
