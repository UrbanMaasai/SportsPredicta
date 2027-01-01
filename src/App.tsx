import { useEffect, useMemo, useState, lazy, Suspense } from "react";
import type { JackpotKind, Slip } from "./domain/types";
import { DEFAULT_PRIZES, type PrizeTable } from "./domain/jackpot";
import { Countdown } from "./components/ui/Countdown";
import { STRATEGIES, generateSlip, slipProbability } from "./domain/strategies";
import { RULES, combinations } from "./domain/jackpot";
import type { StrategyId } from "./domain/types";
import { isUsableKindState, useJackpot } from "./hooks/useJackpot";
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
import { decodeShare, shareFromHash, shareUrl } from "./domain/share";
import { reduceSlip } from "./domain/reduced";
import { isCouponOpen } from "./domain/fixtures";
import { saveData, useOnline, useUpdateReady } from "./lib/pwa";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useAutomation } from "./hooks/useAutomation";
import { loadAutomation, notify, saveAutomation } from "./lib/automation";
import { pruneAutomation } from "./domain/automation";
import { msg, translate, translateMessage, useT } from "./i18n";
import { useTheme } from "./lib/theme";
import { pickMoves } from "./domain/drift";
import { WelcomeGuide } from "./components/WelcomeGuide";
import { InstallBanner } from "./components/InstallBanner";
import { useBreak } from "./lib/breaks";
import { BreakNotice } from "./components/ui/BreakNotice";
import { validateSlip } from "./domain/jackpot";
import { api, kes } from "./lib/api";
import { applyOddsToFixtures } from "./domain/parser";
import { buildLedger, checkLimit, setPlaced, setShares } from "./domain/bankroll";
import { roundsAwaitingResults } from "./domain/results";
import { loadBankroll, loadRounds, loadSession, onStorageFull, type KindState } from "./lib/storage";

// Dialogs load on first open, keeping them out of the initial bundle.
const dialogs = {
  ImportModal: () => import("./components/modals/ImportModal"),
  ExportModal: () => import("./components/modals/ExportModal"),
  BudgetModal: () => import("./components/modals/BudgetModal"),
  HedgeModal: () => import("./components/modals/HedgeModal"),
  SimulatorModal: () => import("./components/modals/SimulatorModal"),
  ReducedModal: () => import("./components/modals/ReducedModal"),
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
const ReducedModal = lazy(() => dialogs.ReducedModal().then((m) => ({ default: m.ReducedModal })));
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
  // Data Saver on: don't spend data on dialogs that may never be opened; each still loads (and is cached) on first use.
  if (saveData()) return;
  const run = () => Object.values(dialogs).forEach((load) => load().catch(() => {}));
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
  if (idle) idle(run);
  else setTimeout(run, 1500);
}

