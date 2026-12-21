# After-show page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third venue-ops page, `after.html`, that shows what fans said about how each recent show ran, by operations topic, next to the plan the planner published that morning.

**Architecture:** The planner build archives each show-day plan. A new daily job (`after.mjs`) reads Reddit and Bluesky posts for shows 1–3 days old, labels them by keyword and then with one Gemini call per show, counts by topic in code, and writes `data/after.json`. The page renders that file. No post text or usernames are stored.

**Tech Stack:** Node 22 ES modules, zero dependencies, `node --test`; GitHub Actions + Pages; Gemini REST (free tier); Reddit OAuth (script app, password grant); Bluesky XRPC (app password).

**Spec:** `docs/superpowers/specs/2026-12-22-after-show-design.md`

## Global Constraints

- Zero dependencies. Node 22. Tests with `node --test`, files named `*.test.mjs` beside the code.
- Never store or publish post text or usernames. `data/after.json` and `data/plans/*.json` hold no `text`, `author` or handle fields.
- Secrets: `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`, `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USERNAME`, `REDDIT_PASSWORD`, `GEMINI_API_KEY`. Never log them; request errors carry only the source and HTTP status, e.g. `Error('Reddit 401')`.
- Topics, exact strings and order: `Parking and traffic`, `Entry and lines`, `Concessions`, `Restrooms`, `Staff and security`, `Seats and sound`, `Other venue`. Tones: `complaint`, `neutral`, `praise`.
- Search window: show day 00:00 through next day 23:59:59, America/Chicago.
- Shows processed: saved plans dated 1 to 3 days before today (Central). Older shows keep their last result. Page shows the last 30 days.
- Max 150 posts per show after the keyword pass.
- Gemini: model from `GEMINI_MODEL` or `gemini-3.5-flash-lite`; 4 s pause between calls; summary passes `numbersOk`; template fallback.
- Reddit links trimmed to `https://www.reddit.com/comments/<post id>/_/<comment id>` (or `https://www.reddit.com/comments/<post id>` for a post). Bluesky posts are counted, never linked.
- Job runs on schedule and manual runs only (`if: github.event_name != 'push'`), `continue-on-error`, with a warning step.
- Footer copy as on the other pages: "Unofficial demo built on public data. Not affiliated with any artist, agent, team or venue."
- Reddit User-Agent: `script:venue-ops:v0.1` (generic; no account names in requests beyond the token call).

## Review Focus

1. Gemini returns malformed JSON, fewer labels than posts, or an unknown topic: affected posts keep keyword labels or map to `Other venue`/`neutral`; the show is never dropped.
2. One source fails (bad credentials, 5xx): the other source still produces the show, and the page names the missing source.
3. A post timestamped near midnight Central on a DST-change day, or between two back-to-back shows at one venue: counted once, for the right show.
4. A re-run on day 2 or 3 replaces that show's counts instead of adding to them; shows older than 3 days are not refetched; shows older than 30 days are dropped.
5. Post text never reaches `data/after.json`, logs or the page, including through the Gemini summary.

---

### Task 1: Plan archive and after-show config

**Files:**
- Modify: `build.mjs`
- Create: `after-config.json`
- Test: `build.test.mjs`

**Interfaces:**
- Produces: `archivePlans(out, today, dirUrl) -> string[]` (ids written). File `data/plans/<id>.json` = `{ id, slug, title, venue, date, time, url, result: { score, tier }, recs }`.
- Produces: `after-config.json` = `{ topics: { "<topic>": [keyword, ...] }, complaint: [word...], praise: [word...], venues: { "<slug>": { names: [..], subreddits: [..], gameThreads: "<sub>" | null } } }`. `arrowhead`: names `["Arrowhead", "GEHA Field"]`, subreddits `["kansascity"]`, gameThreads `"KansasCityChiefs"`. `tmobile`: names `["T-Mobile Center"]`, subreddits `["kansascity"]`, gameThreads `null`. Keyword lists are the builder's call (spec leaves them open); every topic except `Other venue` has at least 5.

- [ ] **Step 1: Write failing tests** in `build.test.mjs`:
  - `archivePlans writes a plan only for events dated today`: two events (today, tomorrow) into a temp dir → returns `[todayId]`, file exists with `result.tier` and `recs.gatesOpen`, has no `brief` and no `input` keys.
  - `archivePlans never overwrites the morning plan`: write once, call again with a changed `recs.staff` → returns `[]`, file still has the first `staff`.
  - `after-config lists every topic but Other venue with keywords`: read `after-config.json`; topics keys equal the seven topics minus `Other venue` (order kept); each has ≥5 lowercase keywords.
