import type { RawFixture } from "../domain/parser";
import type { JackpotKind } from "../domain/types";

async function post<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(
      typeof navigator !== "undefined" && !navigator.onLine
        ? "You're offline. Connect to the internet to use this."
        : "Couldn't reach the server. Check your connection and try again.",
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  live: (kind: JackpotKind, refresh = false) =>
    post<{ fixtures: RawFixture[]; sources: { title: string; uri: string }[] }>("/api/fixtures/live", { kind, refresh }),
  ocr: (image: string, mimeType: string) => post<{ fixtures: RawFixture[] }>("/api/fixtures/ocr", { image, mimeType }),
  results: (kind: JackpotKind, fixtures: { home: string; away: string; kickoff: string }[], refresh = false) =>
    post<{ matches: unknown[]; payouts: Record<string, number>; sources: { title: string; uri: string }[] }>("/api/fixtures/results", {
      kind,
      fixtures,
      refresh,
    }),
  prizes: (kind: JackpotKind, refresh = false) =>
    post<{ pools: Record<string, number>; sources: { title: string; uri: string }[] }>("/api/fixtures/prizes", { kind, refresh }),
  odds: (fixtures: { home: string; away: string; kickoff: string }[]) =>
    post<{ odds: unknown[]; sources: { title: string; uri: string }[] }>("/api/fixtures/odds", { fixtures }),
  parse: (text: string) => post<{ fixtures: RawFixture[]; engine: string }>("/api/fixtures/parse", { text }),
};

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Largest screenshot sent as it is; anything bigger is scaled down first. */
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 2400;
const SMALL_BYTES = 600_000;

/**
 * A coupon screenshot ready to upload. Phone screenshots are often 1–3 MB, sent over mobile data, while reading the
 * coupon needs far less: big ones are scaled to fit 1280×2400 (text stays sharp) and re-encoded as JPEG. Small
 * files, or a result that wouldn't be smaller, go as they are; so does anything when the browser can't decode it.
 */
export async function prepareScreenshot(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const original = async () => ({ dataUrl: await readFileAsDataUrl(file), mimeType: file.type });
  if (file.size <= SMALL_BYTES || typeof document === "undefined" || typeof createImageBitmap !== "function") return original();
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return original();
    ctx.fillStyle = "#fff"; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    // base64 is 4/3 of the bytes: only use the smaller version if it really is smaller.
    return (dataUrl.length * 3) / 4 < file.size ? { dataUrl, mimeType: "image/jpeg" } : original();
  } catch {
    return original();
  }
}

export function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
export const kesCompact = (n: number) =>
  n >= 1e6 ? `KES ${(n / 1e6).toLocaleString("en-KE", { maximumFractionDigits: 1 })}M` : n >= 1e3 ? `KES ${Math.round(n / 1e3)}K` : kes(n);
export const pct = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;
