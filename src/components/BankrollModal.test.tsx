import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BankrollModal } from "./modals/BankrollModal";
import { SlipsModal } from "./modals/SlipsModal";
import { BacktestModal } from "./modals/BacktestModal";
import { loadBankroll, loadRounds, saveBankroll, saveSettledRound } from "../lib/storage";
import { setPlaced } from "../domain/bankroll";
import { RULES } from "../domain/jackpot";
import type { Coupon, Outcome, Slip } from "../domain/types";
import { coupon } from "../test/factories";

const fx = coupon(13, (i) => ({ id: `m${i + 1}`, source: "live", home: `H${i + 1}`, away: `A${i + 1}` }));
const c: Coupon = { kind: "MID13", id: "mid-1", title: "Midweek 1", fixtures: fx, fetchedAt: "" };
const homes = Object.fromEntries(fx.map((f) => [f.id, ["1"] as Outcome[]]));
const base: Slip = { id: "s1", kind: "MID13", couponId: c.id, name: "Homes", strategy: "favorites", selections: homes, excluded: [], createdAt: "", updatedAt: "" };
const now = new Date("2026-11-20T12:00:00Z").getTime();
const stake = RULES.MID13.stake;

describe("Bankroll", () => {
  beforeEach(() => localStorage.clear());

  it("shows stakes, settled winnings and net for the month", () => {
    saveSettledRound(c, Object.fromEntries(fx.map((f) => [f.id, "1" as Outcome])), { 13: 50_000 });
    const placed = setPlaced(base, true, "2026-11-10T08:00:00Z");
    const pending = setPlaced({ ...base, id: "s2", name: "Pending", couponId: "other" }, true, "2026-11-11T08:00:00Z");
    render(<BankrollModal open onClose={vi.fn()} slips={[placed, pending, { ...base, id: "s3", name: "Just saved" }]} onUnplace={vi.fn()} now={now} />);
    const rows = screen.getAllByRole("row");
    expect(screen.getByText("Homes").closest("tr")).toHaveTextContent("Settled");
    expect(screen.getByText("Pending").closest("tr")).toHaveTextContent("Waiting for results");
    expect(screen.queryByText("Just saved")).not.toBeInTheDocument();
    expect(rows.length).toBeGreaterThan(3);
    expect(screen.getByText("Won this month").nextSibling).toHaveTextContent("50,000");
    expect(screen.getByText((_, el) => el?.tagName === "P" && /^1 slip is waiting for results/.test(el.textContent ?? ""))).toBeInTheDocument();
  });

  it("saves a monthly limit and shows how much is left", async () => {
    const placed = setPlaced(base, true, "2026-11-10T08:00:00Z");
    render(<BankrollModal open onClose={vi.fn()} slips={[placed]} onUnplace={vi.fn()} now={now} />);
    await userEvent.type(screen.getByLabelText("Monthly spending limit (KES)"), "500");
    await userEvent.click(screen.getByRole("button", { name: "Set limit" }));
    expect(loadBankroll().monthlyLimit).toBe(500);
    expect(screen.getByRole("meter", { name: "Share of monthly limit used" })).toHaveAttribute("aria-valuenow", String(stake));
    expect(screen.getByText(/left of KES/)).toBeInTheDocument();
  });
});

