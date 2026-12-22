// 1.17.1 second tester (spec .omelette/specs/2026-12-19-gemini-slugs-design.md, Tasks 1 and 2). Rows the author's
// gemini-slugs.test.mjs leaves open: Helium and the slug on deep research and gemini_image with the feed keeping the
// id, a padded id never reaching agy as a display name, the Helium rows of gemini_models (no role, no benchmark figure),
// Helium in every served `model` enum, and the defaults left alone. Through the unit with a stub spawn: no agy runs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { GEMINI_MODELS, slugOf } from '../units/gemini/models.js';
import { createUnitRuntime } from '../core/unit.mjs';

const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const ok = (over) => Promise.resolve({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, ...over });

function world(config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-slugs-p2-'));
  made.push(dir);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const spawns = [];
  const records = [];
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
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath }, onResult: (r) => records.push(r) },
  );
  return { rt, spawns, records };
}
const modelArg = (argv) => (argv.includes('--model') ? argv[argv.indexOf('--model') + 1] : null);
const DISPLAY_IDS = GEMINI_MODELS.filter((m) => m.slug).map((m) => m.id);

test('Helium (XHigh) on gemini_deep_research: every stage gets the slug, and the feed names the id', async () => {
  const { rt, spawns, records } = world();
  const r = await rt.callTool('gemini_deep_research', { question: 'why', model: 'Gemini Helium (XHigh)' });
  assert.ok(!r.isError, r.text);
  assert.ok(spawns.length >= 3);
  assert.deepEqual([...new Set(spawns.map(modelArg))], ['gemini-helium-xhigh']);
  assert.equal(records.at(-1).model, 'Gemini Helium (XHigh)');
});

test('Helium (Low) on gemini_image: agy gets the slug', async () => {
  const { rt, spawns } = world();
  await rt.callTool('gemini_image', { prompt: 'a cat', model: 'Gemini Helium (Low)' });
  assert.ok(spawns.length >= 1);
  assert.equal(modelArg(spawns[0]), 'gemini-helium-low');
});

test('a configured Helium default is run by its slug on research, and the feed keeps the id', async () => {
  const { rt, spawns, records } = world({ model: 'Gemini Helium (Medium)' });
  const r = await rt.callTool('gemini_research', { prompt: 'q' });
  assert.ok(!r.isError, r.text);
  assert.deepEqual(spawns.map(modelArg), ['gemini-helium-medium']);
  assert.equal(records.at(-1).model, 'Gemini Helium (Medium)');
});

test('an id padded with whitespace never reaches agy as a display name: refused, or run by the slug', async () => {
  const { rt, spawns } = world();
  const r = await rt.callTool('gemini_research', { prompt: 'q', model: '  Gemini 4 Neon (High)  ' });
  if (r.isError) assert.equal(spawns.length, 0);
  else assert.deepEqual(spawns.map(modelArg), ['gemini-4-neon-high']);
});

test('no research on any catalog id hands agy a display name that has a slug', async () => {
  for (const m of GEMINI_MODELS) {
    const { rt, spawns } = world();
    const r = await rt.callTool('gemini_research', { prompt: 'q', model: m.id });
    assert.ok(!r.isError, `${m.id}: ${r.text}`);
    const sent = modelArg(spawns[0]);
    assert.ok(!DISPLAY_IDS.includes(sent), `${m.id} went to agy as the display name`);
    assert.match(sent, /^[a-z0-9][a-z0-9.-]*$/, m.id);
  }
});

test('slugOf: an entry\'s slug, the id itself for an entry with none or an unknown string', () => {
  assert.equal(slugOf('Gemini Helium (High)'), 'gemini-helium-high');
  // A fixture entry with no slug (every catalog entry has one since GPT-OSS 120B left), removed before the test ends.
  const fixture = { id: 'Fixture Model (Medium)', label: 'Fixture', family: 'gemini', effort: 'Medium', tier: 'heavy', useFor: '', avoid: '' };
  GEMINI_MODELS.push(fixture);
  try {
    assert.equal(slugOf('Fixture Model (Medium)'), 'Fixture Model (Medium)');
  } finally {
    GEMINI_MODELS.splice(GEMINI_MODELS.indexOf(fixture), 1);
  }
  assert.equal(slugOf('not in the catalog'), 'not in the catalog');
  assert.equal(slugOf('constructor'), 'constructor');
});