- [ ] **Step 2: Run** `node --test build.test.mjs` — Expected: FAIL (`archivePlans` not exported).
- [ ] **Step 3: Implement** `archivePlans` in `build.mjs` (use `existsSync`; `mkdirSync` recursive); call it in `main()` after `briefs.json` is written with `new URL('./data/plans/', import.meta.url)`; log `Archived N show-day plans`. Write `after-config.json`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add build.mjs build.test.mjs after-config.json && git commit -m "feat: archive show-day plans"`

### Task 2: After-show rules

**Files:**
- Create: `after-rules.mjs`, `after-rules.test.mjs`

**Interfaces:**
- Consumes: plan files (Task 1), `after-config.json`.
- Produces:
  - `TOPICS` (array, 7, spec order), `TONES` (array).
  - `centralDayStart(date: 'YYYY-MM-DD') -> number` (ms UTC of 00:00 America/Chicago; use `Intl.DateTimeFormat` `timeZoneName: 'shortOffset'`).
  - `showWindow(plan) -> { since: ISO, until: ISO }` (since = day start; until = day start of date+2 minus 1 ms).
  - `assignOwners(posts, plans) -> Map<planId, post[]>`: dedupe by `post.id`; a post goes to the plan at `post.venue` with the latest `since` ≤ `post.at` whose window contains it.
  - `keywordLabel(text, config) -> { topic, tone } | null` (null when no topic keyword; first matching topic in `TOPICS` order; tone `complaint` if any complaint word, else `praise` if any praise word, else `neutral`; whole-word, case-insensitive).
  - `redditLink(postId, commentId?) -> string`.
  - `countTopics(labeled) -> [{ topic, posts, complaints, praise }]` in `TOPICS` order, only topics with posts > 0; drops `not venue`.
  - `plannedText(topic, recs) -> string` using `clock` from `recommend.mjs`: Entry and lines → `Gates 5:45 PM · 2,800 staff`; Parking and traffic → `Lots 3:15 PM`; Concessions → `standard F&B` plus `fnbNotes` joined `; `; Staff and security → `2,800 staff`; others → `—`. Missing times → `start time TBA`.

- [ ] **Step 1: Write failing tests**:
  - `centralDayStart handles both offsets`: `2026-12-27` → `Date.parse('2026-12-27T06:00:00Z')`; `2027-07-04` → `Date.parse('2027-07-04T05:00:00Z')`.
  - `showWindow spans show day and the next day across a DST change`: plan dated `2027-03-13` → since `2027-03-13T06:00:00.000Z`, until `2027-03-15T04:59:59.999Z`.
  - `assignOwners counts a post once on back-to-back nights`: plans A (Dec 27) and B (Dec 28) at tmobile; post at `2026-12-28T15:00:00Z` → only in B; post at `2026-12-27T20:00:00Z` → A; duplicate id → counted once; post at arrowhead → neither.
  - `keywordLabel finds topic and tone`: `'waited forever at the gate, terrible'` → `{ topic: 'Entry and lines', tone: 'complaint' }`; `'parking was a breeze'` → parking, `praise` (if `breeze` in praise list); `'what a game'` → `null`.
  - `keywordLabel matches whole words only`: a word containing a keyword as a substring (e.g. `gateway`) → `null`.
  - `redditLink trims to ids`: `('abc')` → `https://www.reddit.com/comments/abc`; `('abc','xyz')` → `https://www.reddit.com/comments/abc/_/xyz`.
  - `countTopics drops not-venue and keeps topic order`.
  - `plannedText maps plan fields to topics`, including `start time TBA` and `—`.
- [ ] **Step 2: Run** `node --test after-rules.test.mjs` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `after-rules.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add after-rules.mjs after-rules.test.mjs && git commit -m "feat: after-show rules"`

### Task 3: Reddit and Bluesky clients

**Files:**
- Create: `social.mjs`, `social.test.mjs`