describe("Marking slips as placed", () => {
  beforeEach(() => localStorage.clear());

  it("places a slip, and asks for a second click when it breaks the monthly limit", async () => {
    const onPlace = vi.fn();
    saveBankroll({ monthlyLimit: stake / 2 });
    render(<SlipsModal open onClose={vi.fn()} slips={[base]} currentCouponId={c.id} onRestore={vi.fn()} onDelete={vi.fn()} syncLabel="" onPlace={onPlace} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark placed" }));
    expect(onPlace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/past your .* monthly limit/);
    await userEvent.click(screen.getByRole("button", { name: "Place anyway" }));
    expect(onPlace).toHaveBeenCalledWith(base, true);
  });

  it("offers to unmark a placed slip", async () => {
    const onPlace = vi.fn();
    const placed = setPlaced(base, true);
    render(<SlipsModal open onClose={vi.fn()} slips={[placed]} currentCouponId={c.id} onRestore={vi.fn()} onDelete={vi.fn()} syncLabel="" onPlace={onPlace} />);
    expect(screen.getByText(/Placed · KES/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Unmark placed" }));
    expect(onPlace).toHaveBeenCalledWith(placed, false);
  });
});

describe("Backtest: past rounds and accuracy", () => {
  beforeEach(() => localStorage.clear());

  it("adds a pasted past round, then scores it", async () => {
    render(<BacktestModal open onClose={vi.fn()} kind="MID13" />);
    await userEvent.click(screen.getByRole("button", { name: "Add a past round" }));
    const form = screen.getByRole("region", { name: "Add a past round" });
    const lines = Array.from({ length: 13 }, (_, i) => `Club${i} vs Side${i} 1.80 3.40 4.50`).join("\n");
    await userEvent.click(within(form).getByLabelText(/Fixtures, one per line/));
    await userEvent.paste(lines);
    await userEvent.type(within(form).getByLabelText(/Date played/), "2026-10-04");
    await userEvent.click(within(form).getByLabelText(/Results: a code/));
    await userEvent.paste("1X21X21X21X21");
    await userEvent.click(within(form).getByRole("button", { name: "Save round" }));
    expect(Object.keys(loadRounds())).toEqual(["MID13-past-2026-10-04"]);
    expect(screen.getByRole("button", { name: "My rounds (1)" })).toHaveAttribute("aria-pressed", "true");
    const acc = screen.getByRole("region", { name: "Prediction accuracy" });
    expect(within(acc).getByText(/13 settled legs across 1 round/)).toBeInTheDocument();
    expect(within(acc).getByText("Market prices only").closest("tr")).toHaveTextContent("38.5%");
    expect(acc).toHaveTextContent("no real form data, so the model equals market prices");
  });

  it("explains a missing result instead of saving a half-settled round", async () => {
    render(<BacktestModal open onClose={vi.fn()} kind="MID13" />);
    await userEvent.click(screen.getByRole("button", { name: "Add a past round" }));
    const form = screen.getByRole("region", { name: "Add a past round" });
    const lines = Array.from({ length: 13 }, (_, i) => `Club${i} vs Side${i}`).join("\n");
    await userEvent.click(within(form).getByLabelText(/Fixtures, one per line/));
    await userEvent.paste(lines);
    await userEvent.type(within(form).getByLabelText(/Date played/), "2026-10-04");
    await userEvent.type(within(form).getByLabelText(/Results: a code/), "1X2");
    await userEvent.click(within(form).getByRole("button", { name: "Save round" }));
    expect(within(form).getByRole("alert")).toHaveTextContent("10 fixtures have no result");
    expect(loadRounds()).toEqual({});
  });
});

describe("Splitting a slip (group play)", () => {
  beforeEach(() => localStorage.clear());

  it("records a split, shows your share, and rejects impossible ones", async () => {
    const onShare = vi.fn();
    const placed = setPlaced({ ...base, selections: { ...homes, m1: ["1", "X"], m2: ["1", "2"] } }, true);
    render(<SlipsModal open onClose={vi.fn()} slips={[placed]} currentCouponId={c.id} onRestore={vi.fn()} onDelete={vi.fn()} syncLabel="" onShare={onShare} />);
    await userEvent.click(screen.getByRole("button", { name: "Split" }));
    const form = screen.getByRole("form", { name: "Split Homes" });
    const [total, mine] = within(form).getAllByRole("spinbutton");
    await userEvent.clear(total);
    await userEvent.type(total, "4");
    expect(form).toHaveTextContent(`Each share costs KES ${stake}`);
    await userEvent.clear(mine);
    await userEvent.type(mine, "5");
    await userEvent.click(within(form).getByRole("button", { name: "Save split" }));
    expect(within(form).getByRole("alert")).toHaveTextContent(/whole numbers/);
    await userEvent.clear(mine);
    await userEvent.type(mine, "1");
    await userEvent.click(within(form).getByRole("button", { name: "Save split" }));
    expect(onShare).toHaveBeenCalledWith(placed, { total: 4, mine: 1 });
  });

  it("shows the share in Slips and Bankroll", () => {
    const shared = { ...setPlaced(base, true, "2026-11-10T08:00:00Z"), shares: { total: 3, mine: 1 } };
    const { unmount } = render(<SlipsModal open onClose={vi.fn()} slips={[shared]} currentCouponId={c.id} onRestore={vi.fn()} onDelete={vi.fn()} syncLabel="" onShare={vi.fn()} />);
    expect(screen.getByText(/Your share/)).toHaveTextContent("Your share 1/3 · KES 33");
    expect(screen.getByRole("button", { name: "Copy split" })).toBeInTheDocument();
    const wa = screen.getByRole("link", { name: "WhatsApp" });
    expect(decodeURIComponent(wa.getAttribute("href")!)).toMatch(/^https:\/\/wa\.me\/\?text=.*per share/s);
    unmount();
    render(<BankrollModal open onClose={vi.fn()} slips={[shared]} onUnplace={vi.fn()} now={now} />);
    expect(screen.getByText("Homes").closest("tr")).toHaveTextContent(`Your share of a KES ${stake} ticket`);
    expect(screen.getByText("Staked this month").nextSibling).toHaveTextContent("KES 33");
  });
});

describe("Season so far", () => {
  beforeEach(() => localStorage.clear());

  it("summarises settled slips: prize rate, best result, biggest win, and each strategy", async () => {
    const { buildLedger, season } = await import("../domain/bankroll");
    const results = Object.fromEntries(fx.map((f, i) => [f.id, (i < 12 ? "1" : "2") as Outcome]));
    saveSettledRound(c, results, { 13: 80_000 });
    // "Homes" misses one leg (12/13, no prize); "Doubled" covers it and wins the jackpot.
    const a = setPlaced(base, true, "2026-11-10T08:00:00Z");
    const b = setPlaced({ ...base, id: "s2", name: "Doubled", strategy: "bold", selections: { ...homes, m13: ["1", "2"] } }, true, "2026-11-11T08:00:00Z");
    const ledger = buildLedger([a, b], { [c.id]: { fixtures: fx, results, payouts: { 13: 80_000 } } });
    const s = season(ledger);
    expect(s).toMatchObject({ settled: 2, prizes: 1, prizeRate: 0.5, bestCorrect: { correct: 13, legs: 13, name: "Doubled" }, bestWin: { won: 80_000, name: "Doubled" } });
    expect(s.running.map((r) => r.net)).toEqual([-stake, -stake - 2 * stake + 80_000]);
    expect(s.byStrategy.map((r) => [r.strategy, r.prizes])).toEqual([
      ["favorites", 0],
      ["bold", 1],
    ]);

    render(<BankrollModal open onClose={vi.fn()} slips={[a, b]} onUnplace={vi.fn()} now={now} />);
    const section = screen.getByRole("region", { name: "Season so far" });
    expect(within(section).getByText("Won a prize", { selector: "dt" }).nextSibling).toHaveTextContent("1 of 2");
    expect(within(section).getByText("Best result").nextSibling).toHaveTextContent("13/13");
    expect(within(section).getByText("Biggest win").nextSibling).toHaveTextContent("KES 80,000");
    expect(within(section).getByRole("img", { name: "Running net after each settled slip" })).toBeInTheDocument();
    expect(within(section).getByText("Bold value").closest("tr")).toHaveTextContent("+KES 79,802");
  });

  it("stays hidden until a placed slip is settled", () => {
    render(<BankrollModal open onClose={vi.fn()} slips={[setPlaced(base, true, "2026-11-10T08:00:00Z")]} onUnplace={vi.fn()} now={now} />);
    expect(screen.queryByRole("region", { name: "Season so far" })).not.toBeInTheDocument();
  });
});
