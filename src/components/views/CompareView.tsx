import { useT } from "../../i18n";
import type { Fixture, Outcome, Selections } from "../../domain/types";
import { compareStrategies } from "../../domain/strategies";
import { formatOdds, oddsFor, predictability } from "../../domain/odds";
import { sortOutcomes } from "../../domain/jackpot";

const OUTS: Outcome[] = ["1", "X", "2"];

export function CompareView({
  fixtures,
  maxDoubles,
  onApplyHedges,
  excluded = [],
}: {
  fixtures: Fixture[];
  maxDoubles: number;
  onApplyHedges: (sel: Selections) => void;
  excluded?: string[];
}) {
  const t = useT();
  const rows = compareStrategies(fixtures);
  const agree = rows.filter((r) => r.agree).length;
  // A leg excluded for a sub-jackpot doesn't have to be right, so hedging it would only double the cost.
  const hedges = rows.filter((r) => r.hedge && !excluded.includes(r.fixture.id));

  const applyHedges = () => {
    // When disagreements exceed the double-chance cap, hedge the least predictable legs first.
    const hedged = new Set(
      [...hedges].sort((a, b) => predictability(a.fixture.odds) - predictability(b.fixture.odds)).slice(0, maxDoubles).map((r) => r.fixture.id),
    );
    const sel: Selections = {};
    for (const r of rows) sel[r.fixture.id] = hedged.has(r.fixture.id) ? sortOutcomes(r.hedge!) : [r.conservative];
    onApplyHedges(sel);
  };

  return (
    <section className="panel">
      <div className="panel-h">
        <span>{t("Conservative vs Bold")}</span>
        <button className="btn h-7" onClick={applyHedges} disabled={hedges.length === 0}>
          {t(hedges.length === 1 ? "Hedge {n} disagreement" : "Hedge {n} disagreements", { n: Math.min(hedges.length, maxDoubles) })}
        </button>
      </div>
      <p className="meta px-4 pt-3">
        {t("{n} of {total} legs agree", { n: agree, total: rows.length })}
        <span className="sep" />
        {t("{n} hedging opportunities", { n: hedges.length })}
        <span className="sep" />
        {t("Disagreements are candidates for a double chance.")}
      </p>
      <div className="overflow-x-auto p-2">
        <table className="sports-grid">
          <thead>
            <tr>
              <th>#</th>
              <th>{t("Fixture")}</th>
              {OUTS.map((o) => (
                <th key={o} className="text-center">
                  {o}
                </th>
              ))}
              <th>{t("Verdict")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.fixture.id}>
                <td className="num text-ink-3">{r.fixture.leg}</td>
                <td className="font-medium">
                  {r.fixture.home} <span className="text-ink-3">v</span> {r.fixture.away}
                  {r.fixture.oddsMissing && <span className="meta block font-normal text-warn">{t("No odds: picks treat it as evenly matched")}</span>}
                </td>
                {OUTS.map((o) => {
                  const c = r.conservative === o;
                  const b = r.bold === o;
                  return (
                    <td key={o} className="text-center">
                      <div
                        className={`num mx-auto grid h-8 w-16 place-items-center rounded-md text-[13px] ${
                          c && b ? "bg-accent text-white" : c ? "bg-accent-soft text-accent-ink" : b ? "bg-warn-soft text-warn" : "text-ink-3"
                        }`}
                        title={c && b ? t("Both strategies") : c ? t("Conservative") : b ? t("Bold") : undefined}
                      >
                        {r.fixture.oddsMissing ? <span className="text-[11px]">{o}</span> : formatOdds(oddsFor(r.fixture.odds, o))}
                      </div>
                    </td>
                  );
                })}
                <td className="text-sm">
                  {r.agree ? (
                    <span className="text-ink-2">{t("Agree on {pick}", { pick: r.conservative })}</span>
                  ) : (
                    <span className="text-warn">{t("Hedge {picks}", { picks: r.hedge!.join("") })}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="meta border-t border-line px-4 py-2">
        <span className="text-accent-ink">■</span> {t("Conservative")}
        <span className="sep" />
        <span className="text-warn">■</span> {t("Bold")}
        <span className="sep" />
        {t("Solid fill: both agree")}
      </p>
    </section>
  );
}
