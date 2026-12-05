import { useSyncExternalStore } from "react";
import { SW, SW_PATTERNS } from "./sw";

/**
 * English / Kiswahili. The English text is the key: `t("Generate")` shows "Generate" in English and the Swahili
 * entry from ./sw in Kiswahili. A missing entry falls back to English, and a test fails the build if any text
 * passed to t() has no Swahili entry. `{name}` placeholders are filled from `vars`.
 *
 * Exports (SMS codes, Telegram, CSV, the printed ticket) stay in English: they are shared with others and the
 * SMS format is fixed by SportPesa.
 */
export type Lang = "en" | "sw";
export const LANGS: { value: Lang; label: string; name: string }[] = [
  { value: "en", label: "EN", name: "English" },
  { value: "sw", label: "SW", name: "Kiswahili" },
];

const KEY = "sp.lang.v1";
const listeners = new Set<() => void>();

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "sw") return saved;
  } catch {
    /* storage unavailable */
  }
  return typeof navigator !== "undefined" && /^sw\b/i.test(navigator.language ?? "") ? "sw" : "en";
}

let current: Lang = initial();
if (typeof document !== "undefined") document.documentElement.lang = current;

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* keep for this visit */
  }
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  listeners.forEach((l) => l());
}

type Vars = Record<string, string | number>;

/**
 * Marks English text that is translated later, through a variable (labels in constant tables). Returns it
 * unchanged; it exists so the completeness test can find these strings too.
 */
export const msg = <T extends string>(s: T): T => s;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

/** Translate an English UI string into the current (or given) language. */
export function translate(en: string, vars?: Vars, lang: Lang = current): string {
  return fill(lang === "sw" ? (SW[en] ?? en) : en, vars);
}

/** `translate` with a singular and plural English form, chosen by `n` (which also fills `{n}`). */
export function plural(n: number, one: string, many: string, vars?: Vars, lang: Lang = current): string {
  return translate(n === 1 ? one : many, { n, ...vars }, lang);
}

/**
 * Translate a message produced by the domain code with values already filled in, such as validation issues
 * ("Leg 3 has no pick."), by matching it against known patterns. Unknown messages are returned as they are.
 */
export function translateMessage(message: string, lang: Lang = current): string {
  if (lang !== "sw") return message;
  const one = (text: string): string | null => {
    if (SW[text]) return SW[text];
    for (const [re, sw] of SW_PATTERNS) {
      const m = text.match(re);
      if (m) return sw.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? "");
    }
    return null;
  };
  const whole = one(message);
  if (whole !== null) return whole;
  // Several sentences joined together (e.g. every rule broken by a slip): translate each one.
  const parts = message.split(/(?<=\.)\s+(?=[A-Z0-9])/);
  return parts.length > 1 ? parts.map((p) => one(p) ?? p).join(" ") : message;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Current language; components re-render when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

/** `t(english, vars)` bound to the current language. */
export function useT(): (en: string, vars?: Vars) => string {
  const lang = useLang();
  return (en, vars) => translate(en, vars, lang);
}

/** For tests: switch language and notify subscribers. */
export function resetLangForTests(lang: Lang = "en") {
  current = lang;
  listeners.forEach((l) => l());
}