const SOURCE_LABEL = {
  seed: msg("Sample coupon — Import to load the live SportPesa fixtures"),
  live: msg("Live search"),
  ocr: msg("Screenshot OCR"),
  text: msg("Pasted text"),
  import: msg("Imported"),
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
  const t = useT();
  // Re-render on theme changes so inline chart colours (legends) follow.
  useTheme();
  // The page only needs coarse time (coupon closing, results due); countdowns tick on their own each second.
  const now = useNow(10_000);
  const auth = useAuthAndSlips();
  const online = useOnline();
  useEffect(() => {
    if (import.meta.env.PROD) prefetchDialogs();
  }, []);
  const updateReady = useUpdateReady();
  const [prizes, setPrizes] = useState(loadPrizes);
  const onBreak = useBreak();
  // A save that fails because storage is full must not pass as saved: say so, after (and over) any "Saved" notice.
  useEffect(
    () =>
      onStorageFull(() =>
        setTimeout(() => setNotice(translate("This phone's storage for SportsPredicta is full, so your latest change couldn't be saved. Download a backup (Slips, then Backup), then delete old slips or rounds to make room.")), 0),
      ),
    [],
  );
  const [notice, setNotice] = useState<string | null>(
    invalidNotice.length
      ? translate("Your saved coupon couldn't be read (it may be from an older version), so the upcoming round was loaded. Saved slips, results and history are unaffected.")
      : restoredNotice.length
        ? translate("A saved coupon had already kicked off, so it was replaced with the upcoming round.")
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
        setNotice(translate("That shared slip’s coupon has already kicked off, so it wasn’t loaded."));
        return;
      }
      // The link replaces this jackpot's coupon and picks. If they were your own (a real coupon you had picked),
      // keep them as a saved slip first, so a tap on a friend's link can't wipe unsaved work.
      const prev = loadSession()?.byKind?.[shared.coupon.kind];
      const ownPicks = prev && isUsableKindState(prev, shared.coupon.kind) && keepOwnPicks(prev, translate("Before the shared link · {title}", { title: prev.coupon.title }));
      setKind(shared.coupon.kind);
      actions.loadSlip(shared.coupon, shared.selections, shared.excluded);
      // A shared reduced system: show the same lines in Reduce (the search is deterministic).
      // Only where the guarantee is a tier that jackpot pays (Midweek pays only for all correct: no reduced systems).
      const sharedRules = RULES[shared.coupon.kind];
      const reduced =
        shared.reducedRadius && sharedRules.subTiers.length && sharedRules.legs - shared.reducedRadius >= Math.min(...sharedRules.subTiers)
          ? reduceSlip(shared.selections, shared.coupon.fixtures, sharedRules, shared.reducedRadius)
          : null;
      if (reduced) {
        setReducedLines(reduced.lines.map((l) => l.join("")));
        setTimeout(() => modals.open("reduce"), 0);
      }
      setNotice(
        `${
          reduced
            ? translate("Loaded a shared reduced system: {n} lines guaranteeing {tier}/{legs} on {title}.", {
                n: reduced.lines.length,
                tier: reduced.guaranteed,
                legs: RULES[shared.coupon.kind].legs,
                title: shared.coupon.title,
              })
            : translate("Loaded a shared {title} slip. Save it to keep a copy.", { title: shared.coupon.title })
        }${
          ownPicks ? " " + translate("Your own picks for that jackpot were saved to Slips first.") : ""
        }`,
      );
    } catch (e) {
      setNotice(translateMessage((e as Error).message));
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
  const locked = state.locked ?? [];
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
  const strategyLabel = strategy === "custom" ? t("Custom") : t(STRATEGIES[strategy].label);
  const first = fixtures[0];

  /** Generate a strategy slip and log the run to strategy history. */
  const generate = (strategy: StrategyId, doubles: number) => {
    actions.applyStrategy(strategy, doubles);
    const sel = generateSlip(strategy, fixtures, doubles, selections, locked, rules.maxDoubles, excluded);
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
    const at = new Date().toISOString();
    const slip: Slip = {
      id: crypto.randomUUID(),
      kind,
      couponId: coupon.id,
      name,
      strategy,
      selections,
      excluded,
      createdAt: at,
      updatedAt: at,
    };
    auth.save(slip);
    setNotice(auth.user ? t("Saved “{name}” to your account.", { name }) : t("Saved “{name}” on this device.", { name }));
  };

  /**
   * Before something replaces a jackpot's coupon and picks (a shared link, Reset to sample), keep them as a saved
   * slip when they are your own work: a real coupon (not the sample) with at least one pick. Returns whether it did.
   */
  const keepOwnPicks = (s: KindState, name: string): boolean => {
    const own = s.coupon.fixtures.some((f) => f.source !== "seed") && Object.values(s.selections).some((p) => p.length > 0);
    if (!own) return false;
    const at = new Date().toISOString();
    auth.save({ id: crypto.randomUUID(), kind: s.coupon.kind, couponId: s.coupon.id, name, strategy: s.strategy, selections: s.selections, excluded: s.excluded, createdAt: at, updatedAt: at });
    return true;
  };

  /** Save a reduced system as its own slip: the current picks plus the lines actually played. */
  const saveReduced = (lines: string[], guaranteed: number) => {
    const at = new Date().toISOString();
    const name = t("Reduced {tier}/{legs} · {n} lines", { tier: guaranteed, legs: rules.legs, n: lines.length });
    auth.save({ id: crypto.randomUUID(), kind, couponId: coupon.id, name, strategy, selections, excluded, lines, createdAt: at, updatedAt: at });
    setNotice(auth.user ? t("Saved “{name}” to your account.", { name }) : t("Saved “{name}” on this device.", { name }));
  };

  /** Lines of a reduced slip just restored, so Reduce opens on the same guarantee. */
  const [reducedLines, setReducedLines] = useState<string[] | undefined>();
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
    if (targets.length === 0) return auto ? undefined : setNotice(t("Every match has kicked off, so the odds can no longer change."));
    setOddsBusy(true);
    try {
      const res = await api.odds(targets.map((f) => ({ home: f.home, away: f.away, kickoff: f.kickoff })));
      const up = applyOddsToFixtures(fixtures, targets.map((f) => f.id), res);
      if (up.filled + up.moved > 0) actions.updateCoupon({ ...coupon, fixtures: up.fixtures });
      // Big moves on the outcomes you picked are worth saying first: they are often team news.
      const moves = pickMoves(fixtures, up.fixtures, selections);
      const movesText = moves.length
        ? t("Big odds moves on your picks: {list}.", {
            list: moves
              .slice(0, 3)
              .map((m) =>
                t(m.drifted ? "leg {leg} {pick} {from} → {to} (less likely)" : "leg {leg} {pick} {from} → {to} (more likely)", {
                  leg: m.leg,
                  pick: m.pick === "X" ? t("the draw") : m.pick,
                  from: m.from.toFixed(2),
                  to: m.to.toFixed(2),
                }),
              )
              .join("; "),
          })
        : "";
      if (moves.length && auto) void notify(t("Odds moved on your picks"), movesText, `moves:${coupon.id}:${moves.map((m) => `${m.fixtureId}${m.to}`).join()}`);
      const left = up.fixtures.filter((f) => f.oddsMissing).length;
      const parts: string[] = [];
      if (up.filled) parts.push(t(up.filled === 1 ? "Added market odds for {n} leg" : "Added market odds for {n} legs", { n: up.filled }));
      if (up.moved) parts.push(t(up.moved === 1 ? "prices moved on {n} leg (see Odds drift)" : "prices moved on {n} legs (see Odds drift)", { n: up.moved }));
      if (parts.length) parts[0] = parts[0][0].toUpperCase() + parts[0].slice(1);
      // An automatic refresh only speaks up when something changed.
      if (auto && parts.length === 0) return;
      setNotice(
        `${movesText ? movesText + " " : ""}${
          parts.length === 0
            ? t("No new prices found. Try again closer to kickoff.")
            : `${auto ? t("Odds refreshed automatically:") + " " : ""}${parts.join("; ")}.${up.filled ? " " + t("Generate again to use them in your picks.") : ""}${left ? " " + t("{n} still without odds.", { n: left }) : ""}`
        }`,
      );
    } catch (e) {
      if (!auto) setNotice(translateMessage((e as Error).message));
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
    slips: auth.slips,
  });

  /** Record (or undo) that a saved slip was bought on SportPesa; its stake then counts in Bankroll. */
  const placeSlip = (s: Slip, placed: boolean) => {
    auth.save(setPlaced(s, placed, new Date().toISOString(), s.couponId === coupon.id ? fixtures : undefined));
    setNotice(placed ? t("Marked “{name}” as placed. Track it under Bankroll.", { name: s.name }) : t("“{name}” is no longer counted as placed.", { name: s.name }));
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
                {t("{n} fixtures", { n: fixtures.length })}
              </span>
              {first && !first.kickoffEstimated && (
                <span>
                  {t("First kickoff in")} <Countdown iso={first.kickoff} className="num" />
                </span>
              )}
              {fixtures.some((f) => f.oddsMissing) && (
                <span className="text-warn" title={t("The coupon printed no odds for these fixtures; strategies treat them as evenly matched.")}>
                  {t("{n} without odds", { n: fixtures.filter((f) => f.oddsMissing).length })}
                </span>
              )}
              {fixtures.some((f) => f.kickoffEstimated) && (
                <span className="text-warn">
                  {t(fixtures.filter((f) => f.kickoffEstimated).length === 1 ? "{n} kickoff time missing from the source" : "{n} kickoff times missing from the source", {
                    n: fixtures.filter((f) => f.kickoffEstimated).length,
                  })}
                </span>
              )}
              <span className={fixtures[0]?.source === "seed" ? "text-warn" : undefined}>{t(SOURCE_LABEL[fixtures[0]?.source ?? "seed"])}</span>
            </Meta>
          </div>
          {fixtures[0]?.source !== "seed" && (
            <span className="flex gap-1">
              <button
                className="btn h-7 text-xs"
                onClick={() => refreshOdds()}
                disabled={oddsBusy || !online}
                title={online ? t("Look up current 1X2 market odds for matches that haven't kicked off") : t("Needs a connection")}
              >
                {oddsBusy ? t("Searching odds…") : fixtures.some((f) => f.oddsMissing) ? t("Find odds") : t("Refresh odds")}
              </button>
              <button
                className="btn btn-ghost h-7 text-xs"
                onClick={() => {
                  const kept = keepOwnPicks(state, t("Before reset · {title}", { title: coupon.title }));
                  actions.resetSample();
                  if (kept) setNotice(t("Your picks on {title} were saved to Slips before the reset.", { title: coupon.title }));
                }}
              >
                {t("Reset to sample")}
              </button>
            </span>
          )}
        </div>

        {!online && (
          <div className="mb-4 rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span className="font-medium">{t("You're offline.")}</span>{" "}
            {t("Your coupon, picks, saved slips, results and every tool keep working from this device. Live search, screenshot OCR, fetching results and cloud sync need a connection.")}
          </div>
        )}

        {updateReady && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span>{t("A new version of SportsPredicta is available.")}</span>
            <button className="btn btn-primary h-7" onClick={updateReady}>
              {t("Reload to update")}
            </button>
          </div>
        )}

        {!isCouponOpen(coupon, new Date(now)) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn/40 bg-warn-soft px-4 py-2 text-sm" role="alert">
            <span>
              <span className="font-medium text-warn">{t("This coupon has closed.")}</span>{" "}
              {t("Its first match kicked off, so SportPesa no longer accepts bets on it. Settle it under Results, or load the next round.")}
            </span>
            <span className="flex gap-2">
              <button className="btn h-7" onClick={() => modals.open("import")}>
                {t("Import next round")}
              </button>
              <button className="btn btn-ghost h-7" onClick={actions.resetSample}>
                {t("Next sample")}
              </button>
            </span>
          </div>
        )}

        {awaiting.length > 0 && !resultsDismissed && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span>
              <span className="font-medium">{t("Results due:")}</span>{" "}
              {awaiting.length === 1
                ? t("{title} has finished. Settle it to grade your slips and update Bankroll.", { title: awaiting[0].coupon.title })
                : t("{n} {name} rounds have finished. Settle them to grade your slips and update Bankroll.", { n: awaiting.length, name: rules.name })}
            </span>
            <span className="flex gap-2">
              <button className="btn h-7" onClick={() => (setResultsFor(awaiting[0].coupon.id), modals.open("results"))}>
                {t("Enter results")}
              </button>
              <button className="btn btn-ghost h-7" onClick={() => setResultsDismissed(true)}>
                {t("Later")}
              </button>
            </span>
          </div>
        )}

        {onBreak && <BreakNotice until={onBreak} className="mb-4" />}

        {notice && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-line bg-surface px-4 py-2 text-sm" role="status">
            <span>{notice}</span>
            <button className="text-ink-3 hover:text-ink" onClick={() => setNotice(null)} aria-label={t("Dismiss")}>
              ✕
            </button>
          </div>
        )}

        {view === "coupon" && <WelcomeGuide hasSlips={auth.slips.length > 0} onImport={() => modals.open("import")} />}
        {view === "coupon" && <InstallBanner />}

        {view === "coupon" && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_340px]">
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
                  locked={locked.length}
                  onUnlockAll={actions.unlockAll}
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
                locked={locked}
                onLock={actions.toggleLock}
                notes={state.notes}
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
                  ? t("This slip costs {stake}, more than the {left} left of your {limit} monthly limit.", {
                      stake: kes(stake),
                      left: kes(limit.remaining ?? 0),
                      limit: kes(limit.limit),
                    })
                  : undefined
              }
            />
          </div>
        )}
        {view === "compare" && <CompareView fixtures={fixtures} maxDoubles={rules.maxDoubles} excluded={excluded} onApplyHedges={(s) => (actions.setSelections(s), setView("coupon"))} />}
        {view === "consensus" && <ConsensusView fixtures={fixtures} onUse={(s) => (actions.setSelections(s), setView("coupon"))} />}
        {view === "insights" && <InsightsView fixtures={fixtures} />}

        <p className="meta mt-8 text-center">
          {t("Analytics only. Probabilities are estimates derived from market prices and recent form; jackpot outcomes are uncertain. Bet responsibly · 18+.")}
        </p>
      </main>

      {phone && view === "coupon" && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-4 py-2.5 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] backdrop-blur"
          role="region"
          aria-label={t("Slip total")}
        >
          <span className="text-sm">
            <span className="font-semibold">{t(lines === 1 ? "{n} line" : "{n} lines", { n: lines })}</span> · <span className="num font-semibold">{kes(stake)}</span>
            {slipErrors > 0 && (
              <span className="block text-xs text-bad">{t(slipErrors === 1 ? "{n} issue to fix" : "{n} issues to fix", { n: slipErrors })}</span>
            )}
          </span>
          <button className="btn btn-primary h-9" onClick={() => document.getElementById("slip-panel")?.scrollIntoView({ behavior: "smooth" })}>
            {t("View slip")}
          </button>
        </div>
      )}

      <Suspense fallback={null}>
        {modals.isOpen("import") && <ImportModal open onClose={modals.close} kind={kind} onLoad={actions.loadCoupon} />}
        {modals.isOpen("export") && <ExportModal open onClose={modals.close} coupon={coupon} selections={selections} excluded={excluded} rules={rules} slipName={strategyLabel} />}
        {modals.isOpen("budget") && <BudgetModal
            open
            onClose={modals.close}
            fixtures={fixtures}
            rules={rules}
            excluded={excluded}
            onApply={(s) => actions.setSelections(s)}
            locked={locked}
            current={selections}
          />}
        {modals.isOpen("hedge") && <HedgeModal open onClose={modals.close} fixtures={fixtures} rules={rules} excluded={excluded} onUse={(s) => actions.setSelections(s)} />}
        {modals.isOpen("reduce") && <ReducedModal
            open
            onClose={() => (modals.close(), setReducedLines(undefined))}
            fixtures={fixtures}
            selections={selections}
            rules={rules}
            onSave={saveReduced}
            savedLines={reducedLines}
            linkFor={(radius) => shareUrl(`${window.location.origin}${window.location.pathname}`, coupon, selections, excluded, radius)}
          />}
        {modals.isOpen("simulate") && <SimulatorModal open onClose={modals.close} fixtures={fixtures} selections={selections} excluded={excluded} rules={rules} />}
        {modals.isOpen("backtest") && <BacktestModal open onClose={modals.close} kind={kind} />}
        {modals.isOpen("drift") && <DriftModal open onClose={modals.close} fixtures={fixtures} initialId={modals.fixtureId} />}
        {modals.isOpen("match") && <MatchModal
            open
            onClose={modals.close}
            fixture={fixtures.find((f) => f.id === modals.fixtureId)}
            picks={modals.fixtureId ? selections[modals.fixtureId] : undefined}
            note={modals.fixtureId ? state.notes?.[modals.fixtureId] : undefined}
            onNote={modals.fixtureId ? (text) => actions.setNote(modals.fixtureId!, text) : undefined}
          />}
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
            onRestore={(s) => {
              actions.restoreSlip(s.selections, s.excluded, s.strategy);
              // A reduced system plays only some lines of these picks: show them again in Reduce, and say so.
              if (s.lines?.length) {
                setReducedLines(s.lines);
                setNotice(t("Restored the picks behind “{name}”. The slip panel shows the full slip; its {n} reduced lines are in Reduce.", { name: s.name, n: s.lines.length }));
                setTimeout(() => modals.open("reduce"), 0);
              }
            }}
            runs={auth.runs.filter((r) => r.kind === kind)}
            onReapply={(r) => generate(r.strategy, r.doubles)}
            onDelete={auth.remove}
            onUndoDelete={auth.save}
            onPlace={placeSlip}
            onShare={(s, shares) => {
              const next = setShares(s, shares);
              auth.save(next);
              setNotice(shares ? `“${s.name}” is split ${shares.total} ways; ${shares.mine} share${shares.mine === 1 ? " is" : "s are"} yours.` : `“${s.name}” is no longer shared.`);
            }}
            onRestored={(text) => (auth.reloadLocal(), setPrizes(loadPrizes()), setNotice(text))}
            syncLabel={
              auth.user
                ? t("Synced to Firestore as {who}", { who: auth.user.email ?? auth.user.displayName ?? "" }) + (auth.syncError ? ` · ${t("sync error:")} ${auth.syncError}` : "")
                : auth.firebaseEnabled
                  ? t("Stored on this device. Sign in with Google to sync across devices.")
                  : t("Stored on this device (cloud sync not configured).")
            }
          />
        )}
      </Suspense>
    </div>
  );
}
