// vibe-approval Task 2 (plan docs/superpowers/plans/2026-12-04-vibe-approval.md; spec
// docs/superpowers/specs/2026-12-04-vibe-approval-design.md §C): what extractResult refuses after a run on Vibe 3.2 —
// a review export without the home's `enable_auto_approve = false`, and any export warning that is neither a denied tool
// call nor a file Vibe could not load — and the footer's counts of those two. Pure: extractResult with an export cut to
// the keys it reads; the amendment 2 rows at the end also run buildArgs and, for the retry, the tool through a fake vibe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildArgs, extractResult } from '../units/mistral/adapter.mjs';

const REQUESTED = 'mistral-large-4-0-3';
/** What Vibe echoes back as `active_model`: the home's alias of the requested id (Task 2b, spec amendment E). */
const ALIAS = 'omelette-mistral-large-4-0-3';
const WRAPPER = '/fleet/vibe/review/shell.sh';
const KEPT = '/fleet/results/mistral/exports/20261204T120000Z-1-1.export.json';
// Amendment 2, Design C: the text claims no more than is known.
const REFUSAL_TAIL = ') — the answer is withheld; a setting the unit passed may have been ignored, and the installed Vibe may be newer than this unit knows';
const refusal = (text) => `mistral: Vibe reported a warning this unit does not know (${text}${REFUSAL_TAIL}`;

