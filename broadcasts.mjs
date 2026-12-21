// Which networks carry each Chiefs game, from ESPN's public game summary. Cached in data/broadcasts.json:
// a found network is kept; a miss is retried after a day. Errors give only the status.
const DAY = 24 * 60 * 60 * 1000;
const url = (id) => `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${id.replace(/^espn-/, '')}`;

const tvOf = (summary) => (summary?.header?.competitions?.[0]?.broadcasts ?? []).filter((b) => b.type?.shortName === 'TV');

export function broadcastKind(summary, time) {
  const tv = tvOf(summary);
  if (!tv.length) return null;
  if (tv.some((b) => b.isNational || b.market?.type === 'National')) return (time ?? '') >= '19:00' ? 'national-prime' : 'national-day';
  return 'regional';
}

export async function lookupBroadcasts(events, cache, { fetchFn = fetch, pause = 250 } = {}) {
  const out = { ...cache };
  for (const e of events) {
    if (!e.id?.startsWith('espn-')) continue;
    const hit = out[e.id];
    if (hit && (hit.kind || Date.now() - Date.parse(hit.checked) < DAY)) continue;
    const checked = new Date().toISOString();
    try {
      const res = await fetchFn(url(e.id));
      if (!res.ok) throw new Error(`ESPN ${res.status}`);
      const summary = await res.json();
      out[e.id] = { kind: broadcastKind(summary, e.time), networks: tvOf(summary).map((b) => b.media?.shortName).filter(Boolean), checked };
    } catch (err) {
      console.warn(`Broadcast lookup failed for ${e.id}: ${err.message}`);
      out[e.id] = { kind: null, networks: [], checked };
    }
    if (pause) await new Promise((r) => setTimeout(r, pause));
  }
  return out;
}
