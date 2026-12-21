// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toTourDate, tmClient, BudgetSpent, venueEvents, venueId } from './tm.mjs';

const tmEvent = { name: 'Artist X', dates: { start: { localDate: '2027-03-06' } },
  _embedded: { venues: [{ name: 'Enterprise Center', city: { name: 'St. Louis' }, state: { stateCode: 'MO' }, location: { latitude: '38.6268', longitude: '-90.2026' } }] } };

test('toTourDate maps a Ticketmaster event to a tour date', () => {
  assert.deepEqual(toTourDate(tmEvent), { date: '2027-03-06', venue: 'Enterprise Center', city: 'St. Louis', state: 'MO', lat: 38.6268, lon: -90.2026 });
});

test('toTourDate keeps a date whose venue has no location, with null coordinates', () => {
  assert.deepEqual(toTourDate({ ...tmEvent, _embedded: { venues: [{ name: 'Livestream' }] } }),
    { date: '2027-03-06', venue: 'Livestream', city: '', state: '', lat: null, lon: null });
  assert.equal(toTourDate({ name: 'x', dates: {} }), null);
});

test('a second 429 means the shared daily quota is spent', async () => {
  const s = stub([429, {}]);
  await assert.rejects(tmClient({ key: 'k', fetchFn: s.fetchFn, pause: 0, retryWait: 0 }).get('/x', {}), BudgetSpent);
});

const stub = (...responses) => {
  const seen = [];
  const fetchFn = async (url) => { seen.push(String(url)); const [status, body] = responses[Math.min(seen.length - 1, responses.length - 1)]; return new Response(JSON.stringify(body), { status }); };
  return { fetchFn, seen };
};

test('the client refuses the call that would go over budget', async () => {
  const s = stub([200, {}]);
  const c = tmClient({ key: 'SECRET', budget: 2, fetchFn: s.fetchFn, pause: 0 });
  await c.get('/discovery/v2/events.json', {});
  await c.get('/discovery/v2/events.json', {});
  await assert.rejects(c.get('/discovery/v2/events.json', {}), BudgetSpent);
  assert.equal(s.seen.length, 2);
  assert.equal(c.calls(), 2);
});

test('the client retries once on 429 and never leaks the key in errors', async () => {
  const s = stub([429, {}], [200, { ok: 1 }]);
  assert.deepEqual(await tmClient({ key: 'SECRET', fetchFn: s.fetchFn, pause: 0, retryWait: 0 }).get('/x', {}), { ok: 1 });
  assert.equal(s.seen.length, 2);
  const bad = stub([500, {}]);
  await assert.rejects(tmClient({ key: 'SECRET', fetchFn: bad.fetchFn, pause: 0 }).get('/x', {}),
    (err) => err.message === 'Ticketmaster 500' && !err.message.includes('SECRET'));
});

test('venueEvents follows pages and returns each event\'s artist', async () => {
  const page = (n, name) => [200, { page: { totalPages: 2, number: n }, _embedded: { events: [{ url: `https://tm/${name}`, _embedded: { attractions: [{ id: name, name }] } }] } }];
  const s = stub(page(0, 'A'), page(1, 'B'));
  const out = await venueEvents(tmClient({ key: 'k', fetchFn: s.fetchFn, pause: 0 }), 'V1', '2027-01-01T00:00:00Z', '2028-07-01T00:00:00Z');
  assert.deepEqual(out, [{ attractionId: 'A', artist: 'A', url: 'https://tm/A' }, { attractionId: 'B', artist: 'B', url: 'https://tm/B' }]);
  assert.equal(s.seen.length, 2);
});

test('venueId is null without an exact name match', async () => {
  const s = stub([200, { _embedded: { venues: [{ id: 'X', name: 'Enterprise Center Garage' }] } }]);
  assert.equal(await venueId(tmClient({ key: 'k', fetchFn: s.fetchFn, pause: 0 }), { name: 'Enterprise Center', state: 'MO' }), null);
});

test('venueId prefers an exact name match', async () => {
  const s = stub([200, { _embedded: { venues: [{ id: 'X', name: 'Enterprise Center Garage' }, { id: 'Y', name: 'Enterprise Center' }] } }]);
  assert.equal(await venueId(tmClient({ key: 'k', fetchFn: s.fetchFn, pause: 0 }), { name: 'Enterprise Center', state: 'MO' }), 'Y');
});
