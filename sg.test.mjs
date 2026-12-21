// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toTourDate, sgClient, BudgetSpent, venueEvents, venueId, artistTour, sgError } from './sg.mjs';

const sgEvent = { datetime_local: '2027-03-06T19:30:00', date_tbd: false, url: 'https://seatgeek.com/x',
  venue: { name: 'Enterprise Center', city: 'St. Louis', state: 'MO', location: { lat: 38.6268, lon: -90.2026 } },
  performers: [{ id: 7, name: 'Opener' }, { id: 9, name: 'Artist X', primary: true }] };

const stub = (...responses) => {
  const seen = [];
  const fetchFn = async (url) => { seen.push(String(url)); const [status, body] = responses[Math.min(seen.length - 1, responses.length - 1)]; return new Response(JSON.stringify(body), { status }); };
  return { fetchFn, seen };
};

test('toTourDate maps a SeatGeek event to a tour date', () => {
  assert.deepEqual(toTourDate(sgEvent), { date: '2027-03-06', venue: 'Enterprise Center', city: 'St. Louis', state: 'MO', lat: 38.6268, lon: -90.2026 });
});

test('toTourDate keeps a date whose venue has no location, and drops a date not yet set', () => {
  assert.deepEqual(toTourDate({ ...sgEvent, venue: { name: 'Livestream' } }),
    { date: '2027-03-06', venue: 'Livestream', city: '', state: '', lat: null, lon: null });
  assert.equal(toTourDate({ ...sgEvent, date_tbd: true }), null);
  assert.equal(toTourDate({}), null);
});

test('a second 429 means the rate limit is spent', async () => {
  const s = stub([429, {}]);
  await assert.rejects(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0, retryWait: 0 }).get('/x', {}), BudgetSpent);
});

test('the client refuses the call that would go over budget', async () => {
  const s = stub([200, {}]);
  const c = sgClient({ clientId: 'SECRET', budget: 2, fetchFn: s.fetchFn, pause: 0 });
  await c.get('/2/events', {});
  await c.get('/2/events', {});
  await assert.rejects(c.get('/2/events', {}), BudgetSpent);
  assert.equal(s.seen.length, 2);
  assert.equal(c.calls(), 2);
});

test('the client sends the client id, retries once on 429 and never leaks the id in errors', async () => {
  const s = stub([429, {}], [200, { ok: 1 }]);
  assert.deepEqual(await sgClient({ clientId: 'SECRET', fetchFn: s.fetchFn, pause: 0, retryWait: 0 }).get('/2/events', { q: 'a' }), { ok: 1 });
  assert.equal(s.seen.length, 2);
  assert.equal(new URL(s.seen[0]).searchParams.get('client_id'), 'SECRET');
  assert.match(s.seen[0], /^https:\/\/api\.seatgeek\.com\/2\/events\?/);
  const bad = stub([500, {}]);
  await assert.rejects(sgClient({ clientId: 'SECRET', fetchFn: bad.fetchFn, pause: 0 }).get('/x', {}),
    (err) => err.message === 'SeatGeek 500' && !err.message.includes('SECRET'));
});

test("venueEvents follows pages and returns each concert's headliner", async () => {
  const page = (n, name) => [200, { meta: { total: 2, per_page: 1, page: n }, events: [{ url: `https://sg/${name}`, performers: [{ id: name, name, primary: true }] }] }];
  const s = stub(page(1, 'A'), page(2, 'B'));
  const out = await venueEvents(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), 'V1', '2027-01-01T00:00:00', '2028-07-01T00:00:00');
  assert.deepEqual(out, [{ attractionId: 'A', artist: 'A', url: 'https://sg/A' }, { attractionId: 'B', artist: 'B', url: 'https://sg/B' }]);
  assert.equal(s.seen.length, 2);
  const q = new URL(s.seen[0]).searchParams;
  assert.equal(q.get('venue.id'), 'V1');
  assert.equal(q.get('taxonomies.name'), 'concert');
  assert.equal(q.get('datetime_utc.gte'), '2027-01-01T00:00:00');
  assert.equal(new URL(s.seen[1]).searchParams.get('page'), '2');
});

