import type { Coupon, Fixture, Outcome, Selections } from "./types";
import type { JackpotRules } from "./jackpot";
import type { HistoricalRound } from "./backtest";
import { parseCouponText, toFixtures } from "./parser";

/** Official full-time result per fixture id. Missing = not yet decided. */
export type Results = Record<string, Outcome>;

export interface SlipGrade {
  /** Legs whose result is known. */
  decided: number;
  total: number;
  /** Legs where the result is among the picks (the best line's score). */
  correct: number;
  /** Highest prize tier the best line reaches, or null. */
  tierHit: number | null;
  /** Number of combination lines with at least each tier's correct count, keyed by tier. */
  linesAtTier: Record<number, number>;
  /** Fixture ids where none of the picks matched the result. */
  missed: string[];
}

/**
 * Exact distribution of correct picks across all combination lines.
 * Each decided leg contributes (wrong + right·z): a line takes one pick per leg, and the
 * result is either among that leg's picks (one right pick) or not. Index k = lines with k correct.
 */
export function correctDistribution(selections: Selections, fixtures: Fixture[], results: Results): number[] {
  let poly = [1];
  for (const f of fixtures) {
    const picks = selections[f.id] ?? [];
    const r = results[f.id];
    const right = r && picks.includes(r) ? 1 : 0;
    const wrong = picks.length - right;
    const next = new Array(poly.length + 1).fill(0);
    poly.forEach((c, k) => {
      next[k] += c * wrong;
      next[k + 1] += c * right;
    });
    poly = next;
  }
  return poly;
}

/** Correct-pick distribution over explicit lines (a reduced system): index k = lines with k correct. */
function linesDistribution(lines: string[], fixtures: Fixture[], results: Results): number[] {
  const dist = new Array(fixtures.length + 1).fill(0);
  for (const line of lines) dist[fixtures.filter((f, i) => results[f.id] && line[i] === results[f.id]).length]++;
  return dist;
}

/**
 * Grade a slip against the results entered so far. With `lines` (a reduced system) only those lines count:
 * `correct` is the best line's, and `missed` are the legs that line got wrong.
 */
export function gradeSlip(selections: Selections, fixtures: Fixture[], results: Results, rules: JackpotRules, lines?: string[]): SlipGrade {
  const tiers = [rules.legs, ...rules.subTiers].sort((a, b) => b - a);
  if (lines?.length) {
    const decided = fixtures.filter((f) => results[f.id]).length;
    const dist = linesDistribution(lines, fixtures, results);
    const best = lines.reduce((b, line) => {
      const ok = fixtures.filter((f, i) => results[f.id] && line[i] === results[f.id]).length;
      return ok > b.ok ? { ok, line } : b;
    }, { ok: -1, line: lines[0] });
    const missed = fixtures.filter((f, i) => results[f.id] && best.line[i] !== results[f.id]).map((f) => f.id);
    const linesAtTier: Record<number, number> = {};
    for (const t of tiers) linesAtTier[t] = dist.slice(t).reduce((s, n) => s + n, 0);
    return { decided, total: fixtures.length, correct: best.ok, tierHit: tiers.find((t) => best.ok >= t) ?? null, linesAtTier, missed };
  }
  const decided = fixtures.filter((f) => results[f.id]).length;
  const missed = fixtures.filter((f) => results[f.id] && !(selections[f.id] ?? []).includes(results[f.id])).map((f) => f.id);
  const correct = decided - missed.length;
  const dist = correctDistribution(selections, fixtures, results);
  const linesAtTier: Record<number, number> = {};
  for (const t of tiers) linesAtTier[t] = dist.slice(t).reduce((s, n) => s + n, 0);
  return { decided, total: fixtures.length, correct, tierHit: tiers.find((t) => correct >= t) ?? null, linesAtTier, missed };
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** Lenient team-name match: exact after normalising, or one name containing the other. */
function sameTeam(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return x === y || (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x)));
}

export interface ParsedResults {
  results: Results;
  /** Input lines that could not be matched to a fixture. */
  unmatched: string[];
}

