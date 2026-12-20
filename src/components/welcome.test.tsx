import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";

describe("welcome guide", () => {
  beforeEach(() => localStorage.clear());

  it("shows on a first visit, opens Import, and stays away once dismissed", async () => {
    const { unmount } = render(<App />);
    expect(screen.getByRole("region", { name: "Welcome to SportsPredicta" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import coupon" }));
    expect(await screen.findByRole("dialog", { name: /Load Mega Jackpot Pro fixtures/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "Welcome to SportsPredicta" })).not.toBeInTheDocument();
    unmount();
    render(<App />);
    expect(screen.queryByRole("region", { name: "Welcome to SportsPredicta" })).not.toBeInTheDocument();
  });

  it("isn't shown to someone who already has saved slips", () => {
    localStorage.setItem("sp.slips.v1", JSON.stringify([{ id: "x", kind: "MJP17", couponId: "c", name: "Old", strategy: "favorites", selections: {}, excluded: [], createdAt: "", updatedAt: "2026-01-01" }]));
    render(<App />);
    expect(screen.queryByRole("region", { name: "Welcome to SportsPredicta" })).not.toBeInTheDocument();
  });
});
