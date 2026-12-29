import { describe, expect, it } from "vitest";
import { applyFetchedResults, parseResults } from "./results";
import { coupon } from "../test/factories";

const past = new Date(Date.now() - 86_400_000).toISOString();
const fx = coupon(4, (i) => ({ id: `m${i}`, home: ["Arsenal", "Inter", "Porto", "Lyon"][i], away: ["Chelsea", "Roma", "Braga", "Nice"][i], kickoff: past }));

describe("jackpots settle on the 90-minute result", () => {
  it("grades extra time and penalties as a draw, whatever the final score", () => {
    const got = applyFetchedResults(
      {
        matches: [
          { index: 0, homeGoals: 2, awayGoals: 1, status: "AET" },
          { index: 1, homeGoals: 1, awayGoals: 1, status: "pen" },
          { index: 2, homeGoals: 2, awayGoals: 0, status: "FT" },
        ],
      },
      fx,
      [13],
    );
    expect(got.results).toEqual({ m0: "X", m1: "X", m2: "1" });
  });

  it("ignores a score without a finished status (it could be a match still in play)", () => {
    const got = applyFetchedResults({ matches: [{ index: 0, homeGoals: 1, awayGoals: 0 }, { index: 1, homeGoals: 0, awayGoals: 2, status: "live" }] }, fx, [13]);
    expect(got.results).toEqual({});
  });

  it("reads pasted extra-time, penalty and half-time notes correctly", () => {
    const r = parseResults(
      ["Arsenal 2-1 Chelsea (aet)", "Inter 1-1 Roma, Roma won on penalties", "Porto 2-1 Braga (HT 0-1)", "Lyon HT: 1-0 Nice 1-2"].join("\n"),
      fx,
    );
    expect(r.results).toEqual({ m0: "X", m1: "X", m2: "1", m3: "2" });
    expect(r.unmatched).toEqual([]);
  });
});

describe("Generate with sub-jackpot exclusions", () => {
  it("never doubles an excluded leg; the doubles go on legs that count", async () => {
    const { generateSlip, buildStrategy } = await import("./strategies");
    const { sampleCoupon } = await import("./fixtures");
    const { RULES } = await import("./jackpot");
    const legs = sampleCoupon("MJP17", new Date("2030-01-01T00:00:00Z")).fixtures;
    // Exclude exactly the legs Generate would double first without exclusions.
    const plain = buildStrategy("balanced", legs, 4);
    const excluded = legs.filter((f) => plain[f.id].length === 2).map((f) => f.id);
    expect(excluded).toHaveLength(4);
    const sel = generateSlip("balanced", legs, 4, {}, [], RULES.MJP17.maxDoubles, excluded);
    for (const id of excluded) expect(sel[id]).toHaveLength(1);
    expect(legs.filter((f) => sel[f.id].length === 2)).toHaveLength(4);
  });
});

describe("hedging with sub-jackpot exclusions", () => {
  it("no hedge ticket doubles an excluded leg", async () => {
    const { buildPortfolio } = await import("./hedging");
    const { sampleCoupon } = await import("./fixtures");
    const { RULES } = await import("./jackpot");
    const legs = sampleCoupon("MJP17", new Date("2030-01-01T00:00:00Z")).fixtures;
    const plain = buildPortfolio(legs, RULES.MJP17, 3);
    // Exclude every leg any ticket doubles without exclusions (up to the 4 the rules allow).
    const doubled = [...new Set(plain.flatMap((t) => legs.filter((f) => t.selections[f.id].length > 1).map((f) => f.id)))].slice(0, 4);
    expect(doubled.length).toBeGreaterThan(0);
    for (const t of buildPortfolio(legs, RULES.MJP17, 3, doubled)) {
      for (const id of doubled) expect(t.selections[id], `${t.name} leg ${id}`).toHaveLength(1);
    }
  });
});
