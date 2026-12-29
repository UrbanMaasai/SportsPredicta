import { useState } from "react";
import { useT } from "../i18n";
import { useInstallPrompt } from "../lib/pwa";

const KEY = "sp.install.v1";
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

/**
 * Offers "add to home screen" where the phone supports it (Chrome on Android). Shown after the welcome guide, at
 * most until it is installed or dismissed once.
 */
export function InstallBanner() {
  const t = useT();
  const { canInstall, install } = useInstallPrompt();
  const [hidden, setHidden] = useState(() => read(KEY) === "done" || read("sp.welcome.v1") !== "done");
  if (!canInstall || hidden) return null;
  const done = () => {
    try {
      localStorage.setItem(KEY, "done");
    } catch {
      /* hide for this visit */
    }
    setHidden(true);
  };
  return (
    <section className="panel mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3" aria-labelledby="install-h">
      <div className="min-w-0 text-sm">
        <h2 id="install-h" className="font-semibold">
          {t("Install SportsPredicta")}
        </h2>
        <p className="meta mt-0.5 text-[13px]">{t("Add it to your home screen: it opens straight away and works offline, like an app.")}</p>
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary h-8" onClick={async () => (await install(), done())}>
          {t("Install")}
        </button>
        <button className="btn btn-ghost h-8" onClick={done}>
          {t("Not now")}
        </button>
      </div>
    </section>
  );
}
