import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "../App";
import { encodeShare } from "../domain/share";
import { loadLocalSlips } from "../lib/storage";
import type { Coupon, Outcome } from "../domain/types";
import { coupon } from "../test/factories";

const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
const mk = (id: string, home: string): Coupon => ({
  kind: "MID13",
  id,
  title: `Midweek ${id}`,
  fixtures: coupon(13, (i) => ({ id: `${id}-${i}`, home: `${home}${i}`, away: `Away${i}`, source: "live", kickoff: soon })),
  fetchedAt: "",
});
const openLink = (c: Coupon) => window.history.replaceState(null, "", `/#slip=${encodeShare(c, Object.fromEntries(c.fixtures.map((f) => [f.id, ["X"]])))}`);
const session = (c: Coupon, picks: string[]) =>
  localStorage.setItem(
    "sp.session.v1",
    JSON.stringify({
      kind: "MID13",
      view: "coupon",
      savedAt: new Date().toISOString(),
      byKind: { MID13: { coupon: c, selections: Object.fromEntries(c.fixtures.map((f) => [f.id, picks])), excluded: [], strategy: "custom", doubles: 0 } },
    }),
  );

describe("opening a shared slip link", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("keeps your own picks as a saved slip before the link replaces them", async () => {
    session(mk("mine", "Mine"), ["1"]);
    openLink(mk("theirs", "Theirs"));
    render(<App />);
    expect(await screen.findByText(/Your own picks for that jackpot were saved to Slips first\./)).toBeInTheDocument();
    const saved = loadLocalSlips();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: "Before the shared link · Midweek mine", couponId: "mine" });
    expect(Object.values(saved[0].selections).every((p) => p.join() === "1")).toBe(true);
    // The shared slip is what's loaded now.
    expect(screen.getAllByText(/Theirs0/).length).toBeGreaterThan(0);
  });

  it("doesn't save anything when you only had the sample coupon or no picks", async () => {
    session({ ...mk("sample", "Sample"), fixtures: mk("sample", "Sample").fixtures.map((f) => ({ ...f, source: "seed" as const })) }, ["1"]);
    openLink(mk("theirs2", "Theirs"));
    const { unmount } = render(<App />);
    expect(await screen.findByText(/Loaded a shared/)).toBeInTheDocument();
    expect(screen.queryByText(/saved to Slips first/)).toBeNull();
    unmount();
    localStorage.clear();
    session(mk("empty", "Empty"), []);
    openLink(mk("theirs3", "Theirs"));
    render(<App />);
    expect(await screen.findByText(/Loaded a shared/)).toBeInTheDocument();
    expect(loadLocalSlips()).toHaveLength(0);
  });
});

describe("sharing a reduced system", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("round-trips the guarantee in the link, and ignores anything but 1 or 2", async () => {
    const { decodeShare } = await import("../domain/share");
    const c = mk("rd", "Home");
    expect(decodeShare(encodeShare(c, {}, [], 2)).reducedRadius).toBe(2);
    expect(decodeShare(encodeShare(c, {})).reducedRadius).toBeUndefined();
    // A hand-edited link with another value is treated as a plain slip.
    const raw = JSON.parse(atob(encodeShare(c, {}).replace(/-/g, "+").replace(/_/g, "/")));
    const edited = btoa(JSON.stringify({ ...raw, r: 9 })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(decodeShare(edited).reducedRadius).toBeUndefined();
  });

  it("opens Reduce on the same lines the sender saw", async () => {
    const { reduceSlip } = await import("../domain/reduced");
    const { RULES } = await import("../domain/jackpot");
    const { within } = await import("@testing-library/react");
    const c: Coupon = {
      kind: "MJP17",
      id: "grp",
      title: "Mega grp",
      fixtures: coupon(17, (i) => ({ id: `grp-${i}`, home: `Grp${i}`, away: `Away${i}`, source: "live", kickoff: soon })),
      fetchedAt: "",
    };
    // Seven doubles on the first legs, singles elsewhere.
    const sel = Object.fromEntries(c.fixtures.map((f, i) => [f.id, i < 7 ? (["1", "X"] as Outcome[]) : (["1"] as Outcome[])]));
    window.history.replaceState(null, "", `/#slip=${encodeShare(c, sel, [], 1)}`);
    render(<App />);
    expect(await screen.findByText(/Loaded a shared reduced system: 16 lines guaranteeing 16\/17/)).toBeInTheDocument();
    const dialog = await screen.findByRole("dialog", { name: "Reduced system" });
    // The recipient's lines are exactly the sender's (same picks, same guarantee, deterministic search).
    const theirs = within(dialog).getByText(/^MJP#/).textContent!.split("\n");
    const loaded = (await import("../lib/storage")).loadSession()!.byKind.MJP17!;
    const senders = reduceSlip(loaded.selections, loaded.coupon.fixtures, RULES.MJP17, 1)!.lines.map((l) => `MJP#${l.join("")}`);
    expect(theirs).toEqual(senders);
    expect(theirs).toHaveLength(16);
  });

  it("is ignored for Midweek, which only pays for all correct", async () => {
    const c = mk("mid-r", "Mid");
    const sel = Object.fromEntries(c.fixtures.map((f, i) => [f.id, i < 7 ? (["1", "X"] as Outcome[]) : (["1"] as Outcome[])]));
    window.history.replaceState(null, "", `/#slip=${encodeShare(c, sel, [], 1)}`);
    render(<App />);
    expect(await screen.findByText(/Loaded a shared Midweek mid-r slip/)).toBeInTheDocument();
    expect(screen.queryByText(/shared reduced system/)).toBeNull();
  });
});

describe("Reset to sample", () => {
  beforeEach(() => localStorage.clear());

  it("saves your own picks on a real coupon before replacing them", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    session(mk("real", "Real"), ["2"]);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Reset to sample" }));
    expect(await screen.findByText(/Your picks on Midweek real were saved to Slips before the reset\./)).toBeInTheDocument();
    expect(loadLocalSlips()).toEqual([expect.objectContaining({ name: "Before reset · Midweek real", couponId: "real" })]);
  });
});
