// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recommend } from './recommend.mjs';

const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const [arrowhead, tmobile] = ['arrowhead', 'tmobile'].map((s) => venues.find((v) => v.slug === s));

test('Arrowhead Peak noon game in the cold: lots 07:00, gates 10:00, hot drinks, premium open', () => {
  const r = recommend({ tier: 'Peak' }, arrowhead, { time: '12:00' }, { tempF: 15, precipMm: 0, windMph: 10 });
  assert.equal(r.lotsOpen, '07:00');
  assert.equal(r.gatesOpen, '10:00');
  assert.equal(r.staff, 3600);
  assert.equal(r.fnbLevel, 'maximum');
  assert.ok(r.fnbNotes.includes('Stock extra hot drinks'));
  assert.equal(r.premiumOpen, true);
  assert.deepEqual(r.sources, ['assumption']);
});

test('T-Mobile Low with no start time: no clock times, premium closed', () => {
  const r = recommend({ tier: 'Low' }, tmobile, { time: null }, null);
  assert.equal(r.gatesOpen, null);
  assert.equal(r.lotsOpen, null);
  assert.equal(r.premiumOpen, false);
  assert.deepEqual(r.fnbNotes, []);
});

test('half-hour lot times and heat and rain notes', () => {
  const r = recommend({ tier: 'High' }, tmobile, { time: '19:00' }, { tempF: 90, precipMm: 3, windMph: 5 });
  assert.equal(r.lotsOpen, '16:30');
  assert.deepEqual(r.fnbNotes, ['Stock extra water and ice', 'Expect concourse crowding: fans arrive later and stay inside']);
});

test('never recommends a parking price', () => {
  const r = recommend({ tier: 'Peak' }, arrowhead, { time: '12:00' }, null);
  assert.ok(!Object.keys(r).some((k) => /price/i.test(k)));
});
