import { useState } from "react";
import type { AutomationSettings } from "../../domain/automation";
import { notificationPermission, requestNotifications, type NotifyPermission } from "../../lib/automation";
import { Modal } from "../ui/Modal";
import { msg, useT } from "../../i18n";

type Key = "closeReminders" | "autoResults" | "autoOdds";

const OPTIONS: { key: Key; title: string; text: string; notifies: boolean }[] = [
  {
    key: "closeReminders",
    title: msg("Remind me before the coupon closes"),
    text: msg("A notification about 2 hours and again 15 minutes before the first match of a real coupon kicks off."),
    notifies: true,
  },
  {
    key: "autoResults",
    title: msg("Check results automatically"),
    text: msg("Once every match of a kept coupon has finished, look up the full-time scores and payouts (at most every 3 hours per round) and tell me when they're in. Entries you made yourself are never overwritten."),
    notifies: true,
  },
  {
    key: "autoOdds",
    title: msg("Refresh odds automatically"),
    text: msg("While a real coupon is open, look up current market odds every 3 hours. Fills legs without odds and builds the odds-drift history. Your picks don't change."),
    notifies: false,
  },
];

const PERMISSION_TEXT: Record<NotifyPermission, string> = {
  granted: msg("Notifications are allowed."),
  default: msg("Your browser will ask to allow notifications when you switch a reminder on."),
  denied: msg("Notifications are blocked for this site, so reminders appear as messages inside the app. You can allow them in your browser's site settings."),
  unsupported: msg("This browser can't show notifications, so reminders appear as messages inside the app."),
};

/** Opt-in reminders and background lookups. Everything is off until switched on here. */
export function RemindersModal({
  open,
  onClose,
  settings,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  settings: AutomationSettings;
  onChange: (fn: (s: AutomationSettings) => AutomationSettings) => void;
}) {
  const t = useT();
  const [permission, setPermission] = useState<NotifyPermission>(notificationPermission);

  const toggle = async (key: Key, notifies: boolean) => {
    const on = !settings[key];
    onChange((s) => ({ ...s, [key]: on }));
    if (on && notifies && permission === "default") setPermission(await requestNotifications());
  };

  return (
    <Modal open={open} onClose={onClose} title={t("Reminders & updates")} subtitle={t("Optional helpers that work while SportsPredicta is open. All are off until you switch them on.")}>
      <ul className="divide-y divide-line rounded-md border border-line">
        {OPTIONS.map((o) => (
          <li key={o.key} className="flex items-start justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <p className="font-medium" id={`opt-${o.key}`}>
                {t(o.title)}
              </p>
              <p className="meta mt-0.5 text-sm">{t(o.text)}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings[o.key]}
              aria-labelledby={`opt-${o.key}`}
              onClick={() => toggle(o.key, o.notifies)}
              className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors ${settings[o.key] ? "bg-accent" : "bg-line-strong"}`}
            >
              <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${settings[o.key] ? "left-[22px]" : "left-0.5"}`} />
            </button>
          </li>
        ))}
      </ul>
      <p className="meta mt-3" role="status">
        {t(PERMISSION_TEXT[permission])}
      </p>
      <p className="meta mt-2">
        {t(
          "Browsers only run these while the app is open, including in a background tab or as an installed app. A reminder whose time passed while the app was closed is skipped rather than sent late. Automatic lookups use the same web search as the buttons, so they need a connection and the server's Gemini key.",
        )}
      </p>
    </Modal>
  );
}
