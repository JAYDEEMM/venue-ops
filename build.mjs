// Daily build: scores every upcoming event at the configured venues and writes data/briefs.json for the page.
// Usage: [GEMINI_API_KEY=...] [GEMINI_MODEL=...] node build.mjs   (run snapshot.mjs first to add today's prices)

import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { venueOf, centralToday } from './snapshot.mjs';
import { drawFor, parseStandings, weatherAt, competingCount, priceInput } from './inputs.mjs';
import { score } from './score.mjs';
import { recommend } from './recommend.mjs';
import { facts, geminiBrief, templateBrief } from './brief.mjs';
import { safeRunOfShow } from './ros.mjs';
import { lookupBroadcasts } from './broadcasts.mjs';
import { safeSponsorship } from './sponsorship.mjs';

const EVENTS_URL = 'https://jaydeemm.github.io/kc-live-intel/events.json';
const STANDINGS_URL = 'https://site.api.espn.com/apis/v2/sports/football/nfl/standings';

export function assemble(events, venues, { standings, forecasts, snapshots, drawConfig, today }) {
  return events
    .map((e) => ({ e, v: venueOf(e.venue, venues) }))
    .filter(({ e, v }) => v && e.date >= today)
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || (a.e.time ?? '99').localeCompare(b.e.time ?? '99'))
    .map(({ e, v }) => {
      const weather = weatherAt(forecasts.get(v.slug), e.date, e.time);
      const input = { date: e.date, time: e.time, draw: drawFor(e, standings, drawConfig),
        price: priceInput(snapshots, `${v.slug}|${e.date}`, today), weather, competing: competingCount(e, events) };
      const result = score(input, v);
      return { id: e.id, slug: v.slug, title: e.title, venue: v.name, date: e.date, time: e.time, url: e.url,
        input, result, recs: recommend(result, v, e, weather) };
    });
}

// Saves the first plan published on show day; later builds never overwrite it, so after.mjs compares fans' posts with the morning plan.
export function archivePlans(out, today, dirUrl) {
  mkdirSync(dirUrl, { recursive: true });
  const written = [];
  for (const { id, slug, title, venue, date, time, url, result, recs } of out) {
    const file = new URL(`${id}.json`, dirUrl);
    if (date !== today || existsSync(file)) continue;
    writeFileSync(file, JSON.stringify({ id, slug, title, venue, date, time, url, result: { score: result.score, tier: result.tier }, recs }, null, 1));
    written.push(id);
  }
  return written;
}

const getJSON = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r.json();
};
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));

async function main() {
  const venues = read('./venues.json');
  const drawConfig = read('./draw.json');
  const today = centralToday();
  const { events } = await getJSON(EVENTS_URL); // no calendar, no build: the last published briefs stay live

  const standings = await getJSON(STANDINGS_URL).then(parseStandings).catch((err) => (console.warn(`Standings: ${err.message}`), new Map()));
  const forecasts = new Map();
  for (const v of venues) {
    const q = new URLSearchParams({ latitude: v.lat, longitude: v.lon, hourly: 'temperature_2m,precipitation,wind_speed_10m',
      temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', timezone: 'America/Chicago', forecast_days: 16 });
    await getJSON(`https://api.open-meteo.com/v1/forecast?${q}`).then((f) => forecasts.set(v.slug, f))
      .catch((err) => console.warn(`Weather for ${v.slug}: ${err.message}`));
  }
  const dir = new URL('./data/snapshots/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const snapshots = readdirSync(dir).filter((f) => f.endsWith('.json'))
    .map((f) => ({ date: f.slice(0, 10), rows: JSON.parse(readFileSync(new URL(f, dir))).rows }));

  const out = assemble(events, venues, { standings, forecasts, snapshots, drawConfig, today });
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  for (const [i, e] of out.entries()) {
    const ai = await geminiBrief(facts(e, e.result, e.recs), { key, model });
    Object.assign(e, { brief: ai ?? templateBrief(e, e.result, e.recs), briefSource: ai ? 'ai' : 'template' });
    if (key && i < out.length - 1) await new Promise((r) => setTimeout(r, 4000)); // stay inside the free-tier rate limit
  }
  writeFileSync(new URL('./data/briefs.json', import.meta.url), JSON.stringify({
    updated: new Date().toISOString(), hasPrices: snapshots.length > 0,
    venues: venues.map(({ slug, name, mode }) => ({ slug, name, mode })), events: out,
  }, null, 1));
  console.log(`Archived ${archivePlans(out, today, new URL('./data/plans/', import.meta.url)).length} show-day plans`);
  const rosConfig = read('./run-of-show.json'), sponsors = read('./sponsors.json');
  const ros = await safeRunOfShow(out, { venues, config: rosConfig, today, key, model, sponsors });
  if (ros) {
    writeFileSync(new URL('./data/runofshow.json', import.meta.url), JSON.stringify(ros, null, 1));
    console.log(`Wrote ${ros.shows.length} runs of show (${ros.shows.filter((s) => s.scriptSource === 'ai').length} AI scripts)`);
  }
  const plansDir = new URL('./data/plans/', import.meta.url), castFile = new URL('./data/broadcasts.json', import.meta.url);
  const plans = existsSync(plansDir) ? readdirSync(plansDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, plansDir)))) : [];
  const broadcasts = await lookupBroadcasts([...plans, ...out], existsSync(castFile) ? JSON.parse(readFileSync(castFile)) : {});
  writeFileSync(castFile, JSON.stringify(broadcasts, null, 1));
  const sp = await safeSponsorship({ plans, upcoming: out, venues, config: sponsors, rosConfig, broadcasts, today, key, model });
  if (sp) {
    writeFileSync(new URL('./data/sponsorship.json', import.meta.url), JSON.stringify(sp, null, 1));
    const cards = Object.values(sp.venues).flatMap((x) => x.sponsors);
    console.log(`Wrote sponsorship for ${cards.length} sponsors (${cards.filter((c) => c.noteSource === 'ai').length} AI notes)`);
  }
  console.log(`Wrote ${out.length} events (${out.filter((e) => e.briefSource === 'ai').length} AI briefs), ${snapshots.length} price snapshots`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
