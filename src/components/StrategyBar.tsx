import { useEffect, useState } from "react";
import type { StrategyId } from "../domain/types";
import type { JackpotRules } from "../domain/jackpot";
import { STRATEGIES } from "../domain/strategies";
import { Segmented } from "./ui/Segmented";
import type { ModalId } from "../hooks/useModals";
import { LockIcon } from "./ui/LockIcon";
import { useT } from "../i18n";

export function StrategyBar({
  rules,
  strategy,
  doubles,
  onApply,
  onTool,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  locked = 0,
  onUnlockAll,
}: {
  rules: JackpotRules;
  strategy: StrategyId | "custom";
  doubles: number;
  onApply: (s: StrategyId, d: number) => void;
  onTool: (id: ModalId) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Number of locked legs, and a way to unlock them all. */
  locked?: number;
  onUnlockAll?: () => void;
}) {
  const [s, setS] = useState<StrategyId>(strategy === "custom" ? "balanced" : strategy);
  const [d, setD] = useState(doubles);
  // Follow the slip when it changes from outside (undo/redo, re-apply from history, restoring a slip).
  // Hand-edited ("custom") slips keep whatever strategy is currently chosen here.
  useEffect(() => {
    if (strategy !== "custom") setS(strategy);
  }, [strategy]);
  useEffect(() => setD(doubles), [doubles]);
  const lines = 2 ** d;
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
        <Segmented
          label={t("Strategy")}
          value={s}
          onChange={setS}
          options={(Object.keys(STRATEGIES) as StrategyId[]).map((k) => ({ value: k, label: t(STRATEGIES[k].label) }))}
        />
        {/* Doubles, Generate and undo/redo stay on one row on phones from 360 px; narrower ones wrap undo/redo. */}
        <div className="flex items-center gap-2 max-[359px]:flex-wrap">
        <label className="flex items-center gap-2 text-sm text-ink-2">
          {t("Doubles")}
          <input
            type="number"
            className="input num w-14"
            min={0}
            max={rules.maxDoubles}
            value={d}
            onChange={(e) => setD(Math.max(0, Math.min(rules.maxDoubles, Number(e.target.value) || 0)))}
          />
          <span className="meta num hidden whitespace-nowrap sm:inline">
            {t(lines === 1 ? "{n} line" : "{n} lines", { n: lines })}
          </span>
        </label>
        <button className="btn btn-primary" onClick={() => onApply(s, d)}>
          {t("Generate")}
        </button>
        <span className="flex">
          <button className="btn btn-ghost px-2" onClick={onUndo} disabled={!canUndo} title={t("Undo (Ctrl/⌘+Z)")} aria-label={t("Undo")}>
            ↶
          </button>
          <button className="btn btn-ghost px-2" onClick={onRedo} disabled={!canRedo} title={t("Redo (Ctrl/⌘+Shift+Z)")} aria-label={t("Redo")}>
            ↷
          </button>
        </span>
        </div>
        {locked > 0 && (
          <span className="flex items-center gap-1.5 text-sm text-ink-2" role="status">
            <LockIcon locked className="text-accent-ink" />
            {t(locked === 1 ? "{n} leg locked" : "{n} legs locked", { n: locked })}
            {onUnlockAll && (
              <button className="btn btn-ghost h-7 px-2 text-xs" onClick={onUnlockAll}>
                {t("Unlock all")}
              </button>
            )}
          </span>
        )}
        <span className="meta hidden lg:inline">{t(STRATEGIES[s].blurb)}</span>
      </div>
      {/* One swipeable row of tools on phones; wraps normally on wider screens. */}
      <div className="-mx-1 flex max-w-full items-center gap-1 overflow-x-auto px-1 sm:flex-wrap [&>button]:shrink-0">
        <button className="btn btn-ghost" onClick={() => onTool("budget")}>{t("Budget")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("hedge")}>{t("Hedge")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("reduce")}>{t("Reduce")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("portfolio")}>{t("Portfolio")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("simulate")}>{t("Simulate")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("backtest")}>{t("Backtest")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("drift")}>{t("Odds drift")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("results")}>{t("Results")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("bankroll")}>{t("Bankroll")}</button>
        <button className="btn btn-ghost" onClick={() => onTool("reminders")}>{t("Reminders")}</button>
      </div>
    </div>
  );
}
