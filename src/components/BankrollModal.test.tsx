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
    expect(within(acc).getByText(/13/, { selector: "span.num" })).toBeInTheDocument();
    expect(within(acc).getByText("Market prices only").closest("tr")).toHaveTextContent("38.5%");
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
