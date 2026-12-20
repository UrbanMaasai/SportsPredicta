import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";

const media = (matches: boolean) =>
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({ matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );

describe("slip total bar on phones", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("keeps lines, stake and issues in view and jumps to the slip", async () => {
    media(true);
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<App />);
    const bar = await screen.findByRole("region", { name: "Slip total" });
    expect(bar).toHaveTextContent(/1 line · KES 99/);
    // Clearing a pick leaves a leg empty, which the bar flags.
    const first = screen.getByRole("listitem", { name: /^Leg 1:/ });
    const pressed = within(first).getAllByRole("button", { pressed: true })[0];
    await userEvent.click(pressed);
    expect(bar).toHaveTextContent(/issue to fix/);
    await userEvent.click(within(bar).getByRole("button", { name: "View slip" }));
    expect(scroll).toHaveBeenCalled();
  });

  it("is not shown on wider screens", () => {
    media(false);
    render(<App />);
    expect(screen.queryByRole("region", { name: "Slip total" })).not.toBeInTheDocument();
  });
});
