import { useMemo, useState } from "react";
import type { Slip } from "../../domain/types";
import { RULES } from "../../domain/jackpot";
import { buildLedger, byMonth, checkLimit, ledgerCsv, monthKey, season, summarize } from "../../domain/bankroll";
import { STRATEGIES } from "../../domain/strategies";
import { TrendLine } from "../charts/TrendLine";
import { C } from "../charts/useD3";
import { download, kes } from "../../lib/api";
import { loadBankroll, loadRounds, saveBankroll } from "../../lib/storage";
import { Modal } from "../ui/Modal";
import { BREAK_DAYS, startBreak, useBreak } from "../../lib/breaks";
import { BreakNotice } from "../ui/BreakNotice";
import { getLang, useT } from "../../i18n";

const locale = () => (getLang() === "sw" ? "sw-KE" : "en-KE");
const monthLabel = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(locale(), { month: "long", year: "numeric" });
};
const when = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });
const signed = (n: number) => (n > 0 ? `+${kes(n)}` : n < 0 ? `−${kes(-n)}` : kes(0));

/** Stakes and winnings for slips you marked as placed, with an optional monthly spending limit. */
export function BankrollModal({
  open,
  onClose,
  slips,
  onUnplace,
  now = Date.now(),
}: {
  open: boolean;
  onClose: () => void;
  slips: Slip[];
  onUnplace: (s: Slip) => void;
  now?: number;
}) {
  const t = useT();
  const [settings, setSettings] = useState(loadBankroll);
  const [draft, setDraft] = useState(settings.monthlyLimit ? String(settings.monthlyLimit) : "");
  const ledger = useMemo(() => {
    const rounds = Object.fromEntries(
      Object.entries(loadRounds()).map(([id, r]) => [id, { fixtures: r.coupon.fixtures, results: r.results, payouts: r.payouts }]),
    );
    return buildLedger(slips, rounds);
  }, [slips]);
  const months = useMemo(() => byMonth(ledger), [ledger]);
  const total = summarize(ledger);
  const limit = checkLimit(ledger, settings.monthlyLimit, 0, now);
  const thisMonth = months.find((m) => m.month === monthKey(now))?.summary ?? summarize([]);
  const usedShare = limit.limit ? Math.min(1, limit.spent / limit.limit) : 0;
  const so = useMemo(() => season(ledger), [ledger]);
  const onBreak = useBreak();
  /** Days of the break waiting for the second, confirming click. */
  const [breakChoice, setBreakChoice] = useState<number | null>(null);
  const strategyName = (s: Slip["strategy"]) => (s === "custom" ? t("Custom") : STRATEGIES[s] ? t(STRATEGIES[s].label) : s);

  const applyLimit = () => {
    const n = Math.round(Number(draft));
    const next = { monthlyLimit: Number.isFinite(n) && n > 0 ? n : null };
    setSettings(next);
    saveBankroll(next);
    setDraft(next.monthlyLimit ? String(next.monthlyLimit) : "");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-3xl"
      title={t("Bankroll")}
      subtitle={t("What you staked and won on slips you marked as placed. Winnings count once a round is settled in Results with its prizes entered.")}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-line px-3 py-2">
          <p className="meta">{t("Staked this month")}</p>
          <p className="num text-lg font-semibold">{kes(thisMonth.staked)}</p>
        </div>
        <div className="rounded-md border border-line px-3 py-2">
          <p className="meta">{t("Won this month")}</p>
          <p className="num text-lg font-semibold">{kes(thisMonth.won)}</p>
        </div>
        <div className="rounded-md border border-line px-3 py-2">
          <p className="meta">{t("Net this month")}</p>
          <p className={`num text-lg font-semibold ${thisMonth.net > 0 ? "text-good" : thisMonth.net < 0 ? "text-bad" : ""}`}>{signed(thisMonth.net)}</p>
        </div>
      </div>

      <section className="mt-4">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            applyLimit();
          }}
        >
          <label className="text-sm text-ink-2">
            <span className="meta mb-1 block">{t("Monthly spending limit (KES)")}</span>
            <input
              type="number"
              min={0}
              step={50}
              inputMode="numeric"
              className="input num w-40"
              placeholder={t("No limit")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <button className="btn" type="submit">
            {t("Set limit")}
          </button>
          {settings.monthlyLimit && (
            <button className="btn btn-ghost" type="button" onClick={() => (setDraft(""), setSettings({ monthlyLimit: null }), saveBankroll({ monthlyLimit: null }))}>
              {t("Remove limit")}
            </button>
          )}
        </form>
        {limit.limit !== null && (
          <div className="mt-3">
            <div
              className="h-2 overflow-hidden rounded-full bg-line"
              role="meter"
              aria-label={t("Share of monthly limit used")}
              aria-valuemin={0}
              aria-valuemax={limit.limit}
              aria-valuenow={limit.spent}
            >
              <div className={`h-full ${limit.spent >= limit.limit ? "bg-bad" : usedShare >= 0.8 ? "bg-warn" : "bg-accent"}`} style={{ width: `${usedShare * 100}%` }} />
            </div>
            <p className={`mt-1 text-sm ${limit.spent >= limit.limit ? "text-bad" : usedShare >= 0.8 ? "text-warn" : "text-ink-2"}`} role="status">
              {limit.spent >= limit.limit
                ? limit.spent > limit.limit
                  ? t("You have reached your {limit} limit for {month} (over by {over}).", {
                      limit: kes(limit.limit),
                      month: monthLabel(monthKey(now)),
                      over: kes(limit.spent - limit.limit),
                    })
                  : t("You have reached your {limit} limit for {month}.", { limit: kes(limit.limit), month: monthLabel(monthKey(now)) })
                : t("{left} left of {limit} this month.", { left: kes(limit.remaining ?? 0), limit: kes(limit.limit) })}
            </p>
          </div>
        )}
      </section>

      <section className="mt-5">
        <h3 className="mb-2 text-sm font-semibold">{t("Placed slips")}</h3>
        {ledger.length === 0 ? (
          <p className="text-sm text-ink-3">
            {t("Nothing placed yet. After buying a slip on SportPesa, open Slips and choose Mark placed so its stake is counted here.")}
          </p>
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
            <thead>
              <tr>
                <th>{t("Slip")}</th>
                <th className="text-right">{t("Stake")}</th>
                <th className="text-right">{t("Won")}</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((e) => {
                const slip = slips.find((s) => s.id === e.slipId);
                return (
                  <tr key={e.slipId}>
                    <td>
                      <span className="font-medium">{e.name}</span>
                      <span className="meta block">
                        <span className="num whitespace-nowrap">{when(e.placedAt)}</span>
                        <span className="sep" />
                        {RULES[e.kind].shortName}
                        <span className="sep" />
                        {t(e.status === "settled" ? (e.payoutMissing ? "Settled · enter the prize in Results" : "Settled") : "Waiting for results")}
                        {e.share < 1 && (
                          <>
                            <span className="sep" />
                            {e.status === "settled" && e.ticketWon > 0
                              ? t("Your share of a {stake} ticket that won {won}", { stake: kes(e.ticketStake), won: kes(e.ticketWon) })
                              : t("Your share of a {stake} ticket", { stake: kes(e.ticketStake) })}
                          </>
                        )}
                      </span>
                      {slip && (
                        <button
                          className="text-xs font-medium text-accent-ink hover:underline"
                          onClick={() => onUnplace(slip)}
                          aria-label={t("Unmark {name} as placed", { name: e.name })}
                        >
                          {t("Unmark")}
                        </button>
                      )}
                    </td>
                    <td className="num whitespace-nowrap text-right">{kes(e.stake)}</td>
                    <td className={`num whitespace-nowrap text-right ${e.won > 0 ? "text-good" : "text-ink-3"}`}>{e.status === "settled" ? kes(e.won) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>

      {ledger.length > 0 && (
        <div className="mt-2 flex justify-end">
          <button
            className="btn h-7 text-xs"
            onClick={() => download(`sportspredicta-bankroll-${new Date(now).toISOString().slice(0, 10)}.csv`, ledgerCsv(ledger), "text/csv")}
          >
            {t("Download CSV")}
          </button>
        </div>
      )}

      {so.settled > 0 && (
        <section className="mt-5" aria-labelledby="season-h">
          <h3 id="season-h" className="mb-2 text-sm font-semibold">
            {t("Season so far")}
          </h3>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
            {[
              [t("Settled slips"), String(so.settled)],
              [t("Won a prize"), t("{n} of {total}", { n: so.prizes, total: so.settled })],
              [t("Best result"), so.bestCorrect ? `${so.bestCorrect.correct}/${so.bestCorrect.legs}` : "—"],
              [t("Biggest win"), so.bestWin ? kes(so.bestWin.won) : "—"],
            ].map(([k, v]) => (
              <div key={k} className="bg-surface px-4 py-3">
                <dt className="meta">{k}</dt>
                <dd className="num mt-0.5 font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {so.running.length > 1 && (
            <div className="mt-3">
              <p className="meta mb-1">{t("Running net after each settled slip")}</p>
              <TrendLine
                label={t("Running net after each settled slip")}
                series={[{ name: t("Net"), color: so.running[so.running.length - 1].net >= 0 ? C.good : C.bad, values: so.running.map((r, i) => ({ x: i + 1, y: r.net })) }]}
                xFormat={(v) => `#${v}`}
                yFormat={(v) => (Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}K` : String(v))}
                height={140}
              />
            </div>
          )}
          {so.byStrategy.length > 0 && (
            <div className="mt-3 min-w-0 max-w-full overflow-x-auto">
              <table className="sports-grid">
                <thead>
                  <tr>
                    <th>{t("Strategy")}</th>
                    <th className="hidden text-right sm:table-cell">{t("Slips")}</th>
                    <th className="text-right">{t("Won a prize")}</th>
                    <th className="hidden text-right sm:table-cell">{t("Avg correct")}</th>
                    <th className="text-right">{t("Net")}</th>
                  </tr>
                </thead>
                <tbody>
                  {so.byStrategy.map((r) => (
                    <tr key={r.strategy}>
                      <td>{strategyName(r.strategy)}</td>
                      <td className="num hidden text-right sm:table-cell">{r.settled}</td>
                      <td className="num text-right">
                        {r.prizes}
                        <span className="text-ink-3 sm:hidden">/{r.settled}</span>
                      </td>
                      <td className="num hidden text-right sm:table-cell">{r.avgCorrect.toFixed(1)}</td>
                      <td className={`num text-right ${r.net > 0 ? "text-good" : r.net < 0 ? "text-bad" : ""}`}>{signed(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {so.settled < 10 && <p className="meta mt-2">{t("With only a few settled slips these figures are mostly luck; they become useful over a season.")}</p>}
        </section>
      )}

      {months.length > 0 && (
        <section className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">{t("By month")}</h3>
          <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
            <thead>
              <tr>
                <th>{t("Month")}</th>
                <th className="text-right">{t("Slips")}</th>
                <th className="text-right">{t("Staked")}</th>
                <th className="text-right">{t("Won")}</th>
                <th className="text-right">{t("Net")}</th>
              </tr>
            </thead>
            <tbody>
              {months.map(({ month, summary }) => (
                <tr key={month}>
                  <td>{monthLabel(month)}</td>
                  <td className="num text-right">{summary.placed}</td>
                  <td className="num text-right">{kes(summary.staked)}</td>
                  <td className="num text-right">{kes(summary.won)}</td>
                  <td className={`num text-right ${summary.net > 0 ? "text-good" : summary.net < 0 ? "text-bad" : ""}`}>{signed(summary.net)}</td>
                </tr>
              ))}
              <tr>
                <td className="font-medium">{t("All time")}</td>
                <td className="num text-right">{total.placed}</td>
                <td className="num text-right">{kes(total.staked)}</td>
                <td className="num text-right">{kes(total.won)}</td>
                <td className={`num text-right font-medium ${total.net > 0 ? "text-good" : total.net < 0 ? "text-bad" : ""}`}>{signed(total.net)}</td>
              </tr>
            </tbody>
          </table></div>
          {total.pending > 0 && (
            <p className="meta mt-2">
              {t(total.pending === 1 ? "{n} slip is waiting for results; its winnings aren't counted yet." : "{n} slips are waiting for results; their winnings aren't counted yet.", { n: total.pending })}
            </p>
          )}
        </section>
      )}
      <section className="mt-5 rounded-md border border-line px-4 py-3" aria-labelledby="break-h">
        <h3 id="break-h" className="text-sm font-semibold">
          {t("Take a break")}
        </h3>
        {onBreak ? (
          <BreakNotice until={onBreak} className="mt-2" />
        ) : (
          <>
            <p className="meta mt-1">
              {t("Pause sending and placing slips for a while. You can still see coupons, results and your history. A break can't be ended early.")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={t("Break length")}>
              {BREAK_DAYS.map((d) => (
                <button key={d} className="btn" aria-pressed={breakChoice === d} onClick={() => setBreakChoice(d)}>
                  {d === 1 ? t("24 hours") : t("{n} days", { n: d })}
                </button>
              ))}
            </div>
            {breakChoice !== null && (
              <div className="mt-3 flex flex-wrap items-center gap-2" role="alert">
                <span className="text-sm">
                  {breakChoice === 1
                    ? t("Start a 24-hour break? It can't be undone until it ends.")
                    : t("Start a {n}-day break? It can't be undone until it ends.", { n: breakChoice })}
                </span>
                <button className="btn btn-primary h-7" onClick={() => (startBreak(breakChoice), setBreakChoice(null))}>
                  {t("Start break")}
                </button>
                <button className="btn btn-ghost h-7" onClick={() => setBreakChoice(null)}>
                  {t("Cancel")}
                </button>
              </div>
            )}
          </>
        )}
      </section>
      <p className="meta mt-5">
        {t("Set a limit you can afford to lose. If betting stops being fun, take a break — help is available from Kenya's BCLB responsible gambling resources.")}
      </p>
    </Modal>
  );
}
