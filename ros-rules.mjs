// Pure rules for the run-of-show page: event type, timeline rows from the plan and a cue template, two-show days.
// Every row carries rel (minutes from the start), so rows sort correctly past midnight and when the start is TBA.

export const DEPARTMENTS = ['Parking', 'Gates and security', 'Concessions', 'Guest services', 'Production and PA'];
const LOCKED = new Set(['lots', 'gates', 'start']); // times the planner sets

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = (m) => { const w = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`; };
export const addMinutes = (t, n) => fromMin(toMin(t) + n);
const words = (title, list) => list.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(title));

export function eventType(event, config) {
  if (event.slug === 'arrowhead') return event.id?.startsWith('espn-') || /at Kansas City Chiefs$/.test(event.title) ? 'nfl' : 'stadium-concert';
  if (words(event.title, config.eventWords)) return 'event'; // before sports: "Sports Awards" is an awards night
  return words(event.title, config.sportsWords) ? 'arena-sports' : 'concert';
}

export const duration = (event, type, config) =>
  config.durations[type === 'arena-sports' && /session|tournament/i.test(event.title) ? 'arena-sports-session' : type].value;

// Minutes from the start for each base the templates use; lots and gates follow the venue tier, as recommend.mjs does.
function bases(event, recs, result, config, venue, type) {
  const tier = venue.tiers[result.tier];
  const b = { start: 0, end: duration(event, type, config), lotsOpen: -tier.lotsOpenHrs.value * 60, gatesOpen: -tier.gatesOpenMin.value };
  if (event.time && recs.lotsOpen) b.lotsOpen = toMin(recs.lotsOpen) - toMin(event.time) - (toMin(recs.lotsOpen) > toMin(event.time) ? 1440 : 0);
  if (event.time && recs.gatesOpen) b.gatesOpen = toMin(recs.gatesOpen) - toMin(event.time) - (toMin(recs.gatesOpen) > toMin(event.time) ? 1440 : 0);
  return b;
}
const relOf = (at, b) => { const [, base, sign, n] = at.match(/^(\w+)(?:([+-])(\d+))?$/); return b[base] + (sign ? (sign === '-' ? -1 : 1) * Number(n) : 0); };
const offsetLabel = (rel) => rel === 0 ? 'at start' : `start ${rel < 0 ? '−' : '+'} ${Math.abs(rel)} min`;

export function placed(row, event) {
  return { ...row, time: event.time ? addMinutes(event.time, row.rel) : null, offset: event.time ? null : offsetLabel(row.rel) };
}

// Same minute: plan times first, then template cues, plan-added cues, the user's own; then by key, so order is stable.
const RANK = { plan: 0, template: 1, 'plan-added': 2, user: 3 };
export const sortRows = (rows) => [...rows].sort((a, b) => a.rel - b.rel || (RANK[a.source] ?? 4) - (RANK[b.source] ?? 4) || a.key.localeCompare(b.key));

export function rowsFor(event, recs, result, config, venue) {
  const type = eventType(event, config);
  const b = bases(event, recs, result, config, venue, type);
  const notes = recs.fnbNotes ?? [];
  const rows = config.types[type].filter((c) => c.when !== 'weather' || notes.length).map((c) => placed({
    key: c.id, rel: relOf(c.at, b), cue: c.cue, owner: c.owner, source: LOCKED.has(c.id) ? 'plan' : 'template',
    reason: null, locked: LOCKED.has(c.id), script: c.script ?? null,
  }, event));
  const relAt = (key) => rows.find((r) => r.key === key)?.rel ?? 0;
  const add = (key, cue, owner, at, reason) => rows.push(placed({ key, rel: relAt(at), cue, owner, source: 'plan-added', reason, locked: false, script: null }, event));
  for (const n of notes) {
    if (/hot drinks/i.test(n)) add('plan-hot-drinks', 'Restock hot drinks', 'Concessions', 'break', 'cold night (plan)');
    else if (/water/i.test(n)) add('plan-water', 'Extra water and ice at every stand', 'Concessions', 'gates', 'hot day (plan)');
    else if (/concourse/i.test(n)) add('plan-rain', 'Watch concourse crowding; fans stay inside', 'Concessions', 'gates', 'rain (plan)');
  }
  if (recs.premiumOpen === false) add('plan-premium', 'Premium areas stay closed', 'Guest services', 'gates', `${result.tier} demand (plan)`);
  if (['High', 'Peak'].includes(result.tier)) add('plan-overflow', 'Open overflow lot', 'Parking', 'lots', `${result.tier} demand (plan)`);
  return sortRows(rows);
}

const firstEnd = (first, config) => toMin(first.event.time) + duration(first.event, eventType(first.event, config), config);
export const changeoverNeeded = (first, second, config) =>
  !!(first.event.time && second.event.time && second.recs.lotsOpen) && toMin(second.recs.lotsOpen) < firstEnd(first, config);

// First show of a two-show day: its final sweep becomes the handover, at the time the second sheet's re-sweep starts.
export const handover = (rows) => sortRows(rows.map((r) => r.key === 'close'
  ? { ...r, cue: 'Clear and re-sweep for the next show', rel: rows.find((x) => x.key === 'egress')?.rel ?? r.rel,
    time: r.time ? addMinutes(r.time, (rows.find((x) => x.key === 'egress')?.rel ?? r.rel) - r.rel) : null, reason: 'two shows today' } : r));

// Second show of the day: if its lots would open while the first show is still on, the lots never closed.
export function changeover(first, second, rows, config) {
  if (!changeoverNeeded(first, second, config)) return rows;
  const end = firstEnd(first, config);
  const start = toMin(second.event.time);
  const extra = (key, cue, rel) => placed({ key, rel, cue, owner: 'Gates and security', source: 'plan-added', reason: 'two shows today', locked: false, script: null }, second.event);
  return sortRows([
    ...rows.filter((r) => r.key !== 'parking-staff') // already in position from the earlier show
      .map((r) => r.key === 'lots' ? { ...r, cue: 'Lots stay open from the earlier show' } : r),
    extra('changeover-sweep', 'Clear and re-sweep', end - start),
    extra('changeover-doors', 'Doors reopen', rows.find((r) => r.key === 'gates').rel),
  ]);
}

export function showKey(event, events) {
  const same = events.filter((e) => e.slug === event.slug && e.date === event.date && e.title === event.title)
    .sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  return `${event.slug}|${event.date}|${event.title}|${same.findIndex((e) => e.id === event.id) + 1}`;
}
