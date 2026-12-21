import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { labelPrompt, parseLabels, summaryFacts, templateSummary, collectPosts, buildShow, mergeShows } from './after.mjs';
import { keywordLabel } from './after-rules.mjs';
import { numbersOk } from './brief.mjs';

const config = JSON.parse(readFileSync(new URL('./after-config.json', import.meta.url)));
const plan = { id: 'espn-1', slug: 'arrowhead', title: '49ers at Chiefs', venue: 'GEHA Field at Arrowhead Stadium', date: '2026-12-27', time: '15:25',
  url: 'https://espn/1', result: { score: 70, tier: 'High' }, recs: { staff: 2800, gatesOpen: '13:55', lotsOpen: '11:25', fnbLevel: 'standard', fnbNotes: ['hot drinks'] } };
const at = Date.parse('2026-12-27T22:00:00Z');
const posts = [
  { source: 'reddit', id: 'r1', url: 'https://www.reddit.com/comments/r1', text: 'SECRET-TEXT-1 gate line took forever', at, venue: 'arrowhead' },
  { source: 'bluesky', id: 'at://b1', url: null, text: 'SECRET-TEXT-2 parking was a breeze', at, venue: 'arrowhead' },
  { source: 'reddit', id: 'r2', url: 'https://www.reddit.com/comments/r2', text: 'SECRET-TEXT-3 beer stand was slow', at, venue: 'arrowhead' },
];
const kw = posts.map((p) => keywordLabel(p.text, config));

test('labelPrompt numbers the posts and cuts long text', () => {
  const p = labelPrompt([{ text: 'a'.repeat(500) }, { text: 'second' }]);
  assert.ok(p.includes('1. ' + 'a'.repeat(300) + '\n'));
  assert.ok(!p.includes('a'.repeat(301)));
  assert.ok(p.includes('2. second'));
});

test('parseLabels falls back to keyword labels on bad JSON', () => {
  assert.deepEqual(parseLabels('not json', posts, kw), { labels: kw, method: 'keyword' });
  assert.deepEqual(parseLabels(null, posts, kw), { labels: kw, method: 'keyword' });
});

test('parseLabels fills a missing label from keywords and maps unknown topics to Other venue', () => {
  const text = JSON.stringify([{ i: 1, topic: 'Entry and lines', tone: 'complaint' }, { i: 3, topic: 'Vibes', tone: 'angry' }]);
  const { labels, method } = parseLabels(text, posts, kw);
  assert.equal(method, 'ai');
  assert.deepEqual(labels, [{ topic: 'Entry and lines', tone: 'complaint' }, kw[1], { topic: 'Other venue', tone: 'neutral' }]);
});

test('parseLabels keeps not venue so the post is left out of counts', () => {
  const { labels } = parseLabels(JSON.stringify([{ i: 1, topic: 'not venue', tone: 'neutral' }]), posts.slice(0, 1), kw.slice(0, 1));
  assert.deepEqual(labels, [{ topic: 'not venue', tone: 'neutral' }]);
});

test('buildShow counts in code and never stores post text', () => {
  const labels = [{ topic: 'Entry and lines', tone: 'complaint' }, { topic: 'Parking and traffic', tone: 'praise' }, { topic: 'not venue', tone: 'neutral' }];
  const show = buildShow(plan, posts, labels, 'ai', []);
  assert.ok(!JSON.stringify(show).includes('SECRET-TEXT'));
  assert.equal(show.total, 2);
  assert.equal(show.complaints, 1);
  assert.deepEqual(show.bySource, { reddit: 1, bluesky: 1 });
  assert.deepEqual(show.links, [{ url: 'https://www.reddit.com/comments/r1', topic: 'Entry and lines', tone: 'complaint' }]);
  assert.deepEqual(show.topics[0], { topic: 'Parking and traffic', posts: 1, complaints: 0, praise: 1, planned: 'Lots 11:25 AM' });
  assert.equal(show.topics[1].planned, 'Gates 1:55 PM · 2,800 staff');
});

const fakeReddit = { search: async (sub, q) => [{ ...posts[0], id: `${sub}-${q}` }], comments: async () => [] };
const failing = (name) => ({ search: async () => { throw new Error(`${name} 401`); } });

test('collectPosts keeps going when one source fails', async () => {
  const r = await collectPosts({ reddit: fakeReddit, bluesky: failing('Bluesky'), plan, config });
  assert.ok(r.posts.length > 0 && r.posts.every((p) => p.source === 'reddit' && p.venue === 'arrowhead'));
  assert.deepEqual(r.missing, ['bluesky']);
});

test('collectPosts reads comments of game threads for venues that have them', async () => {
  const threads = [];
  const reddit = { ...fakeReddit, search: async (sub, q) => sub === 'KansasCityChiefs' ? [{ ...posts[0], id: `t-${q}`, url: 'x' }] : [],
    comments: async (id) => (threads.push(id), [{ ...posts[2], id: `${id}/c` }]) };
  const r = await collectPosts({ reddit, bluesky: null, plan, config });
  assert.ok(threads.length >= 1 && threads.length <= 2);
  assert.ok(r.posts.some((p) => p.id.endsWith('/c')));
  assert.deepEqual(r.missing, []);
});

test('mergeShows replaces a re-run show and drops shows older than 30 days', () => {
  const prev = [{ id: 'a', date: '2026-12-27', total: 5 }, { id: 'old', date: '2026-11-20', total: 1 }, { id: 'b', date: '2026-12-20', total: 2 }];
  const out = mergeShows(prev, [{ id: 'a', date: '2026-12-27', total: 9 }], '2026-12-29');
  assert.deepEqual(out.map((s) => [s.id, s.total]), [['a', 9], ['b', 2]]);
});

test('summaryFacts holds no post text and templateSummary passes numbersOk against it', () => {
  const show = buildShow(plan, posts, kw, 'keyword', []);
  const f = summaryFacts(show);
  assert.ok(!f.includes('SECRET-TEXT'));
  assert.ok(f.includes('49ers at Chiefs'));
  assert.ok(numbersOk(templateSummary(show), f));
});
