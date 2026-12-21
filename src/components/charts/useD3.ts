import { useEffect, useRef } from "react";
import * as d3 from "./d3";
import { getTheme, useTheme } from "../../lib/theme";

/** Render into an <svg> with D3 whenever deps change; clears previous content first. */
export function useD3(render: (svg: d3.Selection<SVGSVGElement, unknown, null, undefined>) => void, deps: unknown[]) {
  const ref = useRef<SVGSVGElement>(null);
  // Charts draw with concrete colours, so they redraw when the theme changes.
  const { theme } = useTheme();
  useEffect(() => {
    if (!ref.current) return;
    const svg = d3.select(ref.current);
    svg.selectAll("*").remove();
    render(svg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, theme]);
  return ref;
}

const FALLBACK = {
  surface: "#ffffff",
  ink: "#0f172a",
  ink2: "#475569",
  ink3: "#646d7b",
  line: "#e2e5ea",
  accent: "#0f766e",
  accentSoft: "#9fd6cf",
  warn: "#b45309",
  bad: "#b91c1c",
  good: "#15803d",
  home: "#0f766e",
  draw: "#7b8697",
  away: "#6d4bd1",
};
type ChartColour = keyof typeof FALLBACK;

/** CSS variable behind each chart colour (index.css sets both themes). */
const VARS: Record<ChartColour, string> = {
  surface: "--color-surface",
  ink: "--color-ink",
  ink2: "--color-ink-2",
  ink3: "--color-ink-3",
  line: "--color-line",
  accent: "--chart-accent",
  accentSoft: "--chart-accent-soft",
  warn: "--color-warn",
  bad: "--color-bad",
  good: "--color-good",
  home: "--chart-home",
  draw: "--chart-draw",
  away: "--chart-away",
};

let cache: { theme: string; values: Partial<Record<ChartColour, string>> } = { theme: "", values: {} };

/**
 * Chart colours for the current theme. SVG attributes can't use var(), so each one is read from the CSS
 * variable when accessed (cached per theme), falling back to the light colour where styles aren't available.
 */
export const C = Object.defineProperties({} as Record<ChartColour, string>, Object.fromEntries(
  (Object.keys(FALLBACK) as ChartColour[]).map((k) => [
    k,
    {
      enumerable: true,
      get() {
        const { theme } = getTheme();
        if (cache.theme !== theme) cache = { theme, values: {} };
        if (cache.values[k] === undefined) {
          const v = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(VARS[k]).trim();
          cache.values[k] = v || FALLBACK[k];
        }
        return cache.values[k]!;
      },
    },
  ]),
));
