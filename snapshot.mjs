// Daily SeatGeek price snapshot for the configured venues: lowest and average price and listing count per event,
// saved to data/snapshots/YYYY-MM-DD.json so price history builds up one day at a time.
// Usage: [SEATGEEK_CLIENT_ID=...] node snapshot.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { sgError } from './sg.mjs';

export const venueOf = (name, venues) => venues.find((v) => (name ?? '').toLowerCase().includes(v.match)) ?? null;

export function toRow(e, venues) {
  const v = venueOf(e.venue?.name, venues);
  if (!v) return null;
  const s = e.stats ?? {};
  return { key: `${v.slug}|${e.datetime_local.slice(0, 10)}`, sgId: e.id, title: e.title,
    lowest: s.lowest_price ?? null, average: s.average_price ?? null, listings: s.listing_count ?? null };
}

// Events at the venue itself, by SeatGeek venue id: a keyword search matches event titles, not venues.
export const snapshotQuery = (v, clientId, today) =>
  new URLSearchParams({ client_id: clientId, 'venue.id': v.seatgeekVenueId, 'datetime_local.gte': today, per_page: 100 });

// Kansas City calendar date, so a run just after midnight UTC still files under the right day.
export const centralToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

async function main() {
  const clientId = process.env.SEATGEEK_CLIENT_ID;
  if (!clientId) return console.log('No SEATGEEK_CLIENT_ID, skipping price snapshot');
  const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
  const today = centralToday();
  const rows = [];
  for (const v of venues) {
    const r = await fetch(`https://api.seatgeek.com/2/events?${snapshotQuery(v, clientId, today)}`);
    if (!r.ok) throw new Error(`${await sgError(r, clientId)} for ${v.slug}`); // never the URL: it holds the client id
    rows.push(...((await r.json()).events ?? []).map((e) => toRow(e, venues)).filter(Boolean));
  }
  const unique = [...new Map(rows.map((r) => [r.key, r])).values()];
  mkdirSync(new URL('./data/snapshots/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`./data/snapshots/${today}.json`, import.meta.url), JSON.stringify({ taken: new Date().toISOString(), rows: unique }, null, 1));
  console.log(`Saved ${unique.length} price rows for ${today}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
