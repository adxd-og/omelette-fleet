/**
 * omelette-fleet :: test/mod-kitchen-tester.test.mjs
 * Tester's additions for pane-kitchen: sentences of the spec that no other
 * file pins. Public entry points only: reduce, factsOf, layout, svgOf. Ids and
 * times are made up.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf } from '../mods/omelette-fleet/hooks/facts.mjs';
import { layout, plainRows } from '../mods/omelette-fleet/hooks/layout.mjs';
import { initialState, reduce } from '../mods/omelette-fleet/hooks/model.mjs';
import { svgOf } from '../mods/omelette-fleet/hooks/svg.mjs';

const T0 = Date.UTC(2026, 11, 23, 12, 0, 0);
const SEC = 1000;

const run = (...events) => events.reduce(reduce, initialState(T0));
const spawn = (at, agentId, role) => ({ type: 'spawn', at: T0 + at, agentId, role: `omelette-${role}` });
const stop = (at, agentId) => ({ type: 'stop', at: T0 + at, agentId });
const failed = (at, id) => ({ type: 'agents', at: T0 + at, list: [{ id, type: 'omelette-x', status: 'failed' }] });
const tick = (at) => ({ type: 'tick', at: T0 + at });

test('of two failures the newer is the one named, whichever agent came first', () => {
  const both = [spawn(0, 't1', 'tester'), spawn(0, 'c1', 'coder')];
  assert.equal(factsOf(run(...both, failed(SEC, 't1'), failed(2 * SEC, 'c1'), tick(3 * SEC))).phrase, 'Failed: coder');
  assert.equal(factsOf(run(...both, failed(SEC, 'c1'), failed(2 * SEC, 't1'), tick(3 * SEC))).phrase, 'Failed: tester');
});

test('Served goes by the newest report: the newer of two is named, and a failed one on top leaves the good one under it unserved', () => {
  const two = [spawn(0, 't1', 'tester'), spawn(0, 'c1', 'coder'), stop(SEC, 't1'), stop(2 * SEC, 'c1')];
  assert.equal(factsOf(run(...two, tick(3 * SEC))).phrase, 'Served: coder, 0:01 ago');
  // Past the half minute a failure worries: the newest report is still the failed coder's.
  assert.equal(factsOf(run(...two, failed(3 * SEC, 'c1'), tick(40 * SEC))).phrase, 'Stove is off');
});

const unit = (name, order) => ({ id: `unit:${name}`, kind: 'unit', role: name, status: 'idle', since: T0, feed: 'ok', order });
const agent = (id, order, fields) => ({ id, kind: 'agent', role: id, parentId: 'main', status: 'running', since: T0, startedAt: T0, order, ...fields });
const stateOf = (agents) => ({
  now: T0, isOpen: true, usage: {}, history: [],
  nodes: [{ id: 'main', kind: 'orchestrator', role: 'orchestrator', status: 'idle', since: T0, order: 0 }, ...['gemini', 'grok', 'codex', 'mistral'].map((name, i) => unit(name, i + 1)), ...agents],
});
const everyStatus = () => stateOf([
  agent('runs', 5, {}),
  agent('refused', 6, { refusedAt: T0, activity: 'refused' }),
  agent('failed', 7, { status: 'reported', outcome: 'failed' }),
  agent('waits', 8, { status: 'waiting' }),
  agent('done', 9, { status: 'reported' }),
  agent('killed', 10, { status: 'reported', outcome: 'killed' }),
]);

test('each status has its glyph, in both forms and both alphabets, without motion', () => {
  const names = ['runs', 'refused', 'failed', 'waits', 'done', 'killed', 'gemini'];
  for (const [isAscii, glyphs] of [[false, ['▶', '✗', '✗', '◌', '✓', '·', '·']], [true, ['>', 'x', 'x', 'o', 'v', '.', '.']]]) {
    // The counter lists the units with the agents; the kitchen's stove stands them side by side, gemini first.
    for (const columns of [71, 45]) {
      const rows = plainRows(layout(everyStatus(), { columns, rows: 60, isAscii }));
      const drawn = names.map((name) => rows.map((row) => row.match(new RegExp(`^(\\S) ${name}\\b`))?.[1]).find(Boolean));
      assert.deepEqual(drawn, glyphs, `${columns} ascii=${isAscii}:\n${rows.join('\n')}`);
    }
  }
});

test('the desktop\'s marks say the same: refused and failed share one, running, waiting, reported and stopped each have their own', () => {
  const { source } = svgOf(everyStatus());
  // The mark is the shape drawn just before the name; its numbers are its place.
  const markOf = (name) => source.match(new RegExp(`(<(?:circle|path)\\b[^<]*/>)<text[^>]*>${name}</text>`))[1].replace(/(?<=[ "MlLm])-?\d+(\.\d+)?/g, '#');
  const [runs, refused, failedMark, waits, done, killed] = ['runs', 'refused', 'failed', 'waits', 'done', 'killed'].map(markOf);
  assert.equal(failedMark, refused);
  assert.equal(new Set([runs, refused, waits, done, killed]).size, 5, [runs, refused, waits, done, killed].join('\n'));
});

test('the kitchen is drawn only where a waiting agent stands unfolded too, its notes with it', () => {
  const state = stateOf([
    agent('waits', 5, { status: 'waiting', pinned: { from: 'haiku', to: 'opus' }, effortFlag: { effort: 'max', expected: 'high' } }),
    ...Array.from({ length: 5 }, (_, i) => agent(`done${i}`, 6 + i, { status: 'reported' })),
  ]);
  const draw = (rows) => plainRows(layout(state, { columns: 71, rows }));
  // 9 for the picture, 2 for the orders' title and blank, 3 for the waiting agent, 1 for the rest, 4 for a cold stove.
  const kitchen = draw(19);
  assert.ok(kitchen.some((row) => row.startsWith('stove')), kitchen.join('\n'));
  for (const text of ['◌ waits', 'pinned haiku → opus', '! effort max', '… +5 more']) assert.ok(kitchen.some((row) => row.includes(text)), `${text}:\n${kitchen.join('\n')}`);
  assert.ok(!draw(18).some((row) => row.startsWith('stove')), 'one row short: the counter');
});

test('a cook asleep goes on where the last redraw was: while a unit\'s idle time counts, the snore is not started over', () => {
  // Another session used gemini half a minute ago; this one has ordered nothing.
  const state = run({ type: 'feed', at: T0, snapshots: [{ unit: 'gemini', active: [], lastEndedAt: T0 - 30 * SEC }] }, tick(0));
  assert.equal(factsOf(state).mood, 'asleep');
  const at = (now) => svgOf({ ...state, now }, { animate: true }).source;
  const [first, second] = [at(T0), at(T0 + SEC)];
  if (first === second) return;
  const animations = [...second.matchAll(/animation:[\w-]+ (\d+)ms [\w-]+(?: -(\d+)ms)? infinite/g)];
  assert.ok(animations.length > 0);
  for (const [text, period, delay] of animations) assert.equal(Number(delay), (T0 + SEC) % Number(period), `the source changed with the tick (idle 0:30 to 0:31) and ${text} begins anew`);
});

test('a start older than the longest window begins the bar at the axis\'s start: nothing of it is drawn over the row\'s own words', () => {
  const state = stateOf([agent('old', 5, { startedAt: T0 - 5 * 60 * 60 * SEC })]);
  // floor(92 × 0.36) = 33 cells of bar, from column 59 on.
  const rows = plainRows(layout(state, { columns: 92, rows: 40 }));
  const row = rows.find((text) => text.startsWith('▶ old '));
  assert.match(row.slice(0, 59), /^▶ old +thinking +0:00 +$/, row);
  assert.equal(row.slice(59), '━'.repeat(33), row);
});

test('the desktop\'s orchestrator keeps its model and effort whole beside a long activity, which is what a cut takes', () => {
  const state = stateOf([]);
  Object.assign(state.nodes[0], { status: 'running', model: 'claude-sonnet-5-6', effort: 'medium', activity: 'Edit mod-layout-tester.test.mjs' });
  const { source } = svgOf(state);
  assert.match(source, />sonnet-5-6 · medium<\/text>/);
  assert.match(source, />Edit mod-layout[^<]*…<\/text>/);
  // A model of any length leaves the activity its place.
  Object.assign(state.nodes[0], { model: 'x'.repeat(200), activity: 'code_review' });
  assert.match(svgOf(state).source, />code_review<\/text>/);
});
