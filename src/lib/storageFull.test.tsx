import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { loadLocalSlips, onStorageFull, saveLocalSlip, saveOddsHistory } from "./storage";
import type { Slip } from "../domain/types";

const slip: Slip = { id: "s", kind: "MID13", couponId: "c", name: "Mine", strategy: "favorites", selections: {}, excluded: [], createdAt: "", updatedAt: "2026-12-01T00:00:00Z" };
const quota = () => new DOMException("full", "QuotaExceededError");

describe("when this browser's storage is full", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("drops the odds-drift history to make room, and the save goes through", () => {
    saveOddsHistory({ big: { snapshots: [{ at: "2026-12-01T00:00:00Z", home: 2, draw: 3, away: 4 }] } } as never);
    expect(localStorage.getItem("sp.odds.v1")).not.toBeNull();
    const real = Storage.prototype.setItem;
    // Full until the odds history is gone.
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (this.getItem("sp.odds.v1") !== null && k !== "sp.odds.v1") throw quota();
      return real.call(this, k, v);
    });
    const told = vi.fn();
    const off = onStorageFull(told);
    saveLocalSlip(slip);
    off();
    expect(localStorage.getItem("sp.odds.v1")).toBeNull();
    expect(loadLocalSlips().map((s) => s.id)).toEqual(["s"]);
    expect(told).not.toHaveBeenCalled();
  });

  it("says so in the app instead of claiming the slip was saved", async () => {
    localStorage.setItem("sp.welcome.v1", "done");
    render(<App />);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw quota();
    });
    await userEvent.type(screen.getByPlaceholderText("Name this slip"), "Lost?");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/storage for SportsPredicta is full/)).toBeInTheDocument();
    expect(screen.queryByText(/Saved “Lost\?” on this device/)).toBeNull();
  });
});
