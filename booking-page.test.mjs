// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowText } from './booking-page.mjs';

const stop = (date, city) => ({ date, city, venue: `${city} Arena`, state: 'XX', lat: 1, lon: 1 });
const gap = { kind: 'gap', artist: 'Arena Act', from: stop('2027-03-06', 'St. Louis'), to: stop('2027-03-10', 'Denver'), daysOff: 3, detourMi: 12,
  offer: [{ date: '2027-03-07', status: 'open' }, { date: '2027-03-08', status: 'unknown' }], sizes: [18096] };
const stadium = { kind: 'stadium', artist: 'Stadium Act', regional: [stop('2027-06-12', 'St. Louis')], offer: [], note: 'No open weekend dates nearby; consider a midweek date', sizes: [] };

test('rowText describes a routing gap', () => {
  const r = rowText(gap);
  assert.equal(r.title, 'Arena Act');
  assert.equal(r.route, 'St. Louis Sat Mar 6 → 3 days off → Denver Wed Mar 10 · KC detour +12 mi');
  assert.equal(r.size, 'plays 18,096-seat rooms');
  assert.deepEqual(r.offers, [{ text: 'Sun Mar 7', status: 'open' }, { text: 'Mon Mar 8 (calendar not available, confirm availability)', status: 'unknown' }]);
});

test('rowText describes a stadium tour with no open dates, and an unknown size', () => {
  const r = rowText(stadium);
  assert.equal(r.route, 'Nearby: St. Louis Sat Jun 12, 2027 · no KC date');
  assert.deepEqual(r.offers, []);
  assert.equal(r.note, stadium.note);
  assert.equal(r.size, 'size unknown');
});

test('rowText says KC is on the way when the detour is under 10 miles', () => {
  assert.match(rowText({ ...gap, detourMi: 4 }).route, / · KC is on the way$/);
});

test('rowText gives a size range when the tour plays several known rooms', () => {
  assert.equal(rowText({ ...gap, sizes: [18096, 15004] }).size, 'plays 15,004–18,096-seat rooms');
});
