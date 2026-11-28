import type { Outcome } from "./types";
import type { HistoricalRound } from "./backtest";
import { impliedProbabilities, rankOutcomes } from "./odds";
import { modelProbabilities } from "./strategies";

const OUTCOMES: Outcome[] = ["1", "X", "2"];

export interface CalibrationBucket {
  /** Lower and upper bound of predicted probability, 0–1. */
  from: number;
  to: number;
  /** Number of (leg, outcome) predictions in this bucket. */
  count: number;
  /** Mean predicted probability in the bucket. */
  predicted: number;
  /** Share of those predictions that happened. */
  actual: number;
}

export interface AccuracyReport {
  rounds: number;
  /** Settled legs that had real odds and were scored. */
  legs: number;
  /** Legs left out because the source printed no odds (their probabilities are placeholders). */
  skippedNoOdds: number;
  /** Share of legs where the market favourite won. */
  favouriteHitRate: number;
  /** Share of legs where the model's most likely outcome won. */
  modelTopHitRate: number;
  /** Multi-class Brier score (0 = perfect, 2 = worst). Lower is better. Uniform guessing scores 0.667. */
  brier: { model: number; market: number; uniform: number };
  /** Mean negative log-likelihood of the actual result. Lower is better. Uniform guessing scores ln 3 ≈ 1.099. */
  logLoss: { model: number; market: number; uniform: number };
  /** Model calibration: predicted probability vs how often it happened. */
  buckets: CalibrationBucket[];
}

const brierOf = (p: Record<Outcome, number>, r: Outcome) => OUTCOMES.reduce((s, o) => s + (p[o] - (o === r ? 1 : 0)) ** 2, 0);
const logLossOf = (p: Record<Outcome, number>, r: Outcome) => -Math.log(Math.max(1e-6, p[r]));

/**
 * How good were the probabilities on settled rounds? Compares the form-adjusted model with the
 * market's margin-free prices and with uniform guessing, and buckets the model's predictions so you
 * can see whether "40%" outcomes really happen about 40% of the time.
 */
export function accuracyReport(rounds: HistoricalRound[], bucketWidth = 0.1): AccuracyReport {
  let legs = 0;
  let skipped = 0;
  let fav = 0;
  let top = 0;
  const sum = { bm: 0, bk: 0, lm: 0, lk: 0 };
  const n = Math.round(1 / bucketWidth);
  const acc = Array.from({ length: n }, () => ({ count: 0, p: 0, hit: 0 }));
  let used = 0;
  for (const round of rounds) {
    let any = false;
    for (const f of round.fixtures) {
      const r = round.results[f.id];
      if (r !== "1" && r !== "X" && r !== "2") continue;
      if (f.oddsMissing) {
        skipped++;
        continue;
      }
      any = true;
      legs++;
      const market = impliedProbabilities(f.odds);
      const model = modelProbabilities(f);
      if (rankOutcomes(f.odds)[0] === r) fav++;
      if (OUTCOMES.reduce((a, b) => (model[b] > model[a] ? b : a)) === r) top++;
      sum.bm += brierOf(model, r);
      sum.bk += brierOf(market, r);
      sum.lm += logLossOf(model, r);
      sum.lk += logLossOf(market, r);
      for (const o of OUTCOMES) {
        const b = acc[Math.min(n - 1, Math.floor(model[o] * n))];
        b.count++;
        b.p += model[o];
        if (o === r) b.hit++;
      }
    }
    if (any) used++;
  }
  const avg = (x: number) => (legs ? x / legs : 0);
  return {
    rounds: used,
    legs,
    skippedNoOdds: skipped,
    favouriteHitRate: avg(fav),
    modelTopHitRate: avg(top),
    brier: { model: avg(sum.bm), market: avg(sum.bk), uniform: legs ? 2 / 3 : 0 },
    logLoss: { model: avg(sum.lm), market: avg(sum.lk), uniform: legs ? Math.log(3) : 0 },
    buckets: acc
      .map((b, i) => ({
        from: i / n,
        to: (i + 1) / n,
        count: b.count,
        predicted: b.count ? b.p / b.count : 0,
        actual: b.count ? b.hit / b.count : 0,
      }))
      .filter((b) => b.count > 0),
  };
}
