import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { SlipsModal } from "./modals/SlipsModal";
import {
  BACKUP_SCHEMA,
  exportBackup,
  loadBankroll,
  loadLocalSlips,
  loadRounds,
  restoreBackup,
  saveBankroll,
  saveLocalSlip,
  saveSettledRound,
} from "../lib/storage";
import { roundsAwaitingResults } from "../domain/results";
import { RULES } from "../domain/jackpot";
import type { Coupon, Outcome, Slip } from "../domain/types";
import { coupon } from "../test/factories";

const hour = 3_600_000;
const mkCoupon = (id: string, kickoff: string, kind: Coupon["kind"] = "MID13"): Coupon => ({
  kind,
  id,
  title: `Round ${id}`,
  fixtures: coupon(RULES[kind].legs, (i) => ({ id: `${id}-${i}`, source: "live", kickoff })),
  fetchedAt: "",
});
const slip = (id: string, updatedAt: string, name = id): Slip => ({
  id, kind: "MID13", couponId: "c", name, strategy: "favorites", selections: {}, excluded: [], createdAt: updatedAt, updatedAt,
});

describe("backup and restore", () => {
  beforeEach(() => localStorage.clear());

  it("round-trips slips, rounds and settings into an empty device", () => {
    saveLocalSlip(slip("a", "2026-11-01T00:00:00Z"));
    saveSettledRound(mkCoupon("r1", "2026-11-01T12:00:00Z"), { "r1-0": "1" });
    saveBankroll({ monthlyLimit: 2000 });
    const backup = JSON.parse(JSON.stringify(exportBackup()));
    expect(backup.schema).toBe(BACKUP_SCHEMA);
    localStorage.clear();
    expect(restoreBackup(backup)).toEqual({ slips: 1, runs: 0, rounds: 1, settings: true });
    expect(loadLocalSlips().map((s) => s.id)).toEqual(["a"]);
    expect(Object.keys(loadRounds())).toEqual(["r1"]);
    expect(loadBankroll().monthlyLimit).toBe(2000);
  });

  it("merges without deleting and keeps the newer copy and this device's settings", () => {
    saveLocalSlip(slip("a", "2026-11-05T00:00:00Z", "newer here"));
    saveLocalSlip(slip("b", "2026-11-01T00:00:00Z"));
    saveBankroll({ monthlyLimit: 500 });
    const backup = {
      schema: BACKUP_SCHEMA,
      slips: [slip("a", "2026-11-01T00:00:00Z", "older in backup"), slip("c", "2026-11-02T00:00:00Z"), { junk: true }],
      runs: [],
      rounds: {},
      bankroll: { monthlyLimit: 9999 },
    };
    expect(restoreBackup(backup)).toMatchObject({ slips: 1, settings: false });
    const slips = loadLocalSlips();
    expect(slips.map((s) => s.id).sort()).toEqual(["a", "b", "c"]);
    expect(slips.find((s) => s.id === "a")?.name).toBe("newer here");
    expect(loadBankroll().monthlyLimit).toBe(500);
  });

  it("skips damaged or edited entries that would break the screens", () => {
    const good = mkCoupon("ok", "2026-11-01T12:00:00Z");
    const bad = { ...good, id: "bad", fixtures: good.fixtures.map((f, i) => (i ? f : { ...f, odds: { home: "2.1", draw: 3, away: 4 } })) };
    const backup = {
      schema: BACKUP_SCHEMA,
      slips: [slip("s-ok", "2026-11-01T00:00:00Z"), { ...slip("s-bad", "2026-11-01T00:00:00Z"), selections: { a: "1X" } }],
      runs: [],
      rounds: {
        ok: { coupon: good, results: {}, payouts: {}, updatedAt: "2026-11-02T00:00:00Z" },
        bad: { coupon: bad, results: {}, payouts: {}, updatedAt: "2026-11-02T00:00:00Z" },
        weird: { coupon: good, results: { x: "H" }, payouts: {}, updatedAt: "2026-11-02T00:00:00Z" },
      },
    };
    expect(restoreBackup(backup)).toMatchObject({ slips: 1, rounds: 1 });
    expect(Object.keys(loadRounds())).toEqual(["ok"]);
    expect(loadLocalSlips().map((s) => s.id)).toEqual(["s-ok"]);
  });

  it("refuses files that aren't backups", () => {
    expect(() => restoreBackup({ slips: [] })).toThrow(/isn't a SportsPredicta backup/);
    expect(() => restoreBackup([1, 2])).toThrow();
  });

  it("restores from the Slips dialog and reports what changed", async () => {
    const onRestored = vi.fn();
    render(<SlipsModal open onClose={vi.fn()} slips={[]} currentCouponId="x" onRestore={vi.fn()} onDelete={vi.fn()} syncLabel="" onRestored={onRestored} />);
    await userEvent.click(screen.getByRole("button", { name: "Backup" }));
    const file = new File([JSON.stringify({ schema: BACKUP_SCHEMA, slips: [slip("z", "2026-11-01T00:00:00Z")], runs: [], rounds: {} })], "b.json", {
      type: "application/json",
    });
    await userEvent.upload(screen.getByLabelText("Restore from file"), file);
    expect(await screen.findByText("Restored 1 slip, 0 rounds, 0 strategy runs to this device.")).toBeInTheDocument();
    expect(onRestored).toHaveBeenCalled();
    await userEvent.upload(screen.getByLabelText("Restore from file"), new File(["nope"], "x.json", { type: "application/json" }));
    expect(await screen.findByText("That file isn't valid JSON.")).toBeInTheDocument();
  });
});

describe("results due", () => {
  const now = Date.parse("2026-11-20T12:00:00Z");
  it("flags finished rounds missing results, but not upcoming, settled or undated ones", () => {
    const done = { coupon: mkCoupon("done", new Date(now - 3 * hour).toISOString()), results: {} };
    const live = { coupon: mkCoupon("live", new Date(now - hour).toISOString()), results: {} };
    const settledC = mkCoupon("settled", new Date(now - 5 * hour).toISOString());
    const settled = { coupon: settledC, results: Object.fromEntries(settledC.fixtures.map((f) => [f.id, "1" as Outcome])) };
    const undatedC = mkCoupon("undated", new Date(now - 9 * hour).toISOString());
    const undated = { coupon: { ...undatedC, fixtures: undatedC.fixtures.map((f) => ({ ...f, kickoffEstimated: true })) }, results: {} };
    expect(roundsAwaitingResults([done, live, settled, undated], now).map((r) => r.coupon.id)).toEqual(["done"]);
  });

  it("shows a reminder that opens Results on the finished round", async () => {
    saveSettledRound(mkCoupon("mid-old", new Date(Date.now() - 4 * hour).toISOString()), {});
    localStorage.setItem("sp.session.v1", JSON.stringify({ kind: "MID13", view: "coupon", byKind: {}, savedAt: new Date().toISOString() }));
    render(<App />);
    const banner = await screen.findByText(/Results due:/);
    await userEvent.click(within(banner.closest("div")!).getByRole("button", { name: "Enter results" }));
    expect(await screen.findByRole("combobox", { name: "Coupon" })).toHaveValue("mid-old");
  });
});

describe("spending limit in the slip panel", () => {
  beforeEach(() => localStorage.clear());
  it("warns before saving a slip that would pass this month's limit", async () => {
    saveBankroll({ monthlyLimit: 10 });
    render(<App />);
    expect(await screen.findByText(/more than the KES 10 left of your KES 10 monthly limit/)).toBeInTheDocument();
  });
});
