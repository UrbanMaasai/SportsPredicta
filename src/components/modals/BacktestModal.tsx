import { useMemo, useState } from "react";
import type { JackpotKind, StrategyId } from "../../domain/types";
import { RULES } from "../../domain/jackpot";
import { chronological, parseArchive, runBacktest, simulatedArchive, type HistoricalRound } from "../../domain/backtest";
import { accuracyReport } from "../../domain/accuracy";
import { formIsReal } from "../../domain/form";
import { STRATEGIES } from "../../domain/strategies";
import { kes, pct } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { Segmented } from "../ui/Segmented";
import { deleteRound, loadRounds, saveSettledRound, type StoredRound } from "../../lib/storage";
import { isSettled, pastRoundFromText, toHistoricalRound } from "../../domain/results";
import { TrendLine } from "../charts/TrendLine";
import { C } from "../charts/useD3";
import { plural, translate, translateMessage, useLang, useT } from "../../i18n";

const COLORS = [C.accent, C.ink2, C.warn];

export function BacktestModal({ open, onClose, kind }: { open: boolean; onClose: () => void; kind: JackpotKind }) {
  const t = useT();
  const lang = useLang();
  const rules = RULES[kind];
  const [imported, setImported] = useState<HistoricalRound[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doubles, setDoubles] = useState(0);
  const [stored, setStored] = useState<Record<string, StoredRound>>(() => loadRounds());
  /** The round just deleted from "Manage my rounds", offered back with Undo. */
  const [deletedRound, setDeletedRound] = useState<StoredRound | null>(null);
  // Rounds you settled in Results or added below (all legs have a result).
  const mine = useMemo(
    () =>
      chronological(
        Object.values(stored)
          .filter((r) => r.coupon.kind === kind && isSettled(r.coupon, r.results))
          .map((r) => toHistoricalRound(r.coupon, r.results, r.payouts)),
      ),
    [stored, kind],
  );
  const [source, setSource] = useState<"simulated" | "mine">(mine.length > 0 ? "mine" : "simulated");
  const archive = useMemo(
    () => chronological((imported ?? (source === "mine" ? mine : simulatedArchive(kind))).filter((r) => r.kind === kind)),
    [imported, source, mine, kind],
  );
  const results = useMemo(
    () => (Object.keys(STRATEGIES) as StrategyId[]).map((s) => runBacktest(archive, s, doubles)),
    [archive, doubles],
  );
  const accuracy = useMemo(() => accuracyReport(archive), [archive]);
  const provenance = imported ? "verified" : source === "mine" ? "entered" : "simulated";

  const [adding, setAdding] = useState(false);
  const [pastDate, setPastDate] = useState("");
  const [pastCoupon, setPastCoupon] = useState("");
  const [pastResults, setPastResults] = useState("");
  const [pastError, setPastError] = useState<string | null>(null);
  const addPast = () => {
    try {
      if (!pastDate) throw new Error(translate("Choose the date the round was played."));
      const date = new Date(`${pastDate}T12:00:00Z`);
      if (date.getTime() > Date.now()) throw new Error(translate("That date is in the future. Settle upcoming rounds under Results."));
      const round = pastRoundFromText(kind, rules.legs, pastCoupon, pastResults, date);
      const missing = round.coupon.fixtures.length - Object.keys(round.results).length;
      if (missing > 0) throw new Error(plural(missing, "{n} fixture has no result. Give a result for every leg.", "{n} fixtures have no result. Give a result for every leg."));
      setStored(saveSettledRound(round.coupon, round.results));
      setImported(null);
      setSource("mine");
      setAdding(false);
      setPastCoupon("");
      setPastResults("");
      setPastError(null);
    } catch (e) {
      setPastError(translateMessage((e as Error).message));
    }
  };

  const modelBeatsMarket = accuracy.legs > 0 && accuracy.brier.model < accuracy.brier.market;
  // Without real form the model is the market (form is never invented into probabilities).
  const anyRealForm = archive.some((r) => r.fixtures.some((f) => !f.oddsMissing && formIsReal(f)));

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-4xl"
      title={t("Historical backtest")}
      subtitle={
        provenance === "verified"
          ? t("{n} imported rounds with verified results and payouts.", { n: archive.length })
          : provenance === "entered"
            ? plural(archive.length, "{n} round you settled or added. ROI uses the prizes you entered in Results.", "{n} rounds you settled or added. ROI uses the prizes you entered in Results.")
            : t("Using a simulated archive drawn from the market model. Settle real coupons in Results, add past rounds, or import verified results, for a real backtest.")
      }
    >
      <div className="flex flex-wrap items-center gap-4">
        {!imported && (
          <Segmented
            label={t("Archive")}
            value={source}
            onChange={setSource}
            options={[
              { value: "mine", label: t("My rounds ({n})", { n: mine.length }) },
              { value: "simulated", label: t("Simulated") },
            ]}
          />
        )}
        <label className="flex items-center gap-2 text-sm text-ink-2">
          {t("Doubles")}
          <input type="number" className="input num w-16" min={0} max={rules.maxDoubles} value={doubles} onChange={(e) => setDoubles(Math.max(0, Math.min(rules.maxDoubles, Number(e.target.value) || 0)))} />
        </label>
        <button className="btn" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
          {t("Add a past round")}
        </button>
        <label className="btn cursor-pointer">
          {t("Import verified results (JSON)")}
          <input
            type="file"
            accept="application/json"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                setImported(parseArchive(JSON.parse(await file.text())));
                setError(null);
              } catch (err) {
                setError(translateMessage((err as Error).message));
              }
            }}
          />
        </label>
        {imported && (
          <button className="btn btn-ghost" onClick={() => setImported(null)}>
            {t("Back to my rounds")}
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      {deletedRound && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-md bg-sunken px-3 py-2 text-sm" role="status">
          <span>{t("Deleted “{name}”.", { name: deletedRound.coupon.title })}</span>
          <button
            className="btn h-7"
            onClick={() => {
              setStored(saveSettledRound(deletedRound.coupon, deletedRound.results, deletedRound.payouts));
              setDeletedRound(null);
            }}
          >
            {t("Undo")}
          </button>
        </div>
      )}

      {adding && (
        <section className="mt-4 rounded-md border border-line p-3" aria-label={t("Add a past round")}>
          <p className="mb-2 text-sm text-ink-2">
            {t("Paste a past {name} coupon and its results. It is saved on this device and counts under My rounds and in the accuracy report.", { name: rules.name })}
          </p>
          <div className="grid gap-3 md:grid-cols-[1fr_1fr]">
            <label className="block">
              <span className="meta mb-1 block">{t("Fixtures, one per line (odds optional, as 1 X 2)")}</span>
              <textarea
                className="input h-40 w-full py-2 text-[13px]"
                placeholder={"Arsenal vs Chelsea 1.85 3.60 4.20\nInter vs Roma 1.70 3.80 4.90\n…"}
                value={pastCoupon}
                onChange={(e) => setPastCoupon(e.target.value)}
              />
            </label>
            <div className="space-y-3">
              <label className="block">
                <span className="meta mb-1 block">{t("Date played")}</span>
                <input type="date" className="input num" value={pastDate} onChange={(e) => setPastDate(e.target.value)} />
              </label>
              <label className="block">
                <span className="meta mb-1 block">{t("Results: a code in coupon order, or score lines")}</span>
                <textarea
                  className="input num h-24 w-full py-2 text-[13px]"
                  placeholder={`1X21X21X21X21X21X\n— ${t("or")} —\nArsenal 2-1 Chelsea`}
                  value={pastResults}
                  onChange={(e) => setPastResults(e.target.value)}
                />
              </label>
            </div>
          </div>
          {pastError && (
            <p className="mt-2 text-sm text-bad" role="alert">
              {pastError}
            </p>
          )}
          <div className="mt-2 flex gap-2">
            <button className="btn btn-primary" onClick={addPast} disabled={!pastCoupon.trim() || !pastResults.trim()}>
              {t("Save round")}
            </button>
            <button className="btn btn-ghost" onClick={() => setAdding(false)}>
              {t("Cancel")}
            </button>
          </div>
        </section>
      )}

      {archive.length === 0 ? (
        <p className="mt-4 text-sm text-ink-3">{t("No {name} rounds in the archive.", { name: rules.name })}</p>
      ) : (
        <>
          <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid mt-4">
            <thead>
              <tr>
                <th>{t("Strategy")}</th>
                <th className="text-right">{t("Hit rate")}</th>
                <th className="text-right">{t("Avg correct")}</th>
                <th className="text-right">{t("Best")}</th>
                <th className="text-right">{t("Tier hits")}</th>
                <th className="text-right">{t("Staked")}</th>
                <th className="text-right">{t("Returned")}</th>
                <th className="text-right">ROI</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.strategy}>
                  <td className="font-medium">{t(STRATEGIES[r.strategy].label)}</td>
                  <td className="num text-right">{pct(r.hitRate)}</td>
                  <td className="num text-right">{r.avgCorrect.toFixed(1)}</td>
                  <td className="num text-right">
                    {r.bestCorrect}/{rules.legs}
                  </td>
                  <td className="num text-right">{Object.values(r.tierHits).reduce((a, b) => a + b, 0)}</td>
                  <td className="num text-right">{kes(r.totalCost)}</td>
                  <td className="num text-right">{kes(r.totalPayout)}</td>
                  <td className={`num text-right ${r.roi >= 0 ? "text-good" : "text-bad"}`}>{pct(r.roi, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {archive.length > 1 && (
            <div className="mt-4">
              <p className="meta mb-1">{t("Correct picks per round, oldest first")}</p>
              <TrendLine
                label={t("Correct picks per round by strategy")}
                series={results.map((r, i) => ({
                  name: t(STRATEGIES[r.strategy].label),
                  color: COLORS[i],
                  values: r.rounds.map((x, j) => ({ x: j + 1, y: x.correct })),
                }))}
                yDomain={[0, rules.legs]}
                xFormat={(v) => `R${v}`}
                height={160}
              />
              <p className="meta mt-1">
                {results.map((r, i) => (
                  <span key={r.strategy} className={i ? "sep" : undefined}>
                    <span style={{ color: COLORS[i] }}>■</span> {t(STRATEGIES[r.strategy].label)}
                  </span>
                ))}
              </p>
            </div>
          )}

          <section className="mt-5" aria-label={t("Prediction accuracy")}>
            <h3 className="text-sm font-semibold">{t("How accurate were the probabilities?")}</h3>
            {accuracy.legs === 0 ? (
              <p className="mt-1 text-sm text-ink-3">
                {t("None of these rounds have odds, so there are no probabilities to score.")}
                {accuracy.skippedNoOdds > 0 && ` ${t("Add odds to the fixtures to measure accuracy.")}`}
              </p>
            ) : (
              <>
                <p className="meta mt-1">
                  {plural(accuracy.rounds, "{legs} settled legs across {n} round", "{legs} settled legs across {n} rounds", { legs: accuracy.legs })}
                  {accuracy.skippedNoOdds > 0 && (
                    <>
                      <span className="sep" />
                      {t("{n} legs without odds left out", { n: accuracy.skippedNoOdds })}
                    </>
                  )}
                  {provenance === "simulated" && (
                    <>
                      <span className="sep" />
                      {t("Simulated results are drawn from the market prices, so the market scores well by construction")}
                    </>
                  )}
                </p>
                <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid mt-2">
                  <thead>
                    <tr>
                      <th>{t("Probabilities from")}</th>
                      <th className="text-right">{t("Top pick won")}</th>
                      <th className="text-right">{t("Brier score")}</th>
                      <th className="text-right">{t("Log loss")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="font-medium">{t("Model (market + form)")}</td>
                      <td className="num text-right">{pct(accuracy.modelTopHitRate)}</td>
                      <td className="num text-right">{accuracy.brier.model.toFixed(3)}</td>
                      <td className="num text-right">{accuracy.logLoss.model.toFixed(3)}</td>
                    </tr>
                    <tr>
                      <td>{t("Market prices only")}</td>
                      <td className="num text-right">{pct(accuracy.favouriteHitRate)}</td>
                      <td className="num text-right">{accuracy.brier.market.toFixed(3)}</td>
                      <td className="num text-right">{accuracy.logLoss.market.toFixed(3)}</td>
                    </tr>
                    <tr>
                      <td className="text-ink-2">{t("Guessing (⅓ each)")}</td>
                      <td className="num text-right text-ink-3">33.3%</td>
                      <td className="num text-right text-ink-3">{accuracy.brier.uniform.toFixed(3)}</td>
                      <td className="num text-right text-ink-3">{accuracy.logLoss.uniform.toFixed(3)}</td>
                    </tr>
                  </tbody>
                </table></div>
                <p className="meta mt-1">
                  {t("Lower Brier score and log loss are better.")}{" "}
                  {t(
                    !anyRealForm
                      ? "These rounds have no real form data, so the model equals market prices here."
                      : modelBeatsMarket
                        ? "The form adjustment improved on the market here."
                        : "The form adjustment did not beat the market here.",
                  )}
                  {accuracy.legs < 100 && ` ${t("With fewer than 100 legs, differences are mostly noise.")}`}
                </p>

                <p className="meta mb-1 mt-4">{t("Calibration: when the model said…, it happened…")}</p>
                <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
                  <thead>
                    <tr>
                      <th>{t("Model said")}</th>
                      <th className="text-right">{t("Predictions")}</th>
                      <th className="text-right">{t("Average")}</th>
                      <th className="text-right">{t("Happened")}</th>
                      <th className="w-1/3">
                        <span className="sr-only">{t("Comparison")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {accuracy.buckets.map((b) => (
                      <tr key={b.from}>
                        <td className="num">
                          {Math.round(b.from * 100)}–{Math.round(b.to * 100)}%
                        </td>
                        <td className="num text-right">{b.count}</td>
                        <td className="num text-right">{pct(b.predicted, 0)}</td>
                        <td className={`num text-right ${b.count >= 20 && Math.abs(b.actual - b.predicted) > 0.1 ? "text-warn" : ""}`}>{pct(b.actual, 0)}</td>
                        <td aria-hidden="true">
                          <div className="relative h-2 rounded-full bg-sunken">
                            <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${b.actual * 100}%` }} />
                            <div className="absolute -inset-y-0.5 w-0.5 bg-ink" style={{ left: `${b.predicted * 100}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
                <p className="meta mt-1">{t("The bar shows how often it happened; the tick marks what the model predicted. Well calibrated means they line up.")}</p>
              </>
            )}
          </section>

          {provenance === "entered" && (
            <details className="mt-5">
              <summary className="cursor-pointer text-sm font-semibold">{t("Manage my rounds")}</summary>
              <ul className="mt-2 divide-y divide-line rounded-md border border-line">
                {[...mine].reverse().map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      {stored[r.id]?.coupon.title ?? r.id}
                      <span className="meta ml-2 num">{new Date(r.date).toLocaleDateString(lang === "sw" ? "sw-KE" : "en-KE")}</span>
                    </span>
                    <button
                      className="btn btn-ghost h-7 text-bad"
                      onClick={() => {
                        setDeletedRound(stored[r.id] ?? null);
                        setStored(deleteRound(r.id));
                      }}
                      aria-label={t("Delete {name}", { name: stored[r.id]?.coupon.title ?? r.id })}
                    >
                      {t("Delete")}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Modal>
  );
}
