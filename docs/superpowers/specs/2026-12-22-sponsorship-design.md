# venue-ops sponsorship page: season value recap — design

Date: 2026-12-22. Status: draft for approval. Fifth page of venue-ops, after the planner, booking, after-show and run-of-show pages.

## Intent

The user is the **venue's partnerships team** at GEHA Field at Arrowhead Stadium or T-Mobile Center. Before a renewal meeting they need to show each sponsor what the deal delivered: how many people saw each asset, what that exposure would have cost as advertising, and how that compares with the fee. Today that recap is assembled by hand from attendance reports and broadcast logs. This page builds it from the shows venue-ops already tracks, and lets the team model a renewal offer by changing fees and assets.

Sponsors are **samples**, clearly labeled. Real deal terms are private, and estimating real companies' deals on a public page would read as an official report about them.

## Who sees what

A page, `sponsorship.html`, linked from the other four, with the same venue switcher.

```
Sponsorship · GEHA Field at Arrowhead Stadium · Season to date + projected     [Sample sponsors]
---------------------------------------------------------------------------------------------
Sample Bank            Fee $1,200,000 (assumed)       Media value $1,630,000     1.4× fee per show (5 of a typical 10 shows)
  Delivered: 3 shows · 205,000 in-venue impressions · 31.2M broadcast impressions
  Projected: 2 more shows · ...
  Asset                         Shows   In venue    Broadcast   Value
  LED ribbon, lower bowl          5     341,000     52.0M       $1,040,000
  PA read before kickoff          5     341,000        —          $68,000
  Concourse booth                 5      85,000        —          $42,000
  Renewal note (AI-written): ...
  [Edit fee and assets]   Edited in this browser · [Reset]
Sample Brewing ...
```

- One card per sample sponsor at the selected venue: fee, media value, value-to-fee ratio, delivered (shows already played) and projected (upcoming shows in the season), a table by asset, and a renewal note.
- Delivered uses shows whose plan was archived on show day; projected uses upcoming shows in the planner.
- A "How this is counted" section lists every rate and assumption with its source.
- Edits: change a fee, remove an asset, add an asset from the asset types list, change an asset's count per show. Saved in the browser (localStorage). "Reset" restores the config. An edited card is marked.

## Goals

- Every count traces to a show the planner tracks; every rate and fee is marked as an assumption.
- Both venues.
- Free, no new secrets; built by the existing daily job.
- The renewal note uses only numbers from the facts (same number check as the briefs).

## Non-goals

- Real sponsors, real fees, or social mentions of brands.
- Contract management, invoicing, or activation scheduling.
- Measuring brand lift or sales (no data).

## Anti-goals

- Anything that names a real company as a sponsor, or looks like an official venue or team report. Sample names only ("Sample Bank", "Sample Brewing", "Sample Health"), a "Sample sponsors" badge, and the usual footer.
- A dollar figure without its formula and assumptions one click away.
- An ROI that looks precise: show ratios to two significant figures and values rounded to the nearest $10,000.

## Constraints and findings

- **Attendance:** the planner has capacity and a demand tier per show, not tickets sold. In-venue impressions = capacity × a fill rate per tier (assumption table) × asset reach (share of attendees who see the asset, per asset type).
- **Broadcast:** ESPN's public game summary (`site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=<id>`) lists each Chiefs game's networks and whether they are national. Viewers per network type (national prime time, national afternoon, regional) are an assumption table. T-Mobile Center events have no broadcast data, so broadcast impressions are 0 there and the page says so.
- **Media value:** impressions ÷ 1,000 × CPM per asset type (assumption table, with a separate broadcast CPM). Sources marked `assumption`.
- **Season:** Arrowhead season = the NFL season the shows belong to (September through January); T-Mobile = calendar year. Delivered starts when plan archiving started (2026-12-21), so early in the project "delivered" is small; the page says when tracking began.
- Gemini free tier: one renewal note per sponsor per day.

## Approaches considered

1. **Sample sponsors on real show data** — the ROI story is complete, with no claims about real companies; no social mentions, since sample brands have none. **Chosen** by the owner.
2. Real naming-rights partners, exposure only — real mention counts, but reads as an official report on real companies, and no ROI without a fee.
3. Both — most complete, most to build, keeps approach 2's risk.

## How it works (decided)

- **Which shows count (designer's call):** a deal covers every event at its venue, but each asset type has an `appliesTo` list of run-of-show event types (`nfl`, `stadium-concert`, `concert`, `arena-sports`, `event`). For example, "PA read before kickoff" and broadcast field signage apply to `nfl` only, while concourse booths apply to everything. The "How this is counted" section lists which event types each asset counts on. The run-of-show cue uses the same rule, so a kickoff PA read never lands on a concert sheet.
- **Value-to-fee on a per-show basis (designer's call):** comparing a full-season fee with a part-season count would understate value for most of the year. So the ratio is media value per counted show ÷ fee per show, where fee per show = fee ÷ a typical season's event count for that asset mix (assumption: Arrowhead 10 home dates; T-Mobile Center 120 events a year). The card also shows coverage, e.g. "based on 5 of a typical 10 shows". It shows no ratio until at least 3 shows count. The renewal note may state the ratio only when it's shown.
- **Fill rates per venue (designer's call):** Arrowhead's tiers measure game-day intensity, not crowd size, so fill rate is a table per venue and tier.
- **Names (designer's call):** no sample name may echo a real venue partner ("Sample Telecom" would read as T-Mobile's deal), so names are generic, such as Sample Bank, Sample Brewing, Sample Health and Sample Motors.
- **Notes after edits (designer's call):** once a card is edited in the browser, its build-time AI note no longer matches, so the page swaps in a template note computed in the browser from the edited numbers, marked "Template (edited)".
- **Config** (`sponsors.json`): asset types (`led-ribbon`, `field-signage`, `pa-read`, `concourse-booth`, `run-of-show-mention`, `naming-zone`) each with reach, CPM, `appliesTo` and whether it shows on broadcast; typical season event counts per venue; fill rate per demand tier; viewers per broadcast type; and per venue a list of sample sponsors with fee and assets (type, per-show count). All numbers marked `assumption`.
- **Broadcast lookup:** the daily build fetches the ESPN summary once per Chiefs game and caches networks in `data/broadcasts.json` (games don't change networks often); failures leave broadcast at 0 for that game, with a note.
- **Build:** writes `data/sponsorship.json` per venue: shows used (delivered and projected), per-sponsor per-asset impressions and value, totals, ratio, and the renewal note (Gemini from facts only, number-checked, template fallback).
- **Page:** renders the cards, applies browser edits by recomputing in the browser from the same pure functions and the per-show inputs in the file, and shows the "How this is counted" section.
- **Run-of-show tie-in:** sponsors with a `pa-read` or `run-of-show-mention` asset add a Production and PA cue to that venue's run-of-show sheets ("PA read: Sample Bank"), labeled as a sample.
- Zero-dependency Node 22 modules with tests, same as the rest of the repo.

## Left to the builder

- Sample sponsor names, fees and asset mixes (plausible, clearly samples).
- Exact assumption values (fill rates, reach, CPMs, viewers), each with a note on where the figure comes from.
- Page styling, consistent with the other pages.
