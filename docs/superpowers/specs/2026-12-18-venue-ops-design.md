# venue-ops: show-night planner — design

Date: 2026-12-18. Status: draft for approval.

## Intent

A portfolio project for jobs in live entertainment and sports venue management. The owner is in talks to work at Arrowhead Stadium, so the tool must read as something a head of events there would actually open.

The user is a **venue operator / head of events**. They do not set ticket prices (promoters, artists and teams do). They decide how to run each show night: staffing, parking, gates, food and beverage, premium areas. Public resale prices are the best free daily signal of how big and how early a crowd will be, so the tool turns that signal (plus weather and competing events) into an ops plan.

## Who sees what

A web page they check when they want. No emails or alerts in v1.

```
[ Arrowhead Stadium ▾ ]  [ T-Mobile Center ]              Updated 6:05 am
-----------------------------------------------------------------------
Upcoming
 Sun Dec 21  Patriots at Chiefs   ████████░░ HIGH    $212 low, ▲18% 7d
 Sat Dec 27  49ers at Chiefs      █████████░ PEAK    $260 low, ▲9% 7d
 Sat Jan  9  Raiders at Chiefs    ██████░░░░ NORMAL  $140 low, ▼4% 7d
-----------------------------------------------------------------------
[ What-if ]
```

Click a show to see its ops brief:
- the demand score and what drove it (price vs. 7 days ago, listing count trend, weather at start time, competing events that night)
- recommendations: staffing level, gate-open time, parking lot opening and fill timing (no parking prices: Chiefs parking is presold at set prices, and downtown garages near T-Mobile Center are run by others), F&B order level and mix (e.g. hot drinks in cold weather), premium areas open or not
- a short plain-English brief written by Gemini that cites only the numbers shown

**What-if mode:** the user picks a venue, date, start time, a demand level for the act or opponent, a temperature and precipitation, and whether a big event competes nearby. The page computes the score and recommendations in the browser, and can ask the Worker for an AI brief. It exists because Arrowhead has no events between mid-January and the 2027 NFL schedule release (around May).

## Goals

- Two venues at launch: GEHA Field at Arrowhead Stadium and T-Mobile Center. Venue picker; adding a venue means adding one config entry.
- Daily refresh with no servers to run, free to host.
- Transparent: every number traces to a stored input; the scoring formula and venue assumptions are documented in the README.
- Its own repo and README case study, added as a row to the Tools table in the `portfolio` repo's README (`JAYDEEMM/portfolio`, `README.md`).

## Non-goals (v1)

- Booking advisor (which open dates to fill, what rental fee). Planned as phase 2, a second page reusing the demand score.
- Setting ticket prices.
- Machine-learning model. There is no labeled attendance to train on: T-Mobile Center does not publish attendance and Chiefs games are always near capacity.
- Alerts, logins, multiple users.

## Anti-goals

- Anything that looks official: no Chiefs, Arrowhead or T-Mobile logos or brand styling. The page and README say "Unofficial demo built on public data."
- Recommendations that cannot be explained. If a number can't be traced to an input and a documented rule, it doesn't ship.
- AI text that invents facts. The brief may only use numbers in the data it is given (same rule as ff-scout).

## Constraints and findings

- **No price API key exists yet.** kc-live-intel's daily run logs "No TICKETMASTER_KEY, skipping Ticketmaster" and "No SEATGEEK_CLIENT_ID, skipping SeatGeek". The resale signal needs a SeatGeek client ID (its events API returns lowest/average price and listing count). Ticketmaster Discovery only gives face-value ranges. The owner must request keys; until one exists, the score runs without the price inputs and the page says so.
- **Price history only exists from the day collection starts.** Snapshots must start as early as possible; the Dec 21, Dec 27 and Jan 9 Chiefs games are the only Arrowhead events until fall 2027.
- Calendar source: kc-live-intel publishes `https://jaydeemm.github.io/kc-live-intel/events.json` daily (MLB/ESPN schedules, venue sites, Visit KC). Arrowhead appears as "GEHA Field at Arrowhead Stadium".
- Weather: Open-Meteo (keyless), the same approach as ff-scout's forecast source.
- Competing events: same-day events within 3 hours at venues holding 5,000+, the rule kc-live-intel's `overlaps.mjs` already uses.

## Approaches considered

1. **New `venue-ops` repo, same stack as kc-live-intel** — static page on GitHub Pages, daily GitHub Action, Cloudflare Worker for on-demand AI. No servers, free, its own case study. Modeling in JavaScript is clunkier than Python. **Chosen** by the owner.
2. New pages inside kc-live-intel — fewest moving parts, but buries an ops tool inside an event map; one portfolio item instead of two.
3. Python + Streamlit — better modeling libraries and ff-scout reuse, but free apps sleep (~30 s wake) and look generic.

## How it works (decided)

- **Daily GitHub Action** (morning, Central time):
  1. Read kc-live-intel's `events.json`; keep events at configured venues.
  2. If a SeatGeek key is set, save today's price snapshot per event to `data/snapshots/YYYY-MM-DD.json` (lowest price, average price, listing count). Committed to the repo so history accumulates.
  3. Fetch weather for each event within the forecast window.
  4. Compute each event's demand score and recommendations; write `data/briefs.json`.
  5. Ask Gemini for each event's brief (precomputed once a day, so page loads cost nothing). If Gemini fails, write a template brief from the same numbers.
  6. Deploy the page.
- **Build order (owner's call: full two-venue tool, no near deadline; ordering is the designer's call):** the snapshot job ships first so price history starts accumulating, then scoring, page, briefs, what-if, Worker. Dec 21 will have at most a few snapshots and no 7-day trend; the page shows "not enough history" rather than a trend.
- **Demand inputs never depend on price alone (designer's call):** every event also gets a draw input that needs no key: for sports, opponent quality and rivalry from public standings/schedule data; for concerts, a tier set by hand in a small config file. Price inputs add to the score when a SeatGeek key exists. So the tool is complete even if no key ever arrives.
- **What the score means differs by venue (owner's decision):** at Arrowhead, where every game is near capacity, the score is game-day intensity relative to Arrowhead's own normal: how early fans arrive, tailgate size, per-head F&B spend. A cold Sunday Patriots game scores high; a mild game against a weak opponent scores lower. At T-Mobile Center the score is expected crowd size, because turnout varies. Each venue profile names which mode it uses.
- **Scoring is one JavaScript module**, used by both the Action and the browser (what-if), so the two never disagree. It is a weighted, rule-based score 0–100 mapped to tiers (Low / Normal / High / Peak), with each input's contribution recorded for the "what drove it" display.
- **Venue profiles** in one config file: capacity, gate count, parking spaces, staffing baseline per tier, F&B baseline. Every figure has a source or is marked "assumption" in the file and README.
- **Cloudflare Worker** for what-if AI briefs only, copied from kc-live-intel's `chat-worker` pattern (origin allow-list, rate limit, key kept server-side).
- **AI provider:** Gemini (free tier), matching the owner's other projects.
- Tests alongside modules, as in kc-live-intel (`*.test.mjs`).

## Left to the builder

- Exact score weights and tier cut-offs (document them).
- Venue profile figures, researched from public sources and labeled.
- Page styling within the anti-goals above.
- Worker rate limits.
