import { beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SW, SW_PATTERNS } from "./sw";
import { loadKiswahili, translate, translateMessage } from "./index";
import { CONSENSUS_MODELS, STRATEGIES } from "../domain/strategies";
import { buildPortfolio } from "../domain/hedging";
import { sampleCoupon } from "../domain/fixtures";
import { RULES, validateSlip } from "../domain/jackpot";
import { couponHealth } from "../domain/health";
import { formatSms } from "../domain/export";
import { dueCloseReminders } from "../domain/automation";
import type { Outcome } from "../domain/types";

/** Every non-test source file under src/. */
function sources(dir = "src"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && !p.includes(`${join("src", "i18n")}`) ? [p] : [];
  });
}

const LIT = /"((?:[^"\\]|\\.)*)"/g;
const unescape = (s: string) => JSON.parse(`"${s}"`) as string;

/** The text of the first argument of the call whose "(" is at `open`, up to a top-level comma or the closing ")". */
function firstArg(code: string, open: number): string {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "`" || c === "'") {
      const q = c;
      for (i++; i < code.length && code[i] !== q; i++) if (code[i] === "\\") i++;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return code.slice(open + 1, i);
    } else if (c === "," && depth === 1) return code.slice(open + 1, i);
  }
  return "";
}

/**
 * English strings passed to t()/tr()/translate()/msg(), including every arm of a conditional such as
 * `t(a ? "x" : b ? "y" : "z")`, and both forms given to plural(). Literals that are compared (`=== "sms"`) are skipped.
 */
function keysIn(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/\b(?:t|tr|translate|msg)\(/g)) {
    const arg = firstArg(code, m.index! + m[0].length - 1);
    for (const l of arg.matchAll(LIT)) {
      const before = arg.slice(0, l.index).trimEnd();
      if (!/[=!]==?$|[<>[]$|\?\?$/.test(before)) out.push(unescape(l[1]));
    }
  }
  for (const m of code.matchAll(/\bplural\(/g)) {
    const open = m.index! + m[0].length - 1;
    const rest = code.slice(open);
    const lits = [...rest.slice(0, 600).matchAll(LIT)].slice(0, 2);
    out.push(...lits.map((l) => unescape(l[1])));
  }
  return out;
}

describe("Kiswahili translations", () => {
  beforeAll(() => loadKiswahili());
  const used = new Map<string, string>();
  for (const file of sources()) for (const k of keysIn(readFileSync(file, "utf8"))) used.set(k, file);

  it("cover every English string the app translates", () => {
    const missing = [...used.entries()].filter(([k]) => !(k in SW)).map(([k, f]) => `${f}: ${k}`);
    expect(missing).toEqual([]);
  });

  it("cover labels defined in domain tables", () => {
    const labels = [...Object.values(STRATEGIES).flatMap((x) => [x.label, x.blurb]), ...Object.keys(CONSENSUS_MODELS), "Unanimous", "Strong", "Split",
      ...buildPortfolio(sampleCoupon("MJP17").fixtures, RULES.MJP17).flatMap((x) => [x.name, x.purpose])];
    expect(labels.filter((l) => !(l in SW))).toEqual([]);
  });

  it("keep the same {placeholders} as the English", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    const wrong = Object.entries(SW).filter(([en, sw]) => names(en) !== names(sw)).map(([en]) => en);
    expect(wrong).toEqual([]);
  });

  it("fall back to English and fill placeholders", () => {
    expect(translate("Generate", undefined, "en")).toBe("Generate");
    expect(translate("{n} lines", { n: 4 }, "sw")).toBe("mistari 4");
    expect(translate("Not a known string", undefined, "sw")).toBe("Not a known string");
  });

  it("translate domain messages by pattern", () => {
    expect(SW_PATTERNS.length).toBeGreaterThan(0);
    expect(translateMessage("Unknown message", "sw")).toBe("Unknown message");
    expect(translateMessage("Leg 3 has no pick.", "sw")).toBe("Mechi 3 haina chaguo.");
    expect(translateMessage("Leg 3 has no pick.", "en")).toBe("Leg 3 has no pick.");
    // Joined sentences are translated one by one.
    expect(translateMessage("Leg 3 has no pick. Leg 4 has no pick.", "sw")).toBe("Mechi 3 haina chaguo. Mechi 4 haina chaguo.");
  });

  it("translate every message a broken slip produces", () => {
    const fixtures = sampleCoupon("MJP17").fixtures;
    const sel: Record<string, Outcome[]> = Object.fromEntries(fixtures.map((f, i) => [f.id, i < 12 ? (["1", "X", "2"] as Outcome[]) : []]));
    const messages = [
      ...validateSlip(sel, fixtures, RULES.MJP17).map((i) => i.message),
      ...validateSlip({}, fixtures.slice(0, 5), RULES.MJP17).map((i) => i.message),
      ...couponHealth(sel, fixtures, RULES.MJP17).checks.flatMap((c) => [c.label, c.detail]),
      ...formatSms(Object.fromEntries(fixtures.map((f) => [f.id, ["1", "X"] as Outcome[]])), fixtures, RULES.MJP17).errors,
    ];
    const real = { ...sampleCoupon("MJP17"), fixtures: fixtures.map((f) => ({ ...f, source: "live" as const, kickoffEstimated: false })) };
    const firstKo = Math.min(...real.fixtures.map((f) => new Date(f.kickoff).getTime()));
    for (const at of [firstKo - 60 * 60_000, firstKo - 5 * 60_000]) {
      for (const r of dueCloseReminders(real, at, [])) messages.push(r.title, r.body);
    }
    expect(messages.length).toBeGreaterThan(9);
    const untranslated = messages.filter((m) => translateMessage(m, "sw") === m);
    expect(untranslated).toEqual([]);
  });
});

describe("Kiswahili dictionary loading", () => {
  it("is a separate file the app's own code never imports directly", () => {
    const direct = sources().filter((f) => /from "(\.\.?\/)+(i18n\/)?sw"/.test(readFileSync(f, "utf8")));
    expect(direct).toEqual([]);
  });
});

