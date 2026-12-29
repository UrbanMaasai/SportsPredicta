import express, { type NextFunction, type Request, type Response } from "express";
import type { JackpotKind } from "../src/domain/types";
import { RULES } from "../src/domain/jackpot";
import { parseCouponText } from "../src/domain/parser";
import * as gemini from "./gemini";
import { ConfigError } from "./gemini";
import { rateLimit, TimeoutError, TtlCache, withTimeout } from "./guard";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function isKind(v: unknown): v is JackpotKind {
  // Own keys only: `"constructor" in RULES` is true too (inherited), and would reach Gemini with a broken prompt.
  return typeof v === "string" && Object.hasOwn(RULES, v);
}

/** Gemini errors often carry a JSON body as their message; show its human-readable part, briefly. */
export function readable(message: string): string {
  const start = message.indexOf("{");
  if (start >= 0) {
    try {
      const body = JSON.parse(message.slice(start)) as { error?: { message?: unknown } };
      if (typeof body.error?.message === "string") return body.error.message.slice(0, 200);
    } catch {
      /* not JSON: fall through */
    }
  }
  return message.slice(0, 200);
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

export interface ApiDeps {
  scrapeLive: typeof gemini.scrapeLive;
  ocrCoupon: typeof gemini.ocrCoupon;
  parseTextAI: typeof gemini.parseTextAI;
  fetchResults: typeof gemini.fetchResults;
  fetchOdds: typeof gemini.fetchOdds;
  fetchPrizePools: typeof gemini.fetchPrizePools;
  geminiConfigured: () => boolean;
  now: () => number;
  /** Requests per client per minute to the fixture endpoints (all of which may call Gemini). */
  rateLimitPerMinute: number;
  /** How long a live-search result is reused before Gemini is asked again. */
  liveCacheMs: number;
  /** Upper bound on any single Gemini call. */
  upstreamTimeoutMs: number;
}

const DEFAULT_DEPS: ApiDeps = {
  scrapeLive: gemini.scrapeLive,
  ocrCoupon: gemini.ocrCoupon,
  parseTextAI: gemini.parseTextAI,
  fetchResults: gemini.fetchResults,
  fetchOdds: gemini.fetchOdds,
  fetchPrizePools: gemini.fetchPrizePools,
  geminiConfigured: gemini.geminiConfigured,
  now: Date.now,
  rateLimitPerMinute: Number(process.env.API_RATE_LIMIT_PER_MIN ?? 20),
  liveCacheMs: 10 * 60_000,
  upstreamTimeoutMs: 60_000,
};

/** A pasted coupon is a few kilobytes; anything far larger is a mistake (or abuse of the AI fallback). */
export const MAX_PASTE_CHARS = 20_000;

export function createApi(overrides: Partial<ApiDeps> = {}) {
  const deps = { ...DEFAULT_DEPS, ...overrides };
  const { scrapeLive, ocrCoupon, parseTextAI, fetchResults, fetchOdds, fetchPrizePools, geminiConfigured } = deps;
  // Pools change at most a few times a week (they grow as tickets are sold); an hour is fresh enough.
  const prizesCache = new TtlCache<Awaited<ReturnType<typeof gemini.fetchPrizePools>>>(60 * 60_000, deps.now);
  const resultsCache = new TtlCache<Awaited<ReturnType<typeof gemini.fetchResults>>>(deps.liveCacheMs, deps.now);
  const liveCache = new TtlCache<Awaited<ReturnType<typeof gemini.scrapeLive>>>(deps.liveCacheMs, deps.now);
  const timed = <T>(p: Promise<T>) => withTimeout(p, deps.upstreamTimeoutMs, "Gemini");

  const api = express.Router();
  api.use(express.json({ limit: "12mb" }));

  api.get("/health", (_req, res) => {
    res.json({ ok: true, gemini: geminiConfigured(), time: new Date(deps.now()).toISOString() });
  });

  api.use("/fixtures", rateLimit({ limit: deps.rateLimitPerMinute, windowMs: 60_000, now: deps.now }));

  api.post(
    "/fixtures/live",
    wrap(async (req, res) => {
      const kind = req.body?.kind;
      if (!isKind(kind)) return res.status(400).json({ error: "kind must be MJP17 or MID13" });
      // Coupons change rarely; reuse a recent result unless the client asks for a fresh search.
      const cached = req.body?.refresh ? null : liveCache.get(kind);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        res.setHeader("Age", String(Math.floor(cached.ageMs / 1000)));
        return res.json(cached.value);
      }
      const result = await timed(scrapeLive(kind));
      if (result.fixtures.length === 0) {
        return res.status(404).json({ error: "No upcoming fixtures found for this jackpot.", sources: result.sources });
      }
      liveCache.set(kind, result);
      res.setHeader("X-Cache", "MISS");
      res.json(result);
    }),
  );

  api.post(
    "/fixtures/ocr",
    wrap(async (req, res) => {
      const { image, mimeType } = req.body ?? {};
      if (typeof image !== "string" || !IMAGE_TYPES.has(mimeType)) {
        return res.status(400).json({ error: "Send a base64 PNG, JPEG or WebP image." });
      }
      const data = image.replace(/^data:[^;]+;base64,/, "");
      if (Buffer.byteLength(data, "base64") > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: "Image is larger than 8 MB." });
      }
      const fixtures = await timed(ocrCoupon(data, mimeType));
      res.json({ fixtures });
    }),
  );

  api.post(
    "/fixtures/parse",
    wrap(async (req, res) => {
      const text = req.body?.text;
      if (typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "text is required" });
      if (text.length > MAX_PASTE_CHARS) return res.status(413).json({ error: `Pasted text is too long (over ${MAX_PASTE_CHARS.toLocaleString("en")} characters). Paste just the coupon.` });
      const local = parseCouponText(text);
      if (local.length > 0 || !geminiConfigured()) return res.json({ fixtures: local, engine: "local" });
      res.json({ fixtures: await timed(parseTextAI(text)), engine: "gemini" });
    }),
  );

  api.post(
    "/fixtures/prizes",
    wrap(async (req, res) => {
      const kind = req.body?.kind;
      if (!isKind(kind)) return res.status(400).json({ error: "kind must be MJP17 or MID13" });
      const cached = req.body?.refresh ? null : prizesCache.get(kind);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(cached.value);
      }
      const result = await timed(fetchPrizePools(kind));
      // An empty answer is not worth keeping: the next click should search again.
      if (Object.keys(result.pools).length > 0) prizesCache.set(kind, result);
      res.setHeader("X-Cache", "MISS");
      res.json(result);
    }),
  );

  api.post(
    "/fixtures/odds",
    wrap(async (req, res) => {
      const fixtures = req.body?.fixtures;
      const valid =
        Array.isArray(fixtures) &&
        fixtures.length > 0 &&
        fixtures.length <= 17 &&
        fixtures.every(
          (f: unknown) =>
            typeof (f as Record<string, unknown>)?.home === "string" &&
            typeof (f as Record<string, unknown>)?.away === "string" &&
            !isNaN(Date.parse(String((f as Record<string, unknown>).kickoff))),
        );
      if (!valid) return res.status(400).json({ error: "Send up to 17 fixtures with home, away and kickoff." });
      const list = (fixtures as { home: string; away: string; kickoff: string }[]).map((f) => ({
        home: f.home.slice(0, 80),
        away: f.away.slice(0, 80),
        kickoff: new Date(f.kickoff).toISOString(),
      }));
      res.json(await timed(fetchOdds(list)));
    }),
  );

  api.post(
    "/fixtures/results",
    wrap(async (req, res) => {
      const { kind, fixtures } = req.body ?? {};
      if (!isKind(kind)) return res.status(400).json({ error: "kind must be MJP17 or MID13" });
      const valid =
        Array.isArray(fixtures) &&
        fixtures.length > 0 &&
        fixtures.length <= RULES[kind].legs &&
        fixtures.every(
          (f: unknown) =>
            typeof (f as Record<string, unknown>)?.home === "string" &&
            typeof (f as Record<string, unknown>)?.away === "string" &&
            !isNaN(Date.parse(String((f as Record<string, unknown>).kickoff))),
        );
      if (!valid) return res.status(400).json({ error: `Send up to ${RULES[kind].legs} fixtures with home, away and kickoff.` });
      const list = (fixtures as { home: string; away: string; kickoff: string }[]).map((f) => ({
        home: f.home.slice(0, 80),
        away: f.away.slice(0, 80),
        kickoff: new Date(f.kickoff).toISOString(),
      }));
      const key = `${kind}|${JSON.stringify(list)}`;
      const cached = req.body?.refresh ? null : resultsCache.get(key);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(cached.value);
      }
      const result = await timed(fetchResults(kind, list));
      resultsCache.set(key, result);
      res.setHeader("X-Cache", "MISS");
      res.json(result);
    }),
  );

  api.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    // Body-parser errors are the client's: malformed JSON (400) or a body over the limit (413).
    const status = (err as { status?: unknown })?.status;
    const type = (err as { type?: unknown })?.type;
    // Only body-parser errors (which carry a `type`) are the client's fault. Gemini's own errors also carry an HTTP
    // status (e.g. 400 for a bad API key) and must not be reported to the app as a bad request.
    if (typeof status === "number" && status >= 400 && status < 500 && typeof type === "string") {
      const error =
        type === "entity.too.large" ? "Request is too large." : type === "entity.parse.failed" ? "Request body is not valid JSON." : "Bad request.";
      return res.status(status).json({ error });
    }
    if (err instanceof ConfigError) return res.status(503).json({ error: err.message });
    if (err instanceof TimeoutError) return res.status(504).json({ error: err.message });
    const message = err instanceof Error ? err.message : "Unexpected error";
    console.error("[api]", message);
    if (status === 429) return res.status(503).json({ error: "The AI service is busy or over its quota. Try again in a few minutes." });
    res.status(502).json({ error: `Upstream request failed: ${readable(message)}` });
  });

  return api;
}
