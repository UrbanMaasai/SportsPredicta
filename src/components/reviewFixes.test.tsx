import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { BACKUP_SCHEMA, loadLocalSlips, loadRounds, restoreBackup, saveRoundResults, saveSettledRound } from "../lib/storage";
import { fetchRoundResults } from "../lib/automation";
import { DEFAULT_PRIZES, RULES } from "../domain/jackpot";
import type { Coupon, Slip } from "../domain/types";
import { coupon } from "../test/factories";

const slip = (over: Partial<Slip> = {}): Slip => ({
  id: "s", kind: "MID13", couponId: "c", name: "Mine", strategy: "favorites", selections: {}, excluded: [], createdAt: "", updatedAt: "2026-11-01T00:00:00Z", ...over,
});

describe("restoring prize pools", () => {
  beforeEach(() => localStorage.clear());

  it("applies a backup's pools when this device still has the defaults the app saves on first start", () => {
    localStorage.setItem("sp.prizes.v1", JSON.stringify(DEFAULT_PRIZES)); // what App writes on mount
    const pools = { 17: 431_000_000, 16: 13_000_000, 15: 2_600_000, 14: 850_000, 13: 320_000 };
    const r = restoreBackup({ schema: BACKUP_SCHEMA, slips: [], runs: [], rounds: {}, prizes: { MJP17: { pools } } });
    expect(r.settings).toBe(true);
    const saved = JSON.parse(localStorage.getItem("sp.prizes.v1")!);
    expect(saved.MJP17.pools).toEqual(pools);
    expect(saved.MID13).toEqual(DEFAULT_PRIZES.MID13);
  });

  it("never replaces pools entered on this device, and ignores malformed ones", () => {
    const mine = { ...DEFAULT_PRIZES, MID13: { pools: { 13: 17_000_000 } } };
    localStorage.setItem("sp.prizes.v1", JSON.stringify(mine));
    const r = restoreBackup({
      schema: BACKUP_SCHEMA, slips: [], runs: [], rounds: {},
      prizes: { MID13: { pools: { 13: 99 } }, MJP17: { pools: { 17: "lots" } } },
    });
    expect(r.settings).toBe(false);
    expect(JSON.parse(localStorage.getItem("sp.prizes.v1")!)).toEqual(mine);
  });

  it("shows restored pools in the running app straight away", async () => {
    localStorage.setItem("sp.welcome.v1", "done");
    render(<App />);
    expect(within(screen.getByRole("region", { name: "Prize tiers" })).getByText("KES 400M")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Slips" })[0]);
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Backup" }));
    const backup = { schema: BACKUP_SCHEMA, slips: [], runs: [], rounds: {}, prizes: { MJP17: { pools: { ...DEFAULT_PRIZES.MJP17.pools, 17: 455_000_000 } } } };
    await userEvent.upload(within(dialog).getByLabelText("Restore from file"), new File([JSON.stringify(backup)], "b.json", { type: "application/json" }));
    expect(await within(dialog).findByText(/plus settings/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(within(screen.getByRole("region", { name: "Prize tiers" })).getByText("KES 455M")).toBeInTheDocument();
  });
});

describe("slips with missing or broken fields", () => {
  beforeEach(() => localStorage.clear());

  it("are repaired when only a name, strategy or exclusion list is missing, and left out when picks or lines are wrong", () => {
    const { excluded: _e, ...noExcluded } = slip({ id: "a" });
    void _e;
    const good = slip({ id: "ok" });
    const r = restoreBackup({
      schema: BACKUP_SCHEMA,
      runs: [],
      rounds: {},
      slips: [
        noExcluded,
        { ...slip({ id: "b" }), name: 5 },
        { ...slip({ id: "c" }), strategy: "magic" },
        slip({ id: "d", lines: ["1X2"] }), // Midweek has 13 legs
        slip({ id: "e", lines: ["1".repeat(RULES.MID13.legs)] }),
        good,
      ],
    });
    expect(r.slips).toBe(5);
    const byId = Object.fromEntries(loadLocalSlips().map((s) => [s.id, s]));
    // "d" has a reduced line the wrong length for Midweek: it can't be graded, so it is left out.
    expect(Object.keys(byId).sort()).toEqual(["a", "b", "c", "e", "ok"]);
    expect(byId.a.excluded).toEqual([]);
    expect(byId.b.name).toBe("Slip");
    expect(byId.c.strategy).toBe("custom");
  });

  it("already stored on the device are skipped instead of crashing", () => {
    const { excluded: _x, ...old } = slip({ id: "old" });
    void _x;
    localStorage.setItem("sp.slips.v1", JSON.stringify([{ id: "broken", kind: "MID13" }, old, slip({ id: "fine" })]));
    expect(loadLocalSlips().map((s) => [s.id, s.excluded])).toEqual([
      ["old", []],
      ["fine", []],
    ]);
  });
});

describe("a results lookup never overwrites what you entered meanwhile", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => localStorage.clear());

  it("keeps a result and a payout entered while the search ran", async () => {
    const past = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const fx = coupon(13, (i) => ({ id: `m${i}`, source: "live", kickoff: past }));
    const c: Coupon = { kind: "MID13", id: "race", title: "Race", fixtures: fx, fetchedAt: "" };
    saveSettledRound(c, {});
    const startedWith = loadRounds()[c.id];
    let answer!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res) => (answer = res))));
    const lookup = fetchRoundResults(startedWith);
    // While the search runs, the user enters leg 3 as a draw and the jackpot payout.
    saveRoundResults(c.id, { m3: "X" }, { 13: 12_000_000 });
    // The search comes back with every leg as a home win (including leg 3) and no payout.
    answer(new Response(JSON.stringify({ matches: fx.map((_, i) => ({ index: i, homeGoals: 1, awayGoals: 0, status: "FT" })), sources: [] }), { status: 200 }));
    const got = await lookup;
    const saved = loadRounds()[c.id];
    expect(saved.results.m3).toBe("X");
    expect(saved.payouts[13]).toBe(12_000_000);
    expect(Object.keys(saved.results)).toHaveLength(13);
    expect(got.filled).toBe(12);
  });
});
