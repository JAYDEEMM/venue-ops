// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { venueOf, toRow, snapshotQuery } from './snapshot.mjs';

const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));

test('venueOf matches venue name variants and ignores unknown venues', () => {
  assert.equal(venueOf('GEHA Field at Arrowhead Stadium', venues).slug, 'arrowhead');
  assert.equal(venueOf('Arrowhead Stadium', venues).slug, 'arrowhead');
  assert.equal(venueOf('The Bottleneck', venues), null);
});

test('toRow keys a SeatGeek event by venue slug and local date', () => {
  const sg = { id: 9, title: 'Patriots at Chiefs', datetime_local: '2026-12-21T12:00:00',
    venue: { name: 'GEHA Field at Arrowhead Stadium' }, stats: { lowest_price: 212, average_price: 340, listing_count: 1800 } };
  assert.deepEqual(toRow(sg, venues), { key: 'arrowhead|2026-12-21', sgId: 9, title: 'Patriots at Chiefs', lowest: 212, average: 340, listings: 1800 });
});

test('toRow gives null prices when stats are missing, and null for unknown venues', () => {
  const sg = { id: 1, title: 'x', datetime_local: '2027-01-09T15:00:00', venue: { name: 'T-Mobile Center' }, stats: {} };
  assert.deepEqual(toRow(sg, venues), { key: 'tmobile|2027-01-09', sgId: 1, title: 'x', lowest: null, average: null, listings: null });
  assert.equal(toRow({ ...sg, venue: { name: 'The Bottleneck' } }, venues), null);
});

test('snapshotQuery asks SeatGeek for events at the venue by id', () => {
  const q = snapshotQuery(venues.find((v) => v.slug === 'arrowhead'), 'c', '2026-12-21');
  assert.equal(q.get('venue.id'), '1128');
  assert.equal(q.get('datetime_local.gte'), '2026-12-21');
  assert.equal(q.get('q'), null);
  assert.equal(snapshotQuery(venues.find((v) => v.slug === 'tmobile'), 'c', '2026-12-21').get('venue.id'), '84');
});

test('toRow matches SeatGeek venue names', () => {
  assert.equal(venueOf('Arrowhead Stadium', venues)?.slug, 'arrowhead');
  assert.equal(venueOf('T-Mobile Center', venues)?.slug, 'tmobile');
});
