import { useEffect, useMemo, useState, lazy, Suspense } from "react";
import type { JackpotKind, Slip } from "./domain/types";
import { DEFAULT_PRIZES, type PrizeTable } from "./domain/jackpot";
import { Countdown } from "./components/ui/Countdown";
import { STRATEGIES, buildStrategy, slipProbability } from "./domain/strategies";
import { combinations } from "./domain/jackpot";
import type { StrategyId } from "./domain/types";
import { useJackpot } from "./hooks/useJackpot";
import { useModals } from "./hooks/useModals";
import { useNow } from "./hooks/useNow";
import { useAuthAndSlips } from "./hooks/useAuth";
import { TopBar } from "./components/TopBar";
import { StrategyBar } from "./components/StrategyBar";
import { CouponGrid } from "./components/CouponGrid";
import { SlipPanel } from "./components/SlipPanel";
import { Meta } from "./components/ui/Meta";
import { CompareView } from "./components/views/CompareView";
import { ConsensusView } from "./components/views/ConsensusView";
import { InsightsView } from "./components/views/InsightsView";
import { decodeShare, shareFromHash } from "./domain/share";
import { isCouponOpen } from "./domain/fixtures";
import { useOnline, useUpdateReady } from "./lib/pwa";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useAutomation } from "./hooks/useAutomation";
import { loadAutomation, saveAutomation } from "./lib/automation";
import { pruneAutomation } from "./domain/automation";
import { validateSlip } from "./domain/jackpot";
import { api, kes } from "./lib/api";
import { applyOddsToFixtures } from "./domain/parser";
import { buildLedger, checkLimit, setPlaced, setShares } from "./domain/bankroll";
import { roundsAwaitingResults } from "./domain/results";
import { loadBankroll, loadRounds } from "./lib/storage";

// Dialogs load on first open, keeping them out of the initial bundle.
const dialogs = {
  ImportModal: () => import("./components/modals/ImportModal"),
  ExportModal: () => import("./components/modals/ExportModal"),
  BudgetModal: () => import("./components/modals/BudgetModal"),
  HedgeModal: () => import("./components/modals/HedgeModal"),
  SimulatorModal: () => import("./components/modals/SimulatorModal"),
  BacktestModal: () => import("./components/modals/BacktestModal"),
  DriftModal: () => import("./components/modals/DriftModal"),
  MatchModal: () => import("./components/modals/MatchModal"),
  SlipsModal: () => import("./components/modals/SlipsModal"),
  ResultsModal: () => import("./components/modals/ResultsModal"),
  PortfolioModal: () => import("./components/modals/PortfolioModal"),
  BankrollModal: () => import("./components/modals/BankrollModal"),
  RemindersModal: () => import("./components/modals/RemindersModal"),
};
const ImportModal = lazy(() => dialogs.ImportModal().then((m) => ({ default: m.ImportModal })));
const ExportModal = lazy(() => dialogs.ExportModal().then((m) => ({ default: m.ExportModal })));
const BudgetModal = lazy(() => dialogs.BudgetModal().then((m) => ({ default: m.BudgetModal })));
const HedgeModal = lazy(() => dialogs.HedgeModal().then((m) => ({ default: m.HedgeModal })));
const SimulatorModal = lazy(() => dialogs.SimulatorModal().then((m) => ({ default: m.SimulatorModal })));
const BacktestModal = lazy(() => dialogs.BacktestModal().then((m) => ({ default: m.BacktestModal })));
const DriftModal = lazy(() => dialogs.DriftModal().then((m) => ({ default: m.DriftModal })));
const MatchModal = lazy(() => dialogs.MatchModal().then((m) => ({ default: m.MatchModal })));
const SlipsModal = lazy(() => dialogs.SlipsModal().then((m) => ({ default: m.SlipsModal })));
const ResultsModal = lazy(() => dialogs.ResultsModal().then((m) => ({ default: m.ResultsModal })));
const PortfolioModal = lazy(() => dialogs.PortfolioModal().then((m) => ({ default: m.PortfolioModal })));
const BankrollModal = lazy(() => dialogs.BankrollModal().then((m) => ({ default: m.BankrollModal })));
const RemindersModal = lazy(() => dialogs.RemindersModal().then((m) => ({ default: m.RemindersModal })));

/**
 * Warm every dialog chunk once the page is idle (online only). Opening a dialog is then instant, and the
 * service worker has them cached so every tool still opens offline.
 */
function prefetchDialogs() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const run = () => Object.values(dialogs).forEach((load) => load().catch(() => {}));
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
  if (idle) idle(run);
  else setTimeout(run, 1500);
}

