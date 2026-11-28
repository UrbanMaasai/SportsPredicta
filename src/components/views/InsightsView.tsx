import type { Fixture } from "../../domain/types";
import { impliedProbabilities, overround, predictability } from "../../domain/odds";
import { filterSlumps, formIsReal, momentum } from "../../domain/form";
import { TrendLine } from "../charts/TrendLine";
import { C } from "../charts/useD3";

export function InsightsView({ fixtures }: { fixtures: Fixture[] }) {
  // Odds-based statistics use only legs with real prices; placeholders for missing odds would skew them.
  const priced = fixtures.filter((f) => !f.oddsMissing);
  const unpriced = fixtures.length - priced.length;
  const pred = priced.map((f) => ({ x: f.leg, y: predictability(f.odds) * 100 }));
  const draw = priced.map((f) => ({ x: f.leg, y: impliedProbabilities(f.odds).X * 100 }));
  // Momentum only for legs whose form is real; invented form on imported coupons is left out.
  const withForm = fixtures.filter(formIsReal);
  const mom = withForm.map((f) => ({ x: f.leg, y: (momentum(f.homeForm) - momentum(f.awayForm)) * 50 }));
  const avgPred = pred.reduce((s, p) => s + p.y, 0) / (pred.length || 1);
  const avgMargin = priced.reduce((s, f) => s + overround(f.odds), 0) / (priced.length || 1);
  const leagues = Object.entries(
    fixtures.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.league]: (acc[f.league] ?? 0) + 1 }), {}),
  ).sort((a, b) => b[1] - a[1]);
  const modelled = withForm.some((f) => f.formModelled);
  const noForm = fixtures.length - withForm.length;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="panel lg:col-span-2">
        <div className="panel-h">Predictability trend by leg</div>
        <div className="p-4">
          <TrendLine
            label="Predictability and draw probability by leg"
            series={[
              { name: "Predictability", color: C.accent, values: pred },
              { name: "Draw %", color: C.draw, values: draw },
            ]}
            xFormat={(v) => (Number.isInteger(v) ? `L${v}` : "")}
            yFormat={(v) => `${Math.round(v)}`}
          />
          <p className="meta mt-2">
            <span style={{ color: C.accent }}>■</span> Predictability (0–100)
            <span className="sep" />
            <span style={{ color: C.draw }}>■</span> Margin-free draw probability %
            {unpriced > 0 && (
              <>
                <span className="sep" />
                <span className="text-warn">
                  {unpriced} leg{unpriced === 1 ? "" : "s"} without odds left out
                </span>
              </>
            )}
          </p>
        </div>
      </section>
      <section className="panel">
        <div className="panel-h">Coupon profile</div>
        <dl className="divide-y divide-line text-sm">
          {[
            ["Average predictability", priced.length ? avgPred.toFixed(1) : "—"],
            ["Average bookmaker margin", priced.length ? `${(avgMargin * 100).toFixed(1)}%` : "—"],
            ["Slump-warning matches", String(filterSlumps(fixtures).length)],
            ["Draw-zone legs (2.90–3.20)", priced.length ? String(priced.filter((f) => f.odds.draw >= 2.9 && f.odds.draw <= 3.2).length) : "—"],
            ...(unpriced ? [["Legs without odds", String(unpriced)]] : []),
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between px-4 py-2.5">
              <dt className="text-ink-2">{k}</dt>
              <dd className="num font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="border-t border-line px-4 py-3">
          <p className="meta mb-1.5">Leagues</p>
          <ul className="space-y-1 text-sm">
            {leagues.map(([l, n]) => (
              <li key={l} className="flex justify-between">
                <span className="text-ink-2">{l}</span>
                <span className="num">{n}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="panel lg:col-span-3">
        <div className="panel-h">Momentum differential (home − away)</div>
        <div className="p-4">
          {mom.length === 0 ? (
            <p className="text-sm text-ink-2">The source supplied no recent results for these teams, so there is no form to compare.</p>
          ) : (
            <TrendLine
              label="Momentum differential by leg"
              series={[{ name: "Momentum", color: C.away, values: mom }]}
              yDomain={[-100, 100]}
              xFormat={(v) => (Number.isInteger(v) ? `L${v}` : "")}
              yFormat={(v) => `${Math.round(v)}`}
              height={150}
            />
          )}
          <p className="meta mt-2">
            Positive favours the home side's recent form.
            {modelled && (
              <>
                <span className="sep" />
                Sample coupon: form is illustrative, modelled from market strength.
              </>
            )}
            {noForm > 0 && mom.length > 0 && (
              <>
                <span className="sep" />
                <span className="text-warn">
                  {noForm} leg{noForm === 1 ? "" : "s"} without form data left out
                </span>
              </>
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
