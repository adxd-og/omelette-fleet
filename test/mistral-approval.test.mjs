// vibe-approval Task 2 (plan git show 376fc0a:docs/superpowers/plans/2026-12-04-vibe-approval.md; spec
// git show 376fc0a:docs/superpowers/specs/2026-12-04-vibe-approval-design.md §C): what extractResult refuses after a run on Vibe 3.2 —
// a review export without the home's `enable_auto_approve = false`, and any export warning that is neither a denied tool
// call nor about a file outside the unit's home — and the footer's counts of those two. Pure: extractResult with an export cut to
// the keys it reads; the amendment 2 rows at the end also run buildArgs and, where answerFrom or the retry decides, the
// tool through a fake vibe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import unit, { buildArgs, extractResult } from '../units/mistral/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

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
  // An absent key is said to be absent.
  assert.throws(() => run('review', absent), { message: "mistral: the run did not carry the unit's policy (enable_auto_approve=absent) — VIBE_HOME was not honoured" });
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

test('every warning but a denied tool call or one about a file outside the unit\'s home refuses: another opening, a source null, empty, absent or not a string, a non-object entry, a non-array warnings', () => {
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
/** Amendment 2, «The fallback's text»: the export names the requested plain id — Vibe resolved its own entry of that name. */
const OWN_ENTRY = `mistral: Vibe ran its own model entry ${REQUESTED} instead of the home's alias for it — the home's models list is stale or the alias is unknown; the answer is withheld`;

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
  // Amendment 2: the plain id has its own text (OWN_ENTRY, below); Vibe's catalog name keeps this one.
  const own = exportOf('review');
  own.config.active_model = REQUESTED;
  assert.throws(() => run('review', own), { message: OWN_ENTRY });
  const vendor = exportOf('review');
  vendor.config.active_model = 'mistral-large-4-0';
  assert.throws(() => run('review', vendor), { message: FALLBACK('mistral-large-4-0') });
});

test('the session record: the prefixed alias or the vendor name is the model asked; the plain id is Vibe\'s own entry, refused', () => {
  const withJournal = (model) => extractResult({ stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, exportOf('review'),
    { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT, journal: { model } });
  for (const model of [ALIAS, 'mistral-large-4-0']) assert.match(withJournal(model).text, /^finding: a\.js:1/, model);
  // Amendment 3: the own-entry text applies on the session-record path too.
  assert.throws(() => withJournal('mistral-large-4-0-3'), { message: OWN_ENTRY });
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
  // Amendment 3: the tool list's refusal does not blame the home.
  const policy = (shown) => `mistral: the run did not carry the unit's tool list (enabled_tools=${shown}) — Vibe ran with other tools than the unit passed; the installed Vibe may be newer than this unit knows`;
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
// counted, never refused; a tree must not opt out of review with one broken file. Amendment 3: it is told by its source
// (an absolute path outside the unit's home, here /fleet/vibe/review), not by its message.
const UNLOADED = { message: 'Failed to load: Invalid YAML frontmatter: mapping values are not allowed here', source: '/p/proj/.agents/skills/x/SKILL.md' };

test('a file Vibe could not load is never refused: " · file-warnings=<n>" after " · denied=<n>" and before " · export=", for both profiles', () => {
  const second = { ...UNLOADED, source: '/home/op/.agents/skills/y/SKILL.md' };
  for (const profile of ['review', 'repro']) {
    const only = run(profile, exportOf(profile, { warnings: [UNLOADED] }));
    assert.equal(only.footer, `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00 · file-warnings=1 · export=${KEPT})_`, profile);
    assert.equal(only.text, `finding: a.js:1\n\n${only.footer}`, profile);
    const mixed = run(profile, exportOf(profile, { warnings: [UNLOADED, DENIED_OUTSIDE, second, DENIED_POLICY, DENIED_POLICY] }));
    assert.equal(mixed.footer, `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00 · denied=3 · file-warnings=2 · export=${KEPT})_`, profile);
  }
});

test('a «Failed to load:» warning is told by its source: none, not a string, not an absolute path or under the home refuses; a path outside the home is counted whatever the opening', () => {
  const cases = [
    ['source null', { ...UNLOADED, source: null }, UNLOADED.message],
    ['source empty', { ...UNLOADED, source: '' }, UNLOADED.message],
    ['source absent', { message: UNLOADED.message }, UNLOADED.message],
    ['source not a string', { ...UNLOADED, source: ['/p/x'] }, UNLOADED.message],
    ['source relative', { ...UNLOADED, source: 'p/proj/.agents/skills/x/SKILL.md' }, UNLOADED.message],
    ['source under the home', { ...UNLOADED, source: '/fleet/vibe/review/config.toml' }, UNLOADED.message],
    ['message not a string', { ...UNLOADED, message: ['Failed to load: x'] }, 'a warning with no message'],
  ];
  for (const [label, entry, shown] of cases) {
    assert.throws(() => run('review', exportOf('review', { warnings: [UNLOADED, DENIED_POLICY, entry] })), { message: refusal(shown) }, label);
  }
  const counted = [{ ...UNLOADED, message: 'note: Failed to load: x' }, { ...UNLOADED, message: 'failed to load: x' }];
  assert.match(run('review', exportOf('review', { warnings: [UNLOADED, DENIED_POLICY, ...counted] })).footer, / · denied=1 · file-warnings=3 · export=/);
});

test('an unknown warning refuses with exactly the text that claims no more than is known, for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    assert.throws(() => run(profile, exportOf(profile, { warnings: [{ message: 'something new', source: 'x' }] })),
      { message: "mistral: Vibe reported a warning this unit does not know (something new) — the answer is withheld; a setting the unit passed may have been ignored, and the installed Vibe may be newer than this unit knows" }, profile);
  }
});

