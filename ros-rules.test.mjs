import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEPARTMENTS, eventType, addMinutes, rowsFor, sortRows, changeover, changeoverNeeded, handover, showKey } from './ros-rules.mjs';
import { recommend } from './recommend.mjs';

const config = JSON.parse(readFileSync(new URL('./run-of-show.json', import.meta.url)));
const venues = JSON.parse(readFileSync(new URL('./venues.json', import.meta.url)));
const venue = (slug) => venues.find((v) => v.slug === slug);
const ev = (slug, title, time, id = 'x', date = '2026-12-29') => ({ id, slug, title, date, time });
const plan = (e, tier = 'Normal', weather = { tempF: 60, precipMm: 0 }) => {
  const result = { tier, score: 50 };
  return { e, result, recs: recommend(result, venue(e.slug), e, weather) };
};
const rows = (e, tier, weather) => { const p = plan(e, tier, weather); return rowsFor(p.e, p.recs, p.result, config, venue(e.slug)); };

test('eventType sorts shows into templates', () => {
  assert.equal(eventType(ev('arrowhead', 'New England Patriots at Kansas City Chiefs', '19:15', 'espn-401873139'), config), 'nfl');
  assert.equal(eventType(ev('arrowhead', 'Sample Stadium Tour', '19:00', 'kcl-1'), config), 'stadium-concert');
  assert.equal(eventType(ev('tmobile', "2027 Big 12 Women's Basketball Championship - Session 1", '11:00'), config), 'arena-sports');
  assert.equal(eventType(ev('tmobile', 'WIN for KC - Women’s Sports Awards', '11:30'), config), 'event');
  assert.equal(eventType(ev('tmobile', 'Phoebe Bridgers', '19:30'), config), 'concert');
});

test('rowsFor copies plan times exactly and locks them', () => {
  const p = plan(ev('arrowhead', 'New England Patriots at Kansas City Chiefs', '19:15', 'espn-1'));
  const r = rowsFor(p.e, p.recs, p.result, config, venue('arrowhead'));
  const at = (key) => r.find((x) => x.key === key);
  assert.equal(at('lots').time, p.recs.lotsOpen);
  assert.equal(at('gates').time, p.recs.gatesOpen);
  assert.equal(at('start').time, '19:15');
  assert.ok(['lots', 'gates', 'start'].every((k) => at(k).locked && at(k).source === 'plan'));
  assert.ok(r.filter((x) => !['lots', 'gates', 'start'].includes(x.key)).every((x) => !x.locked));
});

test('rowsFor covers every department for every type', () => {
  const samples = { nfl: ev('arrowhead', 'A at Kansas City Chiefs', '15:25', 'espn-2'), 'stadium-concert': ev('arrowhead', 'Big Tour', '19:00', 'k-1'),
    concert: ev('tmobile', 'Phoebe Bridgers', '19:30'), 'arena-sports': ev('tmobile', 'LOVB All-Star Match', '17:00'), event: ev('tmobile', 'Some Awards Gala', '18:00') };
  for (const [type, e] of Object.entries(samples)) {
    assert.equal(eventType(e, config), type);
    const owners = new Set(rows(e).map((x) => x.owner));
    assert.deepEqual(DEPARTMENTS.filter((d) => !owners.has(d)), [], type);
    assert.ok(config.types[type].length >= 8, type);
  }
});

test('rowsFor adds plan-driven cues with reasons', () => {
  const e = ev('tmobile', 'Phoebe Bridgers', '19:30');
  const p = plan(e, 'High', { tempF: 30, precipMm: 0 });
  const r = rowsFor(e, { ...p.recs, premiumOpen: false }, p.result, config, venue('tmobile'));
  const added = r.filter((x) => x.source === 'plan-added');
  assert.deepEqual(added.map((x) => x.owner).sort(), ['Concessions', 'Guest services', 'Parking']);
  assert.ok(added.every((x) => x.reason));
  const drinks = added.find((x) => x.owner === 'Concessions');
  assert.equal(drinks.time, r.find((x) => x.key === 'break').time);
  assert.ok(r.some((x) => x.script === 'weather'));
});

