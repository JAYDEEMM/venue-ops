// The run-of-show page: a printable show-day sheet per show, built from the plan, with edits kept in this browser.
import { clock } from './recommend.mjs';
import { DEPARTMENTS, placed, sortRows } from './ros-rules.mjs';

// Clock time to minutes from the start, choosing the reading within 12 hours (00:30 after a 22:00 start is +150).
export function relFromTime(time, start) {
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const d = ((m(time) - m(start)) % 1440 + 1440) % 1440;
  return d > 720 ? d - 1440 : d;
}

// edits = { changed: { key: { rel?, cue?, note? } }, deleted: [key], added: [{ key, rel, cue, owner, note? }] }
export function applyEdits(rows, edits = {}, start) {
  const keys = new Set(rows.map((r) => r.key));
  const changed = edits.changed ?? {}, deleted = new Set(edits.deleted ?? []);
  const dropped = Object.keys(changed).filter((k) => !keys.has(k)).length + [...deleted].filter((k) => !keys.has(k)).length;
  const event = { time: start };
  const out = rows.filter((r) => !deleted.has(r.key)).map((r) => {
    const c = changed[r.key];
    if (!c) return r;
    const rel = !r.locked && Number.isFinite(c.rel) ? c.rel : r.rel; // plan times stay the planner's
    return placed({ ...r, rel, cue: c.cue ?? r.cue, note: c.note ?? r.note, edited: true }, event);
  });
  for (const a of edits.added ?? []) out.push(placed({ key: a.key, rel: a.rel, cue: a.cue, owner: a.owner, note: a.note ?? null,
    source: 'user', reason: null, locked: false, script: null, edited: true }, event));
  return { rows: sortRows(out), dropped };
}

// Past midnight a printed "12:45 AM" reads as morning, so say it is the next day.
export const timeLabel = (row, start) => !row.time ? row.offset
  : `${clock(row.time)}${start && row.rel > 0 && row.time < start ? ' (+1 day)' : ''}`;
export const forDepartment = (rows, dept) => dept === 'All' ? rows : rows.filter((r) => r.owner === dept);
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
  get: (k) => { try { return JSON.parse(localStorage.getItem(`ros:${k}`)) ?? {}; } catch { return {}; } },
  set: (k, v) => { try { localStorage.setItem(`ros:${k}`, JSON.stringify(v)); } catch { /* storage off: edits last until reload */ } },
  clear: (k) => { try { localStorage.removeItem(`ros:${k}`); } catch { /* nothing saved */ } },
};
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

