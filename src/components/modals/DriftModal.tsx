import { useMemo, useState } from "react";
import type { Fixture } from "../../domain/types";
import { driftSeries, fixtureKey, summarizeDrift } from "../../domain/drift";
import { loadOddsHistory } from "../../lib/storage";
import { Modal } from "../ui/Modal";
import { TrendLine } from "../charts/TrendLine";
import { C } from "../charts/useD3";
import { useLang, useT } from "../../i18n";

export function DriftChart({ fixture }: { fixture: Fixture }) {
  const t = useT();
  if (fixture.oddsMissing) {
    return (
      <p className="text-sm text-ink-2">
        {t("No odds for this match yet, so there is no price movement to show. Once you add market odds (Import → Find market odds), each later import records how they move.")}
      </p>
    );
  }
  return <PricedDriftChart fixture={fixture} />;
}

function PricedDriftChart({ fixture }: { fixture: Fixture }) {
  const observed = useMemo(() => loadOddsHistory()[fixtureKey(fixture)]?.snapshots ?? [], [fixture]);
  const series = useMemo(() => driftSeries(fixture, observed), [fixture, observed]);
  const s = summarizeDrift(series);
  const t0 = new Date(series[0].at).getTime();
  const hours = (at: string) => (new Date(at).getTime() - t0) / 3_600_000;
  const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
  const t = useT();
  const lang = useLang();
  return (
    <div>
      <TrendLine
        label={t("Odds drift for {home} v {away}", { home: fixture.home, away: fixture.away })}
        series={[
          { name: "1", color: C.home, values: series.map((p) => ({ x: hours(p.at), y: p.odds.home, hollow: !p.observed })) },
          { name: "X", color: C.draw, values: series.map((p) => ({ x: hours(p.at), y: p.odds.draw, hollow: !p.observed })) },
          { name: "2", color: C.away, values: series.map((p) => ({ x: hours(p.at), y: p.odds.away, hollow: !p.observed })) },
        ]}
        xFormat={(v) => `${Math.round(v)}h`}
        yFormat={(v) => v.toFixed(2)}
        height={200}
      />
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="meta text-left">
            <th className="py-1 font-medium">{t("Outcome")}</th>
            <th className="py-1 text-right font-medium">{t("Opening")}</th>
            <th className="py-1 text-right font-medium">{t("Now")}</th>
            <th className="py-1 text-right font-medium">{t("Move")}</th>
          </tr>
        </thead>
        <tbody>
          {(["home", "draw", "away"] as const).map((k) => (
            <tr key={k} className="border-t border-line">
              <td className="py-1.5">
                <span style={{ color: k === "home" ? C.home : k === "draw" ? C.draw : C.away }}>■</span> {k === "home" ? `1 · ${fixture.home}` : k === "draw" ? `X · ${t("Draw")}` : `2 · ${fixture.away}`}
              </td>
              <td className="num py-1.5 text-right">{s.opening[k].toFixed(2)}</td>
              <td className="num py-1.5 text-right">{s.current[k].toFixed(2)}</td>
              <td className={`num py-1.5 text-right ${s.change[k] < 0 ? "text-good" : s.change[k] > 0 ? "text-bad" : ""}`}>{fmt(s.change[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="meta mt-2">
        ● {t("observed")}
        <span className="sep" />
        ○ {t("modelled")}
        <span className="sep" />
        {s.steamed
          ? s.steamed === "draw"
            ? t("Money is coming in on the draw.")
            : t("Money is coming in on {team}.", { team: s.steamed === "home" ? fixture.home : fixture.away })
          : t("No significant steam move.")}
        <span className="sep" />
        {observed.length > 1
          ? t("{n} observed prices since {when}; the path before the first is modelled.", {
              n: observed.length,
              when: new Date(observed[0].at).toLocaleString(lang === "sw" ? "sw-KE" : "en-KE", { dateStyle: "medium", timeStyle: "short" }),
            })
          : observed.length === 1
            ? t("One observed price so far — re-import the coupon later to record movement. Earlier path is modelled.")
            : t("Path is modelled; the final point is the current price. Imported coupons record real prices.")}
      </p>
    </div>
  );
}

export function DriftModal({ open, onClose, fixtures, initialId }: { open: boolean; onClose: () => void; fixtures: Fixture[]; initialId: string | null }) {
  const [id, setId] = useState(initialId ?? fixtures[0]?.id);
  const fixture = fixtures.find((f) => f.id === (id ?? initialId)) ?? fixtures[0];
  const t = useT();
  if (!fixture) return null;
  return (
    <Modal open={open} onClose={onClose} title={t("Odds drift tracker")} subtitle={t("Price movement from coupon publication to kickoff.")}>
      <select className="input mb-3 w-full" value={fixture.id} onChange={(e) => setId(e.target.value)} aria-label={t("Fixture")}>
        {fixtures.map((f) => (
          <option key={f.id} value={f.id}>
            {f.leg}. {f.home} v {f.away}
          </option>
        ))}
      </select>
      <DriftChart fixture={fixture} />
    </Modal>
  );
}
