// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KC, miles, detour, takenDates, offerStatus, playsKC, arenaGaps, stadiumRow } from './routing.mjs';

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

const td = (date, city, lat, lon) => ({ date, venue: `${city} Arena`, city, state: 'XX', lat, lon });
const tour = (...dates) => ({ artist: 'Artist X', attractionId: 'K1', url: 'https://tm/x', dates });
const ctx = { taken: new Set(), calendarEnd: '2027-11-15', today: '2027-01-01' };
const stlToDen = tour(td('2027-03-06', 'St. Louis', STL.lat, STL.lon), td('2027-03-10', 'Denver', DEN.lat, DEN.lon));

test('arenaGaps offers the open days between a regional date and the next stop', () => {
  const rows = arenaGaps(stlToDen, ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'gap');
  assert.equal(rows[0].daysOff, 3);
  assert.ok(rows[0].detourMi < 30);
  assert.deepEqual(rows[0].offer, ['2027-03-07', '2027-03-08', '2027-03-09'].map((date) => ({ date, status: 'open' })));
});

test('arenaGaps drops a gap whose days are all taken at the venue', () => {
  assert.deepEqual(arenaGaps(stlToDen, { ...ctx, taken: new Set(['2027-03-07', '2027-03-08', '2027-03-09']) }), []);
});

test('arenaGaps needs 1 to 4 days off and a detour of 300 miles or less', () => {
  assert.deepEqual(arenaGaps(tour(td('2027-03-06', 'St. Louis', STL.lat, STL.lon), td('2027-03-13', 'Denver', DEN.lat, DEN.lon)), ctx), []);
  assert.deepEqual(arenaGaps(tour(td('2027-03-06', 'St. Louis', STL.lat, STL.lon), td('2027-03-07', 'Denver', DEN.lat, DEN.lon)), ctx), []);
  assert.deepEqual(arenaGaps(tour(td('2027-03-06', 'Chicago', CHI.lat, CHI.lon), td('2027-03-09', 'Minneapolis', MSP.lat, MSP.lon)), ctx), []);
});

test('arenaGaps dedupes a date listed twice (two shows in one day)', () => {
  const t = tour(td('2027-03-06', 'St. Louis', STL.lat, STL.lon), td('2027-03-06', 'St. Louis', STL.lat, STL.lon), td('2027-03-10', 'Denver', DEN.lat, DEN.lon));
  const rows = arenaGaps(t, ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].daysOff, 3);
});

test('offer dates after the calendar ends are "unknown", never open', () => {
  const rows = arenaGaps(stlToDen, { ...ctx, calendarEnd: '2027-03-07' });
  assert.deepEqual(rows[0].offer.map((o) => o.status), ['open', 'unknown', 'unknown']);
  assert.equal(offerStatus('2027-03-07', new Set(['2027-03-07']), '2027-11-15'), null);
});

test('a tour date without coordinates still counts as a show day, never NaN and never offered', () => {
  const t = tour(td('2027-03-06', 'St. Louis', STL.lat, STL.lon), td('2027-03-08', 'TBA', null, null), td('2027-03-10', 'Denver', DEN.lat, DEN.lon));
  const rows = arenaGaps(t, ctx);
  assert.ok(rows.every((r) => Number.isFinite(r.detourMi)));
  assert.ok(rows.every((r) => r.offer.every((o) => o.date !== '2027-03-08')));
});

test('arenaGaps only looks 12 months ahead', () => {
  assert.deepEqual(arenaGaps(stlToDen, { ...ctx, today: '2026-01-01' }), []);
});

test('playsKC spots a date within 50 miles of KC', () => {
  assert.equal(playsKC(tour(td('2027-03-06', 'KC', 39.05, -94.48))), true);
  assert.equal(playsKC(stlToDen), false);
});

test('takenDates maps each KC venue to its booked dates', () => {
  const venues = [{ slug: 'tmobile', match: 't-mobile center' }];
  const t = takenDates([{ date: '2027-03-07', venue: 'T-Mobile Center' }, { date: '2027-03-08', venue: 'The Bottleneck' }], venues);
  assert.deepEqual([...t.get('tmobile')], ['2027-03-07']);
});

const dome = { lat: 38.6328, lon: -90.1885 };

test('stadiumRow suggests up to 3 open Fri-Sun dates nearest the regional date, skipping show days', () => {
  const r = stadiumRow(tour(td('2027-06-12', 'St. Louis', dome.lat, dome.lon)), ctx);
  assert.equal(r.kind, 'stadium');
  assert.deepEqual(r.offer.map((o) => o.date), ['2027-06-11', '2027-06-13', '2027-06-06']); // never the day it plays St. Louis
  assert.equal(r.note, null);
});

test('stadiumRow keeps the row with no offers when Sept-Jan blocks every nearby weekend', () => {
  const r = stadiumRow(tour(td('2027-10-16', 'St. Louis', dome.lat, dome.lon)), ctx);
  assert.deepEqual(r.offer, []);
});

test('stadiumRow is null without a regional date in the next 18 months', () => {
  assert.equal(stadiumRow(tour(td('2029-06-12', 'St. Louis', dome.lat, dome.lon)), ctx), null);
  assert.equal(stadiumRow(tour(td('2027-06-12', 'Denver', DEN.lat, DEN.lon)), ctx), null);
});

test('stadiumRow looks past a regional date in football season to a later one with open weekends', () => {
  const r = stadiumRow(tour(td('2027-10-16', 'Chicago', CHI.lat, CHI.lon), td('2028-05-13', 'St. Louis', dome.lat, dome.lon)), { ...ctx, calendarEnd: '2028-12-31' });
  assert.equal(r.offer[0].date, '2028-05-12');
  assert.equal(r.note, null);
});

test('stadiumRow says football season when that is why there are no dates', () => {
  const r = stadiumRow(tour(td('2027-10-16', 'St. Louis', dome.lat, dome.lon)), ctx);
  assert.equal(r.note, 'Nearby weekends fall in football season (Sept–Jan); consider a spring or summer date');
});

test('stadiumRow suggests midweek when nearby weekends are booked, not in season', () => {
  const taken = new Set();
  for (let d = 2; d <= 22; d++) taken.add(`2027-06-${String(d).padStart(2, '0')}`);
  const r = stadiumRow(tour(td('2027-06-12', 'St. Louis', dome.lat, dome.lon)), { ...ctx, taken });
  assert.equal(r.note, 'No open weekend dates nearby; consider a midweek date');
});
