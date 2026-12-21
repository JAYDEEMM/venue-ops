// Demand score for one event, 0-100, shared by the daily build, the page's what-if mode and the Worker.
// Two modes: 'crowd' (how many come: T-Mobile Center) and 'intensity' (how hard the day runs at a venue that always
// sells out: Arrowhead). Every part is always listed, with 0 points and a reason when it can't apply. README explains the weights.

export const TIERS = [[35, 'Low'], [60, 'Normal'], [80, 'High'], [101, 'Peak']];
export const tierOf = (s) => TIERS.find(([below]) => s < below)[1];

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const part = (label, points, detail) => ({ label, points: Math.round(points * 10) / 10, detail });
const known = (...xs) => xs.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0);

export function score(input, venue) {
  const intensity = venue.mode === 'intensity';
  const { draw, price, weather, competing, time } = input;
  const parts = [part('Draw', (draw - 0.5) * 50, `draw ${Math.round(draw * 100)}/100`)];

  const p = price ?? {};
  if (known(p.lowest, p.lowestThen)) {
    const change = clamp(p.lowest / p.lowestThen - 1, -0.5, 0.5);
    parts.push(part('Price trend', change * 30, `lowest price $${p.lowest}, was $${p.lowestThen}`));
  } else parts.push(part('Price trend', 0, 'not enough history'));
  if (known(p.listingsThen) && typeof p.listings === 'number') {
    const drop = clamp((p.listingsThen - p.listings) / p.listingsThen, 0, 1);
    parts.push(part('Listings', drop * 10, `${p.listings} listings, was ${p.listingsThen}`));
  } else parts.push(part('Listings', 0, 'not enough history'));

  if (!time) parts.push(part('Weather', 0, 'start time TBA'));
  else if (!weather) parts.push(part('Weather', 0, 'forecast not available yet'));
  else {
    const wet = weather.precipMm >= 1 ? (intensity ? -8 : -10) : 0;
    const cold = intensity && weather.tempF < 20 ? -5 : 0;
    parts.push(part('Weather', wet + cold, `${Math.round(weather.tempF)}°F, ${weather.precipMm} mm rain or snow`));
  }

  if (!time) parts.push(part('Competing events', 0, 'start time TBA'));
  else parts.push(part('Competing events', intensity ? Math.min(10, 5 * competing) : Math.max(-10, -5 * competing),
    `${competing} big event${competing === 1 ? '' : 's'} nearby within 3 hours`));

  const dow = new Date(`${input.date}T12:00:00Z`).getUTCDay();
  parts.push(part('Day', !intensity && (dow === 5 || dow === 6) ? 5 : 0, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dow]));

  const s = Math.round(clamp(50 + parts.reduce((t, x) => t + x.points, 0), 0, 100));
  return { score: s, tier: tierOf(s), parts };
}
