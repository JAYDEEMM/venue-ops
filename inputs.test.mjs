// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawFor, parseStandings, weatherAt, competingCount, priceInput } from './inputs.mjs';

const cfg = { rivals: ['Las Vegas Raiders'], default: 'normal', levels: { low: 0.25, normal: 0.5, high: 0.75, huge: 1 }, tiers: { 'c2': 'huge' } };
const standings = new Map([['New England Patriots', 0.75], ['Las Vegas Raiders', 0.2]]);

test('drawFor Chiefs games: 0.6 x opponent win pct + 0.4 if rival', () => {
  assert.equal(drawFor({ id: 'g1', title: 'New England Patriots at Kansas City Chiefs' }, standings, cfg), 0.45);
  assert.equal(drawFor({ id: 'g2', title: 'Las Vegas Raiders at Kansas City Chiefs' }, standings, cfg), 0.52);
});

test('drawFor other events: hand-set tier, else the default', () => {
  assert.equal(drawFor({ id: 'c1', title: 'Some Band' }, standings, cfg), 0.5);
  assert.equal(drawFor({ id: 'c2', title: 'Huge Band' }, standings, cfg), 1);
  assert.equal(drawFor({ id: 'g3', title: 'Unknown Team at Kansas City Chiefs' }, standings, cfg), 0.5);
});

test('parseStandings reads team win percentages from ESPN', () => {
  const espn = { children: [{ standings: { entries: [
    { team: { displayName: 'Buffalo Bills' }, stats: [{ name: 'wins', value: 12 }, { name: 'winPercent', value: 0.857 }] },
    { team: { displayName: 'Las Vegas Raiders' }, stats: [{ name: 'winPercent', value: 0.2 }] }] } }] };
  assert.deepEqual([...parseStandings(espn)], [['Buffalo Bills', 0.857], ['Las Vegas Raiders', 0.2]]);
});

const forecast = { hourly: { time: ['2027-01-05T18:00', '2027-01-05T19:00'], temperature_2m: [30, 28], precipitation: [0, 1.5], wind_speed_10m: [8, 12] } };

test('weatherAt picks the start hour from a Central-time forecast', () => {
  assert.deepEqual(weatherAt(forecast, '2027-01-05', '19:30'), { tempF: 28, precipMm: 1.5, windMph: 12 });
});

test('weatherAt is null beyond the forecast or with no start time', () => {
  assert.equal(weatherAt(forecast, '2027-02-01', '19:00'), null);
  assert.equal(weatherAt(forecast, '2027-01-05', null), null);
  assert.equal(weatherAt(null, '2027-01-05', '19:00'), null);
});

const ev = (id, time, lat, venue) => ({ id, date: '2027-09-12', time, lat, lon: -94.5, venue });

test('competingCount counts big events elsewhere within 3 hours', () => {
  const chiefs = ev('chiefs', '12:00', 39.04, 'GEHA Field at Arrowhead Stadium');
  assert.equal(competingCount(chiefs, [chiefs, ev('royals', '14:30', 39.05, 'Kauffman Stadium')]), 1);
  assert.equal(competingCount(chiefs, [chiefs, ev('same', '13:00', 39.04, 'GEHA Field at Arrowhead Stadium')]), 0);
});

const snaps = [
  { date: '2027-01-02', rows: [{ key: 'tmobile|2027-01-09', lowest: 100, listings: 900 }] },
  { date: '2027-01-08', rows: [{ key: 'tmobile|2027-01-09', lowest: 120, listings: 700 }] },
];

test('priceInput compares today with the snapshot a week earlier, or the oldest 3+ days back', () => {
  assert.deepEqual(priceInput(snaps, 'tmobile|2027-01-09', '2027-01-08'), { lowest: 120, lowestThen: 100, listings: 700, listingsThen: 900 });
});

test('priceInput with only today has no "then"; with no row today it is null', () => {
  assert.deepEqual(priceInput(snaps.slice(1), 'tmobile|2027-01-09', '2027-01-08'), { lowest: 120, lowestThen: null, listings: 700, listingsThen: null });
  assert.equal(priceInput(snaps, 'tmobile|2027-01-09', '2027-01-09'), null);
  assert.equal(priceInput([], 'tmobile|2027-01-09', '2027-01-08'), null);
});

test('weatherAt is null when the forecast hour has null values (end of the forecast window)', () => {
  const f = { hourly: { time: ['2027-01-05T19:00'], temperature_2m: [null], precipitation: [null], wind_speed_10m: [null] } };
  assert.equal(weatherAt(f, '2027-01-05', '19:00'), null);
});
