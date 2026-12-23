// Tester pass on vibe-approval (spec git show 376fc0a:docs/superpowers/specs/2026-12-04-vibe-approval-design.md, Designs A–E and the two
// session rulings). Only what the implementer's files leave open: the boundary of «config is not an object», an empty
// warnings array, the home a review run actually sees (key, aliases, `--model` resolving to the home's own entry for every
// catalog id), the prompt the model is given, a denied-only export through the tool, and the homes ensureHome writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { extractResult } from '../units/mistral/adapter.mjs';
import { ensureHome } from '../units/mistral/home.mjs';
import { MISTRAL_MODELS } from '../units/mistral/models.js';
import { createUnitRuntime } from '../core/unit.mjs';

const REQUESTED = 'mistral-large-4-0-3';
const WRAPPER = '/fleet/vibe/review/shell.sh';
const FALLBACK = (ran) => `mistral: Vibe ran ${ran} instead of the requested ${REQUESTED} — the home's models list is stale or the alias is unknown; the answer is withheld`;

const finished = (extra = {}) => ({
  outcome: 'finished', stop_reason: null, error: null, session_id: 's', cost_usd: 0, steps: 3, exit_code: 0,
  usage: { input_tokens: 1, output_tokens: 1, cached_input_tokens: 0, total_tokens: 2 },
  config: { active_model: `omelette-${REQUESTED}`, outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enable_auto_approve: false, enabled_tools: ['read_file'], tools: { bash: { shell: WRAPPER } } },
  ...extra,
});
const run = (exp, profile = 'review') => extractResult({ stdout: 'finding: a.js:1', stderr: '', code: 0, killed: false }, exp,
  { requested: REQUESTED, profile, timeoutS: 1500, wrapper: WRAPPER, exportPath: '/k/e.json' });

/* ── ruling 1: «config is not an object» ──────────────────────────────────────── */

test('a run Vibe did not start: config absent, a string or a number counts as not an object; an empty object does not', () => {
  const line = { message: 'Unknown model: x', code: null };
  for (const config of [undefined, 'x', 7, false]) {
    const exp = { outcome: 'usage_error', error: line, exit_code: 1 };
    if (config !== undefined) exp.config = config;
    for (const profile of ['review', 'repro']) {
      assert.throws(() => run(exp, profile), { message: 'mistral: Vibe did not start the run (Unknown model: x) — outcome=usage_error' }, `${profile} config=${JSON.stringify(config)}`);
    }
  }
  // An object, however empty, is a config: the model check names what the export does not name, Vibe's line or not.
  assert.throws(() => run({ outcome: 'usage_error', error: line, config: {}, exit_code: 1 }), { message: FALLBACK('a model export.json does not name') });
  // An error that is no object carries no line to show: today's refusal.
  assert.throws(() => run({ outcome: 'usage_error', error: 'Unknown model', config: null, exit_code: 1 }), { message: FALLBACK('a model export.json does not name') });
});

test('an empty warnings array is no warning: returned, no denied= in the footer', () => {
  const r = run(finished({ warnings: [] }));
  assert.equal(r.footer, '_(vibe: model=mistral-large-4-0-3 · outcome=finished · steps=3 · est. $0.00 · export=/k/e.json)_');
});

/* ── the tool, through a fake vibe ────────────────────────────────────────────── */

const BASE = mkdtempSync(join(tmpdir(), 'omelette-mistral-approval-t-'));
const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { appendFileSync, readFileSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll("$MODEL", opt("--model")));',
  'appendFileSync(sc.record, JSON.stringify({ argv, prompt: readFileSync(opt("--prompt-file"), "utf8"), homeConfig: readFileSync(join(process.env.VIBE_HOME, "config.toml"), "utf8") }) + "\\n");',
  'writeFileSync(join(opt("--output-dir"), "export.json"), JSON.stringify(fill(sc.export)));',
  'process.stdout.write(sc.answer);',
].join('\n'));

