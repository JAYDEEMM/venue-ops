# venue-ops booking page: routing-gap finder — design

Date: 2026-12-21. Status: draft for approval. Builds on `2026-12-18-venue-ops-design.md` (the show-night planner, live at jaydeemm.github.io/venue-ops). This is the "booking advisor" that design listed as phase 2.

> **Update, 2026-12-21:** the data source is now the SeatGeek Platform API (`sg.mjs`, secret `SEATGEEK_CLIENT_ID`), not Ticketmaster. Ticketmaster's developer sign-up needs a business email account, which the owner doesn't have. Same rules, same page; "Ticketmaster" below reads as "SeatGeek".

## Intent

The portfolio owner is aiming at live-entertainment venue jobs, Arrowhead Stadium in particular. The show-night planner covers operations. This page covers **booking**: the user is a **venue booker** at GEHA Field at Arrowhead Stadium or T-Mobile Center, and the decision is *which touring acts could we land, and which of our open dates should we offer them?*

Bookers already watch tours that route near their market. The page does that watching every day from public tour dates and hands them a pitch list.

## Who sees what

A second page, `booking.html`, linked from the planner's header, with the same venue switcher. Each venue gets the view that fits how its shows are booked:

**T-Mobile Center: near-term routing gaps.** Arena tours route city to city with days off between. When a tour plays a regional city, has 1 or more days off, then plays another city, and KC is roughly on the way, the venue can offer a date in that gap.

```
[ GEHA Field at Arrowhead Stadium ]  [ T-Mobile Center ]        Updated 6:05 am
-------------------------------------------------------------------------------
Routing gaps near KC (next 12 months)
 Artist X     Denver Sat Mar 6 → (3 days off) → Chicago Wed Mar 10
              KC detour +120 mi · plays 15–20k rooms · open: Sun Mar 7, Mon Mar 8
              [Pitch note]
 Artist Y     ...
```

**Arrowhead: stadium tours passing the region with no KC date.** Stadium tours book 12–18 months out and only a handful play each year, so a "gap next week" view is empty. The useful view is every stadium tour in the next 18 months that plays within the region but not KC, with its regional dates and the Arrowhead dates nearest to them that are open and avoid the NFL season (Sept–Jan home games come from the calendar; dates beyond the published schedule are marked "NFL schedule not yet released").

Each row opens a short pitch note written by Gemini from the row's facts, with the same number check and template fallback as the planner's briefs.

## Goals

- Both venues on one page, using the planner's venue switcher and `venues.json`.
- Daily refresh in the existing GitHub Action, free to run, inside Ticketmaster's free limits.
- Every claim on a row traces to Ticketmaster data or the KC calendar; the gap and detour rules are documented in the README.
- The venue-ops README presents one venue toolkit: operations (planner) and booking (this page).

## Non-goals

- Artist draw or ticket sales by market (not public).
- Contacting agents, holds, offers or deal terms.
- Venues other than the two configured ones (config allows more later).
- Tours that already have a KC-area date: they're listed as excluded counts only, not as pitches.

## Anti-goals

- Anything that looks official or claims a relationship with an artist, agent or venue. Same "Unofficial demo built on public data." footer.
- Pitch notes that invent facts: the number check applies.
- Recommending a date the venue already has an event on.

## Constraints and findings

- **Data source:** Ticketmaster Discovery API (events with artist "attractions", venue, date, location). Free key, self-serve and instant at developer.ticketmaster.com. Limits: 5,000 calls a day, about 5 a second, and at most 1,000 results per search. The owner does not have a key yet; kc-live-intel also starts using it once the `TICKETMASTER_KEY` secret is set.
- **Nationwide search is too big.** Two steps instead: (1) find candidate tours from events at a fixed list of regional arenas and stadiums; (2) for each candidate artist, fetch their full tour by attraction id. A few hundred calls a day.
- **Ticketmaster gives no venue capacity.** The regional venue list is a hand-made config file with each venue's capacity and a source, and it is also what decides "arena tier" vs "stadium tier".
- **KC calendar:** kc-live-intel's published `events.json` (already used by the planner) says which dates each KC venue is taken.
- **Tours not sold on Ticketmaster are invisible.** README says so.

