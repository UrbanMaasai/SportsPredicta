import type { Coupon, Fixture, Outcome, Selections } from "./types";
import type { JackpotRules } from "./jackpot";
import { combinations, expandLines, validateSlip } from "./jackpot";
import { oddsFor } from "./odds";

export const SMS_SHORTCODE = "79079";

export interface SmsResult {
  ok: boolean;
  /** One SMS body per line. A single-pick slip produces exactly one. */
  messages: string[];
  errors: string[];
}

/**
 * SportPesa SMS format: `<PREFIX>#<one pick per leg>`, e.g. `MJP#1X21X21X21X21X21X`.
 * SMS accepts one pick per leg, so multi-pick slips are expanded into one SMS per line.
 */
export function formatSms(selections: Selections, fixtures: Fixture[], rules: JackpotRules, maxMessages = 128): SmsResult {
  const errors = validateSlip(selections, fixtures, rules)
    .filter((i) => i.level === "error")
    .map((i) => i.message);
  if (errors.length) return { ok: false, messages: [], errors };
  const lines = combinations(selections, fixtures);
  if (lines > maxMessages) {
    return { ok: false, messages: [], errors: [`${lines} lines would need ${lines} SMS messages (limit ${maxMessages}).`] };
  }
  const messages = expandLines(selections, fixtures).map((line) => `${rules.smsPrefix}#${line.join("")}`);
  return { ok: true, messages, errors: [] };
}

