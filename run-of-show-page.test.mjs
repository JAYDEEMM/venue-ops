import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, timeLabel, forDepartment, relFromTime } from './run-of-show-page.mjs';

const row = (key, rel, owner = 'Parking', locked = false, source = 'template') =>
  ({ key, rel, time: null, offset: null, cue: key, owner, source, reason: null, locked, script: null });
const place = (rows, start) => rows.map((r) => ({ ...r, time: start ? `${String(Math.floor(((19 * 60 + r.rel) % 1440 + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((19 * 60 + r.rel) % 60 + 60) % 60).padStart(2, '0')}` : null }));
const base = place([row('lots', -120, 'Parking', true, 'plan'), row('briefing', -90, 'Guest services'), row('start', 0, 'Production and PA', true, 'plan'), row('egress', 180)], '19:00');

test('applyEdits changes text and unlocked times and marks rows edited', () => {
  const { rows, dropped } = applyEdits(base, { changed: { briefing: { rel: -100, cue: 'Briefing in the club level', note: 'bring radios' } } }, '19:00');
  const b = rows.find((r) => r.key === 'briefing');
  assert.deepEqual([b.time, b.cue, b.note, b.edited], ['17:20', 'Briefing in the club level', 'bring radios', true]);
  assert.equal(dropped, 0);
});

test('applyEdits never changes a locked time', () => {
  const { rows } = applyEdits(base, { changed: { lots: { rel: -30, note: 'lot C first' } } }, '19:00');
  const l = rows.find((r) => r.key === 'lots');
  assert.equal(l.time, '17:00');
  assert.equal(l.note, 'lot C first');
});

test('applyEdits drops and counts edits to rows that no longer exist', () => {
  const { rows, dropped } = applyEdits(base, { changed: { 'plan-overflow': { cue: 'x' } }, deleted: ['plan-premium', 'egress'] }, '19:00');
  assert.equal(dropped, 2);
  assert.ok(!rows.some((r) => r.key === 'egress'));
});

test('applyEdits adds and deletes rows and keeps time order', () => {
  const { rows } = applyEdits(base, { deleted: ['briefing'], added: [{ key: 'added-1', rel: -60, cue: 'Sponsor check-in', owner: 'Guest services' }] }, '19:00');
  assert.deepEqual(rows.map((r) => r.key), ['lots', 'added-1', 'start', 'egress']);
  const a = rows.find((r) => r.key === 'added-1');
  assert.deepEqual([a.time, a.source, a.edited, a.locked], ['18:00', 'user', true, false]);
});

test('applyEdits on a show with no start time keeps offsets', () => {
  const { rows } = applyEdits(place(base, null), { added: [{ key: 'added-1', rel: -45, cue: 'Walkthrough', owner: 'Parking' }] }, null);
  assert.equal(rows.find((r) => r.key === 'added-1').offset, 'start − 45 min');
});

test('relFromTime turns a clock time into minutes from the start, across midnight', () => {
  assert.equal(relFromTime('17:20', '19:00'), -100);
  assert.equal(relFromTime('00:30', '22:00'), 150);
  assert.equal(relFromTime('08:00', '11:00'), -180);
});

test('timeLabel shows clock time or the offset', () => {
  assert.equal(timeLabel({ time: '17:45', offset: null }), '5:45 PM');
  assert.equal(timeLabel({ time: null, offset: 'start − 90 min' }), 'start − 90 min');
});

test('forDepartment filters by owner and All keeps every row', () => {
  assert.deepEqual(forDepartment(base, 'Parking').map((r) => r.key), ['lots', 'egress']);
  assert.equal(forDepartment(base, 'All').length, 4);
});

test('timeLabel marks cues after midnight as the next day', () => {
  assert.equal(timeLabel({ time: '00:45', offset: null, rel: 225 }, '21:00'), '12:45 AM (+1 day)');
  assert.equal(timeLabel({ time: '23:30', offset: null, rel: 150 }, '21:00'), '11:30 PM');
  assert.equal(timeLabel({ time: '06:30', offset: null, rel: -270 }, '11:00'), '6:30 AM');
});