let n = 0;
function world(editExport = () => {}) {
  const root = join(BASE, `w${++n}`);
  const home = join(root, 'home');
  const fleet = join(home, '.omelette');
  const work = join(root, 'work');
  mkdirSync(fleet, { recursive: true });
  mkdirSync(work);
  writeFileSync(join(work, 'auth.js'), 'module.exports = 1;\n');
  const record = join(root, 'record.jsonl');
  const exp = {
    outcome: 'finished', stop_reason: null, error: null, session_id: null, usage: null, cost_usd: 0, steps: 2, exit_code: 0,
    config: { active_model: '$MODEL', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enable_auto_approve: false, enabled_tools: ['read_file'], tools: { bash: { shell: join(fleet, 'vibe', 'review', 'shell.sh') } } },
  };
  editExport(exp);
  const scenarioPath = join(root, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify({ record, export: exp, answer: 'finding: auth.js:1' }));
  const env = { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath };
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [FAKE, scenarioPath, ...o.args] }) }) } : t)),
  }, { env });
  const spawns = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return { work, fleet, spawns, review: (args = {}) => rt.callTool('mistral_security_review', { prompt: 'find the auth bug', cwd: work, ...args }) };
}

test('every catalog id: --model is an alias the home the run saw defines, the home forbids auto-approve, the footer keeps the plain id', async () => {
  for (const m of MISTRAL_MODELS) {
    const w = world();
    const r = await w.review({ model: m.id });
    assert.equal(r.isError, undefined, `${m.id}: ${r.text}`);
    const [s] = w.spawns();
    const asked = s.argv[s.argv.indexOf('--model') + 1];
    assert.equal(asked, `omelette-${m.id}`, m.id);
    const lines = s.homeConfig.split('\n');
    assert.ok(lines.some((l) => l.includes(`alias = "${asked}"`)), `${m.id}: the home the run saw has no entry for ${asked}`);
    assert.ok(lines.includes('enable_auto_approve = false'), m.id);
    assert.ok(!lines.some((l) => /show_greeting/.test(l)), m.id);
    assert.match(r.text, new RegExp(`_\\(vibe: model=${m.id.replace(/\./g, '\\.')} · `), m.id);
    assert.ok(!s.argv.includes('--agent'), `${m.id}: a review never passes --agent`);
  }
});

test('the prompt the model is given names read_file, says a directory is listed and that there is no search tool, and offers no grep', async () => {
  const w = world();
  assert.equal((await w.review({ prompt: 'BRIEF-MARKER' })).isError, undefined);
  const { prompt } = w.spawns()[0];
  assert.ok(prompt.endsWith('BRIEF-MARKER'));
  assert.match(prompt, /read_file/);
  assert.match(prompt, /director(y|ies)/i);
  assert.match(prompt, /no search\s+tool/i);
  assert.doesNotMatch(prompt, /\bgrep\b/i);
});

test('through the tool: an export holding only denied tool calls is returned, ` · denied=2 · export=` in the footer, one spawn', async () => {
  const denied = (src) => ({ message: `Tool call denied: ${src} (Tool execution denied by approval policy)`, source: src });
  const w = world((e) => { e.warnings = [denied('file_system.bash'), denied('skill')]; });
  const r = await w.review();
  assert.equal(r.isError, undefined, r.text);
  assert.match(r.text, /^finding: auth\.js:1\n\n_\(vibe: model=mistral-large-4-0-3 · outcome=finished · steps=2 · est\. \$0\.00 · denied=2 · export=\S+\)_/);
  assert.equal(w.spawns().length, 1);
});

/* ── ensureHome on disk, both profiles ───────────────────────────────────────── */

