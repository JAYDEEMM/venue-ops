# venue-ops: a five-page toolkit for running a venue

**Live:** [show-night planner](https://jaydeemm.github.io/venue-ops/) · [booking](https://jaydeemm.github.io/venue-ops/booking.html) · [after the show](https://jaydeemm.github.io/venue-ops/after.html) · [run of show](https://jaydeemm.github.io/venue-ops/run-of-show.html) · [sponsorship](https://jaydeemm.github.io/venue-ops/sponsorship.html)

> Unofficial demo built on public data. Not affiliated with the Kansas City Chiefs, GEHA Field at Arrowhead Stadium, T-Mobile Center or any team or venue.

![The five pages: show-night planner, booking, run of show, sponsorship and after the show](assets/screenshot.jpg)

## The five pages

Each page answers one question a venue team asks, for GEHA Field at Arrowhead Stadium and T-Mobile Center. They share one daily build, one set of venue figures and one plan per show, so their numbers never disagree.

| Page | For | It answers |
| --- | --- | --- |
| [Show-night planner](https://jaydeemm.github.io/venue-ops/) | Head of events | How big is this show night, and how should we staff, open and stock for it? |
| [Booking](https://jaydeemm.github.io/venue-ops/booking.html) | Venue booker | Which touring acts pass near Kansas City with an open date we could fill? |
| [After the show](https://jaydeemm.github.io/venue-ops/after.html) | Head of events | What did fans say about parking, entry, concessions and the show? |
| [Run of show](https://jaydeemm.github.io/venue-ops/run-of-show.html) | Head of events and department leads | What happens when on show day, and who owns each cue? |
| [Sponsorship](https://jaydeemm.github.io/venue-ops/sponsorship.html) | Partnerships team | What did each sponsor's season deliver, and how does it compare with the fee? |

## Show-night planner: demand and the plan

A venue's head of events doesn't set ticket prices, but they live with what those prices say. A show reselling well above face value means a full house, early arrivals and long concession lines. A soft one means you can run lighter. This page turns public signals into a plan for each show night: how many staff, when to open lots and gates, how much food and beverage to stock, and whether to open premium areas.

It covers two venues that need different questions answered:

- **T-Mobile Center** (crowd mode): turnout really varies, so the score estimates **how many** people come.
- **GEHA Field at Arrowhead Stadium** (intensity mode): Chiefs games are always near capacity, so a crowd score would say "full" every time. The score instead rates **game-day intensity** against Arrowhead's own normal: how early fans arrive, tailgate size and per-head spend.

### What you can do

- Pick a venue and see every upcoming show with a demand gauge, tier (Low, Normal, High, Peak) and price trend.
- Open a show for its plan, a short brief, and a table showing exactly which inputs moved the score and by how much.
- Use **What-if** to plan a date that isn't on the calendar yet (Arrowhead has nothing between the end of the season and the next schedule release). Change the opponent or act, temperature, rain or nearby events and the plan updates instantly.

## Booking: routing-gap finder

[`booking.html`](https://jaydeemm.github.io/venue-ops/booking.html) answers the booker's question: which touring acts could we land, and which of our open dates should we offer them? Each venue gets the view that fits how its shows are booked.

- **T-Mobile Center: routing gaps.** Arena tours travel city to city with days off between shows. The page lists tours that play within 500 miles of KC and have 1 to 4 days off before their next stop, where routing through KC adds at most 300 miles (straight line). It shows the days in that gap when T-Mobile Center has nothing booked. Longer breaks are breaks between legs of the tour, so they're skipped.
- **Arrowhead: stadium tours that skip KC.** Stadium tours book 12 to 18 months out, so the page lists every stadium tour in the next 18 months that plays the region but not KC. For each, it suggests up to 3 open Friday, Saturday or Sunday dates within 10 days of the nearest regional show. Nothing is suggested from September through January, because stadium concerts are rare during football season and the next Chiefs schedule comes out around May.

Every row shows the room sizes the tour plays, so you can judge fit, plus a pitch note. The pitch note is written by Gemini behind the same number check as the briefs, with a template fallback. Tours with any date within 50 miles of KC are left out and only counted. A date after the last event in the KC calendar is never called open; it shows "calendar not available, confirm availability".

**Where the data comes from.** Searching every music event nationwide would be far too much, so the job works in two steps:

1. It reads [`regional-venues.json`](regional-venues.json), a list of 15 arenas and 8 stadiums within 500 miles, each with its capacity and a source. It finds the acts booked at those venues.
2. It pulls each act's full tour from the [SeatGeek Platform API](https://platform.seatgeek.com/).

The job runs once a day (not on every push) and stops at 2,000 SeatGeek calls. The same free SeatGeek client id also feeds the planner's price snapshots. One limit: tours not listed on SeatGeek don't appear.

## After the show: what fans said

[`after.html`](https://jaydeemm.github.io/venue-ops/after.html) closes the loop. A day or two after each show, it lists what fans posted about how the venue ran, sorted by topic: parking and traffic, entry and lines, concessions, restrooms, staff and security, seats and sound. Next to each topic it shows what the planner recommended that morning. For example, "Entry and lines: 14 posts, 11 complaints. Planned: gates 1:55 PM, 2,800 staff." The game or the performance itself isn't counted.

- **Saved plans.** The first planner build on show day saves that show's plan to `data/plans/`. Later builds never overwrite it, so fans' posts are always compared with the plan that was actually used.
- **Sources.** Reddit (r/kansascity, plus the Chiefs game-day and post-game threads for Arrowhead) and Bluesky. Each is searched by venue name for the show day and the next day, Central time. Either source alone is enough.
- **Labels.** A keyword pass keeps only posts about running the venue, up to 150 per show. One Gemini call (free tier) per show then labels each post's topic and tone, complaint, neutral or praise. Post text goes to Gemini without usernames. If Gemini fails, the keyword labels stand, and the page says so.
- **Counts are code, not AI.** The totals come from the labels. The short summary is written by Gemini from the counts and the plan only, behind the same number check as the briefs, with a template fallback.
- **Privacy.** No post text or usernames are stored or published. Reddit links are cut down to post and comment ids. Bluesky posts are counted but not linked, because their links contain the poster's handle.

Each show is refreshed for 3 days as posts come in, then frozen. The page keeps 30 days.

## Run of show: the show-day sheet

[`run-of-show.html`](https://jaydeemm.github.io/venue-ops/run-of-show.html) is the sheet a head of events prints on show day and hands to each department lead. It's built from that show's plan, so the times on it always match the planner.

- **Five departments:** Parking, Gates and security, Concessions, Guest services, Production and PA. Print the whole sheet, or one page per department.
- **From the plan:** lots open, gates open and the start time come straight from the plan and are locked. Cues around them follow a template for the event type: NFL game, stadium concert, arena concert, arena sports, or other events like awards nights. The template timings, such as the anthem at 7 minutes before kickoff, live in [`run-of-show.json`](run-of-show.json) and are marked as assumptions.
- **What the plan changes:** a cold night adds a hot-drinks restock at halftime, rain adds a concourse crowding watch, high demand adds an overflow lot, and closed premium areas get a Guest services cue. Each says why.
- **Two shows in one day:** if the second show's lots would open while the first is still on, its sheet says the lots stay open and adds a re-sweep and a doors-reopen cue.
- **No start time yet:** times show as offsets ("start − 90 min") until the start is announced.
- **PA scripts:** Gemini drafts the gate-opening, safety and weather announcements for the next 14 days of shows, from the facts only. Each script must use no number that isn't in the facts and must not state a venue policy, such as bags or re-entry, since the data has none. Any script that fails gets a template instead.
- **Edits:** move a cue, change its text, add a note, delete it, or add your own. Plan times can't be moved. Edits are saved only in your browser, and "Reset to plan" clears them.
- **Sponsor cues:** sample sponsors with a PA read get a cue 20 minutes before the start, and welcome mentions get one at gates open, only on the event types those assets cover.

## Sponsorship: season value recap

[`sponsorship.html`](https://jaydeemm.github.io/venue-ops/sponsorship.html) is for a venue's partnerships team before a renewal meeting: what each sponsor's deal delivered this season, and what that exposure is worth.

- **Sample sponsors only:** real deal terms are private, and estimating real companies' deals on a public page would read as an official report. The sponsors, fees and assets in [`sponsors.json`](sponsors.json) are clearly labeled samples, and every rate is marked as an assumption.
- **Real shows:** delivered shows are the plans saved on show day; projected shows are the upcoming ones in the planner, for the NFL season at Arrowhead and the calendar year at T-Mobile Center. Each show counts once.
- **Impressions:** in-venue = capacity × fill rate for the demand tier × the asset's reach × count per show. Broadcast = viewers for the game's network window, from ESPN's game summary (cached in `data/broadcasts.json`), for assets seen on camera. A game with no network yet counts 0, and the page says which.
- **Media value:** impressions ÷ 1,000 × CPM, per asset. Each asset counts only on the event types it fits: field signage and a PA read before kickoff don't count at a concert.
- **Value to fee, per show:** a fee buys a whole season, so the page compares media value per show with fee ÷ a typical season, scaled to the share of this season's shows the assets fit. It shows coverage ("based on 3 of a typical 10 shows") and no ratio under 3 shows.
- **Model a renewal:** change a fee, an asset's count per show, remove an asset or add one. The card recomputes in the browser, edits are saved only there, and "Reset" restores the sample.
- **Renewal note:** Gemini writes a short note per sponsor from the card's facts only, behind the same number check as the briefs, and never states a ratio the card doesn't show. Otherwise, or once a card is edited, a template note built from the numbers is used.
- **How this is counted:** every rate, reach, fill rate, viewer figure and typical season is listed on the page with its note.

## How it works

Every morning a GitHub Action:

1. Takes a SeatGeek price snapshot (lowest price, average price, listing count) for each upcoming event, when a SeatGeek key is set. Snapshots are committed to `data/snapshots/`, so price history builds up day by day.
2. Reads the Kansas City event calendar published by my [KC Live Intel](https://github.com/JAYDEEMM/kc-live-intel) project.
3. Pulls NFL standings from ESPN and an hourly forecast from Open-Meteo.
4. Scores each event, builds its plan, and asks Gemini for a 3–4 sentence brief. Show-day plans are saved to `data/plans/`, so the after-show and sponsorship pages can look back at them.
5. Builds each show's run of show, looks up Chiefs broadcast networks on ESPN, and writes the sponsorship recap.
6. On the daily run only, not on pushes, finds booking gaps from SeatGeek tour dates and reads fan posts from Bluesky and Reddit for shows that just happened. Each step is skipped cleanly when its key isn't set, and a failure in one never stops the others.
7. Publishes all five pages to GitHub Pages.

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
node --test                 # 184 tests
node snapshot.mjs           # price snapshot (needs SEATGEEK_CLIENT_ID; skips cleanly without it)
node build.mjs              # writes data/briefs.json, data/runofshow.json, data/broadcasts.json and data/sponsorship.json (GEMINI_API_KEY optional: template briefs without it)
node booking.mjs            # writes data/booking.json (needs SEATGEEK_CLIENT_ID, free at seatgeek.com/account/develop)
node after.mjs              # writes data/after.json (needs Bluesky or Reddit credentials; skips cleanly without them)
python3 -m http.server 8766 # then open http://localhost:8766
```

GitHub secrets: `SEATGEEK_CLIENT_ID` (prices and booking), `GEMINI_API_KEY`, `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD` (an app password, not the account password), and `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USERNAME`, `REDDIT_PASSWORD` (a "script" app; the password grant needs a dedicated account without two-factor login). The what-if "Ask AI" button needs the Worker in [`worker/`](worker/README.md).

## What I'd do next

- **Booking:** add each venue's holds and offers, so the page can say which open dates are really open, not just free on the public calendar.
- **After the show:** compare what fans said with the plan, e.g. long entry lines on a night the plan opened gates late.
- **Run of show:** share edits across a team instead of keeping them in one browser.
- **Sponsorship:** keep last season's recap visible through the spring renewal window, and use a venue's real deal terms in place of the samples.
- More venues (Kauffman Stadium, Children's Mercy Park, Starlight). Adding one is a single entry in `venues.json`.
- Replace the assumed venue figures with real staffing and scan-rate data, and fit the weights to it.

## How AI was used to build this

- **Design:** I scoped the project in a design conversation with Claude Code. That's where the decisions in this README came from: who the user is, no parking prices, and intensity versus crowd mode. A separate AI reviewer read the design as a builder would and flagged open questions before any code was written.
- **Build:** Claude Code wrote the implementation plan and the code, test first. I reviewed the decisions and the result.
- **In the product:** Gemini writes the show-night briefs, sorts fan posts into topics, drafts PA scripts and writes sponsor renewal notes. Every one is checked before it's shown: it may use no number that isn't in its facts, PA scripts may not state a venue policy, and renewal notes may not compare season value with the full fee. Anything that fails gets a template instead, and each is labeled "AI-written" or "Template".

Each page's design doc and plan are in [`docs/superpowers/`](docs/superpowers/).
