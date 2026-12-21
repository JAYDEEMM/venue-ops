// Tour routing rules for the booking page: distances, routing gaps a KC venue could fill, and stadium tours
// that pass the region without a KC date. Pure functions; booking.mjs does the fetching.

export const KC = { lat: 39.0997, lon: -94.5786 };

const rad = (d) => (d * Math.PI) / 180;
export function miles(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

// Extra straight-line miles for a tour going A -> KC -> B instead of A -> B.
export const detour = (a, b) => miles(a, KC) + miles(KC, b) - miles(a, b);