test('ensureHome: the review home on disk forbids auto-approve, the repro home does not carry the key; neither has show_greeting; both alias with the prefix', () => {
  const fleet = mkdtempSync(join(BASE, 'homes-'));
  for (const profile of ['review', 'repro']) {
    const { dir } = ensureHome({ home: fleet, profile, models: MISTRAL_MODELS, version: '9.9.9' });
    const lines = readFileSync(join(dir, 'config.toml'), 'utf8').split('\n');
    assert.equal(lines.includes('enable_auto_approve = false'), profile === 'review', profile);
    assert.ok(!lines.some((l) => /enable_auto_approve/.test(l) && profile === 'repro'), profile);
    assert.ok(!lines.some((l) => /show_greeting/.test(l)), profile);
    assert.ok(lines.includes('active_model = "omelette-mistral-large-4-0-3"'), profile);
    const aliases = lines.flatMap((l) => { const mm = /\balias = "([^"]*)"/.exec(l); return mm ? [mm[1]] : []; });
    assert.equal(aliases.length, MISTRAL_MODELS.length, profile);
    assert.ok(aliases.every((a) => a.startsWith('omelette-')), profile);
  }
});

/* ── amendment 2, second round: what the text from Vibe may carry, and which refusals are re-run ─────────────────────── */

const policyRefusal = (key, shown) => `mistral: the run did not carry the unit's policy (${key}=${shown}) — VIBE_HOME was not honoured`;
const warningRefusal = (shown) => `mistral: Vibe reported a warning this unit does not know (${shown}) — the answer is withheld; a setting the unit passed may have been ignored, and the installed Vibe may be newer than this unit knows`;
const withWarning = (message) => finished({ warnings: [{ message, source: null }] });

test('vibeText, every BMP code unit: exactly what core/log.mjs calls invisible becomes a space; no other is touched; an astral tag character does too', () => {
  // Debt U6.4: the zero-width characters, the soft hyphen and the rest of INVISIBLE_CHARS with them.
  const unsafe = (c) => c <= 0x1f || (c >= 0x7f && c <= 0x9f) || c === 0xad || c === 0x061c || c === 0x180e || (c >= 0x200b && c <= 0x200f)
    || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x2064) || (c >= 0x2066 && c <= 0x2069) || c === 0xfeff || (c >= 0xfff9 && c <= 0xfffb);
  for (let from = 0; from < 0x10000; from += 190) {
    const units = [];
    for (let c = from; c < Math.min(from + 190, 0x10000); c++) units.push(c);
    const sent = 'm' + String.fromCharCode(...units);
    const want = 'm' + String.fromCharCode(...units.map((c) => (unsafe(c) ? 0x20 : c)));
    assert.throws(() => run(withWarning(sent)), { message: warningRefusal(want) }, `from U+${from.toString(16)}`);
  }
  assert.throws(() => run(withWarning('a\u{e0041}b')), { message: warningRefusal('a b') });
});

test('vibeText: a message of exactly 200 units is printed whole, of 201 cut to 200; 10 MB is cut to 200 whether it is text, controls or an object holding it', () => {
  assert.throws(() => run(withWarning('z'.repeat(200))), { message: warningRefusal('z'.repeat(200)) });
  assert.throws(() => run(withWarning('z'.repeat(201))), { message: warningRefusal('z'.repeat(200)) });
  // 200 units ending in a whole pair: nothing to drop; 201 with the pair across the cut: one unit dropped, the head kept.
  assert.throws(() => run(withWarning('z'.repeat(198) + '\u{1F600}')), { message: warningRefusal('z'.repeat(198) + '\u{1F600}') });
  assert.throws(() => run(withWarning('z'.repeat(199) + '\u{1F600}')), { message: warningRefusal('z'.repeat(199)) });
  const big = 10 * 1024 * 1024;
  for (const [sent, shown] of [['y'.repeat(big), 'y'.repeat(200)], ['\u0000'.repeat(big), ' '.repeat(200)], ['\u{1F600}'.repeat(big / 4), '\u{1F600}'.repeat(100)]]) {
    assert.throws(() => run(withWarning(sent)), { message: warningRefusal(shown) });
  }
  const exp = finished();
  exp.config.enable_mcp = { a: 'x'.repeat(big) };
  assert.throws(() => run(exp), { message: policyRefusal('enable_mcp', `{"a":"${'x'.repeat(194)}`) });
});

