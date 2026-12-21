# venue-ops: show-night planner

**Live:** [jaydeemm.github.io/venue-ops](https://jaydeemm.github.io/venue-ops/)

> Unofficial demo built on public data. Not affiliated with the Kansas City Chiefs, GEHA Field at Arrowhead Stadium, T-Mobile Center or any team or venue.

![Upcoming Chiefs home games with demand gauges, and the ops plan for one game](assets/screenshot.jpg)

## The problem

A venue's head of events doesn't set ticket prices, but they live with what those prices say. A show reselling well above face value means a full house, early arrivals and long concession lines. A soft one means you can run lighter. This page turns public signals into a plan for each show night: how many staff, when to open lots and gates, how much food and beverage to stock, and whether to open premium areas.

It covers two venues that need different questions answered:

- **T-Mobile Center** (crowd mode): turnout really varies, so the score estimates **how many** people come.
- **GEHA Field at Arrowhead Stadium** (intensity mode): Chiefs games are always near capacity, so a crowd score would say "full" every time. The score instead rates **game-day intensity** against Arrowhead's own normal: how early fans arrive, tailgate size and per-head spend.

## What you can do

- Pick a venue and see every upcoming show with a demand gauge, tier (Low, Normal, High, Peak) and price trend.
- Open a show for its plan, a short brief, and a table showing exactly which inputs moved the score and by how much.
- Use **What-if** to plan a date that isn't on the calendar yet (Arrowhead has nothing between the end of the season and the next schedule release). Change the opponent or act, temperature, rain or nearby events and the plan updates instantly.

## How it works

Every morning a GitHub Action:

1. Takes a SeatGeek price snapshot (lowest price, average price, listing count) for each upcoming event, when a SeatGeek key is set. Snapshots are committed to `data/snapshots/`, so price history builds up day by day.
2. Reads the Kansas City event calendar published by my [KC Live Intel](https://github.com/JAYDEEMM/kc-live-intel) project.
3. Pulls NFL standings from ESPN and an hourly forecast from Open-Meteo.
4. Scores each event, builds its plan, and asks Gemini for a 3–4 sentence brief.
5. Publishes the page to GitHub Pages.

The score and plan come from one module, `score.mjs` and `recommend.mjs`. The daily build, the page's what-if mode and the Worker all use it, so they never disagree.

**AI with guardrails.** Gemini only sees a list of facts. If its brief uses any number that isn't in those facts, or if Gemini fails, the page shows a fixed template brief built from the same facts. Each brief is labeled "AI-written" or "Template".

## The scoring model

The score is a transparent rule-based score, not machine learning. There's no public attendance data to train on: T-Mobile Center doesn't publish attendance, and Chiefs games always sell out. Every event starts at 50:

| Input | Crowd mode (T-Mobile Center) | Intensity mode (Arrowhead) |
|---|---|---|
| Draw: opponent or act, 0–1 | (draw − 0.5) × 50 | same |
| Resale price vs. about a week ago | change, capped at ±50%, × 30 | same |
| Listings falling (selling through) | up to +10 | same |
| Rain or snow at start time | −10 | −8 |
| Below 20 °F | none | −5 |
| Each big event nearby within 3 hours | −5 (floor −10): it pulls people away | +5 (cap +10): traffic and arrival pressure |
| Friday or Saturday | +5 | none |

Score bands: under 35 Low, under 60 Normal, under 80 High, 80+ Peak. The table under each show lists every input with its points, including "not enough history" or "forecast not available yet" when an input can't apply.

**Draw.** For Chiefs games, draw = 0.6 × the opponent's win percentage + 0.4 if the opponent is a rival. Rivals are set in `draw.json`: Raiders, Broncos, Chargers and Bills. For concerts and other events, draw is a level set by hand in `draw.json`. The default is Normal.

**These weights are my own calls.** They're meant to be easy to explain and argue with, not a claim of precision. With a season of price snapshots and real attendance or scan data, they're what I'd fit first.

## Venue figures

Staffing levels, lot and gate opening times, F&B levels and premium-area rules are in `venues.json`. Capacity figures cite Wikipedia. **Every operational figure is marked `"assumption"`**. They're plausible placeholders, not venue data, and the page says so under each plan. Replacing them with a venue's real numbers is a config change, not a code change.

## Run it yourself

Needs Node 22 or later. There are no dependencies.

```bash
node --test                 # 40 tests
node snapshot.mjs           # price snapshot (needs SEATGEEK_CLIENT_ID; skips cleanly without it)
node build.mjs              # writes data/briefs.json (GEMINI_API_KEY optional: template briefs without it)
python3 -m http.server 8766 # then open http://localhost:8766
```

GitHub secrets: `SEATGEEK_CLIENT_ID` and `GEMINI_API_KEY`. The what-if "Ask AI" button needs the Worker in [`worker/`](worker/README.md).

## What I'd do next

- **Booking advisor:** a second page that scores open dates and what competes with them, for deciding which holds to confirm.
- More venues (Kauffman Stadium, Children's Mercy Park, Starlight). Adding one is a single entry in `venues.json`.
- Replace the assumed venue figures with real staffing and scan-rate data, and fit the weights to it.

## How AI was used to build this

- **Design:** I scoped the project in a design conversation with Claude Code. That's where the decisions in this README came from: who the user is, no parking prices, and intensity versus crowd mode. A separate AI reviewer read the design as a builder would and flagged open questions before any code was written.
- **Build:** Claude Code wrote the implementation plan and the code, test first. I reviewed the decisions and the result.
- **In the product:** Gemini writes the briefs, behind the number check described above.

The design doc and plan are in [`docs/superpowers/`](docs/superpowers/).
