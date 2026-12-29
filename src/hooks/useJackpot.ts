import { useCallback, useEffect, useMemo, useState } from "react";
import type { Coupon, JackpotKind, Outcome, Selections, StrategyId } from "../domain/types";
import { RULES, togglePick } from "../domain/jackpot";
import { isCouponOpen, sampleCoupon } from "../domain/fixtures";
import { buildStrategy, generateSlip, keepLocked } from "../domain/strategies";
import { recordSnapshots } from "../domain/drift";
import { emptyTimeline, record, redo, undo, type Timeline } from "../domain/history";
import { isFixture, loadOddsHistory, loadSession, rememberCoupon, saveOddsHistory, saveSession, type KindState, type Session } from "../lib/storage";

export type View = "coupon" | "compare" | "consensus" | "insights";

/** Longest note kept per leg. */
export const MAX_NOTE = 500;

/** The part of a jackpot's state that undo/redo restores. */
type Snap = Pick<KindState, "selections" | "excluded" | "strategy" | "doubles" | "locked">;
const snap = (s: KindState): Snap => ({ selections: s.selections, excluded: s.excluded, strategy: s.strategy, doubles: s.doubles, locked: s.locked ?? [] });

interface Store {
  byKind: Record<JackpotKind, KindState>;
  history: Record<JackpotKind, Timeline<Snap>>;
}

function freshKindState(kind: JackpotKind, now: Date, coupon?: Coupon): KindState {
  const c = coupon ?? sampleCoupon(kind, now);
  return { coupon: c, selections: buildStrategy("balanced", c.fixtures, 0), excluded: [], strategy: "balanced", doubles: 0 };
}

const VIEWS: readonly View[] = ["coupon", "compare", "consensus", "insights"];
const isOutcome = (o: unknown) => o === "1" || o === "X" || o === "2";

/**
 * A saved jackpot state the screens can render: the right kind and number of well-formed fixtures, picks as
 * lists of 1/X/2, exclusions as ids. Storage can hold an older format or be edited by hand, so this is checked
 * on load instead of crashing the app.
 */
export function isUsableKindState(s: unknown, kind: JackpotKind): s is KindState {
  if (typeof s !== "object" || s === null) return false;
  const k = s as Partial<KindState>;
  const c = k.coupon;
  return (
    !!c &&
    c.kind === kind &&
    typeof c.id === "string" &&
    typeof c.title === "string" &&
    Array.isArray(c.fixtures) &&
    c.fixtures.length === RULES[kind].legs &&
    c.fixtures.every(isFixture) &&
    typeof k.selections === "object" &&
    k.selections !== null &&
    Object.values(k.selections).every((p) => Array.isArray(p) && p.every(isOutcome)) &&
    Array.isArray(k.excluded) &&
    k.excluded.every((x) => typeof x === "string") &&
    (k.strategy === "custom" || k.strategy === "favorites" || k.strategy === "balanced" || k.strategy === "bold") &&
    typeof k.doubles === "number" &&
    Number.isFinite(k.doubles) &&
    (k.locked === undefined || (Array.isArray(k.locked) && k.locked.every((x) => typeof x === "string"))) &&
    (k.notes === undefined ||
      (typeof k.notes === "object" && k.notes !== null && !Array.isArray(k.notes) && Object.values(k.notes).every((x) => typeof x === "string")))
  );
}

/**
 * Restore the saved session. A coupon that has already kicked off is replaced with the upcoming round
 * (`replaced`); one that is damaged or from an older format is replaced too (`invalid`).
 */
export function restoreSession(
  saved: Session | null,
  now = new Date(),
): Session & { restored: boolean; replaced: JackpotKind[]; invalid: JackpotKind[] } {
  const replaced: JackpotKind[] = [];
  const invalid: JackpotKind[] = [];
  const byKind: Partial<Record<JackpotKind, KindState>> = {};
  for (const kind of Object.keys(RULES) as JackpotKind[]) {
    const s = saved?.byKind?.[kind];
    if (s && !isUsableKindState(s, kind)) {
      invalid.push(kind);
      byKind[kind] = freshKindState(kind, now);
    } else if (s && isCouponOpen(s.coupon, now)) byKind[kind] = s;
    else {
      if (s) replaced.push(kind);
      byKind[kind] = freshKindState(kind, now);
    }
  }
  const kind = typeof saved?.kind === "string" && Object.hasOwn(RULES, saved.kind) ? saved.kind : "MJP17";
  const view = VIEWS.includes(saved?.view as View) ? (saved!.view as View) : "coupon";
  return { kind, view, byKind, savedAt: now.toISOString(), restored: Boolean(saved), replaced, invalid };
}