**Interfaces:**
- Produces post shape `{ source: 'reddit' | 'bluesky', id, url: string | null, text, at: ms, venue: slug }` (`venue` set by the caller; `text` lives only in memory).
- `blueskyClient({ handle, password, fetchFn = fetch }) -> { search(q, since, until) -> post[] }`: `POST https://bsky.social/xrpc/com.atproto.server.createSession` once (lazily), then `GET https://bsky.social/xrpc/app.bsky.feed.searchPosts?q&since&until&limit=100&cursor` with `Authorization: Bearer`, up to 3 pages. `id` = post `uri`, `url` = `null`, `at` = `Date.parse(record.createdAt)`.
- `redditClient({ clientId, secret, username, password, fetchFn = fetch }) -> { search(sub, q, since, until) -> post[], comments(postId, limit = 100) -> post[] }`: token `POST https://www.reddit.com/api/v1/access_token` (`grant_type=password`, Basic auth), then `https://oauth.reddit.com/r/<sub>/search?q&restrict_sr=1&sort=new&limit=100` filtered to `created_utc` in window; `comments` reads `https://oauth.reddit.com/comments/<id>?limit=<limit>&depth=1&sort=top`. Text = `title + ' ' + selftext` for posts, `body` for comments. `url` via `redditLink`. User-Agent `script:venue-ops:v0.1` on every request.
- Errors: `Error('Bluesky <status>')`, `Error('Reddit <status>')`.

- [ ] **Step 1: Write failing tests** with stub `fetchFn`s (record calls):
  - `bluesky logs in once and pages search results`: 2 pages via `cursor`, then stop → 1 session call, posts with `url: null` and numeric `at`.
  - `bluesky error carries only the status`: session returns 401 → rejects with message exactly `Bluesky 401`; message does not include the password.
  - `reddit search keeps posts inside the window and trims links`: 3 results, 1 outside window → 2 posts, `url` matches `/^https:\/\/www\.reddit\.com\/comments\/\w+$/`.
  - `reddit comments read top-level comments with trimmed links`.
  - `reddit sends the generic user agent on every call` and `reddit error carries only the status` (`Reddit 403`).
- [ ] **Step 2: Run** `node --test social.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `social.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add social.mjs social.test.mjs && git commit -m "feat: Reddit and Bluesky clients"`

### Task 4: Labeling and the after-show job

**Files:**
- Modify: `brief.mjs`, `brief.test.mjs`
- Create: `after.mjs`, `after.test.mjs`

**Interfaces:**
- Consumes: Tasks 1–3.
- `brief.mjs`: extract `geminiText(promptText, { key, model, fetchFn = fetch, json = false }) -> string | null` (sets `responseMimeType: 'application/json'` when `json`); `geminiBrief` keeps its signature and behavior, now built on `geminiText`.
- `after.mjs` produces:
  - `labelPrompt(posts) -> string`: numbered posts, each text cut to 300 chars, asks for a JSON array `[{ "i": n, "topic": "<topic or not venue>", "tone": "<tone>" }]`.
  - `parseLabels(text, posts, keywordLabels) -> { labels, method: 'ai' | 'keyword' }`: invalid JSON → all keyword, method `keyword`; missing `i` → that post's keyword label; unknown topic → `Other venue`; unknown tone → `neutral`.
  - `summaryFacts(show) -> string` (title, date label, per-topic counts, planned text; no post text) and `templateSummary(show) -> string`.
  - `collectPosts({ reddit, bluesky, plan, config }) -> { posts, missing: string[] }`: per venue name, Bluesky `search(name)`; Reddit `search(sub, name)` for each subreddit; if `gameThreads`, `search(gameThreads, 'Game Thread')` plus `'Post Game Thread'`, then `comments` for up to 2 threads in window. A failing source is logged (`console.warn(err.message)`) and listed in `missing`.
  - `buildShow(plan, posts, labels, method, missing) -> show` = `{ id, slug, title, date, url, plan: recs, total, complaints, bySource: { reddit, bluesky }, labels: method, missing, topics: [{ topic, posts, complaints, praise, planned }], links: [{ url, topic, tone }] }` — `links` from Reddit posts only; no `text`.
  - `mergeShows(previous, fresh, today) -> show[]`: fresh replaces same `id`; drop shows dated before today − 30 days; newest first.
  - `main()`: no Reddit and no Bluesky credentials → log `No Reddit or Bluesky credentials, skipping after-show data`, exit 0, write nothing. Else for each plan in `data/plans` dated today−3 … today−1: collect, keep posts with a `keywordLabel` (cap 150, newest first), one Gemini label call, count, one summary call (`numbersOk` via `geminiBrief` with a summary prompt), template fallback. Writes `data/after.json` = `{ updated, sources: { reddit: bool, bluesky: bool }, venues, shows }`.

- [ ] **Step 1: Write failing tests**:
  - `brief.test.mjs`: `geminiText asks for JSON when told` (stub sees `responseMimeType`); existing `geminiBrief` tests still pass.
  - `parseLabels falls back to keyword labels on bad JSON` (method `keyword`).
  - `parseLabels fills a missing label from keywords and maps unknown topics to Other venue`.
  - `buildShow counts in code and never stores post text`: `JSON.stringify(show)` does not contain any input post text; `total`/`complaints` match labels; Bluesky posts in counts, not in `links`.
  - `collectPosts keeps going when one source fails`: Bluesky stub throws `Bluesky 401` → Reddit posts returned, `missing` = `['bluesky']`.
  - `mergeShows replaces a re-run show and drops shows older than 30 days`.
  - `summaryFacts holds no post text and templateSummary passes numbersOk against it`.
- [ ] **Step 2: Run** `node --test after.test.mjs brief.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `geminiText` refactor, then `after.mjs`.
- [ ] **Step 4: Run** `node --test` — Expected: all pass. Run `node after.mjs` with no secrets — Expected: the skip line, exit 0.
- [ ] **Step 5: Commit** `git add brief.mjs brief.test.mjs after.mjs after.test.mjs && git commit -m "feat: after-show job"`