// D: every string taken from Vibe goes through one function before it is printed — C0 and C1 controls, U+2028, U+2029
// and the bidi controls become spaces, the result is cut to 200 characters without splitting a surrogate pair, and a
// value that is not a string prints as its JSON (never through its own toString), or as `non-text value`.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u;
const OBJ = { toString: 'x' }; // what JSON can carry: String() and a template literal throw a TypeError on it
const policyRefusal = (key, shown) => `mistral: the run did not carry the unit's policy (${key}=${shown}) — VIBE_HOME was not honoured`;

test('the model Vibe ran, from the export or the session record, is printed made safe and cut to 200', () => {
  const exp = exportOf('review');
  exp.config.active_model = 'evil\u001b[31m\u0085\u{2028}\u{202e}' + 'm'.repeat(300);
  const shown = 'evil [31m   ' + 'm'.repeat(188);
  assert.equal(shown.length, 200);
  assert.throws(() => run('review', exp), { message: FALLBACK(shown) });
  assert.throws(() => extractResult({ stdout: 'a', stderr: '', code: 0, killed: false }, exportOf('review'),
    { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, journal: { model: 'j\u{2029}\u{2067}k' } }), { message: FALLBACK('j  k') });
});

test('the policy refusal\'s value: a string made safe, anything else its JSON — an object with a toString key too — or non-text value', () => {
  const cyclic = {};
  cyclic.self = cyclic;
  const cases = [
    ['enable_mcp', OBJ, '{"toString":"x"}'],
    ['outside_workdir', 'deny\u001b[0m\u009b\u{2069}', 'deny [0m  '],
    ['enable_connectors', cyclic, 'non-text value'],
    ['enable_auto_approve', undefined, 'absent'],
  ];
  for (const [key, value, shown] of cases) {
    const exp = exportOf('review');
    exp.config[key] = value;
    assert.throws(() => run('review', exp), { message: policyRefusal(key, shown) }, key);
  }
  // Amendment 3: the tool list has its own refusal, its value made safe and cut the same way.
  const tools = exportOf('review');
  tools.config.enabled_tools = Array(40).fill('read_file');
  assert.throws(() => run('review', tools), { message: `mistral: the run did not carry the unit's tool list (enabled_tools=${JSON.stringify(Array(40).fill('read_file')).slice(0, 200)}) — Vibe ran with other tools than the unit passed; the installed Vibe may be newer than this unit knows` });
});

