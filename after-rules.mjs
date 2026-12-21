// Pure rules for the after-show page: search windows, which show a post belongs to, keyword labels and topic counts.
import { clock } from './recommend.mjs';

export const TOPICS = ['Parking and traffic', 'Entry and lines', 'Concessions', 'Restrooms', 'Staff and security', 'Seats and sound', 'Other venue'];
export const TONES = ['complaint', 'neutral', 'praise'];

const HOUR = 3600e3;
const offsetHours = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', timeZoneName: 'shortOffset' })
  .formatToParts(ms).find((p) => p.type === 'timeZoneName').value.replace('GMT', '') || 0);
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);

// 00:00 in Kansas City on that date, as UTC ms. The guess uses standard time, then the offset at the guess corrects DST.
export function centralDayStart(date) {
  const midnightUTC = Date.parse(`${date}T00:00:00Z`);
  return midnightUTC - offsetHours(midnightUTC + 6 * HOUR) * HOUR;
}

export const showWindow = (plan) => ({
  since: new Date(centralDayStart(plan.date)).toISOString(),
  until: new Date(centralDayStart(addDays(plan.date, 2)) - 1).toISOString(),
});

// Show start in UTC ms; a TBA start counts from 00:00.
const showStart = (p) => {
  if (!p.time) return centralDayStart(p.date);
  const naive = Date.parse(`${p.date}T${p.time}:00Z`);
  return naive - offsetHours(naive + 6 * HOUR) * HOUR;
};

// Each post counts once. Within the search windows that hold it, it goes to the latest show at its venue that had
// already started (the morning after night one is night one's crowd); before any has started, to the earliest one.
export function assignOwners(posts, plans) {
  const owners = new Map(plans.map((p) => [p.id, []]));
  const windows = plans.map((p) => ({ p, start: showStart(p), since: centralDayStart(p.date), until: centralDayStart(addDays(p.date, 2)) - 1 }));
  const seen = new Set();
  for (const post of posts) {
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    const fits = windows.filter((w) => w.p.slug === post.venue && w.since <= post.at && post.at <= w.until);
    const owner = fits.filter((w) => w.start <= post.at).sort((a, b) => b.start - a.start)[0]
      ?? fits.sort((a, b) => a.start - b.start)[0];
    if (owner) owners.get(owner.p.id).push(post);
  }
  return owners;
}

const has = (text, words) => words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));

export function keywordLabel(text, config) {
  const topic = TOPICS.find((t) => config.topics[t] && has(text, config.topics[t]));
  if (!topic) return null;
  return { topic, tone: has(text, config.complaint) ? 'complaint' : has(text, config.praise) ? 'praise' : 'neutral' };
}

// No username or title slug: only ids.
export const redditLink = (postId, commentId) => `https://www.reddit.com/comments/${postId}${commentId ? `/_/${commentId}` : ''}`;

export const countTopics = (labeled) => TOPICS.map((topic) => {
  const mine = labeled.filter((l) => l.topic === topic);
  return { topic, posts: mine.length, complaints: mine.filter((l) => l.tone === 'complaint').length, praise: mine.filter((l) => l.tone === 'praise').length };
}).filter((t) => t.posts > 0);

const time = (t) => t ? clock(t) : 'start time TBA';
const staff = (recs) => `${recs.staff.toLocaleString('en-US')} staff`;
export function plannedText(topic, recs) {
  if (topic === 'Entry and lines') return `Gates ${time(recs.gatesOpen)} · ${staff(recs)}`;
  if (topic === 'Parking and traffic') return `Lots ${time(recs.lotsOpen)}`;
  if (topic === 'Concessions') return [`${recs.fnbLevel} F&B`, ...(recs.fnbNotes ?? [])].join('; ');
  if (topic === 'Staff and security') return staff(recs);
  return '—';
}
