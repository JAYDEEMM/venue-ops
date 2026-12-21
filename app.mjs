// The page: upcoming shows per venue from data/briefs.json, a detail view per show, and a what-if planner that
// scores in the browser with the same score.mjs and recommend.mjs the daily build uses.

import { score } from './score.mjs';
import { recommend, clock } from './recommend.mjs';

// Set once the what-if Worker is deployed (see worker/README.md); empty hides the "Ask AI" button.
export const WORKER_URL = 'https://venue-ops-brief.kclive.workers.dev';

const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');

export function rowView(e, hasPrices) {
  const p = e.input.price;
  let priceText = 'No price data yet';
  if (hasPrices) {
    priceText = 'not enough history';
    if (p?.lowest && p?.lowestThen) {
      const pct = Math.round((p.lowest / p.lowestThen - 1) * 100);
      priceText = `$${p.lowest} low, ${pct >= 0 ? '▲' : '▼'}${Math.abs(pct)}% 7d`;
    }
  }
  return { label: `${day(e.date)} · ${clock(e.time)} · ${e.title}`, tier: e.result.tier, score: e.result.score, priceText };
}

export const pickVenue = (param, venues) => venues.some((v) => v.slug === param) ? param : venues[0].slug;

export const whatIfInput = (f, levels) => ({
  date: f.date, time: f.time, draw: levels[f.draw], price: null,
  weather: { tempF: Number(f.tempF), precipMm: f.precip === 'yes' ? 2 : 0, windMph: 0 },
  competing: Number(f.competing),
});

// ---- Browser only below ----

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
};

const gauge = (r) => h('span', { class: `gauge tier-${r.tier.toLowerCase()}`, role: 'img', 'aria-label': `${r.tier} demand, ${r.score} out of 100` },
  h('span', { class: 'gauge-fill', style: `width:${r.score}%` }));

const recsList = (recs) => h('dl', { class: 'recs' },
  h('dt', {}, 'Staff'), h('dd', {}, recs.staff.toLocaleString('en-US')),
  h('dt', {}, 'Lots open'), h('dd', {}, recs.lotsOpen ? clock(recs.lotsOpen) : 'set once start time is known'),
  h('dt', {}, 'Gates open'), h('dd', {}, recs.gatesOpen ? clock(recs.gatesOpen) : 'set once start time is known'),
  h('dt', {}, 'Food & beverage'), h('dd', {}, recs.fnbLevel, recs.fnbNotes.map((n) => h('span', { class: 'note' }, n))),
  h('dt', {}, 'Premium areas'), h('dd', {}, recs.premiumOpen ? 'Open' : 'Closed'),
  recs.sources.includes('assumption') && h('p', { class: 'foot' }, 'Staffing, timing and F&B figures are assumptions, not venue data. See the README.'));

const partsTable = (r) => h('table', { class: 'parts' },
  h('caption', {}, 'What drove the score (starts at 50)'),
  h('tbody', {}, r.parts.map((p) => h('tr', {},
    h('th', { scope: 'row' }, p.label),
    h('td', { class: p.points > 0 ? 'up' : p.points < 0 ? 'down' : 'flat' }, `${p.points > 0 ? '+' : ''}${p.points}`),
    h('td', {}, p.detail)))));

async function start() {
  const [data, venues, drawCfg] = await Promise.all(['data/briefs.json', 'venues.json', 'draw.json'].map((u) => fetch(u).then((r) => r.json())));
  let slug = pickVenue(new URLSearchParams(location.search).get('venue'), venues);
  const $ = (id) => document.getElementById(id);

  $('updated').textContent = `Updated ${new Date(data.updated).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} (Central)`;

  function showDetail(e, rowEl) {
    document.querySelectorAll('.show[aria-current]').forEach((x) => x.removeAttribute('aria-current'));
    rowEl?.setAttribute('aria-current', 'true');
    $('detail').replaceChildren(
      h('h2', {}, e.title),
      h('p', { class: 'meta' }, `${day(e.date)} · ${clock(e.time)} · ${e.venue}`, e.url && ' · ', e.url && h('a', { href: e.url }, 'Event page')),
      h('p', { class: 'big' }, gauge(e.result), h('strong', {}, ` ${e.result.tier}`), ` ${e.result.score}/100`),
      h('section', {}, h('h3', {}, 'Brief ', h('span', { class: 'badge' }, e.briefSource === 'ai' ? 'AI-written' : 'Template')), h('p', {}, e.brief)),
      h('section', {}, h('h3', {}, 'Plan'), recsList(e.recs)),
      h('section', {}, partsTable(e.result)));
    $('detail').focus();
  }

  function render() {
    document.querySelectorAll('#venues button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
    const mine = data.events.filter((e) => e.slug === slug);
    $('list').replaceChildren(...(mine.length ? mine.map((e) => {
      const v = rowView(e, data.hasPrices);
      const row = h('li', {}, h('button', { class: 'show', type: 'button' },
        h('span', { class: 'label' }, v.label), gauge(e.result),
        h('span', { class: `tier tier-${v.tier.toLowerCase()}` }, `${v.tier} ${v.score}`), h('span', { class: 'price' }, v.priceText)));
      row.firstChild.addEventListener('click', () => showDetail(e, row.firstChild));
      return row;
    }) : [h('li', { class: 'empty' }, 'No upcoming events listed. Try the what-if planner below.')]));
    $('detail').replaceChildren(h('p', { class: 'hint' }, 'Pick a show to see its plan.'));
    $('wi-venue').value = slug;
  }

  $('venues').append(...venues.map((v) => h('button', { type: 'button', 'data-slug': v.slug, onclick: () => {
    slug = v.slug; history.replaceState(null, '', `?venue=${slug}`); render();
  } }, v.name)));

  const form = $('whatif');
  const wiVenue = () => venues.find((v) => v.slug === form.elements.venue.value);
  $('wi-venue').append(...venues.map((v) => h('option', { value: v.slug }, v.name)));
  form.elements.date.value = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  function whatIf() {
    const input = whatIfInput(Object.fromEntries(new FormData(form)), drawCfg.levels);
    const v = wiVenue();
    const r = score(input, v);
    const recs = recommend(r, v, { time: input.time }, input.weather);
    $('wi-out').replaceChildren(h('p', { class: 'big' }, gauge(r), h('strong', {}, ` ${r.tier}`), ` ${r.score}/100`), recsList(recs), partsTable(r));
    return { input, v };
  }
  form.addEventListener('input', whatIf);
  form.addEventListener('submit', (ev) => ev.preventDefault());
  if (WORKER_URL) {
    const ask = h('button', { type: 'button' }, 'Ask AI for a brief');
    const out = h('p', { class: 'ai', 'aria-live': 'polite' });
    ask.addEventListener('click', async () => {
      const f = Object.fromEntries(new FormData(form));
      out.textContent = 'Writing…';
      try {
        const r = await fetch(WORKER_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          venue: f.venue, date: f.date, time: f.time, draw: f.draw, tempF: Number(f.tempF), precip: f.precip === 'yes', competing: Number(f.competing) }) });
        const j = await r.json();
        out.textContent = r.ok ? `${j.brief} (${j.source === 'ai' ? 'AI-written' : 'Template'})` : j.error;
      } catch { out.textContent = 'Could not reach the brief service. Try again later.'; }
    });
    $('wi-ai').append(ask, out);
  }
  render();
  whatIf();
}

if (typeof document !== 'undefined') start().catch((err) => {
  document.getElementById('list').replaceChildren(document.createTextNode(`Could not load data: ${err.message}`));
});
