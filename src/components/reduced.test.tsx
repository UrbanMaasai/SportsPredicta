import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReducedModal } from "./modals/ReducedModal";
import { RULES } from "../domain/jackpot";
import { buildStrategy } from "../domain/strategies";
import { sampleCoupon } from "../domain/fixtures";

const now = new Date("2030-01-01T00:00:00Z");

describe("reduced system dialog", () => {
  it("plays 16 of 128 lines for seven doubles, with SMS codes, and can guarantee 15/17 with fewer", async () => {
    const fixtures = sampleCoupon("MJP17", now).fixtures;
    render(<ReducedModal open onClose={vi.fn()} fixtures={fixtures} selections={buildStrategy("balanced", fixtures, 7)} rules={RULES.MJP17} />);
    expect(screen.getByText("16 of 128")).toBeInTheDocument();
    expect(screen.getByText("KES 11,088")).toBeInTheDocument(); // saving: 112 lines × 99
    const codes = screen.getByText(/^MJP#/).textContent!.split("\n");
    expect(codes).toHaveLength(16);
    expect(codes.every((c) => /^MJP#[1X2]{17}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(16);
    expect(screen.getAllByRole("row")).toHaveLength(1 + 5); // header + tiers 17..13

    await userEvent.click(screen.getByRole("button", { name: "15/17 guaranteed" }));
    expect(screen.getByText("7 of 128")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent("MJP#"));
  });

  it("explains when there is nothing to reduce, and that Midweek can't guarantee a prize", () => {
    const fixtures = sampleCoupon("MJP17", now).fixtures;
    const { unmount } = render(<ReducedModal open onClose={vi.fn()} fixtures={fixtures} selections={buildStrategy("balanced", fixtures, 1)} rules={RULES.MJP17} />);
    expect(screen.getByText(/Add at least two double chances/)).toBeInTheDocument();
    unmount();
    const mid = sampleCoupon("MID13", now).fixtures;
    render(<ReducedModal open onClose={vi.fn()} fixtures={mid} selections={buildStrategy("balanced", mid, 5)} rules={RULES.MID13} />);
    expect(screen.getByText(/pays only for all 13 correct/)).toBeInTheDocument();
  });
});

describe("saving a reduced system", () => {
  it("saves it as a slip that costs only its lines when marked placed", async () => {
    const { default: App } = await import("../App");
    localStorage.clear();
    render(<App />);
    const doubles = screen.getAllByRole("spinbutton")[0];
    await userEvent.clear(doubles);
    await userEvent.type(doubles, "7");
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    await userEvent.click(screen.getByRole("button", { name: "Reduce" }));
    await userEvent.click(await screen.findByRole("button", { name: "Save as slip" }));
    expect(screen.getByRole("button", { name: "Saved to Slips" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Slips" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Reduced 16/17 · 16 lines")).toBeInTheDocument();
    expect(within(dialog).getByText("Reduced system")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Mark placed" }));
    expect(within(dialog).getByText("Placed · KES 1,584")).toBeInTheDocument();
  });
});

describe("restoring a reduced slip", () => {
  it("brings back its picks and reopens Reduce on the same lines", async () => {
    const { default: App } = await import("../App");
    localStorage.clear();
    render(<App />);
    const doubles = screen.getAllByRole("spinbutton")[0];
    await userEvent.clear(doubles);
    await userEvent.type(doubles, "7");
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    await userEvent.click(screen.getByRole("button", { name: "Reduce" }));
    await userEvent.click(await screen.findByRole("button", { name: "15/17 guaranteed" }));
    const saved = within(screen.getByRole("dialog", { name: "Reduced system" })).getByText(/^MJP#/).textContent;
    await userEvent.click(screen.getByRole("button", { name: "Save as slip" }));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    // Change the picks, then restore the saved system.
    await userEvent.click(screen.getByRole("button", { name: "Favorites" }));
    await userEvent.clear(doubles);
    await userEvent.type(doubles, "0");
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    await userEvent.click(screen.getAllByRole("button", { name: "Slips" })[0]);
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Restore" }));
    const reduce = await screen.findByRole("dialog", { name: "Reduced system" });
    expect(within(reduce).getByRole("button", { name: "15/17 guaranteed" })).toHaveAttribute("aria-pressed", "true");
    expect(within(reduce).getByText(/^MJP#/).textContent).toBe(saved);
    expect(within(reduce).getByRole("button", { name: "Saved to Slips" })).toBeDisabled();
    expect(screen.getByText(/Restored the picks behind “Reduced 15\/17 · 7 lines”/)).toBeInTheDocument();
  });
});

describe("sharing from the Reduce dialog", () => {
  it("offers a link for the chosen guarantee, also inside the WhatsApp message", async () => {
    const fixtures = sampleCoupon("MJP17", now).fixtures;
    const linkFor = vi.fn((r: 1 | 2) => `https://app.test/#slip=demo-r${r}`);
    render(<ReducedModal open onClose={vi.fn()} fixtures={fixtures} selections={buildStrategy("balanced", fixtures, 7)} rules={RULES.MJP17} linkFor={linkFor} />);
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(decodeURIComponent(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")!)).toContain("Open in SportsPredicta: https://app.test/#slip=demo-r1");
    await userEvent.click(screen.getByRole("button", { name: "15/17 guaranteed" }));
    expect(decodeURIComponent(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")!)).toContain("#slip=demo-r2");
  });
});
