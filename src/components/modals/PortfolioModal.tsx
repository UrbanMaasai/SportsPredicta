import { useMemo, useState } from "react";
import type { Coupon, Outcome, Selections, Slip } from "../../domain/types";
import { RULES } from "../../domain/jackpot";
import { MAX_PORTFOLIO_SLIPS, portfolioSummary, type PortfolioSlip } from "../../domain/portfolio";
import { kes } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { translate, useT } from "../../i18n";

const OUTS: Outcome[] = ["1", "X", "2"];
const oneIn = (p: number) => (p > 0 ? translate("1 in {n}", { n: Math.round(1 / p).toLocaleString() }) : "—");

export function PortfolioModal({
  open,
  onClose,
  coupon,
  currentSelections,
  slips,
}: {
  open: boolean;
  onClose: () => void;
  coupon: Coupon;
  currentSelections: Selections;
  slips: Slip[];
}) {
  const t = useT();
  const rules = RULES[coupon.kind];
  const candidates: PortfolioSlip[] = useMemo(
    () => [
      { key: "current", name: t("Current slip"), selections: currentSelections },
      // Reduced systems play only some lines, which the portfolio maths (whole slips) doesn't model; leave them out.
      ...slips.filter((s) => s.couponId === coupon.id && !s.lines).map((s) => ({ key: s.id, name: s.name, selections: s.selections })),
    ],
    [slips, coupon.id, currentSelections],
  );
  const [picked, setPicked] = useState<Set<string>>(() => new Set(candidates.slice(0, MAX_PORTFOLIO_SLIPS).map((c) => c.key)));
  const chosen = candidates.filter((c) => picked.has(c.key));
  const summary = useMemo(() => portfolioSummary(chosen, coupon.fixtures, rules), [chosen, coupon.fixtures, rules]);
  const gaps = summary.legs.filter((l) => l.uncovered.length > 0).sort((a, b) => a.coverage - b.coverage);

  const toggle = (key: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else if (next.size < MAX_PORTFOLIO_SLIPS) next.add(key);
      return next;
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-5xl"
      title={t("Slip portfolio")}
      subtitle={t("Combine slips on this coupon: total cost, the exact chance at least one lands, and which outcomes no slip covers.")}
    >
      {candidates.length < 2 && (
        <p className="mb-3 text-sm text-ink-2">{t("Save slips on this coupon (Save in the slip panel) to combine them with the current one.")}</p>
      )}
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
        <legend className="meta mb-1">{t("Slips in the portfolio (up to {n})", { n: MAX_PORTFOLIO_SLIPS })}</legend>
        {candidates.map((c) => (
          <label key={c.key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[--color-accent]" checked={picked.has(c.key)} onChange={() => toggle(c.key)} />
            {c.name}
          </label>
        ))}
      </fieldset>

      <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-5">
        {[
          [t("Slips"), String(summary.slips)],
          [t("Lines"), `${summary.totalLines.toLocaleString()}`],
          [t("Cost"), kes(summary.totalCost)],
          [t("Any slip lands"), oneIn(summary.probability)],
          [t("Best single slip"), oneIn(summary.bestSingle)],
        ].map(([k, v]) => (
          <div key={k} className="bg-surface px-4 py-3">
            <dt className="meta">{k}</dt>
            <dd className="num mt-0.5 font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="meta mt-2">
        {t("{n} distinct lines", { n: summary.distinctLines.toLocaleString() })}
        {summary.duplicateLines > 0 && (
          <>
            <span className="sep" />
            <span className="text-warn">
              {t(summary.duplicateLines === 1 ? "{n} duplicate line ({amount} paying for the same outcome twice)" : "{n} duplicate lines ({amount} paying for the same outcome twice)", {
                n: summary.duplicateLines.toLocaleString(),
                amount: kes(summary.duplicateLines * rules.stake),
              })}
            </span>
          </>
        )}
        <span className="sep" />
        {t("Probabilities use the form-adjusted model.")}
      </p>

      {gaps.length > 0 && summary.slips > 0 && (
        <p className="mt-3 text-sm text-ink-2">
          <span className="font-medium text-bad">
            {t(gaps.length === 1 ? "{n} leg with uncovered outcomes." : "{n} legs with uncovered outcomes.", { n: gaps.length })}
          </span>{" "}
          {t("The riskiest: {list}. If any of those happen, every slip loses.", {
            list: gaps
              .slice(0, 3)
              .map((l) => t("leg {n} ({picks})", { n: l.fixture.leg, picks: l.uncovered.join("/") }))
              .join(", "),
          })}
        </p>
      )}

      <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid mt-3">
        <thead>
          <tr>
            <th>#</th>
            <th>{t("Fixture")}</th>
            {OUTS.map((o) => (
              <th key={o} className="text-center">
                {o}
              </th>
            ))}
            <th className="text-right">{t("Covered")}</th>
          </tr>
        </thead>
        <tbody>
          {summary.legs.map((l) => (
            <tr key={l.fixture.id}>
              <td className="num text-ink-3">{l.fixture.leg}</td>
              <td>
                {l.fixture.home} <span className="text-ink-3">v</span> {l.fixture.away}
              </td>
              {OUTS.map((o) => {
                const n = l.counts[o];
                return (
                  <td key={o} className="text-center">
                    <span
                      className={`num inline-grid h-7 w-12 place-items-center rounded-md text-[12px] ${
                        n === 0 ? "bg-bad-soft text-bad" : n === summary.slips ? "bg-accent text-white" : "bg-accent-soft text-accent-ink"
                      }`}
                      title={n === 0 ? t("No slip covers this outcome") : t("{n} of {total} slips", { n, total: summary.slips })}
                    >
                      {n === 0 ? "—" : `${n}/${summary.slips}`}
                    </span>
                  </td>
                );
              })}
              <td className={`num text-right ${l.coverage < 0.6 ? "text-warn" : "text-ink-2"}`}>{Math.round(l.coverage * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="meta mt-2">
        {t("Covered = model probability that the leg’s result is in at least one slip. Multiplying these gives a ceiling of {odds}. The portfolio only reaches it if every combination is held.", {
          odds: oneIn(summary.ceiling),
        })}
      </p>
    </Modal>
  );
}
