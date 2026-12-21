// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { score } from './score.mjs';

const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const arrowhead = venues.find((v) => v.slug === 'arrowhead');
const tmobile = venues.find((v) => v.slug === 'tmobile');
const pts = (r, label) => r.parts.find((p) => p.label === label);

const neutral = { date: '2027-01-05', time: '19:00', draw: 0.5, price: null, weather: null, competing: 0 };
const busy = { draw: 0.9, price: { lowest: 260, lowestThen: 200, listings: 1500, listingsThen: 2000 },
  weather: { tempF: 15, precipMm: 0, windMph: 10 }, competing: 1, time: '12:00' };

test('neutral input scores 50, Normal, with all six parts at 0', () => {
  const r = score(neutral, tmobile);
  assert.equal(r.score, 50);
  assert.equal(r.tier, 'Normal');
  assert.deepEqual(r.parts.map((p) => p.label), ['Draw', 'Price trend', 'Listings', 'Weather', 'Competing events', 'Day']);
  assert.ok(r.parts.every((p) => p.points === 0));
});

test('Arrowhead intensity mode: cold costs 5, a competing event adds 5', () => {
  const r = score({ ...busy, date: '2026-12-27' }, arrowhead);
  assert.equal(r.score, 82); // 50 + 20 + 9 + 2.5 - 5 + 5 = 81.5
  assert.equal(r.tier, 'Peak');
  assert.equal(pts(r, 'Weather').points, -5);
  assert.equal(pts(r, 'Competing events').points, 5);
});

test('T-Mobile crowd mode: competing event costs 5, Saturday adds 5, no cold penalty', () => {
  const r = score({ ...busy, date: '2027-01-09' }, tmobile);
  assert.equal(pts(r, 'Weather').points, 0);
  assert.equal(pts(r, 'Competing events').points, -5);
  assert.equal(pts(r, 'Day').points, 5);
  assert.equal(r.score, 82);
});

test('rain costs 10 in crowd mode and 8 in intensity mode', () => {
  const wet = { ...neutral, weather: { tempF: 50, precipMm: 2, windMph: 5 } };
  assert.equal(pts(score(wet, tmobile), 'Weather').points, -10);
  assert.equal(pts(score(wet, arrowhead), 'Weather').points, -8);
});

test('no start time: weather and competing parts are 0 with "start time TBA"', () => {
  const r = score({ ...busy, date: '2026-12-27', time: null }, arrowhead);
  for (const label of ['Weather', 'Competing events']) {
    assert.equal(pts(r, label).points, 0);
    assert.equal(pts(r, label).detail, 'start time TBA');
  }
});

test('missing price history gives 0 points and "not enough history", never NaN', () => {
  const r = score({ ...neutral, price: { lowest: 200, lowestThen: null, listings: 900, listingsThen: null } }, tmobile);
  assert.equal(pts(r, 'Price trend').points, 0);
  assert.equal(pts(r, 'Price trend').detail, 'not enough history');
  assert.equal(pts(r, 'Listings').detail, 'not enough history');
  assert.ok(Number.isFinite(r.score));
});

test('score is clamped to 100', () => {
  const r = score({ date: '2026-12-27', time: '12:00', draw: 1, price: { lowest: 400, lowestThen: 200, listings: 0, listingsThen: 2000 },
    weather: null, competing: 3 }, arrowhead);
  assert.equal(r.score, 100);
});

test('competing caps at +10 in intensity and floors at -10 in crowd mode', () => {
  assert.equal(pts(score({ ...neutral, competing: 3 }, arrowhead), 'Competing events').points, 10);
  assert.equal(pts(score({ ...neutral, competing: 3 }, tmobile), 'Competing events').points, -10);
});

test('every venue tier figure has a value and a source', () => {
  for (const v of venues) for (const t of ['Low', 'Normal', 'High', 'Peak']) for (const [k, f] of Object.entries(v.tiers[t])) {
    assert.ok(f.value !== undefined && f.source, `${v.slug} ${t} ${k}`);
  }
});
