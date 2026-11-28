import { useMemo, useState } from "react";
import { buildLedger, checkLimit, slipStake } from "../../domain/bankroll";
import { exportBackup, loadBankroll, restoreBackup } from "../../lib/storage";
import { download } from "../../lib/api";
import type { Slip, StrategyRun } from "../../domain/types";
import { RULES } from "../../domain/jackpot";
import { STRATEGIES } from "../../domain/strategies";
import { kes } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { Segmented } from "../ui/Segmented";

const when = (iso: string) => new Date(iso).toLocaleString("en-KE", { dateStyle: "short", timeStyle: "short" });
const oneIn = (p: number) => (p > 0 ? `1 in ${Math.round(1 / p).toLocaleString()}` : "—");

export function SlipsModal({
  open,
  onClose,
  slips,
  currentCouponId,
  onRestore,
  onDelete,
  syncLabel,
  runs = [],
  onReapply,
  onPlace,
  onRestored,
}: {
  open: boolean;
  onClose: () => void;
  slips: Slip[];
  currentCouponId: string;
  onRestore: (s: Slip) => void;
  onDelete: (id: string) => void;
  syncLabel: string;
  /** Strategy runs for the active jackpot, newest first. */
  runs?: StrategyRun[];
  onReapply?: (r: StrategyRun) => void;
  /** Mark a slip as bought on SportPesa (counted in Bankroll), or undo that. */
  onPlace?: (s: Slip, placed: boolean) => void;
  /** Called after a backup was merged into this device, with a summary for the user. */
  onRestored?: (summary: string) => void;
}) {
  const [tab, setTab] = useState<"slips" | "history" | "backup">("slips");
  const [backupNote, setBackupNote] = useState<{ text: string; ok: boolean } | null>(null);
  /** Slip waiting for a second click because placing it goes over the monthly limit. */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const ledger = useMemo(() => buildLedger(slips, {}), [slips]);
  const limit = loadBankroll().monthlyLimit;
  return (
    <Modal open={open} onClose={onClose} title={tab === "slips" ? "Saved slips" : tab === "history" ? "Strategy history" : "Backup and restore"} subtitle={syncLabel}>
      <div className="mb-3">
        <Segmented
          label="Slips or history"
          value={tab}
          onChange={setTab}
          options={[
            { value: "slips", label: `Slips (${slips.length})` },
            { value: "history", label: `History (${runs.length})` },
            { value: "backup", label: "Backup" },
          ]}
        />
      </div>

      {tab === "slips" &&
        (slips.length === 0 ? (
          <p className="text-sm text-ink-3">No saved slips yet. Use Save in the slip panel.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {slips.map((s) => {
              const lines = Object.values(s.selections).reduce((a, p) => a * p.length, 1);
              const sameCoupon = s.couponId === currentCouponId;
              return (
                <li key={s.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.name}</p>
                    <p className="meta">
                      {RULES[s.kind].shortName}
                      <span className="sep" />
                      {s.strategy === "custom" ? "Custom" : (STRATEGIES[s.strategy]?.label ?? s.strategy)}
                      <span className="sep" />
                      <span className="num">{lines}</span> line{lines === 1 ? "" : "s"}
                      <span className="sep" />
                      <span className="num">{when(s.updatedAt)}</span>
                      {!sameCoupon && (
                        <>
                          <span className="sep" />
                          Different coupon
                        </>
                      )}
                      {s.placedAt && (
                        <>
                          <span className="sep" />
                          <span className="text-good">Placed · {kes(s.stake ?? slipStake(s))}</span>
                        </>
                      )}
                    </p>
                    {confirmId === s.id && (
                      <p className="mt-1 text-sm text-bad" role="alert">
                        {(() => {
                          const c = checkLimit(ledger, limit, slipStake(s));
                          return `This ${kes(slipStake(s))} stake takes you past your ${kes(c.limit ?? 0)} monthly limit (${kes(c.remaining ?? 0)} left). Click again to record it anyway.`;
                        })()}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1 sm:justify-end">
                    {onPlace && (
                      <button
                        className={`btn h-7 ${s.placedAt ? "btn-ghost" : ""}`}
                        aria-pressed={Boolean(s.placedAt)}
                        onClick={() => {
                          if (s.placedAt) return onPlace(s, false);
                          if (confirmId !== s.id && checkLimit(ledger, limit, slipStake(s)).exceeds) return setConfirmId(s.id);
                          setConfirmId(null);
                          onPlace(s, true);
                        }}
                        title="Record that you bought this slip on SportPesa, so Bankroll counts its stake and winnings"
                      >
                        {s.placedAt ? "Unmark placed" : confirmId === s.id ? "Place anyway" : "Mark placed"}
                      </button>
                    )}
                    <button className="btn h-7" disabled={!sameCoupon} onClick={() => (onRestore(s), onClose())} title={sameCoupon ? undefined : "This slip belongs to another coupon"}>
                      Restore
                    </button>
                    <button className="btn btn-ghost h-7 text-bad" onClick={() => onDelete(s.id)} aria-label={`Delete ${s.name}`}>
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}

      {tab === "history" &&
        (runs.length === 0 ? (
          <p className="text-sm text-ink-3">No strategy runs yet. Each Generate is recorded here.</p>
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
            <thead>
              <tr>
                <th>When</th>
                <th>Strategy</th>
                <th className="text-right">Doubles</th>
                <th className="text-right">Lines</th>
                <th className="text-right">Stake</th>
                <th className="text-right">Win chance</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const same = r.couponId === currentCouponId;
                return (
                  <tr key={r.id}>
                    <td>
                      <span className="num">{when(r.at)}</span>
                      {!same && <span className="meta block">{r.couponTitle}</span>}
                    </td>
                    <td>{STRATEGIES[r.strategy]?.label ?? r.strategy}</td>
                    <td className="num text-right">{r.doubles}</td>
                    <td className="num text-right">{r.lines}</td>
                    <td className="num text-right">{kes(r.cost)}</td>
                    <td className="num text-right">{oneIn(r.probability)}</td>
                    <td className="text-right">
                      <button
                        className="btn h-7"
                        disabled={!same || !onReapply}
                        title={same ? "Generate this strategy again on the current coupon" : "Ran on a different coupon"}
                        onClick={() => (onReapply?.(r), onClose())}
                      >
                        Re-apply
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        ))}
      {tab === "backup" && (
        <div className="space-y-4 text-sm">
          <p className="text-ink-2">
            Your saved slips, strategy history, settled and past rounds, spending limit and prize pools are kept in this browser. Download a
            backup to keep them safe or move them to another phone or computer. Restoring merges: nothing on this device is deleted, and
            the most recently updated copy of each slip or round wins.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-primary"
              onClick={() => {
                const b = exportBackup();
                download(`sportspredicta-backup-${b.exportedAt.slice(0, 10)}.json`, JSON.stringify(b, null, 2), "application/json");
                setBackupNote({
                  text: `Downloaded ${b.slips.length} slip${b.slips.length === 1 ? "" : "s"}, ${Object.keys(b.rounds).length} round${Object.keys(b.rounds).length === 1 ? "" : "s"} and ${b.runs.length} strategy run${b.runs.length === 1 ? "" : "s"}.`,
                  ok: true,
                });
              }}
            >
              Download backup
            </button>
            <label className="btn cursor-pointer">
              Restore from file
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                aria-label="Restore from file"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const r = restoreBackup(JSON.parse(await file.text()));
                    const parts = [
                      `${r.slips} slip${r.slips === 1 ? "" : "s"}`,
                      `${r.rounds} round${r.rounds === 1 ? "" : "s"}`,
                      `${r.runs} strategy run${r.runs === 1 ? "" : "s"}`,
                    ];
                    const text = `Restored ${parts.join(", ")}${r.settings ? ", plus settings" : ""} to this device.`;
                    setBackupNote({ text, ok: true });
                    onRestored?.(text);
                  } catch (err) {
                    setBackupNote({ text: err instanceof SyntaxError ? "That file isn't valid JSON." : (err as Error).message, ok: false });
                  }
                }}
              />
            </label>
          </div>
          {backupNote && (
            <p className={backupNote.ok ? "text-good" : "text-bad"} role="status">
              {backupNote.text}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
