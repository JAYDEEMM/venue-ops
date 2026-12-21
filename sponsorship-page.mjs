// The sponsorship page: a season value recap per sample sponsor, with edits kept in this browser to model a renewal offer.
import { sponsorCard, money, count, ratioText, templateNote, ratioReason } from './sponsor-rules.mjs';

// edits = { fee?, perShow: { type: n }, removed: [type], added: [{ type, perShow }] }; the config itself is never changed.
export function applySponsorEdits(sponsor, edits = {}, config) {
  const n = (x) => Math.max(0, x);
  const removed = new Set(edits.removed ?? []), per = edits.perShow ?? {};
  const assets = sponsor.assets.filter((x) => !removed.has(x.type));
  for (const a of edits.added ?? []) {
    if (config.assets[a.type] && !assets.some((x) => x.type === a.type)) assets.push({ type: a.type, perShow: a.perShow });
  }
  return {
    ...sponsor,
    fee: Number.isFinite(edits.fee) ? { ...sponsor.fee, value: n(edits.fee) } : sponsor.fee,
    assets: assets.map((x) => Number.isFinite(per[x.type]) ? { ...x, perShow: n(per[x.type]) } : x),
  };
}

export const pickVenue = (param, venues) => venues.some((v) => v.slug === param) ? param : venues[0].slug;

// ---- Browser only below ----

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
};
const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(`sp:${k}`)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`sp:${k}`, JSON.stringify(v)); } catch { /* storage off: edits last until reload */ } },
  clear: (k) => { try { localStorage.removeItem(`sp:${k}`); } catch { /* nothing saved */ } },
};
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const pct = (x) => `${Math.round(x * 100)}%`;
const TYPES = { nfl: 'NFL games', 'stadium-concert': 'stadium concerts', concert: 'concerts', 'arena-sports': 'arena sports', event: 'other events' };