test('outcome and steps: made safe in «produced no answer» and in the footer; a finite steps prints as it is', () => {
  const empty = (outcome) => extractResult({ stdout: '', stderr: '', code: 0, killed: false }, exportOf('review', { outcome }),
    { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT });
  assert.throws(() => empty(OBJ), { message: 'mistral: produced no answer (outcome={"toString":"x"}, exit=0)' });
  assert.throws(() => empty('fin\u001b[2J\u{202e}ished'), { message: 'mistral: produced no answer (outcome=fin [2J ished, exit=0)' });
  assert.throws(() => empty(undefined), { message: 'mistral: produced no answer (outcome=absent, exit=0)' });
  const footer = (extra) => run('review', exportOf('review', extra)).footer;
  for (const [steps, shown] of [[40, '40'], [2.5, '2.5'], ['4\u001b2', '4 2'], [null, 'null'], [undefined, 'absent'], [OBJ, '{"toString":"x"}'], ['9'.repeat(300), '9'.repeat(200)]]) {
    assert.equal(footer({ steps }), `_(vibe: model=${REQUESTED} · outcome=finished · steps=${shown} · est. $0.00 · export=${KEPT})_`, JSON.stringify(steps));
  }
  assert.equal(footer({ outcome: OBJ }), `_(vibe: model=${REQUESTED} · outcome={"toString":"x"} · steps=40 · est. $0.00 · export=${KEPT})_`);
  assert.equal(footer({ outcome: 'fin\u{2028}ished' }), `_(vibe: model=${REQUESTED} · outcome=fin ished · steps=40 · est. $0.00 · export=${KEPT})_`);
});

test('the backend failure and the start refusal print Vibe\'s message and outcome made safe, an object as its JSON', () => {
  const backend = (message) => exportOf('review', { outcome: 'infrastructure_failure', error: { code: 'backend_error', message } });
  assert.throws(() => run('review', backend('upstream\u001b[31m 503\u{2028}')), { message: "mistral: Vibe's backend failed (upstream [31m 503 ) — retried" });
  assert.throws(() => run('review', backend(OBJ)), { message: "mistral: Vibe's backend failed ({\"toString\":\"x\"}) — retried" });
  const start = (outcome) => ({ outcome, error: { message: 'bad\u{202e}\u0090', code: null }, config: null, exit_code: 1 });
  assert.throws(() => run('review', start(OBJ)), { message: 'mistral: Vibe did not start the run (bad  ) — outcome={"toString":"x"}' });
  assert.throws(() => run('review', start(undefined)), { message: 'mistral: Vibe did not start the run (bad  ) — outcome=absent' });
});

test('the warning refusal: C1, line and paragraph separators, bidi controls to spaces; the cut never splits a surrogate pair', () => {
  const withMessage = (message) => exportOf('review', { warnings: [{ message, source: null }] });
  assert.throws(() => run('review', withMessage('a\u0085\u{2028}\u{2029}\u{202a}\u{202e}\u{2066}\u{2069}\u009fb')), { message: refusal('a        b') });
  assert.throws(() => run('review', withMessage('x'.repeat(199) + '\u{1F600}z')), { message: refusal('x'.repeat(199)) });
  assert.throws(() => run('review', withMessage('x'.repeat(198) + '\u{1F600}z')), { message: refusal('x'.repeat(198) + '\u{1F600}') });
});

/* ── the tool, through a fake vibe ────────────────────────────────────────────── */

const BASE = mkdtempSync(join(tmpdir(), 'omelette-mistral-approval-'));
const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { appendFileSync, readFileSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'appendFileSync(sc.record, "spawn\\n");',
  'if (sc.export) writeFileSync(join(argv[argv.indexOf("--output-dir") + 1], "export.json"), JSON.stringify(sc.export));',
  'if (sc.stderr) process.stderr.write(sc.stderr);',
  'process.stdout.write(sc.answer || "");',
  'process.exitCode = sc.code || 0;',
].join('\n'));

let n = 0;
/** A review through the runtime with the fake vibe; `scenario(shell)` gets the review home's wrapper, which the export must name. */
function world(scenario) {
  const root = join(BASE, `w${++n}`);
  const fleet = join(root, 'home', '.omelette');
  const work = join(root, 'work');
  mkdirSync(fleet, { recursive: true });
  mkdirSync(work);
  writeFileSync(join(work, 'auth.js'), 'module.exports = 1;\n');
  const record = join(root, 'record');
  const scenarioPath = join(root, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify({ record, ...scenario(join(fleet, 'vibe', 'review', 'shell.sh')) }));
  const logs = [];
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, log: (m) => logs.push(m), spawn: (o) => ctx.spawn({ ...o, args: [FAKE, scenarioPath, ...o.args] }) }) } : t)),
  }, { env: { PATH: process.env.PATH, HOME: join(root, 'home'), OMELETTE_HOME: fleet, VIBE_BIN: process.execPath } });
  return {
    logs,
    spawns: () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).length : 0),
    review: () => rt.callTool('mistral_security_review', { prompt: 'find the auth bug', cwd: work }),
  };
}

