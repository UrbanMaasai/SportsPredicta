/** Padlock, closed when `locked`. Decorative: the button carrying it has the accessible name. */
export function LockIcon({ locked, className = "" }: { locked: boolean; className?: string }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden className={className}>
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill={locked ? "currentColor" : "none"} />
      <path d={locked ? "M5 7V5a3 3 0 0 1 6 0v2" : "M5 7V5a3 3 0 0 1 5.8-1.1"} strokeLinecap="round" />
    </svg>
  );
}
