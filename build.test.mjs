// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assemble, archivePlans } from './build.mjs';

const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const drawConfig = JSON.parse(readFileSync(new URL('./draw.json', import.meta.url)));
const ev = (id, title, date, time, venue, lat) => ({ id, title, type: 'sports', date, time, venue, lat, lon: -94.5, url: `https://x/${id}` });

const events = [
  ev('concert', 'Big Band', '2027-01-09', null, 'T-Mobile Center', 39.0975),
  ev('game', 'Las Vegas Raiders at Kansas City Chiefs', '2027-01-03', '12:00', 'GEHA Field at Arrowhead Stadium', 39.0489),
  ev('club', 'Small Band', '2027-01-03', '20:00', 'The Bottleneck', 38.97),
  ev('past', 'Denver Broncos at Kansas City Chiefs', '2026-12-01', '12:00', 'GEHA Field at Arrowhead Stadium', 39.0489),
];
const forecast = { hourly: { time: ['2027-01-03T12:00'], temperature_2m: [10], precipitation: [0], wind_speed_10m: [5] } };
const ctx = { standings: new Map([['Las Vegas Raiders', 0.2]]), forecasts: new Map([['arrowhead', forecast]]),
  snapshots: [], drawConfig, today: '2027-01-02' };

test('assemble keeps upcoming events at configured venues, in date order', () => {
  const out = assemble(events, venues, ctx);
  assert.deepEqual(out.map((e) => e.id), ['game', 'concert']);
  assert.deepEqual(out.map((e) => e.slug), ['arrowhead', 'tmobile']);
});

test('assemble fills inputs, scores and recommendations', () => {
  const [game, concert] = assemble(events, venues, ctx);
  assert.equal(game.input.draw, 0.52);
  assert.deepEqual(game.input.weather, { tempF: 10, precipMm: 0, windMph: 5 });
  assert.equal(game.recs.lotsOpen !== null, true);
  assert.equal(concert.input.weather, null);
  assert.equal(concert.input.price, null);
  for (const e of [game, concert]) assert.ok(Number.isFinite(e.result.score));
});

const planEvent = (id, date, staff = 2800) => ({ id, slug: 'arrowhead', title: 'T', venue: 'V', date, time: '19:15', url: 'u',
  input: { x: 1 }, result: { score: 41, tier: 'Normal', parts: [] }, recs: { staff, gatesOpen: '17:45', lotsOpen: '15:15' }, brief: 'b', briefSource: 'ai' });
const tempDir = () => pathToFileURL(mkdtempSync(join(tmpdir(), 'plans-')) + '/');

test('archivePlans writes a plan only for events dated today', () => {
  const dir = tempDir();
  assert.deepEqual(archivePlans([planEvent('a', '2026-12-27'), planEvent('b', '2026-12-28')], '2026-12-27', dir), ['a']);
  const saved = JSON.parse(readFileSync(new URL('a.json', dir)));
  assert.equal(saved.result.tier, 'Normal');
  assert.equal(saved.recs.gatesOpen, '17:45');
  assert.equal('brief' in saved || 'input' in saved, false);
});

test('archivePlans never overwrites the morning plan', () => {
  const dir = tempDir();
  archivePlans([planEvent('a', '2026-12-27', 2800)], '2026-12-27', dir);
  assert.deepEqual(archivePlans([planEvent('a', '2026-12-27', 9999)], '2026-12-27', dir), []);
  assert.equal(JSON.parse(readFileSync(new URL('a.json', dir))).recs.staff, 2800);
});

test('after-config lists every topic but Other venue with keywords', () => {
  const c = JSON.parse(readFileSync(new URL('./after-config.json', import.meta.url)));
  assert.deepEqual(Object.keys(c.topics), ['Parking and traffic', 'Entry and lines', 'Concessions', 'Restrooms', 'Staff and security', 'Seats and sound']);
  for (const words of Object.values(c.topics)) {
    assert.ok(words.length >= 5);
    assert.ok(words.every((w) => w === w.toLowerCase()));
  }
});
