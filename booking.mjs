// Daily booking job: finds touring acts a KC venue could pitch and writes data/booking.json for booking.html.
// Arena tours with a routing gap near KC go to venues that book arena shows (T-Mobile Center); stadium tours that
// pass the region without a KC date go to venues that book stadium shows (Arrowhead).
// Usage: [SEATGEEK_CLIENT_ID=...] [GEMINI_API_KEY=...] node booking.mjs

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { centralToday } from './snapshot.mjs';
import { takenDates, playsKC, arenaGaps, stadiumRow } from './routing.mjs';
import { sgClient, BudgetSpent, venueId, venueEvents, artistTour } from './sg.mjs';
import { geminiBrief } from './brief.mjs';

const EVENTS_URL = 'https://jaydeemm.github.io/kc-live-intel/events.json';
const AI_NOTES = 25;

const label = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const stop = (s) => `${s.city} (${s.venue}), ${label(s.date)}`;
const offerText = (o) => `${label(o.date)}${o.status === 'unknown' ? ' (calendar not available, confirm availability)' : ''}`;
const sizeText = (sizes) => !sizes.length ? 'size unknown' : sizes.length === 1 ? `${sizes[0]} seats`
  : `${Math.min(...sizes)} to ${Math.max(...sizes)} seats`;

export function pitchFacts(row, venue) {
  const lines = [`Artist: ${row.artist}`, `Our venue: ${venue.name} (${venue.capacity.value} capacity)`];
  if (row.kind === 'gap') {
    lines.push(`Tour stop before: ${stop(row.from)}`, `Tour stop after: ${stop(row.to)}`,
      `Days off between them: ${row.daysOff}`, `Extra miles to route through Kansas City: ${row.detourMi}`);
  } else lines.push(...row.regional.map((s) => `Nearby tour date: ${stop(s)}`), 'No Kansas City date on the tour');
  lines.push(`Rooms the tour plays: ${sizeText(row.sizes)}`);
  lines.push(row.offer.length ? `Dates we could offer: ${row.offer.map(offerText).join('; ')}` : `Dates we could offer: none (${row.note})`);
  return lines.join('\n');
}

export const pitchPrompt = (factsText) => `Write a 2-3 sentence pitch note a venue booker could send a touring act's agent, from ONLY these facts.
Use no number that isn't in the facts. Do not claim any relationship or past contact. Plain text, no markdown.

FACTS
${factsText}`;

export function templatePitch(row, venue) {
  const offers = row.offer.length ? `${venue.name} can offer ${row.offer.map(offerText).join(', ')}.` : `${row.note}.`;
  if (row.kind === 'gap') {
    return `${row.artist} has ${row.daysOff} day${row.daysOff === 1 ? '' : 's'} off between ${stop(row.from)} and ${stop(row.to)}. `
      + `${row.detourMi < 10 ? 'Kansas City is on the way.' : `Routing through Kansas City adds about ${row.detourMi} miles.`} ${offers}`;
  }
  return `${row.artist} plays ${row.regional.map(stop).join('; ')} with no Kansas City date. ${offers}`;
}

export function assembleBooking(tours, venues, { taken, calendarEnd, today, regional }) {
  const capacity = new Map(regional.map((r) => [r.name.toLowerCase(), r.capacity]));
  const rows = [];
  let excludedKC = 0;
  for (const tour of tours) {
    if (playsKC(tour)) { excludedKC++; continue; }
    const sizes = [...new Set(tour.dates.map((d) => capacity.get(d.venue?.toLowerCase())).filter(Boolean))];
    for (const v of venues.filter((x) => x.books === tour.tier)) {
      const opts = { taken: taken.get(v.slug) ?? new Set(), calendarEnd, today };
      const found = tour.tier === 'arena' ? arenaGaps(tour, opts) : [stadiumRow(tour, opts)].filter(Boolean);
      rows.push(...found.map((r) => ({ ...r, slug: v.slug, sizes })));
    }
  }
  rows.sort((a, b) => (a.offer[0]?.date ?? '9999').localeCompare(b.offer[0]?.date ?? '9999'));
  return { rows, excludedKC };
}