/**
 * Parse official results. Accepts either a compact code with one 1/X/2 per leg in coupon order
 * (optionally prefixed like `MJP#`, separators ignored), or score lines such as
 * `Arsenal 2-1 Chelsea` / `Arsenal vs Chelsea 2:1`, matched to fixtures by team names.
 */
export function parseResults(text: string, fixtures: Fixture[]): ParsedResults {
  const compact = text.trim().toUpperCase().replace(/^[A-Z]+#/, "").replace(/[\s,;|/-]/g, "");
  if (compact.length > 0 && /^[1X2]+$/.test(compact) && compact.length <= fixtures.length) {
    const results: Results = {};
    [...compact].forEach((c, i) => (results[fixtures[i].id] = c as Outcome));
    return { results, unmatched: [] };
  }
  const results: Results = {};
  const unmatched: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // Copied results often carry a kickoff time or date ("17:00", "2026-12-01", "01/12"). Remove those first,
    // or "17:00" reads as a 17–0 score. A time has two-digit minutes; a football score like 1:1 does not.
    const scoreText = line
      .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, " ")
      .replace(/\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b/g, " ")
      .replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g, " ")
      // A half-time score ("HT 1-0", "(HT: 0-1)") is never the result.
      .replace(/\(?\bH\.?T\.?\s*:?\s*\d{1,2}\s*[-:–]\s*\d{1,2}\)?/gi, " ");
    const score = scoreText.match(/(\d{1,2})\s*[-:–]\s*(\d{1,2})/);
    // Jackpots settle on 90 minutes: a match that went to extra time or penalties was level then.
    const extraTime = /\b(a\.?e\.?t\.?|after extra[- ]time|extra[- ]time|pens?\.?|penalt(?:y|ies)|p\.?s\.?o\.?)(?=\W|$)/i.test(line);
    const l = norm(line);
    const words = line.split(/\s+/);
    const f =
      fixtures.find((x) => l.includes(norm(x.home)) && l.includes(norm(x.away))) ??
      fixtures.find((x) => [x.home, x.away].every((t) => l.includes(norm(t)) || words.some((w) => sameTeam(w, t))));
    if (!score || !f) {
      unmatched.push(line);
      continue;
    }
    // Score order follows the line; flip when the away team is written first.
    const awayFirst = norm(line).indexOf(norm(f.away)) >= 0 && norm(line).indexOf(norm(f.away)) < norm(line).indexOf(norm(f.home));
    let [h, a] = [Number(score[1]), Number(score[2])];
    if (awayFirst) [h, a] = [a, h];
    results[f.id] = extraTime ? "X" : h > a ? "1" : h < a ? "2" : "X";
  }
  return { results, unmatched };
}

/** A settled coupon as a backtest round. */
export function toHistoricalRound(coupon: Coupon, results: Results, payouts: Record<number, number> = {}): HistoricalRound {
  return {
    id: coupon.id,
    kind: coupon.kind,
    date: coupon.fixtures[0]?.kickoff ?? coupon.fetchedAt,
    fixtures: coupon.fixtures,
    results,
    payouts,
    provenance: "entered",
  };
}

export function isSettled(coupon: Coupon, results: Results): boolean {
  return coupon.fixtures.length > 0 && coupon.fixtures.every((f) => results[f.id]);
}

// ---------- Fetched results (AI search) ----------

/** A fixture as sent to the results lookup: just what is needed to identify the match. */
export interface ResultQuery {
  home: string;
  away: string;
  kickoff: string;
}

/** Raw shape the server returns: per-fixture scores by coupon position, plus any published payouts. */
export interface FetchedResults {
  matches: { index: number; homeGoals?: number | null; awayGoals?: number | null; status?: string }[];
  payouts?: Record<string, number>;
  sources?: { title: string; uri: string }[];
}

export interface AppliedFetch {
  results: Results;
  payouts: Record<number, number>;
  /** Fixtures the lookup could not settle (not played, postponed, unknown, or not yet kicked off). */
  unresolved: number;
}

const isGoals = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 30;

/**
 * Turn a fetched lookup into results for this coupon. Only full-time scores for fixtures that have
 * actually kicked off are accepted; payouts are kept only for real tiers of this jackpot.
 */
