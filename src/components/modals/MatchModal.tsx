import type { Fixture, Outcome, StrategyId } from "../../domain/types";
import { impliedProbabilities, overround, predictability } from "../../domain/odds";
import { currentStreak, formIsReal, formPoints, h2hIsReal, slumpSide } from "../../domain/form";
import { explainPick, modelProbabilities, STRATEGIES } from "../../domain/strategies";
import { tacticalProfile } from "../../domain/analytics";
import { Modal } from "../ui/Modal";
import { H2HChart } from "../charts/H2HChart";
import { RadarChart } from "../charts/RadarChart";
import { FormSparkline } from "../charts/FormSparkline";
import { DriftChart } from "./DriftModal";
import { C } from "../charts/useD3";
import { useLang, useT } from "../../i18n";

export function MatchModal({
  open,
  onClose,
  fixture,
  picks = [],
  note = "",
  onNote,
}: {
  open: boolean;
  onClose: () => void;
  fixture: Fixture | undefined;
  /** Your current picks on this leg, to mark which strategy reasons match your slip. */
  picks?: Outcome[];
  /** Your note on this leg, and a way to change it. */
  note?: string;
  onNote?: (text: string) => void;
}) {
  const t = useT();
  const lang = useLang();
  if (!fixture) return null;
  const p = impliedProbabilities(fixture.odds);
  const m = modelProbabilities(fixture);
  const side = slumpSide(fixture);
  const outs: [Outcome, string][] = [["1", fixture.home], ["X", t("Draw")], ["2", fixture.away]];
  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-4xl"
      title={`${fixture.home} v ${fixture.away}`}
      subtitle={
        <>
          {t("Leg {n}", { n: fixture.leg })}
          <span className="sep" />
          {fixture.league}
          <span className="sep" />
          <span className="num">{new Date(fixture.kickoff).toLocaleString(lang === "sw" ? "sw-KE" : "en-KE", { dateStyle: "medium", timeStyle: "short" })}</span>
          {fixture.oddsMissing ? (
            <>
              <span className="sep" />
              <span className="text-warn">{t("No odds from the source")}</span>
            </>
          ) : (
            <>
              <span className="sep" />
              {t("Margin")} <span className="num">{(overround(fixture.odds) * 100).toFixed(1)}%</span>
              <span className="sep" />
              {t("Predictability")} <span className="num">{Math.round(predictability(fixture.odds) * 100)}</span>
            </>
          )}
        </>
      }
    >
      {side && (
        <p className="mb-3 text-sm text-bad">
          {side === "both"
            ? t("Slump warning: both sides are on a run of 3+ consecutive defeats.")
            : t("Slump warning: {team} is on a run of 3+ consecutive defeats.", { team: side === "home" ? fixture.home : fixture.away })}
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-2 [&>section]:min-w-0">
        <section>
          <h3 className="mb-2 text-sm font-semibold">{t("Probabilities")}</h3>
          {fixture.oddsMissing && (
            <p className="mb-2 text-sm text-warn">
              {t("The coupon printed no odds for this match, so these are placeholder chances for an even game, not market prices. Use Find market odds in Import to fill them in.")}
            </p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="meta text-left">
                <th className="py-1 font-medium">{t("Outcome")}</th>
                <th className="py-1 text-right font-medium">{t("Odds")}</th>
                <th className="py-1 text-right font-medium">{t("Market")}</th>
                <th className="py-1 text-right font-medium">{t("Form model")}</th>
              </tr>
            </thead>
            <tbody>
              {outs.map(([o, label]) => (
                <tr key={o} className="border-t border-line">
                  <td className="py-1.5">
                    <span className="num text-ink-3">{o}</span> {label}
                  </td>
                  <td className="num py-1.5 text-right">{fixture.oddsMissing ? "—" : (o === "1" ? fixture.odds.home : o === "X" ? fixture.odds.draw : fixture.odds.away).toFixed(2)}</td>
                  <td className="num py-1.5 text-right">{(p[o] * 100).toFixed(1)}%</td>
                  <td className={`num py-1.5 text-right ${m[o] - p[o] > 0.02 ? "text-good" : m[o] - p[o] < -0.02 ? "text-bad" : ""}`}>{(m[o] * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3 className="mb-2 mt-5 text-sm font-semibold">{t("Form")}</h3>
          {!formIsReal(fixture) ? (
            <p className="text-sm text-ink-2">{t("The source supplied no recent results for these teams, so form isn't shown or used in the probabilities.")}</p>
          ) : ([["home", fixture.home, fixture.homeForm], ["away", fixture.away, fixture.awayForm]] as const).map(([k, name, form]) => {
            const s = currentStreak(form);
            return (
              <div key={k} className="flex items-center justify-between border-t border-line py-1.5 text-sm">
                <span>{name}</span>
                <span className="flex items-center gap-3">
                  <span className="num tracking-[0.15em]">{form.join("")}</span>
                  <FormSparkline form={form} width={72} height={20} />
                  <span className="meta num w-20 text-right">
                    {s ? `${s.result}${s.length}` : "—"} · {t("{n} ppg", { n: formPoints(form).toFixed(1) })}
                  </span>
                </span>
              </div>
            );
          })}
          {fixture.formModelled && formIsReal(fixture) && <p className="meta mt-1">{t("Sample coupon: form is illustrative, modelled from market strength.")}</p>}

          <h3 className="mb-2 mt-5 text-sm font-semibold">{t("Head-to-head margins")}</h3>
          {h2hIsReal(fixture) ? (
            <H2HChart margins={fixture.h2h} home={fixture.home} away={fixture.away} width={380} />
          ) : (
            <p className="text-sm text-ink-2">{t("No head-to-head results from the source.")}</p>
          )}
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold">{t("Tactical radar")}</h3>
          <div className="flex justify-center">
            <RadarChart axes={tacticalProfile(fixture)} size={280} />
          </div>
          <p className="meta text-center">
            <span style={{ color: C.home }}>■</span> {fixture.home}
            <span className="sep" />
            <span style={{ color: C.away }}>■</span> {fixture.away}
          </p>
          <h3 className="mb-2 mt-5 text-sm font-semibold">{t("Odds drift")}</h3>
          <DriftChart fixture={fixture} />
        </section>
      </div>
      {onNote && (
        <section className="mt-5">
          <label htmlFor="leg-note" className="mb-1 block text-sm font-semibold">
            {t("Your notes")}
          </label>
          <textarea
            id="leg-note"
            className="input h-20 w-full py-2"
            maxLength={500}
            placeholder={t("Team news, injuries, a tip from a friend… Saved on this device with the coupon.")}
            value={note}
            onChange={(e) => onNote(e.target.value)}
          />
        </section>
      )}
      <section className="mt-5" aria-labelledby="why-picks">
        <h3 id="why-picks" className="mb-2 text-sm font-semibold">
          {t("Why each strategy picks what it does")}
        </h3>
        <ul className="divide-y divide-line rounded-md border border-line text-sm">
          {(Object.keys(STRATEGIES) as StrategyId[]).map((s) => {
            const r = explainPick(s, fixture);
            const label = r.pick === "X" ? t("Draw") : r.pick === "1" ? fixture.home : fixture.away;
            const vars = Object.fromEntries(Object.entries(r.vars).map(([k, v]) => [k, v === "X" ? t("the draw") : v]));
            return (
              <li key={s} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-baseline sm:gap-3">
                <span className="w-32 shrink-0 font-medium">{t(STRATEGIES[s].label)}</span>
                <span className="w-40 shrink-0">
                  <span className="num mr-1.5 text-ink-3">{r.pick}</span>
                  {label}
                  {picks.includes(r.pick) && <span className="meta ml-1.5 text-accent-ink">{t("on your slip")}</span>}
                </span>
                <span className="text-ink-2">{t(r.reason, vars)}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </Modal>
  );
}
