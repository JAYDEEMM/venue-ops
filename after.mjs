// Daily after-show job: reads what fans posted about recent shows on Reddit and Bluesky, labels each post by operations
// topic and tone, counts them, and writes data/after.json for after.html. Post text and usernames are never stored.
// Usage: [BLUESKY_HANDLE= BLUESKY_APP_PASSWORD=] [REDDIT_CLIENT_ID= REDDIT_CLIENT_SECRET= REDDIT_USERNAME= REDDIT_PASSWORD=] [GEMINI_API_KEY=] node after.mjs

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { centralToday } from './snapshot.mjs';
import { TOPICS, TONES, showWindow, assignOwners, keywordLabel, countTopics, plannedText } from './after-rules.mjs';
import { blueskyClient, redditClient } from './social.mjs';
import { geminiText, geminiBrief } from './brief.mjs';

const MAX_POSTS = 150;
const TEXT_CHARS = 300;
const KEEP_DAYS = 30;
const PAUSE_MS = 4000; // stay inside the Gemini free-tier rate limit

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const label = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export const labelPrompt = (posts) => `Label each fan post about a stadium or arena visit.
For each post give "topic", one of: ${TOPICS.map((t) => `"${t}"`).join(', ')}, or "not venue" if it is about the game, the team, the artist or anything other than how the venue ran.
Give "tone", one of: ${TONES.map((t) => `"${t}"`).join(', ')}.
Reply with only a JSON array: [{"i": <post number>, "topic": "...", "tone": "..."}].

POSTS
${posts.map((p, i) => `${i + 1}. ${p.text.replace(/\s+/g, ' ').slice(0, TEXT_CHARS)}`).join('\n')}
`;

const NOT_VENUE = { topic: 'not venue', tone: 'neutral' };

// Game-thread comments are mostly about football ("offensive line"), so keyword labels never count them.
export function parseLabels(text, posts, keywordLabels) {
  const fallback = (k) => posts[k].fromThread ? NOT_VENUE : keywordLabels[k];
  let arr;
  try { arr = JSON.parse(text); } catch { arr = null; }
  if (!Array.isArray(arr)) return { labels: posts.map((_, k) => fallback(k)), method: 'keyword' };
  const byIndex = new Map(arr.filter((l) => l && Number.isInteger(l.i)).map((l) => [l.i, l]));
  const labels = posts.map((_, k) => {
    const l = byIndex.get(k + 1);
    if (!l) return fallback(k);
    return { topic: l.topic === 'not venue' || TOPICS.includes(l.topic) ? l.topic : 'Other venue', tone: TONES.includes(l.tone) ? l.tone : 'neutral' };
  });
  return { labels, method: 'ai' };
}

export function buildShow(plan, posts, labels, method, missing) {
  const pairs = posts.map((p, k) => ({ p, l: labels[k] })).filter(({ l }) => l && l.topic !== 'not venue');
  const topics = countTopics(pairs.map(({ l }) => l)).map((t) => ({ ...t, planned: plannedText(t.topic, plan.recs) }));
  return {
    id: plan.id, slug: plan.slug, title: plan.title, date: plan.date, url: plan.url, plan: plan.recs,
    total: pairs.length, complaints: pairs.filter(({ l }) => l.tone === 'complaint').length,
    bySource: { reddit: pairs.filter(({ p }) => p.source === 'reddit').length, bluesky: pairs.filter(({ p }) => p.source === 'bluesky').length },
    labels: method, missing, topics,
    links: pairs.filter(({ p }) => p.source === 'reddit' && p.url).map(({ p, l }) => ({ url: p.url, topic: l.topic, tone: l.tone })),
  };
}

export const summaryFacts = (show) => [
  `Show: ${show.title}`, `Date: ${label(show.date)}`,
  `Posts about the venue: ${show.total}`, `Complaints: ${show.complaints}`,
  ...show.topics.map((t) => `Topic ${t.topic}: ${t.posts} posts, ${t.complaints} complaints, ${t.praise} praise; planned: ${t.planned}`),
].join('\n');

export function templateSummary(show) {
  if (!show.total) return `${show.title}: no fan posts about the venue were found.`;
  const top = [...show.topics].sort((a, b) => b.complaints - a.complaints || b.posts - a.posts)[0];
  return `${show.title}: ${show.total} posts about the venue, ${show.complaints} of them complaints. Most discussed: ${top.topic.toLowerCase()} (${top.posts} posts, ${top.complaints} complaints; planned: ${top.planned}).`;
}

const summaryPrompt = (f) => `Write a 2-3 sentence after-show note for the venue's head of events from ONLY these facts: what fans said about how the venue ran, compared with what was planned, and what to look at next time.
Use no number that isn't in the facts. Plain text, no markdown.

FACTS
${f}`;

