import { useT } from "../../i18n";
import type { Fixture, Selections } from "../../domain/types";
import { consensus, CONSENSUS_MODELS } from "../../domain/strategies";

export function ConsensusView({ fixtures, onUse }: { fixtures: Fixture[]; onUse: (sel: Selections) => void }) {
  const rows = consensus(fixtures);
  const models = Object.keys(CONSENSUS_MODELS);
  const tiers = { Unanimous: 0, Strong: 0, Split: 0 };
  // With no odds every model reads the same placeholder prices, so their "agreement" means nothing.
  rows.forEach((r) => !r.fixture.oddsMissing && tiers[r.tier]++);
  const unpriced = rows.filter((r) => r.fixture.oddsMissing).length;
  const t = useT();
  return (
    <section className="panel">
      <div className="panel-h">
        <span>{t("Multi-model consensus")}</span>
        <button
          className="btn h-7"
          onClick={() => onUse(Object.fromEntries(rows.map((r) => [r.fixture.id, [r.pick]])))}
        >
          {t("Use consensus picks")}
        </button>
      </div>
      <p className="meta px-4 pt-3">
        {t("{n} unanimous", { n: tiers.Unanimous })}
        <span className="sep" />
        {t("{n} strong", { n: tiers.Strong })}
        <span className="sep" />
        {t("{n} split", { n: tiers.Split })}
        {unpriced > 0 && (
          <>
            <span className="sep" />
            <span className="text-warn">
              {t("{n} without odds", { n: unpriced })}
            </span>
          </>
        )}
        <span className="sep" />
        {t("Models:")} {models.map((m) => t(m)).join(", ")}
      </p>
      <div className="overflow-x-auto p-2">
        <table className="sports-grid">
          <thead>
            <tr>
              <th>#</th>
              <th>{t("Fixture")}</th>
              {models.map((m) => (
                <th key={m} className="text-center">
                  {t(m)}
                </th>
              ))}
              <th className="text-center">{t("Pick")}</th>
              <th>{t("Agreement")}</th>
              <th className="text-right">{t("Confidence")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.fixture.id}>
                <td className="num text-ink-3">{r.fixture.leg}</td>
                <td className="font-medium">
                  {r.fixture.home} <span className="text-ink-3">v</span> {r.fixture.away}
                </td>
                {models.map((m) => (
                  <td key={m} className={`num text-center ${r.votes[m] === r.pick ? "text-ink" : "text-ink-3"}`}>
                    {r.votes[m]}
                  </td>
                ))}
                <td className="num text-center font-semibold text-accent-ink">{r.pick}</td>
                {r.fixture.oddsMissing ? (
                  <td colSpan={2} className="text-sm text-warn">
                    {t("No odds: models can't be compared")}
                  </td>
                ) : (
                  <>
                <td className={r.tier === "Unanimous" ? "text-good" : r.tier === "Strong" ? "text-ink-2" : "text-warn"}>{t(r.tier)}</td>
                <td className="text-right">
                  <div className="inline-flex items-center gap-2">
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-sunken">
                      <div className="h-full bg-accent" style={{ width: `${Math.round(r.confidence * 100)}%` }} />
                    </div>
                    <span className="num w-8 text-xs">{Math.round(r.confidence * 100)}</span>
                  </div>
                </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
