import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seasonShows, buildSponsorship, safeSponsorship, sponsorCues } from './sponsorship.mjs';
import { noteFacts } from './sponsor-rules.mjs';
import { numbersOk } from './brief.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const config = read('./sponsors.json'), rosConfig = read('./run-of-show.json'), venues = read('./venues.json');
const ev = (slug, id, title, date, time = '19:00', tier = 'Normal') => ({ id, slug, title, date, time, result: { tier } });
const games = ['2026-10-04', '2026-11-08', '2026-12-21', '2026-12-27'].map((d, i) => ev('arrowhead', `espn-${i}`, 'Team at Kansas City Chiefs', d));
const plans = games.slice(0, 3);
const upcoming = [games[2], games[3], ev('arrowhead', 'tm-x', 'Big Stadium Tour', '2027-06-01'), ev('tmobile', 'tmc-1', 'Some Band', '2026-12-30')];
const broadcasts = { 'espn-0': { kind: 'national-prime' }, 'espn-1': { kind: null } };

test('seasonShows counts show day once and as projected until it has passed', () => {
  const shows = seasonShows('arrowhead', plans, upcoming, broadcasts, rosConfig, '2026-12-21');
  assert.deepEqual(shows.map((s) => [s.id, s.delivered]), [['espn-0', true], ['espn-1', true], ['espn-2', false], ['espn-3', false]]);
  assert.equal(shows[0].broadcast, 'national-prime');
  assert.equal(shows[1].broadcast, null);
  assert.equal(shows[0].type, 'nfl');
  const next = seasonShows('arrowhead', plans, upcoming.slice(1), broadcasts, rosConfig, '2026-12-22');
  assert.deepEqual(next.filter((s) => s.id === 'espn-2').map((s) => s.delivered), [true]);
});

test('seasonShows keeps only the season', () => {
  const shows = seasonShows('arrowhead', plans, upcoming, broadcasts, rosConfig, '2026-12-21');
  assert.ok(!shows.some((s) => s.id === 'tm-x')); // June concert is next year's off-season
  assert.deepEqual(seasonShows('tmobile', plans, upcoming, broadcasts, rosConfig, '2026-12-21').map((s) => s.id), ['tmc-1']);
});

const invented = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Sample Bank saw 99,999,999 fans.' }] } }] }));

test('buildSponsorship writes a card per sample sponsor at each venue, notes number-checked', async () => {
  const out = await buildSponsorship({ plans, upcoming, venues, config, rosConfig, broadcasts, today: '2026-12-21', key: 'k', model: 'm', fetchFn: invented, pause: 0 });
  assert.equal(out.trackingSince, '2026-12-21');
  for (const v of venues) {
    const block = out.venues[v.slug];
    assert.equal(block.sponsors.length, config.sponsors[v.slug].length);
    for (const s of block.sponsors) {
      assert.equal(s.noteSource, 'template');
      assert.ok(numbersOk(s.note, noteFacts(s, v.name)), s.note);
    }
  }
  assert.equal(out.venues.arrowhead.season.label, '2026 NFL season');
  assert.equal(out.venues.arrowhead.shows.length, 4);
});

test('buildSponsorship keeps a good AI note and never puts a ratio in a note when the card has none', async () => {
  const good = async (url, init) => {
    const facts = JSON.parse(init.body).contents[0].parts[0].text;
    const name = facts.match(/Sponsor: (.+?) \(/)[1];
    const text = /×/.test(facts) ? `${name} delivered well.` : `${name} delivered well, 1.4× the fee.`;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
  };
  const out = await buildSponsorship({ plans, upcoming, venues, config, rosConfig, broadcasts, today: '2026-12-21', key: 'k', model: 'm', fetchFn: good, pause: 0 });
  const tm = out.venues.tmobile.sponsors; // one show: no ratio anywhere
  assert.ok(tm.every((s) => s.ratio === null && s.noteSource === 'template' && !/×/.test(s.note)));
  const ah = out.venues.arrowhead.sponsors;
  assert.ok(ah.some((s) => s.ratio !== null && s.noteSource === 'ai'));
});

test('safeSponsorship returns null instead of throwing', async () => {
  const warn = console.warn; let warned = '';
  console.warn = (m) => { warned = m; };
  try {
    assert.equal(await safeSponsorship({ plans, upcoming, venues: null, config, rosConfig, broadcasts, today: '2026-12-21' }), null);
  } finally { console.warn = warn; }
  assert.match(warned, /^Sponsorship skipped:/);
});

test('sponsorCues adds a kickoff PA read to NFL sheets only', () => {
  const nfl = sponsorCues('arrowhead', 'nfl', config);
  assert.ok(nfl.some((c) => c.cue === 'PA read: Sample Bank (sample sponsor)' && c.owner === 'Production and PA' && c.at === 'start-20'));
  assert.ok(nfl.some((c) => c.owner === 'Guest services' && /Sample Motors/.test(c.cue) && c.at === 'gates'));
  assert.ok(!sponsorCues('arrowhead', 'stadium-concert', config).some((c) => /PA read/.test(c.cue)));
  assert.deepEqual(sponsorCues('nowhere', 'nfl', config), []);
});
