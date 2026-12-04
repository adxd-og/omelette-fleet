// Tester pass on vibe-approval (spec docs/superpowers/specs/2026-12-04-vibe-approval-design.md, Designs A–E and the two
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
