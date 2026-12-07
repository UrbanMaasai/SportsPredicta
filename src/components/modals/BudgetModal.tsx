import { useMemo, useState } from "react";
import type { Fixture, Selections, StrategyId } from "../../domain/types";
import type { JackpotRules } from "../../domain/jackpot";
import { optimizeBudget } from "../../domain/optimizer";
import { buildStrategy, lockedPicks, STRATEGIES } from "../../domain/strategies";
import { kes } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { Segmented } from "../ui/Segmented";
import { useT } from "../../i18n";

export function BudgetModal({
  open,
  onClose,
  fixtures,
  rules,
  onApply,
  excluded = [],
  locked = [],
  current = {},
}: {
  open: boolean;
  onClose: () => void;
  fixtures: Fixture[];
  rules: JackpotRules;
  onApply: (sel: Selections) => void;
  /** Legs excluded for sub-jackpot play: kept single and left out of the probability. */
  excluded?: string[];
  /** Locked legs keep their current picks (from `current`); the optimiser works around them. */
  locked?: string[];
  current?: Selections;
}) {
  const tr = useT();
  const [budget, setBudget] = useState(rules.stake * 16);
  const [base, setBase] = useState<StrategyId>("balanced");
  const result = useMemo(
    () => {
      const keep = lockedPicks(current, locked);
      return optimizeBudget(fixtures, buildStrategy(base, fixtures, 0, keep), rules, budget, excluded, Object.keys(keep));
    },
    [fixtures, rules, budget, base, excluded, locked, current],
  );
  const byId = Object.fromEntries(fixtures.map((f) => [f.id, f]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr("Smart budget optimiser")}
      subtitle={tr("Chooses which legs to double (or triple) to maximise the chance the slip lands without exceeding your budget.")}
      footer={
        <>
          <button className="btn" onClick={onClose}>{tr("Cancel")}</button>
          <button className="btn btn-primary" disabled={!result} onClick={() => result && (onApply(result.selections), onClose())}>
            {tr("Apply to slip")}
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm">
          <span className="meta block">{tr("Budget (KES)")}</span>
          <input
            type="number"
            className="input num mt-1 w-36"
            min={rules.stake}
            step={rules.stake}
            value={budget}
            onChange={(e) => setBudget(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>
        <div>
          <span className="meta mb-1 block">{tr("Base picks")}</span>
          <Segmented
            label={tr("Base strategy")}
            value={base}
            onChange={setBase}
            options={(Object.keys(STRATEGIES) as StrategyId[]).map((k) => ({ value: k, label: tr(STRATEGIES[k].label) }))}
          />
        </div>
      </div>

      {!result ? (
        <p className="mt-4 text-sm text-bad">{tr("Budget must cover at least one line ({amount}).", { amount: kes(rules.stake) })}</p>
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
            {[
              [tr("Lines"), result.lines.toLocaleString()],
              [tr("Cost"), kes(result.cost)],
              [tr("Unspent"), kes(result.leftover)],
              [tr("Probability lift"), `${result.lift.toFixed(2)}×`],
            ].map(([k, v]) => (
              <div key={k} className="bg-surface px-4 py-3">
                <dt className="meta">{k}</dt>
                <dd className="num mt-0.5 font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="meta mt-3">
            {tr("Capped at {doubles} doubles and {lines} lines", { doubles: rules.maxDoubles, lines: rules.maxLines })}
            <span className="sep" />
            {tr("Leverage comes from covering the least predictable legs first.")}
            {locked.length > 0 && (
              <>
                <span className="sep" />
                {tr(locked.length === 1 ? "{n} locked leg kept as it is" : "{n} locked legs kept as they are", { n: locked.length })}
              </>
            )}
            {excluded.length > 0 && (
              <>
                <span className="sep" />
                {tr(excluded.length === 1 ? "Targeting {hit}/{legs}: the {n} excluded leg stays single" : "Targeting {hit}/{legs}: the {n} excluded legs stay single", {
                  hit: rules.legs - excluded.length,
                  legs: rules.legs,
                  n: excluded.length,
                })}
              </>
            )}
          </p>
          <ul className="mt-3 divide-y divide-line rounded-md border border-line text-sm">
            {[...result.triples.map((id) => [tr("Triple"), id]), ...result.doubles.map((id) => [tr("Double"), id])].map(([t, id]) => (
              <li key={id} className="flex justify-between px-3 py-2">
                <span>
                  <span className="num text-ink-3">{byId[id].leg}</span> {byId[id].home} <span className="text-ink-3">v</span> {byId[id].away}
                </span>
                <span className="num text-ink-2">
                  {t} · {result.selections[id].join("")}
                </span>
              </li>
            ))}
            {result.doubles.length + result.triples.length === 0 && <li className="px-3 py-2 text-ink-3">{tr("Budget only covers a single line.")}</li>}
          </ul>
        </>
      )}
    </Modal>
  );
}
