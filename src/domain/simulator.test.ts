import { describe, expect, it } from "vitest";
import { goalRates, poisson1X2 } from "./simulator";
import { impliedProbabilities } from "./odds";
import { coupon } from "../test/factories";

describe("simulator goal rates reproduce the market", () => {
  it.each([
    { home: 1.2, draw: 6.5, away: 13 },
    { home: 1.5, draw: 4.2, away: 6.5 },
    { home: 1.9, draw: 3.5, away: 4.2 },
    { home: 2.5, draw: 3.2, away: 2.9 },
    { home: 3.1, draw: 2.9, away: 2.6 },
    { home: 5, draw: 3.9, away: 1.7 },
  ])("home/draw/away chances match %o within 1.5 points", (odds) => {
    const [f] = coupon(1, () => ({ odds }));
    const g = goalRates(f);
    const sim = poisson1X2(g.home, g.away);
    const market = impliedProbabilities(odds);
    for (const o of ["1", "X", "2"] as const) expect(Math.abs(sim[o] - market[o])).toBeLessThan(0.015);
  });

  it("gives finite, positive rates for extreme prices", () => {
    for (const odds of [{ home: 1.01, draw: 15, away: 30 }, { home: 30, draw: 15, away: 1.01 }, { home: 5, draw: 1.02, away: 5 }]) {
      const [f] = coupon(1, () => ({ odds }));
      const g = goalRates(f);
      expect(g.home).toBeGreaterThan(0);
      expect(g.away).toBeGreaterThan(0);
      expect(Number.isFinite(g.home + g.away)).toBe(true);
    }
  });

  it("probabilities from rates sum to 1", () => {
    const q = poisson1X2(1.4, 1.1);
    expect(q["1"] + q.X + q["2"]).toBeCloseTo(1, 12);
  });
});
