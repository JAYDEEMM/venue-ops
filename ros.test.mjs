import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scriptFacts, templateScripts, scriptPrompt, checkScripts, buildRunOfShow, safeRunOfShow, POLICY } from './ros.mjs';
import { numbersOk } from './brief.mjs';
import { recommend } from './recommend.mjs';

const config = JSON.parse(readFileSync(new URL('./run-of-show.json', import.meta.url)));
const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const mk = (slug, id, title, date, time, weather = { tempF: 30, precipMm: 0, windMph: 5 }, tier = 'Normal') => {
  const v = venues.find((x) => x.slug === slug), result = { tier, score: 50, parts: [] };
  const e = { id, slug, title, venue: v.name, date, time };
  return { ...e, input: { weather }, result, recs: recommend(result, v, e, weather) };
};
const game = mk('arrowhead', 'espn-1', 'San Francisco 49ers at Kansas City Chiefs', '2026-12-27', '15:25');
const facts = scriptFacts(game, game.recs, game.input.weather);
const reply = (obj) => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] }));

test('templateScripts pass the number check and state no policies', () => {
  const t = templateScripts(game, game.recs, game.input.weather);
  assert.deepEqual(Object.keys(t).sort(), ['gates', 'safety', 'weather']);
  for (const s of Object.values(t)) {
    assert.ok(numbersOk(s, facts), s);
    assert.ok(!POLICY.test(s), s);
  }
  assert.match(t.safety, /please follow the posted venue policies/i);
  assert.ok(!('weather' in templateScripts(game, { ...game.recs, fnbNotes: [] }, { tempF: 60, precipMm: 0 })));
});

test('scriptPrompt forbids policies and invented numbers', () => {
  const p = scriptPrompt(facts);
  assert.match(p, /venue polic/i);
  assert.ok(p.includes(facts));
});

test('checkScripts keeps good AI scripts', () => {
  const fallback = templateScripts(game, game.recs, game.input.weather);
  const ai = { gates: 'Welcome! Gates are open for the 49ers game.', safety: 'Find your nearest exit.', weather: 'Bundle up; hot drinks are on the concourse.' };
  assert.deepEqual(checkScripts(JSON.stringify(ai), facts, fallback), { scripts: ai, source: 'ai' });
});

test('checkScripts swaps out a script with an invented number', () => {
  const fallback = templateScripts(game, game.recs, game.input.weather);
  const r = checkScripts(JSON.stringify({ gates: 'Welcome, 99,000 fans!', safety: 'Find your nearest exit.', weather: 'Bundle up.' }), facts, fallback);
  assert.equal(r.scripts.gates, fallback.gates);
  assert.equal(r.scripts.safety, 'Find your nearest exit.');
  assert.equal(r.source, 'ai');
});

test('checkScripts swaps out a script that states a venue policy', () => {
  const fallback = templateScripts(game, game.recs, game.input.weather);
  const r = checkScripts(JSON.stringify({ gates: 'Clear bags only, please.', safety: 'No re-entry today.', weather: 'Bundle up.' }), facts, fallback);
  assert.equal(r.scripts.gates, fallback.gates);
  assert.equal(r.scripts.safety, fallback.safety);
});

test('checkScripts falls back on bad JSON or null', () => {
  const fallback = templateScripts(game, game.recs, game.input.weather);
  assert.deepEqual(checkScripts('nope', facts, fallback), { scripts: fallback, source: 'template' });
  assert.deepEqual(checkScripts(null, facts, fallback), { scripts: fallback, source: 'template' });
});

const tso1 = mk('tmobile', 'tmc-1', 'Trans-Siberian Orchestra', '2026-12-29', '15:00');
const tso2 = mk('tmobile', 'tmc-2', 'Trans-Siberian Orchestra', '2026-12-29', '19:30');
const later = mk('tmobile', 'tmc-3', 'Phoebe Bridgers', '2027-02-20', '19:30');

test('buildRunOfShow asks Gemini only for shows in the next 14 days', async () => {
  let calls = 0;
  const fetchFn = async (...a) => (calls++, reply({ gates: 'Welcome.', safety: 'Find your exit.', weather: 'Stay warm.' })(...a));
  const out = await buildRunOfShow([game, later], { venues, config, today: '2026-12-21', key: 'k', model: 'm', fetchFn, pause: 0 });
  assert.equal(calls, 1);
  assert.deepEqual(out.shows.map((s) => s.scriptSource), ['ai', 'template']);
  assert.equal(out.shows[0].type, 'nfl');
  assert.equal(out.shows[0].key, 'arrowhead|2026-12-27|San Francisco 49ers at Kansas City Chiefs|1');
});

test('buildRunOfShow applies changeover on a two-show day', async () => {
  const out = await buildRunOfShow([tso2, tso1], { venues, config, today: '2026-12-21', key: '', model: 'm', pause: 0 });
  const [first, second] = out.shows;
  assert.equal(first.id, 'tmc-1');
  assert.ok(!first.rows.some((r) => r.key === 'changeover-sweep'));
  assert.ok(second.rows.some((r) => r.key === 'changeover-sweep'));
  assert.equal(second.key, 'tmobile|2026-12-29|Trans-Siberian Orchestra|2');
});

test('buildRunOfShow without a key uses templates and makes no calls', async () => {
  let calls = 0;
  const out = await buildRunOfShow([game], { venues, config, today: '2026-12-21', key: '', model: 'm', fetchFn: async () => (calls++, reply({})()), pause: 0 });
  assert.equal(calls, 0);
  assert.equal(out.shows[0].scriptSource, 'template');
  assert.ok(out.updated);
});

test('POLICY catches re-entry, backpacks, outside food and cameras', () => {
  for (const t of ['You may not re-enter.', 'No backpacks.', 'No outside food or drink.', 'Professional cameras are not allowed.']) assert.ok(POLICY.test(t), t);
  assert.ok(!POLICY.test('Please follow the posted venue policies.'));
});

test('buildRunOfShow marks the first show of a two-show day for the handover', async () => {
  const out = await buildRunOfShow([tso2, tso1], { venues, config, today: '2026-12-21', key: '', model: 'm', pause: 0 });
  assert.equal(out.shows[0].rows.find((r) => r.key === 'close').cue, 'Clear and re-sweep for the next show');
});

test('safeRunOfShow returns null instead of throwing', async () => {
  const warn = console.warn; let warned = '';
  console.warn = (m) => { warned = m; };
  try {
    assert.equal(await safeRunOfShow([{ ...game, slug: 'nowhere' }], { venues, config, today: '2026-12-21', key: '', model: 'm', pause: 0 }), null);
  } finally { console.warn = warn; }
  assert.match(warned, /^Run of show skipped:/);
});

test('buildRunOfShow adds sponsor cues when given sponsors', async () => {
  const sponsors = JSON.parse(readFileSync(new URL('./sponsors.json', import.meta.url)));
  const out = await buildRunOfShow([game], { venues, config, today: '2026-12-21', key: '', model: 'm', pause: 0, sponsors });
  const rows = out.shows[0].rows;
  const pa = rows.find((r) => r.cue === 'PA read: Sample Bank (sample sponsor)');
  assert.equal(pa.rel, -20);
  assert.equal(pa.reason, 'sample sponsor');
  assert.equal(rows.find((r) => /Sample Motors/.test(r.cue)).rel, rows.find((r) => r.key === 'gates').rel);
  const plain = await buildRunOfShow([game], { venues, config, today: '2026-12-21', key: '', model: 'm', pause: 0 });
  assert.ok(!plain.shows[0].rows.some((r) => /Sample/.test(r.cue)));
});
