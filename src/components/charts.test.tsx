import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { H2HChart } from "./charts/H2HChart";
import { RadarChart } from "./charts/RadarChart";

describe("charts fit their box", () => {
  it("keeps head-to-head value labels inside the drawing, top and bottom", () => {
    const { container } = render(<H2HChart margins={[3, -3, 0, 1]} home="A" away="B" width={320} height={120} />);
    const ys = [...container.querySelectorAll("text")].map((t) => Number(t.getAttribute("y")));
    // 10 px text: its baseline must sit at least ~10 px below the top, and at or above the bottom edge.
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...ys)).toBeLessThanOrEqual(120);
    // Negative-bar values don't collide with the team legend on the bottom line.
    const values = [...container.querySelectorAll("text.v")].map((t) => Number(t.getAttribute("y")));
    expect(Math.max(...values)).toBeLessThan(120 - 4 - 8);
  });

  it("charts scale down on narrow screens instead of overflowing", () => {
    const h2h = render(<H2HChart margins={[1]} home="A" away="B" width={380} />).container.querySelector("svg")!;
    const radar = render(<RadarChart axes={[{ label: "Attack", home: 0.5, away: 0.5 }]} size={280} />).container.querySelector("svg")!;
    for (const svg of [h2h, radar]) {
      expect(svg.getAttribute("viewBox")).toMatch(/^0 0 \d+ \d+$/);
      expect(svg.getAttribute("class")).toContain("max-w-full");
    }
  });
});
