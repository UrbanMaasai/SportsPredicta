import { useEffect, useRef } from "react";
import type { Coupon } from "../domain/types";
import { dueCloseReminders, oddsRefreshDue, roundsToCheck, type AutomationSettings } from "../domain/automation";
import { RULES } from "../domain/jackpot";
import { fetchRoundResults, notify } from "../lib/automation";
import { loadRounds } from "../lib/storage";
import { roundOutcome } from "../domain/bankroll";
import { kes } from "../lib/api";
import type { Slip } from "../domain/types";
import { plural, translate, translateMessage } from "../i18n";

/**
 * Runs the opt-in background helpers on the page clock: coupon-closing reminders, automatic results lookups for
 * finished rounds, and periodic odds refreshes for the loaded coupon. Browsers only run this while the app is
 * open (a background tab counts); a reminder whose moment passed while the app was closed is skipped, not sent late.
 */
export function useAutomation({
  settings,
  setSettings,
  coupon,
  now,
  online,
  refreshOdds,
  onNotice,
  slips = [],
}: {
  settings: AutomationSettings;
  setSettings: (fn: (s: AutomationSettings) => AutomationSettings) => void;
  coupon: Coupon;
  now: number;
  online: boolean;
  /** Look up odds for the loaded coupon; resolves once done. */
  refreshOdds: () => Promise<void>;
  onNotice: (text: string) => void;
  /** Saved slips, so the results alert can say how the placed ones did. */
  slips?: Slip[];
}) {
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current || !(settings.closeReminders || settings.autoResults || settings.autoOdds)) return;
    busy.current = true;
    const fired: string[] = [];
    const lastResults: Record<string, string> = {};
    const lastOdds: Record<string, string> = {};
    const stamp = new Date(now).toISOString();
    // Notifications follow the app language at the moment they are sent.
    const tell = async (titleEn: string, bodyEn: string, tag: string) => {
      const title = translateMessage(titleEn);
      const body = translateMessage(bodyEn);
      if (!(await notify(title, body, tag))) onNotice(`${title}. ${body}`);
    };
    (async () => {
      if (settings.closeReminders) {
        for (const r of dueCloseReminders(coupon, now, settings.fired)) {
          fired.push(r.key);
          await tell(r.title, r.body, r.key);
        }
      }
      if (online && settings.autoResults) {
        // At most two lookups per tick; each is a web search.
        for (const round of roundsToCheck(Object.values(loadRounds()), now, settings.lastResults).slice(0, 2)) {
          lastResults[round.coupon.id] = stamp;
          try {
            const got = await fetchRoundResults(round, now);
            if (got.filled > 0) {
              const name = RULES[round.coupon.kind].name;
              const saved = got.rounds[round.coupon.id];
              const outcome = got.settled && saved ? roundOutcome(slips, round.coupon.id, { fixtures: saved.coupon.fixtures, results: saved.results, payouts: saved.payouts }) : null;
              const how = !outcome
                ? translate("Open Results to see how your slips did, and check against the official results.")
                : outcome.won > 0
                  ? translate("Your placed slips won {amount} (best {best}/{legs}). Check against the official results.", { amount: kes(outcome.won), best: outcome.best, legs: outcome.legs })
                  : outcome.payoutMissing
                    ? translate("Best result {best}/{legs}, a prize tier. Enter the published prize in Results to count it.", { best: outcome.best, legs: outcome.legs })
                    : translate("Best result {best}/{legs}, no prize this time.", { best: outcome.best, legs: outcome.legs });
              await tell(
                got.settled
                  ? translate("{name}: all results are in", { name })
                  : plural(got.filled, "{name}: {n} result found", "{name}: {n} results found", { name }),
                `${round.coupon.title}. ${how}`,
                `results:${round.coupon.id}`,
              );
            }
          } catch {
            /* offline, no key or no results yet: try again after the retry interval */
          }
        }
      }
      if (online && settings.autoOdds && oddsRefreshDue(coupon, now, settings.lastOdds)) {
        lastOdds[coupon.id] = stamp;
        await refreshOdds().catch(() => {});
      }
    })().finally(() => {
      busy.current = false;
      if (fired.length || Object.keys(lastResults).length || Object.keys(lastOdds).length) {
        // Merge into the latest settings, so a switch flipped meanwhile isn't overwritten.
        setSettings((cur) => ({
          ...cur,
          fired: [...cur.fired, ...fired].slice(-200),
          lastResults: { ...cur.lastResults, ...lastResults },
          lastOdds: { ...cur.lastOdds, ...lastOdds },
        }));
      }
    });
    // Runs on each clock tick and when the coupon, connection or switches change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, coupon.id, online, settings.closeReminders, settings.autoResults, settings.autoOdds]);
}
