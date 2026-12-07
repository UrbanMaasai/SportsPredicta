import { useMemo, useState, type KeyboardEvent } from "react";
import type { Fixture, Outcome, Selections } from "../domain/types";
import type { JackpotRules } from "../domain/jackpot";
import { Countdown } from "./ui/Countdown";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { currentStreak, filterSlumps, formIsReal, slumpSide } from "../domain/form";
import { formatOdds, isDrawZone, oddsFor, predictability } from "../domain/odds";
import { FormSparkline } from "./charts/FormSparkline";
import { translate, useLang, useT } from "../i18n";
import { LockIcon } from "./ui/LockIcon";

const OUTS: Outcome[] = ["1", "X", "2"];

function FormCell({ form, slump }: { form: Fixture["homeForm"]; slump: boolean }) {
  const s = currentStreak(form);
  return (
    <div className="flex items-center gap-2">
      <span className="num text-[11px] tracking-[0.15em] text-ink-2" aria-label={translate("Form {results}", { results: form.join(" ") })}>
        {form.map((r, i) => (
          <span key={i} className={r === "W" ? "text-good" : r === "L" ? "text-bad" : "text-ink-3"}>
            {r}
          </span>
        ))}
      </span>
      <FormSparkline form={form} />
      {slump && s && <span className="num text-[11px] font-semibold text-bad">L{s.length}</span>}
    </div>
  );
}

