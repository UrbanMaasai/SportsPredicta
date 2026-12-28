import { useMemo, useState } from "react";
import type { Coupon, JackpotKind, Outcome, Selections, Slip } from "../../domain/types";
import { RULES } from "../../domain/jackpot";
import { gradeSlip, isSettled, parseResults, type Results } from "../../domain/results";
import { slipWinnings } from "../../domain/bankroll";
import { resultRecap, whatsAppUrl } from "../../domain/export";
import { kes } from "../../lib/api";
import { fetchRoundResults } from "../../lib/automation";
import { loadRounds, saveRoundResults, type StoredRound } from "../../lib/storage";
import { Modal } from "../ui/Modal";
import { plural, translate, translateMessage, useT } from "../../i18n";

const OUTS: Outcome[] = ["1", "X", "2"];

interface GradedRow {
  key: string;
  name: string;
  selections: Selections;
  /** Reduced system: the lines played. */
  lines?: string[];
}

export function ResultsModal({
  open,
  onClose,
  kind,
  current,
  currentSelections,
  slips,
  initialCouponId,
  now = Date.now(),
}: {
  open: boolean;
  onClose: () => void;
  kind: JackpotKind;
  current: Coupon;
  currentSelections: Selections;
  slips: Slip[];
  /** Round to open on (e.g. one the "results due" reminder pointed at). */
  initialCouponId?: string;
  /** Clock for deciding which fixtures have kicked off (injectable for tests). */
  now?: number;
}) {
  const tr = useT();
  const rules = RULES[kind];
  const [rounds, setRounds] = useState<Record<string, StoredRound>>(() => loadRounds());
  const options = useMemo(
    () =>
      Object.values(rounds)
        .filter((r) => r.coupon.kind === kind)
        .sort((a, b) => (b.coupon.fixtures[0]?.kickoff ?? "").localeCompare(a.coupon.fixtures[0]?.kickoff ?? "")),
    [rounds, kind],
  );
  const [couponId, setCouponId] = useState<string | null>(() =>
    initialCouponId && rounds[initialCouponId] ? initialCouponId : rounds[current.id] ? current.id : (options[0]?.coupon.id ?? null),
  );
  const round = couponId ? rounds[couponId] : undefined;
  const [paste, setPaste] = useState("");
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [notStarted, setNotStarted] = useState(0);
  /** Results are accepted once a match has kicked off — or when its time is unknown (placeholder slot). */
  const started = (f: { kickoff: string; kickoffEstimated?: boolean }) =>
    Boolean(f.kickoffEstimated) || new Date(f.kickoff).getTime() <= now;
  const [fetching, setFetching] = useState(false);
  const [fetchNote, setFetchNote] = useState<{ text: string; tone: "ok" | "warn" | "bad"; sources?: { title: string; uri: string }[] } | null>(null);

  /** Look up full-time scores and published payouts; fills only legs you haven't entered yourself. */
  const fetchResults = async () => {
    if (!round) return;
    setFetching(true);
    setFetchNote(null);
    try {
      const got = await fetchRoundResults(round, now);
      setRounds(got.rounds);
      const n = got.filled;
      const p = got.payoutsFilled;
      setFetchNote({
        text:
          n + p === 0
            ? translate("No new full-time results or payouts found yet.")
            : `${
                p
                  ? translate("Filled {results} and {payouts}.", {
                      results: plural(n, "{n} result", "{n} results"),
                      payouts: plural(p, "{n} payout", "{n} payouts"),
                    })
                  : translate("Filled {results}.", { results: plural(n, "{n} result", "{n} results") })
              } ${translate("Check them against the official SportPesa results before relying on them.")}`,
        tone: n + p === 0 ? "warn" : "ok",
        sources: got.sources,
      });
    } catch (e) {
      setFetchNote({ text: translateMessage((e as Error).message), tone: "bad" });
    } finally {
      setFetching(false);
    }
  };

  /**
   * Apply an edit to the round as it is saved now, not as this dialog last saw it, so results an automatic lookup
   * saved in the meantime aren't erased by an unrelated edit.
   */
  const update = (edit: (cur: { results: Results; payouts: Record<number, number> }) => { results: Results; payouts: Record<number, number> }) => {
    if (!round) return;
    const cur = loadRounds()[round.coupon.id] ?? round;
    const next = edit({ results: cur.results, payouts: cur.payouts });
    setRounds(saveRoundResults(round.coupon.id, next.results, next.payouts));
  };

  const rows: GradedRow[] = useMemo(() => {
    if (!round) return [];
    const list: GradedRow[] = slips
      .filter((s) => s.couponId === round.coupon.id)
      .map((s) => ({ key: s.id, name: s.name, selections: s.selections, lines: s.lines }));
    if (round.coupon.id === current.id) list.unshift({ key: "current", name: translate("Current slip"), selections: currentSelections });
    return list;
  }, [round, slips, current.id, currentSelections]);

  const tiers = [rules.legs, ...rules.subTiers].sort((a, b) => b - a);

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-5xl"
      title={tr("Results & settlement")}
      subtitle={tr("Enter the official full-time results to grade your slips. Settled rounds feed the backtester.")}
    >
      {options.length === 0 || !round ? (
        <p className="text-sm text-ink-2">
          {tr("No real {name} coupons yet. Load one with Import (or open a shared slip link) and it will be kept here so you can settle it after the matches.", { name: rules.name })}
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <select className="input min-w-64" value={round.coupon.id} onChange={(e) => setCouponId(e.target.value)} aria-label={tr("Coupon")}>
              {options.map((r) => (
                <option key={r.coupon.id} value={r.coupon.id}>
                  {r.coupon.title}
                  {r.coupon.id === current.id ? ` (${tr("current")})` : ""}
                  {isSettled(r.coupon, r.results) ? ` · ${tr("settled")}` : ""}
                </option>
              ))}
            </select>
            <p className="meta">
              {tr("{n}/{total} results entered", { n: Object.keys(round.results).length, total: round.coupon.fixtures.length })}
            </p>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{tr("Fixture")}</th>
                  <th className="text-right">{tr("Result")}</th>
                </tr>
              </thead>
              <tbody>
                {round.coupon.fixtures.map((f) => (
                  <tr key={f.id} title={started(f) ? undefined : tr("Not kicked off yet")}>
                    <td className="num text-ink-3">{f.leg}</td>
                    <td>
                      {f.home} <span className="text-ink-3">v</span> {f.away}
                      {!started(f) && <span className="meta ml-2">{tr("not started")}</span>}
                    </td>
                    <td className="text-right">
                      <div className="seg" role="group" aria-label={tr("Result for leg {n}", { n: f.leg })}>
                        {OUTS.map((o) => (
                          <button
                            key={o}
                            type="button"
                            aria-pressed={round.results[f.id] === o}
                            disabled={!started(f)}
                            onClick={() =>
                              update((cur) => {
                                const next = { ...cur.results };
                                if (next[f.id] === o) delete next[f.id];
                                else next[f.id] = o;
                                return { results: next, payouts: cur.payouts };
                              })
                            }
                          >
                            <span className="num">{o}</span>
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>

            <div className="space-y-4">
              <div>
                <button
                  className="btn btn-primary w-full"
                  disabled={fetching || !round.coupon.fixtures.some((f) => started(f) && !round.results[f.id])}
                  onClick={fetchResults}
                  title={tr("Search for full-time scores and published payouts (needs the server's Gemini key)")}
                >
                  {tr(fetching ? "Searching…" : "Fetch results")}
                </button>
                {fetchNote && (
                  <p className={`mt-2 text-sm ${fetchNote.tone === "ok" ? "text-good" : fetchNote.tone === "warn" ? "text-warn" : "text-bad"}`} role="status">
                    {fetchNote.text}
                    {fetchNote.sources && fetchNote.sources.length > 0 && (
                      <span className="meta block">
                        {tr("Sources:")}{" "}
                        {fetchNote.sources.slice(0, 3).map((x, i) => (
                          <span key={x.uri} className={i ? "sep" : undefined}>
                            <a className="underline" href={x.uri} target="_blank" rel="noreferrer">
                              {x.title}
                            </a>
                          </span>
                        ))}
                      </span>
                    )}
                  </p>
                )}
              </div>
              <div>
                <label className="meta mb-1 block" htmlFor="results-paste">
                  {tr("Paste results")}
                </label>
                <textarea
                  id="results-paste"
                  className="input num h-28 w-full py-2 text-[13px]"
                  placeholder={`1X21X21X21X21X21X\n— ${tr("or")} —\nArsenal 2-1 Chelsea\nInter 0-0 Roma`}
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                />
                <button
                  className="btn mt-2"
                  disabled={!paste.trim()}
                  onClick={() => {
                    const parsed = parseResults(paste, round.coupon.fixtures);
                    // Results only count for fixtures that have actually kicked off.
                    const playable = Object.fromEntries(
                      Object.entries(parsed.results).filter(([id]) => started(round.coupon.fixtures.find((f) => f.id === id)!)),
                    );
                    update((cur) => ({ results: { ...cur.results, ...playable }, payouts: cur.payouts }));
                    setUnmatched(parsed.unmatched);
                    setNotStarted(Object.keys(parsed.results).length - Object.keys(playable).length);
                  }}
                >
                  {tr("Apply")}
                </button>
                {notStarted > 0 && (
                  <p className="mt-2 text-sm text-warn">
                    {plural(notStarted, "Skipped {n} result for fixtures that haven’t kicked off yet.", "Skipped {n} results for fixtures that haven’t kicked off yet.")}
                  </p>
                )}
                {unmatched.length > 0 && (
                  <p className="mt-2 text-sm text-warn">
                    {tr("Couldn’t match: {list}", { list: unmatched.slice(0, 3).join(" · ") })}
                    {unmatched.length > 3 ? ` ${tr("+{n} more", { n: unmatched.length - 3 })}` : ""}
                  </p>
                )}
              </div>

              <div>
                <p className="meta mb-1">{tr("Prize per winning line (for backtest ROI)")}</p>
                <div className="space-y-1.5">
                  {tiers.map((t) => (
                    <label key={t} className="flex items-center justify-between gap-2 text-sm">
                      <span className="num">
                        {t}/{rules.legs}
                      </span>
                      <input
                        type="number"
                        min={0}
                        className="input num h-7 w-36 text-right"
                        value={round.payouts[t] ?? ""}
                        placeholder="KES"
                        onChange={(e) => {
                          const value = Math.max(0, Number(e.target.value) || 0);
                          update((cur) => ({ results: cur.results, payouts: { ...cur.payouts, [t]: value } }));
                        }}
                        aria-label={tr("Prize per line for {n} correct", { n: t })}
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <section>
            <h3 className="mb-2 text-sm font-semibold">{tr("Slips on this coupon")}</h3>
            {rows.length === 0 ? (
              <p className="text-sm text-ink-3">{tr("No saved slips for this coupon.")}</p>
            ) : (
              <div className="min-w-0 max-w-full overflow-x-auto"><table className="sports-grid">
                <thead>
                  <tr>
                    <th>{tr("Slip")}</th>
                    <th className="text-right">{tr("Correct")}</th>
                    <th className="text-right">{tr("Best tier")}</th>
                    {tiers.map((t) => (
                      <th key={t} className="text-right">
                        {tr("Lines ≥{n}", { n: t })}
                      </th>
                    ))}
                    <th className="text-right">{tr("Won")}</th>
                    <th>
                      <span className="sr-only">{tr("Share")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const g = gradeSlip(r.selections, round.coupon.fixtures, round.results, rules, r.lines);
                    const won = slipWinnings(r.selections, round.coupon.fixtures, round.results, rules, round.payouts, r.lines);
                    const settled = g.decided === g.total;
                    return (
                      <tr key={r.key}>
                        <td className="font-medium">{r.name}</td>
                        <td className="num text-right">
                          {g.correct}/{g.decided}
                        </td>
                        <td className={`num text-right ${g.tierHit ? "text-good" : "text-ink-3"}`}>
                          {g.tierHit ? `${g.tierHit}/${rules.legs}` : tr(settled ? "None" : g.missed.length > rules.legs - Math.min(...tiers) ? "Busted" : "Alive")}
                        </td>
                        {tiers.map((t) => (
                          <td key={t} className="num text-right">
                            {settled ? g.linesAtTier[t] : "—"}
                          </td>
                        ))}
                        <td className="num text-right">{settled && won > 0 ? kes(won) : "—"}</td>
                        <td className="text-right">
                          {settled && (
                            <a
                              className="btn btn-ghost h-7 text-xs"
                              href={whatsAppUrl(
                                resultRecap({
                                  rules,
                                  couponTitle: round.coupon.title,
                                  slipName: r.name,
                                  fixtures: round.coupon.fixtures,
                                  missed: g.missed,
                                  correct: g.correct,
                                  won,
                                }),
                              )}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={tr("Share the result of {name} on WhatsApp", { name: r.name })}
                            >
                              {tr("Share")}
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            )}
            <p className="meta mt-2">
              {tr("Correct counts the best line. Lines ≥ tier counts every combination line reaching that tier once all results are in.")}
              {isSettled(round.coupon, round.results) && (
                <>
                  <span className="sep" />
                  {tr("Settled — this round now appears under “My rounds” in Backtest.")}
                </>
              )}
            </p>
          </section>
        </div>
      )}
    </Modal>
  );
}
