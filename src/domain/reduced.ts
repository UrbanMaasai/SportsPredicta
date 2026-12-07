import type { Fixture, Outcome, Selections } from "./types";
import type { JackpotRules } from "./jackpot";
import { modelProbabilities } from "./strategies";

/**
 * Reduced ("covering") systems. A full slip with k double chances plays every one of its 2^k lines. A reduced
 * system plays only some of them, chosen so that whenever every result is one of your picks, at least one line
 * has at most `radius` wrong. On Mega Jackpot Pro that guarantees a bonus tier for a fraction of the cost; the
 * price is a smaller chance of the full jackpot.
 *
 * Legs with several picks are the "open" legs; a line chooses one pick on each. Lines are found by a greedy
 * covering search with restarts, which reaches the known optimal sizes for the sizes a slip allows
 * (for doubles with one miss allowed: 2 lines for 3 doubles, 4 for 4, 7 for 5, 12 for 6, 16 for 7).
 */

/** Words over a mixed alphabet: open leg i takes a value below `sizes[i]`. Encoded as a single index. */
function decode(index: number, sizes: number[]): number[] {
  const out: number[] = [];
  for (const q of sizes) {
    out.push(index % q);
    index = Math.floor(index / q);
  }
  return out;
}

const distance = (a: number[], b: number[]) => a.reduce((d, x, i) => d + (x === b[i] ? 0 : 1), 0);

/** Deterministic pseudo-random numbers, so the same slip always gets the same lines. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * A smallest-found set of words such that every word is within `radius` of one of them.
 * `sizes` are the alphabet sizes (2 for a double, 3 for a triple).
 */
export function coveringCode(sizes: number[], radius: number, restarts = 40): number[][] {
  const total = sizes.reduce((a, b) => a * b, 1);
  if (total === 1) return [sizes.map(() => 0)];
  const words = Array.from({ length: total }, (_, i) => decode(i, sizes));
  // Every word's ball (the words within radius), as index lists.
  const balls = words.map((w) => words.map((v, j) => (distance(w, v) <= radius ? j : -1)).filter((j) => j >= 0));
  let best: number[] | null = null;
  const rand = rng(total * 31 + radius);
  for (let r = 0; r < restarts; r++) {
    const covered = new Uint8Array(total);
    let left = total;
    const chosen: number[] = [];
    while (left > 0) {
      // Pick the word covering the most uncovered words; ties are broken at random between restarts.
      let top = -1;
      let ties: number[] = [];
      for (let i = 0; i < total; i++) {
        let gain = 0;
        for (const j of balls[i]) if (!covered[j]) gain++;
        if (gain > top) {
          top = gain;
          ties = [i];
        } else if (gain === top) ties.push(i);
      }
      const pick = r === 0 ? ties[0] : ties[Math.floor(rand() * ties.length)];
      chosen.push(pick);
      for (const j of balls[pick]) {
        if (!covered[j]) {
          covered[j] = 1;
          left--;
        }
      }
      if (best && chosen.length >= best.length) break;
    }
    if (left === 0 && (!best || chosen.length < best.length)) best = chosen;
  }
  // Greedy is rarely optimal (it finds 8 lines where 7 suffice for five doubles). Try to cover with one line
  // fewer by local search: keep a set of that size and repeatedly move a line towards an uncovered word.
  for (let size = best!.length - 1; size >= 1; size--) {
    const found = localSearch(balls, total, size, rand, 4000 + 200 * total);
    if (!found) break;
    best = found;
  }
  return best!.sort((a, b) => a - b).map((i) => words[i]);
}

/** Search for `size` words covering every word; null if none is found within `steps`. */
function localSearch(balls: number[][], total: number, size: number, rand: () => number, steps: number): number[] | null {
  const chosen = Array.from({ length: size }, () => Math.floor(rand() * total));
  const count = new Int32Array(total);
  for (const c of chosen) for (const j of balls[c]) count[j]++;
  let uncovered = 0;
  for (let j = 0; j < total; j++) if (count[j] === 0) uncovered++;
  const gainOf = (from: number, to: number) => {
    // Change in uncovered words when line `from` is replaced by `to`.
    let delta = 0;
    for (const j of balls[from]) if (count[j] === 1) delta++;
    for (const j of balls[to]) if (count[j] === 0 || (count[j] === 1 && balls[from].includes(j))) delta--;
    return delta;
  };
  for (let step = 0; step < steps && uncovered > 0; step++) {
    // An uncovered word, and a line that could move next to it.
    let u = Math.floor(rand() * total);
    while (count[u] !== 0) u = (u + 1) % total;
    const to = balls[u][Math.floor(rand() * balls[u].length)];
    // Move the line whose replacement loses the least, allowing a worse move now and then to escape dead ends.
    let bestK = 0;
    let bestDelta = Infinity;
    for (let k = 0; k < size; k++) {
      const d = gainOf(chosen[k], to);
      if (d < bestDelta || (d === bestDelta && rand() < 0.5)) {
        bestDelta = d;
        bestK = k;
      }
    }
    if (bestDelta > 0 && rand() > 0.1) continue;
    const from = chosen[bestK];
    for (const j of balls[from]) if (--count[j] === 0) uncovered++;
    for (const j of balls[to]) if (count[j]++ === 0) uncovered--;
    chosen[bestK] = to;
  }
  return uncovered === 0 ? chosen : null;
}

