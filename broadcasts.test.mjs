import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broadcastKind, lookupBroadcasts } from './broadcasts.mjs';

const tv = (name, market, isNational) => ({ type: { shortName: 'TV' }, market: { type: market }, media: { shortName: name }, isNational });
const summary = (...b) => ({ header: { competitions: [{ broadcasts: b }] } });

test('broadcastKind tells national prime, national day, regional and none apart', () => {
  assert.equal(broadcastKind(summary(tv('ESPN', 'National', true), tv('ABC', 'National', true)), '19:15'), 'national-prime');
  assert.equal(broadcastKind(summary(tv('FOX', 'National', false)), '15:25'), 'national-day');
  assert.equal(broadcastKind(summary(tv('KSHB', 'Home', false)), '12:00'), 'regional');
  assert.equal(broadcastKind(summary(), '12:00'), null);
  assert.equal(broadcastKind({}, '12:00'), null);
});

test('lookupBroadcasts skips cached games, retries a stale miss and records a failed lookup as null', async () => {
  const fresh = new Date().toISOString(), old = '2026-01-01T00:00:00Z';
  const cache = {
    'espn-1': { kind: 'regional', networks: ['CBS'], checked: old },
    'espn-2': { kind: null, networks: [], checked: old },
  };
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    if (url.endsWith('=3')) return { ok: false, status: 503 };
    return { ok: true, json: async () => summary(tv('NBC', 'National', true)) };
  };
  const warn = console.warn; const warned = [];
  console.warn = (m) => warned.push(m);
  try {
    const events = [{ id: 'espn-1', time: '12:00' }, { id: 'espn-2', time: '19:20' }, { id: 'espn-3', time: '12:00' }, { id: 'tm-9', time: '19:00' }];
    const out = await lookupBroadcasts(events, cache, { fetchFn, pause: 0 });
    assert.deepEqual(urls, [
      'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=2',
      'https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=3',
    ]);
    assert.equal(out['espn-1'].kind, 'regional');
    assert.equal(out['espn-2'].kind, 'national-prime');
    assert.deepEqual(out['espn-2'].networks, ['NBC']);
    assert.equal(out['espn-3'].kind, null);
    assert.ok(out['espn-3'].checked >= fresh.slice(0, 10));
    assert.ok(!('tm-9' in out));
  } finally { console.warn = warn; }
  assert.deepEqual(warned, ['Broadcast lookup failed for espn-3: ESPN 503']);
});
