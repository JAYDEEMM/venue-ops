# venue-ops after-show page: what fans said — design

Date: 2026-12-22. Status: draft for approval. Third page of venue-ops, after the show-night planner (`2026-12-18-venue-ops-design.md`) and the booking page (`2026-12-21-booking-design.md`).

## Intent

The user is the **head of events** at GEHA Field at Arrowhead Stadium or T-Mobile Center. The planner tells them how to run a show night. This page tells them, a day or two later, what fans said about how it ran, and puts that next to what the planner recommended. That way they can decide what to change next time: open gates earlier, add concession staff, open another lot. It closes the before / booking / after loop of the toolkit.

## Who sees what

A page, `after.html`, linked from the other two, with the same venue switcher.

```
[ GEHA Field at Arrowhead Stadium ]  [ T-Mobile Center ]          Updated 6:05 am
---------------------------------------------------------------------------------
Recent shows
 Sun Dec 27  49ers at Chiefs        41 posts about the venue · 22 complaints
   Topic              Posts  Complaints  Planned
   Entry and lines       14          11  Gates 1:55 PM · 2,800 staff
   Parking and traffic    9           6  Lots 11:25 AM
   Concessions            8           3  standard F&B · hot drinks
   ...
   Summary (AI-written): Most complaints were about entry lines ...
   Sources: 31 Reddit, 10 Bluesky  [show posts]
```

- Shows from the last 30 days at the selected venue, newest first.
- For each show: venue-experience post count, complaint count, a table by topic with what the plan said for that topic, a short summary, and links to the posts behind each count (link only, see anti-goals).
- Topics, fixed: Parking and traffic · Entry and lines · Concessions · Restrooms · Staff and security · Seats and sound · Other venue. The performance or game itself is not a topic: those posts are dropped.
- Tone per post: complaint · neutral · praise.

## Goals

- Both data sources (Reddit and Bluesky) and both venues; either source alone still produces a page.
- Daily, inside the existing GitHub Action, free.
- Counts are computed from labels by code, never by the AI. The summary passes the same number check as the planner's briefs.
- Planned-vs-heard uses the plan the planner actually published that morning.

## Non-goals

- Real-time alerts during a show.
- X, Facebook, Instagram, TikTok (no affordable API access).
- Opinions about the team, artist or game.
- Replying to or contacting fans.

## Anti-goals

- **Republishing fans' posts or identities.** No usernames, no post text in the repo or on the page. Post text is read at build time to label and summarize, then discarded. `data/` stores only post URL, source, date, topic and tone.
- Counts or summaries that can't be traced to labeled posts.
- Anything that looks official or claims to speak for the venue. Same footer: "Unofficial demo built on public data."

## Constraints and findings

- **Neither source allows anonymous search.** Bluesky `app.bsky.feed.searchPosts` and Reddit search both return 403 without credentials (checked 2026-12-21).
  - **Bluesky:** owner creates an app password; job logs in (`com.atproto.server.createSession`) and searches. Secrets `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`.
  - **Reddit:** owner registers a "script" app; job uses the password grant. Secrets `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USERNAME`, `REDDIT_PASSWORD`. Approval under Reddit's current API terms is uncertain; the page works on Bluesky alone meanwhile. Owner should use a dedicated account for both.
- **Most game-day talk is in comments**, e.g. r/KansasCityChiefs game threads. Search finds posts; the job also reads the comments of the few matching threads (bounded per show).
- **The planner overwrites `data/briefs.json` daily.** The plan for a show must be saved on show day.
- **Volume varies hugely**: a Chiefs game produces thousands of posts, mostly about football; a T-Mobile concert may produce a handful. The keyword pass keeps only venue-experience posts and caps them per show.
- Gemini free tier: one labeling call per show (posts batched), plus one summary call per show. Owner's decision: no Gemini billing.
- **Reddit post text never goes to Gemini.** The free tier lets Google use inputs to improve its models, and Reddit's API terms restrict passing users' content to third parties for AI use. So Reddit posts get keyword labels only; only Bluesky posts are sent to Gemini.

## Approaches considered

1. **Keyword search, then one Gemini call per show labels topic and tone** — understands phrasing beyond keywords, about one call per show, labels checkable via linked posts. **Chosen** by the owner.
2. Keywords only — fully transparent and free, but misreads phrasing ("parking was a breeze" counted as a complaint); reads naive to an ops reader.
3. Gemini per post — most accurate, but blows the free limit on a Chiefs game day and is slow.

Where it lives (designer's call, owner agreed): a third venue-ops page, since it needs the planner's saved plans and completes the toolkit.

## How it works (decided)

- **Plan archive (designer's call):** the first planner build on show day (Central) writes `data/plans/<event id>.json`: the event, its score result and recommendations. It is never overwritten, so a later push can't rewrite the plan after the show has run. That morning plan is the one compared with what fans said.
- **After-show job** (`after.mjs`, daily in the existing workflow, scheduled and manual runs only, like booking):
  1. Shows to process: events at configured venues with a saved plan, dated 1 to 3 days ago. Re-run each day in that window as posts trickle in; after day 3 the result is frozen.
  2. Search window: show day 00:00 through the next day 23:59, Central.
  3. Search terms per show (designer's call): one search per venue name or short name ("Arrowhead", "GEHA Field", "T-Mobile Center"), never the opponent alone, because "49ers" would pull national chatter. On Reddit, also read the show's game-day and post-game threads in r/KansasCityChiefs, found by date and title, and r/kansascity posts naming the artist. Venue mentions are rare there, but most of the talk is. The subreddits come from config.
  4. One owner per post (designer's call): posts are deduped by URL, and a post belongs to the latest show at that venue that started before it was posted. Back-to-back T-Mobile nights never count the same post twice.
  5. Keyword pass: keep posts and comments mentioning at least one operations word from a config list; cap at 150 per show.
  6. Keyword labels (all posts): topic from the first matching operations word; tone from small complaint and praise word lists, else neutral. Reddit posts keep these labels. The page marks each source's labeling method ("Reddit: keyword labels · Bluesky: AI labels").
  7. Gemini labels the Bluesky batch: for each post, topic (from the fixed list, or "not venue") and tone. The output is validated, and any unknown label becomes "Other venue"/"neutral". If Gemini fails, the Bluesky posts keep their keyword labels, and the page says "Labels: keyword fallback".
  8. Code counts per topic; Gemini writes a 2–3 sentence summary from the counts and the plan only, never post text, number-checked, with a template fallback.
  9. Writes `data/after.json`: shows with counts, labels, the plan and summary. No post text, no usernames.
- **Links (designer's call):** Reddit links are trimmed to `reddit.com/comments/<post id>/_/<comment id>`, which carries no username or title. Bluesky URLs always contain the poster's handle, so Bluesky posts are counted but not linked. The page says so.
- **Planned-vs-heard mapping:** Entry and lines → gates open and staff; Parking and traffic → lots open; Concessions → F&B level and notes; Staff and security → staff; others → no plan field ("—").
- Zero-dependency Node 22 modules with tests, same as the rest of the repo.

## Left to the builder

- Exact operations keyword list and the short names per venue (config).
- Comment-fetch bounds per thread.
- Reddit and Bluesky request details and paging.
- Page styling, consistent with the other two pages.
