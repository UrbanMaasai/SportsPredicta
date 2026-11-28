import type { Fixture, JackpotKind, Outcome, StrategyId } from "./types";
import { RULES } from "./jackpot";
import { oddsFromStrength } from "./fixtures";
import { enrichFixture } from "./form";
import { NEUTRAL_ODDS } from "./parser";
import { impliedProbabilities } from "./odds";
import { hash, rng } from "./random";
import { buildStrategy } from "./strategies";

export interface HistoricalRound {
  id: string;
  kind: JackpotKind;
  date: string;
  fixtures: Fixture[];
  results: Record<string, Outcome>;
  /** Paid prize per winning line, keyed by tier. 0 = rolled over / no winners. */
  payouts: Record<number, number>;
  /** "verified": imported official archive; "entered": results you entered for a coupon; "simulated": model-drawn. */
  provenance: "verified" | "entered" | "simulated";
}

export interface BacktestRound {
  roundId: string;
  date: string;
  correct: number;
  legs: number;
  tierHit: number | null;
  cost: number;
  payout: number;
}

export interface BacktestSummary {
  strategy: StrategyId;
  rounds: BacktestRound[];
  hitRate: number; // correct picks / legs
  avgCorrect: number;
  bestCorrect: number;
  tierHits: Record<number, number>;
  totalCost: number;
  totalPayout: number;
  roi: number;
}

export function runBacktest(archive: HistoricalRound[], strategy: StrategyId, doubles = 0): BacktestSummary {
  const tierHits: Record<number, number> = {};
  const rounds: BacktestRound[] = archive.map((r) => {
    const rules = RULES[r.kind];
    const sel = buildStrategy(strategy, r.fixtures, Math.min(doubles, rules.maxDoubles));
    const correct = r.fixtures.filter((f) => r.results[f.id] && (sel[f.id] ?? []).includes(r.results[f.id])).length;
    const tiers = [rules.legs, ...rules.subTiers].sort((a, b) => b - a);
    const tierHit = tiers.find((t) => correct >= t) ?? null;
    if (tierHit) tierHits[tierHit] = (tierHits[tierHit] ?? 0) + 1;
    const lines = r.fixtures.reduce((a, f) => a * Math.max(1, sel[f.id]?.length ?? 1), 1);
    return {
      roundId: r.id,
      date: r.date,
      correct,
      legs: r.fixtures.length,
      tierHit,
      cost: lines * rules.stake,
      payout: tierHit ? r.payouts[tierHit] ?? 0 : 0,
    };
  });
  const totalLegs = rounds.reduce((s, r) => s + r.legs, 0);
  const totalCorrect = rounds.reduce((s, r) => s + r.correct, 0);
  const totalCost = rounds.reduce((s, r) => s + r.cost, 0);
  const totalPayout = rounds.reduce((s, r) => s + r.payout, 0);
  return {
    strategy,
    rounds,
    hitRate: totalLegs ? totalCorrect / totalLegs : 0,
    avgCorrect: rounds.length ? totalCorrect / rounds.length : 0,
    bestCorrect: rounds.reduce((m, r) => Math.max(m, r.correct), 0),
    tierHits,
    totalCost,
    totalPayout,
    roi: totalCost ? (totalPayout - totalCost) / totalCost : 0,
  };
}

const TEAMS = [
  "Arsenal", "Chelsea", "Everton", "Fulham", "Leeds", "Burnley", "Sevilla", "Getafe", "Valencia", "Roma", "Lazio",
  "Torino", "Genoa", "Mainz", "Bochum", "Lyon", "Nice", "Lens", "Nantes", "Ajax", "Twente", "Braga", "Porto", "Celtic",
  "Rangers", "Hearts", "Anderlecht", "Genk", "Basel", "Young Boys", "Salzburg", "Rapid Wien", "Malmo", "Molde",
];

/**
 * Simulated archive: rounds drawn from the same market model, results sampled from the
 * margin-free probabilities. Used for demonstrating the backtester until verified official
 * results are imported. Never presented as real payouts.
 */