test('vibeText on a policy value: a number, null, a boolean, an array and an object as their JSON, the JSON itself made safe; what JSON cannot say is non-text value', () => {
  const cases = [
    ['enable_mcp', 0, '0'],
    ['enable_mcp', 1.5, '1.5'],
    ['enable_mcp', null, 'null'],
    ['enable_mcp', true, 'true'],
    ['enable_connectors', [1, 'a\nb'], '[1,"a\\nb"]'],
    // JSON.stringify leaves U+2028 and the bidi controls raw (it escapes C0): they go after it, in keys and values.
    ['enable_connectors', { ['k' + String.fromCharCode(0x2028)]: 'p' + String.fromCharCode(0x2029) + 'q' + String.fromCharCode(0x202e) + 'R' }, '{"k ":"p q R"}'],
    ['outside_workdir', '', ''],
    ['outside_workdir', {}, '{}'],
    ['enable_auto_approve', 'false', 'false'],
    ['enable_mcp', 10n, 'non-text value'],
    ['enable_mcp', Symbol('s'), 'non-text value'],
    ['enable_mcp', () => 1, 'non-text value'],
    ['enable_mcp', { toJSON: () => undefined }, 'non-text value'],
    ['enable_mcp', { toJSON() { throw new Error('boom'); } }, 'non-text value'],
    ['enable_mcp', { get g() { throw new Error('boom'); } }, 'non-text value'],
    ['enable_mcp', { toString() { throw new Error('boom'); }, valueOf() { throw new Error('boom'); }, a: 1 }, '{"a":1}'],
  ];
  for (const [key, value, shown] of cases) {
    const exp = finished();
    exp.config[key] = value;
    assert.throws(() => run(exp), { message: policyRefusal(key, shown) }, `${key}=${typeof value}`);
  }
});

test('the policy echo: an absent, null, mis-cased or repeated enabled_tools is refused for both profiles, absent said as absent', () => {
  // Amendment 3: the tool list's refusal has its own text, which does not blame the home.
  const toolListRefusal = (shown) => `mistral: the run did not carry the unit's tool list (enabled_tools=${shown}) — Vibe ran with other tools than the unit passed; the installed Vibe may be newer than this unit knows`;
  const cases = [[undefined, 'absent'], [null, 'null'], [['Read_file'], '["Read_file"]'], [[['read_file']], '[["read_file"]]'], [['read_file', 'read_file'], '["read_file","read_file"]']];
  for (const [value, shown] of cases) {
    const exp = finished();
    if (value === undefined) delete exp.config.enabled_tools; else exp.config.enabled_tools = value;
    assert.throws(() => run(exp), { message: toolListRefusal(shown) }, `review ${shown}`);
  }
  const repro = finished();
  delete repro.config.enable_auto_approve;
  repro.config.enabled_tools = ['bash'];
  assert.match(run(repro, 'repro').text, /^finding: a\.js:1/);
  delete repro.config.enabled_tools;
  assert.throws(() => run(repro, 'repro'), { message: toolListRefusal('absent') });
  repro.config.enabled_tools = ['bash', 'bash'];
  assert.throws(() => run(repro, 'repro'), { message: toolListRefusal('["bash","bash"]') });
});

