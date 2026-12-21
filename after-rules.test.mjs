import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOPICS, centralDayStart, showWindow, assignOwners, keywordLabel, redditLink, countTopics, plannedText } from './after-rules.mjs';

const config = JSON.parse(readFileSync(new URL('./after-config.json', import.meta.url)));
const plan = (id, date, slug = 'tmobile') => ({ id, slug, date });
const post = (id, at, venue = 'tmobile') => ({ source: 'reddit', id, url: null, text: '', at: Date.parse(at), venue });

test('centralDayStart handles both offsets', () => {
  assert.equal(centralDayStart('2026-12-27'), Date.parse('2026-12-27T06:00:00Z'));
  assert.equal(centralDayStart('2027-07-04'), Date.parse('2027-07-04T05:00:00Z'));
});

test('showWindow spans show day and the next day across a DST change', () => {
  assert.deepEqual(showWindow(plan('a', '2027-03-13')), { since: '2027-03-13T06:00:00.000Z', until: '2027-03-15T04:59:59.999Z' });
});

test('assignOwners counts a post once on back-to-back nights', () => {
  const owners = assignOwners([
    post('p1', '2026-12-28T15:00:00Z'), post('p2', '2026-12-27T20:00:00Z'), post('p2', '2026-12-27T20:00:00Z'),
    post('p3', '2026-12-27T20:00:00Z', 'arrowhead'),
  ], [plan('A', '2026-12-27'), plan('B', '2026-12-28')]);
  assert.deepEqual(owners.get('A').map((p) => p.id), ['p2']);
  assert.deepEqual(owners.get('B').map((p) => p.id), ['p1']);
});

test('keywordLabel finds topic and tone', () => {
  assert.deepEqual(keywordLabel('waited forever at the gate, terrible', config), { topic: 'Entry and lines', tone: 'complaint' });
  assert.deepEqual(keywordLabel('parking was a breeze', config), { topic: 'Parking and traffic', tone: 'praise' });
  assert.equal(keywordLabel('what a game', config), null);
});

test('keywordLabel matches whole words only', () => {
  assert.equal(keywordLabel('took the gateway home', config), null);
});

test('redditLink trims to ids', () => {
  assert.equal(redditLink('abc'), 'https://www.reddit.com/comments/abc');
  assert.equal(redditLink('abc', 'xyz'), 'https://www.reddit.com/comments/abc/_/xyz');
});

test('countTopics drops not-venue and keeps topic order', () => {
  assert.deepEqual(countTopics([
    { topic: 'Restrooms', tone: 'complaint' }, { topic: 'not venue', tone: 'neutral' },
    { topic: 'Parking and traffic', tone: 'praise' }, { topic: 'Restrooms', tone: 'neutral' },
  ]), [
    { topic: 'Parking and traffic', posts: 1, complaints: 0, praise: 1 },
    { topic: 'Restrooms', posts: 2, complaints: 1, praise: 0 },
  ]);
  assert.equal(TOPICS.length, 7);
});

test('plannedText maps plan fields to topics', () => {
  const recs = { staff: 2800, gatesOpen: '17:45', lotsOpen: '15:15', fnbLevel: 'standard', fnbNotes: ['hot drinks'] };
  assert.equal(plannedText('Entry and lines', recs), 'Gates 5:45 PM · 2,800 staff');
  assert.equal(plannedText('Parking and traffic', recs), 'Lots 3:15 PM');
  assert.equal(plannedText('Concessions', recs), 'standard F&B; hot drinks');
  assert.equal(plannedText('Staff and security', recs), '2,800 staff');
  assert.equal(plannedText('Restrooms', recs), '—');
  assert.equal(plannedText('Parking and traffic', { ...recs, lotsOpen: null }), 'Lots start time TBA');
});

test('assignOwners gives next-morning posts to the show that already started, and pre-show posts to the coming show', () => {
  const A = { id: 'A', slug: 'tmobile', date: '2026-12-27', time: '19:00' }, B = { id: 'B', slug: 'tmobile', date: '2026-12-28', time: '19:00' };
  const owners = assignOwners([
    post('morning-after', '2026-12-28T15:00:00Z'), // 9 AM Dec 28: night one's crowd
    post('pre-show', '2026-12-27T20:00:00Z'), // 2 PM Dec 27, before A starts
    post('night-two', '2026-12-29T03:00:00Z'), // 9 PM Dec 28
  ], [A, B]);
  assert.deepEqual(owners.get('A').map((p) => p.id), ['morning-after', 'pre-show']);
  assert.deepEqual(owners.get('B').map((p) => p.id), ['night-two']);
});
