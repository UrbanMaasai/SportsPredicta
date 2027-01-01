import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { BacktestModal } from "./modals/BacktestModal";
import { loadLocalSlips, loadRounds, saveSettledRound } from "../lib/storage";
import type { Coupon, Outcome } from "../domain/types";
import { coupon } from "../test/factories";

describe("undo after deleting", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("sp.welcome.v1", "done");
  });

  it("brings back a deleted placed slip, still placed with its stake", async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    localStorage.setItem(
      "sp.slips.v1",
      JSON.stringify([{ id: "p1", kind: "MJP17", couponId: "c", name: "My ticket", strategy: "favorites", selections: {}, excluded: [], createdAt: past, updatedAt: past, placedAt: past, stake: 396 }]),
    );
    render(<App />);
    await userEvent.click(screen.getAllByRole("button", { name: "Slips" })[0]);
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete My ticket" }));
    expect(loadLocalSlips()).toHaveLength(0);
    expect(within(dialog).getByRole("status")).toHaveTextContent("Deleted “My ticket”.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Undo" }));
    expect(loadLocalSlips()).toEqual([expect.objectContaining({ id: "p1", placedAt: past, stake: 396 })]);
    expect(within(dialog).getByText("My ticket")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("brings back a deleted round with its results and prizes", async () => {
    const fx = coupon(13, (i) => ({ id: `u${i}`, source: "live", kickoff: "2026-11-01T12:00:00Z" }));
    const c: Coupon = { kind: "MID13", id: "undo-r", title: "Round to undo", fixtures: fx, fetchedAt: "" };
    const results = Object.fromEntries(fx.map((f) => [f.id, "1" as Outcome]));
    saveSettledRound(c, results, { 13: 50_000 });
    render(<BacktestModal open onClose={vi.fn()} kind="MID13" />);
    await userEvent.click(screen.getByText("Manage my rounds"));
    await userEvent.click(screen.getByRole("button", { name: "Delete Round to undo" }));
    expect(loadRounds()["undo-r"]).toBeUndefined();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(loadRounds()["undo-r"]).toMatchObject({ results, payouts: { 13: 50_000 } });
  });
});