const SOURCE_LABEL = {
  seed: "Sample coupon — Import to load the live SportPesa fixtures",
  live: "Live search",
  ocr: "Screenshot OCR",
  text: "Pasted text",
  import: "Imported",
} as const;

const PRIZE_KEY = "sp.prizes.v1";
function loadPrizes(): Record<JackpotKind, PrizeTable> {
  try {
    const raw = localStorage.getItem(PRIZE_KEY);
    if (raw) return { ...DEFAULT_PRIZES, ...JSON.parse(raw) };
  } catch {
    /* fall through */
  }
  return DEFAULT_PRIZES;
}

export default function App() {
  const { kind, setKind, view, setView, state, rules, actions, canUndo, canRedo, restoredNotice, invalidNotice } = useJackpot();
  const modals = useModals();
  // The page only needs coarse time (coupon closing, results due); countdowns tick on their own each second.
  const now = useNow(10_000);
  const auth = useAuthAndSlips();
  const online = useOnline();
  useEffect(() => {
    if (import.meta.env.PROD) prefetchDialogs();
  }, []);
  const updateReady = useUpdateReady();
  const [prizes, setPrizes] = useState(loadPrizes);
  const [notice, setNotice] = useState<string | null>(
    invalidNotice.length
      ? "Your saved coupon couldn't be read (it may be from an older version), so the upcoming round was loaded. Saved slips, results and history are unaffected."
      : restoredNotice.length
        ? "A saved coupon had already kicked off, so it was replaced with the upcoming round."
        : null,
  );

  // Ctrl/⌘+Z undo, Ctrl/⌘+Shift+Z or Ctrl+Y redo — except while typing in a field or with a dialog open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) actions.undo();
      else if ((key === "z" && e.shiftKey) || key === "y") actions.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions]);

  // Open a shared slip from a `#slip=...` link, then clear the fragment so a reload keeps the session.
  useEffect(() => {
    const encoded = shareFromHash(window.location.hash);
    if (!encoded) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    try {
      const shared = decodeShare(encoded);
      if (!isCouponOpen(shared.coupon)) {
        setNotice("That shared slip’s coupon has already kicked off, so it wasn’t loaded.");
        return;
      }
      setKind(shared.coupon.kind);
      actions.loadSlip(shared.coupon, shared.selections, shared.excluded);
      setNotice(`Loaded a shared ${shared.coupon.title} slip. Save it to keep a copy.`);
    } catch (e) {
      setNotice((e as Error).message);
    }
    // Run once on first load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PRIZE_KEY, JSON.stringify(prizes));
    } catch {
      /* ignore */
    }
  }, [prizes]);

  const { coupon, selections, excluded, strategy, doubles } = state;
  const minute = Math.floor(now / 60_000);
  // Re-read stored rounds each minute and whenever a dialog closes (Results may have settled one).
  const awaiting = useMemo(
    () => roundsAwaitingResults(Object.values(loadRounds()).filter((r) => r.coupon.kind === kind), minute * 60_000),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, minute, modals.current],
  );
  const [resultsDismissed, setResultsDismissed] = useState(false);
  const [resultsFor, setResultsFor] = useState<string | undefined>(undefined);
  const lines = combinations(selections, coupon.fixtures);
  const stake = lines * rules.stake;
  const limit = useMemo(
    () => checkLimit(buildLedger(auth.slips, {}), loadBankroll().monthlyLimit, stake, minute * 60_000),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [auth.slips, stake, minute, modals.current],
  );
  const fixtures = coupon.fixtures;
  const strategyLabel = strategy === "custom" ? "Custom" : STRATEGIES[strategy].label;
  const first = fixtures[0];

  /** Generate a strategy slip and log the run to strategy history. */
  const generate = (strategy: StrategyId, doubles: number) => {
    actions.applyStrategy(strategy, doubles);
    const sel = buildStrategy(strategy, fixtures, doubles);
    const lines = combinations(sel, fixtures);
    auth.recordRun({
      id: crypto.randomUUID(),
      kind,
      couponId: coupon.id,
      couponTitle: coupon.title,
      strategy,
      doubles,
      lines,
      cost: lines * rules.stake,
      probability: slipProbability(sel, fixtures, excluded),
      at: new Date().toISOString(),
    });
  };

  const saveSlip = (name: string) => {
    const t = new Date().toISOString();
    const slip: Slip = {
      id: crypto.randomUUID(),
      kind,
      couponId: coupon.id,
      name,
      strategy,
      selections,
      excluded,
      createdAt: t,
      updatedAt: t,
    };
    auth.save(slip);
    setNotice(`Saved “${name}”${auth.user ? " to your account" : " on this device"}.`);
  };

  const [oddsBusy, setOddsBusy] = useState(false);
  // On phones the slip panel sits below every match card; a bar pinned to the bottom keeps the cost in view.
  const phone = useMediaQuery("(max-width: 639px)");
  const slipErrors = validateSlip(selections, fixtures, rules, excluded).filter((i) => i.level === "error").length;
  /**
   * Look up current market odds for the loaded coupon's matches that haven't kicked off: fills legs without
   * odds and records price moves for the odds-drift tracker. Picks are kept; regenerate to use new prices.
   */
  const refreshOdds = async (auto = false) => {
    const targets = fixtures.filter((f) => f.kickoffEstimated || new Date(f.kickoff).getTime() > Date.now());
    if (targets.length === 0) return auto ? undefined : setNotice("Every match has kicked off, so the odds can no longer change.");
    setOddsBusy(true);
    try {
      const res = await api.odds(targets.map((f) => ({ home: f.home, away: f.away, kickoff: f.kickoff })));
      const up = applyOddsToFixtures(fixtures, targets.map((f) => f.id), res);
      if (up.filled + up.moved > 0) actions.updateCoupon({ ...coupon, fixtures: up.fixtures });
      const left = up.fixtures.filter((f) => f.oddsMissing).length;
      const parts: string[] = [];
      if (up.filled) parts.push(`Added market odds for ${up.filled} leg${up.filled === 1 ? "" : "s"}`);
      if (up.moved) parts.push(`${up.filled ? "prices" : "Prices"} moved on ${up.moved} leg${up.moved === 1 ? "" : "s"} (see Odds drift)`);
      // An automatic refresh only speaks up when something changed.
      if (auto && parts.length === 0) return;
      setNotice(
        parts.length === 0
          ? "No new prices found. Try again closer to kickoff."
          : `${auto ? "Odds refreshed automatically: " : ""}${parts.join("; ")}.${up.filled ? " Generate again to use them in your picks." : ""}${left ? ` ${left} still without odds.` : ""}`,
      );
    } catch (e) {
      if (!auto) setNotice((e as Error).message);
    } finally {
      setOddsBusy(false);
    }
  };

  const [automation, setAutomation] = useState(() => {
    const ids = [...Object.keys(loadRounds()), coupon.id];
    return pruneAutomation(loadAutomation(), ids);
  });
  useEffect(() => saveAutomation(automation), [automation]);
  useAutomation({
    settings: automation,
    setSettings: setAutomation,
    coupon,
    now,
    online,
    refreshOdds: () => refreshOdds(true),
    onNotice: setNotice,
  });

  /** Record (or undo) that a saved slip was bought on SportPesa; its stake then counts in Bankroll. */
  const placeSlip = (s: Slip, placed: boolean) => {
    auth.save(setPlaced(s, placed, new Date().toISOString(), s.couponId === coupon.id ? fixtures : undefined));
    setNotice(placed ? `Marked “${s.name}” as placed. Track it under Bankroll.` : `“${s.name}” is no longer counted as placed.`);
  };

  return (
    <div className="min-h-screen">
      <TopBar
        kind={kind}
        onKind={setKind}
        view={view}
        onView={setView}
        onImport={() => modals.open("import")}
        onExport={() => modals.open("export")}
        onSlips={() => modals.open("slips")}
        user={auth.user}
        authAvailable={auth.firebaseEnabled}
        onSignIn={() => auth.signIn().catch((e: Error) => setNotice(e.message))}
        onSignOut={() => auth.signOut()}
      />

      <main className={`mx-auto max-w-[1440px] px-4 py-5 sm:px-6 ${phone && view === "coupon" ? "pb-24" : ""}`}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight">{rules.name}</h1>
            <Meta className="mt-0.5">
              <span>{coupon.title}</span>
              <span>
                <span className="num">{fixtures.length}</span> fixtures
              </span>
              {first && !first.kickoffEstimated && (
                <span>
                  First kickoff in <Countdown iso={first.kickoff} className="num" />
                </span>
              )}
              {fixtures.some((f) => f.oddsMissing) && (
                <span className="text-warn" title="The coupon printed no odds for these fixtures; strategies treat them as evenly matched.">
                  <span className="num">{fixtures.filter((f) => f.oddsMissing).length}</span> without odds
                </span>
              )}
              {fixtures.some((f) => f.kickoffEstimated) && (
                <span className="text-warn">
                  <span className="num">{fixtures.filter((f) => f.kickoffEstimated).length}</span> kickoff time
                  {fixtures.filter((f) => f.kickoffEstimated).length === 1 ? "" : "s"} missing from the source
                </span>
              )}
              <span className={fixtures[0]?.source === "seed" ? "text-warn" : undefined}>{SOURCE_LABEL[fixtures[0]?.source ?? "seed"]}</span>
            </Meta>
          </div>
          {fixtures[0]?.source !== "seed" && (
            <span className="flex gap-1">
              <button
                className="btn h-7 text-xs"
                onClick={() => refreshOdds()}
                disabled={oddsBusy || !online}
                title={online ? "Look up current 1X2 market odds for matches that haven't kicked off" : "Needs a connection"}
              >
                {oddsBusy ? "Searching odds…" : fixtures.some((f) => f.oddsMissing) ? "Find odds" : "Refresh odds"}
              </button>
              <button className="btn btn-ghost h-7 text-xs" onClick={actions.resetSample}>
                Reset to sample
              </button>
            </span>
          )}
        </div>

        {!online && (
          <div className="mb-4 rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span className="font-medium">You're offline.</span> Your coupon, picks, saved slips, results and every tool keep working from
            this device. Live search, screenshot OCR, fetching results and cloud sync need a connection.
          </div>
        )}

        {updateReady && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span>A new version of SportsPredicta is available.</span>
            <button className="btn btn-primary h-7" onClick={updateReady}>
              Reload to update
            </button>
          </div>
        )}

        {!isCouponOpen(coupon, new Date(now)) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn/40 bg-warn-soft px-4 py-2 text-sm" role="alert">
            <span>
              <span className="font-medium text-warn">This coupon has closed.</span> Its first match kicked off, so SportPesa no longer accepts
              bets on it. Settle it under Results, or load the next round.
            </span>
            <span className="flex gap-2">
              <button className="btn h-7" onClick={() => modals.open("import")}>
                Import next round
              </button>
              <button className="btn btn-ghost h-7" onClick={actions.resetSample}>
                Next sample
              </button>
            </span>
          </div>
        )}

        {awaiting.length > 0 && !resultsDismissed && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span>
              <span className="font-medium">Results due:</span>{" "}
              {awaiting.length === 1 ? awaiting[0].coupon.title : `${awaiting.length} ${rules.name} rounds`} {awaiting.length === 1 ? "has" : "have"} finished.
              Settle {awaiting.length === 1 ? "it" : "them"} to grade your slips and update Bankroll.
            </span>
            <span className="flex gap-2">
              <button className="btn h-7" onClick={() => (setResultsFor(awaiting[0].coupon.id), modals.open("results"))}>
                Enter results
              </button>
              <button className="btn btn-ghost h-7" onClick={() => setResultsDismissed(true)}>
                Later
              </button>
            </span>
          </div>
        )}

        {notice && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span>{notice}</span>
            <button className="text-ink-3 hover:text-ink" onClick={() => setNotice(null)} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}

        {view === "coupon" && (
          <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
            <section className="panel min-w-0">
              <div className="border-b border-line px-4 py-3">
                <StrategyBar
                  key={kind}
                  rules={rules}
                  strategy={strategy}
                  doubles={doubles}
                  onApply={generate}
                  onUndo={actions.undo}
                  onRedo={actions.redo}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  onTool={(id) => modals.open(id, id === "drift" ? modals.fixtureId ?? first?.id : undefined)}
                />
              </div>
              <CouponGrid
                fixtures={fixtures}
                selections={selections}
                excluded={excluded}
                rules={rules}
                onToggle={actions.toggle}
                onExclude={actions.toggleExclude}
                onOpenMatch={(id) => modals.open("match", id)}
              />
            </section>
            <SlipPanel
              coupon={coupon}
              selections={selections}
              excluded={excluded}
              rules={rules}
              prizes={prizes[kind]}
              onPrizes={(p) => setPrizes((all) => ({ ...all, [kind]: p }))}
              onSave={saveSlip}
              strategyLabel={strategyLabel}
              limitWarning={
                limit.limit !== null && limit.exceeds
                  ? `This slip costs ${kes(stake)}, more than the ${kes(limit.remaining ?? 0)} left of your ${kes(limit.limit)} monthly limit.`
                  : undefined
              }
            />
          </div>
        )}
        {view === "compare" && <CompareView fixtures={fixtures} maxDoubles={rules.maxDoubles} onApplyHedges={(s) => (actions.setSelections(s), setView("coupon"))} />}
        {view === "consensus" && <ConsensusView fixtures={fixtures} onUse={(s) => (actions.setSelections(s), setView("coupon"))} />}
        {view === "insights" && <InsightsView fixtures={fixtures} />}

        <p className="meta mt-8 text-center">
          Analytics only. Probabilities are estimates derived from market prices and recent form; jackpot outcomes are uncertain. Bet responsibly · 18+.
        </p>
      </main>

      {phone && view === "coupon" && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-2.5 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] backdrop-blur"
          role="region"
          aria-label="Slip total"
        >
          <span className="text-sm">
            <span className="num font-semibold">{lines}</span> line{lines === 1 ? "" : "s"} · <span className="num font-semibold">{kes(stake)}</span>
            {slipErrors > 0 && (
              <span className="block text-xs text-bad">
                {slipErrors} issue{slipErrors === 1 ? "" : "s"} to fix
              </span>
            )}
          </span>
          <button className="btn btn-primary h-9" onClick={() => document.getElementById("slip-panel")?.scrollIntoView({ behavior: "smooth" })}>
            View slip
          </button>
        </div>
      )}

      <Suspense fallback={null}>
        {modals.isOpen("import") && <ImportModal open onClose={modals.close} kind={kind} onLoad={actions.loadCoupon} />}
        {modals.isOpen("export") && <ExportModal open onClose={modals.close} coupon={coupon} selections={selections} excluded={excluded} rules={rules} slipName={strategyLabel} />}
        {modals.isOpen("budget") && <BudgetModal open onClose={modals.close} fixtures={fixtures} rules={rules} excluded={excluded} onApply={(s) => actions.setSelections(s)} />}
        {modals.isOpen("hedge") && <HedgeModal open onClose={modals.close} fixtures={fixtures} rules={rules} onUse={(s) => actions.setSelections(s)} />}
        {modals.isOpen("simulate") && <SimulatorModal open onClose={modals.close} fixtures={fixtures} selections={selections} excluded={excluded} rules={rules} />}
        {modals.isOpen("backtest") && <BacktestModal open onClose={modals.close} kind={kind} />}
        {modals.isOpen("drift") && <DriftModal open onClose={modals.close} fixtures={fixtures} initialId={modals.fixtureId} />}
        {modals.isOpen("match") && <MatchModal open onClose={modals.close} fixture={fixtures.find((f) => f.id === modals.fixtureId)} />}
        {modals.isOpen("portfolio") && (
          <PortfolioModal open onClose={modals.close} coupon={coupon} currentSelections={selections} slips={auth.slips} />
        )}
        {modals.isOpen("results") && (
          <ResultsModal open onClose={() => (setResultsFor(undefined), modals.close())} initialCouponId={resultsFor} kind={kind} current={coupon} currentSelections={selections} slips={auth.slips} />
        )}
        {modals.isOpen("reminders") && <RemindersModal open onClose={modals.close} settings={automation} onChange={setAutomation} />}
        {modals.isOpen("bankroll") && <BankrollModal open onClose={modals.close} slips={auth.slips} onUnplace={(s) => placeSlip(s, false)} />}
        {modals.isOpen("slips") && (
          <SlipsModal
            open
            onClose={modals.close}
            slips={auth.slips}
            currentCouponId={coupon.id}
            onRestore={(s) => actions.restoreSlip(s.selections, s.excluded, s.strategy)}
            runs={auth.runs.filter((r) => r.kind === kind)}
            onReapply={(r) => generate(r.strategy, r.doubles)}
            onDelete={auth.remove}
            onPlace={placeSlip}
            onShare={(s, shares) => {
              const next = setShares(s, shares);
              auth.save(next);
              setNotice(shares ? `“${s.name}” is split ${shares.total} ways; ${shares.mine} share${shares.mine === 1 ? " is" : "s are"} yours.` : `“${s.name}” is no longer shared.`);
            }}
            onRestored={(text) => (auth.reloadLocal(), setNotice(text))}
            syncLabel={
              auth.user
                ? `Synced to Firestore as ${auth.user.email ?? auth.user.displayName}${auth.syncError ? ` · sync error: ${auth.syncError}` : ""}`
                : auth.firebaseEnabled
                  ? "Stored on this device. Sign in with Google to sync across devices."
                  : "Stored on this device (cloud sync not configured)."
            }
          />
        )}
      </Suspense>
    </div>
  );
}
