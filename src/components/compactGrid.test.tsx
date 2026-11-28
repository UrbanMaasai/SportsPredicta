import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CouponGrid } from "./CouponGrid";
import { RULES } from "../domain/jackpot";
import { coupon } from "../test/factories";

/** Pretend to be a phone: every max-width query matches. */
function phone(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({ matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
}

describe("coupon grid on phones", () => {
  beforeEach(() => phone(true));
  afterEach(() => vi.unstubAllGlobals());

  it("shows one card per match with full-width 1/X/2 buttons and the exclude option", async () => {
    const fx = coupon(17, (i) => ({ id: `p${i}`, home: `Home${i}`, away: `Away${i}` }));
    const onToggle = vi.fn();
    const onExclude = vi.fn();
    const onOpenMatch = vi.fn();
    render(<CouponGrid fixtures={fx} selections={{ p0: ["1"] }} excluded={[]} rules={RULES.MJP17} onToggle={onToggle} onExclude={onExclude} onOpenMatch={onOpenMatch} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(17);
    const first = within(cards[0]);
    expect(first.getByRole("button", { name: /Leg 1 pick 1/ })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(first.getByRole("button", { name: /Leg 1 pick X/ }));
    expect(onToggle).toHaveBeenCalledWith("p0", "X");
    await userEvent.click(first.getByLabelText("Exclude leg 1 for sub-jackpot play"));
    expect(onExclude).toHaveBeenCalledWith("p0");
    await userEvent.click(first.getByRole("button", { name: /Home0/ }));
    expect(onOpenMatch).toHaveBeenCalledWith("p0");
    expect(screen.getByRole("button", { name: /Filter by Slump/ })).toBeInTheDocument();
  });

  it("keeps the table on wider screens", () => {
    phone(false);
    render(<CouponGrid fixtures={coupon(13)} selections={{}} excluded={[]} rules={RULES.MID13} onToggle={vi.fn()} onExclude={vi.fn()} onOpenMatch={vi.fn()} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});
