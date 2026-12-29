import { useMemo, useState } from "react";
import { useBreak } from "../../lib/breaks";
import { BreakNotice } from "../ui/BreakNotice";
import type { Fixture, Selections } from "../../domain/types";
import type { JackpotRules } from "../../domain/jackpot";
import { reduceSlip } from "../../domain/reduced";
import { SMS_SHORTCODE, whatsAppUrl } from "../../domain/export";
import { copyText, kes } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { Segmented } from "../ui/Segmented";
import { useT } from "../../i18n";

/** "1 in N" as just N, so the table stays narrow on phones (the caption says what the numbers mean). */
const odds = (p: number) => (p > 0 ? Math.round(1 / p).toLocaleString() : "—");

/**
 * Reduced system: play only some of the slip's lines, chosen so that a bonus tier is guaranteed whenever every
 * result is one of your picks. Shows the exact chances against the full slip and the SMS codes to send.
 */
export function ReducedModal({
  open,
  onClose,
  fixtures,
  selections,
  rules,
  onSave,
  savedLines,
  linkFor,
}: {
  open: boolean;
  onClose: () => void;
  fixtures: Fixture[];
  selections: Selections;
  rules: JackpotRules;
  /** Save these lines as a slip (so it can be marked placed, counted in Bankroll and graded in Results). */
  onSave?: (lines: string[], guaranteed: number) => void;
  /** A saved reduced slip's lines: open on the guarantee that produced them, and mark it as already saved. */
  savedLines?: string[];
  /** A share link that opens these picks with this reduced system (guarantee 1 or 2 wrong at most). */
  linkFor?: (radius: 1 | 2) => string;
}) {
  const t = useT();
  const lowest = rules.subTiers.length ? Math.min(...rules.subTiers) : rules.legs;
  const open_ = fixtures.filter((f) => (selections[f.id]?.length ?? 0) > 1).length;
  // A radius is useful only if its guaranteed tier still pays.
  const radii = [1, 2].filter((r) => r < open_ && rules.legs - r >= lowest);
  // The search is deterministic, so the saved lines are found again from the same picks and guarantee.
  const [radius, setRadius] = useState(() => {
    if (!savedLines?.length) return 1;
    const key = [...savedLines].sort().join();
    const match = [1, 2].find((x) => reduceSlip(selections, fixtures, rules, x)?.lines.map((l) => l.join("")).sort().join() === key);
    return match ?? 1;
  });
  const r = radii.includes(radius) ? radius : radii[0];
  const system = useMemo(() => (r ? reduceSlip(selections, fixtures, rules, r) : null), [selections, fixtures, rules, r]);
  const [copied, setCopied] = useState(false);
  const onBreak = useBreak();
  const [saved, setSaved] = useState(() => Boolean(savedLines?.length));
  const [linkCopied, setLinkCopied] = useState(false);
  const codes = system ? system.lines.map((line) => `${rules.smsPrefix}#${line.join("")}`) : [];

  const body = () => {
    if (rules.subTiers.length === 0) {
      return (
        <p className="text-sm text-ink-2">
          {t("{name} pays only for all {n} correct, so a reduced system can't guarantee a prize. It would only lower your chance; play the full slip instead.", {
            name: rules.name,
            n: rules.legs,
          })}
        </p>
      );
    }
    if (!system) {
      return (
        <p className="text-sm text-ink-2">
          {t("Add at least two double chances (set Doubles and Generate, or tap a second pick on a leg) to build a reduced system.")}
        </p>
      );
    }
    const saving = (system.fullLines - system.lines.length) * rules.stake;
    return (
      <div className="space-y-4">
        {radii.length > 1 && (
          <Segmented
            label={t("Guarantee")}
            value={String(r)}
            onChange={(v) => (setRadius(Number(v)), setSaved(false))}
            options={radii.map((x) => ({ value: String(x), label: t("{tier}/{legs} guaranteed", { tier: rules.legs - x, legs: rules.legs }) }))}
          />
        )}
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
          {[
            [t("Lines"), t("{n} of {total}", { n: system.lines.length, total: system.fullLines })],
            [t("Cost"), kes(system.lines.length * rules.stake)],
            [t("Saving"), kes(saving)],
            [t("Guarantee"), `${system.guaranteed}/${rules.legs}`],
          ].map(([k, v]) => (
            <div key={k} className="bg-surface px-4 py-3">
              <dt className="meta">{k}</dt>
              <dd className="num mt-0.5 font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-ink-2">
          {t("If every result is one of your picks, at least one line has {tier} or more correct. Single picks still have to be right.", {
            tier: system.guaranteed,
          })}
        </p>
        <div className="min-w-0 max-w-full overflow-x-auto">
          <table className="sports-grid">
            <caption className="meta mb-1 text-left">{t("Chance of reaching each tier, as 1 in N")}</caption>
            <thead>
              <tr>
                <th>{t("Tier")}</th>
                <th className="text-right !whitespace-normal">{t("Full slip")}</th>
                <th className="text-right !whitespace-normal">{t("Reduced")}</th>
              </tr>
            </thead>
            <tbody>
              {system.tiers.map((x) => (
                <tr key={x.tier}>
                  <td className="num">
                    {x.tier}/{rules.legs}
                  </td>
                  <td className="num text-right">{odds(x.full)}</td>
                  <td className={`num text-right ${x.reduced >= x.full * 0.999 ? "text-good" : ""}`}>{odds(x.reduced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta">
          {t("Chances use the form-adjusted model and count the best line on each tier. The full jackpot is less likely with fewer lines; the bonus tiers are where a reduced system holds up.")}
        </p>
        {onBreak ? (
          <BreakNotice until={onBreak} />
        ) : (
        <section>
          <h3 className="mb-1 text-sm font-semibold">{t("Send each code to {code}", { code: SMS_SHORTCODE })}</h3>
          <pre className="num max-h-56 overflow-auto rounded-md bg-sunken p-3 text-[12px] leading-relaxed">{codes.join("\n")}</pre>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="btn btn-primary"
              onClick={async () => {
                if (await copyText(codes.join("\n"))) {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }
              }}
            >
              {t(copied ? "Copied" : "Copy codes")}
            </button>
            <a
              className="btn"
              href={whatsAppUrl(
                `${t("{name}: reduced system, {n} lines ({cost}), guarantees {tier}/{legs} if every result is one of the picks.", {
                  name: rules.name,
                  n: system.lines.length,
                  cost: kes(system.lines.length * rules.stake),
                  tier: system.guaranteed,
                  legs: rules.legs,
                })}\n\n${codes.join("\n")}\n\n📲 SMS ${SMS_SHORTCODE}${linkFor ? `\n\n🔗 Open in SportsPredicta: ${linkFor(r as 1 | 2)}` : ""}`,
              )}
              target="_blank"
              rel="noreferrer"
            >
              WhatsApp
            </a>
            {linkFor && (
              <button
                className="btn"
                onClick={async () => {
                  if (await copyText(linkFor(r as 1 | 2))) {
                    setLinkCopied(true);
                    setTimeout(() => setLinkCopied(false), 1500);
                  }
                }}
              >
                {t(linkCopied ? "Copied" : "Copy link")}
              </button>
            )}
            {onSave && (
              <button
                className="btn"
                disabled={saved}
                onClick={() => {
                  onSave(system.lines.map((l) => l.join("")), system.guaranteed);
                  setSaved(true);
                }}
              >
                {t(saved ? "Saved to Slips" : "Save as slip")}
              </button>
            )}
          </div>
          <p className="meta mt-2">
            {t("Each code is its own ticket. Save the system as a slip to mark it placed: Bankroll then counts only these lines, and Results grades them.")}
          </p>
        </section>
        )}
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-3xl"
      title={t("Reduced system")}
      subtitle={t("Play fewer lines of your slip and still guarantee a bonus when every result is one of your picks.")}
    >
      {body()}
    </Modal>
  );
}
