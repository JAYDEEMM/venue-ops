// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assembleBooking, templatePitch, pitchFacts, collect } from './booking.mjs';
import { numbersOk } from './brief.mjs';
import { sgClient } from './sg.mjs';

const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const regional = JSON.parse(readFileSync(new URL('./regional-venues.json', import.meta.url)));
const [arrowhead, tmobile] = ['arrowhead', 'tmobile'].map((s) => venues.find((v) => v.slug === s));
const td = (date, venue, city, lat, lon) => ({ date, venue, city, state: 'XX', lat, lon });
const ent = (date) => td(date, 'Enterprise Center', 'St. Louis', 38.6268, -90.2026);
const den = (date) => td(date, 'Ball Arena', 'Denver', 39.7487, -105.0077);
const tours = [
  { artist: 'Arena Act', attractionId: 'A', url: 'https://tm/a', tier: 'arena', dates: [ent('2027-03-06'), den('2027-03-10')] },
  { artist: 'Local Act', attractionId: 'L', url: 'https://tm/l', tier: 'arena', dates: [td('2027-03-06', 'T-Mobile Center', 'Kansas City', 39.0975, -94.58)] },
  { artist: 'Stadium Act', attractionId: 'S', url: 'https://tm/s', tier: 'stadium', dates: [td('2027-06-12', "The Dome at America's Center", 'St. Louis', 38.6328, -90.1885)] },
];
const ctx = { taken: new Map([['arrowhead', new Set()], ['tmobile', new Set()]]), calendarEnd: '2027-11-15', today: '2027-01-01', regional };

test('assembleBooking routes arena tours to T-Mobile, stadium tours to Arrowhead, and counts KC tours out', () => {
  const { rows, excludedKC } = assembleBooking(tours, venues, ctx);
  assert.equal(excludedKC, 1);
  assert.deepEqual(rows.map((r) => [r.slug, r.kind, r.artist]), [['tmobile', 'gap', 'Arena Act'], ['arrowhead', 'stadium', 'Stadium Act']]);
});

test('rows carry the capacities of known venues the tour plays', () => {
  const { rows } = assembleBooking(tours, venues, ctx);
  assert.deepEqual(rows[0].sizes, [18096]);
  const other = assembleBooking([{ ...tours[0], dates: [td('2027-03-06', 'Some Hall', 'St. Louis', 38.6268, -90.2026), den('2027-03-10')] }], venues, ctx);
  assert.deepEqual(other.rows[0].sizes, []);
});

test('template pitches name the artist and every offer date, and pass their own number check', () => {
  const { rows } = assembleBooking(tours, venues, ctx);
  for (const r of rows) {
    const v = r.slug === 'arrowhead' ? arrowhead : tmobile;
    const text = templatePitch(r, v);
    assert.match(text, new RegExp(r.artist));
    assert.doesNotMatch(text, /null|undefined|NaN/);
    assert.equal(numbersOk(text, pitchFacts(r, v)), true, text);
  }
});

test('collect keeps what it fetched when the call budget runs out', async () => {
  const fetchFn = async (url) => {
    const u = new URL(url);
    const body = u.searchParams.get('venue.id')
      ? { meta: { total: 1, per_page: 100 }, events: [{ url: 'https://sg/a', performers: [{ id: `art-${u.searchParams.get('venue.id')}`, name: 'Act', primary: true }] }] }
      : { meta: { total: 1, per_page: 100 }, events: [{ datetime_local: '2027-03-06T19:30:00', venue: { name: 'Enterprise Center', location: { lat: 38.6, lon: -90.2 } } }] };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const client = sgClient({ clientId: 'c', budget: 3, fetchFn, pause: 0 });
  const r = await collect({ client, regional: regional.slice(0, 2), ids: { [regional[0].name]: 'V1', [regional[1].name]: 'V2' }, window: { start: 's', end: 'e' } });
  assert.equal(r.partial, true);
  assert.equal(r.tours.length, 1);
  assert.equal(r.tours[0].dates.length, 1);
});

test('a gap pitch says Kansas City is on the way when the detour is under 10 miles', () => {
  const { rows } = assembleBooking(tours, venues, ctx);
  const text = templatePitch({ ...rows[0], detourMi: 0 }, tmobile);
  assert.match(text, /Kansas City is on the way/);
  assert.doesNotMatch(text, /0 miles/);
});

test('collect skips an artist whose tour fetch fails and keeps the rest', async () => {
  let n = 0;
  const fetchFn = async (url) => {
    const u = new URL(url);
    if (u.searchParams.get('venue.id')) return new Response(JSON.stringify({ meta: { total: 2, per_page: 100 }, events: [
      { url: 'https://sg/a', performers: [{ id: 'A', name: 'A', primary: true }] }, { url: 'https://sg/b', performers: [{ id: 'B', name: 'B', primary: true }] }] }));
    n++;
    if (u.searchParams.get('performers.id') === 'A') return new Response('{}', { status: 500 });
    return new Response(JSON.stringify({ meta: { total: 0, per_page: 100 }, events: [] }));
  };
  const r = await collect({ client: sgClient({ clientId: 'c', fetchFn, pause: 0 }), regional: regional.slice(0, 1), ids: { [regional[0].name]: 'V1' }, window: { start: 's', end: 'e' } });
  assert.deepEqual(r.tours.map((t) => t.attractionId), ['B']);
  assert.equal(r.partial, false);
});
