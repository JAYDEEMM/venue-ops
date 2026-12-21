// SeatGeek Platform API client for the booking job, with a hard call budget per run. Errors carry only the HTTP
// status: the URL holds the client id. https://platform.seatgeek.com/

const BASE = 'https://api.seatgeek.com';
const MAX_PAGES = 5, PER_PAGE = 100;

export class BudgetSpent extends Error {
  constructor() { super('SeatGeek call budget spent'); }
}

const num = (x) => (x === undefined || x === null || x === '' ? NaN : Number(x));

export function toTourDate(e) {
  const date = e.date_tbd ? null : e.datetime_local?.slice(0, 10);
  if (!date) return null;
  const v = e.venue ?? {};
  const lat = num(v.location?.lat), lon = num(v.location?.lon);
  // A date with no venue location still marks a show day; routing.mjs leaves it out of distance math.
  const placed = Number.isFinite(lat) && Number.isFinite(lon);
  return { date, venue: v.name ?? '', city: v.city ?? '', state: v.state ?? '', lat: placed ? lat : null, lon: placed ? lon : null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// "SeatGeek 403: Invalid client credentials (40302)": the status plus SeatGeek's own message and code, which say why.
// Never the URL, and the client id is cut out in case a message ever echoes it.
export async function sgError(res, clientId) {
  let detail = '';
  try {
    const j = await res.json();
    const code = j.errors?.[0]?.code;
    if (j.message) detail = `: ${String(j.message).slice(0, 120)}${code ? ` (${code})` : ''}`;
  } catch { /* not JSON: the status alone */ }
  return `SeatGeek ${res.status}${clientId ? detail.replaceAll(clientId, '[client id]') : detail}`;
}

export function sgClient({ clientId, budget = 2000, fetchFn = fetch, pause = 250, retryWait = 1000 }) {
  let used = 0;
  async function call(url) {
    if (used >= budget) throw new BudgetSpent();
    used++;
    if (pause) await sleep(pause); // stay polite: about 4 calls a second
    return fetchFn(url);
  }
  return {
    calls: () => used,
    async get(path, params) {
      const url = `${BASE}${path}?${new URLSearchParams({ ...params, client_id: clientId })}`;
      let res = await call(url);
      if (res.status === 429) { await sleep(retryWait); res = await call(url); }
      if (res.status === 429) throw new BudgetSpent(); // still limited: stop and keep what we have
      if (!res.ok) throw new Error(await sgError(res, clientId));
      return res.json();
    },
  };
}

async function pages(client, params) {
  const out = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const j = await client.get('/2/events', { ...params, per_page: PER_PAGE, page });
    const events = j.events ?? [];
    out.push(...events);
    if (!events.length || page * (j.meta?.per_page ?? PER_PAGE) >= (j.meta?.total ?? 0)) break;
  }
  return out;
}

const range = (start, end) => ({ 'datetime_utc.gte': start, 'datetime_utc.lte': end, sort: 'datetime_utc.asc' });
const headliner = (e) => e.performers?.find((p) => p.primary) ?? e.performers?.[0];

// SeatGeek sometimes adds the city or state to a venue's name ("CHI Health Center Omaha", "Memorial Stadium Nebraska").
const STATES = { AR: 'arkansas', IA: 'iowa', IL: 'illinois', KS: 'kansas', MN: 'minnesota', MO: 'missouri', NE: 'nebraska',
  OK: 'oklahoma', TN: 'tennessee', TX: 'texas', WI: 'wisconsin' };

export async function venueId(client, row) {
  if (row.seatgeekId) return row.seatgeekId; // pinned in regional-venues.json when SeatGeek's name differs
  const ours = row.name.toLowerCase();
  const names = new Set([ours, `${ours} ${row.city ?? ''}`.trim().toLowerCase(), `${ours} ${STATES[row.state] ?? ''}`.trim()]);
  const j = await client.get('/2/venues', { q: row.name, state: row.state, per_page: 25 });
  const id = (j.venues ?? []).find((v) => names.has(v.name?.toLowerCase()))?.id ?? null;
  if (id || !Number.isFinite(row.lat)) {
    if (!id) console.warn(`SeatGeek: no venue match for ${row.name}`);
    return id; // null is retried next run
  }
  // Renamed venues don't match by name: list what SeatGeek has at that spot, so its id can be pinned.
  const near = await client.get('/2/venues', { lat: row.lat, lon: row.lon, range: '1mi', per_page: 10 });
  const list = (near.venues ?? []).map((v) => `${v.name} (${v.id})`).join(', ') || 'nothing';
  console.warn(`SeatGeek: no venue match for ${row.name}; nearby: ${list}`);
  return null;
}

// attractionId keeps the name routing and the page already use; it holds the SeatGeek performer id.
export async function venueEvents(client, id, start, end) {
  const events = await pages(client, { 'venue.id': id, 'taxonomies.name': 'concert', ...range(start, end) });
  return events.filter(headliner).map((e) => ({ attractionId: String(headliner(e).id), artist: headliner(e).name, url: e.url }));
}

export async function artistTour(client, performerId, start, end) {
  return (await pages(client, { 'performers.id': performerId, ...range(start, end) })).map(toTourDate).filter(Boolean);
}
