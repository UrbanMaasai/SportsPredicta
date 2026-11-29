import type { Fixture, Outcome, Selections } from "./types";
import { impliedProbabilities } from "./odds";
import { hash, rng } from "./random";

export interface SimMatch {
  fixtureId: string;
  homeGoals: number[]; // minutes
  awayGoals: number[];
}

export interface MatchState {
  fixtureId: string;
  home: number;
  away: number;
  outcome: Outcome;
}

const MAX_GOALS = 10;
const FACT = Array.from({ length: MAX_GOALS + 1 }, (_, k) => (k === 0 ? 1 : Array.from({ length: k }, (_, i) => i + 1).reduce((a, b) => a * b, 1)));

/** Home win / draw / away win probabilities when goals are independent Poisson with these rates. */
const pmf = (rate: number) => FACT.map((f, k) => (Math.exp(-rate) * rate ** k) / f);

export function poisson1X2(home: number, away: number): Record<Outcome, number> {
  return outcomeProbs(pmf(home), pmf(away));
}

function outcomeProbs(ph: number[], pa: number[]): Record<Outcome, number> {
  // P(home win) = Σ_j P(away = j)·P(home > j), using a running total of the home distribution: O(n), not O(n²).
  let p1 = 0;
  let px = 0;
  let p2 = 0;
  let homeUpTo = 0;
  let awayUpTo = 0;
  for (let j = 0; j <= MAX_GOALS; j++) {
    homeUpTo += ph[j];
    px += ph[j] * pa[j];
    p1 += pa[j] * (1 - homeUpTo);
    awayUpTo += pa[j];
    p2 += ph[j] * (1 - awayUpTo);
  }
  const t = p1 + px + p2;
  return { "1": p1 / t, X: px / t, "2": p2 / t };
}

const rateCache = new Map<string, { home: number; away: number }>();

/**
 * Poisson goal rates whose home/draw/away chances match the market's margin-free probabilities as closely
 * as possible (least squares, coarse grid then a fine one around the best point). The earlier heuristic
 * fixed total goals near the league average, which underrated favourites by up to 11 points: a 1.20 home
 * favourite (78% by the market) won only 67% of simulated matches.
 */
export function goalRates(f: Fixture): { home: number; away: number } {
  const key = `${f.odds.home}|${f.odds.draw}|${f.odds.away}`;
  const hit = rateCache.get(key);
  if (hit) return hit;
  const p = impliedProbabilities(f.odds);
  // Each grid rate's goal distribution is computed once per fit and reused across the other rate.
  const pmfs = new Map<number, number[]>();
  const dist = (r: number) => {
    const k = Math.round(r * 1000);
    let d = pmfs.get(k);
    if (!d) pmfs.set(k, (d = pmf(r)));
    return d;
  };
  const err = (h: number, a: number) => {
    const q = outcomeProbs(dist(h), dist(a));
    return (q["1"] - p["1"]) ** 2 + (q.X - p.X) ** 2 + (q["2"] - p["2"]) ** 2;
  };
  let best = { home: 1.3, away: 1.1, e: Infinity };
  const search = (h0: number, h1: number, a0: number, a1: number, step: number) => {
    for (let h = h0; h <= h1 + 1e-9; h += step) {
      for (let a = a0; a <= a1 + 1e-9; a += step) {
        const e = err(h, a);
        if (e < best.e) best = { home: h, away: a, e };
      }
    }
  };
  search(0.1, 4.5, 0.1, 4.5, 0.2);
  search(Math.max(0.05, best.home - 0.2), best.home + 0.2, Math.max(0.05, best.away - 0.2), best.away + 0.2, 0.02);
  const rates = { home: +best.home.toFixed(3), away: +best.away.toFixed(3) };
  if (rateCache.size > 500) rateCache.clear();
  rateCache.set(key, rates);
  return rates;
}

export function simulateMatches(fixtures: Fixture[], seed: number): SimMatch[] {
  return fixtures.map((f) => {
    const r = rng(hash(f.id) ^ seed);
    const { home, away } = goalRates(f);
    const homeGoals: number[] = [];
    const awayGoals: number[] = [];
    for (let m = 1; m <= 90; m++) {
      if (r() < home / 90) homeGoals.push(m);
      if (r() < away / 90) awayGoals.push(m);
    }
    return { fixtureId: f.id, homeGoals, awayGoals };
  });
}

export function outcomeOf(home: number, away: number): Outcome {
  return home > away ? "1" : home < away ? "2" : "X";
}

export function stateAt(sim: SimMatch[], minute: number): MatchState[] {
  return sim.map((s) => {
    const home = s.homeGoals.filter((m) => m <= minute).length;
    const away = s.awayGoals.filter((m) => m <= minute).length;
    return { fixtureId: s.fixtureId, home, away, outcome: outcomeOf(home, away) };
  });
}

export interface Survival {
  correct: number;
  total: number;
  /** Highest prize tier still satisfied at this moment. */
  tierAlive: number | null;
  wrongLegs: string[];
}

export function ticketSurvival(
  states: MatchState[],
  selections: Selections,
  tiers: number[],
  excluded: string[] = [],
): Survival {
  let correct = 0;
  const wrongLegs: string[] = [];
  for (const s of states) {
    if (excluded.includes(s.fixtureId)) continue;
    if ((selections[s.fixtureId] ?? []).includes(s.outcome)) correct++;
    else wrongLegs.push(s.fixtureId);
  }
  const reached = [...tiers].sort((a, b) => b - a).find((t) => correct >= t) ?? null;
  return { correct, total: states.length - excluded.length, tierAlive: reached, wrongLegs };
}
