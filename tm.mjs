// Ticketmaster Discovery API client for the booking job, with a hard call budget so one run can't use up the
// 5,000-a-day key limit that kc-live-intel shares. Errors carry only the HTTP status: the URL holds the key.

const BASE = 'https://app.ticketmaster.com';
const MAX_PAGES = 5;

export class BudgetSpent extends Error {
  constructor() { super('Ticketmaster call budget spent'); }
}

const num = (x) => (x === undefined || x === null || x === '' ? NaN : Number(x));

export function toTourDate(e) {
  const v = e._embedded?.venues?.[0];
  const date = e.dates?.start?.localDate;
  const lat = num(v?.location?.latitude), lon = num(v?.location?.longitude);
  if (!date) return null;
  // A date with no venue location still marks a show day; routing.mjs leaves it out of distance math.
  const placed = Number.isFinite(lat) && Number.isFinite(lon);
  return { date, venue: v?.name ?? '', city: v?.city?.name ?? '', state: v?.state?.stateCode ?? '', lat: placed ? lat : null, lon: placed ? lon : null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function tmClient({ key, budget = 2000, fetchFn = fetch, pause = 250, retryWait = 1000 }) {
  let used = 0;
  async function call(url) {
    if (used >= budget) throw new BudgetSpent();
    used++;
    if (pause) await sleep(pause); // stay under about 5 calls a second
    return fetchFn(url);
  }
  return {
    calls: () => used,
    async get(path, params) {
      const url = `${BASE}${path}?${new URLSearchParams({ ...params, apikey: key })}`;
      let res = await call(url);
      if (res.status === 429) { await sleep(retryWait); res = await call(url); }
      if (res.status === 429) throw new BudgetSpent(); // still limited: the shared daily quota is likely spent
      if (!res.ok) throw new Error(`Ticketmaster ${res.status}`);
      return res.json();
    },
  };
}

async function pages(client, path, params) {
  const out = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const j = await client.get(path, { ...params, size: 200, page });
    out.push(...(j._embedded?.events ?? []));
    if (page + 1 >= (j.page?.totalPages ?? 0)) break;
  }
  return out;
}

export async function venueId(client, row) {
  const j = await client.get('/discovery/v2/venues.json', { keyword: row.name, stateCode: row.state });
  const list = j._embedded?.venues ?? [];
  const id = list.find((v) => v.name?.toLowerCase() === row.name.toLowerCase())?.id ?? null;
  if (!id) console.warn(`Ticketmaster: no exact venue match for ${row.name}`); // null is retried next run
  return id;
}

export async function venueEvents(client, id, startDateTime, endDateTime) {
  const events = await pages(client, '/discovery/v2/events.json', { venueId: id, classificationName: 'music', startDateTime, endDateTime, sort: 'date,asc' });
  return events.filter((e) => e._embedded?.attractions?.[0])
    .map((e) => ({ attractionId: e._embedded.attractions[0].id, artist: e._embedded.attractions[0].name, url: e.url }));
}

export async function artistTour(client, attractionId, startDateTime, endDateTime) {
  const events = await pages(client, '/discovery/v2/events.json', { attractionId, startDateTime, endDateTime, sort: 'date,asc' });
  return events.map(toTourDate).filter(Boolean);
}
