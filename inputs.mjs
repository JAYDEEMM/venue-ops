// Turns raw data (standings, forecasts, events, price snapshots) into the pieces of a score input. Pure functions:
// the fetching lives in build.mjs.

import { overlaps } from './overlaps.mjs';

const CHIEFS_HOME = / at Kansas City Chiefs$/;

// How much a show draws, 0-1. Chiefs games: opponent quality and rivalry. Everything else: a level set by hand in draw.json.
export function drawFor(event, standings, cfg) {
  const opponent = CHIEFS_HOME.test(event.title) && event.title.replace(CHIEFS_HOME, '');
  if (opponent && standings.has(opponent)) {
    return Math.round((0.6 * standings.get(opponent) + (cfg.rivals.includes(opponent) ? 0.4 : 0)) * 100) / 100;
  }
  return cfg.levels[cfg.tiers[event.id] ?? cfg.default];
}

export function parseStandings(espn) {
  const out = new Map();
  for (const group of espn.children ?? []) for (const e of group.standings?.entries ?? []) {
    const pct = e.stats.find((s) => s.name === 'winPercent')?.value;
    if (typeof pct === 'number') out.set(e.team.displayName, pct);
  }
  return out;
}

// Open-Meteo hourly forecast fetched with timezone=America/Chicago, so its hour keys are Kansas City wall-clock time.
export function weatherAt(forecast, date, time) {
  if (!forecast || !time) return null;
  const i = forecast.hourly.time.indexOf(`${date}T${time.slice(0, 2)}:00`);
  const h = forecast.hourly;
  if (i < 0 || h.temperature_2m[i] == null) return null; // Open-Meteo pads the window's last hours with nulls
  return { tempF: h.temperature_2m[i], precipMm: h.precipitation[i], windMph: h.wind_speed_10m[i] };
}

export const competingCount = (event, allEvents) =>
  overlaps(allEvents).filter(([a, b]) => a.id === event.id || b.id === event.id).length;

const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// Today's price row, compared with the snapshot nearest to a week earlier (at least 3 days back, so a trend means something).
export function priceInput(snapshots, key, today) {
  const row = (s) => s?.rows.find((r) => r.key === key);
  const now = row(snapshots.find((s) => s.date === today));
  if (!now) return null;
  const then = snapshots
    .filter((s) => daysBetween(s.date, today) >= 3 && row(s))
    .sort((a, b) => Math.abs(daysBetween(a.date, today) - 7) - Math.abs(daysBetween(b.date, today) - 7))[0];
  return { lowest: now.lowest, lowestThen: row(then)?.lowest ?? null, listings: now.listings, listingsThen: row(then)?.listings ?? null };
}
