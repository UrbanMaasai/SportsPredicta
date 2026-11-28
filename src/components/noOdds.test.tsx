import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CompareView } from "./views/CompareView";
import { ConsensusView } from "./views/ConsensusView";
import { InsightsView } from "./views/InsightsView";
import { MatchModal } from "./modals/MatchModal";
import { DriftChart } from "./modals/DriftModal";
import { recordSnapshots } from "../domain/drift";
import { NEUTRAL_ODDS } from "../domain/parser";
import { pickFor } from "../domain/strategies";
import { coupon } from "../test/factories";

// Legs 1–2 have no odds (placeholder prices); legs 3–4 are priced. Real coupons, not the sample.
const fixtures = coupon(4, (i) => ({ id: `n${i}`, home: `Hometeam${i}`, away: `Awayteam${i}`, source: "live", odds: i < 2 ? NEUTRAL_ODDS : { home: 1.6, draw: 3.9, away: 5.5 } })).map((f, i) =>
  i < 2 ? { ...f, oddsMissing: true } : f,
);
const [noOdds, , priced] = fixtures;
/** The table row whose fixture cell names this home team. */
const rowOf = (team: string) => screen.getAllByRole("row").find((r) => r.textContent?.includes(team))!;

describe("fixtures without odds are never shown or counted as priced", () => {
  it("Compare shows outcomes instead of placeholder prices", () => {
    render(<CompareView fixtures={fixtures} maxDoubles={2} onApplyHedges={vi.fn()} />);
    const row = rowOf(noOdds.home);
    expect(row).toHaveTextContent("No odds");
    expect(row).not.toHaveTextContent("2.50");
    expect(rowOf(priced.home)).toHaveTextContent("1.60");
    // No prices means no value to find: strategies agree, so no fake hedges.
    expect(rowOf(noOdds.home)).toHaveTextContent(/Agree on/);
  });

  it("every strategy takes the same pick on a leg without odds", () => {
    const picks = (["favorites", "balanced", "bold"] as const).map((st) => pickFor(st, noOdds));
    expect(new Set(picks).size).toBe(1);
  });

  it("Consensus leaves unpriced legs out of the agreement counts", () => {
    render(<ConsensusView fixtures={fixtures} onUse={vi.fn()} />);
    expect(rowOf(noOdds.home)).toHaveTextContent("No odds: models can't be compared");
    const summary = screen.getByText(/without odds/).closest("p")!;
    const [, u, st, sp] = summary.textContent!.match(/(\d+) unanimous\D*(\d+) strong\D*(\d+) split/)!;
    expect(Number(u) + Number(st) + Number(sp)).toBe(2);
    expect(summary).toHaveTextContent("2 without odds");
  });

  it("Insights computes margin and draw-zone legs from priced legs only", () => {
    render(<InsightsView fixtures={fixtures} />);
    const row = (k: string) => screen.getByText(k).closest("div")!;
    // Placeholder draw price 3.20 would have counted as draw-zone; the priced legs' 3.90 does not.
    expect(row("Draw-zone legs (2.90–3.20)")).toHaveTextContent("0");
    expect(row("Legs without odds")).toHaveTextContent("2");
    expect(screen.getByText(/2 legs without odds left out/)).toBeInTheDocument();
  });

  it("Match detail says the probabilities are placeholders and hides the prices", () => {
    render(<MatchModal open onClose={vi.fn()} fixture={noOdds} />);
    expect(screen.getByText(/printed no odds for this match/)).toBeInTheDocument();
    expect(screen.queryByText(/Margin/)).not.toBeInTheDocument();
    expect(screen.queryByText("2.50")).not.toBeInTheDocument();
  });

  it("drift shows no invented history and never records placeholders", () => {
    render(<DriftChart fixture={noOdds} />);
    expect(screen.getByText(/No odds for this match yet/)).toBeInTheDocument();
    const h = recordSnapshots({}, fixtures, new Date("2026-11-20T10:00:00Z"));
    expect(Object.keys(h)).toHaveLength(2);
  });
});