// Candidate artists from each regional venue's music events, then each artist's full tour. A spent budget stops
// fetching but keeps everything fetched so far.
export async function collect({ client, regional, ids, window }) {
  const candidates = new Map();
  let partial = false;
  try {
    for (const r of regional) {
      if (!ids[r.name]) continue;
      for (const a of await venueEvents(client, ids[r.name], window.start, window.end)) {
        const seen = candidates.get(a.attractionId);
        candidates.set(a.attractionId, { ...a, tier: seen?.tier === 'stadium' ? 'stadium' : r.tier });
      }
    }
  } catch (err) { if (!(err instanceof BudgetSpent)) throw err; partial = true; }
  const tours = [];
  for (const c of partial ? [] : candidates.values()) {
    try {
      tours.push({ ...c, dates: await artistTour(client, c.attractionId, window.start, window.end) });
    } catch (err) {
      if (err instanceof BudgetSpent) { partial = true; break; }
      console.warn(`Skipped ${c.artist}: ${err.message}`); // one bad response shouldn't cost the whole run
    }
  }
  return { tours, partial };
}

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const iso = (d) => `${d}T00:00:00`; // SeatGeek's datetime_utc filters take no zone suffix

async function main() {
  const clientId = process.env.SEATGEEK_CLIENT_ID;
  if (!clientId) return console.log('No SEATGEEK_CLIENT_ID, skipping booking data');
  const venues = read('./venues.json');
  const regional = read('./regional-venues.json');
  const today = centralToday();
  const end = new Date(Date.parse(`${iso(today)}Z`)); end.setUTCMonth(end.getUTCMonth() + 18);
  const window = { start: iso(today), end: end.toISOString().slice(0, 19) };

  const r = await fetch(EVENTS_URL);
  if (!r.ok) throw new Error(`${r.status} from the KC calendar`); // no calendar, no data: yesterday's file stays live
  const { events } = await r.json();
  const calendarEnd = events.reduce((m, e) => (e.date > m ? e.date : m), today);

  const client = sgClient({ clientId });
  mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  const idsPath = new URL('./data/sg-venue-ids.json', import.meta.url);
  const ids = existsSync(idsPath) ? JSON.parse(readFileSync(idsPath)) : {};
  let partial = false;
  try {
    for (const row of regional) if (!ids[row.name]) ids[row.name] = await venueId(client, row);
  } catch (err) { if (!(err instanceof BudgetSpent)) throw err; partial = true; }
  writeFileSync(idsPath, JSON.stringify(ids, null, 1));

  const got = partial ? { tours: [], partial } : await collect({ client, regional, ids, window });
  const { rows, excludedKC } = assembleBooking(got.tours, venues, { taken: takenDates(events, venues), calendarEnd, today, regional });

  const gemini = { key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', prompt: pitchPrompt };
  let ai = 0;
  for (const row of rows) {
    const v = venues.find((x) => x.slug === row.slug);
    const text = gemini.key && row.offer.length && ai < AI_NOTES ? await geminiBrief(pitchFacts(row, v), gemini) : null;
    if (gemini.key && row.offer.length && ai < AI_NOTES) { ai++; await new Promise((res) => setTimeout(res, 4000)); } // free-tier rate limit
    Object.assign(row, { pitch: text ?? templatePitch(row, v), pitchSource: text ? 'ai' : 'template' });
  }
  writeFileSync(new URL('./data/booking.json', import.meta.url), JSON.stringify({
    updated: new Date().toISOString(), partial: got.partial, calls: client.calls(), excludedKC, calendarEnd,
    venues: venues.map(({ slug, name, books }) => ({ slug, name, books })), rows,
  }, null, 1));
  console.log(`Booking: ${rows.length} rows, ${excludedKC} tours already playing KC, ${client.calls()} SeatGeek calls${got.partial ? ' (budget reached)' : ''}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
