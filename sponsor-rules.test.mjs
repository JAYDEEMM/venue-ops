import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seasonWindow, assetLine, sponsorCard, money, count, ratioText, noteFacts, templateNote, ratioReason } from './sponsor-rules.mjs';
import { numbersOk } from './brief.mjs';

const a = (value) => ({ value, source: 'assumption', note: 't' });
const config = {
  assets: {
    ribbon: { label: 'LED ribbon', reach: a(0.5), cpm: a(10), broadcastCpm: a(2), onBroadcast: true, appliesTo: ['nfl'] },
    booth: { label: 'Concourse booth', reach: a(0.1), cpm: a(20), onBroadcast: false, appliesTo: ['nfl', 'concert'] },
  },
  fill: { arrowhead: { Normal: a(1), High: a(1) } },
  viewers: { 'national-prime': a(20_000_000), 'national-day': a(15_000_000), regional: a(5_000_000) },
  typicalShows: { arrowhead: a(10) },
};
const venue = { slug: 'arrowhead', capacity: { value: 10_000 } };
const show = (id, type, broadcast, delivered = false) => ({ id, date: '2026-12-21', type, tier: 'Normal', broadcast, delivered });

test('seasonWindow picks the NFL season or the calendar year', () => {
  assert.deepEqual([seasonWindow('arrowhead', '2026-12-21').start, seasonWindow('arrowhead', '2026-12-21').end], ['2026-09-01', '2027-01-31']);
  assert.deepEqual([seasonWindow('arrowhead', '2027-03-10').start, seasonWindow('arrowhead', '2027-03-10').end], ['2027-09-01', '2028-01-31']);
  assert.deepEqual([seasonWindow('tmobile', '2026-12-21').start, seasonWindow('tmobile', '2026-12-21').end], ['2026-01-01', '2026-12-31']);
  assert.equal(seasonWindow('arrowhead', '2026-12-21').label, '2026 NFL season');
});

test('assetLine counts in-venue and broadcast impressions only where the asset applies', () => {
  const l = assetLine({ type: 'ribbon', perShow: 1 }, [show('g', 'nfl', 'national-prime'), show('c', 'concert', null)], config, venue);
  assert.equal(l.shows, 1);
  assert.equal(l.inVenue, 5_000); // 10,000 × fill 1 × reach 0.5
  assert.equal(l.broadcast, 20_000_000);
  assert.equal(l.value, 5_000 / 1000 * 10 + 20_000_000 / 1000 * 2);
});

test('assetLine treats a missing broadcast as zero', () => {
  const l = assetLine({ type: 'ribbon', perShow: 2 }, [show('g', 'nfl', null)], config, venue);
  assert.equal(l.broadcast, 0);
  assert.equal(l.inVenue, 10_000);
});

test('sponsorCard splits delivered and projected and computes the per-show ratio', () => {
  const shows = [show('1', 'nfl', 'regional', true), show('2', 'nfl', 'regional', true), show('3', 'nfl', 'regional'), show('4', 'concert', null)];
  const c = sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }, { type: 'booth', perShow: 1 }] }, shows, config, venue);
  assert.equal(c.delivered.shows, 2);
  assert.equal(c.projected.shows, 2);
  assert.equal(c.counted, 4);
  const value = 3 * (50 + 10_000) + 4 * (1_000 / 1000 * 20);
  assert.equal(c.value, value);
  assert.equal(c.typical, 10);
  assert.ok(Math.abs(c.ratio - (value / 4) / (100_000 / 10)) < 1e-9);
  assert.equal(c.coverage, 'based on 4 of a typical 10 shows');
});

test('sponsorCard scales the typical season to the shows its assets fit', () => {
  const shows = [show('1', 'nfl', null), show('2', 'nfl', null), show('3', 'nfl', null), show('4', 'concert', null), show('5', 'concert', null), show('6', 'concert', null)];
  const c = sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }] }, shows, config, venue);
  assert.equal(c.counted, 3);
  assert.equal(c.typical, 5); // half of this season's shows fit, so half of a typical 10
});

