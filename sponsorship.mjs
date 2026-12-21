// Builds data/sponsorship.json: a season value recap for each sample sponsor at each venue.
// Delivered shows come from plans archived on show day; projected shows from upcoming plans. Gemini writes a short
// renewal note from the card's facts only; a note with an invented number, or a ratio the card doesn't show, is replaced by the template.
import { eventType } from './ros-rules.mjs';
import { seasonWindow, sponsorCard, noteFacts, templateNote } from './sponsor-rules.mjs';
import { geminiText, numbersOk } from './brief.mjs';

export const TRACKING_SINCE = '2026-12-21'; // first plan archived on show day

export function seasonShows(slug, plans, upcoming, broadcasts, rosConfig, today) {
  const { start, end } = seasonWindow(slug, today);
  const inSeason = (e) => e.slug === slug && e.date >= start && e.date <= end;
  const show = (e, delivered) => ({ id: e.id, title: e.title, date: e.date, type: eventType(e, rosConfig), tier: e.result?.tier ?? 'Normal',
    broadcast: broadcasts[e.id]?.kind ?? null, delivered });
  const delivered = plans.filter((e) => inSeason(e) && e.date < today).map((e) => show(e, true));
  const done = new Set(delivered.map((s) => s.id));
  const projected = upcoming.filter((e) => inSeason(e) && e.date >= today && !done.has(e.id)).map((e) => show(e, false));
  return [...delivered, ...projected].sort((a, b) => a.date.localeCompare(b.date));
}

export const notePrompt = (facts) => `Write a 2-3 sentence renewal note from a venue partnerships team to a sponsor, from ONLY these facts.
Use no number that is not in the facts. Say these are estimates. If the facts give no value-to-fee comparison, make none.

${facts}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function buildSponsorship({ plans, upcoming, venues, config, rosConfig, broadcasts, today, key, model, fetchFn = fetch, pause = 4000 }) {
  const out = { updated: new Date().toISOString(), trackingSince: TRACKING_SINCE, venues: {} };
  for (const v of venues) {
    const shows = seasonShows(v.slug, plans, upcoming, broadcasts, rosConfig, today);
    const sponsors = [];
    for (const sp of config.sponsors[v.slug] ?? []) {
      const card = sponsorCard(sp, shows, config, v), facts = noteFacts(card, v.name);
      let ai = null;
      if (key) {
        if (pause) await sleep(pause); // stay inside the free-tier rate limit, also after the run-of-show calls
        ai = await geminiText(notePrompt(facts), { key, model, fetchFn });
        if (ai && (!numbersOk(ai, facts) || (card.ratio === null && /×|times the fee/i.test(ai)))) ai = null;
      }
      sponsors.push({ ...card, note: ai ?? templateNote(card, v.name), noteSource: ai ? 'ai' : 'template' });
    }
    out.venues[v.slug] = { season: seasonWindow(v.slug, today), shows, sponsors };
  }
  return out;
}

// The build must not lose briefs, plans or the run of show to a sponsorship bug: log it and keep yesterday's file.
export async function safeSponsorship(opts) {
  try { return await buildSponsorship(opts); } catch (err) { console.warn(`Sponsorship skipped: ${err.message}`); return null; }
}

// Run-of-show cues for sample sponsors whose PA read or welcome mention fits this event type.
export function sponsorCues(slug, type, config) {
  return (config.sponsors[slug] ?? []).flatMap((sp) => sp.assets
    .filter((x) => config.assets[x.type]?.appliesTo.includes(type))
    .flatMap((x) => x.type === 'pa-read' ? [{ key: `sponsor-${sp.id}-pa`, cue: `PA read: ${sp.name} (sample sponsor)`, owner: 'Production and PA', at: 'start-20' }]
      : x.type === 'run-of-show-mention' ? [{ key: `sponsor-${sp.id}-welcome`, cue: `Welcome mention: ${sp.name} (sample sponsor)`, owner: 'Guest services', at: 'gates' }]
      : []));
}
