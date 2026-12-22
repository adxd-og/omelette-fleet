/**
 * omelette-fleet :: test/tester-audit-3-g.test.mjs
 * agy "may add" its advice about settings.json to a refusal (docs/SECURITY.md,
 * Recommended agy allow-rules). test/gemini-allow-read.test.mjs always sends the
 * advice; this is the refusal that comes without it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

async function refusedWith(stderr) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-tester-audit-3-g-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  const spawn = async () => ({ stdout: JSON.stringify({ status: 'SUCCESS', response: '' }), stderr, code: 0, signal: null, killed: false, capped: false, cancelled: false });
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath, OMELETTE_ALLOW_WRITE: '', ORION_ALLOW_GEMINI_MUTATE: '' } },
  );
  const r = await rt.callTool('gemini_research', { prompt: 'q' });
  assert.equal(r.isError, true, r.text);
  return r.text;
}

test('a refusal that carries no advice about settings.json still says which list refused it', async () => {
  const sentence = (tool) => `a tool required the "${tool}" permission that headless mode cannot prompt for, so it was auto-denied`;
  assert.match(await refusedWith(sentence('read_file')), /under its own allow list.*set gemini\.allowRead=true/);
  const other = await refusedWith(sentence('write_file'));
  assert.match(other, /under its own allow list/);
  assert.doesNotMatch(other, /allowRead/);
});