async function start() {
  const $ = (id) => document.getElementById(id);
  const venues = await fetch('venues.json').then((r) => r.json());
  const res = await fetch('data/runofshow.json');
  const data = res.ok ? await res.json() : null;
  const params = new URLSearchParams(location.search);
  let slug = pickVenue(params.get('venue'), venues), showId = params.get('show'), dept = 'All', editing = null;
  let focusAfter = null; // CSS selector to focus after render, so keyboard users keep their place

  if (data) $('updated').textContent = `Updated ${new Date(data.updated).toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' })} (Central)`;

  const save = (show, edits) => { store.set(show.key, edits); render(); };

  function editForm(show, row, edits) {
    const tba = !show.time;
    const time = row.locked ? null : tba
      ? h('input', { type: 'number', name: 'rel', value: row.rel, step: '5', 'aria-label': 'Minutes from start' })
      : h('input', { type: 'time', name: 'time', value: row.time, 'aria-label': 'Time' });
    return h('form', { class: 'row-edit', onsubmit: (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target), c = { cue: f.get('cue').trim() || row.cue, note: f.get('note').trim() || null };
      if (f.has('rel') && f.get('rel') !== '') c.rel = Number(f.get('rel')); // empty means unchanged, not "at start"
      if (f.get('time')) c.rel = relFromTime(f.get('time'), show.time);
      editing = null; focusAfter = `[data-edit="${row.key}"]`;
      save(show, { ...edits, changed: { ...edits.changed, [row.key]: c } });
    } }, row.locked ? h('span', { class: 'meta' }, `${timeLabel(row)} (set by the plan)`) : time,
      h('input', { name: 'cue', value: row.cue, 'aria-label': 'Cue' }),
      h('input', { name: 'note', value: row.note ?? '', placeholder: 'Note', 'aria-label': 'Note' }),
      h('button', { type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => { editing = null; focusAfter = `[data-edit="${row.key}"]`; render(); } }, 'Cancel'));
  }

  function table(show, rows, edits) {
    return h('table', { class: 'heard ros' },
      h('thead', {}, h('tr', {}, ['Time', 'Cue', 'Owner', 'Note', ''].map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', {}, rows.map((r) => editing === r.key
        ? h('tr', {}, h('td', { colspan: '5' }, editForm(show, r, edits)))
        : h('tr', { class: r.edited ? 'edited' : null },
          h('td', { class: 'time' }, timeLabel(r, show.time), r.locked ? h('span', { class: 'lock', title: 'Set by the plan' }, ' •') : null),
          h('td', {}, r.cue, r.script && show.scripts[r.script]
            ? [h('details', {}, h('summary', {}, 'PA script ', h('span', { class: 'badge' }, show.scriptSource === 'ai' ? 'AI-written' : 'Template')), h('p', {}, show.scripts[r.script])),
              h('p', { class: 'print-only script' }, `Script: ${show.scripts[r.script]}`)] : null),
          h('td', {}, r.owner),
          h('td', { class: 'meta' }, [r.note, r.reason, r.source === 'plan' ? 'from plan' : null, r.edited ? 'edited' : null].filter(Boolean).join(' · ')),
          h('td', { class: 'no-print' },
            h('button', { type: 'button', 'data-edit': r.key, 'aria-label': `Edit ${r.cue}`, onclick: () => { editing = r.key; focusAfter = '.ros .row-edit input'; render(); } }, 'Edit'),
            r.locked ? null : h('button', { type: 'button', 'aria-label': `Delete ${r.cue}`, onclick: () => { focusAfter = '.tabs [aria-pressed="true"]'; save(show, { ...edits, deleted: [...(edits.deleted ?? []), r.key] }); } }, 'Delete'))))));
  }

  function addForm(show, edits) {
    return h('form', { class: 'row-edit add-cue no-print', onsubmit: (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target), cue = f.get('cue').trim();
      if (!cue) return;
      if (!show.time && f.get('rel') === '') return;
      const rel = show.time ? relFromTime(f.get('time') || show.time, show.time) : Number(f.get('rel'));
      focusAfter = '.add-cue input[name=cue]';
      const added = edits.added ?? [];
      const n = Math.max(0, ...added.map((a) => Number(a.key.split('-')[1]) || 0)) + 1;
      save(show, { ...edits, added: [...added, { key: `added-${n}`, rel, cue, owner: f.get('owner') }] });
    } }, h('strong', {}, 'Add cue '),
      show.time ? h('input', { type: 'time', name: 'time', 'aria-label': 'Time', required: true })
        : h('input', { type: 'number', name: 'rel', step: '5', placeholder: 'min from start', 'aria-label': 'Minutes from start', required: true }),
      h('input', { name: 'cue', placeholder: 'Cue', 'aria-label': 'Cue', required: true }),
      h('select', { name: 'owner', 'aria-label': 'Owner' }, DEPARTMENTS.map((d) => h('option', {}, d))),
      h('button', { type: 'submit' }, 'Add'));
  }

  function render() {
    document.querySelectorAll('#venues button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
    if (!data) return $('rows').replaceChildren(h('p', { class: 'banner' }, 'Waiting for the first build.'));
    const mine = data.shows.filter((s) => s.slug === slug);
    if (!mine.length) return $('rows').replaceChildren(h('p', { class: 'hint' }, 'No upcoming shows at this venue.'));
    const show = mine.find((s) => s.id === showId) ?? mine[0];
    showId = show.id;
    const edits = store.get(show.key);
    const { rows, dropped } = applyEdits(show.rows, edits, show.time);
    if (dropped) { // tell once, then forget edits that no longer match the plan
      const keys = new Set(show.rows.map((r) => r.key));
      store.set(show.key, { ...edits, changed: Object.fromEntries(Object.entries(edits.changed ?? {}).filter(([k]) => keys.has(k))), deleted: (edits.deleted ?? []).filter((k) => keys.has(k)) });
    }
    const hasEdits = Object.keys(edits.changed ?? {}).length || (edits.deleted ?? []).length || (edits.added ?? []).length;
    const picker = h('select', { 'aria-label': 'Show', onchange: (ev) => { showId = ev.target.value; editing = null; history.replaceState(null, '', `?venue=${slug}&show=${encodeURIComponent(showId)}`); render(); } },
      mine.map((s) => h('option', { value: s.id, selected: s.id === show.id }, `${day(s.date)} · ${clock(s.time)} · ${s.title}`)));
    const tabs = h('div', { class: 'tabs no-print', role: 'group', 'aria-label': 'Department' }, ['All', ...DEPARTMENTS].map((d) =>
      h('button', { type: 'button', 'aria-pressed': String(d === dept), onclick: () => { dept = d; focusAfter = '.tabs [aria-pressed="true"]'; render(); } }, d === 'All' ? 'All departments' : d)));
    const sheet = dept === 'All'
      ? [h('div', { class: 'screen-only' }, table(show, rows, edits)),
        ...DEPARTMENTS.map((d) => h('section', { class: 'print-only dept-page' }, h('h3', {}, d), table(show, forDepartment(rows, d), edits)))]
      : [table(show, forDepartment(rows, dept), edits)];
    $('rows').replaceChildren(...[
      h('div', { class: 'no-print controls' }, picker, ' ', h('button', { type: 'button', onclick: () => window.print() }, 'Print')),
      h('h3', { class: 'sheet-title' }, `Run of show · ${show.title} · ${day(show.date)} · ${show.time ? `starts ${clock(show.time)}` : 'start time TBA'}`),
      h('p', { class: 'print-only meta' }, "Times marked • come from the show's plan. Other times are typical estimates; confirm before the show."),
      !show.time && h('p', { class: 'banner' }, 'Start time not set: times are shown as offsets from the start.'),
      dropped && h('p', { class: 'banner' }, `${dropped} of your edits no longer match the plan and were removed.`),
      tabs, ...sheet, addForm(show, edits),
      h('p', { class: 'meta no-print' }, hasEdits ? 'Edited in this browser · ' : 'No edits · times marked • are set by the plan · ',
        hasEdits ? h('button', { type: 'button', onclick: () => { store.clear(show.key); focusAfter = '.tabs [aria-pressed="true"]'; render(); } }, 'Reset to plan') : null),
    ].filter(Boolean));
    if (focusAfter) { document.querySelector(focusAfter)?.focus(); focusAfter = null; }
  }

  $('venues').append(...venues.map((v) => h('button', { type: 'button', 'data-slug': v.slug, onclick: () => {
    slug = v.slug; showId = null; editing = null; history.replaceState(null, '', `?venue=${slug}`); render();
  } }, v.name)));
  render();
}

if (typeof document !== 'undefined') start().catch((err) => {
  document.getElementById('rows').replaceChildren(document.createTextNode(`Could not load data: ${err.message}`));
});
