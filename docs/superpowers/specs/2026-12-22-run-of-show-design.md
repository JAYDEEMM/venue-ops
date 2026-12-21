# venue-ops run-of-show page — design

Date: 2026-12-22. Status: draft for approval. Fourth page of venue-ops, after the show-night planner, booking and after-show pages.

## Intent

The user is the **head of events** at GEHA Field at Arrowhead Stadium or T-Mobile Center. On show day they print a run of show, hand each department lead their page, and brief staff from it. Today that sheet is typed by hand from the plan. This page builds it from the plan the planner already made (lots, gates, staff, food and beverage, premium areas, weather notes), so the times on the sheet always match the plan, and the head of events only adjusts what is special about the night.

## Who sees what

A page, `run-of-show.html`, linked from the other three, with the same venue switcher and a show picker (upcoming shows at that venue, soonest first).

```
Run of show · San Francisco 49ers at Kansas City Chiefs · Sun Dec 27 · Kickoff 3:25 PM
[ All departments ] [ Parking ] [ Gates and security ] [ Concessions ] [ Guest services ] [ Production and PA ]   [Print]
---------------------------------------------------------------------------------------------------------------
 Time      Cue                                   Owner               Note
 11:25 AM  Lots open                              Parking             from plan
 1:25 PM   All-staff briefing                     Guest services
 1:55 PM   Gates open; PA gate-opening script     Gates and security  from plan  [script]
 ...
 3:18 PM   Anthem                                 Production and PA
 3:25 PM   Kickoff                                Production and PA
 ...       Halftime: hot drinks restock           Concessions         cold night (plan)
[ + Add cue ]   Edited in this browser · [Reset to plan]
```

- One row per cue: time, cue, owner department, note. Rows that come from the plan say so; rows the plan added (cold night, rain, premium closed, high demand) say why.
- PA scripts (gate opening, safety and security, weather when there is any) open under their row.
- Department tabs filter the rows; Print prints the current view, one department per page when "All" is selected.
- Edits: change a time, a cue's text or note, delete a row, add a row. Saved in the browser (localStorage) per show. "Reset to plan" discards them. An edited row is marked. Edits never leave the device.
- **Edit rules (designer's call):** times that come from the plan (lots open, gates open, start) are locked; their note and text can still be edited. That keeps the first anti-goal. Each row has a stable key (template cue id, or `added-<n>` for rows the user adds). Edits are stored per show under `<venue>|<date>|<title>|<nth show of that title that day>`, not the event id, because T-Mobile ids contain the start time and change when it does. When the plan changes under saved edits, edits to rows that still exist follow them; edits to rows that no longer exist are dropped, and the page says "N of your edits no longer match the plan and were removed".

## Goals

- Every time on the sheet that the plan sets (lots, gates, start) matches the planner exactly.
- Works for every show the planner lists: NFL games at Arrowhead; concerts, arena sports and other events at T-Mobile Center.
- Prints cleanly on letter paper.
- Free, no new secrets; built by the existing daily job.

## Non-goals

- Shared or multi-user editing (owner chose browser-only edits).
- Live show-calling (a timer, cue GO buttons).
- Real departmental staffing rosters or radio channels.
- Sponsor activation scheduling (that is the sponsorship project).

## Anti-goals

- A sheet whose plan-driven times disagree with the planner page.
- Anything that looks like an official venue or team document. Same footer: "Unofficial demo built on public data."
- PA scripts that invent facts: numbers must pass the same number check as the briefs.

## Constraints and findings

- The plan already has, per show: `staff`, `lotsOpen`, `gatesOpen` (null when the start time is TBA), `fnbLevel`, `fnbNotes` (cold, heat, rain), `premiumOpen`, plus weather and demand tier.
- Some shows have no start time yet (e.g. a Chiefs game listed "time TBA"). Their sheet shows offsets ("Gates: start − 90 min") instead of clock times, with a banner.
- T-Mobile Center hosts concerts, arena sports (college basketball, volleyball) and other events (awards); a concert and a sports night need different cues. Some days have two shows (e.g. 3:00 PM and 7:30 PM): each gets its own sheet, and the second sheet carries a changeover cue.
- Cue offsets (anthem at start − 7 min, halftime length, and so on) are industry assumptions, labeled as such in a config file, like the venue figures.
- Gemini free tier, one call per show for the PA scripts, batched; template scripts when it fails or a number fails the check.

## Approaches considered

1. **Generated daily, printable, light edits saved in the browser** — free, no new secrets, works today; edits stay on the device that made them. **Chosen** by the owner.
2. Same, with edits shared through the Cloudflare Worker and storage — one edited version for the team, but needs the Worker deployed, storage, and edit protection on a public demo.
3. Print only, no edits — simplest, but a real head of events always adjusts something.

## How it works (decided)

- **Templates** (`run-of-show.json`): a cue list per event type — `nfl`, `stadium-concert`, `concert`, `arena-sports`, `event` — each cue `{ cue, owner, at }`, where `at` is either a plan field (`lotsOpen`, `gatesOpen`, `start`) or an offset in minutes from one of them (`start-7`, `gatesOpen-30`, `end+0`), plus a typical duration per type to place egress cues. Every number has a source marked `assumption`.
- **Event type (designer's call):** at Arrowhead, Chiefs games (ESPN source, or a title ending "at Kansas City Chiefs") are `nfl`, and anything else is `stadium-concert`, since booking pitches stadium concerts there. At T-Mobile Center a title matching sports words from config (basketball, volleyball, hockey, match, tournament, championship) is `arena-sports`; awards, galas and similar are `event`; anything else is `concert`.
- **Two-show days (designer's call):** each show keeps its own sheet and the planner's own times. When a second show's lots-open time falls before the first show's estimated end (start + typical duration), its "Lots open" cue becomes "Lots stay open from the earlier show", and it gains "Clear and re-sweep" at the first show's end and "Doors reopen" at its own gates-open time. Separately ticketed tournament sessions count as separate shows; a title with "session" or "tournament" gets the longer arena-sports duration.
- **PA scripts (designer's call):** scripts state only the facts given (venue, show, times, weather, demand-driven notes). They never state venue policies (bags, prohibited items, smoking, re-entry), which the data doesn't have and which would read as official; instead they say "please follow the posted venue policies". The prompt says so, and the template scripts are worded the same way. Scripts are written for shows in the next 14 days only (weather changes daily, so caching rarely helps); later shows get template scripts.
- **Plan-driven cues:** `fnbNotes` become Concessions cues (hot drinks restock at halftime or intermission; water and ice at gates open; rain: concourse crowd watch). `premiumOpen: false` adds "Premium areas stay closed" for Guest services. High or Peak demand adds "Open overflow lot" for Parking at lots open.
- **Build:** `build.mjs` (or a small module it calls) writes `data/runofshow.json`: per upcoming show its type, rows (time or offset, cue, owner, source, reason) and PA scripts. The scripts come from one Gemini call per show from facts only, number-checked, with template fallback.
- **Page:** renders rows, applies the browser's saved edits for that show id on top, tabs by department, print stylesheet.
- Zero-dependency Node 22 modules with tests, same as the rest of the repo.

## Left to the builder

- The cue lists and offsets per type (config, marked as assumptions).
- The exact sports and event words.
- PA script lengths and wording of the templates.
- Page styling and print layout, consistent with the other pages.
