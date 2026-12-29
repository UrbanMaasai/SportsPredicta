import { describe, expect, it } from "vitest";
import { buildLedger, byMonth, checkLimit, monthKey, setPlaced, setShares, shareOf, slipStake, slipWinnings, splitSummary, summarize } from "./bankroll";
import { accuracyReport } from "./accuracy";
import { chronological, parseArchive, runBacktest, simulatedArchive, type HistoricalRound } from "./backtest";
import { pastRoundFromText } from "./results";
import { RULES } from "./jackpot";
import type { Outcome, Slip } from "./types";
import { coupon } from "../test/factories";

const fx = coupon(13, (i) => ({ id: `m${i + 1}` }));
const allHome = Object.fromEntries(fx.map((f) => [f.id, ["1"] as Outcome[]]));
const rules = RULES.MID13;

const slip = (over: Partial<Slip> = {}): Slip => ({
  id: "s1",
  kind: "MID13",
  couponId: "c1",
  name: "Homes",
  strategy: "favorites",
  selections: allHome,
  excluded: [],
  createdAt: "2026-11-01T10:00:00Z",
  updatedAt: "2026-11-01T10:00:00Z",
  ...over,
});

describe("slipWinnings", () => {
  it("pays the jackpot prize per winning line", () => {
    const results = Object.fromEntries(fx.map((f) => [f.id, "1" as Outcome]));
    expect(slipWinnings(allHome, fx, results, rules, { 13: 1_000_000 })).toBe(1_000_000);
  });

  it("pays each line only its highest tier", () => {
    const mjp = coupon(17, (i) => ({ id: `j${i + 1}` }));
    const sel = Object.fromEntries(mjp.map((f, i) => [f.id, (i === 0 ? ["1", "X"] : ["1"]) as Outcome[]]));
    const results = Object.fromEntries(mjp.map((f) => [f.id, "1" as Outcome]));
    // Two lines: one gets 17/17, the other 16/17.
    expect(slipWinnings(sel, mjp, results, RULES.MJP17, { 17: 100, 16: 10 })).toBe(110);
  });
});

describe("ledger", () => {
  it("counts only placed slips, using the stake stored when placed", () => {
    const placed = setPlaced(slip(), true, "2026-11-02T08:00:00Z", fx);
    expect(placed.stake).toBe(rules.stake);
    const ledger = buildLedger([placed, slip({ id: "s2" })], {});
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ slipId: "s1", stake: rules.stake, status: "pending", won: 0 });
  });

  it("settles winnings once every result is in, and flags a missing prize", () => {
    const placed = setPlaced(slip(), true, "2026-11-02T08:00:00Z");
    const results = Object.fromEntries(fx.map((f) => [f.id, "1" as Outcome]));
    const [won] = buildLedger([placed], { c1: { fixtures: fx, results, payouts: { 13: 5000 } } });
    expect(won).toMatchObject({ status: "settled", won: 5000, payoutMissing: false });
    const [noPrize] = buildLedger([placed], { c1: { fixtures: fx, results, payouts: {} } });
    expect(noPrize).toMatchObject({ status: "settled", won: 0, payoutMissing: true });
    const partial = { ...results };
    delete partial.m1;
    expect(buildLedger([placed], { c1: { fixtures: fx, results: partial, payouts: {} } })[0].status).toBe("pending");
  });

  it("unplacing removes the fields entirely so Firestore accepts the document", () => {
    const back = setPlaced(setPlaced(slip(), true), false);
    expect("placedAt" in back).toBe(false);
    expect("stake" in back).toBe(false);
  });

  it("groups by Nairobi month and summarises net", () => {
    // 22:30 UTC on 31 Oct is already 1 Nov in Nairobi.
    expect(monthKey("2026-10-31T22:30:00Z")).toBe("2026-11");
    const a = setPlaced(slip({ id: "a" }), true, "2026-10-10T08:00:00Z");
    const b = setPlaced(slip({ id: "b" }), true, "2026-11-10T08:00:00Z");
    const months = byMonth(buildLedger([a, b], {}));
    expect(months.map((m) => m.month)).toEqual(["2026-11", "2026-10"]);
    expect(summarize(buildLedger([a, b], {}))).toMatchObject({ staked: 2 * rules.stake, won: 0, net: -2 * rules.stake, placed: 2, pending: 2 });
  });

  it("checks a stake against this month's limit", () => {
    const now = new Date("2026-11-20T12:00:00Z");
    const entries = buildLedger([setPlaced(slip({ selections: { ...allHome, m1: ["1", "X", "2"] } }), true, "2026-11-05T08:00:00Z")], {});
    expect(entries[0].stake).toBe(3 * rules.stake);
    expect(checkLimit(entries, null, 1000, now)).toMatchObject({ limit: null, exceeds: false });
    expect(checkLimit(entries, 3 * rules.stake + 10, 5, now)).toMatchObject({ spent: 3 * rules.stake, remaining: 10, exceeds: false });
    expect(checkLimit(entries, 3 * rules.stake + 10, 11, now).exceeds).toBe(true);
    // Last month's stakes don't count.
    expect(checkLimit(entries, 100, 0, new Date("2026-12-02T12:00:00Z")).spent).toBe(0);
  });

  it("prices a slip from its picks", () => {
    expect(slipStake(slip({ selections: { ...allHome, m1: ["1", "X"], m2: ["1", "2"] } }))).toBe(4 * rules.stake);
  });
});

