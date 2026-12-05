import { describe, expect, it } from "vitest";
import { dueCloseReminders, oddsRefreshDue, pruneAutomation, roundsToCheck, DEFAULT_AUTOMATION, RESULTS_RETRY_MS } from "./automation";
import type { Coupon } from "./types";
import { coupon } from "../test/factories";

const H = 3_600_000;
const ko = Date.parse("2026-12-06T12:00:00Z");
const real = (kickoff = ko, source: "live" | "seed" = "live"): Coupon => ({
  kind: "MID13",
  id: `c-${kickoff}-${source}`,
  title: "Midweek 49",
  fixtures: coupon(13, (i) => ({ id: `x${i}`, source, kickoff: new Date(kickoff + i * H).toISOString() })),
  fetchedAt: "",
});

describe("coupon-closing reminders", () => {
  it("fires the 2-hour and 15-minute reminders once each, in their windows", () => {
    const c = real();
    expect(dueCloseReminders(c, ko - 3 * H, [])).toEqual([]);
    const two = dueCloseReminders(c, ko - 90 * 60_000, []);
    expect(two.map((r) => r.key)).toEqual([`close-2h:${c.id}`]);
    expect(two[0].title).toBe("Midweek Jackpot closes in about 2 hours");
    expect(dueCloseReminders(c, ko - 90 * 60_000, [two[0].key])).toEqual([]);
    expect(dueCloseReminders(c, ko - 10 * 60_000, [two[0].key]).map((r) => r.key)).toEqual([`close-15m:${c.id}`]);
    expect(dueCloseReminders(c, ko + 1, [])).toEqual([]);
  });

  it("never reminds about the sample coupon or sends a missed 2-hour reminder late", () => {
    expect(dueCloseReminders(real(ko, "seed"), ko - 90 * 60_000, [])).toEqual([]);
    // App opened 10 minutes before kickoff: only the 15-minute reminder, not a late 2-hour one.
    expect(dueCloseReminders(real(), ko - 10 * 60_000, []).map((r) => r.key)).toEqual([`close-15m:${real().id}`]);
  });
});

describe("automatic lookups", () => {
  it("checks a finished round, then waits before retrying", () => {
    const c = real(ko - 20 * H);
    const rounds = [{ coupon: c, results: {} }];
    const now = ko;
    expect(roundsToCheck(rounds, now, {})).toHaveLength(1);
    const last = { [c.id]: new Date(now).toISOString() };
    expect(roundsToCheck(rounds, now + H, last)).toHaveLength(0);
    expect(roundsToCheck(rounds, now + RESULTS_RETRY_MS, last)).toHaveLength(1);
  });

  it("refreshes odds only for a real coupon that hasn't kicked off, every few hours", () => {
    const c = real();
    expect(oddsRefreshDue(c, ko - 10 * H, {})).toBe(true);
    expect(oddsRefreshDue(c, ko - 9 * H, { [c.id]: new Date(ko - 10 * H).toISOString() })).toBe(false);
    expect(oddsRefreshDue(c, ko - 6 * H, { [c.id]: new Date(ko - 10 * H).toISOString() })).toBe(true);
    expect(oddsRefreshDue(c, ko + 1, {})).toBe(false);
    expect(oddsRefreshDue(real(ko, "seed"), ko - 10 * H, {})).toBe(false);
  });

  it("forgets bookkeeping for coupons that are gone", () => {
    const s = { ...DEFAULT_AUTOMATION, fired: ["close-2h:a", "close-2h:b"], lastResults: { a: "x", b: "y" }, lastOdds: { b: "z" } };
    expect(pruneAutomation(s, ["a"])).toMatchObject({ fired: ["close-2h:a"], lastResults: { a: "x" }, lastOdds: {} });
  });
});
