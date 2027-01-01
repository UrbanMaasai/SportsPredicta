# SportsPredicta

Analytics platform and permutation generator for SportPesa Kenya's **Mega Jackpot Pro (17 games)** and **Midweek Jackpot (13 games)**.

Express + Vite + React 19 + TypeScript · Tailwind CSS v4 · D3 · Firebase (Auth + Firestore) · Gemini (`gemini-2.5-flash`) · Vitest

## Quick start

```bash
npm install
cp .env.example .env      # add GEMINI_API_KEY and, optionally, Firebase config
npm run dev               # Express + Vite middleware on http://localhost:3000
```

Production:

```bash
npm run build             # client → dist/public, server → dist/server.cjs
npm start                 # serves dist/public and /api on port 3000
```

Other scripts: `npm test` (Vitest), `npm run typecheck`.

### Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `GEMINI_MODEL` | server | Optional model override. Defaults to `gemini-2.5-flash`; a retired or unknown model falls back to `gemini-flash-latest` automatically. |
| `GEMINI_API_KEY` | server | Live search scraper, screenshot OCR, AI text parsing. Without it those endpoints return `503` with a clear message; everything else works. |
| `VITE_FIREBASE_*` | client (build time) | Google sign-in and Firestore slip sync. Without it the app runs in LocalStorage-only mode and the Firebase SDK is never downloaded. |
| `PORT` | server | Defaults to `3000`. |
| `API_RATE_LIMIT_PER_MIN` | server | Requests per client per minute to `/api/fixtures/*`, all of which may call Gemini. Defaults to `20`. |
| `TRUST_PROXY` | server | Set behind a reverse proxy (`true` or a hop count) so rate limiting sees the real client IP. Without it, every client shares one bucket, and the server logs a warning when it sees `X-Forwarded-For`. |

Firestore security rules are in `firestore.rules`. Slips live at `users/{uid}/slips/{slipId}` and strategy history at `users/{uid}/history/{runId}`. Both are readable and writable only by their owner.

## Jackpot rules

| | Mega Jackpot Pro | Midweek Jackpot |
| --- | --- | --- |
| Legs | 17 | 13 |
| Stake per line | KES 99 | KES 99 |
| Picks per leg | up to 3 | up to 2 (triple 1-X-2 forbidden) |
| Double-chance cap | 7 | 7 |
| Line cap | 128 | 128 |
| Tiers | 17, plus bonus tiers 16/15/14/13 (exclude up to 4 legs) | single tier |
| SMS prefix (to 79079) | `MJP#` | `JP#` |

Lines = ∏|Sᵢ| (the product of picks per leg). Cost = lines × stake. All rules live in `src/domain/jackpot.ts` (`RULES`). **Check the stake, caps and SMS prefixes against SportPesa's current terms before you rely on them.** Prize pools default to editable placeholders, so set them from the live coupon in the Tiers panel.

## Features

