import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showText } from './after-page.mjs';

const show = { id: 'a', title: '49ers at Chiefs', date: '2026-12-27', total: 41, complaints: 22, bySource: { reddit: 31, bluesky: 10 },
  labels: 'ai', missing: [], topics: [
    { topic: 'Parking and traffic', posts: 9, complaints: 6, praise: 1, planned: 'Lots 11:25 AM' },
    { topic: 'Entry and lines', posts: 14, complaints: 11, praise: 0, planned: 'Gates 1:55 PM · 2,800 staff' }] };

test('showText writes the meta line', () => {
  assert.equal(showText(show).meta, 'Sun, Dec 27 · 41 posts about the venue · 22 complaints');
  assert.equal(showText({ ...show, total: 1, complaints: 1 }).meta, 'Sun, Dec 27 · 1 post about the venue · 1 complaint');
});

test('showText names sources and says Bluesky is not linked', () => {
  assert.equal(showText(show).sources, '31 Reddit, 10 Bluesky (Bluesky posts are counted, not linked)');
  assert.equal(showText({ ...show, bySource: { reddit: 5, bluesky: 0 } }).sources, '5 Reddit, 0 Bluesky');
});

test('showText says how posts were labeled', () => {
  assert.equal(showText(show).labels, 'Labels: AI-written');
  assert.equal(showText({ ...show, labels: 'keyword' }).labels, 'Labels: keyword fallback');
});

test('showText names a source that failed', () => {
  assert.equal(showText(show).missing, null);
  assert.equal(showText({ ...show, missing: ['bluesky'] }).missing, 'Bluesky unavailable this run');
  assert.equal(showText({ ...show, missing: ['reddit', 'bluesky'] }).missing, 'Reddit and Bluesky unavailable this run');
});

test('showText rows keep topic order', () => {
  assert.deepEqual(showText(show).rows.map((r) => r.topic), ['Parking and traffic', 'Entry and lines']);
  assert.deepEqual(showText(show).rows[1], { topic: 'Entry and lines', posts: 14, complaints: 11, planned: 'Gates 1:55 PM · 2,800 staff' });
});

test('showText leaves out a source that was never connected', () => {
  assert.equal(showText({ ...show, bySource: { reddit: 0, bluesky: 7 } }, { reddit: false, bluesky: true }).sources, '7 Bluesky (Bluesky posts are counted, not linked) · Reddit not connected');
  assert.equal(showText(show, { reddit: true, bluesky: true }).sources, '31 Reddit, 10 Bluesky (Bluesky posts are counted, not linked)');
});
