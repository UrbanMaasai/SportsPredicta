import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CouponGrid } from "./CouponGrid";
import { MatchModal } from "./modals/MatchModal";
import { InsightsView } from "./views/InsightsView";
import { enrichFixture, filterSlumps, formIsReal } from "../domain/form";
import { modelProbabilities } from "../domain/strategies";
import { impliedProbabilities } from "../domain/odds";
import { tacticalProfile } from "../domain/analytics";
import { RULES } from "../domain/jackpot";
import type { Fixture, FormResult } from "../domain/types";

const LOSSES: FormResult[] = ["W", "W", "L", "L", "L"];
const base = { leg: 1, league: "Test", kickoff: new Date(Date.now() + 86_400_000).toISOString(), odds: { home: 2.2, draw: 3.3, away: 3.2 } };
/** A real imported fixture whose source gave no results: form is invented by enrichFixture. */
const invented: Fixture = { ...enrichFixture({ ...base, id: "inv", home: "Roma", away: "Atalanta", source: "live" }), homeForm: LOSSES };
/** A real fixture whose source did supply form. */
const supplied: Fixture = enrichFixture({ ...base, id: "sup", home: "Lazio", away: "Torino", source: "live", homeForm: LOSSES, awayForm: ["W", "D", "W", "D", "W"] });
/** The sample coupon keeps its illustrative form. */
const sample: Fixture = { ...enrichFixture({ ...base, id: "smp", home: "Genoa", away: "Lecce", source: "seed" }), homeForm: LOSSES };

describe("invented form never drives real coupons", () => {
  it("knows which form is real", () => {
    expect(invented.formModelled).toBe(true);
    expect([formIsReal(invented), formIsReal(supplied), formIsReal(sample)]).toEqual([false, true, true]);
  });

  it("raises no slump warning and leaves market probabilities alone", () => {
    expect(filterSlumps([invented, supplied, sample]).map((f) => f.id)).toEqual(["sup", "smp"]);
    expect(modelProbabilities(invented)).toEqual(impliedProbabilities(invented.odds));
    expect(modelProbabilities(supplied)["1"]).toBeLessThan(impliedProbabilities(supplied.odds)["1"]);
  });

  it("puts radar form, momentum and H2H at the midpoint without data", () => {
    const axes = Object.fromEntries(tacticalProfile(invented).map((a) => [a.label, a]));
    for (const k of ["Form", "Momentum", "H2H"]) expect([axes[k].home, axes[k].away]).toEqual([0.5, 0.5]);
  });

  it("grid says there is no form data instead of showing invented results", () => {
    render(
      <CouponGrid fixtures={[invented, supplied]} selections={{}} excluded={[]} rules={RULES.MID13} now={Date.now()} onToggle={vi.fn()} onExclude={vi.fn()} onOpenMatch={vi.fn()} />,
    );
    expect(screen.getAllByText("No form data")).toHaveLength(1);
    expect(screen.getByLabelText("Form W W L L L")).toBeInTheDocument();
    expect(document.querySelector('[data-fixture="inv"]')).not.toHaveAttribute("data-slump");
    expect(document.querySelector('[data-fixture="sup"]')).toHaveAttribute("data-slump", "home");
  });

  it("match detail hides invented form and head-to-head", () => {
    render(<MatchModal open onClose={vi.fn()} fixture={invented} />);
    expect(screen.getByText(/supplied no recent results/)).toBeInTheDocument();
    expect(screen.getByText("No head-to-head results from the source.")).toBeInTheDocument();
    expect(screen.queryByText(/Slump warning/)).not.toBeInTheDocument();
  });

  it("Insights plots momentum only for legs with real form", () => {
    render(<InsightsView fixtures={[invented]} />);
    expect(screen.getByText(/no form to compare/)).toBeInTheDocument();
  });
});
