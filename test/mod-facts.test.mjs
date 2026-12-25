/**
 * omelette-fleet :: test/mod-facts.test.mjs
 * The fleet model in the pane's words (pane-kitchen, Task 1):
 * mods/omelette-fleet/hooks/facts.mjs — the cook's mood and its phrase, an
 * actor's row and its notes, the history's words, and which actors a list too
 * long for its place leaves out. Ids and times are made up.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf, fold } from '../mods/omelette-fleet/hooks/facts.mjs';
import { MAIN, initialState, reduce } from '../mods/omelette-fleet/hooks/model.mjs';

const T0 = Date.UTC(2026, 11, 23, 12, 0, 0);
const SEC = 1000;
const MIN = 60 * SEC;
const OPUS = 'claude-opus-5-6';

const run = (...events) => events.reduce(reduce, initialState(T0));
const spawn = (at, agentId, role, extra = {}) => ({ type: 'spawn', at: T0 + at, agentId, role: `omelette-${role}`, ...extra });
const listed = (at, id, status) => ({ type: 'agents', at: T0 + at, list: [{ id, type: 'omelette-tester', status }] });
const stop = (at, agentId, touched) => ({ type: 'stop', at: T0 + at, agentId, touched });
const call = (at, agentId, callId, tool, subject) => ({ type: 'call', at: T0 + at, agentId, callId, tool, subject });
const refused = (at, agentId) => ({ type: 'refused', at: T0 + at, agentId, by: 'mod' });
const turn = (at, isRunning) => ({ type: 'main-turn', at: T0 + at, isRunning });
const tick = (at) => ({ type: 'tick', at: T0 + at });
const GROK = 'mcp__orion-grok__grok_code_review';

const moodOf = (...events) => {
  const { mood, phrase, phraseTone } = factsOf(run(...events));
  return `${mood} | ${phrase} | ${phraseTone}`;
};

test('the mood and its phrase: each row of the table, its age limit at the edge, and the first that holds when two do', () => {
  const works = spawn(0, 'c1', 'coder');
  const reported = [spawn(0, 't1', 'tester'), stop(MIN, 't1')];
  const failed = [spawn(0, 't1', 'tester'), listed(MIN, 't1', 'failed')];
  for (const [events, want] of [
    [[tick(SEC)], 'asleep | Nothing ordered yet | plain'],
    [[...reported, tick(3 * MIN)], 'resting | Stove is off | plain'],
    [[works, listed(SEC, 'c1', 'waiting'), tick(MIN)], 'waiting | Waiting: 1 agent | plain'],
    [[turn(0, true), tick(SEC)], 'cooking | Cooking: orchestrator | live'],
    [[works, spawn(0, 'c2', 'coder'), call(0, MAIN, 'g1', GROK), tick(SEC)], 'cooking | Cooking: 2 agents, 1 unit | live'],
    [[call(0, MAIN, 'g1', GROK), tick(SEC)], 'cooking | Cooking: 1 unit | live'],
    // The limits.
    [[...reported, tick(2 * MIN - 1)], 'happy | Served: tester, 0:59 ago | ok'],
    [[...reported, tick(2 * MIN)], 'resting | Stove is off | plain'],
    [[refused(0, MAIN), turn(0, false), tick(30 * SEC - 1)], 'worried | Refused: orchestrator | bad'],
    [[refused(0, MAIN), turn(0, false), tick(30 * SEC)], 'asleep | Nothing ordered yet | plain'],
    [[...failed, tick(MIN + 30 * SEC - 1)], 'worried | Failed: tester | bad'],
    [[...failed, tick(MIN + 30 * SEC)], 'resting | Stove is off | plain'],
    // Two hold: the newer trouble, then trouble over work, work over a report, a report over the turn, the turn over a wait, a wait over the history.
    [[...failed, spawn(MIN, 'c1', 'coder'), refused(MIN + SEC, 'c1'), tick(MIN + 2 * SEC)], 'worried | Refused: coder | bad'],
    [[spawn(0, 'c1', 'coder'), refused(MIN - SEC, 'c1'), ...failed, tick(MIN + 2 * SEC)], 'worried | Failed: tester | bad'],
    [[...reported, spawn(MIN, 'c1', 'coder'), tick(MIN + SEC)], 'cooking | Cooking: 1 agent | live'],
    [[...reported, turn(MIN, true), tick(MIN + SEC)], 'happy | Served: tester, 0:01 ago | ok'],
    [[works, listed(SEC, 'c1', 'waiting'), turn(MIN, true), tick(MIN)], 'cooking | Cooking: orchestrator | live'],
    // An agent known from the engine's list alone was still an order.
    [[listed(0, 't1', 'running'), listed(SEC, 't1', 'completed'), tick(2 * SEC)], 'resting | Stove is off | plain'],
    // A report that was no plain one pleases nobody, however fresh, nor once its agent runs again and waits.
    [[...reported, listed(MIN + SEC, 't1', 'failed'), listed(MIN + 2 * SEC, 't1', 'running'), listed(MIN + 3 * SEC, 't1', 'idle'), tick(MIN + 4 * SEC)], 'waiting | Waiting: 1 agent | plain'],
    [[...reported, listed(MIN + SEC, 't1', 'killed'), tick(MIN + 2 * SEC)], 'resting | Stove is off | plain'],
    [[...reported, listed(MIN + SEC, 't1', 'failed'), tick(MIN + 31 * SEC)], 'resting | Stove is off | plain'],
  ]) assert.equal(moodOf(...events), want);
});

test('an agent\'s row: its status in a word, the tone of it, and its notes in order, the parent only while it is alive and the touched record only once it is not', () => {
  const agentIn = (state, id) => factsOf(state).agents.find((a) => a.id === id);
  const row = ({ status, doing, tone, time }) => [status, doing, tone, time];
  const coder = [spawn(0, 'c1', 'coder', { model: OPUS }), { type: 'step', at: T0, agentId: 'c1', model: OPUS, effort: 'xhigh' }];
  assert.deepEqual(row(agentIn(run(...coder, call(0, 'c1', 'k1', 'Bash', 'Bash: npm test'), tick(42 * SEC)), 'c1')), ['running', 'Bash: npm test', 'plain', '0:42']);
  assert.deepEqual(row(agentIn(run(...coder, tick(SEC)), 'c1')), ['running', 'thinking', 'plain', '0:01']);
  assert.deepEqual(row(agentIn(run(...coder, refused(SEC, 'c1'), tick(SEC)), 'c1')), ['refused', 'refused', 'bad', '0:00']);
  for (const [status, word, tone] of [['waiting', 'waiting', 'dim'], ['completed', 'reported', 'dim'], ['failed', 'failed', 'bad'], ['killed', 'stopped', 'dim']]) {
    assert.deepEqual(row(agentIn(run(...coder, listed(SEC, 'c1', status), tick(MIN)), 'c1')), [word, word, tone, '0:59'], status);
  }

  const child = [...coder, spawn(0, 'h1', 'helper', { parentId: 'c1' }), { type: 'pinned', at: T0, agentId: 'h1', from: 'haiku', to: OPUS }, { type: 'effort-flag', at: T0, agentId: 'h1', effort: 'max', expected: 'xhigh' }];
  const pinAndFlag = [{ text: `pinned haiku → ${OPUS}`, tone: 'dim' }, { text: '! effort max (definition says xhigh)', tone: 'warn' }];
  assert.deepEqual(agentIn(run(...child), 'h1').notes, [{ text: '← coder', tone: 'live' }, ...pinAndFlag]);
  const ended = run(...child, stop(SEC, 'h1', 'touched: a.md — 2 files'));
  assert.deepEqual(agentIn(ended, 'h1').notes, [...pinAndFlag, { text: 'touched: a.md — 2 files', tone: 'dim' }]);
  assert.deepEqual(agentIn(reduce(ended, { type: 'step', at: T0 + MIN, agentId: 'h1', model: OPUS }), 'h1').notes, [{ text: '← coder', tone: 'live' }, ...pinAndFlag]);
  assert.deepEqual(agentIn(ended, 'c1').notes, [], 'the orchestrator\'s own agent names no parent');
});

test('a unit\'s row: its tool, the count of its open calls, who called it or its model without the vendor; idle, since when', () => {
  const unitIn = (state, name) => factsOf(state).units.find((u) => u.name === name);
  const feed = { type: 'feed', at: T0 + SEC, snapshots: [{ unit: 'gemini', active: [{ tool: 'gemini_research', model: 'Gemini Helium (High)', startedAt: T0 }], lastEndedAt: null }, { unit: 'codex', active: [], lastEndedAt: null }, { unit: 'mistral', active: [], lastEndedAt: T0 - 12 * MIN }] };
  const s = run(spawn(0, 'r1', 'reviewer'), call(0, MAIN, 'g1', 'mcp__orion-gemini__gemini_research'), call(0, MAIN, 'k1', GROK), call(SEC, 'r1', 'k2', GROK), feed, tick(SEC));
  const row = ({ doing, count, time, model, notes }) => [doing, count, time, model.join(), notes.map((n) => n.text).join()];
  assert.deepEqual(row(unitIn(s, 'gemini')), ['research', '', '0:01', 'Helium (High)', '']);
  assert.deepEqual(row(unitIn(s, 'grok')), ['code_review', '×2', '0:00', '', '← reviewer']);
  assert.deepEqual(row(unitIn(s, 'codex')), ['idle', '', '', '', '']);
  assert.deepEqual(row(unitIn(s, 'mistral')), ['idle 12m', '', '', '', '']);
  assert.equal(unitIn(initialState(T0), 'codex').doing, 'no feed');
});

test('the history\'s words: out of the orchestrator, back to it, between two others, a raw target, a forgotten role; a report with its run when that is known', () => {
  const s = {
    ...run(spawn(0, 'c1', 'coder'), spawn(0, 'h1', 'helper', { parentId: 'c1' }), call(0, 'h1', 'k1', GROK), stop(6 * MIN + 23 * SEC, 'c1')),
  };
  s.history = [...s.history, { at: T0, from: MAIN, to: 'helper@team', label: 'SendMessage' }, { at: T0, from: 'gone', to: MAIN, label: 'report', fromRole: 'omelette-planner' }];
  assert.deepEqual(factsOf(s).history.map((h) => [h.who, h.label, h.ran]), [
    ['← planner', 'report', ''],
    ['→ helper@team', 'SendMessage', ''],
    ['← coder', 'report', '6:23'],
    ['helper → grok', 'code_review', ''],
    ['coder → helper', 'Agent', ''],
    ['→ coder', 'Agent', ''],
  ]);
});

test('a state 1.19.0 wrote — no start, no last refusal, a bare forgotten id, an orchestrator left running — is read whole', () => {
  const { nodes, ...rest } = run(spawn(0, 'c1', 'coder'), call(MIN, MAIN, 'k1', 'Read', 'Read a.mjs'), { type: 'return', at: T0 + MIN, agentId: MAIN, callId: 'k1' }, tick(2 * MIN));
  const old = { ...rest, forgotten: ['a7c0de01'], history: [{ at: T0, from: 'a7c0de01', to: MAIN, label: 'report' }], nodes: nodes.map(({ startedAt, ...n }) => n) };
  const facts = factsOf(old);
  assert.equal(facts.phrase, 'Cooking: 1 agent');
  assert.equal(facts.agents[0].startedAt, T0, 'the last thing known to have begun');
  assert.equal(facts.history[0].who, '← agent');
  assert.equal(facts.main.doing, 'thinking');
});

test('fold: all when they fit; else running, waiting, the newest ended, idle units, stopping at the first that does not fit, in their own order', () => {
  const actor = (id, status, since = 0, isUnit = false) => ({ id, status, since, isUnit, isRunning: status === 'running' || status === 'refused' });
  const actors = [actor('old', 'reported', 1), actor('new', 'failed', 3), actor('mid', 'stopped', 2), actor('wait', 'waiting'), actor('ref', 'refused'), actor('run', 'running'), actor('idle', 'idle', 9, true), actor('unit', 'running', 0, true)];
  const rowsOf = (a) => (a.isRunning ? 2 : 1);
  const folded = (rows) => {
    const { shown, more, isMoreRunning } = fold(actors, rows, rowsOf);
    return [shown.map((a) => a.id).join(' '), more, isMoreRunning];
  };
  assert.deepEqual(folded(11), ['old new mid wait ref run idle unit', '', false]);
  assert.deepEqual(folded(10), ['new mid wait ref run unit', '… +2 more', false]);
  assert.deepEqual(folded(9), ['new wait ref run unit', '… +3 more', false]);
  assert.deepEqual(folded(7), ['ref run unit', '… +5 more', false]);
  // One row is left and the waiting agent would fit it, but a running one that does not ranks above.
  assert.deepEqual(folded(6), ['ref run', '… +6 more, 1 running', true]);
  assert.deepEqual(folded(1), ['', '… +8 more, 3 running', true]);
});
