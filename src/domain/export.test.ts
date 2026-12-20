import { describe, expect, it } from "vitest";
import { formatSms, formatTelegram, formatWhatsApp, parseSms, toCsv, toJson, whatsAppUrl } from "./export";
import { RULES } from "./jackpot";
import type { Coupon, Outcome, Selections } from "./types";
import { coupon } from "../test/factories";
import { sampleCoupon } from "./fixtures";

const pattern: Outcome[] = ["1", "X", "2"];

describe("SportPesa SMS 79079 formatter", () => {
  const fixtures = coupon(17);
  const sel: Selections = Object.fromEntries(fixtures.map((f, i) => [f.id, [pattern[i % 3]]]));

  it("produces the exact MJP code for a single-line slip", () => {
    const r = formatSms(sel, fixtures, RULES.MJP17);
    expect(r.ok).toBe(true);
    expect(r.messages).toEqual(["MJP#1X21X21X21X21X21X"]);
  });

  it("uses the midweek prefix with 13 picks", () => {
    const f = coupon(13);
    const s: Selections = Object.fromEntries(f.map((x) => [x.id, ["1"]]));
    expect(formatSms(s, f, RULES.MID13).messages).toEqual(["JP#1111111111111"]);
  });

  it("expands doubles into one SMS per line", () => {
    const s = { ...sel, [fixtures[0].id]: ["1", "X"] as Outcome[], [fixtures[1].id]: ["X", "2"] as Outcome[] };
    const r = formatSms(s, fixtures, RULES.MJP17);
    expect(r.messages).toHaveLength(4);
    expect(r.messages.every((m) => /^MJP#[1X2]{17}$/.test(m))).toBe(true);
  });

  it("refuses to format an incomplete slip", () => {
    const s = { ...sel };
    delete s[fixtures[3].id];
    const r = formatSms(s, fixtures, RULES.MJP17);
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/Leg 4/);
  });

  it("validates hand-typed codes", () => {
    expect(parseSms("mjp#1x21x21x21x21x21x", RULES.MJP17).ok).toBe(true);
    expect(parseSms("MJP#1X2", RULES.MJP17).error).toMatch(/17 picks/);
    expect(parseSms("JP#1111111111111", RULES.MJP17).error).toMatch(/Prefix/);
    expect(parseSms("MJP#1X21X21X21X21X21A", RULES.MJP17).ok).toBe(false);
  });
});

describe("exports", () => {
  const fixtures = coupon(13, (i) => (i === 0 ? { home: 'Team "A", FC' } : {}));
  const c: Coupon = { kind: "MID13", id: "c1", title: "Midweek test", fixtures, fetchedAt: "2026-01-01T00:00:00Z" };
  const sel: Selections = Object.fromEntries(fixtures.map((f) => [f.id, ["1"]]));
  sel[fixtures[1].id] = ["1", "X"];

  it("telegram text has bold markdown, emoji and odds summary", () => {
    const t = formatTelegram(c, sel, RULES.MID13, "Syndicate");
    expect(t).toContain("🏆 *Midweek Jackpot* — Syndicate");
    expect(t).toMatch(/\*2\.\* .* — \*1\/X\* 🔀/);
    expect(t).toMatch(/\*Lines:\* 2 · \*Stake:\* KES 198/);
  });

  it("JSON follows the coupon schema with totals", () => {
    const j = toJson(c, sel, RULES.MID13);
    expect(j.schema).toBe("sportspredicta.coupon/v1");
    expect(j.legs).toHaveLength(13);
    expect(j.totals).toEqual({ lines: 2, cost: 198, currency: "KES" });
  });

  it("CSV escapes quotes and commas", () => {
    const csv = toCsv(c, sel);
    const rows = csv.split("\n");
    expect(rows[0]).toBe("Leg,Home,Away,League,Kickoff,Odds 1,Odds X,Odds 2,Picks");
    expect(rows[1]).toContain('"Team ""A"", FC"');
    expect(rows[2].endsWith("1/X")).toBe(true);
  });
});

describe("league flags", () => {
  it("maps countries and well-known leagues, falling back to a ball", async () => {
    const { leagueFlag } = await import("./export");
    expect(leagueFlag("Spain · La Liga")).toBe("🇪🇸");
    expect(leagueFlag("England - Championship")).toBe("🏴󠁧󠁢󠁥󠁮󠁧󠁿");
    expect(leagueFlag("Serie A")).toBe("🇮🇹");
    expect(leagueFlag("UEFA Champions League")).toBe("🏆");
    expect(leagueFlag("Kenya · Premier League")).toBe("🇰🇪");
    expect(leagueFlag("—")).toBe("⚽");
  });
});

describe("CSV export is safe to open in a spreadsheet", () => {
  it("neutralises cells that would run as formulas, and quotes as needed", () => {
    const fx = coupon(2, (i) => ({ id: `c${i}`, home: i ? "+cmd|' /C calc'!A0" : '=HYPERLINK("http://x","Click")', away: i ? "@SUM(1,2)" : "Chelsea", league: "-1+1" }));
    const csv = toCsv({ kind: "MID13", id: "x", title: "t", fixtures: fx, fetchedAt: "" }, { c0: ["1"], c1: ["X"] });
    const rows = csv.split("\n").slice(1);
    expect(rows[0].startsWith('1,"\'=HYPERLINK(""http://x"",""Click"")",Chelsea,\'-1+1,')).toBe(true);
    expect(rows[1]).toContain(`,'+cmd|' /C calc'!A0,"'@SUM(1,2)",`);
    // Numbers (odds) are never prefixed.
    expect(rows[0]).toMatch(/,2\.1,3\.2,3\.6,1$/);
  });
});

describe("Telegram export escapes Markdown in names", () => {
  it("keeps team names with * _ ` [ from breaking the formatting", () => {
    const fx = coupon(13, (i) => ({ id: `m${i}`, home: i ? `Home${i}` : "Real_Madrid *B*", away: "Inter [Women]" }));
    const sel = Object.fromEntries(fx.map((f) => [f.id, ["1"] as Outcome[]]));
    const text = formatTelegram({ kind: "MID13", id: "x", title: "Week_49", fixtures: fx, fetchedAt: "" }, sel, RULES.MID13, "My_slip");
    expect(text).toContain("Real\\_Madrid \\*B\\* vs Inter \\[Women\\]");
    expect(text).toContain("— My\\_slip");
    expect(text).toContain("📅 Week\\_49");
  });
});

describe("WhatsApp sharing", () => {
  it("formats the slip without Telegram escapes and appends the link", () => {
    const c = sampleCoupon("MID13");
    const fixtures = c.fixtures.map((f, i) => (i === 0 ? { ...f, home: "Team_*A*" } : f));
    const coupon = { ...c, fixtures };
    const sel = Object.fromEntries(fixtures.map((f) => [f.id, ["1" as const]]));
    const text = formatWhatsApp(coupon, sel, RULES.MID13, "My slip", "https://example.test/#s=abc");
    expect(text).toContain("TeamA vs");
    expect(text).not.toContain("\\");
    expect(text.endsWith("🔗 Open in SportsPredicta: https://example.test/#s=abc")).toBe(true);
    expect(formatTelegram(coupon, sel, RULES.MID13)).toContain("Team\\_\\*A\\*");
  });

  it("builds a wa.me link with the message encoded", () => {
    expect(whatsAppUrl("a b&c\nd")).toBe("https://wa.me/?text=a%20b%26c%0Ad");
  });
});

describe("result recap", () => {
  it("says the prize when there is one", async () => {
    const { resultRecap } = await import("./export");
    const fixtures = coupon(17);
    const text = resultRecap({ rules: RULES.MJP17, couponTitle: "W50", slipName: "Mine", fixtures, missed: [fixtures[3].id, fixtures[9].id], correct: 15, won: 2400 });
    expect(resultRecap({ rules: RULES.MJP17, couponTitle: "Mega Jackpot Pro · 2026-W50", slipName: "x", fixtures, missed: [], correct: 17, won: 0 }).split("\n")[0]).toBe(
      "🏁 Mega Jackpot Pro · 2026-W50",
    );
    expect(text.split("\n")).toEqual(["🏁 Mega Jackpot Pro · W50", '"Mine": 15/17 correct, won KES 2,400 🎉', "✅✅✅❌✅✅✅✅✅❌✅✅✅✅✅✅✅", "Made with SportsPredicta"]);
  });
});
