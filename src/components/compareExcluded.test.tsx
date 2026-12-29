import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CompareView } from "./views/CompareView";
import { compareStrategies } from "../domain/strategies";
import { sampleCoupon } from "../domain/fixtures";

describe("Compare: hedging disagreements", () => {
  it("leaves legs excluded for a sub-jackpot single", async () => {
    const legs = sampleCoupon("MJP17", new Date("2030-01-01T00:00:00Z")).fixtures;
    const disagree = compareStrategies(legs).filter((r) => r.hedge).map((r) => r.fixture.id);
    expect(disagree.length).toBeGreaterThan(1);
    const excluded = [disagree[0]];
    const onApply = vi.fn();
    render(<CompareView fixtures={legs} maxDoubles={7} excluded={excluded} onApplyHedges={onApply} />);
    await userEvent.click(screen.getByRole("button", { name: /^Hedge \d+ disagreement/ }));
    const sel = onApply.mock.calls[0][0];
    expect(sel[disagree[0]]).toHaveLength(1);
    expect(disagree.slice(1).some((id) => sel[id].length === 2)).toBe(true);
  });
});
