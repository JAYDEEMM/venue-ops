// Cloudflare Worker: writes a what-if brief with Gemini, keeping the API key off the public page.
// It recomputes the score itself from validated fields and never trusts a score sent by the page.
// Secrets/vars (see wrangler.toml): GEMINI_API_KEY (secret), GEMINI_MODEL, ALLOWED_ORIGINS; LIMITER (rate limit).

import venues from '../venues.json' with { type: 'json' };
import drawCfg from '../draw.json' with { type: 'json' };
import { score } from '../score.mjs';
import { recommend } from '../recommend.mjs';
import { facts, geminiBrief, templateBrief } from '../brief.mjs';

const MAX_BODY = 1024;

export function validate(b, venueList) {
  if (!b || typeof b !== 'object') return 'Send a JSON object.';
  const venue = venueList.find((v) => v.slug === b.venue);
  if (!venue) return 'Unknown venue.';
  if (typeof b.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || Number.isNaN(Date.parse(b.date))) return 'Date must be YYYY-MM-DD.';
  if (typeof b.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) return 'Start time must be HH:MM.';
  if (!Object.hasOwn(drawCfg.levels, b.draw)) return 'Draw must be low, normal, high or huge.';
  if (typeof b.tempF !== 'number' || !(b.tempF >= -30 && b.tempF <= 120)) return 'Temperature must be between -30 and 120 °F.';
  if (typeof b.precip !== 'boolean') return 'Rain or snow must be true or false.';
  if (!Number.isInteger(b.competing) || b.competing < 0 || b.competing > 3) return 'Big events nearby must be 0 to 3.';
  return { venue, input: { date: b.date, time: b.time, draw: drawCfg.levels[b.draw], price: null,
    weather: { tempF: b.tempF, precipMm: b.precip ? 2 : 0, windMph: 0 }, competing: b.competing } };
}

const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, Vary: 'Origin' },
});

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
    if (!allowed.includes(origin)) return new Response('Forbidden', { status: 403 });
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } });
    }
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405, origin);

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (env.LIMITER && !(await env.LIMITER.limit({ key: ip })).success) {
      return json({ error: 'Too many requests. Try again in a minute.' }, 429, origin);
    }
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: 'Request too large.' }, 400, origin);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: 'Send a JSON object.' }, 400, origin); }
    const v = validate(body, venues);
    if (typeof v === 'string') return json({ error: v }, 400, origin);

    const result = score(v.input, v.venue);
    const event = { title: `A planned event at ${v.venue.name}`, venue: v.venue.name, date: v.input.date, time: v.input.time };
    const recs = recommend(result, v.venue, event, v.input.weather);
    const ai = await geminiBrief(facts(event, result, recs), { key: env.GEMINI_API_KEY, model: env.GEMINI_MODEL });
    return json({ brief: ai ?? templateBrief(event, result, recs), source: ai ? 'ai' : 'template', result, recs }, 200, origin);
  },
};