/** A finished run's export under the profile's home: the review home's carries `enable_auto_approve: false`, repro's does not. */
function exportOf(profile, extra = {}) {
  return {
    outcome: 'finished', stop_reason: null, error: null, session_id: 's', cost_usd: 0, steps: 40, exit_code: 0,
    usage: { input_tokens: 10, output_tokens: 2, cached_input_tokens: 0, total_tokens: 12 },
    config: {
      active_model: ALIAS, outside_workdir: 'deny', enable_mcp: false, enable_connectors: false,
      enabled_tools: profile === 'review' ? ['read_file'] : ['bash'],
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

test('every warning but a denied tool call or a file Vibe could not load refuses: another opening, a source null, empty, absent or not a string, a non-object entry, a non-array warnings', () => {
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
    assert.ok(e.message.startsWith('mistral: Vibe reported a warning this unit does not know (line one line two  [2J  xxx'), e.message.slice(0, 120));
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

/* ── Amendment 2 (2026-12-04), after the release reviews ─────────────────────── */

// A: under accept-edits Vibe pre-approves file edits; under ask a write needs an approval a headless run cannot give.
const ARGS = { workdir: '/w', model: REQUESTED, maxTurns: 1, maxPrice: 1, timeLimitS: 1, outDir: '/o', promptFile: '/o/p' };

test('review argv: --approval-policy ask — never accept-edits, never --agent — then one --enabled-tools read_file', () => {
  const argv = buildArgs({ ...ARGS, profile: 'review', tools: ['read_file'] });
  assert.deepEqual(argv.slice(0, 7), ['--workdir', '/w', '--trust', '--approval-policy', 'ask', '--enabled-tools', 'read_file']);
  assert.equal(argv.includes('accept-edits'), false);
  assert.equal(argv.includes('--agent'), false);
  assert.equal(argv.filter((a) => a === '--enabled-tools').length, 1);
});

test('buildArgs refuses a review not handed exactly read_file: no list or an empty one, an extra tool, read_file twice', () => {
  for (const tools of [[], undefined, null, 'read_file']) {
    assert.throws(() => buildArgs({ ...ARGS, profile: 'review', tools }), { message: 'mistral: the review profile runs read_file only — got no tool list' }, JSON.stringify(tools));
  }
  assert.throws(() => buildArgs({ ...ARGS, profile: 'review', tools: ['grep'] }), { message: 'mistral: the review profile runs read_file only — refusing grep' });
  assert.throws(() => buildArgs({ ...ARGS, profile: 'review', tools: ['read_file', 'read_file'] }), { message: 'mistral: the review profile runs read_file only — refusing read_file' });
});

// B: the export echoes the tool list Vibe ran with — review `["read_file"]`, repro `["bash"]` on Vibe 3.2.1.
test('the policy echo: the export\'s enabled_tools must be the profile\'s list, an array of the same length and members', async () => {
  const { REVIEW_TOOLS, REPRO_TOOLS } = await import('../units/mistral/adapter.mjs');
  assert.deepEqual([...REVIEW_TOOLS], ['read_file']);
  assert.deepEqual([...REPRO_TOOLS], ['bash']);
  const policy = (shown) => `mistral: the run did not carry the unit's policy (enabled_tools=${shown}) — VIBE_HOME was not honoured`;
  const cases = [
    ['review', ['read_file', 'grep'], '["read_file","grep"]'],
    ['review', ['read_file', 'read_file'], '["read_file","read_file"]'],
    ['review', [], '[]'],
    ['review', ['bash'], '["bash"]'],
    ['review', 'read_file', 'read_file'],
    ['review', { 0: 'read_file', length: 1 }, '{"0":"read_file","length":1}'],
    ['repro', ['read_file'], '["read_file"]'],
    ['repro', ['bash', 'read_file'], '["bash","read_file"]'],
  ];
  for (const [profile, value, shown] of cases) {
    const exp = exportOf(profile);
    exp.config.enabled_tools = value;
    assert.throws(() => run(profile, exp), { message: policy(shown) }, `${profile} ${shown}`);
  }
  for (const profile of ['review', 'repro']) assert.match(run(profile, exportOf(profile)).text, /^finding: a\.js:1\n\n_\(vibe: /, profile);
});

// C: a file Vibe could not load — on 3.2.1 a SKILL.md it cannot parse under the reviewed tree's .agents/skills/ — is
// counted, never refused; a tree must not opt out of review with one broken file.
const UNLOADED = { message: 'Failed to load: Invalid YAML frontmatter: mapping values are not allowed here', source: '/p/proj/.agents/skills/x/SKILL.md' };

test('a file Vibe could not load is never refused: " · unloaded=<n>" after " · denied=<n>" and before " · export=", for both profiles', () => {
  const second = { ...UNLOADED, source: '/home/op/.agents/skills/y/SKILL.md' };
  for (const profile of ['review', 'repro']) {
    const only = run(profile, exportOf(profile, { warnings: [UNLOADED] }));
    assert.equal(only.footer, `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00 · unloaded=1 · export=${KEPT})_`, profile);
    assert.equal(only.text, `finding: a.js:1\n\n${only.footer}`, profile);
    const mixed = run(profile, exportOf(profile, { warnings: [UNLOADED, DENIED_OUTSIDE, second, DENIED_POLICY, DENIED_POLICY] }));
    assert.equal(mixed.footer, `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00 · denied=3 · unloaded=2 · export=${KEPT})_`, profile);
  }
});

test('a load failure is only a message opening "Failed to load:" with a non-empty string source; anything else of its look refuses', () => {
  const cases = [
    ['source null', { ...UNLOADED, source: null }, UNLOADED.message],
    ['source empty', { ...UNLOADED, source: '' }, UNLOADED.message],
    ['source absent', { message: UNLOADED.message }, UNLOADED.message],
    ['source not a string', { ...UNLOADED, source: ['/p/x'] }, UNLOADED.message],
    ['the opening not at the start', { ...UNLOADED, message: 'note: Failed to load: x' }, 'note: Failed to load: x'],
    ['another case', { ...UNLOADED, message: 'failed to load: x' }, 'failed to load: x'],
    ['message not a string', { ...UNLOADED, message: ['Failed to load: x'] }, 'a warning with no message'],
  ];
  for (const [label, entry, shown] of cases) {
    assert.throws(() => run('review', exportOf('review', { warnings: [UNLOADED, DENIED_POLICY, entry] })), { message: refusal(shown) }, label);
  }
});

test('an unknown warning refuses with exactly the text that claims no more than is known, for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    assert.throws(() => run(profile, exportOf(profile, { warnings: [{ message: 'something new', source: 'x' }] })),
      { message: "mistral: Vibe reported a warning this unit does not know (something new) — the answer is withheld; a setting the unit passed may have been ignored, and the installed Vibe may be newer than this unit knows" }, profile);
  }
});