/** The review export the fake writes: exportOf's, its shell the world's wrapper. */
const toolExport = (shell, extra = {}) => {
  const exp = exportOf('review', extra);
  exp.config.tools.bash.shell = shell;
  return exp;
};

test('through the tool: the no-export error ends with the last 200 characters of Vibe\'s stderr, made safe, never cutting a pair', async () => {
  const stderr = 'HEAD-' + 'a'.repeat(400) + '\u001b[2J\u{2028}\u{202e}' + 'b'.repeat(150) + 'TAIL\n';
  const w = world(() => ({ export: null, stderr, code: 1 }));
  const r = await w.review();
  assert.equal(r.isError, true);
  assert.doesNotMatch(r.text, UNSAFE);
  // ESC, U+2028 and U+202E each become one space: 40 + ' [2J  ' (6) + 150 + 4 = 200.
  assert.ok(r.text.endsWith(`; stderr: ${'a'.repeat(40)} [2J  ${'b'.repeat(150)}TAIL`), r.text.slice(-260));
  assert.equal(w.spawns(), 1);
  // The last 200 units would open with the low half of the pair: it goes, and 199 are printed.
  const pair = world(() => ({ export: null, stderr: `x\u{1F600}${'y'.repeat(199)}`, code: 1 }));
  assert.ok((await pair.review()).text.endsWith(`; stderr: ${'y'.repeat(199)}`));
});

test('through the tool: the run\'s log line prints the export\'s outcome and steps made safe, an object as its JSON', async () => {
  const w = world((shell) => ({ export: toolExport(shell, { outcome: 'done\u0085\u{2066}x', steps: OBJ }), answer: 'finding: auth.js:1' }));
  const r = await w.review();
  assert.equal(r.isError, undefined, r.text);
  assert.match(r.text, /· outcome=done {2}x · steps=\{"toString":"x"\} · /);
  const line = w.logs.find((l) => l.startsWith('vibe done · '));
  assert.ok(line, w.logs.join('\n'));
  assert.doesNotMatch(line, UNSAFE);
  assert.match(line, /^vibe done · outcome=done {2}x · exit=0 · steps=\{"toString":"x"\} · /);
});

// E: a backend failure is recognised by its own opening before the never-re-run list is read, whatever Vibe's text holds.
test('through the tool: a backend failure whose message is «produced no answer» is still run twice for review', async () => {
  const w = world((shell) => ({ export: toolExport(shell, { outcome: 'infrastructure_failure', error: { code: 'backend_error', message: 'produced no answer' } }) }));
  const r = await w.review();
  assert.equal(r.isError, true);
  assert.equal(r.text, "Mistral error: mistral: Vibe's backend failed (produced no answer) — retried");
  assert.equal(w.spawns(), 2);
});

// F: the export names the requested plain id — the refusal says Vibe ran its own entry of that name; never re-run.
test('through the tool: an export whose active_model is the requested plain id is refused naming Vibe\'s own entry, once', async () => {
  const w = world((shell) => {
    const exp = toolExport(shell);
    exp.config.active_model = REQUESTED;
    return { export: exp, answer: 'finding: auth.js:1' };
  });
  const r = await w.review();
  assert.equal(r.isError, true);
  assert.equal(r.text, `Mistral error: ${OWN_ENTRY}`);
  assert.equal(w.spawns(), 1);
});

/* ── Amendment 3 (2026-12-04), after the re-review ───────────────────────────── */

// A: a warning that is not a denied tool call is about a file that is not the unit's when its message is a string and
// its source an absolute path outside the unit's own Vibe home (the directory of the home's wrapper), whatever the
// message says: counted as " · file-warnings=<n>", never refused. Under the home, no source, a source that is not an
// absolute path, or no string message: refused.
const HOMES = { review: '/fleet/vibe/review', repro: '/fleet/vibe/repro' };
/** The session's probe on Vibe 3.2.1: a valid SKILL.md beside an agents/openai.yaml Vibe cannot parse, under the reviewed tree. */
const MODEL_INVOCATION = {
  message: "Model invocation disabled: Invalid agents/openai.yaml: while parsing a block mapping, expected <block end>, but found '<scalar>'",
  source: '/p/proj/.agents/skills/x/agents/openai.yaml',
};

