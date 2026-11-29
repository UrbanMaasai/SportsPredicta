import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SimulatorModal } from "./modals/SimulatorModal";
import { RULES } from "../domain/jackpot";
import type { Outcome } from "../domain/types";
import { coupon } from "../test/factories";

describe("live simulator status", () => {
  const fx = coupon(13, (i) => ({ id: `s${i}` }));
  const covered = Object.fromEntries(fx.map((f) => [f.id, ["1", "X"] as Outcome[]]));

  it("says nothing is decided before kickoff or during play, and gives a verdict only at full time", async () => {
    render(<SimulatorModal open onClose={vi.fn()} fixtures={fx} selections={covered} excluded={[]} rules={RULES.MID13} />);
    expect(screen.getByText("Not kicked off")).toBeInTheDocument();
    expect(screen.queryByText(/busted/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Skip to FT" }));
    expect(screen.getByText(/Jackpot won|No prize this time/)).toBeInTheDocument();
    expect(screen.queryByText(/if it ended now/)).not.toBeInTheDocument();
  });
});
