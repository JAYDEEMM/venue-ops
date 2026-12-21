# Sponsorship page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fifth venue-ops page, `sponsorship.html`, that recaps each sample sponsor's season at a venue — impressions and media value by asset, delivered and projected, value-to-fee per show — with a renewal note and in-browser edits to model an offer.

**Architecture:** Pure math in `sponsor-rules.mjs` (shared by build and browser) turns per-show inputs and `sponsors.json` into sponsor cards. `broadcasts.mjs` looks up each Chiefs game's networks from ESPN and caches them. `sponsorship.mjs`, called by the daily build, gathers delivered shows (archived plans) and projected shows (upcoming plans), computes cards, adds Gemini renewal notes, and writes `data/sponsorship.json`. Run of show gains sponsor PA cues. The page renders cards and recomputes them in the browser when edited.

**Tech Stack:** Node 22 ES modules, zero dependencies, `node --test`; GitHub Actions + Pages; ESPN public summary API; Gemini REST free tier.

**Spec:** `docs/superpowers/specs/2026-12-22-sponsorship-design.md`

## Global Constraints

- Zero dependencies. Node 22. Tests with `node --test`, `*.test.mjs` beside the code.
- Sample sponsors only. Every sponsor name starts with `Sample `; none echoes a venue partner (no `Telecom`, `Wireless`, `Health Plan`, `GEHA`, `T-Mobile`). The page shows a `Sample sponsors` badge.
- Every number in `sponsors.json` sits in a `{ "value": …, "source": "assumption", "note": "…" }` object.
- Event types are run-of-show's: `nfl`, `stadium-concert`, `concert`, `arena-sports`, `event` (use `eventType` from `ros-rules.mjs`).
- Display rounding: dollar values to the nearest $10,000 (`$1,630,000`); impressions to 3 significant figures (`341,000`, `31.2M`); ratio to 2 significant figures (`1.4×`).
- Ratio = (media value ÷ counted shows) ÷ (fee ÷ typical season shows). No ratio when counted shows < 3. Coverage text `based on N of a typical M shows`.
- Seasons: Arrowhead Sept 1 – Jan 31 (the one containing today, else the next); T-Mobile Center the calendar year of today. Tracking began 2026-12-21 (first archived plan); delivered shows before that don't exist.
- Renewal note: Gemini from facts only, `numbersOk`, template fallback; it may state the ratio only when the ratio is shown. 4 s pause between Gemini calls.
- ESPN errors carry only the status (`Error('ESPN 503')`); a failed lookup means broadcast 0 for that game, with `broadcast: null`.
- Footer: "Unofficial demo built on public data. Not affiliated with any artist, agent, team, venue or brand. Sponsors, fees and rates are samples and assumptions."

## Review Focus

