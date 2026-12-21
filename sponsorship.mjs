// Builds data/sponsorship.json: a season value recap for each sample sponsor at each venue.
// Delivered shows come from plans archived on show day; projected shows from upcoming plans. Gemini writes a short
// renewal note from the card's facts only; a note with an invented number, or a ratio the card doesn't show, is replaced by the template.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { eventType } from './ros-rules.mjs';
import { seasonWindow, sponsorCard, noteFacts, templateNote, money } from './sponsor-rules.mjs';
import { lookupBroadcasts } from './broadcasts.mjs';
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
Use no number that is not in the facts. Say these are estimates. Do not compare media value with the fee except by quoting the
value-per-show line; if the facts give no value-to-fee comparison, make none.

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
        if (ai && !noteOk(ai, facts, card)) ai = null;
      }
      sponsors.push({ ...card, note: ai ?? templateNote(card, v.name), noteSource: ai ? 'ai' : 'template' });
    }
    out.venues[v.slug] = { season: seasonWindow(v.slug, today), shows, sponsors };
  }
  return out;
}

// Season value and fee side by side read as a return on the whole fee, which early in a season badly understates it:
// the only allowed comparison is the per-show line, and none at all when the card has no ratio.
const RATIO_WORDS = /×|\d\s*x\b|\btimes\b|doubl|tripl|exceed|outpac|return on|(more|less|greater|lower|higher) than the fee/i;
export const noteOk = (text, facts, card) => numbersOk(text, facts)
  && !(text.includes(money(card.fee)) && text.includes(money(card.value)))
  && (card.ratio !== null || !RATIO_WORDS.test(text));

// JSON file or the fallback; a missing file is normal, a broken one is worth a warning.
export function readOr(url, fallback) {
  try { return JSON.parse(readFileSync(url)); } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`Could not read ${url.pathname}: ${err.message}`);
    return fallback;
  }
}

// The whole sponsorship step, file reads included: the build must not lose briefs, plans or the run of show to it.
// On any error it logs, writes nothing and leaves yesterday's sponsorship.json live.
export async function runSponsorship({ dataDir, config, upcoming, venues, rosConfig, today, key, model, fetchFn = fetch, pause = 4000 }) {
  try {
    if (!config) throw new Error('sponsors.json missing or unreadable');
    const plansDir = new URL('plans/', dataDir), castFile = new URL('broadcasts.json', dataDir);
    const plans = existsSync(plansDir) ? readdirSync(plansDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, plansDir)))) : [];
    const broadcasts = await lookupBroadcasts([...plans, ...upcoming], readOr(castFile, {}), { fetchFn, pause: pause ? 250 : 0 });
    writeFileSync(castFile, JSON.stringify(broadcasts, null, 1));
    const sp = await buildSponsorship({ plans, upcoming, venues, config, rosConfig, broadcasts, today, key, model, fetchFn, pause });
    writeFileSync(new URL('sponsorship.json', dataDir), JSON.stringify(sp, null, 1));
    return sp;
  } catch (err) {
    console.warn(`Sponsorship skipped: ${err.message}`);
    return null;
  }
}

// Run-of-show cues for sample sponsors whose PA read or welcome mention fits this event type.
export function sponsorCues(slug, type, config) {
  return (config.sponsors[slug] ?? []).flatMap((sp) => sp.assets
    .filter((x) => config.assets[x.type]?.appliesTo.includes(type))
    .flatMap((x) => x.type === 'pa-read' ? [{ key: `sponsor-${sp.id}-pa`, cue: `PA read: ${sp.name} (sample sponsor)`, owner: 'Production and PA', at: 'start-20' }]
      : x.type === 'run-of-show-mention' ? [{ key: `sponsor-${sp.id}-welcome`, cue: `Welcome mention: ${sp.name} (sample sponsor)`, owner: 'Guest services', at: 'gates' }]
      : []));
}
