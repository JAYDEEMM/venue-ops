import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blueskyClient, redditClient } from './social.mjs';

// Routes each call to the first handler whose key the URL contains; records every call.
const stub = (routes) => {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const key = Object.keys(routes).find((k) => String(url).includes(k));
    const r = typeof routes[key] === 'function' ? routes[key](String(url), calls) : routes[key];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  };
  return { fetchFn, calls };
};
const since = '2026-12-27T06:00:00.000Z', until = '2026-12-29T05:59:59.999Z';
const sec = (iso) => Date.parse(iso) / 1000;

test('bluesky logs in once and pages search results', async () => {
  const s = stub({
    createSession: { body: { accessJwt: 'jwt' } },
    searchPosts: (url) => new URL(url).searchParams.get('cursor')
      ? { body: { posts: [{ uri: 'at://b', record: { text: 'two', createdAt: '2026-12-27T21:00:00Z' } }] } }
      : { body: { posts: [{ uri: 'at://a', record: { text: 'one', createdAt: '2026-12-27T20:00:00Z' } }], cursor: 'c1' } },
  });
  const bsky = blueskyClient({ handle: 'h', password: 'secret-pw', fetchFn: s.fetchFn });
  const posts = [...await bsky.search('Arrowhead', since, until), ...await bsky.search('GEHA Field', since, until)];
  assert.equal(s.calls.filter((c) => c.url.includes('createSession')).length, 1);
  assert.deepEqual(posts.slice(0, 2).map((p) => [p.source, p.id, p.url, p.text, p.at]),
    [['bluesky', 'at://a', null, 'one', Date.parse('2026-12-27T20:00:00Z')], ['bluesky', 'at://b', null, 'two', Date.parse('2026-12-27T21:00:00Z')]]);
  const search = new URL(s.calls[1].url);
  assert.equal(search.searchParams.get('since'), since);
  assert.equal(s.calls[1].opts.headers.Authorization, 'Bearer jwt');
});

test('bluesky error carries only the status', async () => {
  const s = stub({ createSession: { status: 401 } });
  await assert.rejects(blueskyClient({ handle: 'h', password: 'secret-pw', fetchFn: s.fetchFn }).search('x', since, until),
    (err) => err.message === 'Bluesky 401');
});

const redditRoutes = (extra = {}) => ({
  access_token: { body: { access_token: 'tok' } },
  '/search': { body: { data: { children: [
    { data: { id: 'p1', title: 'Gate lines', selftext: 'slow', created_utc: sec('2026-12-27T22:00:00Z'), permalink: '/r/kansascity/comments/p1/gate_lines/' } },
    { data: { id: 'p2', title: 'Parking', selftext: '', created_utc: sec('2026-12-28T12:00:00Z') } },
    { data: { id: 'p3', title: 'Old', selftext: '', created_utc: sec('2026-12-20T12:00:00Z') } },
  ] } } },
  ...extra,
});
const reddit = (fetchFn) => redditClient({ clientId: 'id', secret: 'sh', username: 'u', password: 'secret-pw', fetchFn });

test('reddit search keeps posts inside the window and trims links', async () => {
  const s = stub(redditRoutes());
  const posts = await reddit(s.fetchFn).search('kansascity', 'Arrowhead', since, until);
  assert.deepEqual(posts.map((p) => p.id), ['p1', 'p2']);
  assert.equal(posts[0].text, 'Gate lines slow');
  assert.ok(posts.every((p) => /^https:\/\/www\.reddit\.com\/comments\/\w+$/.test(p.url)));
  const q = new URL(s.calls[1].url);
  assert.equal(q.pathname, '/r/kansascity/search');
  assert.equal(q.searchParams.get('restrict_sr'), '1');
});

test('reddit comments read top-level comments with trimmed links', async () => {
  const s = stub(redditRoutes({ '/comments/p1': { body: [{}, { data: { children: [
    { kind: 't1', data: { id: 'c1', body: 'beer line took forever', created_utc: sec('2026-12-27T23:00:00Z') } },
    { kind: 'more', data: { children: ['c9'] } },
  ] } }] } }));
  const posts = await reddit(s.fetchFn).comments('p1', 50);
  assert.deepEqual(posts.map((p) => [p.id, p.url, p.text]), [['p1/c1', 'https://www.reddit.com/comments/p1/_/c1', 'beer line took forever']]);
  assert.equal(new URL(s.calls[1].url).searchParams.get('limit'), '50');
});

test('reddit sends the user agent Reddit asks for on every call', async () => {
  const s = stub(redditRoutes());
  await reddit(s.fetchFn).search('kansascity', 'Arrowhead', since, until);
  assert.ok(s.calls.every((c) => c.opts.headers['User-Agent'] === 'script:venue-ops:v0.1 (by /u/u)'));
});

test('reddit error carries only the status', async () => {
  const s = stub(redditRoutes({ '/search': { status: 403 } }));
  await assert.rejects(reddit(s.fetchFn).search('kansascity', 'x', since, until), (err) => err.message === 'Reddit 403');
});

test('reddit refuses a token response without a token', async () => {
  const s = stub({ access_token: { body: { error: 'invalid_grant' } } });
  await assert.rejects(reddit(s.fetchFn).search('kansascity', 'x', since, until), (err) => err.message === 'Reddit token refused');
});