### Task 5: Page, links and workflow

**Files:**
- Create: `after.html`, `after-page.mjs`, `after-page.test.mjs`
- Modify: `index.html`, `booking.html`, `style.css`, `.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: `data/after.json` (Task 4), `pickVenue` pattern from `booking-page.mjs` (duplicate it, as booking did).
- `after-page.mjs` exports `showText(show) -> { title, meta, rows: [{ topic, posts, complaints, planned }], sources, labels, missing }`:
  - `meta` = `Sun, Dec 27 · 41 posts about the venue · 22 complaints`.
  - `sources` = `31 Reddit, 10 Bluesky (Bluesky posts are counted, not linked)` (omit the parenthesis when 0 Bluesky).
  - `labels` = `Labels: AI-written` or `Labels: keyword fallback`.
  - `missing` = `Bluesky unavailable this run` style text or `null`.
- Page: same header/venue switcher as booking; links `← Show-night planner` and `Booking`; per show a table (Topic · Posts · Complaints · Planned), summary with AI-written/Template badge, `<details>` "Posts" listing Reddit links by topic and tone. Empty states: no file → `Waiting for fan posts: add the Bluesky or Reddit secrets.`; file but no shows at venue → `No shows in the last 30 days yet.`
- `index.html` and `booking.html` get a crosslink `After the show →` to `after.html`.
- `deploy.yml`: step `Read fan posts` (id `after`, after the booking step, `if: github.event_name != 'push'`, `continue-on-error: true`, env all 7 secrets) + `Warn if after-show failed`; version sed adds `after-page.mjs` in `after.html` and `style.css` in `after.html`; collect step copies `after.html after-page.mjs` and `{ cp data/after.json _site/data/ 2>/dev/null || true; }`.

- [ ] **Step 1: Write failing tests** in `after-page.test.mjs` for `showText`: meta line; sources with and without Bluesky; labels text both ways; `missing` text; rows keep topic order.
- [ ] **Step 2: Run** `node --test after-page.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** page, links, CSS, workflow.
- [ ] **Step 4: Run** `node --test` — Expected: all pass. Browser check on the `venue-ops` preview (port 8766) with a temporary `data/after.json` fixture (never committed): both venues, empty states, details open, 375 px no horizontal overflow, all three crosslinks. Delete the fixture.
- [ ] **Step 5: Commit** `git add after.html after-page.mjs after-page.test.mjs index.html booking.html style.css .github/workflows/deploy.yml && git commit -m "feat: after-show page"`

### Task 6: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Add an "After the show: what fans said" section after the booking section: what the page shows, the two sources, keyword pass then Gemini labels (free tier; both sources' text is sent, without usernames), counts by code, plans archived on show day, Bluesky counted but not linked, no post text stored. Add the live link to the header line. Add `node after.mjs` to "Run it yourself", the six new secrets to the secrets line (note: Reddit password grant needs a dedicated account without 2FA), and update the test count to the real `node --test` total.
- [ ] **Step 2: Run** `node --test` and `grep -c "after.html" README.md` — Expected: all pass; ≥1.
- [ ] **Step 3: Commit** `git add README.md && git commit -m "docs: after-show page in README"`
