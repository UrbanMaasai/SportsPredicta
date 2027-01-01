import { useMemo, useState } from "react";
import { useBreak } from "../../lib/breaks";
import { buildLedger, checkLimit, shareOf, slipStake, splitSummary } from "../../domain/bankroll";
import { exportBackup, loadBankroll, restoreBackup } from "../../lib/storage";
import { copyText, download } from "../../lib/api";
import type { Slip, StrategyRun } from "../../domain/types";
import { RULES } from "../../domain/jackpot";
import { whatsAppUrl } from "../../domain/export";
import { STRATEGIES } from "../../domain/strategies";
import { kes } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { Segmented } from "../ui/Segmented";
import { getLang, plural, translate, translateMessage, useT } from "../../i18n";

const when = (iso: string) => new Date(iso).toLocaleString(getLang() === "sw" ? "sw-KE" : "en-KE", { dateStyle: "short", timeStyle: "short" });
const oneIn = (p: number) => (p > 0 ? translate("1 in {n}", { n: Math.round(1 / p).toLocaleString() }) : "—");

export function SlipsModal({
  open,
  onClose,
  slips,
  currentCouponId,
  onRestore,
  onDelete,
  onUndoDelete,
  syncLabel,
  runs = [],
  onReapply,
  onPlace,
  onRestored,
  onShare,
}: {
  open: boolean;
  onClose: () => void;
  slips: Slip[];
  currentCouponId: string;
  onRestore: (s: Slip) => void;
  onDelete: (id: string) => void;
  /** Put a just-deleted slip back (Undo). */
  onUndoDelete?: (s: Slip) => void;
  syncLabel: string;
  /** Strategy runs for the active jackpot, newest first. */
  runs?: StrategyRun[];
  onReapply?: (r: StrategyRun) => void;
  /** Mark a slip as bought on SportPesa (counted in Bankroll), or undo that. */
  onPlace?: (s: Slip, placed: boolean) => void;
  /** Group play: record how the ticket was split, or `null` to clear the split. */
  onShare?: (s: Slip, shares: { total: number; mine: number } | null) => void;
  /** Called after a backup was merged into this device, with a summary for the user. */
  onRestored?: (summary: string) => void;
}) {
  const tr = useT();
  const [tab, setTab] = useState<"slips" | "history" | "backup">("slips");
  const [backupNote, setBackupNote] = useState<{ text: string; ok: boolean } | null>(null);
  /** Slip waiting for a second click because placing it goes over the monthly limit. */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const ledger = useMemo(() => buildLedger(slips, {}), [slips]);
  const limit = loadBankroll().monthlyLimit;
  /** Your part of a slip's stake (group play splits the ticket). */
  const myStake = (s: Slip) => slipStake(s) * shareOf(s);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ total: "2", mine: "1" });
  const [splitError, setSplitError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  /** The slip just deleted, offered back with Undo (a placed slip also leaves Bankroll when deleted). */
  const [deleted, setDeleted] = useState<Slip | null>(null);
  /** During a break, slips can't be marked as placed (unmarking still works). */
  const onBreak = useBreak();
  return (
    <Modal open={open} onClose={onClose} title={tr(tab === "slips" ? "Saved slips" : tab === "history" ? "Strategy history" : "Backup and restore")} subtitle={syncLabel}>
      <div className="mb-3">
        <Segmented
          label={tr("Slips or history")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "slips", label: tr("Slips ({n})", { n: slips.length }) },
            { value: "history", label: tr("History ({n})", { n: runs.length }) },
            { value: "backup", label: tr("Backup") },
          ]}
        />
      </div>

      {tab === "slips" && deleted && onUndoDelete && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-md bg-sunken px-3 py-2 text-sm" role="status">
          <span>{tr("Deleted “{name}”.", { name: deleted.name })}</span>
          <button className="btn h-7" onClick={() => (onUndoDelete(deleted), setDeleted(null))}>
            {tr("Undo")}
          </button>
        </div>
      )}
      {tab === "slips" &&
        (slips.length === 0 ? (
          <p className="text-sm text-ink-3">{tr("No saved slips yet. Use Save in the slip panel.")}</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {slips.map((s) => {
              const lines = s.lines?.length ?? Object.values(s.selections).reduce((a, p) => a * p.length, 1);
              const sameCoupon = s.couponId === currentCouponId;
              return (
                <li key={s.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.name}</p>
                    <p className="meta">
                      {RULES[s.kind].shortName}
                      <span className="sep" />
                      {s.strategy === "custom" ? tr("Custom") : STRATEGIES[s.strategy] ? tr(STRATEGIES[s.strategy].label) : s.strategy}
                      <span className="sep" />
                      {plural(lines, "{n} line", "{n} lines")}
                      {s.lines && (
                        <>
                          <span className="sep" />
                          <span className="whitespace-nowrap text-accent-ink">{tr("Reduced system")}</span>
                        </>
                      )}
                      <span className="sep" />
                      <span className="num">{when(s.updatedAt)}</span>
                      {!sameCoupon && (
                        <>
                          <span className="sep" />
                          {tr("Different coupon")}
                        </>
                      )}
                      {s.placedAt && (
                        <>
                          <span className="sep" />
                          <span className="text-good">{tr("Placed · {amount}", { amount: kes(s.stake ?? slipStake(s)) })}</span>
                        </>
                      )}
                      {shareOf(s) < 1 && s.shares && (
                        <>
                          <span className="sep" />
                          <span>
                            {tr("Your share {mine}/{total} · {amount}", { mine: s.shares.mine, total: s.shares.total, amount: kes(myStake(s)) })}
                          </span>
                        </>
                      )}
                    </p>
                    {splitId === s.id && onShare && (
                      <form
                        className="mt-2 flex flex-wrap items-end gap-2"
                        aria-label={tr("Split {name}", { name: s.name })}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const total = Number(draft.total);
                          const mine = Number(draft.mine);
                          if (!Number.isInteger(total) || !Number.isInteger(mine) || total < 1 || total > 100 || mine < 1 || mine > total) {
                            return setSplitError(tr("Use whole numbers: total shares from 1 to 100, and yours from 1 to the total."));
                          }
                          onShare(s, total <= 1 ? null : { total, mine });
                          setSplitId(null);
                          setSplitError(null);
                        }}
                      >
                        <label className="text-xs text-ink-2">
                          <span className="block">{tr("Shares in total")}</span>
                          <input type="number" min={1} max={100} inputMode="numeric" className="input num h-8 w-20" value={draft.total} onChange={(e) => setDraft((d) => ({ ...d, total: e.target.value }))} />
                        </label>
                        <label className="text-xs text-ink-2">
                          <span className="block">{tr("Yours")}</span>
                          <input type="number" min={1} max={100} inputMode="numeric" className="input num h-8 w-20" value={draft.mine} onChange={(e) => setDraft((d) => ({ ...d, mine: e.target.value }))} />
                        </label>
                        <button className="btn btn-primary h-8" type="submit">
                          {tr("Save split")}
                        </button>
                        {s.shares && (
                          <button className="btn btn-ghost h-8" type="button" onClick={() => (onShare(s, null), setSplitId(null))}>
                            {tr("Not shared")}
                          </button>
                        )}
                        <p className="meta w-full">
                          {(() => {
                            const t = Number(draft.total);
                            const m = Number(draft.mine);
                            return t >= 1 && m >= 1 && m <= t
                              ? `${tr("Each share costs {amount}.", { amount: kes(slipStake(s) / t) })} ${plural(m, "Bankroll counts your {n} share: {amount}.", "Bankroll counts your {n} shares: {amount}.", { amount: kes((slipStake(s) * m) / t) })}`
                              : "";
                          })()}
                        </p>
                        {splitError && (
                          <p className="w-full text-sm text-bad" role="alert">
                            {splitError}
                          </p>
                        )}
                      </form>
                    )}
                    {confirmId === s.id && (
                      <p className="mt-1 text-sm text-bad" role="alert">
                        {(() => {
                          const c = checkLimit(ledger, limit, myStake(s));
                          return tr("This {stake} stake takes you past your {limit} monthly limit ({left} left). Click again to record it anyway.", {
                            stake: kes(myStake(s)),
                            limit: kes(c.limit ?? 0),
                            left: kes(c.remaining ?? 0),
                          });
                        })()}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1 sm:justify-end">
                    {onPlace && (
                      <button
                        className={`btn h-7 ${s.placedAt ? "btn-ghost" : ""}`}
                        aria-pressed={Boolean(s.placedAt)}
                        disabled={!s.placedAt && Boolean(onBreak)}
                        onClick={() => {
                          if (s.placedAt) return onPlace(s, false);
                          if (confirmId !== s.id && checkLimit(ledger, limit, myStake(s)).exceeds) return setConfirmId(s.id);
                          setConfirmId(null);
                          onPlace(s, true);
                        }}
                        title={tr("Record that you bought this slip on SportPesa, so Bankroll counts its stake and winnings")}
                      >
                        {tr(s.placedAt ? "Unmark placed" : confirmId === s.id ? "Place anyway" : "Mark placed")}
                      </button>
                    )}
                    {onShare && (
                      <button
                        className="btn btn-ghost h-7"
                        aria-expanded={splitId === s.id}
                        onClick={() => {
                          setSplitError(null);
                          setDraft({ total: String(s.shares?.total ?? 2), mine: String(s.shares?.mine ?? 1) });
                          setSplitId(splitId === s.id ? null : s.id);
                        }}
                        title={tr("Group play: record how many shares this ticket was split into")}
                      >
                        {tr("Split")}
                      </button>
                    )}
                    {s.shares && shareOf(s) < 1 && (
                      <button
                        className="btn btn-ghost h-7"
                        onClick={async () => {
                          if (await copyText(splitSummary(s, s.stake ?? slipStake(s)))) {
                            setCopiedId(s.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }
                        }}
                        title={tr("Copy what each person pays, to send to your group")}
                      >
                        {tr(copiedId === s.id ? "Copied" : "Copy split")}
                      </button>
                    )}
                    {s.shares && shareOf(s) < 1 && (
                      <a
                        className="btn btn-ghost h-7"
                        href={whatsAppUrl(splitSummary(s, s.stake ?? slipStake(s)))}
                        target="_blank"
                        rel="noreferrer"
                        title={tr("Send what each person pays to your WhatsApp group")}
                      >
                        WhatsApp
                      </a>
                    )}
                    <button className="btn h-7" disabled={!sameCoupon} onClick={() => (onRestore(s), onClose())} title={sameCoupon ? undefined : tr("This slip belongs to another coupon")}>
                      {tr("Restore")}
                    </button>
                    <button className="btn btn-ghost h-7 text-bad" onClick={() => (onDelete(s.id), setDeleted(s))} aria-label={tr("Delete {name}", { name: s.name })}>
                      {tr("Delete")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}

      {tab === "history" &&
        (runs.length === 0 ? (
          <p className="text-sm text-ink-3">{tr("No strategy runs yet. Each Generate is recorded here.")}</p>
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
            <thead>
              <tr>
                <th>{tr("When")}</th>
                <th>{tr("Strategy")}</th>
                <th className="text-right">{tr("Doubles")}</th>
                <th className="text-right">{tr("Lines")}</th>
                <th className="text-right">{tr("Stake")}</th>
                <th className="text-right">{tr("Win chance")}</th>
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
                    <td>{STRATEGIES[r.strategy] ? tr(STRATEGIES[r.strategy].label) : r.strategy}</td>
                    <td className="num text-right">{r.doubles}</td>
                    <td className="num text-right">{r.lines}</td>
                    <td className="num text-right">{kes(r.cost)}</td>
                    <td className="num text-right">{oneIn(r.probability)}</td>
                    <td className="text-right">
                      <button
                        className="btn h-7"
                        disabled={!same || !onReapply}
                        title={tr(same ? "Generate this strategy again on the current coupon" : "Ran on a different coupon")}
                        onClick={() => (onReapply?.(r), onClose())}
                      >
                        {tr("Re-apply")}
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
            {tr("Your saved slips, strategy history, settled and past rounds, spending limit and prize pools are kept in this browser. Download a backup to keep them safe or move them to another phone or computer. Restoring merges: nothing on this device is deleted, and the most recently updated copy of each slip or round wins.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-primary"
              onClick={() => {
                const b = exportBackup();
                download(`sportspredicta-backup-${b.exportedAt.slice(0, 10)}.json`, JSON.stringify(b, null, 2), "application/json");
                setBackupNote({
                  text: tr("Downloaded {slips}, {rounds} and {runs}.", {
                    slips: plural(b.slips.length, "{n} slip", "{n} slips"),
                    rounds: plural(Object.keys(b.rounds).length, "{n} round", "{n} rounds"),
                    runs: plural(b.runs.length, "{n} strategy run", "{n} strategy runs"),
                  }),
                  ok: true,
                });
              }}
            >
              {tr("Download backup")}
            </button>
            <label className="btn cursor-pointer">
              {tr("Restore from file")}
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                aria-label={tr("Restore from file")}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const r = restoreBackup(JSON.parse(await file.text()));
                    const vars = {
                      slips: plural(r.slips, "{n} slip", "{n} slips"),
                      rounds: plural(r.rounds, "{n} round", "{n} rounds"),
                      runs: plural(r.runs, "{n} strategy run", "{n} strategy runs"),
                    };
                    const text = r.settings
                      ? tr("Restored {slips}, {rounds}, {runs}, plus settings to this device.", vars)
                      : tr("Restored {slips}, {rounds}, {runs} to this device.", vars);
                    setBackupNote({ text, ok: true });
                    onRestored?.(text);
                  } catch (err) {
                    setBackupNote({ text: err instanceof SyntaxError ? tr("That file isn't valid JSON.") : translateMessage((err as Error).message), ok: false });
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
