import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BudgetModal } from "./modals/BudgetModal";
import { RULES } from "../domain/jackpot";
import { coupon } from "../test/factories";

describe("Budget optimiser with sub-jackpot exclusions", () => {
  it("keeps excluded legs single and says which tier it targets", async () => {
    const fx = coupon(17, (i) => ({ id: `b${i}`, odds: { home: 2.6, draw: 3.1, away: 2.8 } }));
    const excluded = ["b0", "b1", "b2"];
    const onApply = vi.fn();
    render(<BudgetModal open onClose={vi.fn()} fixtures={fx} rules={RULES.MJP17} excluded={excluded} onApply={onApply} />);
    expect(screen.getByText(/Targeting/).closest("p")).toHaveTextContent("Targeting 14/17: the 3 excluded legs stay single");
    await userEvent.click(screen.getByRole("button", { name: "Apply to slip" }));
    const sel = onApply.mock.calls[0][0];
    for (const id of excluded) expect(sel[id]).toHaveLength(1);
    expect(Object.values(sel).some((p) => (p as string[]).length > 1)).toBe(true);
  });
});
