import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "../App";
import { encodeShare } from "../domain/share";
import { loadLocalSlips } from "../lib/storage";
import type { Coupon } from "../domain/types";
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