1. A sponsor whose assets apply to no counted show (e.g. NFL-only assets in Feb–Aug): card shows zero counted shows, no ratio, no NaN or Infinity, and says why.
2. A Chiefs game whose ESPN lookup fails or has no national network: broadcast impressions 0 or regional, never NaN; the "How this is counted" section says broadcast is missing for that game.
3. Browser edits (fee 0, removing every asset, adding an asset type that doesn't apply at this venue): recompute without NaN, and the note switches to the edited template.
4. A show in both archived plans and upcoming plans (show day itself): counted once, as delivered only after its date has passed.
5. The renewal note never contains a number not in its facts, and never a ratio when the card shows none.

---

### Task 1: Sponsor config and value math

**Files:**
- Create: `sponsors.json`, `sponsor-rules.mjs`, `sponsor-rules.test.mjs`

**Interfaces:**
- `sponsors.json` = `{ assets: { <type>: { label, reach, cpm, broadcastCpm?, onBroadcast: bool, appliesTo: [eventType] } }, fill: { <slug>: { <tier>: {value} } }, viewers: { "national-prime": {value}, "national-day": {value}, "regional": {value} }, typicalShows: { <slug>: {value} }, sponsors: { <slug>: [ { id, name, fee: {value}, assets: [ { type, perShow } ] } ] } }`. Three sample sponsors per venue; Arrowhead has at least one `nfl`-only asset and one broadcast asset; T-Mobile at least one asset applying to all T-Mobile types.
- `sponsor-rules.mjs` exports:
  - `seasonWindow(slug, today) -> { start, end, label }`.
  - `assetLine(asset, shows, config, venue) -> { type, label, perShow, shows: n, inVenue, broadcast, value }` (in-venue = capacity × fill[slug][tier] × reach × perShow, summed over shows the asset applies to; broadcast = viewers[show.broadcast] × perShow for `onBroadcast` assets, 0 when `show.broadcast` is null; value = inVenue/1000×cpm + broadcast/1000×broadcastCpm).
  - `sponsorCard(sponsor, shows, config, venue) -> { id, name, fee, assets: assetLine[], delivered: totals, projected: totals, value, counted, typical, ratio: number | null, coverage }`. `shows` items: `{ id, date, type, tier, broadcast: 'national-prime' | 'national-day' | 'regional' | null, delivered: bool }`. `counted` = shows where at least one of the sponsor's assets applies.
  - `money(n)`, `count(n)`, `ratioText(r)` display helpers per Global Constraints.
  - `templateNote(card, venueName) -> string`.
  - `noteFacts(card, venueName) -> string` (includes the ratio line only when `ratio !== null`).

- [ ] **Step 1: Write failing tests** in `sponsor-rules.test.mjs`:
  - `seasonWindow picks the NFL season or the calendar year`: arrowhead `2026-12-21` → `2026-09-01`..`2027-01-31`; arrowhead `2027-03-10` → `2027-09-01`..`2028-01-31`; tmobile `2026-12-21` → `2026-01-01`..`2026-12-31`.
  - `assetLine counts in-venue and broadcast impressions only where the asset applies`: an nfl-only broadcast asset over one `nfl` show (national-prime) and one `concert` show → shows 1, exact in-venue and broadcast from config values.
  - `assetLine treats a missing broadcast as zero`.
  - `sponsorCard splits delivered and projected and computes the per-show ratio`.
  - `sponsorCard shows no ratio under 3 counted shows and never NaN with no shows or fee 0`.
  - `money, count and ratioText round as the page shows`: `1634567` → `$1,630,000`; `341234` → `341,000`; `31234567` → `31.2M`; `1.3642` → `1.4×`.
  - `noteFacts leaves out the ratio when there is none; templateNote passes numbersOk against noteFacts`.
  - `sponsors.json names are samples and every number is an assumption`.
- [ ] **Step 2: Run** `node --test sponsor-rules.test.mjs` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `sponsors.json` and `sponsor-rules.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add sponsors.json sponsor-rules.mjs sponsor-rules.test.mjs && git commit -m "feat: sponsorship value math"`

### Task 2: Broadcast lookup

**Files:**
- Create: `broadcasts.mjs`, `broadcasts.test.mjs`

**Interfaces:**
- `broadcastKind(summary, time) -> 'national-prime' | 'national-day' | 'regional' | null`: `header.competitions[0].broadcasts`; any `isNational` or `market.type === 'National'` → national, prime when start time ≥ 19:00 Central, else day; otherwise any TV entry → `regional`; none → `null`.
- `lookupBroadcasts(events, cache, { fetchFn = fetch, pause = 250 }) -> cache`: for each `espn-` event without a cache entry (or with a `null` entry older than 1 day), GET `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=<id without espn->`; store `{ kind, networks: [shortName], checked: ISO }`. Errors log `ESPN <status>` and store `kind: null`.

- [ ] **Step 1: Write failing tests**: national prime (MNF `ESPN`/`ABC`, 19:15) → `national-prime`; national day (15:25 `FOX`, `market.type: 'National'`) → `national-day`; local-only → `regional`; no broadcasts → `null`; `lookupBroadcasts` skips cached games, retries a stale `null`, records `kind: null` on a 503 and the warning says only `ESPN 503`.
- [ ] **Step 2: Run** `node --test broadcasts.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `broadcasts.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add broadcasts.mjs broadcasts.test.mjs && git commit -m "feat: broadcast lookup"`

### Task 3: Build step and run-of-show tie-in

**Files:**
- Create: `sponsorship.mjs`, `sponsorship.test.mjs`
- Modify: `build.mjs`, `ros.mjs`, `ros.test.mjs`

**Interfaces:**
- `sponsorship.mjs` exports:
  - `seasonShows(slug, plans, upcoming, broadcasts, config, today) -> show[]`: delivered = archived plans at `slug` with `date < today` inside the season; projected = upcoming at `slug` with `date >= today` inside the season, minus ids already delivered; each mapped to the Task 1 show shape with `type` from `eventType` and `broadcast` from the cache.
  - `buildSponsorship({ plans, upcoming, venues, config, rosConfig, broadcasts, today, key, model, fetchFn, pause }) -> { updated, trackingSince: '2026-12-21', venues: { <slug>: { season, shows, sponsors: [card + { note, noteSource }] } } }`.
  - `safeSponsorship(...)` → null and `console.warn('Sponsorship skipped: …')` on throw.
  - `sponsorCues(slug, type, config) -> [{ key, cue, owner: 'Production and PA', at }]`: one cue per sponsor with a `pa-read` asset that applies to `type` (`PA read: Sample Bank (sample sponsor)`, at `start-20`), and one Guest services cue per `run-of-show-mention`.
- `ros.mjs`: `buildRunOfShow` takes optional `sponsors` config; appends `sponsorCues` rows (source `template`, reason `sample sponsor`).
- `build.mjs`: after the run of show, `lookupBroadcasts` with `data/broadcasts.json`, then `safeSponsorship` → `data/sponsorship.json`; log `Wrote sponsorship for N sponsors (M AI notes)`.

- [ ] **Step 1: Write failing tests** in `sponsorship.test.mjs` and `ros.test.mjs`:
  - `seasonShows counts show day once and as projected until it has passed`.
  - `seasonShows keeps only the season`.
  - `buildSponsorship writes a card per sample sponsor at each venue, notes number-checked` (stub Gemini returns a note with an invented number → template).
  - `buildSponsorship never puts a ratio in a note when the card has none`.
  - `safeSponsorship returns null instead of throwing`.
  - `sponsorCues adds a kickoff PA read to NFL sheets only` and `buildRunOfShow adds sponsor cues when given sponsors`.
- [ ] **Step 2: Run** `node --test sponsorship.test.mjs ros.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement**; wire into `build.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass. Run `node build.mjs` without `GEMINI_API_KEY` — Expected: sponsorship and broadcasts written; inspect one Arrowhead card. Restore `data/` afterwards (keep a copy in the scratchpad for Task 4).
- [ ] **Step 5: Commit** `git add sponsorship.mjs sponsorship.test.mjs build.mjs ros.mjs ros.test.mjs && git commit -m "feat: sponsorship build step"`

### Task 4: Page, edits, links and workflow

**Files:**
- Create: `sponsorship.html`, `sponsorship-page.mjs`, `sponsorship-page.test.mjs`
- Modify: `index.html`, `booking.html`, `after.html`, `run-of-show.html`, `style.css`, `.github/workflows/deploy.yml`

**Interfaces:**
- `sponsorship-page.mjs` exports `applySponsorEdits(sponsor, edits, config) -> sponsor` (`edits = { fee?, removed: [type], added: [{ type, perShow }], perShow: { type: n } }`; unknown asset types ignored; fee < 0 → 0) and `pickVenue`.
- Page: venue switcher, `Sample sponsors` badge, season label and "tracking since Dec 21, 2026", one card per sponsor (fee, value, ratio and coverage or "Not enough shows yet for a ratio (N of a typical M)", delivered/projected lines, asset table, renewal note with AI-written/Template/Template (edited) badge), edit form per card (fee, per-show counts, remove, add from asset types), Reset, "How this is counted" `<details>` listing every assumption with its note and any game with missing broadcast data. Empty state `Waiting for the first build.`
- Links `Sponsorship →` from the four other pages; this page links to all four.
- `deploy.yml`: version sed for `sponsorship-page.mjs` and `style.css` in `sponsorship.html`; collect copies `sponsorship.html sponsorship-page.mjs sponsor-rules.mjs sponsors.json` and `{ cp data/sponsorship.json _site/data/ 2>/dev/null || true; }`.

- [ ] **Step 1: Write failing tests**: `applySponsorEdits changes the fee and per-show counts`, `removes and adds assets, ignoring unknown types`, `clamps a negative fee to 0`, and `an edited card recomputes without NaN when every asset is removed` (via `sponsorCard`).
- [ ] **Step 2: Run** `node --test sponsorship-page.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** page, CSS, links, workflow.
- [ ] **Step 4: Run** `node --test` — Expected: all pass. Browser check on the `venue-ops` preview (port 8766) with the Task 3 output copied into `data/` (deleted afterwards): both venues, ratio or "not enough shows", edit fee / remove / add persist across reload and recompute, note badge switches to Template (edited), Reset, How this is counted, 375 px no horizontal overflow, crosslinks on all five pages, no console errors.
- [ ] **Step 5: Commit** `git add sponsorship.html sponsorship-page.mjs sponsorship-page.test.mjs index.html booking.html after.html run-of-show.html style.css .github/workflows/deploy.yml && git commit -m "feat: sponsorship page"`

### Task 5: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Add a "Sponsorship: season value recap" section after the run-of-show section: sample sponsors and why, impressions in venue and on broadcast, media value from CPMs, per-show ratio and coverage, asset event types, browser edits to model a renewal, renewal note behind the number check, run-of-show PA cues. Add the live link to the header line, `data/broadcasts.json` and `data/sponsorship.json` to the build line, and update the test count to the real `node --test` total.
- [ ] **Step 2: Run** `node --test` and `grep -c "sponsorship.html" README.md` — Expected: all pass; ≥1.
- [ ] **Step 3: Commit** `git add README.md && git commit -m "docs: sponsorship page in README"`
