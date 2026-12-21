# Run-of-show page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fourth venue-ops page, `run-of-show.html`, that builds a printable, department-by-department run of show for each upcoming show from the planner's plan, with light edits saved in the browser.

**Architecture:** Pure rules (`ros-rules.mjs`) turn an event, its plan and a cue template (`run-of-show.json`) into timeline rows. The daily build calls `ros.mjs`, which adds PA scripts (Gemini, number-checked, policy-checked, template fallback) and writes `data/runofshow.json`. The page (`run-of-show-page.mjs`) renders rows, merges localStorage edits, filters by department and prints.

**Tech Stack:** Node 22 ES modules, zero dependencies, `node --test`; GitHub Actions + Pages; Gemini REST free tier.

**Spec:** `docs/superpowers/specs/2026-12-22-run-of-show-design.md`

## Global Constraints

- Zero dependencies. Node 22. Tests with `node --test`, `*.test.mjs` beside the code.
- Departments, exact strings and order: `Parking`, `Gates and security`, `Concessions`, `Guest services`, `Production and PA`.
- Event types: `nfl`, `stadium-concert`, `concert`, `arena-sports`, `event`.
- Times are 24-hour `HH:MM` strings in data, shown with `clock()` from `recommend.mjs`. Rows sort by time; rows past midnight sort after the evening.
- Plan-driven times (`lotsOpen`, `gatesOpen`, `start`) equal the planner's `recs` exactly and are `locked: true`.
- Every number in `run-of-show.json` carries `"source": "assumption"`.
- PA scripts: shows in the next 14 days get one Gemini call each (`geminiText`, JSON), each script must pass `numbersOk` against its facts and must not mention venue policies (regex `/\b(bags?|prohibited|re-?entry|smok\w*|vap\w*|weapons?)\b/i`); otherwise template. Templates say "please follow the posted venue policies". 4 s pause between calls. Model `GEMINI_MODEL` or `gemini-3.5-flash-lite`.
- Edits live only in `localStorage`, key `ros:<slug>|<date>|<title>|<n>` (n = 1-based order of that title at that venue that day).
- Footer: "Unofficial demo built on public data. Not affiliated with any artist, agent, team or venue."
- No new secrets. The build step already has `GEMINI_API_KEY`.

## Review Focus

1. A show with no start time: every row shows an offset label ("start − 90 min"), nothing shows "NaN" or a wrong clock time, and the page shows a banner.
2. Two shows the same day at one venue: the second sheet gets the changeover cues only when its lots would open before the first show ends; a single show never does.
3. Saved edits after the plan changes: edits to surviving rows apply, edits to vanished rows are dropped and counted, locked times never take an edited value.
4. Gemini fails, returns bad JSON, invents a number, or states a policy: that script falls back to the template; the build never fails because of it.
5. Egress cues after midnight (late concert): times wrap to `00:15`, sort after the evening rows, and print as `12:15 AM`.

---

### Task 1: Cue templates and timeline rules

**Files:**
- Create: `run-of-show.json`, `ros-rules.mjs`, `ros-rules.test.mjs`

