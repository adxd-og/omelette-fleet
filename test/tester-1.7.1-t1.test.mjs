/**
 * omelette-fleet :: test/tester-1.7.1-t1.test.mjs
 * Independent behaviour tests for 1.7.1 T1-T2 (Gemini 4 Argon in, 3.1 Pro out).
 * Written from the spec, not from the implementer's tests. Runtime behaviour only.
 * Re-anchored in 1.12.0 (spec 2026-11-19-gemini-neon-design.md): Argon left the
 * catalog, so the heavy-Gemini rows run on Gemini 4 Neon, its successor there.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

// One id of each set: the other Neon levels and 3.1 Pro (Low) take the same path (clean-up gate T1).
// Each with the slug agy receives for it since 1.17.1 (spec 2026-12-19-gemini-slugs, Task 1).
const NEON = [['Gemini 4 Neon (High)', 'gemini-4-neon-high']];
const PRO = ['Gemini 3.1 Pro (High)'];

const res = (over) => Promise.resolve({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, ...over });

function rig(config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-t171-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath };
  const calls = { spawn: [] };
  const stub = (o) => {
    calls.spawn.push(o.args);
    const prompt = o.args[o.args.indexOf('-p') + 1] || '';
    if (/Decompose the following research question/.test(prompt)) {
      return res({ stdout: JSON.stringify({ status: 'SUCCESS', response: '{"subquestions":["alpha"]}', structured_output: { subquestions: ['alpha'] } }) });
    }
    return res({ stdout: JSON.stringify({ status: 'SUCCESS', response: '## Summary\nthe answer' }) });
  };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: stub }) } : t)) },
    { env },
  );
  return { rt, calls };
}
const modelArg = (argv) => argv[argv.indexOf('--model') + 1];

for (const [id, slug] of NEON) {
  test(`an explicit ${id} reaches agy as its slug --model on gemini_research, gemini_image and every deep-research stage`, async () => {
    const { rt, calls } = rig();
    const r = await rt.callTool('gemini_research', { prompt: 'hi', model: id });
    assert.ok(!r.isError, r.text);
    assert.equal(modelArg(calls.spawn[0]), slug);
    await rt.callTool('gemini_image', { prompt: 'a cat', model: id }); // fails (no file) but must have spawned on the id
    assert.equal(modelArg(calls.spawn[1]), slug);
    const n = calls.spawn.length;
    const d = await rt.callTool('gemini_deep_research', { question: 'why', model: id });
    assert.ok(!d.isError, d.text);
    assert.ok(calls.spawn.length - n >= 2);
    for (const argv of calls.spawn.slice(n)) assert.equal(modelArg(argv), slug);
  });
}

for (const id of PRO) {
  test(`${id} is refused by all three tools as an unknown model, with no spawn, and the error offers Neon`, async () => {
    const { rt, calls } = rig();
    for (const [tool, args] of [['gemini_research', { prompt: 'hi' }], ['gemini_image', { prompt: 'a cat' }], ['gemini_deep_research', { question: 'why' }]]) {
      const r = await rt.callTool(tool, { ...args, model: id });
      assert.equal(r.isError, true, tool);
      assert.ok(r.text.startsWith(`Error: unknown model "${id}". Allowed: `), r.text);
      assert.ok(r.text.includes('Gemini 4 Neon (High)'), tool);
      assert.ok(!r.text.slice(r.text.indexOf('Allowed:')).includes('3.1 Pro'), tool);
    }
    assert.equal(calls.spawn.length, 0);
  });
}

test('a configured Neon gemini.model is not refused: research, image and deep research all run on it when no model is named', async () => {
  const id = 'Gemini 4 Neon (Medium)';
  const slug = 'gemini-4-neon-medium';
  const { rt, calls } = rig({ model: id });
  const r = await rt.callTool('gemini_research', { prompt: 'hi' });
  assert.ok(!r.isError, r.text);
  assert.equal(modelArg(calls.spawn[0]), slug);
  await rt.callTool('gemini_image', { prompt: 'a cat' });
  assert.equal(modelArg(calls.spawn[1]), slug);
  const n = calls.spawn.length;
  const d = await rt.callTool('gemini_deep_research', { question: 'why' });
  assert.ok(!d.isError, d.text);
  assert.match(d.text, /## Summary/);
  for (const argv of calls.spawn.slice(n)) assert.equal(modelArg(argv), slug);
});
