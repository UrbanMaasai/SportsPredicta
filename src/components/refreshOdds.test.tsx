import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { applyOddsToFixtures, NEUTRAL_ODDS } from "../domain/parser";
import { loadOddsHistory, loadRounds } from "../lib/storage";
import type { Coupon } from "../domain/types";
import { coupon } from "../test/factories";

const later = new Date(Date.now() + 2 * 86_400_000).toISOString();
const fx = coupon(13, (i) => ({ id: `r${i}`, home: `Club${i}`, away: `Side${i}`, source: "live", kickoff: later, odds: i < 3 ? NEUTRAL_ODDS : { home: 2, draw: 3.3, away: 3.6 } })).map(
  (f, i) => (i < 3 ? { ...f, oddsMissing: true } : f),
);
const live: Coupon = { kind: "MID13", id: "mid-live", title: "Midweek live", fixtures: fx, fetchedAt: "" };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("applyOddsToFixtures", () => {
  it("fills placeholders, records moves, ignores bad prices and keeps ids", () => {
    const targets = ["r0", "r1", "r3", "r4"];
    const up = applyOddsToFixtures(fx, targets, {
      odds: [
        { index: 0, home: 1.9, draw: 3.4, away: 4.1 },
        { index: 1, home: 0.5, draw: 3, away: 4 },
        { index: 2, home: 2.1, draw: 3.3, away: 3.4 },
        { index: 3, home: 2, draw: 3.3, away: 3.6 },
      ],
    });
    expect(up).toMatchObject({ filled: 1, moved: 1 });
    expect(up.fixtures[0]).toMatchObject({ id: "r0", odds: { home: 1.9, draw: 3.4, away: 4.1 } });
    expect("oddsMissing" in up.fixtures[0]).toBe(false);
    expect(up.fixtures[1].oddsMissing).toBe(true);
    expect(up.fixtures[4]).toBe(fx[4]);
  });
});

describe("Find odds for the loaded coupon", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      "sp.session.v1",
      JSON.stringify({ kind: "MID13", view: "coupon", savedAt: new Date().toISOString(), byKind: { MID13: { coupon: live, selections: { r0: ["X"] }, excluded: [], strategy: "custom", doubles: 0 } } }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("looks up the open matches, keeps picks, and records prices", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ odds: [{ index: 0, home: 1.9, draw: 3.4, away: 4.1 }, { index: 3, home: 2.4, draw: 3.2, away: 3 }], sources: [] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Find odds" }));
    expect(await screen.findByText(/Added market odds for 1 leg; prices moved on 1 leg/)).toBeInTheDocument();
    expect(screen.getByText(/2 still without odds/)).toBeInTheDocument();
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body).fixtures;
    expect(sent).toHaveLength(13);
    expect(screen.getByRole("button", { name: /Leg 1 pick 1/ })).toHaveTextContent("1.90");
    expect(screen.getByRole("button", { name: /Leg 1 pick X/ })).toHaveAttribute("aria-pressed", "true");
    expect(loadRounds()["mid-live"].coupon.fixtures[0].odds.home).toBe(1.9);
    expect(Object.keys(loadOddsHistory()).length).toBeGreaterThan(0);
  });

  it("explains when the lookup fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "GEMINI_API_KEY is not set" }), { status: 503 })));
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Find odds" }));
    expect(await screen.findByText(/GEMINI_API_KEY/)).toBeInTheDocument();
  });
});

describe("big odds moves on your picks", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      "sp.session.v1",
      JSON.stringify({ kind: "MID13", view: "coupon", savedAt: new Date().toISOString(), byKind: { MID13: { coupon: live, selections: { r3: ["1"], r4: ["X"], r5: ["2"] }, excluded: [], strategy: "custom", doubles: 0 } } }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("are called out after a refresh, largest first; small moves and unpicked outcomes are not", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        json({
          odds: [
            { index: 3, home: 2.4, draw: 3.3, away: 3.6 }, // picked 1: 2.00 → 2.40, +20%
            { index: 4, home: 1.5, draw: 3.4, away: 3.6 }, // picked X: 3.30 → 3.40, only +3%; home moved a lot but isn't picked
            { index: 5, home: 2, draw: 3.3, away: 2.7 }, // picked 2: 3.60 → 2.70, −25%
          ],
          sources: [],
        }),
      ),
    );
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Find odds" }));
    expect(
      await screen.findByText(/^Big odds moves on your picks: leg 6 Side5 3\.60 → 2\.70 \(more likely\); leg 4 Club3 2\.00 → 2\.40 \(less likely\)\./),
    ).toBeInTheDocument();
  });
});

describe("pickMoves", () => {
  it("skips legs that had no real odds before (their first prices are not a move)", async () => {
    const { pickMoves } = await import("../domain/drift");
    const after = fx.map((f) => ({ ...f, oddsMissing: undefined, odds: { home: 5, draw: 5, away: 5 } }));
    expect(pickMoves(fx, after, { r0: ["1"] })).toEqual([]);
    expect(pickMoves(fx, after, { r3: ["1"] })).toHaveLength(1);
  });
});