/** extractResult under the profile's own home: `wrapper` is passed and is the export's shell, so the policy echo holds. */
function runHome(profile, warnings, wrapper = `${HOMES[profile]}/shell.sh`) {
  const exp = exportOf(profile, { warnings });
  exp.config.tools.bash.shell = wrapper;
  return extractResult({ stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, exp,
    { requested: REQUESTED, profile, timeoutS: 1500, wrapper, exportPath: KEPT });
}
const footerWith = (counts) => `_(vibe: model=${REQUESTED} · outcome=finished · steps=40 · est. $0.00${counts} · export=${KEPT})_`;

test('the probe\'s warning — «Model invocation disabled: …» from a file under the reviewed tree — is counted as " · file-warnings=1", for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    const r = runHome(profile, [MODEL_INVOCATION]);
    assert.equal(r.footer, footerWith(' · file-warnings=1'), profile);
    assert.equal(r.text, `finding: a.js:1\n\n${r.footer}`, profile);
  }
});

test('a source under the unit\'s own home refuses, whatever the message — the home itself, its config, its wrapper, a path that normalises into it — for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    const home = HOMES[profile];
    const sources = [`${home}/config.toml`, `${home}/shell.sh`, home, `${home}/`, `${home}/./config.toml`, `${home}/skills/../config.toml`, `/elsewhere/..${home}/config.toml`, `//elsewhere/../..${home}/config.toml`];
    for (const source of sources) {
      assert.throws(() => runHome(profile, [{ ...MODEL_INVOCATION, source }]), { message: refusal(MODEL_INVOCATION.message) }, `${profile} ${source}`);
      assert.throws(() => runHome(profile, [{ ...UNLOADED, source }]), { message: refusal(UNLOADED.message) }, `${profile} ${source}`);
    }
  }
});

test('a source outside the home is counted, whatever the message: a sibling whose name begins like the home, a path that normalises out of it, its parent, the root', () => {
  for (const profile of ['review', 'repro']) {
    const home = HOMES[profile];
    const sources = [`${home}-x/f`, `${home}x/config.toml`, `${home}/../../elsewhere/f`, `${home}/../${profile}-old/config.toml`, '/fleet/vibe', '/'];
    const messages = [MODEL_INVOCATION.message, UNLOADED.message, 'failed to load: x', 'something new', ''];
    const warnings = sources.flatMap((source) => messages.map((message) => ({ message, source })));
    assert.equal(runHome(profile, warnings).footer, footerWith(` · file-warnings=${warnings.length}`), profile);
  }
});

test('refused, for both profiles: no source, null, empty, a source that is not an absolute path and not a denied call, a message that is not a string', () => {
  const cases = [
    ['source absent', { message: MODEL_INVOCATION.message }, MODEL_INVOCATION.message],
    ['source null', { ...MODEL_INVOCATION, source: null }, MODEL_INVOCATION.message],
    ['source empty', { ...MODEL_INVOCATION, source: '' }, MODEL_INVOCATION.message],
    ['source relative', { ...MODEL_INVOCATION, source: '.agents/skills/x/agents/openai.yaml' }, MODEL_INVOCATION.message],
    ['source dot-relative', { ...MODEL_INVOCATION, source: './p/x' }, MODEL_INVOCATION.message],
    ['source a tilde path', { ...MODEL_INVOCATION, source: '~/.agents/skills/x/SKILL.md' }, MODEL_INVOCATION.message],
    ['source a tool name', { ...MODEL_INVOCATION, source: 'file_system.read_file' }, MODEL_INVOCATION.message],
    ['source opening a space', { ...MODEL_INVOCATION, source: ' /p/x' }, MODEL_INVOCATION.message],
    ['source an array', { ...MODEL_INVOCATION, source: ['/p/x'] }, MODEL_INVOCATION.message],
    ['message not a string', { message: ['Model invocation disabled'], source: '/p/x' }, 'a warning with no message'],
    ['message absent', { source: '/p/x' }, 'a warning with no message'],
  ];
  for (const profile of ['review', 'repro']) {
    for (const [label, entry, shown] of cases) {
      assert.throws(() => runHome(profile, [entry]), { message: refusal(shown) }, `${profile} ${label}`);
    }
  }
});