test('venueEvents skips events with no performer', async () => {
  const s = stub([200, { meta: { total: 1, per_page: 100 }, events: [{ url: 'u', performers: [] }] }]);
  assert.deepEqual(await venueEvents(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), 'V1', 's', 'e'), []);
});

test('artistTour asks for the performer and maps every date', async () => {
  const s = stub([200, { meta: { total: 1, per_page: 100 }, events: [sgEvent] }]);
  const out = await artistTour(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), '9', 's', 'e');
  assert.equal(out.length, 1);
  assert.equal(new URL(s.seen[0]).searchParams.get('performers.id'), '9');
});

test('venueId is null without an exact name match', async () => {
  const s = stub([200, { venues: [{ id: 1, name: 'Enterprise Center Garage' }] }]);
  assert.equal(await venueId(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), { name: 'Enterprise Center', state: 'MO' }), null);
});

test('venueId prefers an exact name match', async () => {
  const s = stub([200, { venues: [{ id: 1, name: 'Enterprise Center Garage' }, { id: 2, name: 'Enterprise Center' }] }]);
  assert.equal(await venueId(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), { name: 'Enterprise Center', state: 'MO' }), 2);
  assert.equal(new URL(s.seen[0]).searchParams.get('state'), 'MO');
});

test("errors carry SeatGeek's message but never the client id, even if the body echoes it", async () => {
  const s = stub([403, { status: 403, message: 'Invalid client credentials', errors: [{ code: 40302 }] }]);
  await assert.rejects(sgClient({ clientId: 'SECRET', fetchFn: s.fetchFn, pause: 0 }).get('/2/events', {}),
    (err) => err.message === 'SeatGeek 403: Invalid client credentials (40302)');
  const echo = stub([403, { message: 'Bad client_id SECRET' }]);
  await assert.rejects(sgClient({ clientId: 'SECRET', fetchFn: echo.fetchFn, pause: 0 }).get('/2/events', {}),
    (err) => !err.message.includes('SECRET') && err.message.startsWith('SeatGeek 403: '));
});

test('sgError falls back to the bare status when the body is not JSON', async () => {
  assert.equal(await sgError(new Response('<html>', { status: 502 }), 'k'), 'SeatGeek 502');
});

test('venueId accepts a SeatGeek name that extends ours, like "CHI Health Center Omaha"', async () => {
  const s = stub([200, { venues: [{ id: 297, name: 'Hackensack Meridian Health Theatre at Count Basie Center' }, { id: 107, name: 'CHI Health Center Omaha' }] }]);
  assert.equal(await venueId(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), { name: 'CHI Health Center', city: 'Omaha', state: 'NE' }), 107);
});

test('venueId uses a pinned seatgeekId without any call', async () => {
  const s = stub([200, {}]);
  assert.equal(await venueId(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), { name: 'X', state: 'MN', seatgeekId: 55 }), 55);
  assert.equal(s.seen.length, 0);
});

test('venueId with no name match lists what SeatGeek has nearby, and returns null', async () => {
  const s = stub([200, { venues: [{ id: 1, name: 'Scheels Arena' }] }], [200, { venues: [{ id: 9, name: "Casey's Center", city: 'Des Moines', state: 'IA' }] }]);
  const warn = console.warn; const warned = [];
  console.warn = (m) => warned.push(m);
  try {
    assert.equal(await venueId(sgClient({ clientId: 'c', fetchFn: s.fetchFn, pause: 0 }), { name: 'Wells Fargo Arena', state: 'IA', lat: 41.59, lon: -93.62 }), null);
  } finally { console.warn = warn; }
  const geo = new URL(s.seen[1]).searchParams;
  assert.equal(geo.get('lat'), '41.59');
  assert.equal(geo.get('range'), '1mi');
  assert.deepEqual(warned, ["SeatGeek: no venue match for Wells Fargo Arena; nearby: Casey's Center (9)"]);
});
