/**
 * The neighbours of the kitchen review's fixes (2026-12-25) that the fix
 * round's own rows leave open, through the reducer: two calls of this session
 * on one unit, a feed entry that went away, a list read too late for the run it
 * names, and two reports standing in the history.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAIN, initialState, reduce } from '../mods/omelette-fleet/hooks/model.mjs';

const T0 = Date.UTC(2026, 11, 25, 12, 0, 0);
const SEC = 1000;
const GROK = 'mcp__orion-grok__grok_code_review';

const run = (state, ...events) => events.reduce(reduce, state);
const node = (state, id) => state.nodes.find((n) => n.id === id);
const spawn = (at, agentId) => ({ type: 'spawn', at, agentId, role: 'omelette-coder' });
const stop = (at, agentId) => ({ type: 'stop', at, agentId });
const step = (at, agentId) => ({ type: 'step', at, agentId, model: 'm', effort: 'high' });
const listed = (at, askedAt, agentId, status) => ({ type: 'agents', at, askedAt, list: [{ id: agentId, type: 'omelette-coder', status }] });
const call = (at, callId) => ({ type: 'call', at, agentId: MAIN, callId, tool: GROK });
const feed = (at, ...active) => ({ type: 'feed', at, readAt: at, snapshots: [{ unit: 'grok', pid: 1, active, updatedAt: at }] });
const entry = (startedAt, model) => ({ id: model, tool: 'grok_code_review', model, effort: 'high', startedAt });
const shown = (state) => { const u = node(state, 'unit:grok'); return [u.since - T0, u.model, u.effort]; };

test('feed: with two calls of this session on one unit, the newer is matched against its own start, not the older one\'s', () => {
  const s = run(initialState(T0), call(T0, 'old'), call(T0 + 60 * SEC, 'new'), feed(T0 + 61 * SEC, entry(T0 + SEC, 'older-call')));
  assert.deepEqual(shown(s), [60 * SEC, undefined, undefined]);
});

test('feed: once no entry is left for this session\'s call, the unit is back to the call\'s own start and shows no model', () => {
  const matched = run(initialState(T0), call(T0, 'c1'), feed(T0 + SEC, entry(T0 + 500, 'own')));
  assert.deepEqual(shown(matched), [500, 'own', 'high']);
  assert.deepEqual(shown(reduce(matched, feed(T0 + 3 * SEC))), [0, undefined, undefined]);
});

test('agents: a list read too late says nothing of the later run\'s report, its failure being the earlier one\'s', () => {
  // Run 1 failed; the list that says so was asked for before run 2 ran and stopped.
  const s = run(initialState(T0), spawn(T0, 'a1'), stop(T0 + SEC, 'a1'), step(T0 + 3 * SEC, 'a1'), stop(T0 + 4 * SEC, 'a1'), listed(T0 + 5 * SEC, T0 + 2 * SEC, 'a1', 'failed'));
  assert.equal(node(s, 'a1').outcome, undefined);
  assert.equal(s.history.at(-1).outcome, undefined);
});

test('agents: the failure the list says lands on that agent\'s report when another agent reported after it', () => {
  const s = run(initialState(T0), spawn(T0, 'a1'), spawn(T0, 'a2'), stop(T0 + SEC, 'a1'), stop(T0 + 2 * SEC, 'a2'), listed(T0 + 3 * SEC, T0 + 3 * SEC, 'a1', 'failed'));
  assert.deepEqual(s.history.filter((l) => l.label === 'report').map((l) => [l.from, l.outcome]), [['a1', 'failed'], ['a2', undefined]]);
});

test('turn-end: an aborted turn of an agent that is not a workflow\'s ends nothing; its end is its stop', () => {
  const s = run(initialState(T0), spawn(T0, 'a1'));
  assert.equal(reduce(s, { type: 'turn-end', at: T0 + SEC, agentId: 'a1', isAborted: true }), s);
});