export function simulatedArchive(kind: JackpotKind, rounds = 12, now = new Date()): HistoricalRound[] {
  const rules = RULES[kind];
  return Array.from({ length: rounds }, (_, k) => {
    const date = new Date(now);
    date.setDate(date.getDate() - 7 * (k + 1));
    const id = `${kind}-sim-${k + 1}`;
    const r = rng(hash(id));
    const fixtures: Fixture[] = [];
    const results: Record<string, Outcome> = {};
    for (let i = 0; i < rules.legs; i++) {
      const h = TEAMS[Math.floor(r() * TEAMS.length)];
      let a = TEAMS[Math.floor(r() * TEAMS.length)];
      if (a === h) a = TEAMS[(TEAMS.indexOf(h) + 1) % TEAMS.length];
      const odds = oddsFromStrength(0.3 + r() * 0.6, 0.3 + r() * 0.6, r());
      const f = enrichFixture({
        id: `${id}-${i + 1}`,
        leg: i + 1,
        home: h,
        away: a,
        league: "Archive",
        kickoff: date.toISOString(),
        odds,
        source: "seed",
      });
      fixtures.push(f);
      const p = impliedProbabilities(odds);
      const x = r();
      results[f.id] = x < p["1"] ? "1" : x < p["1"] + p.X ? "X" : "2";
    }
    const payouts: Record<number, number> = {};
    const tiers = [rules.legs, ...rules.subTiers];
    for (const t of tiers) payouts[t] = Math.round((t === rules.legs ? 0 : 20_000 * 3 ** (t - 13)) * (0.6 + r()));
    return { id, kind, date: date.toISOString(), fixtures, results, payouts, provenance: "simulated" as const };
  });
}

const isOutcome = (v: unknown): v is Outcome => v === "1" || v === "X" || v === "2";

/**
 * Validate an imported archive (JSON) and coerce it to HistoricalRound[] marked as verified.
 * Results may be keyed by fixture id or by leg number ("1".."17"), or given as a code such as "1X2X…".
 * Fixtures without valid odds are kept and flagged, like imported coupons.
 */
export function parseArchive(json: unknown): HistoricalRound[] {
  const list = Array.isArray(json) ? json : Array.isArray((json as { rounds?: unknown })?.rounds) ? (json as { rounds: unknown[] }).rounds : null;
  if (!list) throw new Error("Archive must be an array of rounds.");
  return list.map((raw, i) => {
    const r = (raw ?? {}) as Partial<HistoricalRound>;
    const res = (raw as { results?: unknown } | null)?.results;
    if (!r.kind || !(r.kind in RULES)) throw new Error(`Round ${i + 1}: unknown kind.`);
    if (!Array.isArray(r.fixtures) || r.fixtures.length === 0 || !res) throw new Error(`Round ${i + 1}: missing fixtures or results.`);
    const roundId = String(r.id ?? `import-${i + 1}`);
    const fixtures = r.fixtures.map((f, j) => {
      const o = (f ?? {}) as Partial<Fixture>;
      if (typeof o.home !== "string" || typeof o.away !== "string") throw new Error(`Round ${i + 1}, leg ${j + 1}: missing team names.`);
      const odds = o.odds && [o.odds.home, o.odds.draw, o.odds.away].every((n) => Number.isFinite(n) && n > 1) ? o.odds : undefined;
      const fx = enrichFixture({
        id: String(o.id ?? `${roundId}-${j + 1}`),
        leg: j + 1,
        home: o.home,
        away: o.away,
        league: typeof o.league === "string" ? o.league : "—",
        kickoff: typeof o.kickoff === "string" ? o.kickoff : (r.date ?? new Date().toISOString()),
        odds: odds ?? NEUTRAL_ODDS,
        source: "import",
        homeForm: o.homeForm,
        awayForm: o.awayForm,
      });
      return odds ? fx : { ...fx, oddsMissing: true };
    });
    const results: Record<string, Outcome> = {};
    if (typeof res === "string") {
      const code = res.toUpperCase().replace(/^[A-Z]+#/, "").replace(/[^1X2]/g, "");
      [...code].slice(0, fixtures.length).forEach((c, j) => (results[fixtures[j].id] = c as Outcome));
    } else if (typeof res === "object" && res) {
      for (const [k, v] of Object.entries(res as Record<string, unknown>)) {
        const val = typeof v === "string" ? v.toUpperCase() : v;
        if (!isOutcome(val)) continue;
        const f = fixtures.find((x) => x.id === k) ?? (/^\d+$/.test(k) ? fixtures[Number(k) - 1] : undefined);
        if (f) results[f.id] = val;
      }
    }
    if (Object.keys(results).length === 0) throw new Error(`Round ${i + 1}: no valid results (use 1, X or 2).`);
    const payouts: Record<number, number> = {};
    for (const [k, v] of Object.entries((r.payouts ?? {}) as Record<string, unknown>)) {
      if (Number.isFinite(Number(k)) && typeof v === "number" && Number.isFinite(v) && v >= 0) payouts[Number(k)] = v;
    }
    return {
      id: roundId,
      kind: r.kind,
      date: typeof r.date === "string" ? r.date : (fixtures[0]?.kickoff ?? new Date().toISOString()),
      fixtures,
      results,
      payouts,
      provenance: "verified" as const,
    };
  });
}

/** Archive rounds oldest first, so charts read left to right in time. */
export function chronological(rounds: HistoricalRound[]): HistoricalRound[] {
  return [...rounds].sort((a, b) => a.date.localeCompare(b.date));
}