describe("accuracyReport", () => {
  it("scores model and market against results and leaves out legs without odds", () => {
    const fixtures = coupon(3, (i) => ({ id: `a${i}`, odds: { home: 1.5, draw: 4, away: 6 } })).map((f, i) => (i === 2 ? { ...f, oddsMissing: true } : f));
    const round: HistoricalRound = {
      id: "r1", kind: "MID13", date: "2026-10-01", fixtures, payouts: {}, provenance: "entered",
      results: { a0: "1", a1: "2", a2: "1" },
    };
    const rep = accuracyReport([round]);
    expect(rep.legs).toBe(2);
    expect(rep.skippedNoOdds).toBe(1);
    expect(rep.favouriteHitRate).toBe(0.5);
    expect(rep.brier.uniform).toBeCloseTo(2 / 3);
    expect(rep.brier.market).toBeGreaterThan(0);
    expect(rep.buckets.reduce((s, b) => s + b.count, 0)).toBe(6);
    expect(rep.buckets.reduce((s, b) => s + b.actual * b.count, 0)).toBeCloseTo(2);
  });

  it("is empty-safe", () => {
    expect(accuracyReport([])).toMatchObject({ legs: 0, rounds: 0, buckets: [] });
  });

  it("on a large simulated archive the market is well calibrated and beats guessing", () => {
    const rep = accuracyReport(simulatedArchive("MJP17", 60, new Date("2026-11-01")));
    expect(rep.legs).toBe(60 * 17);
    expect(rep.brier.market).toBeLessThan(rep.brier.uniform);
  });
});

describe("archive import", () => {
  it("accepts results by leg number or as a code, keeps fixtures without odds, and rejects bad results", () => {
    const fixtures = Array.from({ length: 13 }, (_, i) => ({ home: `H${i}`, away: `A${i}`, odds: i ? { home: 2, draw: 3, away: 4 } : undefined }));
    const [byLeg] = parseArchive([{ kind: "MID13", id: "x", fixtures, results: { 1: "1", 2: "x", 3: "Z" } }]);
    expect(Object.values(byLeg.results)).toEqual(["1", "X"]);
    expect(byLeg.fixtures[0].oddsMissing).toBe(true);
    const [byCode] = parseArchive({ rounds: [{ kind: "MID13", fixtures, results: "MID#1X21X21X21X21" }] });
    expect(Object.keys(byCode.results)).toHaveLength(13);
    expect(() => parseArchive([{ kind: "MID13", fixtures, results: { 1: "H" } }])).toThrow(/no valid results/);
    expect(() => parseArchive([{ kind: "MID13", fixtures: [{ home: 1 }], results: "1" }])).toThrow(/team names/);
  });

  it("backtests rounds with missing results without crashing, oldest first", () => {
    const rounds = chronological(simulatedArchive("MID13", 3, new Date("2026-11-01")));
    expect(rounds[0].date < rounds[2].date).toBe(true);
    const partial = { ...rounds[0], results: {} };
    expect(runBacktest([partial], "favorites").rounds[0].correct).toBe(0);
  });
});