test('rowsFor without a start time shows offsets, never clock times', () => {
  const r = rows(ev('arrowhead', 'Las Vegas Raiders at Kansas City Chiefs', null, 'espn-3'));
  assert.ok(r.length >= 8);
  for (const x of r) {
    assert.equal(x.time, null);
    assert.match(x.offset, /^start [−+] \d+ min$|^at start$/);
  }
  assert.equal(r.find((x) => x.key === 'lots').offset, 'start − 240 min');
});

test('addMinutes wraps past midnight and sortRows keeps late egress last', () => {
  assert.equal(addMinutes('23:50', 25), '00:15');
  assert.equal(addMinutes('07:00', -30), '06:30');
  const r = rows(ev('tmobile', 'Late Show', '22:30'));
  const last = r[r.length - 1];
  assert.match(last.time, /^0\d:/);
  assert.deepEqual(sortRows([...r].reverse()).map((x) => x.key), r.map((x) => x.key));
});

test('changeover adds re-sweep only when lots open during the earlier show', () => {
  const first = plan(ev('tmobile', 'Trans-Siberian Orchestra', '15:00'));
  const second = plan(ev('tmobile', 'Trans-Siberian Orchestra', '19:30'));
  const secondRows = rowsFor(second.e, second.recs, second.result, config, venue('tmobile'));
  const out = changeover({ event: first.e }, { event: second.e, recs: second.recs }, secondRows, config);
  assert.equal(out.find((x) => x.key === 'lots').cue, 'Lots stay open from the earlier show');
  assert.equal(out.find((x) => x.key === 'lots').time, second.recs.lotsOpen);
  assert.ok(out.some((x) => x.cue === 'Clear and re-sweep' && x.owner === 'Gates and security'));
  assert.ok(out.some((x) => x.cue === 'Doors reopen' && x.time === second.recs.gatesOpen));

  const morning = plan(ev('tmobile', 'Morning Session', '09:00'));
  const evening = plan(ev('tmobile', 'Phoebe Bridgers', '19:30'));
  const eveningRows = rowsFor(evening.e, evening.recs, evening.result, config, venue('tmobile'));
  assert.deepEqual(changeover({ event: morning.e }, { event: evening.e, recs: evening.recs }, eveningRows, config), eveningRows);
});

test('showKey numbers same-title shows on one day', () => {
  const a = ev('tmobile', 'Trans-Siberian Orchestra', '15:00', 'tmc-1'), b = ev('tmobile', 'Trans-Siberian Orchestra', '19:30', 'tmc-2');
  assert.equal(showKey(b, [b, a]), 'tmobile|2026-12-29|Trans-Siberian Orchestra|2');
  assert.equal(showKey(a, [b, a]), 'tmobile|2026-12-29|Trans-Siberian Orchestra|1');
});

test('every template number is marked as an assumption', () => {
  for (const d of Object.values(config.durations)) assert.equal(d.source, 'assumption');
  assert.equal(config.offsetsSource, 'assumption');
});

test('a two-show day gives both sheets matching orders', () => {
  const first = plan(ev('tmobile', 'Trans-Siberian Orchestra', '15:00'));
  const second = plan(ev('tmobile', 'Trans-Siberian Orchestra', '19:30'));
  assert.equal(changeoverNeeded({ event: first.e }, { event: second.e, recs: second.recs }, config), true);
  const firstRows = handover(rowsFor(first.e, first.recs, first.result, config, venue('tmobile')));
  const secondRows = changeover({ event: first.e }, { event: second.e, recs: second.recs }, rowsFor(second.e, second.recs, second.result, config, venue('tmobile')), config);
  const close = firstRows.find((x) => x.key === 'close');
  assert.equal(close.cue, 'Clear and re-sweep for the next show');
  assert.equal(close.time, secondRows.find((x) => x.key === 'changeover-sweep').time);
  assert.ok(!secondRows.some((x) => x.key === 'parking-staff'));
});