export function useJackpot() {
  const [init] = useState(() => restoreSession(loadSession()));
  const [kind, setKind] = useState<JackpotKind>(init.kind);
  const [view, setView] = useState<View>(init.view as View);
  const [store, setStore] = useState<Store>(() => ({
    byKind: init.byKind as Record<JackpotKind, KindState>,
    history: { MJP17: emptyTimeline(), MID13: emptyTimeline() },
  }));
  const { byKind, history } = store;

  useEffect(() => {
    saveSession({ kind, view, byKind, savedAt: new Date().toISOString() });
  }, [kind, view, byKind]);

  const state = byKind[kind];
  const rules = RULES[kind];

  /** Edit the active jackpot's picks, recording the previous picks for undo. Pure, so StrictMode-safe. */
  const edit = useCallback(
    (fn: (s: KindState) => KindState) =>
      setStore((st) => {
        const cur = st.byKind[kind];
        const next = fn(cur);
        const changed = JSON.stringify(snap(cur)) !== JSON.stringify(snap(next));
        return {
          byKind: { ...st.byKind, [kind]: next },
          history: changed ? { ...st.history, [kind]: record(st.history[kind], snap(cur)) } : st.history,
        };
      }),
    [kind],
  );

  /** Replace a jackpot's state wholesale (new coupon); its undo history no longer applies. */
  const replace = useCallback(
    (k: JackpotKind, next: KindState) =>
      setStore((st) => ({ byKind: { ...st.byKind, [k]: next }, history: { ...st.history, [k]: emptyTimeline() } })),
    [],
  );

  const step = useCallback(
    (dir: "undo" | "redo") =>
      setStore((st) => {
        const cur = st.byKind[kind];
        const r = (dir === "undo" ? undo : redo)(st.history[kind], snap(cur));
        if (!r) return st;
        return { byKind: { ...st.byKind, [kind]: { ...cur, ...r.value } }, history: { ...st.history, [kind]: r.timeline } };
      }),
    [kind],
  );

  const actions = useMemo(
    () => ({
      toggle: (fixtureId: string, o: Outcome) =>
        edit((s) => {
          const selections = togglePick(s.selections, fixtureId, o);
          // A leg left with no pick can't stay locked.
          const locked = (s.locked ?? []).filter((id) => id !== fixtureId || selections[id]?.length);
          return { ...s, selections, strategy: "custom", locked };
        }),
      /** Picks from a tool (budget optimiser, hedge ticket, consensus…); locked legs keep their picks. */
      setSelections: (selections: Selections, strategy: StrategyId | "custom" = "custom") =>
        edit((s) => ({ ...s, selections: keepLocked(selections, s.selections, s.locked ?? []), strategy })),
      applyStrategy: (strategy: StrategyId, doubles: number) =>
        edit((s) => ({
          ...s,
          strategy,
          doubles,
          selections: generateSlip(strategy, s.coupon.fixtures, doubles, s.selections, s.locked ?? [], RULES[kind].maxDoubles, s.excluded),
        })),
      toggleLock: (fixtureId: string) =>
        edit((s) => {
          const cur = s.locked ?? [];
          if (cur.includes(fixtureId)) return { ...s, locked: cur.filter((id) => id !== fixtureId) };
          return s.selections[fixtureId]?.length ? { ...s, locked: [...cur, fixtureId] } : s;
        }),
      unlockAll: () => edit((s) => ({ ...s, locked: [] })),
      /** Save your note on a leg (not part of undo; an empty note is removed). */
      setNote: (fixtureId: string, text: string) =>
        edit((s) => {
          const notes = { ...(s.notes ?? {}) };
          const clean = text.slice(0, MAX_NOTE);
          if (clean.trim()) notes[fixtureId] = clean;
          else delete notes[fixtureId];
          return { ...s, notes };
        }),
      toggleExclude: (fixtureId: string) =>
        edit((s) => ({
          ...s,
          excluded: s.excluded.includes(fixtureId) ? s.excluded.filter((x) => x !== fixtureId) : [...s.excluded, fixtureId],
        })),
      setExcluded: (excluded: string[]) => edit((s) => ({ ...s, excluded })),
      loadCoupon: (coupon: Coupon) => {
        saveOddsHistory(recordSnapshots(loadOddsHistory(), coupon.fixtures));
        rememberCoupon(coupon);
        replace(coupon.kind, freshKindState(coupon.kind, new Date(), coupon));
      },
      /** Load a coupon together with specific picks (e.g. from a shared link). */
      loadSlip: (coupon: Coupon, selections: Selections, excluded: string[]) => {
        rememberCoupon(coupon);
        replace(coupon.kind, { ...freshKindState(coupon.kind, new Date(), coupon), selections, excluded, strategy: "custom", locked: [] });
      },
      /**
       * Swap in an updated version of the loaded coupon (same fixture ids, new market odds) without touching
       * picks or undo history. Prices are recorded for the odds-drift tracker and the stored round is refreshed.
       */
      updateCoupon: (coupon: Coupon) => {
        saveOddsHistory(recordSnapshots(loadOddsHistory(), coupon.fixtures));
        rememberCoupon(coupon);
        setStore((st) => {
          const cur = st.byKind[coupon.kind];
          if (cur.coupon.id !== coupon.id) return st;
          return { ...st, byKind: { ...st.byKind, [coupon.kind]: { ...cur, coupon } } };
        });
      },
      resetSample: () => replace(kind, freshKindState(kind, new Date())),
      restoreSlip: (selections: Selections, excluded: string[], strategy: StrategyId | "custom") =>
        edit((s) => ({ ...s, selections, excluded, strategy })),
      undo: () => step("undo"),
      redo: () => step("redo"),
    }),
    [edit, replace, step, kind],
  );

  const canUndo = history[kind].past.length > 0;
  const canRedo = history[kind].future.length > 0;

  return { kind, setKind, view, setView, state, rules, actions, canUndo, canRedo, restoredNotice: init.replaced, invalidNotice: init.invalid };
}
