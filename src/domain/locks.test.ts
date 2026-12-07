import { describe, expect, it } from "vitest";
import { buildStrategy, keepLocked, lockedPicks } from "./strategies";
import { optimizeBudget } from "./optimizer";
import { RULES, combinations, validateSlip } from "./jackpot";
import { sampleCoupon } from "./fixtures";
import type { Outcome, Selections } from "./types";

const fixtures = sampleCoupon("MJP17", new Date("2030-01-01T00:00:00Z")).fixtures;

describe("locked picks", () => {
  it("Generate keeps locked legs and puts the doubles elsewhere", () => {
    const free = buildStrategy("favorites", fixtures, 3);
    // Lock the legs the unlocked run would have doubled, with the opposite single pick.
    const doubled = fixtures.filter((f) => free[f.id].length === 2).map((f) => f.id);
    expect(doubled).toHaveLength(3);
    const locked: Selections = Object.fromEntries(doubled.map((id) => [id, (["1", "X", "2"] as Outcome[]).filter((o) => !free[id].includes(o))]));
    const sel = buildStrategy("favorites", fixtures, 3, locked);
    for (const id of doubled) expect(sel[id]).toEqual(locked[id]);
    const newDoubles = fixtures.filter((f) => sel[f.id].length === 2).map((f) => f.id);
    expect(newDoubles).toHaveLength(3);
    expect(newDoubles.some((id) => doubled.includes(id))).toBe(false);
    expect(Object.keys(sel)).toEqual(fixtures.map((f) => f.id));
  });

  it("only legs with a pick can be locked, and tools' output gets the locked picks back", () => {
    const current: Selections = { [fixtures[0].id]: ["X"], [fixtures[1].id]: [] };
    expect(lockedPicks(current, [fixtures[0].id, fixtures[1].id])).toEqual({ [fixtures[0].id]: ["X"] });
    const fromTool = buildStrategy("bold", fixtures, 0);
    expect(keepLocked(fromTool, current, [fixtures[0].id])[fixtures[0].id]).toEqual(["X"]);
  });

  it("the budget optimiser never changes a locked leg, and a locked double counts towards cost", () => {
    const base = buildStrategy("balanced", fixtures, 0);
    // Lock the least certain leg as a single (the optimiser would double it first) and another as a double.
    const r0 = optimizeBudget(fixtures, base, RULES.MJP17, RULES.MJP17.stake * 4)!;
    const [first, second] = r0.doubles;
    const lockedBase: Selections = { ...base, [second]: (["1", "X"] as Outcome[]) };
    const r = optimizeBudget(fixtures, lockedBase, RULES.MJP17, RULES.MJP17.stake * 4, [], [first, second])!;
    expect(r.selections[first]).toEqual(base[first]);
    expect(r.selections[second]).toEqual(["1", "X"]);
    expect(r.doubles).not.toContain(first);
    expect(r.doubles).not.toContain(second);
    expect(r.doubles).toHaveLength(1); // 4 lines = the locked double plus one more
    expect(combinations(r.selections, fixtures)).toBe(4);
    expect(validateSlip(r.selections, fixtures, RULES.MJP17).filter((i) => i.level === "error")).toEqual([]);
  });
});

describe("why this pick", () => {
  it("explains exactly the pick each strategy makes, on every leg of many coupons", async () => {
    const { explainPick, pickFor, STRATEGIES } = await import("./strategies");
    const { simulatedArchive } = await import("./backtest");
    const legs = [
      ...sampleCoupon("MJP17").fixtures,
      ...sampleCoupon("MID13").fixtures,
      ...simulatedArchive("MJP17").flatMap((r) => r.fixtures),
      { ...fixtures[0], oddsMissing: true },
    ];
    expect(legs.length).toBeGreaterThan(100);
    const reasons = new Set<string>();
    for (const f of legs) {
      for (const s of Object.keys(STRATEGIES) as (keyof typeof STRATEGIES)[]) {
        const r = explainPick(s, f);
        expect(r.pick, `${s} on ${f.home} v ${f.away}`).toBe(pickFor(s, f));
        for (const [k, v] of Object.entries(r.vars)) expect(r.reason).toContain(`{${k}}`), expect(v).not.toBe("");
        reasons.add(r.reason);
      }
    }
    expect(reasons.size).toBeGreaterThanOrEqual(6);
  });
});
