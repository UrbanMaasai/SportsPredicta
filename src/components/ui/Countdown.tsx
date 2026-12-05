import { useSyncExternalStore } from "react";
import { countdown } from "../../domain/fixtures";
import { translate, useLang } from "../../i18n";

// One shared one-second timer for every countdown on screen, started only while something is listening.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let current = Date.now();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  if (!timer) {
    current = Date.now();
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Current time, updated once a second. Only components that call this re-render on each tick. */
export function useSecond(): number {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** Live "2d 04:13:09" countdown to a kickoff; re-renders on its own so the page around it doesn't have to. */
export function Countdown({ iso, className }: { iso: string; className?: string }) {
  const now = useSecond();
  const lang = useLang();
  const text = countdown(iso, now);
  // "Started" and the day suffix ("2d 04:13:09") are the only words in a countdown.
  const shown = lang === "sw" ? (text === "Started" ? translate("Started", undefined, lang) : text.replace(/^(\d+)d /, "siku $1 ")) : text;
  return (
    <time dateTime={iso} className={className}>
      {shown}
    </time>
  );
}