## Approaches considered

1. **Booking page inside venue-ops** — reuses the venue switcher, config, daily Action and Gemini plumbing; delivers the planner's planned phase 2, so the case study reads as one toolkit. Grows one README instead of adding a pinned repo. **Chosen** by the owner.
2. Separate `tour-gaps` repo — one more pinned project, but duplicates config, workflow and AI setup that would drift.
3. Both — dropped: costs more than either, adds nothing for a reader.

## How it works (decided)

- **Regional venues config** (`regional-venues.json`): arenas (about 8,000–25,000) and stadiums (40,000+) within about 500 miles of KC, each with Ticketmaster venue id, city, lat/lon, capacity and source. Arena tier feeds T-Mobile Center; stadium tier feeds Arrowhead. Each venue in `venues.json` names the tier it books.
- **Daily job** (added to the existing workflow, after the planner build):
  1. For each regional venue, fetch its music events for the next 18 months → candidate artists.
  2. For each candidate artist, fetch their full upcoming tour.
  3. Drop artists with any date within 50 miles of KC (already coming).
  4. Find opportunities (rules below), check dates against the KC calendar, write `data/booking.json`.
  5. Pitch notes: Gemini per row from its facts, number-checked, template fallback (reuse `brief.mjs` helpers).
- **Gap rule (arena tier):** consecutive tour dates A and B where A or B is a regional city, there is at least one day off between them, and the KC detour is at most 300 miles (straight-line A→KC→B minus A→B). Offer dates are the days strictly between A and B when the venue has no event that day.
- **Stadium rule:** any stadium-tier tour with a regional date in the next 18 months and no KC date. Suggest up to 3 open Arrowhead dates (Fri/Sat/Sun) within 10 days of the nearest regional date, skipping Chiefs home dates.
- **Fit:** show the capacities of the venues the tour plays (from the regional config when known; "size unknown" otherwise).
- **Arrowhead season (designer's call):** no suggested dates from Sept 1 to Jan 31. Stadium concerts during the football season are rare (field and turnaround), and the 2027 schedule isn't out until about May, so specific home dates can't be avoided in advance. Chiefs home dates in the calendar are skipped too, for any that fall outside that window (playoffs).
- **Calendar horizon (designer's call):** kc-live-intel's calendar currently ends 2027-11-15. Dates past its last event are never called "open"; they show as "calendar not available, confirm availability".
- **Gap length (designer's call):** 1 to 4 days off counts as a routing gap. Longer breaks are leg breaks, not routing gaps, and are skipped.
- **Regional city (designer's call):** any tour date within 500 miles (straight line) of KC, whether or not its venue is in `regional-venues.json`. Capacity shows when the venue is in that file, otherwise "size unknown". The config is only used to find candidate tours and to set tier.
- **Before a Ticketmaster key exists (designer's call):** `booking.html` ships with an empty state ("Waiting for tour data: add the TICKETMASTER_KEY secret") and the job skips cleanly, as the price snapshot does.
- **Call budget (designer's call):** the booking job stops at 2,000 Ticketmaster calls a run, leaving the rest of the 5,000 daily limit for kc-live-intel. Pitch notes are written for at most 25 rows a run (soonest first); other rows get the template note.
- **Shared code:** scoring-free; new pure modules (`routing.mjs`) with tests, same zero-dependency Node 22 setup. The page imports nothing from the build scripts it doesn't need.

## Left to the builder

- The regional venue list itself (researched, each with a source).
- Exact Ticketmaster query parameters and paging.
- Page styling, consistent with the planner.
- Ordering of rows (e.g. by soonest gap, then smallest detour).