test('sponsorCard shows no ratio under 3 counted shows and never NaN with no shows or fee 0', () => {
  const two = sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }] }, [show('1', 'nfl', null), show('2', 'nfl', null)], config, venue);
  assert.equal(two.ratio, null);
  for (const c of [
    sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }] }, [], config, venue),
    sponsorCard({ id: 's', name: 'Sample Bank', fee: a(0), assets: [{ type: 'ribbon', perShow: 1 }] }, [show('1', 'nfl', null), show('2', 'nfl', null), show('3', 'nfl', null)], config, venue),
    sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [] }, [show('1', 'nfl', null)], config, venue),
  ]) {
    assert.equal(c.ratio, null);
    for (const n of [c.value, c.counted, c.typical, c.delivered.value, c.projected.inVenue]) assert.ok(Number.isFinite(n), JSON.stringify(c));
  }
});

test('money, count and ratioText round as the page shows', () => {
  assert.equal(money(1_634_567), '$1,630,000');
  assert.equal(money(943.2), '$940');
  assert.equal(money(0), '$0');
  assert.equal(count(341_234), '341,000');
  assert.equal(count(31_234_567), '31.2M');
  assert.equal(count(0), '0');
  assert.equal(ratioText(1.3642), '1.4×');
});

test('noteFacts leaves out the ratio when there is none; templateNote passes numbersOk against noteFacts', () => {
  const shows = [show('1', 'nfl', 'national-prime', true), show('2', 'nfl', 'regional'), show('3', 'nfl', null)];
  const withRatio = sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }, { type: 'booth', perShow: 1 }] }, shows, config, venue);
  const none = sponsorCard({ id: 's', name: 'Sample Bank', fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }] }, shows.slice(0, 1), config, venue);
  assert.match(noteFacts(withRatio, 'GEHA Field'), /×/);
  assert.doesNotMatch(noteFacts(none, 'GEHA Field'), /×/);
  for (const c of [withRatio, none]) {
    const note = templateNote(c, 'GEHA Field');
    assert.ok(numbersOk(note, noteFacts(c, 'GEHA Field')), note);
    assert.match(note, /Sample Bank/);
  }
  {
    const motors = templateNote({ ...none, name: 'Sample Motors' }, 'GEHA Field');
    assert.match(motors, /^Sample Motors' partnership/);
  }
  assert.doesNotMatch(templateNote(none, 'GEHA Field'), /×/);
});

test('sponsors.json names are samples and every rate and fee is an assumption', () => {
  const s = JSON.parse(readFileSync(new URL('./sponsors.json', import.meta.url)));
  const isA = (x) => typeof x === 'object' && typeof x.value === 'number' && x.source === 'assumption' && x.note;
  for (const t of Object.values(s.assets)) for (const k of ['reach', 'cpm', ...(t.onBroadcast ? ['broadcastCpm'] : [])]) assert.ok(isA(t[k]), `${t.label} ${k}`);
  for (const v of Object.values(s.fill)) for (const x of Object.values(v)) assert.ok(isA(x));
  for (const x of [...Object.values(s.viewers), ...Object.values(s.typicalShows)]) assert.ok(isA(x));
  for (const [slug, list] of Object.entries(s.sponsors)) {
    assert.ok(list.length >= 3, slug);
    for (const sp of list) {
      assert.match(sp.name, /^Sample /);
      assert.doesNotMatch(sp.name, /Telecom|Wireless|Mobile|Health Plan|GEHA/i);
      assert.ok(isA(sp.fee));
      for (const x of sp.assets) assert.ok(s.assets[x.type], x.type);
    }
  }
  assert.ok(s.sponsors.arrowhead.some((sp) => sp.assets.some((x) => s.assets[x.type].onBroadcast)));
  assert.ok(s.sponsors.arrowhead.some((sp) => sp.assets.some((x) => s.assets[x.type].appliesTo.join() === 'nfl')));
});

test('ratioReason names why there is no ratio, and the note says the same', () => {
  const three = [show('1', 'nfl', null), show('2', 'nfl', null), show('3', 'nfl', null)];
  const cases = [
    [{ fee: a(0), assets: [{ type: 'ribbon', perShow: 1 }] }, three, /fee is \$0/],
    [{ fee: a(100_000), assets: [] }, three, /none of these assets count/],
    [{ fee: a(100_000), assets: [{ type: 'ribbon', perShow: 1 }] }, three.slice(0, 2), /not enough shows yet \(2 of a typical 10\)/i],
  ];
  for (const [sp, shows, re] of cases) {
    const c = sponsorCard({ id: 's', name: 'Sample Bank', ...sp }, shows, config, venue);
    assert.match(ratioReason(c), re);
    const note = templateNote(c, 'GEHA Field');
    assert.match(note, re);
    assert.ok(numbersOk(note, noteFacts(c, 'GEHA Field')), note);
  }
});