test('every slug in the catalog is unique, so no two ids reach agy as one model', () => {
  const slugs = GEMINI_MODELS.map((m) => m.slug).filter(Boolean);
  assert.equal(new Set(slugs).size, slugs.length);
});

// 2026-12-19 (spec 2026-12-19-drop-gpt-oss-design.md, Task 2): Helium (Low|Medium|High) took Hydrogen's roles with
// none of its figures; (XHigh) keeps no role. Round four (2026-12-19) then measured Medium and High.
test('gemini_models shows Helium (Medium|High) with the figures of round four alone, (Low) unmeasured with no number but the date, (XHigh) with no role, and no Hydrogen id or Carbon (Low)', async () => {
  const { rt, spawns } = world();
  const r = await rt.callTool('gemini_models', {});
  assert.ok(!r.isError, r.text);
  const lines = r.text.split('\n');
  const at = lines.map((l, i) => (/Gemini Helium \((Low|Medium|High|XHigh)\)/.test(l) && l.startsWith('•') ? i : -1)).filter((i) => i >= 0);
  assert.equal(at.length, 4);
  for (const i of at) {
    const level = /Gemini Helium \((\w+)\)/.exec(lines[i])[1];
    assert.match(lines[i], new RegExp(`\\[gemini · ${level} effort`), lines[i]);
    const block = lines.slice(i + 1, i + 3).join('\n');
    if (level === 'XHigh') {
      assert.match(block, /Not measured by the fleet as of 2026-12-19/);
      assert.match(block, /A default or a review role/);
      assert.doesNotMatch(block, /\d+(\.\d+)?\s*%/, 'no benchmark figure');
    } else if (level === 'Low') {
      assert.ok(block.includes('Not measured by the fleet as of 2026-12-19; no public figure cited.'), block);
      assert.doesNotMatch(block.replaceAll('2026-12-19', ''), /\d/, 'no number carried over');
    } else {
      const measured = /Measured by the fleet on agy 1\.6\.1 \(round four, 2026-12-19, docs\/MEASUREMENTS\.md\): .*? No public figure cited\./;
      assert.match(block, measured);
      assert.doesNotMatch(block, /Not measured by the fleet/);
      assert.doesNotMatch(block.replace(measured, '').replace('agy 1.6.2 gives it no page-reading tool (measured 2026-12-22)', ''), /\d/, 'no number carried over');
    }
  }
  assert.ok(!r.text.includes('Gemini 4 Hydrogen'));
  assert.ok(!r.text.includes('Gemini 4 Carbon (Low)'));
  assert.equal(spawns.length, 0);
});

test('every served tool that takes `model` offers the four Helium ids, and the defaults stay as they were', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-slugs-p2-'));
  made.push(dir);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const rt = createUnitRuntime(unit, { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } });
  const takers = rt.tools.filter((t) => t.inputSchema && t.inputSchema.properties && t.inputSchema.properties.model);
  assert.equal(takers.length, 4);
  for (const t of takers) {
    const served = t.inputSchema.properties.model.enum;
    for (const lv of ['Low', 'Medium', 'High', 'XHigh']) assert.ok(served.includes(`Gemini Helium (${lv})`), `${t.name} ${lv}`);
  }
  assert.equal(unit.extraSchema.testModel.default, 'Gemini 4 Neon (High)');
});

test('with no model configured or named, research passes no --model (agy\'s own default)', async () => {
  const { rt, spawns } = world();
  await rt.callTool('gemini_research', { prompt: 'q' });
  assert.equal(modelArg(spawns[0]), null);
});