- **Coupon grid** (`.sports-grid`): 1-X-2 pick buttons with odds, countdowns to kickoff, form strings with D3 sparklines, a predictability signal, and sub-jackpot exclusion checkboxes on MJP. The 5th column header holds a **Filter by Slump** toggle that shows only matches where a team has lost 3+ in a row. On phones (under 640 px) the grid becomes one card per match, with full-width 1 / X / 2 buttons, the kickoff countdown, the signal and the exclude option, so picking never needs sideways scrolling. A bar pinned to the bottom of the screen keeps the line count, stake and any slip issues in view, with **View slip** to jump to the slip panel; the tools sit in one swipeable row.
- **Strategies**: Favorites, Balanced mix (favourites, draws in the 2.90–3.20 zone, form-backed underdogs), and Bold value (contrarian picks where the form model beats the price; heavy favourites are never opposed). Doubles go to the least predictable legs. **Match details** explain, for each strategy, what it picks on that leg and why (the price, the market's chance, the form adjustment or the value edge), and mark which one is on your slip.
- **Reduced system** (Reduce, Mega Jackpot Pro): plays only some of a slip's lines, chosen so that if every result is one of your picks at least one line has at most one wrong (16/17), or two (15/17). Seven doubles need 16 of the 128 lines (KES 1,584 instead of 12,672). The dialog shows the exact chance of each prize tier for the full and the reduced slip, and the SMS codes to send. Lines come from a covering search (`src/domain/reduced.ts`) that reaches the known minimum sizes; Midweek pays only 13/13, so the dialog explains why a reduced system can't help there.
- **Reduced tickets as slips**: **Save as slip** in the Reduce dialog keeps the system as its own slip, marked "Reduced system". Marking it placed counts only the lines played (16 lines = KES 1,584), and Results and Bankroll grade and pay only those lines, each at its best tier.
- **This week's prize pools**: **Find this week's pools** in the Tiers panel searches for the jackpot and bonus amounts SportPesa advertises for the upcoming draw (needs the server's Gemini key), fills the tiers it finds and shows the source. Amounts that can't be right (too small or large, or a bonus bigger than a higher tier) are ignored, and results are reused for an hour.
- **Big odds moves on your picks**: after any odds refresh (button or automatic), a price move of 15% or more on an outcome you picked is called out first, e.g. "leg 4 Arsenal 1.80 → 2.30 (less likely)"; an automatic refresh also sends a notification when allowed.
- **Bankroll CSV**: Download CSV in Bankroll exports every placed slip (date, stake and winnings as your share, net, best result) for your own records.
- **Take a break** (Bankroll): pause betting for 24 hours, 7 days or 30 days, after a confirming click. Until it ends, SMS codes, Export, reduced-system codes and Mark placed are paused, and a banner says when it ends; coupons, results and history stay visible. A break can be extended but not ended early.
- **Season so far** (Bankroll): once placed slips are settled, how many won a prize, your best result and biggest win, a running profit-and-loss chart, and each strategy's record, with a reminder that a handful of rounds is mostly luck.
- **Share a result**: in Results, each settled slip has **Share**, which opens WhatsApp with its score, any prize and a tick or cross per match.
- **Charts** draw at the width they are shown at (whole-number axis steps, readable labels on phones and wide screens alike).
- **Welcome guide**: first-time visitors see three steps (load the coupon, generate picks, check and send) until they press **Got it**; people who already have saved slips never see it.
- **Share a reduced system**: in Reduce, **Copy link** (and the WhatsApp message) carries the picks and the chosen guarantee; opening it shows everyone the same lines (the search is deterministic). Only accepted where the guarantee is a tier that jackpot pays.
- **Match notes**: write your own notes (team news, injuries, tips) in match details. They are saved with the coupon on this device and shown under the teams in the grid.
- **Locked picks**: the padlock beside a leg's picks (or **Lock pick** on phones) keeps that leg as you set it. Generate, the budget optimiser, hedge tickets, consensus and compare all leave locked legs alone; doubles go on the other legs, and a locked double counts towards the doubles cap. Locks are saved with the session and undoable; **Unlock all** clears them.
- **Compare view**: conservative vs bold matrix. Disagreements are flagged as hedging opportunities and can be applied as doubles.
- **Consensus view**: four models (Market, Form, Balanced, Value) vote. Each leg shows the consensus pick, an agreement tier (Unanimous/Strong/Split) and a confidence score.
- **Insights**: predictability and draw-probability trend by leg, a momentum differential chart, bookmaker margin, and a league breakdown.
- **Match detail**: market vs form-model probabilities, head-to-head margin bars, a tactical radar, and odds drift.
- **Budget optimiser**: an exact dynamic-programming knapsack that picks which legs to double or triple for the highest win probability within a KES budget and the rule caps.
- **Slip portfolio**: choose up to 12 slips for the current coupon (the current slip plus saved ones). It shows the total cost and the exact chance that at least one lands. It also counts duplicate lines you're paying for twice, and shows per leg which outcomes no slip covers.
- **Keyboard and undo**: in the coupon grid, ↑/↓ (or j/k) move between legs and `1`, `X` or `2` toggles a pick. Ctrl/⌘+Z undoes pick changes, and Ctrl/⌘+Shift+Z or Ctrl+Y redoes them (there are buttons next to Generate too).
- **Hedging portfolio**: Banker, Draw hedge and High payout tickets. Combined coverage is computed exactly by inclusion–exclusion.
- **Live matchday simulator**: a 90-minute clock with Poisson goals from each fixture's odds and live tracking of which tiers your ticket still survives.
- **Backtesting**: hit rate, tier hits and ROI per strategy, run on your own settled rounds, an imported archive, or a simulated one. **Add a past round** by pasting a coupon (odds optional) and its results (a `1X2…` code or score lines), so rounds you never loaded in the app still count.
- **Prediction accuracy**: on the same archive, the Backtest dialog scores the probabilities. It compares the form-adjusted model with market prices alone and with guessing (top pick won, Brier score, log loss), and shows a calibration table: when the model said 40%, how often did it happen? Legs without odds are left out.
- **Bankroll**: in Slips, **Mark placed** records that you bought a slip and its stake. The Bankroll dialog shows what you staked and won per month and all time, with winnings taken from settled rounds and their published prizes. You can set a monthly spending limit. The slip panel warns above **Save** when the current slip costs more than what's left this month, and marking a slip placed past the limit asks you to confirm.
- **Group play**: in Slips, **Split** records that a ticket was shared, for example 4 shares with 1 of them yours. Bankroll and the spending limit then count only your part of the stake and winnings, and **Copy split** copies what each share costs (and won) to send to the group, or **WhatsApp** opens it ready to send.
- **Results due**: when every match of a coupon you kept has finished (2½ hours after the last kickoff) and results are still missing, a reminder appears with **Enter results**, which opens that round in Results.
- **Reminders & updates** (opt-in, all off by default):
  - a notification about 2 hours and again 15 minutes before a real coupon's first kickoff;
  - automatic results lookups once a kept round has finished (at most every 3 hours per round; your own entries are never overwritten), with a notification when they're in;
  - automatic odds refreshes every 3 hours while a real coupon is open, which feed the drift tracker.

  Browsers run these only while the app is open, including a background tab or the installed app. A reminder whose time passed while the app was closed is skipped, not sent late. Where notifications are blocked or unsupported, reminders appear as messages in the app.
- **Backup and restore** (Slips → Backup): download your slips, strategy history, rounds, spending limit and prize pools as one JSON file, and restore it on any device. Restoring merges: nothing is deleted, the most recently updated copy of each slip or round wins, and settings only fill in what the device doesn't have yet.
- **Results & settlement** (plus **Fetch results**, which looks up full-time scores and SportPesa's published bonus payouts with Gemini search grounding, fills only kicked-off legs you haven't entered, and shows its sources): once matches kick off, enter the official results per leg, or paste a code like `1X21X2…` or score lines like `Arsenal 2-1 Chelsea`. Every saved slip on that coupon is graded: correct picks, best tier reached, and the exact number of combination lines landing at each tier. Add the published prize per line and the round's winnings are worked out. Real coupons you import are kept, so you can still settle them after kickoff.
- **Find odds / Refresh odds**: on a loaded real coupon, one button looks up current 1X2 market odds for the matches that haven't kicked off. It fills legs that had no odds and records any price moves for the drift tracker. Your picks stay as they are; press Generate again to use the new prices.
- **Odds drift tracker**: timeline from publication to now. Each import of a real coupon (live, OCR or text), and each Refresh odds, records the prices it sees, adding a new point whenever a price has moved. Recorded history is kept in LocalStorage until a week after kickoff.
- **Coupon health**: a 0–100 score covering rule compliance, completeness, double placement, slump exposure and upset concentration.
- **Output**: SMS 79079 codes (multi-line slips expand to one SMS per line, since SMS takes one pick per leg), a **WhatsApp** message (opens WhatsApp ready to send to a chat or group, and ends with a link that loads the picks), Telegram markdown (with a country flag per fixture), JSON (`sportspredicta.coupon/v1`), CSV, a printable ticket (Print, PNG or SVG), and a **share link**. On phones, **Share…** opens the phone's own share sheet. The share link carries the whole coupon and picks inside its URL fragment, so opening it loads the slip in the recipient's browser and nothing is uploaded.
- **Strategy history**: every Generate is logged with its strategy, doubles, lines, stake and win chance. It's in the Slips dialog under *Strategy history*, where you can re-apply any run made on the current coupon. History is kept on the device and synced to Firestore when you're signed in.
- **Persistence**: the session auto-saves to LocalStorage and is restored on reload. A saved coupon that has already kicked off is replaced with the upcoming round. Signed-in users' slips sync to Firestore.

## Appearance

The button left of Import cycles between **automatic** (follows the phone or computer), **light** and **dark**. The choice is
remembered and applied before the page draws, so there is no flash of the wrong colours. Colours are CSS variables in
`src/index.css`; the dark set keeps text at 4.5:1 contrast or better, and the charts read the same variables.

## Language: English and Kiswahili

Switch between **EN** and **SW** in the top bar. The choice is remembered on the device, and phones set to Kiswahili open in
Kiswahili the first time. Every screen and dialog is translated, including error messages and the slip checks. Exports (SMS
codes, Telegram text, CSV, JSON and the printed ticket) stay in English, because they are shared with others and the SMS format
is fixed by SportPesa. Background notifications (coupon closing, results found) follow the chosen language.

The dictionary is a separate download, fetched only when Kiswahili is chosen (phones get a one-tap SW/EN button in the top bar), so English visitors never load it.

Translations live in `src/i18n/sw.ts`, keyed by the English text. A test fails if any text shown through `t()` has no Kiswahili
entry, or if a placeholder such as `{n}` is missing from a translation. The Kiswahili was written for this app and should be
reviewed by a native speaker; corrections only need edits to `sw.ts`.

## Data sources and honesty notes

- **Importing a real coupon.** Live search, screenshots and pasted text all add to one list in the Import dialog, so they can be combined.
  - **Screenshots:** a phone screen shows only part of a 17-match coupon, so add several. You can pick them at once or add more later; repeats are merged.
  - **Missing odds:** SportPesa's jackpot coupon usually prints no odds. Fixtures without odds are kept, never given invented odds, and shown as *no odds*; strategies treat them as evenly matched and all make the same pick there, so Compare and Consensus don't report agreement or hedges that would only reflect placeholder prices. Insights leaves those legs out of its odds-based figures, and the odds-drift tracker records nothing for them until real odds are added. **Find market odds** looks up current 1X2 prices (SportPesa first, then other bookmakers).
  - **Times:** kickoffs without a timezone are read as Nairobi time, and a misread year (for coupons that print only day and month) is corrected.
- **Sample coupon.** On first load each jackpot shows a sample coupon anchored to the current calendar (MJP on Sat/Sun, Midweek on Tue/Wed, always in the future). It is labelled as a sample. Use **Import** to load the real coupon by live search, screenshot OCR or pasted text.
- **Live search** (`POST /api/fixtures/live`) asks Gemini with Google Search grounding for the upcoming coupon on ke.sportpesa.com. Past kickoffs are filtered on both the server and the client, and grounding sources are shown. A search can still return wrong data, so check the preview before loading.
- **Form, H2H and odds drift.** Coupon sources rarely supply recent results and never supply head-to-head records. On a real coupon without them the app says *No form data*: it shows no invented results, raises no slump warnings, and the model uses market prices alone (the form adjustment only applies when real form exists). The sample coupon keeps illustrative form and H2H, modelled from market strength and labelled as such. In the odds-drift chart, points are observed wherever the coupon was imported. Only the stretch before the first import is modelled, and it is bridged onto the first observed price.
- **Backtesting** runs on *My rounds* (coupons you settled in Results, plus past rounds you added) or a clearly labelled *simulated* archive. Simulated results are drawn from market prices, so the market always looks well calibrated there; judge accuracy on real rounds. You can also import verified results as a JSON array (or `{ rounds: [...] }`) of `{ kind, id, date, fixtures: [{home, away, odds?}], results, payouts: {tier: KES} }`. `results` may map fixture ids or leg numbers (`"1"`–`"17"`) to `"1"`, `"X"` or `"2"`, or be a code such as `"1X21X2…"`.

Probabilities are estimates. Nothing here guarantees a winning ticket. Bet responsibly · 18+.

## Offline and installable

- **Installable:** the app ships a web app manifest and 192/512 px icons (including a maskable icon), so phones can install it to the home screen.
- **Offline:** a service worker (`public/sw.js`, production builds only) caches the app shell, the content-hashed bundles and Google Fonts. Because the coupon, picks, saved slips, results and history live in LocalStorage, every tool keeps working offline, including dialogs never opened before, since their code is prefetched when the app is idle.
- **Network-only:** `/api/*` is never cached. Live search, OCR, fetching results and cloud sync need a connection, and say so when offline.
- **Updates:** a new deploy installs in the background, and the app offers *Reload to update*. It never switches versions mid-session on its own. `sw.js` and the manifest are served with `Cache-Control: no-cache`, and `/assets/*` as immutable.

On Android, once the welcome guide is dismissed, an **Install** banner offers to add the app to the home screen (shown only when the phone supports it, until installed or dismissed). Coupon screenshots are scaled down on the phone before upload when they are large (to fit 1280×2400, as JPEG): a typical 3–6 MB screenshot is sent as under 1 MB. If the phone's storage for the app fills up, the odds-drift history is dropped first to make room (it rebuilds from later refreshes); if a save still fails, the app says so rather than showing "Saved". Deleting a saved slip (in Slips) or a round (in Backtest, Manage my rounds) offers **Undo**; a restored slip keeps its placed status and stake. **Reset to sample** first saves your own picks on a real coupon as a slip, "Before reset". Opening a shared slip link first saves your own picks for that jackpot (if you had a real coupon with picks) as a slip, "Before the shared link", so they are never lost. With the phone's **Data Saver** on, the app skips downloading every dialog in the background; each still loads, and is cached for offline use, the first time it is opened.

## Resilience

- If the first match of the current coupon kicks off while the app is open, a notice says the coupon has closed and offers to import the next round.
- Fixtures imported without a kickoff time show *Time TBC* instead of an invented countdown. Results can still be entered for them.
- An error boundary replaces a crashed view with a recovery screen. *Reset session* clears only the working coupon and picks; saved slips, results and history stay.
- Dialogs are code-split and load on first open, which keeps the initial bundle small.
- Focus is trapped inside dialogs while they are open.

## Server protection

- **Rate limit:** `/api/fixtures/*` is limited per client (20 requests a minute by default) and returns `429` with `Retry-After`.
- **Live-search cache:** results are reused for 10 minutes per jackpot (`X-Cache: HIT`). Send `refresh: true`, or use *Search again* in Import, to bypass it.
- **Timeouts:** Gemini calls give up after 60 seconds and return `504`.
- **Security headers:** `nosniff`, `X-Frame-Options: DENY`, a strict referrer policy and a locked-down `Permissions-Policy`.
- **Request limits:** malformed JSON returns `400` and oversized bodies `413`, rather than a misleading upstream error. Pasted coupon text is capped at 20,000 characters, which also stops very large pastes from reaching the Gemini fallback.
- **Scaling note:** the rate limiter and cache live in memory per server process. Put a shared limiter in front if you scale out.

## API

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/health` | | `{ ok, gemini, time }` |
| POST | `/api/fixtures/live` | `{ kind: "MJP17" \| "MID13", refresh?: boolean }` | `{ fixtures, sources }` |
| POST | `/api/fixtures/ocr` | `{ image: base64 \| dataURL, mimeType }` (PNG/JPEG/WebP, ≤ 8 MB) | `{ fixtures }` |
| POST | `/api/fixtures/results` | `{ kind, fixtures: [{ home, away, kickoff }], refresh?: boolean }` | `{ matches: [{ index, homeGoals, awayGoals, status }], payouts, sources }` |
| POST | `/api/fixtures/prizes` | `{ kind, refresh?: boolean }` | `{ pools: { "17": 419000000, … }, sources }`: this draw's advertised pools, cached for an hour |
| POST | `/api/fixtures/odds` | `{ fixtures: [{ home, away, kickoff }] }` | `{ odds: [{ index, home, draw, away, bookmaker? }], sources }` |
| POST | `/api/fixtures/parse` | `{ text }` | `{ fixtures, engine: "local" \| "gemini" }` |

## Project layout

```
server.ts               Express entry (Vite middleware in dev, static dist in prod)
server/app.ts           API routes
server/gemini.ts        Gemini live search, vision OCR, text parsing
src/domain/             Pure, fully tested logic: rules, odds, form/slumps, strategies,
                        optimiser, hedging, health, simulator, backtest, drift, parser, exports
src/components/         Top bar, coupon grid, slip panel, views, modals, D3 charts
src/hooks/              Session state and restore, modals, auth and slips, clock
src/lib/                Firebase (lazy), LocalStorage, API client
```

## Tests

`npm test` runs the Vitest suite. CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every pull request and every push to `main`. The tests cover permutation math and rule validation, coupon health, slump detection and the Filter by Slump column, modal state and dialogs, strategies and consensus, the optimiser (checked against brute force), hedging coverage, SMS/Telegram/JSON/CSV formats, the text parser, date grounding, the simulator, backtesting, odds drift, results grading and parsing, share links, the slip portfolio (against brute force), undo/redo and keyboard picking, strategy history, league flags, server rate limiting, caching and timeouts, the results lookup, the error boundary and the dialog focus trap, service-worker routing and the update handshake, offline handling, palette contrast in light and dark themes (WCAG AA), automated accessibility rules (axe-core) on the main screen and every dialog, translations, session restore, App integration and the API routes.
