// Independent tests for the 2026-12-19 catalog change (spec .omelette/specs/2026-12-19-drop-gpt-oss-design.md,
// Tasks 1 and 2): GPT-OSS 120B left, Gemini Helium replaced Gemini 4 Hydrogen. What the author's tests leave open:
// gemini_test and a configured testModel meeting a left id, an operator whose config still names GPT-OSS or Hydrogen,
// no served surface routing a caller to a left model, and the CLI's own `set` example naming a live id.
// Through the unit with a stub spawn and through the CLI: no agy runs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { GEMINI_MODELS, GUIDE, isAllowedModel } from '../units/gemini/models.js';
import { createUnitRuntime } from '../core/unit.mjs';

const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const ok = (over) => Promise.resolve({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, ...over });

function world(config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-droposs-'));
  made.push(dir);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const spawns = [];
  const stub = (o) => {
    spawns.push(o.args);
    const prompt = o.args[o.args.indexOf('-p') + 1] || '';
    if (/Decompose the following research question/.test(prompt)) {
      return ok({ stdout: JSON.stringify({ status: 'SUCCESS', response: '{"subquestions":["alpha"]}', structured_output: { subquestions: ['alpha'] } }) });
    }
    return ok({ stdout: JSON.stringify({ status: 'SUCCESS', response: '## Summary\nthe answer' }) });
  };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: stub }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  return { rt, spawns, dir };
}
const modelArg = (argv) => (argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null);
const TEST_ARGS = () => ({ prompt: 'test it', cwd: tmpdir(), patch: join(tmpdir(), 'p.patch'), testCommand: ['node', '--test'] });

test('gemini_test refuses a Gemini 4 Hydrogen id named in the call, with the Helium ids offered, before any spawn', async () => {
  const { rt, spawns } = world();
  for (const id of ['Gemini 4 Hydrogen (Low)', 'Gemini 4 Hydrogen (Medium)', 'Gemini 4 Hydrogen (High)']) {
    const r = await rt.callTool('gemini_test', { ...TEST_ARGS(), model: id });
    assert.equal(r.isError, true, id);
    assert.ok(r.text.startsWith(`Error: unknown model "${id}". Allowed: `), r.text);
    const allowed = r.text.slice(r.text.indexOf('Allowed:'));
    for (const h of ['Gemini Helium (Low)', 'Gemini Helium (Medium)', 'Gemini Helium (High)', 'Gemini Helium (XHigh)']) assert.ok(allowed.includes(h), h);
    assert.ok(!allowed.includes('Hydrogen') && !allowed.includes('GPT-OSS'), allowed);
  }
  assert.equal(spawns.length, 0);
});

test('a configured gemini.testModel naming a model that left (Hydrogen, GPT-OSS) is refused by gemini_test before any spawn', { skip: process.platform !== 'darwin' && 'gemini_test refuses for the platform first off macOS' }, async () => {
  const was = process.env.OMELETTE_ALLOW_REPRO;
  process.env.OMELETTE_ALLOW_REPRO = '1';
  after(() => { if (was === undefined) delete process.env.OMELETTE_ALLOW_REPRO; else process.env.OMELETTE_ALLOW_REPRO = was; });
  for (const testModel of ['Gemini 4 Hydrogen (High)', 'GPT-OSS 120B (Medium)']) {
    const { rt, spawns } = world({ testModel });
    const r = await rt.callTool('gemini_test', TEST_ARGS());
    assert.equal(r.isError, true, testModel);
    assert.ok(r.text.includes(`gemini.testModel "${testModel}" is not in the catalog`), r.text);
    assert.equal(spawns.length, 0, testModel);
  }
});

test('an operator whose gemini.model still names GPT-OSS 120B: agy\'s default (no --model) on research and image, the Helium stages on deep research', async () => {
  const stale = 'GPT-OSS 120B (Medium)';
  const { rt, spawns } = world({ model: stale });
  // gemini_image's answer is an error here (the stub saves no image); only what agy was asked matters.
  await rt.callTool('gemini_research', { prompt: 'q' });
  await rt.callTool('gemini_image', { prompt: 'a cat' });
  assert.equal(spawns.length, 2);
  for (const argv of spawns) assert.equal(modelArg(argv), null, 'no --model: the vendor default applies');
  const deep = world({ model: stale });
  const d = await deep.rt.callTool('gemini_deep_research', { question: 'why' });
  assert.ok(!d.isError, d.text);
  assert.deepEqual([...new Set(deep.spawns.map(modelArg))].sort(), ['gemini-helium-high', 'gemini-helium-medium']);
});

test('a Hydrogen id and a GPT-OSS id are not allowed models, and no catalog entry carries either family or an id with no slug', () => {
  for (const id of ['Gemini 4 Hydrogen (Low)', 'Gemini 4 Hydrogen (Medium)', 'Gemini 4 Hydrogen (High)', 'GPT-OSS 120B (Medium)']) assert.equal(isAllowedModel(id), false, id);
  assert.deepEqual([...new Set(GEMINI_MODELS.map((m) => m.family))].sort(), ['claude', 'gemini']);
  for (const m of GEMINI_MODELS) assert.ok(m.slug, m.id + ' has no slug');
  assert.ok(!GEMINI_MODELS.some((m) => /hydrogen|gpt-oss/i.test(m.id)));
});

test('nothing the unit serves routes a caller to GPT-OSS or Hydrogen: the model cheat-sheet, the guide, every tool description, every enum', async () => {
  const { rt, spawns } = world();
  const models = await rt.callTool('gemini_models', {});
  assert.ok(!models.isError, models.text);
  const served = [models.text, GUIDE];
  for (const t of rt.tools) {
    served.push(t.description || '');
    for (const p of Object.values(t.inputSchema?.properties || {})) served.push(p.description || '', ...(p.enum || []));
  }
  for (const s of served) {
    assert.ok(!/hydrogen/i.test(s), 'Hydrogen served: ' + (s.match(/.{40}hydrogen.{40}/i)?.[0] ?? s.slice(0, 80)));
    assert.ok(!/gpt-oss/i.test(s), 'GPT-OSS served: ' + (s.match(/.{40}gpt-oss.{40}/i)?.[0] ?? s.slice(0, 80)));
  }
  assert.equal(spawns.length, 0);
});

test('no Helium entry carries a number outside its "measured" sentences or the date of "not measured": every figure measured on Hydrogen left with it, XHigh included', () => {
  const helium = GEMINI_MODELS.filter((m) => m.id.startsWith('Gemini Helium'));
  assert.equal(helium.length, 4);
  for (const m of helium) {
    const text = (m.useFor + ' ' + m.avoid).replace(/Measured by the fleet on agy 1\.6\.1 \(round four, 2026-12-19, docs\/MEASUREMENTS\.md\): .*? No public figure cited\./, '')
      .replace('agy 1.6.2 gives it no page-reading tool (measured 2026-12-22)', '').replaceAll('2026-12-19', '');
    assert.doesNotMatch(text, /\d/, m.id + ': ' + text);
  }
});

test('the CLI help\'s `set ... gemini.model=` example names an id the catalog allows', () => {
  const r = spawnSync(process.execPath, [new URL('../bin/omelette-fleet.mjs', import.meta.url).pathname, '--help'], {
    encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, OMELETTE_UPDATE_CHECK: '0', HOME: tmpdir() },
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /gemini\.model="([^"]+)"/.exec(out);
  assert.ok(m, out);
  assert.equal(isAllowedModel(m[1]), true, m[1]);
});