test('no absolute wrapper — empty or relative — leaves no path outside: every warning but a denied call refuses, a denied call is still counted', () => {
  for (const wrapper of ['', 'fleet/vibe/review/shell.sh', 'shell.sh']) {
    for (const entry of [MODEL_INVOCATION, UNLOADED, { message: 'x', source: '/' }]) {
      assert.throws(() => runHome('review', [entry], wrapper), { message: refusal(entry.message) }, `${JSON.stringify(wrapper)} ${entry.source}`);
    }
    assert.equal(runHome('review', [DENIED_POLICY], wrapper).footer, footerWith(' · denied=1'), JSON.stringify(wrapper));
  }
});

test('a mixed list: one unknown among denied calls and file warnings refuses naming it, wherever it stands; without it " · denied=<n> · file-warnings=<m>", for both profiles', () => {
  for (const profile of ['review', 'repro']) {
    const unknown = { message: 'Failed to load: Invalid config', source: `${HOMES[profile]}/config.toml` };
    const other = { ...UNLOADED, source: '/home/op/.agents/skills/y/SKILL.md' };
    const known = [DENIED_OUTSIDE, MODEL_INVOCATION, DENIED_POLICY, other, DENIED_POLICY];
    for (const at of [0, 2, 5]) {
      const warnings = [...known];
      warnings.splice(at, 0, unknown);
      assert.throws(() => runHome(profile, warnings), { message: refusal(unknown.message) }, `${profile} at ${at}`);
    }
    assert.equal(runHome(profile, known).footer, footerWith(' · denied=3 · file-warnings=2'), profile);
  }
});

test('through the tool: the home is the review home\'s own — a warning sourced at its config.toml refuses, once; the probe\'s, from the reviewed tree, is counted', async () => {
  const under = world((shell) => ({ export: toolExport(shell, { warnings: [{ ...MODEL_INVOCATION, source: join(dirname(shell), 'config.toml') }] }), answer: 'finding: auth.js:1' }));
  const refused = await under.review();
  assert.equal(refused.isError, true);
  assert.equal(refused.text, `Mistral error: ${refusal(MODEL_INVOCATION.message)}`);
  assert.equal(under.spawns(), 1);
  const outside = world((shell) => ({ export: toolExport(shell, { warnings: [MODEL_INVOCATION, DENIED_POLICY] }), answer: 'finding: auth.js:1' }));
  const r = await outside.review();
  assert.equal(r.isError, undefined, r.text);
  assert.match(r.text, /^finding: auth\.js:1\n\n_\(vibe: model=mistral-large-4-0-3 · outcome=finished · steps=40 · est\. \$0\.00 · denied=1 · file-warnings=1 · export=\S+\)_$/);
  assert.equal(outside.spawns(), 1);
});

// B: the tool list's refusal names what is known — Vibe ran with other tools than the unit passed — and is never re-run;
// every other policy key keeps «VIBE_HOME was not honoured».
const TOOL_LIST = (shown) => `mistral: the run did not carry the unit's tool list (enabled_tools=${shown}) — Vibe ran with other tools than the unit passed; the installed Vibe may be newer than this unit knows`;