test('three kinds of warning: one unknown among denied and file warnings refuses, naming it, whatever its place; the same list without it counts both kinds', () => {
  const denied = { message: 'Tool call denied: file_system.bash (Tool execution denied by approval policy)', source: 'file_system.bash' };
  const unloaded = { message: 'Failed to load: Invalid YAML frontmatter', source: '/p/.agents/skills/x/SKILL.md' };
  // Amendment 3: a warning is told by its source — this one names a file under the unit's home (WRAPPER's directory).
  const unknown = { message: 'Failed to load but not as Vibe says', source: '/fleet/vibe/review/config.toml' };
  for (const at of [0, 2, 4]) {
    const warnings = [denied, unloaded, denied, unloaded];
    warnings.splice(at, 0, unknown);
    assert.throws(() => run(finished({ warnings })), { message: warningRefusal(unknown.message) }, `at ${at}`);
  }
  const r = run(finished({ warnings: [unloaded, denied, denied, unloaded, unloaded] }));
  assert.match(r.footer, / · est\. \$0\.00 · denied=2 · file-warnings=3 · export=\/k\/e\.json\)_$/);
  // The source is the whole test: a leading space or another case in the message is still a file warning; a source that
  // is not an absolute path refuses, whatever the message opens with.
  assert.match(run(finished({ warnings: [{ ...unloaded, message: ' Failed to load: x' }] })).footer, / · file-warnings=1 · export=/);
  assert.match(run(finished({ warnings: [{ ...unloaded, message: 'FAILED TO LOAD: x' }] })).footer, / · file-warnings=1 · export=/);
  assert.throws(() => run(finished({ warnings: [{ message: 'Failed to load:', source: ' ' }] })), { message: warningRefusal('Failed to load:') });
});

/* ── through the tool: which refusals are re-run ──────────────────────────────────────────────────────────────────── */

const BASE2 = mkdtempSync(join(tmpdir(), 'omelette-mistral-approval-t2-'));
const FAKE2 = join(BASE2, 'fake-vibe.mjs');
writeFileSync(FAKE2, [
  'import { appendFileSync, readFileSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'appendFileSync(sc.record, "spawn\\n");',
  'if (sc.export) writeFileSync(join(opt("--output-dir"), "export.json"), JSON.stringify(sc.export).replaceAll("$MODEL", opt("--model")));',
  'if (sc.stderr) process.stderr.write(sc.stderr);',
  'process.stdout.write(sc.answer ?? "");',
  'process.exitCode = sc.code ?? 0;',
].join('\n'));

let n2 = 0;
/** `edit(exp)` changes the default export (a finished, policy-carrying review); `extra` adds scenario fields (a null `export`, stderr, code, answer). */
function world2(edit = () => {}, extra = {}) {
  const root = join(BASE2, `w${++n2}`);
  const home = join(root, 'home');
  const fleet = join(home, '.omelette');
  const work = join(root, 'work');
  mkdirSync(fleet, { recursive: true });
  mkdirSync(work);
  writeFileSync(join(work, 'auth.js'), 'module.exports = 1;\n');
  const record = join(root, 'record');
  const exp = finished({ session_id: null });
  exp.config.active_model = '$MODEL';
  exp.config.tools.bash.shell = join(fleet, 'vibe', 'review', 'shell.sh');
  edit(exp);
  const scenarioPath = join(root, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify({ record, export: exp, answer: 'finding: auth.js:1', ...extra }));
  const logs = [];
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, log: (m) => logs.push(m), spawn: (o) => ctx.spawn({ ...o, args: [FAKE2, scenarioPath, ...o.args] }) }) } : t)),
  }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath } });
  return {
    logs,
    spawns: () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).length : 0),
    review: () => rt.callTool('mistral_security_review', { prompt: 'find the auth bug', cwd: work }),
  };
}

const BACKEND_OPENING = "mistral: Vibe's backend failed";
const NEVER_RERUN_PHRASES = ['did not start the run', 'instead of the requested', "instead of the home's alias", "did not carry the unit's policy",
  'reported a warning this unit does not know', 'produced no answer', 'left no record', 'sign in through the browser', 'not found in PATH',
  'output capped', 'output exceeded', 'hard-killed', 'cancelled by the client'];

test('through the tool: a backend failure whose message holds every never-re-run phrase is still run twice, its text kept', async () => {
  // The message is cut to 200 characters in the refusal: the phrases go in two runs.
  for (const phrases of [NEVER_RERUN_PHRASES.slice(0, 6), NEVER_RERUN_PHRASES.slice(6)]) {
    const message = phrases.join(' / ');
    assert.ok(message.length <= 200);
    const w = world2((e) => { e.outcome = 'infrastructure_failure'; e.error = { code: 'backend_error', message }; });
    const r = await w.review();
    assert.equal(r.isError, true);
    assert.equal(r.text, `Mistral error: ${BACKEND_OPENING} (${message}) — retried`);
    assert.equal(w.spawns(), 2, message);
  }
});

