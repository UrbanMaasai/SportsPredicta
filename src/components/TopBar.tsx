import type { JackpotKind } from "../domain/types";
import type { View } from "../hooks/useJackpot";
import type { AuthUser } from "../lib/firebase";
import { Segmented } from "./ui/Segmented";
import { LANGS, msg, setLang, useLang, useT } from "../i18n";
import { setThemePref, useTheme, type ThemePref } from "../lib/theme";

const THEME_NEXT: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
const THEME_LABEL: Record<ThemePref, string> = {
  system: msg("Appearance: automatic (follows your device)"),
  light: msg("Appearance: light"),
  dark: msg("Appearance: dark"),
};

/** Sun, moon, or half-filled circle for "follow the device". */
function ThemeIcon({ pref }: { pref: ThemePref }) {
  const common = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, "aria-hidden": true } as const;
  if (pref === "light")
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1" strokeLinecap="round" />
      </svg>
    );
  if (pref === "dark")
    return (
      <svg {...common}>
        <path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5Z" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 2a6 6 0 0 1 0 12Z" fill="currentColor" />
    </svg>
  );
}

const VIEWS: { value: View; label: string }[] = [
  { value: "coupon", label: msg("Coupon") },
  { value: "compare", label: msg("Compare") },
  { value: "consensus", label: msg("Consensus") },
  { value: "insights", label: msg("Insights") },
];
const KINDS: { value: JackpotKind; label: string }[] = [
  { value: "MJP17", label: "Mega 17" },
  { value: "MID13", label: "Midweek 13" },
];

const action = "h-8 rounded-md px-1.5 min-[380px]:px-2 sm:px-3 text-sm font-medium text-slate-300 hover:bg-bar-2 hover:text-white";

export function TopBar({
  kind,
  onKind,
  view,
  onView,
  onImport,
  onExport,
  onSlips,
  user,
  authAvailable,
  onSignIn,
  onSignOut,
}: {
  kind: JackpotKind;
  onKind: (k: JackpotKind) => void;
  view: View;
  onView: (v: View) => void;
  onImport: () => void;
  onExport: () => void;
  onSlips: () => void;
  user: AuthUser | null;
  authAvailable: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const { pref } = useTheme();
  const views = VIEWS.map((v) => ({ ...v, label: t(v.label) }));
  const langSwitch = (
    <Segmented dark label={t("Language")} value={lang} onChange={setLang} options={LANGS.map((l) => ({ value: l.value, label: l.label }))} />
  );
  return (
    <header className="sticky top-0 z-30 bg-bar text-white">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-1.5 px-3 min-[380px]:gap-2 min-[380px]:px-4 sm:gap-4 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        {/* Zone 1: wordmark */}
        <a href="/" aria-label="SportsPredicta" className="shrink-0 justify-self-start text-sm font-bold tracking-tight min-[380px]:text-[15px]">
          {/* The smallest phones (under 360 px) get a short mark so every action still fits on one row. */}
          <span aria-hidden className="max-[359px]:hidden">
            SportsPredicta
          </span>
          <span aria-hidden className="min-[360px]:hidden">
            SP
          </span>
        </a>

        {/* Zone 2: view controls (second row below lg) */}
        <nav className="hidden items-center gap-2 lg:flex" aria-label={t("View controls")}>
          <Segmented dark label={t("Jackpot")} value={kind} onChange={onKind} options={KINDS} />
          <Segmented dark label={t("View")} value={view} onChange={onView} options={views} />
          {langSwitch}
        </nav>

        {/* Zone 3: actions */}
        <div className="flex items-center justify-self-end gap-0.5 sm:gap-1">
          {/* Phones: the language is one tap away here rather than at the end of the scrolling row below. */}
          <button
            className={`${action} num !px-1.5 text-xs font-semibold lg:hidden`}
            onClick={() => setLang(lang === "en" ? "sw" : "en")}
            aria-label={lang === "en" ? "Kiswahili" : "English"}
            title={lang === "en" ? "Badilisha kwa Kiswahili" : "Switch to English"}
            lang={lang === "en" ? "sw" : "en"}
          >
            {lang === "en" ? "SW" : "EN"}
          </button>
          <button
            className={`${action} grid w-8 place-items-center !px-0`}
            onClick={() => setThemePref(THEME_NEXT[pref])}
            aria-label={t(THEME_LABEL[pref])}
            title={t(THEME_LABEL[pref])}
          >
            <ThemeIcon pref={pref} />
          </button>
          <button className={action} onClick={onImport}>
            {t("Import")}
          </button>
          <button className={action} onClick={onSlips}>
            {t("Slips")}
          </button>
          <button className="h-8 rounded-md bg-white px-2 text-sm min-[380px]:px-2.5 font-semibold text-bar hover:bg-slate-200 sm:px-3" onClick={onExport}>
            {t("Export")}
          </button>
          {authAvailable &&
            (user ? (
              <button
                className="ml-1 grid size-8 place-items-center rounded-full bg-bar-2 text-xs font-semibold"
                onClick={onSignOut}
                title={t("Signed in as {who} — click to sign out", { who: user.email ?? user.displayName ?? "user" })}
                aria-label={t("Sign out")}
              >
                {(user.displayName ?? user.email ?? "U").slice(0, 1).toUpperCase()}
              </button>
            ) : (
              <button className={action} onClick={onSignIn}>
                {t("Sign in")}
              </button>
            ))}
        </div>
      </div>
      <nav className="flex gap-2 overflow-x-auto border-t border-bar-2 px-4 py-1.5 lg:hidden" aria-label={t("View controls (compact)")}>
        <Segmented dark label={t("Jackpot")} value={kind} onChange={onKind} options={KINDS} />
        <Segmented dark label={t("View")} value={view} onChange={onView} options={views} />
      </nav>
    </header>
  );
}