export function CouponGrid({
  fixtures,
  selections,
  excluded,
  rules,
  onToggle,
  onExclude,
  onOpenMatch,
  locked = [],
  onLock,
  notes = {},
}: {
  fixtures: Fixture[];
  selections: Selections;
  excluded: string[];
  rules: JackpotRules;
  onToggle: (id: string, o: Outcome) => void;
  onExclude: (id: string) => void;
  onOpenMatch: (id: string) => void;
  /** Legs whose picks are locked against Generate and the tools. */
  locked?: string[];
  onLock?: (id: string) => void;
  /** Your notes per leg; shown under the teams (open the match to edit). */
  notes?: Record<string, string>;
}) {
  const t = useT();
  const lang = useLang();
  const [slumpOnly, setSlumpOnly] = useState(false);
  const slumpCount = useMemo(() => filterSlumps(fixtures).length, [fixtures]);
  const rows = slumpOnly ? filterSlumps(fixtures) : fixtures;

  /** Keyboard picking: ↑/↓ (or j/k) move between legs, 1 / X / 2 toggle a pick on the focused leg. */
  const onRowKey = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tr = (e.target as HTMLElement).closest<HTMLTableRowElement>("tr[data-fixture]");
    if (!tr || e.target !== tr) return; // leave keys inside buttons and inputs alone
    const pick = ({ "1": "1", x: "X", X: "X", "2": "2" } as Record<string, Outcome>)[e.key];
    if (pick) {
      e.preventDefault();
      onToggle(tr.dataset.fixture!, pick);
      return;
    }
    const move = e.key === "ArrowDown" || e.key === "j" ? 1 : e.key === "ArrowUp" || e.key === "k" ? -1 : 0;
    if (move) {
      e.preventDefault();
      const target = (move > 0 ? tr.nextElementSibling : tr.previousElementSibling) as HTMLElement | null;
      target?.focus();
    }
  };
  const tiered = rules.subTiers.length > 0;
  const maxExcl = tiered ? rules.legs - Math.min(...rules.subTiers) : 0;
  // On phones the table's pick buttons sit off-screen; show one compact card per match instead.
  const compact = useMediaQuery("(max-width: 639px)");

  const signal = (f: Fixture) => {
    const pred = predictability(f.odds);
    return t(f.oddsMissing ? "No odds" : isDrawZone(f.odds) ? "Draw zone" : pred < 0.18 ? "Open game" : pred > 0.4 ? "Clear favourite" : "Lean");
  };
  const pickButtons = (f: Fixture, picks: Outcome[], wide = false) => (
    <div className={wide ? "grid grid-cols-3 gap-2" : "flex gap-1.5"} role="group" aria-label={t("Leg {leg} picks", { leg: f.leg })}>
      {OUTS.map((o) => (
        <button
          key={o}
          type="button"
          className={wide ? "pick h-10 w-full" : "pick"}
          aria-pressed={picks.includes(o)}
          aria-label={
            f.oddsMissing ? t("Leg {leg} pick {pick} (no odds)", { leg: f.leg, pick: o }) : t("Leg {leg} pick {pick} at {odds}", { leg: f.leg, pick: o, odds: formatOdds(oddsFor(f.odds, o)) })
          }
          onClick={() => onToggle(f.id, o)}
        >
          <small>{o}</small>
          {f.oddsMissing ? <span className="text-[11px] opacity-70">{t("no odds")}</span> : formatOdds(oddsFor(f.odds, o))}
        </button>
      ))}
    </div>
  );
  /** Lock button: keeps this leg's picks when you Generate or use a tool. Needs at least one pick. */
  const lockButton = (f: Fixture, picks: Outcome[], withText = false) => {
    if (!onLock) return null;
    const on = locked.includes(f.id);
    const label = on ? t("Unlock leg {leg}", { leg: f.leg }) : t("Lock leg {leg} picks", { leg: f.leg });
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={label}
        title={on ? label : t("Lock this pick so Generate and the tools leave it as it is")}
        disabled={!on && picks.length === 0}
        onClick={() => onLock(f.id)}
        className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md transition-colors disabled:opacity-40 ${
          withText ? "px-2 text-xs font-medium" : "w-8"
        } ${on ? "bg-accent-soft text-accent-ink" : "text-ink-3 hover:bg-sunken hover:text-ink-2"}`}
      >
        <LockIcon locked={on} />
        {withText && (on ? t("Locked") : t("Lock pick"))}
      </button>
    );
  };
  const noteLine = (f: Fixture) =>
    notes[f.id] ? (
      <button
        type="button"
        className="mt-0.5 block max-w-[260px] truncate text-left text-xs text-ink-2 hover:underline"
        title={notes[f.id]}
        onClick={() => onOpenMatch(f.id)}
        aria-label={t("Your note on leg {leg}: {note}", { leg: f.leg, note: notes[f.id] })}
      >
        <span aria-hidden>✎ </span>
        {notes[f.id]}
      </button>
    ) : null;
  const slumpToggle = (
    <button
      type="button"
      aria-pressed={slumpOnly}
      onClick={() => setSlumpOnly((v) => !v)}
      className={`h-6 rounded px-1.5 text-[11px] font-semibold normal-case tracking-normal transition-colors ${
        slumpOnly ? "bg-bad text-white" : "text-bad hover:bg-bad-soft"
      }`}
      title={t("Show only matches where a team has lost 3+ in a row")}
    >
      {t("Filter by Slump")} <span className="num">({slumpCount})</span>
    </button>
  );

  if (compact) {
    return (
      <div>
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <span className="meta">
            {t("{n} matches · tap a name for details", { n: rows.length })}
          </span>
          {slumpToggle}
        </div>
        {rows.length === 0 && <p className="py-10 text-center text-sm text-ink-3">{t("No matches with a team on a 3+ loss slump.")}</p>}
        <ol className="divide-y divide-line">
          {rows.map((f) => {
            const picks = selections[f.id] ?? [];
            const side = slumpSide(f);
            const isExcl = excluded.includes(f.id);
            return (
              <li
                key={f.id}
                data-fixture={f.id}
                data-excluded={isExcl}
                data-slump={side ?? undefined}
                className={`px-4 py-3 ${isExcl ? "opacity-50" : ""}`}
                aria-label={t("Leg {leg}: {home} v {away}", { leg: f.leg, home: f.home, away: f.away })}
              >
                <div className="flex items-start justify-between gap-3">
                  <button className="min-w-0 text-left" onClick={() => onOpenMatch(f.id)}>
                    <span className="num mr-2 text-ink-3">{f.leg}</span>
                    <span className="font-semibold">{f.home}</span>
                    <span className="mx-1 text-ink-3">v</span>
                    <span className="font-semibold">{f.away}</span>
                  </button>
                  <span className="shrink-0 text-right">
                    {f.kickoffEstimated ? (
                      <span className="block text-xs text-ink-2">{t("Time TBC")}</span>
                    ) : (
                      <>
                        <Countdown iso={f.kickoff} className="num block text-xs" />
                        <span className="meta num">
                          {new Date(f.kickoff).toLocaleString(lang === "sw" ? "sw-KE" : "en-KE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </>
                    )}
                  </span>
                </div>
                <p className="meta mb-2 mt-0.5">
                  {f.league !== "—" && (
                    <>
                      {f.league}
                      <span className="sep" />
                    </>
                  )}
                  {signal(f)}
                  {side && (
                    <span className="text-bad">
                      <span className="sep" />
                      {side === "both" ? t("Both sides on losing slump") : t("{team} on losing slump", { team: side === "home" ? f.home : f.away })}
                    </span>
                  )}
                </p>
                {notes[f.id] && <div className="-mt-1 mb-2">{noteLine(f)}</div>}
                {pickButtons(f, picks, true)}
                <div className="mt-2 flex items-center justify-between gap-2">
                {tiered ? (
                  <label className="flex items-center gap-2 text-xs text-ink-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-[--color-accent]"
                      checked={isExcl}
                      disabled={!isExcl && excluded.length >= maxExcl}
                      onChange={() => onExclude(f.id)}
                      aria-label={t("Exclude leg {leg} for sub-jackpot play", { leg: f.leg })}
                    />
                    {t("Exclude for sub-jackpot")}
                  </label>
                ) : (
                  <span />
                )}
                {lockButton(f, picks, true)}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="sports-grid">
        <thead>
          <tr>
            <th className="w-10">#</th>
            <th>{t("Fixture")}</th>
            <th>{t("Kickoff")}</th>
            <th>
              <span className="inline-flex w-[168px] justify-between px-[18px]">
                <span>1</span>
                <span>X</span>
                <span>2</span>
              </span>
            </th>
            <th>
              <div className="flex items-center gap-2">
                <span>{t("Form")}</span>
                {slumpToggle}
              </div>
            </th>
            <th>{t("Signal")}</th>
            {tiered && <th className="text-right">{t("Exclude")}</th>}
          </tr>
        </thead>
        <tbody onKeyDown={onRowKey}>
          {rows.length === 0 && (
            <tr>
              <td colSpan={tiered ? 7 : 6} className="py-10 text-center text-ink-3">
                {t("No matches with a team on a 3+ loss slump.")}
              </td>
            </tr>
          )}
          {rows.map((f) => {
            const picks = selections[f.id] ?? [];
            const side = slumpSide(f);
            const isExcl = excluded.includes(f.id);
            const pred = predictability(f.odds);
            return (
              <tr
                key={f.id}
                data-excluded={isExcl}
                data-slump={side ?? undefined}
                data-fixture={f.id}
                tabIndex={0}
                aria-label={t("Leg {leg}: {home} v {away}", { leg: f.leg, home: f.home, away: f.away })}
                className="focus:outline-none focus-visible:[&>td]:bg-accent-soft"
              >
                <td className="num text-ink-3">{f.leg}</td>
                <td className="min-w-[220px]">
                  <button className="text-left" onClick={() => onOpenMatch(f.id)}>
                    <span className="font-semibold hover:underline">{f.home}</span>
                    <span className="mx-1.5 text-ink-3">v</span>
                    <span className="font-semibold hover:underline">{f.away}</span>
                  </button>
                  <p className="meta">
                    {f.league}
                    {side && (
                      <span className="text-bad">
                        <span className="sep" />
                        {side === "both" ? t("Both sides on losing slump") : t("{team} on losing slump", { team: side === "home" ? f.home : f.away })}
                      </span>
                    )}
                  </p>
                  {noteLine(f)}
                </td>
                <td className="whitespace-nowrap">
                  {f.kickoffEstimated ? (
                    <>
                      <span className="block text-[13px] text-ink-2">{t("Time TBC")}</span>
                      <span className="meta" title={t("The imported coupon had no kickoff time for this match; a placeholder is used for ordering.")}>
                        {t("not in source")}
                      </span>
                    </>
                  ) : (
                    <>
                      <Countdown iso={f.kickoff} className="num block text-[13px]" />
                      <span className="meta num">
                        {new Date(f.kickoff).toLocaleString(lang === "sw" ? "sw-KE" : "en-KE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </>
                  )}
                </td>
                <td>
                  <div className="flex items-center gap-1.5">
                    {pickButtons(f, picks)}
                    {lockButton(f, picks)}
                  </div>
                </td>
                <td>
                  {formIsReal(f) ? (
                    <div className="space-y-1">
                      <FormCell form={f.homeForm} slump={side === "home" || side === "both"} />
                      <FormCell form={f.awayForm} slump={side === "away" || side === "both"} />
                    </div>
                  ) : (
                    <span className="meta" title={t("The source supplied no recent results for these teams")}>
                      {t("No form data")}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap">
                  {!f.oddsMissing && (
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-sunken" aria-hidden>
                        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(pred * 100)}%` }} />
                      </div>
                      <span className="num text-xs text-ink-2">{Math.round(pred * 100)}</span>
                    </div>
                  )}
                  <span className="meta">{signal(f)}</span>
                </td>
                {tiered && (
                  <td className="text-right">
                    <input
                      type="checkbox"
                      className="size-4 accent-[--color-accent]"
                      checked={isExcl}
                      disabled={!isExcl && excluded.length >= maxExcl}
                      onChange={() => onExclude(f.id)}
                      aria-label={t("Exclude leg {leg} for sub-jackpot play", { leg: f.leg })}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