async function start() {
  const $ = (id) => document.getElementById(id);
  const [venues, config] = await Promise.all(['venues.json', 'sponsors.json'].map((f) => fetch(f).then((r) => r.json())));
  const res = await fetch('data/sponsorship.json');
  const data = res.ok ? await res.json() : null;
  let slug = pickVenue(new URLSearchParams(location.search).get('venue'), venues);
  let focusAfter = null; // CSS selector to focus after render, so keyboard users keep their place

  if (data) $('updated').textContent = `Updated ${new Date(data.updated).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} (Central)`;

  function editForm(sp, applied, key) {
    const present = new Set(applied.assets.map((x) => x.type));
    return h('form', { class: 'row-edit sp-edit', onsubmit: (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const kept = applied.assets.filter((x) => !f.get(`rm:${x.type}`));
      const num = (k) => f.get(k) === '' || f.get(k) === null ? NaN : Number(f.get(k));
      const add = f.get('add') ? [{ type: f.get('add'), perShow: Math.max(0, num('addN') || 1) }] : [];
      store.set(key, {
        fee: num('fee'),
        perShow: Object.fromEntries(kept.map((x) => [x.type, num(`n:${x.type}`)]).filter(([, v]) => Number.isFinite(v))),
        removed: sp.assets.map((x) => x.type).filter((t) => !kept.some((x) => x.type === t)),
        added: [...kept.filter((x) => !sp.assets.some((y) => y.type === x.type)), ...add],
      });
      focusAfter = `[data-card="${sp.id}"] summary`;
      render();
    } },
    h('label', {}, 'Fee $ ', h('input', { type: 'number', name: 'fee', min: '0', step: '1', value: applied.fee.value, 'aria-label': `${sp.name} fee` })),
    ...applied.assets.map((x) => h('span', { class: 'sp-asset' }, `${config.assets[x.type].label}: `,
      h('input', { type: 'number', name: `n:${x.type}`, min: '0', step: '1', value: x.perShow, 'aria-label': `${config.assets[x.type].label} per show` }),
      ' per show ', h('label', {}, h('input', { type: 'checkbox', name: `rm:${x.type}`, 'aria-label': `Remove ${config.assets[x.type].label}` }), ' remove'))),
    h('label', {}, 'Add ', h('select', { name: 'add', 'aria-label': 'Add an asset' }, h('option', { value: '' }, '(none)'),
      ...Object.entries(config.assets).filter(([t]) => !present.has(t)).map(([t, a]) => h('option', { value: t }, a.label)))),
    h('input', { type: 'number', name: 'addN', min: '1', step: '1', value: '1', 'aria-label': 'New asset per show' }),
    h('button', { type: 'submit' }, 'Save'));
  }

  function card(sp, block, venue) {
    const key = `${slug}|${sp.id}`, edits = store.get(key);
    const built = block.sponsors.find((x) => x.id === sp.id);
    // sponsors.json ships fresh each deploy; if today's build skipped sponsorship, a new sponsor has no built card yet
    const fresh = edits || !built;
    const c = fresh ? sponsorCard(applySponsorEdits(sp, edits ?? {}, config), block.shows, config, venue) : built;
    const note = fresh ? templateNote(c, venue.name) : built.note;
    const noteBadge = edits ? 'Template (edited)' : fresh || built.noteSource !== 'ai' ? 'Template' : 'AI-written';
    const part = (t, label) => `${label}: ${t.shows} show${t.shows === 1 ? '' : 's'} · ${count(t.inVenue)} in venue · ${count(t.broadcast)} broadcast · ${money(t.value)}`;
    return h('article', { class: 'card sponsor', 'data-card': sp.id },
      h('h2', {}, c.name, ' ', edits ? h('span', { class: 'badge' }, 'Edited in this browser') : null),
      h('p', { class: 'kpis' },
        h('span', {}, h('strong', {}, money(c.fee)), ' fee (assumed)'),
        h('span', {}, h('strong', {}, money(c.value)), ' media value (delivered + projected)'),
        c.ratio === null
          ? h('span', {}, `No ratio: ${ratioReason(c)}`)
          : h('span', {}, 'Value to fee, per show: ', h('strong', {}, ratioText(c.ratio)), ` (${c.coverage})`)),
      h('p', { class: 'meta' }, part(c.delivered, 'Delivered'), h('br'), part(c.projected, 'Projected')),
      h('table', { class: 'heard sp' },
        h('thead', {}, h('tr', {}, ...['Asset', 'Per show', 'Shows', 'In venue', 'Broadcast', 'Value'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', {}, ...c.assets.map((x) => h('tr', {}, h('td', {}, x.label), h('td', {}, String(x.perShow)), h('td', {}, String(x.shows)),
          h('td', {}, count(x.inVenue)), h('td', {}, x.broadcast ? count(x.broadcast) : '—'), h('td', {}, money(x.value)))))),
      h('p', { class: 'note' }, h('span', { class: 'badge' }, noteBadge), ' ', note),
      h('details', { class: 'no-print' }, h('summary', {}, 'Edit fee and assets'), editForm(sp, applySponsorEdits(sp, edits ?? {}, config), key),
        edits ? h('button', { type: 'button', onclick: () => { store.clear(key); focusAfter = `[data-card="${sp.id}"] summary`; render(); } }, 'Reset') : null));
  }

  function howCounted(block, venue) {
    const missing = block.shows.filter((s) => s.type === 'nfl' && !s.broadcast);
    const fill = config.fill[venue.slug] ?? {};
    return h('details', { class: 'how' }, h('summary', {}, 'How this is counted'),
      h('p', {}, `In-venue impressions = capacity (${venue.capacity.value.toLocaleString('en-US')}) × fill rate × reach × count per show. `,
        'Broadcast impressions = viewers for the game\'s broadcast × count per show, for assets seen on camera. ',
        'Media value = impressions ÷ 1,000 × CPM. Value per show is compared with fee ÷ a typical season, scaled to the share of this season\'s shows the assets fit. Every figure below is an assumption.'),
      h('ul', {},
        ...Object.values(config.assets).map((a) => h('li', {}, h('strong', {}, a.label), `: reach ${pct(a.reach.value)}, CPM $${a.cpm.value}`,
          a.onBroadcast ? `, broadcast CPM $${a.broadcastCpm.value}` : '', `; counts at ${a.appliesTo.map((t) => TYPES[t]).join(', ')}. ${a.reach.note} ${a.cpm.note}`)),
        h('li', {}, h('strong', {}, 'Fill rate'), `: ${Object.entries(fill).map(([t, x]) => `${t} demand ${pct(x.value)}`).join(', ')}. ${Object.values(fill)[0]?.note ?? ''}`),
        ...Object.entries(config.viewers).map(([k, x]) => h('li', {}, h('strong', {}, `Viewers, ${k.replace('-', ' ')}`), `: ${count(x.value)}. ${x.note}`)),
        h('li', {}, h('strong', {}, 'Typical season'), `: ${config.typicalShows[venue.slug].value} shows. ${config.typicalShows[venue.slug].note}`)),
      missing.length ? h('p', {}, `No broadcast data yet for: ${missing.map((s) => `${s.title} (${day(s.date)})`).join('; ')}. Broadcast impressions count as 0 for these games until ESPN lists a network.`) : null);
  }

  function render() {
    document.querySelectorAll('#venues button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
    if (!data) return $('cards').replaceChildren(h('p', { class: 'banner' }, 'Waiting for the first build.'));
    const venue = venues.find((v) => v.slug === slug), block = data.venues[slug];
    if (!block) return $('cards').replaceChildren(h('p', { class: 'hint' }, 'No sponsors at this venue.'));
    const played = block.shows.filter((s) => s.delivered).length;
    $('cards').replaceChildren(
      h('p', { class: 'meta' }, h('span', { class: 'badge' }, 'Sample sponsors'), ` ${venue.name} · ${block.season.label} · ${played} played, ${block.shows.length - played} to come · tracking since ${day(data.trackingSince)}`),
      ...(config.sponsors[slug] ?? []).map((sp) => card(sp, block, venue)),
      howCounted(block, venue));
    if (focusAfter) { const el = document.querySelector(focusAfter); el?.closest('details')?.setAttribute('open', ''); el?.focus(); focusAfter = null; }
  }

  $('venues').append(...venues.map((v) => h('button', { type: 'button', 'data-slug': v.slug, onclick: () => {
    slug = v.slug; history.replaceState(null, '', `?venue=${slug}`); render();
  } }, v.name)));
  render();
}

if (typeof document !== 'undefined') start().catch((err) => {
  document.getElementById('cards').replaceChildren(document.createTextNode(`Could not load data: ${err.message}`));
});
