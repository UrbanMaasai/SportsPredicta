import type { Coupon, JackpotKind, Outcome, Selections } from "./types";
import { RULES } from "./jackpot";
import { enrichFixture } from "./form";
import { hash } from "./random";

/** Compact, versioned payload carried in a share link's URL fragment. */
interface SharePayload {
  v: 1;
  k: JackpotKind;
  t: string;
  /** home, away, league, kickoff ISO, [odds 1, X, 2], picks e.g. "1X", excluded 0/1, kickoff estimated 0/1 and odds missing 0/1 (both optional) */
  f: [string, string, string, string, [number, number, number], string, 0 | 1, (0 | 1)?, (0 | 1)?][];
  /**
   * Optional: a reduced system on these picks, as its guarantee (1 = at most one wrong, 2 = two). The covering search
   * is deterministic, so the same picks and guarantee give everyone the same lines.
   */
  r?: 1 | 2;
}

export const SHARE_PARAM = "slip";

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeShare(coupon: Coupon, selections: Selections, excluded: string[] = [], reducedRadius?: 1 | 2): string {
  const payload: SharePayload = {
    ...(reducedRadius ? { r: reducedRadius } : {}),
    v: 1,
    k: coupon.kind,
    t: coupon.title,
    f: coupon.fixtures.map((x) => [
      x.home,
      x.away,
      x.league,
      x.kickoff,
      [x.odds.home, x.odds.draw, x.odds.away],
      (selections[x.id] ?? []).join(""),
      excluded.includes(x.id) ? 1 : 0,
      x.kickoffEstimated ? 1 : 0,
      x.oddsMissing ? 1 : 0,
    ]),
  };
  return toBase64Url(JSON.stringify(payload));
}

export function shareUrl(base: string, coupon: Coupon, selections: Selections, excluded: string[] = [], reducedRadius?: 1 | 2): string {
  return `${base}#${SHARE_PARAM}=${encodeShare(coupon, selections, excluded, reducedRadius)}`;
}

export interface DecodedShare {
  coupon: Coupon;
  selections: Selections;
  excluded: string[];
  /** Present when the link shares a reduced system on these picks. */
  reducedRadius?: 1 | 2;
}

/** Decode and validate a share payload. Throws with a readable message when it is malformed. */
export function decodeShare(encoded: string): DecodedShare {
  let p: SharePayload;
  try {
    p = JSON.parse(fromBase64Url(encoded));
  } catch {
    throw new Error("This share link is damaged or incomplete.");
  }
  // A link can be hand-edited, so every field is checked for its type and size before it reaches the UI.
  if (p?.v !== 1 || typeof p.k !== "string" || !Object.hasOwn(RULES, p.k) || !Array.isArray(p.f)) throw new Error("Unsupported share link.");
  if (p.f.length !== RULES[p.k].legs) throw new Error(`A ${RULES[p.k].shortName} link must carry ${RULES[p.k].legs} fixtures.`);
  const id = `${p.k}-share-${hash(encoded).toString(36)}`;
  const selections: Selections = {};
  const excluded: string[] = [];
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);
  const price = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 1 && v < 1000 ? v : null);
  const fixtures = p.f.map((row: unknown, i) => {
    const bad = () => new Error(`Fixture ${i + 1} in the link is invalid.`);
    if (!Array.isArray(row) || !Array.isArray(row[4])) throw bad();
    const [rawHome, rawAway, rawLeague, rawKickoff, [rh, rd, ra], picks, ex, est, noOdds] = row as unknown[] & [unknown, unknown, unknown, unknown, unknown[]];
    const home = text(rawHome, 80);
    const away = text(rawAway, 80);
    const kickoff = typeof rawKickoff === "string" && !isNaN(Date.parse(rawKickoff)) ? rawKickoff : null;
    const [h, d, a] = [price(rh), price(rd), price(ra)];
    if (!home || !away || !kickoff || h === null || d === null || a === null) throw bad();
    const league = text(rawLeague, 80) ?? "—";
    const fid = `${id}-${i + 1}`;
    selections[fid] = [...new Set([...String(picks ?? "")].filter((c): c is Outcome => c === "1" || c === "X" || c === "2"))];
    if (ex === 1) excluded.push(fid);
    const fx = enrichFixture({ id: fid, leg: i + 1, home, away, league, kickoff, odds: { home: h, draw: d, away: a }, source: "import" });
    return { ...fx, ...(est === 1 ? { kickoffEstimated: true } : {}), ...(noOdds === 1 ? { oddsMissing: true } : {}) };
  });
  return {
    coupon: { kind: p.k, id, title: text(p.t, 120) ?? RULES[p.k].name, fixtures, fetchedAt: new Date().toISOString() },
    selections,
    excluded,
    ...(p.r === 1 || p.r === 2 ? { reducedRadius: p.r } : {}),
  };
}

/** Pull the share payload out of a URL hash like `#slip=...`. */
export function shareFromHash(hashStr: string): string | null {
  const m = hashStr.match(new RegExp(`[#&]${SHARE_PARAM}=([A-Za-z0-9_-]+)`));
  return m ? m[1] : null;
}
