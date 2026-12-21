// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowView, whatIfInput } from './app.mjs';

const ev = (time, price) => ({ title: 'Patriots at Chiefs', date: '2026-12-21', time, input: { price }, result: { score: 82, tier: 'Peak' } });

test('rowView shows price trend, missing history, or no price data', () => {
  assert.equal(rowView(ev('12:00', { lowest: 212, lowestThen: 180, listings: 1, listingsThen: 2 }), true).priceText, '$212 low, ▲18% 7d');
  assert.equal(rowView(ev('12:00', { lowest: 140, lowestThen: 146, listings: 1, listingsThen: 2 }), true).priceText, '$140 low, ▼4% 7d');
  assert.equal(rowView(ev('12:00', { lowest: 212, lowestThen: null }), true).priceText, 'not enough history');
  assert.equal(rowView(ev('12:00', null), false).priceText, 'No price data yet');
});

test('rowView label has the date and time, or time TBA', () => {
  assert.equal(rowView(ev('19:15', null), false).label, 'Mon Dec 21 · 7:15 PM · Patriots at Chiefs');
  assert.match(rowView(ev(null, null), false).label, /time TBA/);
  assert.equal(rowView(ev(null, null), false).tier, 'Peak');
});

test('whatIfInput turns form values into a score input', () => {
  const levels = { low: 0.25, normal: 0.5, high: 0.75, huge: 1 };
  assert.deepEqual(whatIfInput({ date: '2027-09-12', time: '12:00', draw: 'high', tempF: '20', precip: 'yes', competing: '1' }, levels),
    { date: '2027-09-12', time: '12:00', draw: 0.75, price: null, weather: { tempF: 20, precipMm: 2, windMph: 0 }, competing: 1 });
  assert.equal(whatIfInput({ date: '2027-09-12', time: '12:00', draw: 'low', tempF: '70', precip: 'no', competing: '0' }, levels).weather.precipMm, 0);
});

test('pickVenue falls back to the first venue for an unknown or missing ?venue=', async () => {
  const { pickVenue } = await import('./app.mjs');
  const venues = [{ slug: 'arrowhead' }, { slug: 'tmobile' }];
  assert.equal(pickVenue('tmobile', venues), 'tmobile');
  assert.equal(pickVenue('nope', venues), 'arrowhead');
  assert.equal(pickVenue(null, venues), 'arrowhead');
});
