// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facts, numbersOk, templateBrief, geminiBrief, geminiText } from './brief.mjs';

const event = { title: 'New England Patriots at Kansas City Chiefs', date: '2026-12-27', time: '12:00', venue: 'GEHA Field at Arrowhead Stadium' };
const result = { score: 82, tier: 'Peak', parts: [{ label: 'Draw', points: 20, detail: 'draw 90/100' }, { label: 'Weather', points: -5, detail: '15°F, 0 mm rain or snow' }] };
const recs = { staff: 3600, gatesOpen: '10:00', lotsOpen: '07:00', fnbLevel: 'maximum', fnbNotes: ['Stock extra hot drinks'], premiumOpen: true };
const F = facts(event, result, recs);
const reply = (text, status = 200) => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status });

test('facts list the score, parts and recommendations', () => {
  for (const s of ['82', 'Peak', 'draw 90/100', '3600', '7:00 AM', '10:00 AM', 'Stock extra hot drinks']) assert.ok(F.includes(s), s);
});

test('numbersOk accepts only numbers that appear in the facts', () => {
  assert.equal(numbersOk('Peak day (82/100): open lots at 7:00 AM, gates at 10, staff 3,600.', F), true);
  assert.equal(numbersOk('Plan for 9,999 staff.', F), false);
});

test('geminiBrief returns text that uses only fact numbers', async () => {
  const text = 'Expect a Peak day, 82/100. Open lots at 7:00 AM and gates at 10:00 AM with 3600 staff.';
  assert.equal(await geminiBrief(F, { key: 'k', model: 'm', fetchFn: reply(text) }), text);
});

test('geminiBrief rejects invented numbers, errors, quota and a missing key', async () => {
  assert.equal(await geminiBrief(F, { key: 'k', model: 'm', fetchFn: reply('Plan for 9,999 staff.') }), null);
  assert.equal(await geminiBrief(F, { key: 'k', model: 'm', fetchFn: reply('x', 429) }), null);
  assert.equal(await geminiBrief(F, { key: 'k', model: 'm', fetchFn: async () => { throw new Error('network'); } }), null);
  assert.equal(await geminiBrief(F, { key: '', model: 'm', fetchFn: reply('ok') }), null);
});

test('templateBrief names the tier, score, main driver and times', () => {
  const t = templateBrief(event, result, recs);
  assert.match(t, /Peak demand \(82\/100\), driven mostly by draw/);
  assert.match(t, /Open lots at 7:00 AM and gates at 10:00 AM/);
  assert.match(t, /Stock extra hot drinks/);
});

test('templateBrief with no start time says time TBA and never prints null', () => {
  const t = templateBrief({ ...event, time: null }, result, { ...recs, gatesOpen: null, lotsOpen: null, fnbNotes: [] });
  assert.match(t, /time TBA/);
  assert.doesNotMatch(t, /null|undefined/);
});

test('geminiBrief sends a custom prompt when given one', async () => {
  let sent = '';
  const fetchFn = async (url, init) => { sent = init.body; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })); };
  await geminiBrief('FACTS', { key: 'k', model: 'm', fetchFn, prompt: (f) => `P:${f}` });
  assert.match(sent, /P:FACTS/);
});

test('geminiText asks for JSON when told', async () => {
  let body;
  const fetchFn = async (url, opts) => { body = JSON.parse(opts.body); return reply('[]')(); };
  assert.equal(await geminiText('p', { key: 'k', model: 'm', fetchFn, json: true }), '[]');
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
});
