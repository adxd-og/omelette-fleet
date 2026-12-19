// 1.17.1 (spec .omelette/specs/2026-12-19-gemini-slugs-design.md, Task 1 and Task 2): agy refuses the catalog's
// display-name ids since its display names lost the generation number (2026-12-19), so the unit hands agy each
// entry's slug — the first column of `agy models` — and keeps the id everywhere else. Through the unit, with a
// stub spawn standing in for agy: no agy runs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const answer = () => Promise.resolve({ stdout: JSON.stringify({ status: 'SUCCESS', response: 'answer' }), stderr: '', code: 0, signal: null, killed: false, capped: false });

/** A runtime over the gemini unit whose spawns are recorded and answered; `records` are what the status feed gets. */
function world(config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-slugs-'));
  made.push(dir);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const spawns = [];
  const records = [];
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => { spawns.push(o.args); return answer(); } }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath }, onResult: (r) => records.push(r) },
  );
  return { rt, spawns, records };
}

const modelArg = (argv) => (argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null);

// The spec's table, Task 1: the id (unchanged) and the slug agy receives. The three Hydrogen rows left with Hydrogen
// (2026-12-19, spec 2026-12-19-drop-gpt-oss-design.md, Task 2); Helium's are below.
const SLUGS = [
  ['Gemini 4 Neon (Low)', 'gemini-4-neon-low'],
  ['Gemini 4 Neon (Medium)', 'gemini-4-neon-medium'],
  ['Gemini 4 Neon (High)', 'gemini-4-neon-high'],
  ['Gemini 4 Neon (XHigh)', 'gemini-4-neon-xhigh'],
  ['Gemini 4 Carbon (Medium)', 'gemini-4-carbon-medium'],
  ['Gemini 4 Carbon (High)', 'gemini-4-carbon-high'],
  ['Claude Opus 5.5 (High)', 'claude-opus-5-5-high'],
  ['Claude Opus 5.5 (Medium)', 'claude-opus-5-5-medium'],
  ['Claude Sonnet 5.5 (High)', 'claude-sonnet-5-5-high'],
  ['Claude Sonnet 5.5 (Medium)', 'claude-sonnet-5-5-medium'],
];

test('a call on the shipped default Gemini Helium (High) spawns agy with --model gemini-helium-high, and the feed keeps the id', async () => {
  // The fleet default is the shipped example's gemini.model: the unit has no built-in one.
  const shipped = JSON.parse(readFileSync(new URL('../examples/fleet.config.json', import.meta.url), 'utf8')).units.gemini.model;
  assert.equal(shipped, 'Gemini Helium (High)');
  const { rt, spawns, records } = world({ model: shipped });
  const r = await rt.callTool('gemini_research', { prompt: 'q' });
  assert.ok(!r.isError, r.text);
  assert.deepEqual(spawns.map(modelArg), ['gemini-helium-high']);
  assert.equal(records.at(-1).model, 'Gemini Helium (High)');
});

test('every id of the spec\'s table, named in the call, reaches agy as its slug — Gemini 4 Neon (High) as gemini-4-neon-high', async () => {
  for (const [id, slug] of SLUGS) {
    const { rt, spawns } = world();
    const r = await rt.callTool('gemini_research', { prompt: 'q', model: id });
    assert.ok(!r.isError, `${id}: ${r.text}`);
    assert.deepEqual(spawns.map(modelArg), [slug], id);
  }
});

// 2026-12-19 (spec .omelette/specs/2026-12-19-drop-gpt-oss-design.md, Task 1): GPT-OSS 120B left the catalog. The
// slugless-id fallback this file pinned through it is slugOf's own test now (tester-slugs-pass2.test.mjs).
test('GPT-OSS 120B (Medium) has left: gemini_models does not list it, and every tool that takes `model` refuses it before any spawn', async () => {
  const { rt, spawns } = world();
  const models = await rt.callTool('gemini_models', {});
  assert.ok(!models.isError, models.text);
  assert.ok(!models.text.includes('GPT-OSS'), models.text);
  for (const [tool, args] of [
    ['gemini_research', { prompt: 'q' }],
    ['gemini_image', { prompt: 'a cat' }],
    ['gemini_deep_research', { question: 'why' }],
    ['gemini_test', { prompt: 'test it', cwd: tmpdir(), patch: join(tmpdir(), 'p.patch'), testCommand: ['node', '--test'] }],
  ]) {
    const r = await rt.callTool(tool, { ...args, model: 'GPT-OSS 120B (Medium)' });
    assert.equal(r.isError, true, tool);
    assert.ok(r.text.startsWith('Error: unknown model "GPT-OSS 120B (Medium)". Allowed: '), tool + ': ' + r.text);
  }
  assert.equal(spawns.length, 0);
});

// Task 2: Helium enters the catalog at four levels, with no role.
const HELIUM = [
  ['Gemini Helium (Low)', 'gemini-helium-low'],
  ['Gemini Helium (Medium)', 'gemini-helium-medium'],
  ['Gemini Helium (High)', 'gemini-helium-high'],
  ['Gemini Helium (XHigh)', 'gemini-helium-xhigh'],
];

test('gemini_models lists the four Helium ids', async () => {
  const { rt, spawns } = world();
  const r = await rt.callTool('gemini_models', {});
  assert.ok(!r.isError, r.text);
  for (const [id] of HELIUM) assert.ok(r.text.includes(`• ${id}  [`), id);
  assert.equal(spawns.length, 0);
});

test('a call naming Gemini Helium (High) spawns agy with gemini-helium-high, and each other level with its slug', async () => {
  for (const [id, slug] of HELIUM) {
    const { rt, spawns } = world();
    const r = await rt.callTool('gemini_research', { prompt: 'q', model: id });
    assert.ok(!r.isError, `${id}: ${r.text}`);
    assert.deepEqual(spawns.map(modelArg), [slug], id);
  }
});