describe("pastRoundFromText", () => {
  const lines = Array.from({ length: 13 }, (_, i) => `Team${i}a vs Team${i}b ${1.5 + i / 10} 3.40 4.10`).join("\n");

  it("builds a settled round from a pasted coupon and a result code", () => {
    const r = pastRoundFromText("MID13", 13, lines, "1X21X21X21X21", new Date("2026-10-04T12:00:00Z"));
    expect(r.coupon.fixtures).toHaveLength(13);
    expect(Object.keys(r.results)).toHaveLength(13);
    expect(r.coupon.fixtures[0].kickoff).toBe("2026-10-04T12:00:00.000Z");
    expect(r.coupon.fixtures[0].kickoffEstimated).toBeUndefined();
    expect(r.coupon.id).toBe("MID13-past-2026-10-04");
  });

  it("matches score lines and explains a wrong fixture count", () => {
    const r = pastRoundFromText("MID13", 13, lines, "Team0a 2-1 Team0b\nNobody 1-1 Else", new Date("2026-10-04T12:00:00Z"));
    expect(Object.values(r.results)).toEqual(["1"]);
    expect(r.unmatched).toEqual(["Nobody 1-1 Else"]);
    expect(() => pastRoundFromText("MID13", 13, "A vs B 2 3 4", "1", new Date())).toThrow(/Found 1 fixtures/);
  });
});

describe("group play", () => {
  it("counts only your share of the stake and the prize", () => {
    const shared = setShares(setPlaced(slip(), true, "2026-11-02T08:00:00Z", fx), { total: 4, mine: 1 });
    const results = Object.fromEntries(fx.map((f) => [f.id, "1" as Outcome]));
    const [e] = buildLedger([shared], { c1: { fixtures: fx, results, payouts: { 13: 1_000_000 } } });
    expect(e).toMatchObject({ share: 0.25, ticketStake: rules.stake, stake: rules.stake / 4, ticketWon: 1_000_000, won: 250_000 });
    expect(checkLimit([e], 1000, 0, new Date("2026-11-20")).spent).toBe(rules.stake / 4);
  });

  it("validates splits and clears them without leaving undefined fields", () => {
    expect(shareOf(slip())).toBe(1);
    expect(shareOf(slip({ shares: { total: 3, mine: 5 } }))).toBe(1);
    expect(() => setShares(slip(), { total: 4, mine: 5 })).toThrow(/between 1 and the total/);
    const cleared = setShares(setShares(slip(), { total: 3, mine: 2 }), null);
    expect("shares" in cleared).toBe(false);
    expect("shares" in setShares(slip(), { total: 1, mine: 1 })).toBe(false);
  });

  it("writes a summary to send to the group", () => {
    const s = setShares(slip({ name: "Office pool" }), { total: 4, mine: 1 });
    expect(splitSummary(s, 396)).toBe("Office pool (Midweek Jackpot)\nTicket: KES 396, split 4 ways: KES 99 per share.");
    expect(splitSummary(s, 396, 1_000_000)).toMatch(/Won KES 1,000,000: KES 250,000 per share\.$/);
  });
});

describe("bankroll CSV", () => {
  it("lists placed slips oldest first with your share, and escapes formulas in names", async () => {
    const { ledgerCsv } = await import("./bankroll");
    const base = { kind: "MID13" as const, couponId: "c", strategy: "favorites" as const, ticketStake: 198, share: 0.5, payoutMissing: false, slipId: "x" };
    const csv = ledgerCsv([
      { ...base, name: "=HYPERLINK(\"evil\")", placedAt: "2026-12-10T08:00:00Z", stake: 99, ticketWon: 1000, status: "settled", won: 500, correct: 13, tierHit: 13 },
      { ...base, name: "Earlier", placedAt: "2026-12-01T08:00:00Z", stake: 99, ticketWon: 0, status: "pending", won: 0 },
    ]);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("Placed,Slip,Jackpot,Status,Your stake (KES),Your winnings (KES),Net (KES),Ticket stake (KES),Your share,Best correct");
    expect(lines[1]).toBe("2026-12-01,Earlier,Midweek Jackpot,Waiting for results,99,,,198,50%,");
    expect(lines[2].startsWith("2026-12-10,")).toBe(true);
    expect(lines[2]).not.toMatch(/,=HYPERLINK/);
    expect(lines[2]).toMatch(/,Settled,99,500,401,198,50%,13\/13$/);
  });
});