/** Validate a hand-typed SMS code against the coupon. */
export function parseSms(code: string, rules: JackpotRules): { ok: boolean; picks: Outcome[]; error?: string } {
  const m = code.trim().toUpperCase().match(/^([A-Z]+)#([1X2]+)$/);
  if (!m) return { ok: false, picks: [], error: "Expected PREFIX#picks using only 1, X and 2." };
  if (m[1] !== rules.smsPrefix) return { ok: false, picks: [], error: `Prefix must be ${rules.smsPrefix}.` };
  if (m[2].length !== rules.legs) return { ok: false, picks: [], error: `Needs ${rules.legs} picks, got ${m[2].length}.` };
  return { ok: true, picks: m[2].split("") as Outcome[] };
}

/** Country flags by country name and by well-known league name (lower-case keys). */
const FLAGS: Record<string, string> = {
  england: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", scotland: "🏴󠁧󠁢󠁳󠁣󠁴󠁿", wales: "🏴󠁧󠁢󠁷󠁬󠁳󠁿", spain: "🇪🇸", italy: "🇮🇹", germany: "🇩🇪", france: "🇫🇷",
  netherlands: "🇳🇱", portugal: "🇵🇹", belgium: "🇧🇪", turkey: "🇹🇷", greece: "🇬🇷", austria: "🇦🇹", switzerland: "🇨🇭",
  denmark: "🇩🇰", sweden: "🇸🇪", norway: "🇳🇴", poland: "🇵🇱", russia: "🇷🇺", ukraine: "🇺🇦", brazil: "🇧🇷", argentina: "🇦🇷",
  usa: "🇺🇸", mexico: "🇲🇽", japan: "🇯🇵", "south korea": "🇰🇷", australia: "🇦🇺", kenya: "🇰🇪", "south africa": "🇿🇦",
  egypt: "🇪🇬", nigeria: "🇳🇬", "saudi arabia": "🇸🇦", czechia: "🇨🇿", croatia: "🇭🇷", serbia: "🇷🇸", romania: "🇷🇴",
  "premier league": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", championship: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "la liga": "🇪🇸", laliga: "🇪🇸", "serie a": "🇮🇹",
  bundesliga: "🇩🇪", "ligue 1": "🇫🇷", eredivisie: "🇳🇱", "primeira liga": "🇵🇹", "liga portugal": "🇵🇹", mls: "🇺🇸",
  "champions league": "🏆", "europa league": "🏆", "conference league": "🏆",
};

/** Flag emoji for a fixture's league ("England · Premier League", "Serie A", …); ⚽ when unknown. */
export function leagueFlag(league: string): string {
  const l = league.toLowerCase();
  const country = l.split(/\s*[·\-–:|]\s*/)[0].trim();
  if (FLAGS[country]) return FLAGS[country];
  const hit = Object.keys(FLAGS)
    .sort((a, b) => b.length - a.length)
    .find((k) => l.includes(k));
  return hit ? FLAGS[hit] : "⚽";
}

const PICK_LABEL: Record<Outcome, string> = { "1": "Home", X: "Draw", "2": "Away" };

/** Escape Telegram Markdown control characters in names that come from imports or share links. */
const md = (s: string) => s.replace(/([_*`[\]])/g, "\\$1");
/** WhatsApp has no escaping, so formatting characters in names are dropped instead. */
const wa = (s: string) => s.replace(/[_*~`]/g, "");

export function formatTelegram(coupon: Coupon, selections: Selections, rules: JackpotRules, slipName = "Slip"): string {
  return chatText(coupon, selections, rules, slipName, md);
}

/**
 * The slip as a WhatsApp message (WhatsApp shows *text* in bold). With `link`, ends with a link that opens the
 * coupon and picks in SportsPredicta.
 */
export function formatWhatsApp(coupon: Coupon, selections: Selections, rules: JackpotRules, slipName = "Slip", link?: string): string {
  const text = chatText(coupon, selections, rules, slipName, wa);
  return link ? `${text}\n\n🔗 Open in SportsPredicta: ${link}` : text;
}

/** Link that opens WhatsApp (app or web) with the message ready to send to any chat or group. */
export const whatsAppUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

function chatText(coupon: Coupon, selections: Selections, rules: JackpotRules, slipName: string, md: (s: string) => string): string {
  const lines = combinations(selections, coupon.fixtures);
  const rows = coupon.fixtures.map((f) => {
    const picks = selections[f.id] ?? [];
    const odds = f.oddsMissing ? "no odds" : picks.map((p) => oddsFor(f.odds, p).toFixed(2)).join("/");
    const double = picks.length > 1 ? " 🔀" : "";
    return `${leagueFlag(f.league)} *${f.leg}.* ${md(f.home)} vs ${md(f.away)} — *${picks.join("/") || "?"}*${double} (${odds || "–"})`;
  });
  const bestOdds = coupon.fixtures.reduce(
    (acc, f) => (f.oddsMissing ? acc : acc * Math.max(1, ...(selections[f.id] ?? []).map((p) => oddsFor(f.odds, p)))),
    1,
  );
  return [
    `🏆 *${rules.name}* — ${md(slipName)}`,
    `📅 ${md(coupon.title)}`,
    "",
    ...rows,
    "",
    `🧮 *Lines:* ${lines} · *Stake:* KES ${(lines * rules.stake).toLocaleString("en-KE")}`,
    `📈 *Combined odds (best line):* ${bestOdds.toFixed(2)}${
      coupon.fixtures.some((f) => f.oddsMissing) ? ` (excludes ${coupon.fixtures.filter((f) => f.oddsMissing).length} legs without odds)` : ""
    }`,
    `📲 SMS to ${SMS_SHORTCODE}`,
  ].join("\n");
}

export function toJson(coupon: Coupon, selections: Selections, rules: JackpotRules, excluded: string[] = []) {
  const lines = combinations(selections, coupon.fixtures);
  return {
    schema: "sportspredicta.coupon/v1",
    jackpot: { kind: rules.kind, name: rules.name, legs: rules.legs, stake: rules.stake },
    coupon: { id: coupon.id, title: coupon.title, fetchedAt: coupon.fetchedAt },
    legs: coupon.fixtures.map((f) => ({
      leg: f.leg,
      home: f.home,
      away: f.away,
      league: f.league,
      kickoff: f.kickoff,
      // Placeholder prices are never exported as real odds.
      odds: f.oddsMissing ? null : f.odds,
      picks: selections[f.id] ?? [],
      excluded: excluded.includes(f.id),
    })),
    totals: { lines, cost: lines * rules.stake, currency: "KES" },
    exportedAt: new Date().toISOString(),
  };
}

export function csvCell(v: string | number): string {
  // Team names can come from imported coupons or share links. Text starting with = + - @ (or a tab or carriage
  // return) would run as a formula when the CSV is opened in a spreadsheet, so it is prefixed with an apostrophe.
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(coupon: Coupon, selections: Selections): string {
  const header = ["Leg", "Home", "Away", "League", "Kickoff", "Odds 1", "Odds X", "Odds 2", "Picks"];
  const rows = coupon.fixtures.map((f) =>
    [
      f.leg,
      f.home,
      f.away,
      f.league,
      f.kickoff,
      ...(f.oddsMissing ? ["", "", ""] : [f.odds.home, f.odds.draw, f.odds.away]),
      (selections[f.id] ?? []).join("/"),
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...rows].join("\n");
}

export { PICK_LABEL };

/**
 * A settled slip's result as a message to share: correct picks, any prize, and a tick or cross per match. `missed`
 * are the legs the best line got wrong (gradeSlip). In English like the other exports, for any group chat.
 */
export function resultRecap(opts: {
  rules: JackpotRules;
  couponTitle: string;
  slipName: string;
  fixtures: Fixture[];
  missed: string[];
  correct: number;
  won: number;
}): string {
  const { rules, couponTitle, slipName, fixtures, missed, correct, won } = opts;
  const ticks = fixtures.map((f) => (missed.includes(f.id) ? "❌" : "✅")).join("");
  const outcome =
    won > 0 ? `won KES ${Math.round(won).toLocaleString("en-KE")} 🎉` : correct === rules.legs ? "all correct 🎉" : "no prize this time";
  // Imported coupons are titled "<jackpot name> · <week>"; don't repeat the name.
  const heading = couponTitle.startsWith(rules.name) ? couponTitle : `${rules.name} · ${couponTitle}`;
  return [`🏁 ${heading}`, `"${slipName}": ${correct}/${rules.legs} correct, ${outcome}`, ticks, "Made with SportsPredicta"].join("\n");
}