export function applyFetchedResults(
  raw: unknown,
  fixtures: Fixture[],
  tiers: number[],
  now = Date.now(),
): AppliedFetch {
  const data = (raw ?? {}) as FetchedResults;
  const results: Results = {};
  for (const m of Array.isArray(data.matches) ? data.matches : []) {
    const f = fixtures[m?.index];
    if (!f || (!f.kickoffEstimated && new Date(f.kickoff).getTime() > now)) continue;
    // A score without a status could be a match still in play: only a finished match counts.
    const status = typeof m.status === "string" ? m.status.trim().toUpperCase() : "";
    if (!["FT", "AET", "PEN", "FINISHED"].includes(status)) continue;
    if (!isGoals(m.homeGoals) || !isGoals(m.awayGoals)) continue;
    // Jackpots settle on 90 minutes. Extra time and penalties only follow a draw at 90 minutes, so such a match is
    // an X whatever the final score (which would include the extra time).
    results[f.id] = status === "AET" || status === "PEN" ? "X" : m.homeGoals > m.awayGoals ? "1" : m.homeGoals < m.awayGoals ? "2" : "X";
  }
  const payouts: Record<number, number> = {};
  for (const [k, v] of Object.entries(data.payouts ?? {})) {
    const tier = Number(k);
    if (tiers.includes(tier) && typeof v === "number" && Number.isFinite(v) && v >= 0) payouts[tier] = Math.round(v);
  }
  return { results, payouts, unresolved: fixtures.length - Object.keys(results).length };
}

// ---------- Past rounds entered by hand ----------

export interface PastRound {
  coupon: Coupon;
  results: Results;
  /** Result lines that matched no fixture. */
  unmatched: string[];
}

/**
 * Build a settled round from a pasted coupon (one fixture per line, odds optional — the same format
 * Import accepts) and its results (a 1/X/2 code in coupon order, or score lines). Used to add rounds
 * that were never loaded in the app, so the backtest and accuracy report have real history to work on.
 */
export function pastRoundFromText(
  kind: Coupon["kind"],
  legs: number,
  couponText: string,
  resultsText: string,
  date: Date,
): PastRound {
  const raw = parseCouponText(couponText, date);
  if (raw.length !== legs) throw new Error(`Found ${raw.length} fixtures; this jackpot has ${legs}. Put one fixture per line.`);
  const id = `${kind}-past-${date.toISOString().slice(0, 10)}`;
  // No times on a pasted past coupon: place every match at 15:00 Nairobi time that day.
  const kickoff = new Date(date);
  kickoff.setUTCHours(12, 0, 0, 0);
  const fixtures = toFixtures(
    raw.map((r) => ({ ...r, kickoff: r.kickoff ?? kickoff.toISOString() })),
    "text",
    id,
    kickoff,
  );
  const parsed = parseResults(resultsText, fixtures);
  if (Object.keys(parsed.results).length === 0) throw new Error("No results recognised. Paste a code like 1X21X2… or lines like “Arsenal 2-1 Chelsea”.");
  const coupon: Coupon = {
    kind,
    id,
    title: `Past round · ${date.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}`,
    fixtures,
    fetchedAt: new Date().toISOString(),
  };
  return { coupon, results: parsed.results, unmatched: parsed.unmatched };
}

/** A match is assumed finished this long after kickoff (90 minutes, half-time and stoppages, with margin). */
export const MATCH_DONE_MS = 2.5 * 3_600_000;

/**
 * Coupons whose matches have all finished but still miss results — worth a reminder to settle them.
 * Coupons with unknown kickoff times are left out, since we can't tell whether they've been played.
 */
export function roundsAwaitingResults<T extends { coupon: Coupon; results: Results }>(rounds: T[], now = Date.now()): T[] {
  return rounds.filter(({ coupon, results }) => {
    const fx = coupon.fixtures;
    if (fx.length === 0 || fx.some((f) => f.kickoffEstimated)) return false;
    const last = Math.max(...fx.map((f) => new Date(f.kickoff).getTime()));
    return last + MATCH_DONE_MS <= now && fx.some((f) => !results[f.id]);
  });
}