export interface TierChance {
  /** Correct results needed, e.g. 17 or 16. */
  tier: number;
  /** Chance that the best line reaches at least this tier. */
  full: number;
  reduced: number;
}

export interface ReducedSystem {
  /** Every line of the reduced system: one pick per leg. */
  lines: Outcome[][];
  fullLines: number;
  /** Legs with more than one pick. */
  openLegs: number;
  radius: number;
  /** Correct results guaranteed when every result is one of your picks. */
  guaranteed: number;
  tiers: TierChance[];
}

/**
 * Build a reduced system for a slip. Returns null when there is nothing to reduce (fewer than two open legs, or
 * the radius would allow a single line).
 */
export function reduceSlip(selections: Selections, fixtures: Fixture[], rules: JackpotRules, radius: number): ReducedSystem | null {
  const picks = fixtures.map((f) => [...(selections[f.id] ?? [])]);
  if (picks.some((p) => p.length === 0)) return null;
  const open = fixtures.map((_, i) => i).filter((i) => picks[i].length > 1);
  if (open.length < 2 || radius < 1 || radius >= open.length) return null;
  const sizes = open.map((i) => picks[i].length);
  // Slips are capped at 128 lines; this bound keeps the search quick even for a slip that breaks the cap.
  if (sizes.reduce((a, b) => a * b, 1) > 512) return null;
  const code = coveringCode(sizes, radius);
  const lines = code.map((word) => picks.map((p, i) => (p.length > 1 ? p[word[open.indexOf(i)]] : p[0])));
  const fullLines = sizes.reduce((a, b) => a * b, 1);
  return {
    lines,
    fullLines,
    openLegs: open.length,
    radius,
    guaranteed: rules.legs - radius,
    tiers: tierChances(picks, fixtures, code, open, rules),
  };
}

/**
 * Exact chance of each prize tier for the full slip and the reduced lines, using the form-adjusted model.
 * Open legs are enumerated (each result is one of the picks or "other"); single legs only add misses, combined
 * by a small dynamic programme.
 */
function tierChances(picks: Outcome[][], fixtures: Fixture[], code: number[][], open: number[], rules: JackpotRules): TierChance[] {
  const m = fixtures.map((f) => modelProbabilities(f));
  // Distribution of misses among single-pick legs.
  let singles = [1];
  fixtures.forEach((_, i) => {
    if (picks[i].length > 1) return;
    const hit = m[i][picks[i][0]];
    const next = new Array(singles.length + 1).fill(0);
    singles.forEach((p, k) => {
      next[k] += p * hit;
      next[k + 1] += p * (1 - hit);
    });
    singles = next;
  });

  // Distribution of the best line's misses among open legs, for the full slip and for the reduced lines.
  const maxMiss = open.length;
  const fullMiss = new Array(maxMiss + 1).fill(0);
  const redMiss = new Array(maxMiss + 1).fill(0);
  const outcomesPerLeg = open.map((i) => picks[i].length + 1); // each pick, or "other" (index = number of picks)
  const total = outcomesPerLeg.reduce((a, b) => a * b, 1);
  for (let idx = 0; idx < total; idx++) {
    const res = decode(idx, outcomesPerLeg);
    let p = 1;
    let others = 0;
    res.forEach((r, j) => {
      const i = open[j];
      const ps = picks[i];
      if (r < ps.length) p *= m[i][ps[r]];
      else {
        p *= 1 - ps.reduce((s, o) => s + m[i][o], 0);
        others++;
      }
    });
    if (p === 0) continue;
    fullMiss[others] += p;
    let best = Infinity;
    for (const w of code) {
      let d = 0;
      for (let j = 0; j < w.length; j++) if (res[j] !== w[j]) d++;
      if (d < best) best = d;
    }
    redMiss[best] += p;
  }

  const atLeast = (dist: number[], tier: number) => {
    const allowed = rules.legs - tier;
    let s = 0;
    singles.forEach((ps, a) => dist.forEach((pd, b) => a + b <= allowed && (s += ps * pd)));
    return s;
  };
  return [rules.legs, ...rules.subTiers]
    .sort((a, b) => b - a)
    .map((tier) => ({ tier, full: atLeast(fullMiss, tier), reduced: atLeast(redMiss, tier) }));
}