test('through the tool: an export whose enabled_tools is not the profile\'s list is refused with the tool list\'s own text, once; a wrong shell keeps the policy text', async () => {
  const w = world((shell) => {
    const exp = toolExport(shell);
    exp.config.enabled_tools = ['read_file', 'grep'];
    return { export: exp, answer: 'finding: auth.js:1' };
  });
  const r = await w.review();
  assert.equal(r.isError, true);
  assert.equal(r.text, `Mistral error: ${TOOL_LIST('["read_file","grep"]')}`);
  assert.equal(w.spawns(), 1, 'never re-run');
  const shell = world((wrapper) => ({ export: toolExport(`${wrapper}.other`), answer: 'finding: auth.js:1' }));
  const s = await shell.review();
  assert.match(s.text, /mistral: the run did not carry the unit's policy \(tools\.bash\.shell=\S+shell\.sh\.other\) — VIBE_HOME was not honoured$/);
  assert.equal(shell.spawns(), 1);
});

// C: the session record names the requested plain id — Vibe ran its own entry of that name, whichever source says so.
test('the session record naming the plain id gets the own-entry text when the export names no other model; every other mismatch keeps its text', () => {
  const withJournal = (active, model) => {
    const exp = exportOf('review');
    exp.config.active_model = active;
    return extractResult({ stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, exp,
      { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT, journal: { model } });
  };
  // The export is fine, or names no model at all (probe 5): the session record is the one that names the model.
  for (const active of [ALIAS, '', null, 7]) {
    assert.throws(() => withJournal(active, REQUESTED), { message: OWN_ENTRY }, JSON.stringify(active));
    assert.throws(() => withJournal(active, 'mistral-medium-3.5'), { message: FALLBACK('mistral-medium-3.5') }, JSON.stringify(active));
  }
  // The export names a model: its name comes first, from either side of the plain id.
  assert.throws(() => withJournal('mistral-medium-3.5', REQUESTED), { message: FALLBACK('mistral-medium-3.5') });
  assert.throws(() => withJournal(REQUESTED, 'mistral-medium-3.5'), { message: OWN_ENTRY });
  // The vendor name Vibe sent is the model asked: no refusal from the record.
  assert.match(withJournal(ALIAS, 'mistral-large-4-0').text, /^finding: a\.js:1/);
});

// D: four more become spaces — the left-to-right and right-to-left marks, the Arabic letter mark and the byte-order mark —
// wherever Vibe's text is printed: a refusal, the footer, a policy value.
test('U+200E, U+200F, U+061C and U+FEFF become spaces in a warning refusal, the footer\'s outcome and a policy value; their neighbours are kept', () => {
  const marks = '\u{200e}\u{200f}\u{061c}\u{feff}';
  assert.throws(() => run('review', exportOf('review', { warnings: [{ message: `a${marks}b\u{200d}\u{2065}\u{061b}\u{fefe}c`, source: null }] })),
    { message: refusal('a    b\u{200d}\u{2065}\u{061b}\u{fefe}c') });
  assert.equal(run('review', exportOf('review', { outcome: `fin${marks}ished` })).footer,
    `_(vibe: model=${REQUESTED} · outcome=fin    ished · steps=40 · est. $0.00 · export=${KEPT})_`);
  const exp = exportOf('review');
  exp.config.outside_workdir = `\u{feff}deny${marks}`;
  assert.throws(() => run('review', exp), { message: policyRefusal('outside_workdir', ' deny    ') });
});

// A fleet home reached through a link: the wrapper is spelled one way, Vibe names its own files by the resolved one.
test('a warning sourced under the resolved spelling of the unit\'s home is refused, as under the wrapper\'s own', () => {
  const warn = (source) => exportOf('review', { warnings: [{ message: 'Config setting ignored: x', source }] });
  const at = (source, realHome) => () => extractResult(
    { stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, warn(source),
    { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT, ...(realHome === undefined ? {} : { realHome }) },
  );
  const refused = { message: /^mistral: Vibe reported a warning this unit does not know \(Config setting ignored: x\)/ };
  assert.throws(at('/real/fleet/vibe/review/config.toml', '/real/fleet/vibe/review'), refused);
  assert.throws(at(`${dirname(WRAPPER)}/config.toml`, '/real/fleet/vibe/review'), refused);
  // Without the resolved spelling the same source is a file elsewhere, counted; a relative or empty realHome adds nothing.
  for (const realHome of [undefined, '', 'vibe/review']) {
    assert.match(at('/real/fleet/vibe/review/config.toml', realHome)().footer, / · file-warnings=1 · export=/, String(realHome));
  }
  // A sibling of the resolved home is still outside it.
  assert.match(at('/real/fleet/vibe/review-x/f', '/real/fleet/vibe/review')().footer, / · file-warnings=1 · export=/);
});

// What the unit hands Vibe besides its home: the run's own directory (the prompt file, the output dir, TMPDIR).
test('a warning sourced under the run\'s own directory is refused; one beside it is counted', () => {
  const warn = (source) => exportOf('review', { warnings: [{ message: 'Could not read: x', source }] });
  const at = (source, ownDirs) => () => extractResult(
    { stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, warn(source),
    { requested: REQUESTED, profile: 'review', timeoutS: 1500, wrapper: WRAPPER, exportPath: KEPT, ownDirs },
  );
  const refused = { message: /^mistral: Vibe reported a warning this unit does not know \(Could not read: x\)/ };
  assert.throws(at('/runs/review-abc/prompt.md', ['/runs/review-abc']), refused);
  assert.throws(at('/real/runs/review-abc/session/meta.json', ['/runs/review-abc', '/real/runs/review-abc']), refused);
  assert.match(at('/runs/review-abcd/prompt.md', ['/runs/review-abc'])().footer, / · file-warnings=1 · export=/);
  assert.match(at('/runs/review-abc/prompt.md', ['runs/review-abc', ''])().footer, / · file-warnings=1 · export=/);
});