export async function collectPosts({ reddit, bluesky, plan, config }) {
  const v = config.venues[plan.slug] ?? { names: [plan.venue], subreddits: [], gameThreads: null };
  const { since, until } = showWindow(plan);
  const posts = [], missing = [];
  const tag = (list, extra = {}) => list.map((p) => ({ ...p, venue: plan.slug, ...extra }));
  const artist = plan.title.split(/:| - /)[0].trim();
  if (bluesky) {
    try { for (const name of v.names) posts.push(...tag(await bluesky.search(name, since, until))); }
    catch (err) { console.warn(err.message); missing.push('bluesky'); }
  }
  if (reddit) {
    try {
      const terms = v.gameThreads ? v.names : [...v.names, artist]; // concert talk names the artist, not the arena
      for (const sub of v.subreddits) for (const q of terms) posts.push(...tag(await reddit.search(sub, q, since, until)));
      if (v.gameThreads) {
        for (const kind of ['Game Thread', 'Post Game Thread']) { // newest real thread of each kind, not "Pre Game Thread"
          const t = (await reddit.search(v.gameThreads, `title:"${kind}"`, since, until)).find((p) => p.text.startsWith(kind));
          if (t) posts.push(...tag(await reddit.comments(t.id), { fromThread: true }));
        }
      }
    } catch (err) { console.warn(err.message); missing.push('reddit'); }
  }
  return { posts, missing };
}

// Keeps posts with a venue keyword; search hits fill the cap before game-thread comments, newest first within each.
export function pickPosts(posts, config, cap = MAX_POSTS) {
  const kept = posts.map((p) => ({ p, kw: keywordLabel(p.text, config) })).filter((x) => x.kw)
    .sort((a, b) => (a.p.fromThread ? 1 : 0) - (b.p.fromThread ? 1 : 0) || b.p.at - a.p.at).slice(0, cap);
  return { posts: kept.map((x) => x.p), kw: kept.map((x) => x.kw) };
}

export function mergeShows(previous, fresh, today) {
  const cutoff = addDays(today, -KEEP_DAYS);
  const byId = new Map(previous.map((s) => [s.id, s]));
  for (const s of fresh) byId.set(s.id, s);
  return [...byId.values()].filter((s) => s.date >= cutoff).sort((a, b) => b.date.localeCompare(a.date));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const env = process.env;
  const bluesky = env.BLUESKY_HANDLE && env.BLUESKY_APP_PASSWORD
    ? blueskyClient({ handle: env.BLUESKY_HANDLE, password: env.BLUESKY_APP_PASSWORD }) : null;
  const reddit = env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET && env.REDDIT_USERNAME && env.REDDIT_PASSWORD
    ? redditClient({ clientId: env.REDDIT_CLIENT_ID, secret: env.REDDIT_CLIENT_SECRET, username: env.REDDIT_USERNAME, password: env.REDDIT_PASSWORD }) : null;
  if (!bluesky && !reddit) { console.log('No Reddit or Bluesky credentials, skipping after-show data'); return; }

  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const config = read('./after-config.json');
  const venues = read('./venues.json');
  const today = centralToday();
  const dir = new URL('./data/plans/', import.meta.url);
  const plans = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir))));
  const recent = plans.filter((p) => p.date >= addDays(today, -3) && p.date <= addDays(today, -1));
  const key = env.GEMINI_API_KEY;
  const model = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

  const collected = [];
  for (const plan of recent) collected.push({ plan, ...await collectPosts({ reddit, bluesky, plan, config }) });
  const owners = assignOwners(collected.flatMap((c) => c.posts), recent);

  const fresh = [];
  for (const { plan, missing } of collected) {
    if (missing.length === [reddit, bluesky].filter(Boolean).length) continue; // every source failed: keep the last good result
    const { posts, kw } = pickPosts(owners.get(plan.id) ?? [], config);
    const ai = posts.length ? await geminiText(labelPrompt(posts), { key, model, json: true }) : null;
    const { labels, method } = parseLabels(ai, posts, kw);
    const show = buildShow(plan, posts, labels, method, missing);
    if (key) await sleep(PAUSE_MS);
    const f = summaryFacts(show);
    const summary = show.total ? await geminiBrief(f, { key, model, prompt: summaryPrompt }) : null;
    Object.assign(show, { summary: summary ?? templateSummary(show), summarySource: summary ? 'ai' : 'template' });
    if (key) await sleep(PAUSE_MS);
    fresh.push(show);
  }

  const outPath = new URL('./data/after.json', import.meta.url);
  const previous = existsSync(outPath) ? JSON.parse(readFileSync(outPath)).shows : [];
  writeFileSync(outPath, JSON.stringify({
    updated: new Date().toISOString(), sources: { reddit: !!reddit, bluesky: !!bluesky },
    venues: venues.map(({ slug, name }) => ({ slug, name })), shows: mergeShows(previous, fresh, today),
  }, null, 1));
  console.log(`After-show: ${fresh.length} shows refreshed, ${fresh.reduce((n, s) => n + s.total, 0)} venue posts`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
