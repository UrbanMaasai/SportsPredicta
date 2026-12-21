import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import App from "../App";

/**
 * Automated accessibility rules (axe-core) on the main screen and every dialog. jsdom has no layout, so rules that
 * need rendering (colour contrast; checked separately against the palette in fixes.test) are off.
 */
async function violations(root: Element) {
  const r = await axe.run(root, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  return r.violations.map((v) => `${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

const TOOLS = ["Budget", "Hedge", "Reduce", "Portfolio", "Simulate", "Backtest", "Odds drift", "Results", "Bankroll", "Reminders"];

describe("accessibility", () => {
  beforeEach(() => localStorage.clear());

  it("the main screen and the welcome guide pass", async () => {
    const { container } = render(<App />);
    expect(await violations(container)).toEqual([]);
  });

  it.each([...TOOLS, "Import", "Slips", "Export", "Match details"])("the %s dialog passes", async (name) => {
    localStorage.setItem("sp.welcome.v1", "done");
    render(<App />);
    if (name === "Match details") await userEvent.click(screen.getAllByRole("row")[1].querySelector("button")!);
    else await userEvent.click(screen.getAllByRole("button", { name })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(await violations(dialog)).toEqual([]);
  });
});
