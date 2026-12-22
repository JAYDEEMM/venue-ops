// Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { validate } from './worker.mjs';
import venues from '../venues.json' with { type: 'json' };

const good = { venue: 'arrowhead', date: '2027-09-12', time: '12:00', draw: 'high', tempF: 20, precip: false, competing: 1 };

test('validate accepts a good body and returns a score input', () => {
  const r = validate(good, venues);
  assert.equal(typeof r, 'object');
  assert.equal(r.venue.slug, 'arrowhead');
  assert.deepEqual(r.input, { date: '2027-09-12', time: '12:00', draw: 0.75, price: null, weather: { tempF: 20, precipMm: 0, windMph: 0 }, competing: 1 });
});

test('validate rejects missing, out-of-range and oversized fields', () => {
  for (const bad of [{ ...good, venue: undefined }, { ...good, tempF: 500 }, { ...good, venue: 'x'.repeat(5000) },
    { ...good, competing: 1.5 }, { ...good, date: 'soon' }, { ...good, time: '7pm' }, { ...good, draw: 'massive' }, { ...good, precip: 'yes' }, null]) {
    assert.equal(typeof validate(bad, venues), 'string', JSON.stringify(bad)?.slice(0, 60));
  }
});

const env = { ALLOWED_ORIGINS: 'https://jaydeemm.github.io, http://localhost:8766', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' };
const req = (body, origin = 'https://jaydeemm.github.io') => new Request('https://w.example/', {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('disallowed origin gets 403 and no Gemini call', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  assert.equal((await worker.fetch(req(good, 'https://evil.example'), env)).status, 403);
  assert.equal(spy.mock.callCount(), 0);
});

test('bad input gets 400 and no Gemini call; a 5 KB body is refused', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  assert.equal((await worker.fetch(req({ ...good, tempF: 500 }), env)).status, 400);
  assert.equal((await worker.fetch(req(JSON.stringify({ ...good, pad: 'x'.repeat(5000) })), env)).status, 400);
  assert.equal(spy.mock.callCount(), 0);
});

test('good input returns a brief, falling back to the template when Gemini fails', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('busy', { status: 503 }));
  const res = await worker.fetch(req(good), env);
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.source, 'template');
  assert.match(j.brief, /demand/);
  assert.ok(Number.isFinite(j.result.score));
});

test('the prompt and template name the event as a planned event, not "What-if"', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => new Response('busy', { status: 503 }));
  const j = await (await worker.fetch(req(good), env)).json();
  const prompt = JSON.stringify(JSON.parse(spy.mock.calls[0].arguments[1].body));
  assert.doesNotMatch(prompt + j.brief, /What-if/);
  assert.match(prompt, /Event: A planned event at /);
  assert.match(j.brief, /^A planned event at /);
});
