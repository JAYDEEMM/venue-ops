// Tour routing rules for the booking page: distances, routing gaps a KC venue could fill, and stadium tours
// that pass the region without a KC date. Pure functions; booking.mjs does the fetching.

import { venueOf } from './snapshot.mjs';

export const KC = { lat: 39.0997, lon: -94.5786 };

const rad = (d) => (d * Math.PI) / 180;
export function miles(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

// Extra straight-line miles for a tour going A -> KC -> B instead of A -> B.
export const detour = (a, b) => miles(a, KC) + miles(KC, b) - miles(a, b);

const REGION_MI = 500, LOCAL_MI = 50, MAX_DETOUR_MI = 300, MAX_DAYS_OFF = 4;

const DAY = 86400000;
const t = (d) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => iso(t(d) + n * DAY);
const addMonths = (d, n) => { const x = new Date(t(d)); return iso(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + n, x.getUTCDate())); };
const located = (x) => Number.isFinite(x.lat) && Number.isFinite(x.lon);
const regional = (x) => miles(KC, x) <= REGION_MI;

// One stop per day, in date order. Stops without a location still count as show days.
const stops = (tour) => [...new Map(tour.dates.map((d) => [d.date, d])).values()].sort((a, b) => a.date.localeCompare(b.date));

export function takenDates(events, venues) {
  const out = new Map(venues.map((v) => [v.slug, new Set()]));
  for (const e of events) { const v = venueOf(e.venue, venues); if (v) out.get(v.slug).add(e.date); }
  return out;
}

// null = the venue already has an event that day; 'unknown' = past the end of the KC calendar.
export const offerStatus = (date, taken, calendarEnd) => taken.has(date) ? null : date > calendarEnd ? 'unknown' : 'open';

export const playsKC = (tour) => tour.dates.some((d) => located(d) && miles(KC, d) <= LOCAL_MI);

export function arenaGaps(tour, { taken, calendarEnd, today }) {
  const s = stops(tour), until = addMonths(today, 12), rows = [];
  for (let i = 0; i + 1 < s.length; i++) {
    const [from, to] = [s[i], s[i + 1]];
    const daysOff = (t(to.date) - t(from.date)) / DAY - 1;
    if (from.date <= today || from.date > until || daysOff < 1 || daysOff > MAX_DAYS_OFF) continue;
    if (!located(from) || !located(to)) continue;
    if (!regional(from) && !regional(to)) continue;
    const detourMi = Math.round(detour(from, to));
    if (detourMi > MAX_DETOUR_MI) continue;
    const offer = Array.from({ length: daysOff }, (_, k) => addDays(from.date, k + 1))
      .map((date) => ({ date, status: offerStatus(date, taken, calendarEnd) })).filter((o) => o.status);
    if (offer.length) rows.push({ kind: 'gap', artist: tour.artist, url: tour.url, from, to, daysOff, detourMi, offer });
  }
  return rows;
}

const footballSeason = (d) => { const m = Number(d.slice(5, 7)); return m >= 9 || m === 1; };
const weekend = (d) => [0, 5, 6].includes(new Date(t(d)).getUTCDay());

export function stadiumRow(tour, { taken, calendarEnd, today }) {
  const until = addMonths(today, 18);
  const near = stops(tour).filter((d) => located(d) && d.date > today && d.date <= until && regional(d));
  if (!near.length) return null;
  const showDays = new Set(tour.dates.map((d) => d.date));
  let offer = [], inSeasonOnly = true;
  for (const { date: anchor } of near) { // first regional date with open weekends nearby
    const weekends = Array.from({ length: 21 }, (_, k) => addDays(anchor, k - 10)).filter((d) => d > today && weekend(d));
    if (weekends.some((d) => !footballSeason(d))) inSeasonOnly = false;
    offer = weekends.filter((d) => !footballSeason(d) && !showDays.has(d))
      .sort((a, b) => Math.abs(t(a) - t(anchor)) - Math.abs(t(b) - t(anchor)) || a.localeCompare(b))
      .map((date) => ({ date, status: offerStatus(date, taken, calendarEnd) })).filter((o) => o.status).slice(0, 3);
    if (offer.length) break;
  }
  const note = offer.length ? null : inSeasonOnly
    ? 'Nearby weekends fall in football season (Sept–Jan); consider a spring or summer date'
    : 'No open weekend dates nearby; consider a midweek date';
  return { kind: 'stadium', artist: tour.artist, url: tour.url, regional: near, offer, note };
}
