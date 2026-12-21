// Builds data/runofshow.json: a run of show for every upcoming show, from its plan and a cue template, with PA scripts.
// Gemini drafts the scripts for shows in the next 14 days; each script must use only numbers from the facts and must
// not state venue policies (the data has none), or its template is used instead.

import { clock } from './recommend.mjs';
import { geminiText, numbersOk } from './brief.mjs';
import { rowsFor, changeover, changeoverNeeded, handover, showKey, eventType, placed, sortRows } from './ros-rules.mjs';
import { sponsorCues } from './sponsorship.mjs';

export const POLICY = /\b(bags?|backpacks?|prohibited|re-?entry|re-?enter|smok\w*|vap\w*|weapons?|outside food|cameras?)\b/i;
const AI_DAYS = 14;

const label = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const notable = (recs, weather) => (recs.fnbNotes ?? []).length > 0 || (weather?.precipMm ?? 0) >= 1;

export function scriptFacts(event, recs, weather) {
  const lines = [`Venue: ${event.venue}`, `Show: ${event.title}`, `Date: ${label(event.date)}`, `Start: ${clock(event.time)}`];
  if (recs.gatesOpen) lines.push(`Gates open: ${clock(recs.gatesOpen)}`);
  if (notable(recs, weather) && weather) lines.push(`Weather: ${Math.round(weather.tempF)}°F${weather.precipMm >= 1 ? ', rain or snow expected' : ''}`);
  for (const n of recs.fnbNotes ?? []) lines.push(`Plan note: ${n}`);
  return lines.join('\n');
}

export function templateScripts(event, recs, weather) {
  const out = {
    gates: `Welcome to ${event.venue} for ${event.title}. Gates are now open.${event.time ? ` The show starts at ${clock(event.time)}.` : ''} Please have your tickets ready on your phone, and please follow the posted venue policies at screening.`,
    safety: `Your safety is our priority. Please take a moment to find the exit nearest your seat. If you see something that concerns you, tell any staff member or visit guest services. Please follow the posted venue policies throughout the event, and enjoy ${event.title}.`,
  };
  if (notable(recs, weather)) {
    const notes = recs.fnbNotes ?? [];
    const tips = [
      notes.some((n) => /hot drinks/i.test(n)) && 'Hot drinks are available at concession stands across the concourse.',
      notes.some((n) => /water/i.test(n)) && 'Water is available at every concession stand. Please stay hydrated.',
      (weather?.precipMm ?? 0) >= 1 && 'Please take care on wet surfaces.',
    ].filter(Boolean);
    out.weather = `A note on today's weather: ${Math.round(weather?.tempF)}°F${weather?.precipMm >= 1 ? ' with rain or snow expected' : ''}. ${tips.join(' ')}`.trim();
  }
  return out;
}

export const scriptPrompt = (facts) => `Write short PA announcements for a venue's show day from ONLY these facts.
Reply with only a JSON object with these keys: "gates" (gates opening, 2-3 sentences), "safety" (safety and exits, 2-3 sentences)${/Weather:/.test(facts) ? ', "weather" (weather and comfort, 1-2 sentences)' : ''}.
Use no number that isn't in the facts, and copy times exactly as written. Do not state any venue policy (bags, prohibited items, re-entry, smoking, weapons); say "please follow the posted venue policies" instead. Plain text inside the JSON, no markdown.

FACTS
${facts}`;

export function checkScripts(text, facts, fallback) {
  let ai;
  try { ai = JSON.parse(text); } catch { ai = null; }
  let kept = 0;
  const scripts = Object.fromEntries(Object.entries(fallback).map(([k, t]) => {
    const s = ai && typeof ai[k] === 'string' ? ai[k].trim() : '';
    const ok = s && numbersOk(s, facts) && !POLICY.test(s);
    if (ok) kept++;
    return [k, ok ? s : t];
  }));
  return { scripts, source: kept ? 'ai' : 'template' };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function buildRunOfShow(out, { venues, config, today, key, model, fetchFn = fetch, pause = 4000, sponsors = null }) {
  const ordered = [...out].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'));
  const shows = [];
  let calls = 0;
  for (const e of ordered) {
    const venue = venues.find((v) => v.slug === e.slug);
    let rows = rowsFor(e, e.recs, e.result, config, venue);
    if (sponsors) {
      const gates = rows.find((r) => r.key === 'gates')?.rel ?? 0;
      rows = sortRows([...rows, ...sponsorCues(e.slug, eventType(e, config), sponsors).map(({ at, ...c }) => placed({
        ...c, rel: at === 'gates' ? gates : -20, source: 'template', reason: 'sample sponsor', locked: false, script: null }, e))]);
    }
    const earlier = shows.filter((s) => s.slug === e.slug && s.date === e.date).at(-1);
    if (earlier && changeoverNeeded({ event: earlier.event }, { event: e, recs: e.recs }, config)) {
      rows = changeover({ event: earlier.event }, { event: e, recs: e.recs }, rows, config);
      earlier.rows = handover(earlier.rows);
    }
    const weather = e.input?.weather;
    const facts = scriptFacts(e, e.recs, weather), fallback = templateScripts(e, e.recs, weather);
    let result = { scripts: fallback, source: 'template' };
    if (key && e.date <= addDays(today, AI_DAYS)) {
      if (calls++ && pause) await sleep(pause); // stay inside the free-tier rate limit
      result = checkScripts(await geminiText(scriptPrompt(facts), { key, model, fetchFn, json: true }), facts, fallback);
    }
    shows.push({ event: e, id: e.id, key: showKey(e, out), slug: e.slug, title: e.title, date: e.date, time: e.time,
      type: eventType(e, config), rows, scripts: result.scripts, scriptSource: result.source });
  }
  return { updated: new Date().toISOString(), shows: shows.map(({ event, ...s }) => s) };
}

// The build must not lose briefs or plan archiving to a run-of-show bug: log it and keep yesterday's file.
export async function safeRunOfShow(out, opts) {
  try { return await buildRunOfShow(out, opts); } catch (err) { console.warn(`Run of show skipped: ${err.message}`); return null; }
}
