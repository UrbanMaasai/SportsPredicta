import { describe, expect, it } from "vitest";
import { coveringCode, reduceSlip } from "./reduced";
import { RULES } from "./jackpot";
import { buildStrategy, modelProbabilities, slipProbability } from "./strategies";
import { sampleCoupon } from "./fixtures";
import type { Outcome, Selections } from "./types";

const covers = (sizes: number[], code: number[][], radius: number) => {
  const total = sizes.reduce((a, b) => a * b, 1);
  for (let idx = 0; idx < total; idx++) {
    let x = idx;
    const w = sizes.map((q) => {
      const v = x % q;
      x = Math.floor(x / q);
      return v;
    });
    if (!code.some((c) => c.filter((v, i) => v !== w[i]).length <= radius)) return false;
  }
  return true;
};

describe("covering codes", () => {
  it("reach the known smallest sizes for doubles with one miss allowed", () => {
    // K(n,1) for n = 2..7: 2, 2, 4, 7, 12, 16 (16 is the perfect Hamming code)
    const known = [2, 2, 4, 7, 12, 16];
    known.forEach((size, i) => {
      const n = i + 2;
      const code = coveringCode(Array(n).fill(2), 1);
      expect(covers(Array(n).fill(2), code, 1), `n=${n}`).toBe(true);
      expect(code.length, `n=${n}`).toBe(size);
    });
  });

  it("cover mixed doubles and triples, and wider radii", () => {
    for (const [sizes, r] of [[[3, 3, 2, 2], 1], [[2, 2, 2, 2, 2, 2, 2], 2], [[3, 2, 2, 2, 2], 2]] as [number[], number][]) {
      const code = coveringCode(sizes, r);
      expect(covers(sizes, code, r)).toBe(true);
      expect(code.length).toBeLessThan(sizes.reduce((a, b) => a * b, 1));
    }
  });
});

describe("reduced slips", () => {
  const fixtures = sampleCoupon("MJP17", new Date("2030-01-01T00:00:00Z")).fixtures;
  const sel = buildStrategy("balanced", fixtures, 7);

  it("plays 16 of 128 lines for 7 doubles and guarantees 16/17 when every result is one of the picks", () => {
    const r = reduceSlip(sel, fixtures, RULES.MJP17, 1)!;
    expect(r.fullLines).toBe(128);
    expect(r.lines).toHaveLength(16);
    expect(r.guaranteed).toBe(16);
    // Every combination of the picks is within one miss of some line.
    const open = fixtures.filter((f) => sel[f.id].length > 1);
    for (let mask = 0; mask < 128; mask++) {
      const result = Object.fromEntries(open.map((f, j) => [f.id, sel[f.id][(mask >> j) & 1]]));
      const best = Math.min(...r.lines.map((line) => line.filter((o, i) => (result[fixtures[i].id] ?? sel[fixtures[i].id][0]) !== o).length));
      expect(best).toBeLessThanOrEqual(1);
    }
  });

  it("computes exact tier chances: the full slip matches slipProbability, and reduced is never higher", () => {
    const r = reduceSlip(sel, fixtures, RULES.MJP17, 1)!;
    const top = r.tiers[0];
    expect(top.tier).toBe(17);
    expect(top.full).toBeCloseTo(slipProbability(sel, fixtures), 12);
    // The reduced jackpot chance is the chance that the exact results line is one of the played lines.
    const m = fixtures.map((f) => modelProbabilities(f));
    const exact = r.lines.reduce((s, line) => s + line.reduce((p, o, i) => p * m[i][o], 1), 0);
    expect(top.reduced).toBeCloseTo(exact, 12);
    for (const t of r.tiers) {
      expect(t.reduced).toBeLessThanOrEqual(t.full + 1e-12);
      expect(t.reduced).toBeGreaterThan(0);
    }
    // Lower tiers are at least as likely as higher ones.
    for (let i = 1; i < r.tiers.length; i++) expect(r.tiers[i].reduced).toBeGreaterThanOrEqual(r.tiers[i - 1].reduced);
  });

  it("has nothing to reduce with fewer than two open legs or an empty leg", () => {
    expect(reduceSlip(buildStrategy("balanced", fixtures, 1), fixtures, RULES.MJP17, 1)).toBeNull();
    const empty: Selections = { ...sel, [fixtures[0].id]: [] as Outcome[] };
    expect(reduceSlip(empty, fixtures, RULES.MJP17, 1)).toBeNull();
  });
});

describe("reduced systems as slips", () => {
  const fixtures = sampleCoupon("MJP17", new Date("2030-01-01T00:00:00Z")).fixtures;
  const sel = buildStrategy("balanced", fixtures, 7);
  const system = reduceSlip(sel, fixtures, RULES.MJP17, 1)!;
  const lines = system.lines.map((l) => l.join(""));

  it("grades only the lines played, and pays each line its best tier", async () => {
    const { gradeSlip } = await import("./results");
    const { slipWinnings, slipStake, buildLedger } = await import("./bankroll");
    // Results: every leg lands on the first pick, except one double leg on its second pick. A line exists
    // within one miss of this, so the reduced ticket must reach at least 16/17.
    const open = fixtures.filter((f) => sel[f.id].length > 1);
    const results = Object.fromEntries(fixtures.map((f) => [f.id, sel[f.id][f.id === open[0].id ? 1 : 0]]));
    const full = gradeSlip(sel, fixtures, results, RULES.MJP17);
    const reduced = gradeSlip(sel, fixtures, results, RULES.MJP17, lines);
    expect(full.correct).toBe(17);
    expect(reduced.correct).toBeGreaterThanOrEqual(16);
    expect(reduced.missed.length).toBe(17 - reduced.correct);
    expect(reduced.linesAtTier[13]).toBeLessThanOrEqual(16);
    // Winnings: each line counted once at its highest tier.
    const payouts = { 17: 1_000_000, 16: 10_000, 15: 1_000, 14: 100, 13: 10 };
    const perLine = lines.map((l) => fixtures.filter((f, i) => l[i] === results[f.id]).length);
    const expected = perLine.reduce((s, k) => s + (k >= 13 ? payouts[Math.min(17, k) as 13] : 0), 0);
    expect(slipWinnings(sel, fixtures, results, RULES.MJP17, payouts, lines)).toBe(expected);
    // Stake counts only the lines played; the ledger uses it.
    const slip = { id: "r", kind: "MJP17" as const, couponId: "c", name: "R", strategy: "balanced" as const, selections: sel, excluded: [], lines, createdAt: "", updatedAt: "", placedAt: "2030-01-01T00:00:00Z" };
    expect(slipStake(slip)).toBe(16 * 99);
    const [entry] = buildLedger([slip], { c: { fixtures, results, payouts } });
    expect(entry.ticketStake).toBe(16 * 99);
    expect(entry.won).toBe(expected);
  });
});
