import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applySponsorEdits, pickVenue } from './sponsorship-page.mjs';
import { sponsorCard, templateNote } from './sponsor-rules.mjs';

const config = JSON.parse(readFileSync(new URL('./sponsors.json', import.meta.url)));
const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const bank = config.sponsors.arrowhead.find((s) => s.id === 'sample-bank');
const shows = ['1', '2', '3'].map((id) => ({ id, date: '2026-12-21', type: 'nfl', tier: 'Normal', broadcast: 'regional', delivered: false }));

test('applySponsorEdits changes the fee and per-show counts', () => {
  const s = applySponsorEdits(bank, { fee: 900000, perShow: { 'concourse-booth': 3 } }, config);
  assert.equal(s.fee.value, 900000);
  assert.equal(s.assets.find((x) => x.type === 'concourse-booth').perShow, 3);
  assert.equal(bank.fee.value, 600000); // the config is left alone
});

test('applySponsorEdits removes and adds assets, ignoring unknown types and repeats', () => {
  const s = applySponsorEdits(bank, { removed: ['pa-read'], added: [{ type: 'naming-zone', perShow: 1 }, { type: 'jumbotron', perShow: 1 }, { type: 'led-ribbon', perShow: 4 }] }, config);
  assert.deepEqual(s.assets.map((x) => x.type), ['led-ribbon', 'concourse-booth', 'naming-zone']);
  assert.equal(s.assets[0].perShow, 1);
});

test('applySponsorEdits clamps a negative fee or count to 0 and ignores blanks', () => {
  const s = applySponsorEdits(bank, { fee: -5, perShow: { 'led-ribbon': -2, 'pa-read': NaN } }, config);
  assert.equal(s.fee.value, 0);
  assert.equal(s.assets.find((x) => x.type === 'led-ribbon').perShow, 0);
  assert.equal(s.assets.find((x) => x.type === 'pa-read').perShow, 1);
  assert.equal(applySponsorEdits(bank, { fee: NaN }, config).fee.value, 600000);
});

test('an edited card recomputes without NaN when every asset is removed or the fee is 0', () => {
  const venue = venues.find((v) => v.slug === 'arrowhead');
  for (const edits of [{ removed: bank.assets.map((x) => x.type) }, { fee: 0 }, { added: [{ type: 'field-signage', perShow: 1 }] }]) {
    const c = sponsorCard(applySponsorEdits(bank, edits, config), shows, config, venue);
    for (const n of [c.value, c.fee, c.counted, c.typical, c.inVenue, c.broadcast]) assert.ok(Number.isFinite(n), JSON.stringify(edits));
    assert.doesNotMatch(templateNote(c, venue.name), /NaN|Infinity|undefined/);
  }
});

test('pickVenue falls back to the first venue', () => {
  assert.equal(pickVenue('tmobile', venues), 'tmobile');
  assert.equal(pickVenue('nope', venues), venues[0].slug);
});
