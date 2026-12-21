import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { resetLangForTests } from "../i18n";

describe("language switch", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => resetLangForTests("en"));

  it("switches the whole interface to Kiswahili and remembers it", async () => {
    render(<App />);
    expect(screen.getAllByRole("button", { name: /^Generate$/ }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole("button", { name: "SW" })[0]);
    expect(await screen.findAllByRole("button", { name: /^Tengeneza$/ })).not.toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Generate$/ })).toBeNull();
    expect(document.documentElement.lang).toBe("sw");
    expect(localStorage.getItem("sp.lang.v1")).toBe("sw");

    // Dialogs follow too.
    await userEvent.click(screen.getAllByRole("button", { name: "Tiketi" })[0]);
    expect(await screen.findByRole("dialog", { name: "Tiketi zilizohifadhiwa" })).toBeInTheDocument();
  });

  it("has a one-tap switch in the top bar for phones, and loads Kiswahili only when chosen", async () => {
    render(<App />);
    expect(screen.queryByRole("button", { name: "Tengeneza" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Kiswahili" }));
    expect(await screen.findAllByRole("button", { name: /^Tengeneza$/ })).not.toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "English" }));
    expect(await screen.findAllByRole("button", { name: /^Generate$/ })).not.toHaveLength(0);
    expect(localStorage.getItem("sp.lang.v1")).toBe("en");
  });
});