test('through the tool: a never-re-run refusal whose Vibe text holds the backend opening is run once — a warning, a model, an empty answer\'s outcome, a no-record stderr', async () => {
  const bait = `${BACKEND_OPENING} (x) — retried`;
  const cases = [
    ['warning', (e) => { e.warnings = [{ message: bait, source: null }]; }, {}, warningRefusal(bait)],
    ['model', (e) => { e.config.active_model = bait; }, {}, `mistral: Vibe ran ${bait} instead of the requested ${REQUESTED} — the home's models list is stale or the alias is unknown; the answer is withheld`],
    ['no answer', (e) => { e.outcome = bait; }, { answer: '' }, `mistral: produced no answer (outcome=${bait}, exit=0)`],
    ['no record', () => {}, { export: null, stderr: bait, code: 1 }, null],
  ];
  for (const [label, edit, extra, text] of cases) {
    const w = world2(edit, extra);
    const r = await w.review();
    assert.equal(r.isError, true, label);
    if (text) assert.equal(r.text, `Mistral error: ${text}`, label);
    else assert.ok(r.text.endsWith(`; stderr: ${bait}`), r.text);
    assert.equal(w.spawns(), 1, `${label}: not re-run`);
  }
});

test('through the tool: stderr of exactly 200 units is printed whole, of 201 its last 200; a pair ending the stderr is kept; the backend opening in it is no retry', async () => {
  const tail = async (stderr) => {
    const w = world2(() => {}, { export: null, stderr, code: 1 });
    const r = await w.review();
    assert.equal(w.spawns(), 1);
    return r.text.slice(r.text.indexOf('; stderr: ') + '; stderr: '.length);
  };
  assert.equal(await tail('a'.repeat(200)), 'a'.repeat(200));
  assert.equal(await tail('b' + 'a'.repeat(200)), 'a'.repeat(200));
  assert.equal(await tail('b'.repeat(300) + '\u{1F600}'), 'b'.repeat(198) + '\u{1F600}');
  assert.equal(await tail('b'.repeat(200) + '\u{1F600}'), 'b'.repeat(198) + '\u{1F600}');
  assert.equal(await tail(`${'b'.repeat(300)}\u{1F600}${'c'.repeat(198)}`), `\u{1F600}${'c'.repeat(198)}`);
  assert.equal(await tail(`${'b'.repeat(300)}\u{1F600}${'c'.repeat(199)}`), 'c'.repeat(199));
  assert.equal(await tail(`\u0000${'e'.repeat(198)}\u001f`), ` ${'e'.repeat(198)} `);
});

test('through the tool: the log line of a run prints the cost and the token counts as it prints steps — a finite number as it is, anything else made safe; Infinity is no number', async () => {
  const w = world2((e) => {
    e.cost_usd = 'c\u001b[2J';
    e.steps = 0.5;
    e.usage = { input_tokens: 'i\u0085', cached_input_tokens: { toString: 'x' }, output_tokens: null };
  });
  assert.equal((await w.review()).isError, undefined);
  assert.equal(w.logs.find((l) => l.startsWith('vibe done · ')), 'vibe done · outcome=finished · exit=0 · steps=0.5 · est. $c [2J · tokens in=i  (cached {"toString":"x"}) out=null');
  const ok = world2((e) => { e.cost_usd = 0.25; e.usage = { input_tokens: 7, cached_input_tokens: 3, output_tokens: 1 }; });
  await ok.review();
  assert.match(ok.logs.find((l) => l.startsWith('vibe done · ')), /· est\. \$0\.25 · tokens in=7 \(cached 3\) out=1$/);
  // JSON can carry 1e999, which parses to Infinity: not a number to print as it is.
  assert.match(run(finished({ steps: Infinity })).footer, / · steps=null · /);
});
