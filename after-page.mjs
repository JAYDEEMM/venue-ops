// The after-show page: what fans said about how each recent show ran, next to that morning's plan.

const NAMES = { reddit: 'Reddit', bluesky: 'Bluesky' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

export function showText(show, connected = { reddit: true, bluesky: true }) {
  const { bluesky } = show.bySource;
  const on = ['reddit', 'bluesky'].filter((s) => connected[s]), off = ['reddit', 'bluesky'].filter((s) => !connected[s]);
  return {
    title: show.title,
    meta: `${day(show.date)} · ${plural(show.total, 'post')} about the venue · ${plural(show.complaints, 'complaint')}`,
    rows: show.topics.map(({ topic, posts, complaints, planned }) => ({ topic, posts, complaints, planned })),
    sources: [on.map((s) => `${show.bySource[s]} ${NAMES[s]}`).join(', ') + (connected.bluesky && bluesky ? ' (Bluesky posts are counted, not linked)' : ''),
      ...off.map((s) => `${NAMES[s]} not connected`)].filter(Boolean).join(' · '),
    labels: show.labels === 'ai' ? 'Labels: AI-written' : 'Labels: keyword fallback',
    missing: show.missing?.length ? `${show.missing.map((m) => NAMES[m] ?? m).join(' and ')} unavailable this run` : null,
  };
}

export const pickVenue = (param, venues) => venues.some((v) => v.slug === param) ? param : venues[0].slug;

// ---- Browser only below ----

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
};

function showCard(show, connected) {
  const t = showText(show, connected);
  return h('article', { class: 'gap-row' },
    h('h3', {}, show.url ? h('a', { href: show.url }, t.title) : t.title),
    h('p', { class: 'meta' }, t.meta),
    t.missing && h('p', { class: 'banner' }, t.missing),
    t.rows.length ? h('table', { class: 'heard' },
      h('thead', {}, h('tr', {}, ['Topic', 'Posts', 'Complaints', 'Planned'].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, t.rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.topic), h('td', {}, String(r.posts)), h('td', {}, String(r.complaints)), h('td', {}, r.planned))))) : null,
    h('p', {}, show.summary, ' ', h('span', { class: 'badge' }, show.summarySource === 'ai' ? 'AI-written' : 'Template')),
    h('p', { class: 'meta' }, `${t.sources} · ${t.labels}`),
    show.links.length ? h('details', {}, h('summary', {}, `Posts (${show.links.length})`),
      h('ul', {}, show.links.map((l) => h('li', {}, h('a', { href: l.url, rel: 'nofollow noopener' }, `${l.topic} · ${l.tone}`))))) : null);
}

async function start() {
  const $ = (id) => document.getElementById(id);
  const venues = await fetch('venues.json').then((r) => r.json());
  const res = await fetch('data/after.json');
  const data = res.ok ? await res.json() : null;
  let slug = pickVenue(new URLSearchParams(location.search).get('venue'), venues);

  if (data) $('updated').textContent = `Updated ${new Date(data.updated).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} (Central)`;

  function render() {
    document.querySelectorAll('#venues button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
    if (!data) return $('rows').replaceChildren(h('p', { class: 'banner' }, 'Waiting for fan posts: add the Bluesky or Reddit secrets.'));
    const mine = data.shows.filter((s) => s.slug === slug);
    $('rows').replaceChildren(...(mine.length ? mine.map((s) => showCard(s, data.sources)) : [h('p', { class: 'hint' }, 'No shows in the last 30 days yet.')]));
  }

  $('venues').append(...venues.map((v) => h('button', { type: 'button', 'data-slug': v.slug, onclick: () => {
    slug = v.slug; history.replaceState(null, '', `?venue=${slug}`); render();
  } }, v.name)));
  render();
}

if (typeof document !== 'undefined') start().catch((err) => {
  document.getElementById('rows').replaceChildren(document.createTextNode(`Could not load data: ${err.message}`));
});
