// Show-night plan for one event: staffing, lot and gate opening times, F&B level and notes, premium areas.
// Figures come from the venue's tier table in venues.json. No parking prices, by design: Chiefs parking is presold
// and the garages around T-Mobile Center are run by others.

import { TIERS } from './score.mjs';

const before = (time, minutes) => {
  if (!time) return null;
  const m = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) - minutes;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
// 24-hour 'HH:MM' to '7:00 AM'; null means no start time yet.
export const clock = (t) => t ? new Date(`2000-01-01T${t}:00Z`).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }) : 'time TBA';
const rank = (tier) => TIERS.findIndex(([, t]) => t === tier);

export function recommend(result, venue, event, weather) {
  const t = venue.tiers[result.tier];
  const fnbNotes = [];
  if (weather?.tempF < 40) fnbNotes.push('Stock extra hot drinks');
  if (weather?.tempF > 85) fnbNotes.push('Stock extra water and ice');
  if (weather?.precipMm >= 1) fnbNotes.push('Expect concourse crowding: fans arrive later and stay inside');
  return {
    staff: t.staff.value,
    gatesOpen: before(event.time, t.gatesOpenMin.value),
    lotsOpen: before(event.time, t.lotsOpenHrs.value * 60),
    fnbLevel: t.fnbLevel.value,
    fnbNotes,
    premiumOpen: rank(result.tier) >= rank(venue.premium.openAt.value),
    sources: [...new Set([...Object.values(t), venue.premium.openAt].map((f) => f.source))],
  };
}
