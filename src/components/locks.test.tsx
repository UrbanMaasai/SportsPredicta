import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App";

const legPicks = (leg: number) =>
  within(screen.getByRole("group", { name: `Leg ${leg} picks` }))
    .queryAllByRole("button", { pressed: true })
    .map((b) => b.querySelector("small")!.textContent);

describe("locked picks", () => {
  beforeEach(() => localStorage.clear());

  it("keeps a locked leg through Generate, survives a reload, and can be undone", async () => {
    const { unmount } = render(<App />);
    const before = legPicks(1);
    // Choose something no strategy would pick on its own: all three outcomes is not allowed on Mega, so use a double.
    const other = (["1", "X", "2"] as const).find((o) => !before.includes(o))!;
    await userEvent.click(screen.getByRole("button", { name: new RegExp(`^Leg 1 pick ${other}`) }));
    const mine = legPicks(1);
    expect(mine).toHaveLength(2);

    await userEvent.click(screen.getByRole("button", { name: "Lock leg 1 picks" }));
    expect(screen.getByRole("button", { name: "Unlock leg 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 leg locked")).toBeInTheDocument();

    for (const s of ["Favorites", "Bold value"]) {
      await userEvent.click(screen.getByRole("button", { name: s }));
      await userEvent.click(screen.getByRole("button", { name: "Generate" }));
      expect(legPicks(1)).toEqual(mine);
    }

    // The lock is saved with the session.
    unmount();
    render(<App />);
    expect(screen.getByRole("button", { name: "Unlock leg 1" })).toBeInTheDocument();
    expect(legPicks(1)).toEqual(mine);

    await userEvent.click(screen.getByRole("button", { name: "Unlock all" }));
    expect(screen.queryByText("1 leg locked")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("1 leg locked")).toBeInTheDocument();
  });

  it("can't lock a leg with no pick", async () => {
    render(<App />);
    for (const p of legPicks(2)) await userEvent.click(screen.getByRole("button", { name: new RegExp(`^Leg 2 pick ${p}`) }));
    expect(legPicks(2)).toEqual([]);
    expect(screen.getByRole("button", { name: "Lock leg 2 picks" })).toBeDisabled();
  });
});

describe("why this pick", () => {
  beforeEach(() => localStorage.clear());

  it("explains every strategy's pick in match details and marks the one on your slip", async () => {
    render(<App />);
    const row = screen.getAllByRole("row")[1];
    await userEvent.click(within(row).getAllByRole("button")[0]);
    const section = await screen.findByRole("region", { name: "Why each strategy picks what it does" });
    expect(within(section).getAllByRole("listitem")).toHaveLength(3);
    // The default slip is Balanced mix, so at least that strategy's pick is on the slip.
    expect(within(section).getAllByText("on your slip").length).toBeGreaterThan(0);
  });
});

describe("match notes", () => {
  beforeEach(() => localStorage.clear());

  it("saves a note from match details, shows it in the grid and keeps it after reload", async () => {
    const { unmount } = render(<App />);
    const row = screen.getAllByRole("row")[1];
    await userEvent.click(within(row).getAllByRole("button")[0]);
    await userEvent.type(await screen.findByLabelText("Your notes"), "Striker out injured");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Your note on leg 1: Striker out injured" })).toBeInTheDocument();
    unmount();
    render(<App />);
    expect(screen.getByRole("button", { name: "Your note on leg 1: Striker out injured" })).toBeInTheDocument();
    // Clicking the note opens the match with the note ready to edit; clearing it removes it.
    await userEvent.click(screen.getByRole("button", { name: /Your note on leg 1/ }));
    await userEvent.clear(await screen.findByLabelText("Your notes"));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("button", { name: /Your note on leg 1/ })).not.toBeInTheDocument();
  });
});
