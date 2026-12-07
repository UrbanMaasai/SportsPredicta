import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReducedModal } from "./modals/ReducedModal";
import { RULES } from "../domain/jackpot";
import { buildStrategy } from "../domain/strategies";
import { sampleCoupon } from "../domain/fixtures";

const now = new Date("2030-01-01T00:00:00Z");

describe("reduced system dialog", () => {
  it("plays 16 of 128 lines for seven doubles, with SMS codes, and can guarantee 15/17 with fewer", async () => {
    const fixtures = sampleCoupon("MJP17", now).fixtures;
    render(<ReducedModal open onClose={vi.fn()} fixtures={fixtures} selections={buildStrategy("balanced", fixtures, 7)} rules={RULES.MJP17} />);
    expect(screen.getByText("16 of 128")).toBeInTheDocument();
    expect(screen.getByText("KES 11,088")).toBeInTheDocument(); // saving: 112 lines × 99
    const codes = screen.getByText(/^MJP#/).textContent!.split("\n");
    expect(codes).toHaveLength(16);
    expect(codes.every((c) => /^MJP#[1X2]{17}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(16);
    expect(screen.getAllByRole("row")).toHaveLength(1 + 5); // header + tiers 17..13

    await userEvent.click(screen.getByRole("button", { name: "15/17 guaranteed" }));
    expect(screen.getByText("7 of 128")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent("MJP#"));
  });

  it("explains when there is nothing to reduce, and that Midweek can't guarantee a prize", () => {
    const fixtures = sampleCoupon("MJP17", now).fixtures;
    const { unmount } = render(<ReducedModal open onClose={vi.fn()} fixtures={fixtures} selections={buildStrategy("balanced", fixtures, 1)} rules={RULES.MJP17} />);
    expect(screen.getByText(/Add at least two double chances/)).toBeInTheDocument();
    unmount();
    const mid = sampleCoupon("MID13", now).fixtures;
    render(<ReducedModal open onClose={vi.fn()} fixtures={mid} selections={buildStrategy("balanced", mid, 5)} rules={RULES.MID13} />);
    expect(screen.getByText(/pays only for all 13 correct/)).toBeInTheDocument();
  });
});
