// vibe-approval Task 2 (plan docs/superpowers/plans/2026-12-04-vibe-approval.md; spec
// docs/superpowers/specs/2026-12-04-vibe-approval-design.md §C): what extractResult refuses after a run on Vibe 3.2 —
// a review export without the home's `enable_auto_approve = false`, and any export warning that is not a denied tool
// call — and the footer's count of the denied ones. Pure: extractResult with an export cut to the keys it reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractResult } from '../units/mistral/adapter.mjs';

const REQUESTED = 'mistral-large-4-0-3';
/** What Vibe echoes back as `active_model`: the home's alias of the requested id (Task 2b, spec amendment E). */
const ALIAS = 'omelette-mistral-large-4-0-3';
const WRAPPER = '/fleet/vibe/review/shell.sh';
const KEPT = '/fleet/results/mistral/exports/20261204T120000Z-1-1.export.json';
const REFUSAL_TAIL = ') — the answer is withheld; the installed Vibe may be newer than this unit knows';
const refusal = (text) => `mistral: Vibe ignored part of the unit's settings (${text}${REFUSAL_TAIL}`;

/** A finished run's export under the profile's home: the review home's carries `enable_auto_approve: false`, repro's does not. */
function exportOf(profile, extra = {}) {
  return {
    outcome: 'finished', stop_reason: null, error: null, session_id: 's', cost_usd: 0, steps: 40, exit_code: 0,
    usage: { input_tokens: 10, output_tokens: 2, cached_input_tokens: 0, total_tokens: 12 },
    config: {
      active_model: ALIAS, outside_workdir: 'deny', enable_mcp: false, enable_connectors: false,
      ...(profile === 'review' ? { enable_auto_approve: false } : {}),
      tools: { bash: { shell: WRAPPER } },
    },
    ...extra,
  };
}

const run = (profile, exp) => extractResult({ stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, exp,
  { requested: REQUESTED, profile, timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT });

/** Denied tool calls, as Vibe 3.2.1 wrote them into a review's export: the policy working. */
const DENIED_OUTSIDE = {
  message: 'Tool call denied: file_system.read_file (Access denied: /p/proj/../outside/notes.txt is outside the working directory, and outside_workdir = "deny" forbids access there.)',
  source: 'file_system.read_file',
};
const DENIED_POLICY = { message: 'Tool call denied: file_system.bash (Tool execution denied by approval policy)', source: 'file_system.bash' };
/** The warning every review run carried on Vibe 3.2.1 while the unit enabled grep: longer than 200 characters. */
const GREP_IGNORED = {
  message: "Settings in this session's overrides (--enabled-tools / --disabled-tools) that Vibe ignores: `grep` in `enabled_tools` matches no tool (the agent searches through `bash`, which also runs any other command). Remove them, or fix the spelling.",
  source: null,
};

test('review: an export whose enable_auto_approve is true or absent is refused naming the key; repro\'s export without it is returned', () => {
  const on = exportOf('review');
  on.config.enable_auto_approve = true;
  assert.throws(() => run('review', on), { message: "mistral: the run did not carry the unit's policy (enable_auto_approve=true) — VIBE_HOME was not honoured" });
  const absent = exportOf('review');
  delete absent.config.enable_auto_approve;
  assert.throws(() => run('review', absent), { message: "mistral: the run did not carry the unit's policy (enable_auto_approve=undefined) — VIBE_HOME was not honoured" });
  const repro = exportOf('repro');
  assert.equal('enable_auto_approve' in repro.config, false);
  assert.equal(run('repro', repro).text.split('\n')[0], 'finding: a.js:1');
});

test('a warning with source null is refused for review and for repro, Vibe\'s message in the text, cut to 200 characters', () => {
  for (const profile of ['review', 'repro']) {
    assert.throws(() => run(profile, exportOf(profile, { warnings: [{ message: 'show_greeting is retired', source: null }] })),
      { message: refusal('show_greeting is retired') }, profile);
    assert.ok(GREP_IGNORED.message.length > 200);
    assert.throws(() => run(profile, exportOf(profile, { warnings: [DENIED_POLICY, GREP_IGNORED] })),
      { message: refusal(GREP_IGNORED.message.slice(0, 200)) }, profile);
  }
});

test('every warning but a denied tool call refuses: another opening, a source null, empty, absent or not a string, a non-object entry, a non-array warnings', () => {
  const cases = [
    ['another opening', [{ message: 'Tool call allowed: file_system.read_file', source: 'file_system.read_file' }], 'Tool call allowed: file_system.read_file'],
    ['the opening not at the start', [{ message: 'note: Tool call denied: x', source: 'file_system.read_file' }], 'note: Tool call denied: x'],
    ['source null', [{ message: 'Tool call denied: x', source: null }], 'Tool call denied: x'],
    ['source empty', [{ message: 'Tool call denied: x', source: '' }], 'Tool call denied: x'],
    ['source absent', [{ message: 'Tool call denied: x' }], 'Tool call denied: x'],
    ['source not a string', [{ message: 'Tool call denied: x', source: 7 }], 'Tool call denied: x'],
    ['message not a string', [{ message: 42, source: 'file_system.read_file' }], 'a warning with no message'],
    ['a string entry', ['Tool call denied: x'], 'a warning with no message'],
    ['a null entry', [null], 'a warning with no message'],
    ['an array entry', [[DENIED_POLICY]], 'a warning with no message'],
    ['warnings a string', 'x', 'a warning with no message'],
    ['warnings null', null, 'a warning with no message'],
    // Shaped like a denied call, but not in a list: the shape is unknown, so it refuses.
    ['warnings a lone denied call', DENIED_POLICY, DENIED_POLICY.message],
  ];
  for (const [label, warnings, shown] of cases) {
    assert.throws(() => run('review', exportOf('review', { warnings })), { message: refusal(shown) }, label);
  }
});

test('the first warning that is not a denied tool call is the one the refusal names', () => {
  const warnings = [DENIED_OUTSIDE, { message: 'first', source: null }, { message: 'second', source: null }];
  assert.throws(() => run('review', exportOf('review', { warnings })), { message: refusal('first') });
});

test('a 10 KB warning holding a newline and an ESC: the refusal holds no control character and at most 200 of its characters', () => {
  const message = 'line one\nline two \u001b[2J\u0007\u007f' + 'x'.repeat(10 * 1024);
  assert.throws(() => run('review', exportOf('review', { warnings: [{ message, source: null }] })), (e) => {
    assert.doesNotMatch(e.message, /[\u0000-\u001f\u007f]/);
    assert.ok(e.message.startsWith("mistral: Vibe ignored part of the unit's settings (line one line two  [2J  xxx"), e.message.slice(0, 120));
    assert.ok(e.message.endsWith(REFUSAL_TAIL));
    const shown = e.message.slice(refusal('').length - REFUSAL_TAIL.length, -REFUSAL_TAIL.length);
    assert.equal(shown.length, 200);
    return true;
  });
});

test('denied tool calls never refuse: two are returned with " · denied=2" before " · export=", for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    const r = run(profile, exportOf(profile, { warnings: [DENIED_OUTSIDE, DENIED_POLICY] }));
    assert.equal(r.footer, `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00 · denied=2 · export=${KEPT})_`, profile);
    assert.equal(r.text, `finding: a.js:1\n\n${r.footer}`, profile);
  }
});

