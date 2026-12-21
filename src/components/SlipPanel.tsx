import { useMemo, useState } from "react";
import { useBreak } from "../lib/breaks";
import { BreakNotice } from "./ui/BreakNotice";
import type { Coupon, Selections } from "../domain/types";
import type { JackpotRules, PrizeTable } from "../domain/jackpot";
import { combinations, countByPicks, targetTier, tierPlans, ticketCost, validateSlip, checkPrizeLookup } from "../domain/jackpot";
import { couponHealth } from "../domain/health";
import { safeSources } from "../domain/parser";
import { formatSms, SMS_SHORTCODE } from "../domain/export";
import { copyText, kes, kesCompact, api } from "../lib/api";
import { translate, translateMessage, useLang, useT } from "../i18n";

function oneIn(p: number): string {
  if (p <= 0) return "—";
  const n = 1 / p;
  return translate("1 in {n}", { n: n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.round(n).toLocaleString() });
}

export function SlipPanel({
  coupon,
  selections,
  excluded,
  rules,
  prizes,
  onPrizes,
  onSave,
  strategyLabel,
  limitWarning,
}: {
  coupon: Coupon;
  selections: Selections;
  excluded: string[];
  rules: JackpotRules;
  prizes: PrizeTable;
  onPrizes: (p: PrizeTable) => void;
  onSave: (name: string) => void;
  strategyLabel: string;
  /** Shown above Save when this slip would take you past your monthly spending limit. */
  limitWarning?: string;
}) {
  const fixtures = coupon.fixtures;
  const lines = combinations(selections, fixtures);
  const cost = ticketCost(lines, rules);
  const counts = countByPicks(selections, fixtures);
  const health = useMemo(() => couponHealth(selections, fixtures, rules, excluded), [selections, fixtures, rules, excluded]);
  const issues = validateSlip(selections, fixtures, rules, excluded);
  const sms = formatSms(selections, fixtures, rules);
  const tier = targetTier(rules, excluded.length);
  const plans = tierPlans(rules, prizes, cost);
  const tiered = rules.subTiers.length > 0;
  const [copied, setCopied] = useState(false);
  const onBreak = useBreak();
  const [editPools, setEditPools] = useState(false);
  const [poolsBusy, setPoolsBusy] = useState(false);
  const [poolsNote, setPoolsNote] = useState<{ text: string; ok: boolean; sources?: { title: string; uri: string }[] } | null>(null);
  /** Look up this draw's advertised pools and fill the tiers found; the rest keep your figures. */
  const findPools = async () => {
    setPoolsBusy(true);
    setPoolsNote(null);
    try {
      const r = await api.prizes(rules.kind);
      const found = checkPrizeLookup(r.pools, rules);
      if (found.tiers.length === 0) {
        setPoolsNote({ text: translate("No prize amounts found for this draw yet. Try again later, or enter them from the SportPesa app."), ok: false, sources: safeSources(r.sources) });
      } else {
        onPrizes({ pools: { ...prizes.pools, ...found.pools } });
        setPoolsNote({
          text: translate("Updated {tiers}. Check the amounts against SportPesa before relying on them.", {
            tiers: found.tiers.map((x) => `${x}/${rules.legs}`).join(", "),
          }),
          ok: true,
          sources: safeSources(r.sources),
        });
      }
    } catch (e) {
      setPoolsNote({ text: translateMessage((e as Error).message), ok: false });
    } finally {
      setPoolsBusy(false);
    }
  };
  const [name, setName] = useState("");
  const t = useT();
  const lang = useLang();

  const copySms = async () => {
    if (await copyText(sms.messages.join("\n"))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <aside id="slip-panel" className="scroll-mt-32 space-y-4">
      <section className="panel" aria-label={t("Slip summary")}>
        <div className="panel-h">
          <span>{t("Slip")}</span>
          <span className="meta font-normal">{strategyLabel}</span>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-line">
          {[
            [t("Lines"), lines.toLocaleString()],
            [t("Stake"), kes(cost)],
            [rules.subTiers.length ? t("Hit {tier}/{legs}", { tier, legs: rules.legs }) : t("Win chance"), oneIn(health.probability)],
            [t("Health"), `${health.score} · ${health.grade}`],
          ].map(([k, v]) => (
            <div key={k} className="bg-surface px-4 py-3">
              <dt className="meta">{k}</dt>
              <dd className="num mt-0.5 text-lg font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="meta border-t border-line px-4 py-2">
          {t("{n} singles", { n: counts.singles })}
          <span className="sep" />
          {t("{n}/{max} doubles", { n: counts.doubles, max: rules.maxDoubles })}
          {counts.triples > 0 && (
            <>
              <span className="sep" />
              {t("{n} triples", { n: counts.triples })}
            </>
          )}
          <span className="sep" />
          {t("KES {stake} per line", { stake: rules.stake })}
        </p>
      </section>

      <section className="panel" aria-label={t("Coupon health")}>
        <div className="panel-h">
          <span>{t("Coupon health")}</span>
          <span className={`num ${health.score >= 75 ? "text-good" : health.score >= 50 ? "text-warn" : "text-bad"}`}>{health.score}/100</span>
        </div>
        <ul className="divide-y divide-line">
          {health.checks.map((c) => (
            <li key={c.id} className="flex gap-3 px-4 py-2.5 text-sm">
              <span aria-hidden className={c.status === "pass" ? "text-good" : c.status === "warn" ? "text-warn" : "text-bad"}>
                {c.status === "pass" ? "●" : c.status === "warn" ? "▲" : "■"}
              </span>
              <div>
                <p className="font-medium">{translateMessage(c.label, lang)}</p>
                <p className="meta">{translateMessage(c.detail, lang)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label={t("Prize tiers")}>
        <div className="panel-h">
          <span>{tiered ? t("Tiers") : t("Prize pool")}</span>
          <span className="flex items-center gap-3">
            <button className="text-xs font-medium text-accent-ink hover:underline disabled:opacity-50" onClick={findPools} disabled={poolsBusy}>
              {poolsBusy ? t("Searching…") : t("Find this week's pools")}
            </button>
            <button className="text-xs font-medium text-accent-ink hover:underline" onClick={() => setEditPools((v) => !v)}>
              {editPools ? t("Done") : t("Edit pools")}
            </button>
          </span>
        </div>
        {poolsNote && (
          <p className={`border-b border-line px-4 py-2 text-xs ${poolsNote.ok ? "text-good" : "text-warn"}`} role="status">
            {poolsNote.text}
            {poolsNote.sources && poolsNote.sources.length > 0 && (
              <span className="meta mt-0.5 block">
                {t("Sources:")}{" "}
                {poolsNote.sources.slice(0, 2).map((x, i) => (
                  <span key={x.uri} className={i ? "sep" : undefined}>
                    <a className="underline" href={x.uri} target="_blank" rel="noreferrer">
                      {x.title || new URL(x.uri).hostname}
                    </a>
                  </span>
                ))}
              </span>
            )}
          </p>
        )}
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="meta text-left">
              <th className="px-4 py-2 font-medium">{t("Tier")}</th>
              {tiered && <th className="px-2 py-2 font-medium">{t("Excl.")}</th>}
              <th className="px-2 py-2 text-right font-medium">{t("Pool")}</th>
              <th className="px-4 py-2 text-right font-medium">{t("×Stake")}</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.tier} className={`border-t border-line ${p.tier === tier ? "bg-accent-soft" : ""}`}>
                <td className="num px-4 py-1.5 font-medium">
                  {p.tier}/{rules.legs}
                </td>
                {tiered && <td className="num px-2 py-1.5 text-ink-2">{p.excludedCount}</td>}
                <td className="num px-2 py-1.5 text-right">
                  {editPools ? (
                    <input
                      type="number"
                      className="input num h-7 w-28 text-right"
                      value={prizes.pools[p.tier] ?? 0}
                      onChange={(e) => onPrizes({ pools: { ...prizes.pools, [p.tier]: Math.max(0, Number(e.target.value) || 0) } })}
                      aria-label={t("Prize pool for {n} correct", { n: p.tier })}
                    />
                  ) : (
                    kesCompact(p.pool)
                  )}
                </td>
                <td className="num px-4 py-1.5 text-right text-ink-2">{p.leverage ? (p.leverage >= 1e4 ? `${Math.round(p.leverage / 1e3).toLocaleString()}K×` : `${Math.round(p.leverage).toLocaleString()}×`) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="meta border-t border-line px-4 py-2">
          {tiered
            ? t("Tick legs under Exclude to target a sub-jackpot. Pools are editable — set them from the live coupon.")
            : t("Single-tier jackpot: all legs must be correct. Set the pool from the live coupon.")}
        </p>
      </section>

      <section className="panel" aria-label="SMS">
        <div className="panel-h">
          <span>{t("SMS to {code}", { code: SMS_SHORTCODE })}</span>
          <button className="btn h-7" disabled={!sms.ok || Boolean(onBreak)} onClick={copySms}>
            {copied ? t("Copied") : sms.messages.length > 1 ? t("Copy {n}", { n: sms.messages.length }) : t("Copy")}
          </button>
        </div>
        <div className="px-4 py-3">
          {onBreak ? (
            <BreakNotice until={onBreak} />
          ) : sms.ok ? (
            <>
              <code className="num block break-all text-[13px]">{sms.messages[0]}</code>
              {sms.messages.length > 1 && <p className="meta mt-1">{t("+{n} more lines — SMS takes one pick per leg.", { n: sms.messages.length - 1 })}</p>}
            </>
          ) : (
            <ul className="space-y-1 text-sm text-bad">
              {/* formatSms re-runs the same validation, so drop repeated messages. */}
              {[...new Set(issues.filter((i) => i.level === "error").map((i) => i.message).concat(sms.errors))].slice(0, 4).map((m) => (
                <li key={m}>{translateMessage(m, lang)}</li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {limitWarning && (
        <p className="rounded-md border border-bad/30 bg-bad-soft px-3 py-2 text-sm text-bad" role="alert">
          {limitWarning}
        </p>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name.trim() || `${rules.shortName} · ${new Date().toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" })}`);
          setName("");
        }}
      >
        <input className="input flex-1" placeholder={t("Name this slip")} value={name} onChange={(e) => setName(e.target.value)} aria-label={t("Slip name")} />
        <button className="btn" type="submit">
          {t("Save")}
        </button>
      </form>
    </aside>
  );
}
