import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { RULES, checkPrizeLookup } from "../domain/jackpot";

describe("prize pool lookup checks", () => {
  it("keeps whole KES amounts for this jackpot's tiers", () => {
    const r = checkPrizeLookup({ 17: 419_123_456.4, 16: "12500000", 15: 2_400_000, 12: 50_000, 99: 1e9 }, RULES.MJP17);
    expect(r.pools).toEqual({ 17: 419_123_456, 16: 12_500_000, 15: 2_400_000 });
    expect(r.tiers).toEqual([17, 16, 15]);
  });

  it("drops misread amounts: too small, too large, not numbers, or larger than a higher tier", () => {
    const r = checkPrizeLookup({ 17: 12.5, 16: 9_000_000_000, 15: "lots", 14: 5_000_000, 13: 6_000_000 }, RULES.MJP17);
    // 14 is kept; 13 is larger than 14, so it is a misread.
    expect(r.pools).toEqual({ 14: 5_000_000 });
  });

  it("ignores anything that isn't an object", () => {
    for (const raw of [null, undefined, [], "x", 5]) expect(checkPrizeLookup(raw, RULES.MID13).tiers).toEqual([]);
    expect(checkPrizeLookup({ 13: 15_500_000 }, RULES.MID13).pools).toEqual({ 13: 15_500_000 });
  });
});

describe("Find this week's pools", () => {
  it("fills the tiers found, keeps the rest, and says where the figures came from", async () => {
    localStorage.clear();
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ pools: { 17: 431_000_000, 16: 13_200_000, 13: 99 }, sources: [{ title: "SportPesa", uri: "https://www.ke.sportpesa.com/jackpots" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<App />);
      await userEvent.click(screen.getByRole("button", { name: "Find this week's pools" }));
      const status = await screen.findByText(/Updated 17\/17, 16\/17\./);
      expect(within(status).getByRole("link", { name: "SportPesa" })).toHaveAttribute("href", "https://www.ke.sportpesa.com/jackpots");
      const tiers = screen.getByRole("region", { name: "Prize tiers" });
      expect(within(tiers).getByText("KES 431M")).toBeInTheDocument();
      expect(within(tiers).getByText("KES 13.2M")).toBeInTheDocument();
      // 13/17 came back as 99, which isn't a plausible pool, so the previous figure stays.
      expect(within(tiers).getByText("KES 300K")).toBeInTheDocument();
      expect(JSON.parse(localStorage.getItem("sp.prizes.v1")!).MJP17.pools[17]).toBe(431_000_000);
      expect(fetchMock.mock.calls[0][0]).toBe("/api/fixtures/prizes");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
