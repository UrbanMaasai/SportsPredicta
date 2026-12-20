import { useState } from "react";
import { useT } from "../i18n";

const KEY = "sp.welcome.v1";

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === "done";
  } catch {
    return false;
  }
}

/**
 * A short first-visit guide: load the coupon, generate picks, send the slip. Shown until dismissed; it never
 * comes back on that device. Hidden for people who already have saved slips.
 */
export function WelcomeGuide({ hasSlips, onImport }: { hasSlips: boolean; onImport: () => void }) {
  const t = useT();
  const [hidden, setHidden] = useState(() => seen() || hasSlips);
  if (hidden) return null;
  const done = () => {
    try {
      localStorage.setItem(KEY, "done");
    } catch {
      /* hide for this visit */
    }
    setHidden(true);
  };
  const steps = [
    {
      title: t("Load this week's coupon"),
      text: t("Search for it, add screenshots from the SportPesa app, or paste the matches. Until then you see a sample."),
      action: (
        <button className="btn btn-primary h-7 text-xs" onClick={onImport}>
          {t("Import coupon")}
        </button>
      ),
    },
    {
      title: t("Generate your picks"),
      text: t("Choose a strategy and press Generate. Tap any pick to change it, and lock the ones you're sure of with the padlock."),
    },
    {
      title: t("Check and send"),
      text: t("The slip panel shows the cost, your chance and any rule problems. Export sends it as SMS to 79079 or on WhatsApp."),
    },
  ];
  return (
    <section className="panel mb-4 px-4 py-3" aria-labelledby="welcome-h">
      <div className="flex items-start justify-between gap-3">
        <h2 id="welcome-h" className="font-semibold">
          {t("Welcome to SportsPredicta")}
        </h2>
        <button className="btn btn-ghost h-7 text-xs" onClick={done}>
          {t("Got it")}
        </button>
      </div>
      <ol className="mt-2 grid gap-3 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent-ink" aria-hidden>
              {i + 1}
            </span>
            <div className="min-w-0 text-sm">
              <p className="font-medium">{s.title}</p>
              <p className="meta mt-0.5 text-[13px]">{s.text}</p>
              {s.action && <div className="mt-2">{s.action}</div>}
            </div>
          </li>
        ))}
      </ol>
      <p className="meta mt-3">
        {t("Kiswahili and dark mode are in the top bar. These are estimates from market prices and form, not certainties: stake only what you can afford to lose.")}
      </p>
    </section>
  );
}
