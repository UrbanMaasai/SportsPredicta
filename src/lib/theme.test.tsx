import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TopBar } from "../components/TopBar";
import { setThemePref } from "./theme";
import { C } from "../components/charts/useD3";

const bar = () => (
  <TopBar
    kind="MJP17"
    onKind={() => {}}
    view="coupon"
    onView={() => {}}
    onImport={() => {}}
    onSlips={() => {}}
    onExport={() => {}}
    user={null}
    authAvailable={false}
    onSignIn={() => {}}
    onSignOut={() => {}}
  />
);

describe("appearance switch", () => {
  afterEach(() => setThemePref("system"));

  it("cycles automatic → light → dark, applies it to the page and remembers it", async () => {
    setThemePref("system");
    render(bar());
    await userEvent.click(screen.getByRole("button", { name: /Appearance: automatic/ }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("sp.theme.v1")).toBe("light");
    await userEvent.click(screen.getByRole("button", { name: "Appearance: light" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(screen.getByRole("button", { name: "Appearance: dark" })).toBeInTheDocument();
  });

  it("gives charts a usable colour even without stylesheets", () => {
    expect(C.home).toMatch(/^#[0-9a-f]{6}$/i);
    setThemePref("dark");
    expect(C.ink).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