**Interfaces:**
- Produces `run-of-show.json` = `{ durations: { <type>: { value: minutes, source } , "arena-sports-session": {...} }, sportsWords: [..], eventWords: [..], types: { <type>: [ { id, cue, owner, at, script? } ] } }`. `at` is `lotsOpen`, `gatesOpen`, `start`, `end`, or `<base>±<minutes>` (e.g. `start-7`, `gatesOpen-30`, `end+15`). `script` is `gates`, `safety` or `weather`. Cue lists are the builder's call; each type has at least 8 cues, covers all five departments, and has one `lotsOpen`, one `gatesOpen` and one `start` cue.
- Produces in `ros-rules.mjs`:
  - `DEPARTMENTS` (array, spec order).
  - `eventType(event, config) -> type`: `arrowhead` + (`id` starts `espn-` or title ends `at Kansas City Chiefs`) → `nfl`; other `arrowhead` → `stadium-concert`; `tmobile` title matching a sports word → `arena-sports`, an event word → `event`, else `concert`.
  - `addMinutes(hhmm, n) -> 'HH:MM'` (wraps past midnight).
  - `rowsFor(event, recs, result, config, venue) -> row[]`, row = `{ key, time: 'HH:MM' | null, offset: string | null, cue, owner, source: 'plan' | 'template' | 'plan-added', reason: string | null, locked: boolean, script: string | null }`. Base times: `lotsOpen`/`gatesOpen` from `recs`, `start` = `event.time`, `end` = start + duration (`arena-sports-session` when the title has `session` or `tournament`). TBA start: `time: null`, `offset` like `start − 90 min` (lots and gates offsets from the venue tier's `lotsOpenHrs`/`gatesOpenMin`). Plan-added rows: each `fnbNotes` entry → Concessions (`Stock extra hot drinks` at the halftime/intermission cue time; `water and ice` at gates open; rain note at gates open), `premiumOpen: false` → Guest services `Premium areas stay closed` at gates open, tier `High` or `Peak` → Parking `Open overflow lot` at lots open; each with `reason` (`cold night (plan)`, `rain (plan)`, `High demand (plan)` …). Sorted by time with the after-midnight rule.
  - `sortRows(rows, startTime)`: rows whose time is earlier than lots open by more than 6 h count as next day.
  - `changeover(first, second, rowsSecond, config) -> row[]`: if `second.recs.lotsOpen` < first's end, replace the `lotsOpen` row's cue with `Lots stay open from the earlier show` (still locked, time kept), add `Clear and re-sweep` (Gates and security) at first's end and `Doors reopen` (Gates and security) at `second.recs.gatesOpen`.
  - `showKey(event, events) -> string` per Global Constraints.

- [ ] **Step 1: Write failing tests** in `ros-rules.test.mjs`:
  - `eventType sorts shows into templates`: Patriots ESPN game → `nfl`; Arrowhead `Sample Stadium Tour` → `stadium-concert`; `2027 Big 12 Women's Basketball` → `arena-sports`; `WIN for KC - Women's Sports Awards` → `event`; `Phoebe Bridgers` → `concert`.
  - `rowsFor copies plan times exactly and locks them`: event 19:15, recs lots 15:15 gates 17:45 → rows keyed to `lotsOpen`, `gatesOpen`, `start` have those times and `locked: true`; every other row `locked: false`.
  - `rowsFor covers every department for every type` (loop over types with a sample event).
  - `rowsFor adds plan-driven cues with reasons`: fnbNotes `['Stock extra hot drinks']`, premiumOpen false, tier `High` → three `plan-added` rows with the expected owners and non-null reasons.
  - `rowsFor without a start time shows offsets, never clock times`: event time null → every row `time: null`, `offset` matches `/^(start|lots open|gates open) [−+] \d+ min$|^at (start|lots open|gates open)$/`.
  - `addMinutes wraps past midnight and sortRows keeps late egress last`: `addMinutes('23:50', 25)` → `'00:15'`; a concert at 20:00 → last row time `00:xx` sorts last.
  - `changeover adds re-sweep only when lots open during the earlier show`: TSO 15:00 then 19:30 (second lots 15:30) → cues present; 11:00 then 19:30 with lots 16:30 after first ends → unchanged.
  - `showKey numbers same-title shows on one day`: TSO 15:00 → `tmobile|2026-12-29|Trans-Siberian Orchestra|1`, 19:30 → `…|2`.
  - `every template number is marked as an assumption`.
- [ ] **Step 2: Run** `node --test ros-rules.test.mjs` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `run-of-show.json` and `ros-rules.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add run-of-show.json ros-rules.mjs ros-rules.test.mjs && git commit -m "feat: run-of-show rules"`

### Task 2: PA scripts and the build step

**Files:**
- Create: `ros.mjs`, `ros.test.mjs`
- Modify: `build.mjs`

**Interfaces:**
- Consumes: Task 1; `geminiText`, `numbersOk` from `brief.mjs`; `clock`.
- Produces in `ros.mjs`:
  - `scriptFacts(event, recs, weather) -> string` (venue, show, date, start, gates, lots, staff not included, weather line only when `fnbNotes` or precip).
  - `templateScripts(event, recs, weather) -> { gates, safety, weather? }` — each passes `numbersOk` against `scriptFacts`, mentions "please follow the posted venue policies" in `safety`, none matches the policy regex.
  - `scriptPrompt(facts) -> string` (asks for JSON `{ "gates": "...", "safety": "...", "weather": "..." }`, no venue policies, no numbers not in the facts).
  - `checkScripts(text, facts, fallback) -> { scripts, source: 'ai' | 'template' }`: per script, keep AI text only if it parses, passes `numbersOk` and not the policy regex; else that script's template. `source` is `ai` if any AI script survived.
  - `buildRunOfShow(out, { venues, config, today, key, model, fetchFn, pause = 4000 }) -> { updated, shows: [{ id, key, slug, title, date, time, type, rows, scripts, scriptSource }] }`: rows from `rowsFor`, changeover applied per venue/day in start order, scripts by Gemini for `date <= today + 14`, else templates.
- `build.mjs`: after briefs are written, `writeFileSync('data/runofshow.json', buildRunOfShow(out, …))`; log `Wrote N runs of show (M AI scripts)`. `out` events carry `input.weather` already.

- [ ] **Step 1: Write failing tests** in `ros.test.mjs`:
  - `templateScripts pass the number check and state no policies`.
  - `checkScripts keeps good AI scripts`.
  - `checkScripts swaps out a script with an invented number` (the others kept).
  - `checkScripts swaps out a script that states a venue policy` (e.g. "Clear bags only").
  - `checkScripts falls back on bad JSON or null`.
  - `buildRunOfShow asks Gemini only for shows in the next 14 days` (stub `fetchFn` counts calls; pause 0).
  - `buildRunOfShow applies changeover on a two-show day` (TSO pair).
  - `buildRunOfShow without a key uses templates and makes no calls`.
- [ ] **Step 2: Run** `node --test ros.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `ros.mjs`; wire into `build.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass. Run `node build.mjs` without `GEMINI_API_KEY` — Expected: `Wrote N runs of show (0 AI scripts)`; `data/runofshow.json` has a show for every event in `data/briefs.json`. Restore `data/` with `git checkout -- data` afterwards (the build output is not part of this commit).
- [ ] **Step 5: Commit** `git add ros.mjs ros.test.mjs build.mjs && git commit -m "feat: run-of-show build step"`

### Task 3: Page, edits, print, links and workflow

**Files:**
- Create: `run-of-show.html`, `run-of-show-page.mjs`, `run-of-show-page.test.mjs`
- Modify: `index.html`, `booking.html`, `after.html`, `style.css`, `.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: `data/runofshow.json` (Task 2), `DEPARTMENTS`, `clock`.
- Produces in `run-of-show-page.mjs`:
  - `applyEdits(rows, edits) -> { rows, dropped }`. `edits = { changed: { <key>: { time?, cue?, note? } }, deleted: [key], added: [row] }`. Locked rows ignore `time`. Keys not in `rows` count in `dropped` (changed + deleted). Added rows get `edited: true`, changed rows get `edited: true`. Result sorted with `sortRows`.
  - `timeLabel(row) -> string`: `clock(row.time)` or `row.offset`.
  - `forDepartment(rows, dept) -> rows` (`All` returns every row).
  - `pickVenue` (duplicated, as on the other pages).
- Page: venue switcher, show picker (`<select>`, soonest first, default first show), department tabs (buttons, `aria-pressed`), table Time · Cue · Owner · Note, PA scripts in `<details>` under their row with an AI-written/Template badge, `+ Add cue` (time, cue, owner select), inline edit (`contenteditable` off; use a small form per row opened by an Edit button), Delete, `Reset to plan`, banner when the show has no start time (`Start time not set: times are shown as offsets from the start.`) and when edits were dropped (`N of your edits no longer match the plan and were removed.`). Print button calls `window.print()`; print CSS hides nav, buttons and forms, and with `All` breaks a page per department. Empty state when the file is missing: `Waiting for the first build.`
- Links `Run of show →` from the three other pages; this page links back to all three.
- `deploy.yml`: versioning sed for `run-of-show-page.mjs` in `run-of-show.html` and `style.css` in it; collect step copies `run-of-show.html run-of-show-page.mjs ros-rules.mjs run-of-show.json` and `{ cp data/runofshow.json _site/data/ 2>/dev/null || true; }`.

- [ ] **Step 1: Write failing tests** in `run-of-show-page.test.mjs`:
  - `applyEdits changes text and unlocked times and marks rows edited`.
  - `applyEdits never changes a locked time`.
  - `applyEdits drops and counts edits to rows that no longer exist`.
  - `applyEdits adds and deletes rows and keeps time order`.
  - `timeLabel shows clock time or the offset`.
  - `forDepartment filters by owner and All keeps every row`.
- [ ] **Step 2: Run** `node --test run-of-show-page.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** page, CSS (screen + `@media print`), links, workflow.
- [ ] **Step 4: Run** `node --test` — Expected: all pass. Browser check on the `venue-ops` preview (port 8766) after `node build.mjs` (restore `data/` afterwards): both venues, show picker, department tabs, a TBA show's banner and offsets, a two-show day's changeover, edit/add/delete persist across reload, locked time not editable, Reset to plan, print preview via `window.matchMedia('print')` emulation or checking print CSS rules apply, 375 px no horizontal overflow, all crosslinks, no console errors.
- [ ] **Step 5: Commit** `git add run-of-show.html run-of-show-page.mjs run-of-show-page.test.mjs index.html booking.html after.html style.css .github/workflows/deploy.yml && git commit -m "feat: run-of-show page"`

### Task 4: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Add a "Run of show: the show-day sheet" section after the after-show section: what it builds and from what, the five departments, locked plan times, browser-only edits, two-show-day changeover, PA scripts (Gemini for the next 14 days, number and policy checks, templates), cue offsets as assumptions. Add the live link to the header line and update the test count to the real `node --test` total.
- [ ] **Step 2: Run** `node --test` and `grep -c "run-of-show.html" README.md` — Expected: all pass; ≥1.
- [ ] **Step 3: Commit** `git add README.md && git commit -m "docs: run-of-show page in README"`
