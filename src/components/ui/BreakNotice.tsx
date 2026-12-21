import { getLang, useT } from "../../i18n";

export const breakEnd = (iso: string) =>
  new Date(iso).toLocaleString(getLang() === "sw" ? "sw-KE" : "en-KE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Shown where a betting step is paused during a break. */
export function BreakNotice({ until, className = "" }: { until: string; className?: string }) {
  const t = useT();
  return (
    <p className={`rounded-md bg-accent-soft px-3 py-2 text-sm text-ink ${className}`} role="note">
      {t("You're taking a break until {when}. Sending and placing slips is paused until then.", { when: breakEnd(until) })}
    </p>
  );
}
