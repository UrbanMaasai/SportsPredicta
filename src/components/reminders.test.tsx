import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { RemindersModal } from "./modals/RemindersModal";
import { DEFAULT_AUTOMATION, type AutomationSettings } from "../domain/automation";
import { loadRounds, saveSettledRound } from "../lib/storage";
import type { Coupon } from "../domain/types";
import { coupon } from "../test/factories";

const H = 3_600_000;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("Reminders & updates dialog", () => {
  it("everything starts off, and switching one on updates the settings", async () => {
    let settings: AutomationSettings = DEFAULT_AUTOMATION;
    const onChange = vi.fn((fn: (s: AutomationSettings) => AutomationSettings) => (settings = fn(settings)));
    const { rerender } = render(<RemindersModal open onClose={vi.fn()} settings={settings} onChange={onChange} />);
    const switches = screen.getAllByRole("switch");
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
    await userEvent.click(screen.getByRole("switch", { name: "Check results automatically" }));
    expect(settings.autoResults).toBe(true);
    rerender(<RemindersModal open onClose={vi.fn()} settings={settings} onChange={onChange} />);
    expect(screen.getByRole("switch", { name: "Check results automatically" })).toHaveAttribute("aria-checked", "true");
    // jsdom has no Notification API: the dialog says reminders appear inside the app.
    expect(screen.getByRole("status")).toHaveTextContent(/can't show notifications/);
  });
});

describe("automatic helpers in the app", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("looks up results for a finished round once switched on, and tells you", async () => {
    const past = new Date(Date.now() - 6 * H).toISOString();
    const fx = coupon(13, (i) => ({ id: `a${i}`, source: "live", kickoff: past }));
    const c: Coupon = { kind: "MID13", id: "auto-1", title: "Midweek auto", fixtures: fx, fetchedAt: "" };
    saveSettledRound(c, {});
    localStorage.setItem("sp.automation.v1", JSON.stringify({ ...DEFAULT_AUTOMATION, autoResults: true }));
    const fetchMock = vi.fn(async () => json({ matches: fx.map((_, i) => ({ index: i, homeGoals: 2, awayGoals: 1, status: "FT" })), sources: [] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    expect(await screen.findByText(/Midweek Jackpot: all results are in/)).toBeInTheDocument();
    expect(Object.keys(loadRounds()["auto-1"].results)).toHaveLength(13);
    // The notice shows as soon as the lookup reports back; the last-checked time is saved just after.
    await waitFor(() => expect(JSON.parse(localStorage.getItem("sp.automation.v1")!).lastResults["auto-1"]).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says what your placed slips won when the round settles", async () => {
    const past = new Date(Date.now() - 6 * H).toISOString();
    const fx = coupon(13, (i) => ({ id: `w${i}`, source: "live", kickoff: past }));
    const c: Coupon = { kind: "MID13", id: "auto-win", title: "Midweek win", fixtures: fx, fetchedAt: "" };
    saveSettledRound(c, {});
    const homes = Object.fromEntries(fx.map((f) => [f.id, ["1"]]));
    localStorage.setItem(
      "sp.slips.v1",
      JSON.stringify([{ id: "p1", kind: "MID13", couponId: c.id, name: "Homes", strategy: "favorites", selections: homes, excluded: [], createdAt: past, updatedAt: past, placedAt: past, stake: 99 }]),
    );
    localStorage.setItem("sp.automation.v1", JSON.stringify({ ...DEFAULT_AUTOMATION, autoResults: true }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ matches: fx.map((_, i) => ({ index: i, homeGoals: 2, awayGoals: 1, status: "FT" })), payouts: { "13": 15_000_000 }, sources: [] })),
    );
    render(<App />);
    expect(await screen.findByText(/Your placed slips won KES 15,000,000 \(best 13\/13\)/)).toBeInTheDocument();
  });

  it("does nothing in the background while every switch is off", async () => {
    const past = new Date(Date.now() - 6 * H).toISOString();
    saveSettledRound({ kind: "MID13", id: "auto-2", title: "x", fixtures: coupon(13, (i) => ({ id: `b${i}`, source: "live", kickoff: past })), fetchedAt: "" }, {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
