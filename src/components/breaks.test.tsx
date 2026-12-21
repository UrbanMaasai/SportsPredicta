import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";
import { breakUntil, startBreak } from "../lib/breaks";

const DAY = 86_400_000;

describe("take a break", () => {
  beforeEach(() => localStorage.clear());

  it("can be extended but never shortened, and ends on its own", () => {
    const now = Date.parse("2026-12-21T10:00:00Z");
    const week = startBreak(7, now);
    expect(Date.parse(week)).toBe(now + 7 * DAY);
    // A shorter break while a longer one runs keeps the longer end.
    expect(startBreak(1, now)).toBe(week);
    expect(Date.parse(startBreak(30, now))).toBe(now + 30 * DAY);
    expect(breakUntil(now + 29 * DAY)).not.toBeNull();
    expect(breakUntil(now + 31 * DAY)).toBeNull();
  });

  it("pauses SMS codes, Export and marking slips as placed, after a confirmed start", async () => {
    localStorage.setItem("sp.welcome.v1", "done");
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Bankroll" }));
    const dialog = await screen.findByRole("dialog", { name: "Bankroll" });
    const section = within(dialog).getByRole("region", { name: "Take a break" });
    await userEvent.click(within(section).getByRole("button", { name: "7 days" }));
    expect(within(section).getByRole("alert")).toHaveTextContent("Start a 7-day break? It can't be undone until it ends.");
    expect(breakUntil()).toBeNull(); // nothing happens before the confirming click
    await userEvent.click(within(section).getByRole("button", { name: "Start break" }));
    expect(breakUntil()).not.toBeNull();
    expect(within(section).queryByRole("button", { name: "24 hours" })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    // The main screen says so, and the SMS panel no longer offers codes.
    expect(screen.getAllByText(/You're taking a break until/).length).toBeGreaterThan(0);
    const sms = screen.getByRole("region", { name: "SMS" });
    expect(within(sms).getByRole("button", { name: /^Copy/ })).toBeDisabled();
    expect(within(sms).queryByText(/^MJP#/)).not.toBeInTheDocument();

    // Export shows the break instead of codes.
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    const exp = await screen.findByRole("dialog", { name: "Export slip" });
    expect(within(exp).getByText(/You're taking a break until/)).toBeInTheDocument();
    expect(within(exp).queryByRole("button", { name: "WhatsApp" })).not.toBeInTheDocument();
    await userEvent.click(within(exp).getByRole("button", { name: "Close" }));

    // A saved slip can't be marked as placed.
    await userEvent.type(screen.getByPlaceholderText(/name/i), "Break test");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Slips" })[0]);
    const slips = await screen.findByRole("dialog");
    expect(within(slips).getByRole("button", { name: "Mark placed" })).toBeDisabled();
  });
});
