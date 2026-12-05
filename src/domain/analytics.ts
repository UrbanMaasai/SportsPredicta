import { msg } from "../i18n";
import type { Fixture } from "./types";
import { formIsReal, formPoints, h2hIsReal, momentum } from "./form";
import { impliedProbabilities } from "./odds";
import { goalRates } from "./simulator";

export interface TacticalAxis {
  label: string;
  home: number;
  away: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Normalised tactical profile for both sides, derived from market prices, form and H2H. */
export function tacticalProfile(f: Fixture): TacticalAxis[] {
  const p = impliedProbabilities(f.odds);
  const g = goalRates(f);
  // Axes without real data sit at the neutral midpoint rather than plotting invented results.
  const realH2H = h2hIsReal(f) && f.h2h.length > 0;
  const h2hHome = realH2H ? f.h2h.filter((m) => m > 0).length / f.h2h.length : 0.5;
  const h2hAway = realH2H ? f.h2h.filter((m) => m < 0).length / f.h2h.length : 0.5;
  const real = formIsReal(f);
  return [
    { label: msg("Attack"), home: clamp(g.home / 2.6), away: clamp(g.away / 2.6) },
    { label: msg("Defence"), home: clamp(1 - g.away / 2.6), away: clamp(1 - g.home / 2.6) },
    { label: msg("Form"), home: real ? formPoints(f.homeForm) / 3 : 0.5, away: real ? formPoints(f.awayForm) / 3 : 0.5 },
    { label: msg("Momentum"), home: real ? (momentum(f.homeForm) + 1) / 2 : 0.5, away: real ? (momentum(f.awayForm) + 1) / 2 : 0.5 },
    { label: msg("Market"), home: clamp(p["1"] / 0.8), away: clamp(p["2"] / 0.8) },
    { label: msg("H2H"), home: h2hHome, away: h2hAway },
  ];
}
