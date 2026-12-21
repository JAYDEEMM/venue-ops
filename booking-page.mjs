// The booking page: tours each venue could pitch, from data/booking.json (written daily by booking.mjs).

const fmt = (d, opts) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', ...opts }).replace(/,(?= [A-Z])/, '');
const short = (d) => fmt(d);
const long = (d) => fmt(d, { year: 'numeric' });
const n = (x) => x.toLocaleString('en-US');

export function rowText(row) {
  const route = row.kind === 'gap'
    ? `${row.from.city} ${short(row.from.date)} → ${row.daysOff} day${row.daysOff === 1 ? '' : 's'} off → ${row.to.city} ${short(row.to.date)} · ${row.detourMi < 10 ? 'KC is on the way' : `KC detour +${row.detourMi} mi`}`
    : `Nearby: ${row.regional.map((s) => `${s.city} ${long(s.date)}`).join('; ')} · no KC date`;
  const s = row.sizes;
  const size = !s.length ? 'size unknown' : s.length === 1 ? `plays ${n(s[0])}-seat rooms` : `plays ${n(Math.min(...s))}–${n(Math.max(...s))}-seat rooms`;
  const offers = row.offer.map((o) => ({ text: `${(row.kind === 'gap' ? short : long)(o.date)}${o.status === 'unknown' ? ' (calendar not available, confirm availability)' : ''}`, status: o.status }));
  return { title: row.artist, route, size, offers, note: row.note ?? null };
}

export const pickVenue = (param, venues) => venues.some((v) => v.slug === param) ? param : venues[0].slug;

// ---- Browser only below ----

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
};

async function start() {
  const $ = (id) => document.getElementById(id);
  const venues = await fetch('venues.json').then((r) => r.json());
  const res = await fetch('data/booking.json');
  const data = res.ok ? await res.json() : null;
  let slug = pickVenue(new URLSearchParams(location.search).get('venue'), venues);

  if (data) $('updated').textContent = `Updated ${new Date(data.updated).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} (Central)`;

  function render() {
    document.querySelectorAll('#venues button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
    const v = venues.find((x) => x.slug === slug);
    $('view-h').textContent = v.books === 'stadium' ? 'Stadium tours passing the region with no KC date (next 18 months)' : 'Routing gaps near KC (next 12 months)';
    if (!data) return $('rows').replaceChildren(h('p', { class: 'banner' }, 'Waiting for tour data: add the SEATGEEK_CLIENT_ID secret.'));
    const mine = data.rows.filter((r) => r.slug === slug);
    $('rows').replaceChildren(...[
      data.partial && h('p', { class: 'banner' }, "SeatGeek call limit reached; some tours weren't checked today."),
      h('p', { class: 'meta' }, `${data.excludedKC} tour${data.excludedKC === 1 ? '' : 's'} already playing KC were left out.`),
      ...(mine.length ? mine.map((r) => {
        const t = rowText(r);
        return h('article', { class: 'gap-row' },
          h('h3', {}, r.url ? h('a', { href: r.url }, t.title) : t.title),
          h('p', { class: 'route' }, t.route),
          h('p', { class: 'meta' }, t.size),
          t.offers.length ? h('ul', { class: 'offers', 'aria-label': 'Dates we could offer' }, t.offers.map((o) => h('li', { class: o.status }, o.text))) : h('p', { class: 'meta' }, t.note),
          h('details', {}, h('summary', {}, 'Pitch note ', h('span', { class: 'badge' }, r.pitchSource === 'ai' ? 'AI-written' : 'Template')), h('p', {}, r.pitch)));
      }) : [h('p', { class: 'hint' }, v.books === 'stadium' ? 'No stadium tours passing the region without a KC date right now.' : 'No routing gaps near KC right now.')])].filter(Boolean));
  }

  $('venues').append(...venues.map((v) => h('button', { type: 'button', 'data-slug': v.slug, onclick: () => {
    slug = v.slug; history.replaceState(null, '', `?venue=${slug}`); render();
  } }, v.name)));
  render();
}

if (typeof document !== 'undefined') start().catch((err) => {
  document.getElementById('rows').replaceChildren(document.createTextNode(`Could not load data: ${err.message}`));
});
