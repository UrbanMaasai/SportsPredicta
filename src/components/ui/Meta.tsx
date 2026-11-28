import { Children, type ReactNode } from "react";

/**
 * Quiet inline metadata joined by typographic separators — no pills, no boxes. When the items wrap, the
 * separator that would start a new line is clipped off the left edge instead of dangling there.
 */
export function Meta({ children, className = "" }: { children: ReactNode; className?: string }) {
  const items = Children.toArray(children).filter(Boolean);
  return (
    <p className={`meta overflow-hidden ${className}`}>
      <span className="meta-list">
        {items.map((c, i) => (
          <span key={i}>{c}</span>
        ))}
      </span>
    </p>
  );
}
