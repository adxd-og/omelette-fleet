/**
 * omelette-fleet :: test/grok-review-sandbox-tester.test.mjs
 * Beside grok-review-sandbox.test.mjs: the env of an image edit, a review
 * without a cwd, and switches set in the server's own environment.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUnitRuntime } from '../core/unit.mjs';
import unit from '../units/grok/adapter.mjs';

/** A runtime whose "grok" is `node <fake>`; the fake files its argv and env, then answers. */
function fakeGrok({ image = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-sandbox-tester-'));
  const fake = join(dir, 'fake-grok.mjs');
  const seen = join(dir, 'seen.json');
  const source = join(dir, 'source.png');
  const made = join(dir, 'out.png');
  writeFileSync(source, 'png');
  const line = { type: 'result', subtype: 'success', is_error: false, result: 'the answer', stop_reason: 'end_turn' };
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    `writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv: process.argv.slice(2), env: process.env }));`,
    image
      ? `writeFileSync(${JSON.stringify(made)}, "png"); process.stdout.write(${JSON.stringify(made)});`
      : `process.stdout.write(${JSON.stringify(`${JSON.stringify(line)}\n`)});`,
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 5 } } }));
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath } },
  );
  return { rt, dir, source, seen: () => JSON.parse(readFileSync(seen, 'utf8')) };
}

test('an image edit, like an image generation, is started without the Claude switches', async () => {
  const grok = fakeGrok({ image: true });
  const r = await grok.rt.callTool('grok_image_edit', { prompt: 'q', imagePath: grok.source });
  assert.equal(r.isError, undefined, r.text);
  assert.deepEqual(Object.keys(grok.seen().env).filter((n) => /^GROK_CLAUDE_(AGENTS|RULES|SKILLS)_ENABLED$/.test(n)), []);
});

test('a review that names no cwd still asks for the sandbox', async () => {
  const grok = fakeGrok();
  const r = await grok.rt.callTool('grok_code_review', { prompt: 'q' });
  assert.equal(r.isError, undefined, r.text);
  const { argv } = grok.seen();
  assert.deepEqual([argv.includes('--cwd'), argv[argv.indexOf('--sandbox') + 1]], [false, 'strict']);
});

test('the switches are off even when the server\'s own environment has them on', async (t) => {
  const names = ['AGENTS', 'RULES', 'SKILLS'].map((n) => `GROK_CLAUDE_${n}_ENABLED`);
  const before = names.map((n) => process.env[n]);
  t.after(() => names.forEach((n, i) => (before[i] === undefined ? delete process.env[n] : (process.env[n] = before[i]))));
  for (const n of names) process.env[n] = 'true';
  const grok = fakeGrok();
  for (const tool of ['grok_research', 'grok_code_review']) {
    const r = await grok.rt.callTool(tool, { prompt: 'q' });
    assert.equal(r.isError, undefined, r.text);
    const { env } = grok.seen();
    assert.deepEqual(names.map((n) => env[n]), ['false', 'false', 'false'], tool);
  }
});