test('an export with no warnings keeps the footer byte for byte as it was', () => {
  const r = run('review', exportOf('review'));
  assert.equal(r.footer, `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00 · export=${KEPT})_`);
  assert.equal(r.text, `finding: a.js:1\n\n${r.footer}`);
});

/* ── ruling 1 (2026-12-04): a run Vibe refused to start names Vibe's own line ─── */

const FALLBACK = (ran) => `mistral: Vibe ran ${ran} instead of the requested ${REQUESTED} — the home's models list is stale or the alias is unknown; the answer is withheld`;

test('no config and an error message: Vibe did not start the run — its line and the outcome made safe and cut, for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    const exp = { outcome: 'usage\u001b[2J_error\n[x]', error: { message: `Unknown model: x\n\u001b[31m${'y'.repeat(10 * 1024)}`, code: null }, config: null, exit_code: 1 };
    assert.throws(() => run(profile, exp), (e) => {
      assert.doesNotMatch(e.message, /[\u0000-\u001f\u007f]/);
      assert.ok(e.message.startsWith('mistral: Vibe did not start the run (Unknown model: x  [31myyy'), e.message.slice(0, 80));
      assert.ok(e.message.endsWith(') — outcome=usage [2J_error [x]'), e.message.slice(-60));
      assert.equal(e.message.length, 'mistral: Vibe did not start the run () — outcome=usage [2J_error [x]'.length + 200);
      return true;
    }, profile);
  }
});

test('an export with a config object keeps today\'s model refusal, error message or not; one with no config and no message too', () => {
  const wrong = exportOf('review', { outcome: 'usage_error', error: { message: 'Unknown model: mistral-large-4-0-3', code: null } });
  wrong.config.active_model = 'mistral-medium-3.5';
  assert.throws(() => run('review', wrong), { message: FALLBACK('mistral-medium-3.5') });
  for (const error of [null, { message: '', code: null }, { message: 42, code: null }]) {
    assert.throws(() => run('review', { outcome: 'usage_error', error, config: null, exit_code: 1 }), { message: FALLBACK('a model export.json does not name') }, JSON.stringify(error));
  }
});

/* ── Task 2b (spec amendment E): the home's aliases carry a prefix ─────────────── */

test('an export naming the prefixed alias is returned with the plain id in the footer; the plain id or Vibe\'s model name is refused', () => {
  const r = run('review', exportOf('review'));
  assert.match(r.footer, /^_\(vibe: model=mistral-large-4-0-3 · /);
  // A Vibe that resolved its own entry of the plain id, or ran its catalog model under its own name: not the home's entry.
  for (const ran of ['mistral-large-4-0-3', 'mistral-large-4-0']) {
    const exp = exportOf('review');
    exp.config.active_model = ran;
    assert.throws(() => run('review', exp), { message: FALLBACK(ran) }, ran);
  }
});

test('the session record: the prefixed alias or the vendor name is the model asked; the plain id is Vibe\'s own entry, refused', () => {
  const withJournal = (model) => extractResult({ stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, exportOf('review'),
    { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT, journal: { model } });
  for (const model of [ALIAS, 'mistral-large-4-0']) assert.match(withJournal(model).text, /^finding: a\.js:1/, model);
  assert.throws(() => withJournal('mistral-large-4-0-3'), { message: FALLBACK('mistral-large-4-0-3') });
});
