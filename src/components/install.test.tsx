import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { InstallBanner } from "./InstallBanner";
import { saveData } from "../lib/pwa";

function fireInstallable(outcome: "accepted" | "dismissed" = "accepted") {
  const e = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(e);
  });
  return e;
}

describe("install banner", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("sp.welcome.v1", "done");
  });

  it("appears only once the phone says the app can be installed, and asks it to install", async () => {
    render(<InstallBanner />);
    expect(screen.queryByRole("region", { name: "Install SportsPredicta" })).toBeNull();
    const e = fireInstallable();
    expect(e.defaultPrevented).toBe(true); // our button instead of the browser's mini-bar
    await userEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(e.prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "Install SportsPredicta" })).toBeNull();
    expect(localStorage.getItem("sp.install.v1")).toBe("done");
  });

  it("stays away after Not now, and during the welcome guide", async () => {
    const first = render(<InstallBanner />);
    fireInstallable();
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    first.unmount();
    render(<InstallBanner />);
    fireInstallable();
    expect(screen.queryByRole("region", { name: "Install SportsPredicta" })).toBeNull();

    localStorage.clear(); // a first visit: the welcome guide is still showing
    const fresh = render(<InstallBanner />);
    fireInstallable();
    expect(screen.queryByRole("region", { name: "Install SportsPredicta" })).toBeNull();
    fresh.unmount();
  });
});

describe("data saver", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is read from the phone's connection settings", () => {
    expect(saveData()).toBe(false);
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    expect(saveData()).toBe(true);
    Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
  });
});
