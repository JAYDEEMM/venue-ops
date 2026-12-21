// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KC, miles, detour } from './routing.mjs';

const regional = JSON.parse(readFileSync(new URL('./regional-venues.json', import.meta.url)));
const STL = { lat: 38.627, lon: -90.199 }, DEN = { lat: 39.7392, lon: -104.9903 };
const CHI = { lat: 41.8781, lon: -87.6298 }, MSP = { lat: 44.9778, lon: -93.265 };

test('miles is great-circle distance', () => {
  assert.ok(Math.abs(miles(KC, STL) - 238) < 3, String(miles(KC, STL)));
  assert.equal(miles(KC, KC), 0);
});

test('detour is the extra distance of going through KC', () => {
  assert.ok(detour(STL, DEN) < 30);
  assert.ok(detour(CHI, MSP) > 300);
});

test('every regional venue has a tier, a capacity, a source and sits within 500 miles of KC', () => {
  for (const r of regional) {
    assert.ok(['arena', 'stadium'].includes(r.tier), r.name);
    assert.equal(typeof r.capacity, 'number', r.name);
    assert.ok(r.source.startsWith('https://'), r.name);
    assert.ok(miles(KC, r) <= 500, `${r.name} ${Math.round(miles(KC, r))}`);
  }
});
