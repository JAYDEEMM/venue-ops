// Minimal Reddit and Bluesky clients for after.mjs. Post text stays in memory only; errors carry only the HTTP status.
import { redditLink } from './after-rules.mjs';

const BSKY = 'https://bsky.social/xrpc';
const BSKY_PAGES = 3;

export function blueskyClient({ handle, password, fetchFn = fetch }) {
  let jwt;
  const ok = async (res) => { if (!res.ok) throw new Error(`Bluesky ${res.status}`); return res.json(); };
  const login = async () => jwt ??= (await ok(await fetchFn(`${BSKY}/com.atproto.server.createSession`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: handle, password }),
  }))).accessJwt;
  return {
    async search(q, since, until) {
      const headers = { Authorization: `Bearer ${await login()}` };
      const out = [];
      let cursor;
      for (let page = 0; page < BSKY_PAGES; page++) {
        const params = new URLSearchParams({ q, since, until, limit: '100', ...(cursor ? { cursor } : {}) });
        const j = await ok(await fetchFn(`${BSKY}/app.bsky.feed.searchPosts?${params}`, { headers }));
        for (const p of j.posts ?? []) out.push({ source: 'bluesky', id: p.uri, url: null, text: p.record?.text ?? '', at: Date.parse(p.record?.createdAt) });
        if (!(cursor = j.cursor)) break;
      }
      return out;
    },
  };
}

export function redditClient({ clientId, secret, username, password, fetchFn = fetch }) {
  const UA = `script:venue-ops:v0.1 (by /u/${username})`; // the format Reddit asks for; generic agents get throttled
  let token;
  const ok = async (res) => { if (!res.ok) throw new Error(`Reddit ${res.status}`); return res.json(); };
  const login = async () => {
    if (token) return token;
    const j = await ok(await fetchFn('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: { 'User-Agent': UA, Authorization: `Basic ${btoa(`${clientId}:${secret}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'password', username, password }),
    }));
    if (!j.access_token) throw new Error('Reddit token refused'); // bad credentials come back as 200 with an error field
    return (token = j.access_token);
  };
  const get = async (path, params) => ok(await fetchFn(`https://oauth.reddit.com${path}?${new URLSearchParams(params)}`,
    { headers: { 'User-Agent': UA, Authorization: `Bearer ${await login()}` } }));
  return {
    async search(sub, q, since, until) {
      const j = await get(`/r/${sub}/search`, { q, restrict_sr: '1', sort: 'new', limit: '100' });
      const [from, to] = [Date.parse(since), Date.parse(until)];
      return (j.data?.children ?? []).map((c) => c.data)
        .map((d) => ({ source: 'reddit', id: d.id, url: redditLink(d.id), text: `${d.title ?? ''} ${d.selftext ?? ''}`.trim(), at: d.created_utc * 1000 }))
        .filter((p) => p.at >= from && p.at <= to);
    },
    async comments(postId, limit = 100) {
      const j = await get(`/comments/${postId}`, { limit: String(limit), depth: '1', sort: 'top' });
      return (j[1]?.data?.children ?? []).filter((c) => c.kind === 't1').map(({ data: d }) =>
        ({ source: 'reddit', id: `${postId}/${d.id}`, url: redditLink(postId, d.id), text: d.body ?? '', at: d.created_utc * 1000 }));
    },
  };
}
