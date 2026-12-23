/**
 * The intent gate on the real gemini and codex adapters (spec 2026-12-23,
 * "The intent gate opens for read-only runs", task G): the two gated tools
 * whose unit has a write mode. The vendor CLI is a fake that only records that
 * it was started. One row on top: removeStage, which suite P's removal moved
 * into scripts/eval-run.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import codex from '../units/codex/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { removeStage } from '../scripts/eval-run.mjs';

const UNITS = [
  { unit: gemini, bin: 'AGY_BIN' },
  { unit: codex, bin: 'CODEX_BIN' },
];

/** A runtime whose vendor CLI is a fake; `starts()` counts how often it ran. The write gate is open for the unit. */
function wrap({ unit, bin }, config) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-open-gate-'));
  const marker = join(dir, 'started');
  const fake = join(dir, 'fake.mjs');
  writeFileSync(fake, [
    'import { appendFileSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(marker)}, "x");`,
    'const say = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    unit.name === 'gemini'
      ? 'say({ status: "SUCCESS", response: "ran" });'
      : 'say({ type: "item.completed", item: { type: "agent_message", text: "ran" } }); say({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { [unit.name]: { timeoutS: 5, ...config } } }));
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', OMELETTE_ALLOW_WRITE: unit.name, [bin]: process.execPath } },
  );
  return { dir, call: (prompt) => rt.callTool(`${unit.name}_research`, { prompt, cwd: dir }), starts: () => (existsSync(marker) ? readFileSync(marker, 'utf8').length : 0) };
}

test('gemini_research and codex_research refuse git intent where the unit may write files, and no vendor CLI is started', async () => {
  for (const u of UNITS) {
    const { call, starts } = wrap(u, { mode: 'workspace-write' });
    const r = await call('please git push this');
    assert.deepEqual(r, { text: `${u.unit.label} cannot run git / deploy / publish work ("git push") — that goes to Claude.`, isError: true }, u.unit.name);
    assert.equal(starts(), 0, u.unit.name);
  }
});

test('the resolved mode decides, not the write gate: with the gate open and the unit read-only, the same prompt reaches the CLI', async () => {
  for (const u of UNITS) {
    const { call, starts } = wrap(u, {});
    const r = await call('please git push this');
    assert.equal(r.isError, undefined, r.text);
    assert.match(r.text, /^ran/, u.unit.name);
    assert.equal(starts(), 1, u.unit.name);
  }
});

// Suite P's removal moved removeStage to the runner: "its behaviour is the same", a link that stands for the stage itself included.
test('removeStage on a stage that is itself a link removes the link and leaves what it points to as it was', () => {
  const outside = mkdtempSync(join(tmpdir(), 'omelette-open-gate-outside-'));
  writeFileSync(join(outside, 'kept.txt'), 'invented\n');
  chmodSync(outside, 0o555);
  const stage = join(mkdtempSync(join(tmpdir(), 'omelette-open-gate-stage-')), 'stage');
  symlinkSync(outside, stage);
  try {
    assert.equal(removeStage(stage), null);
    assert.throws(() => lstatSync(stage), { code: 'ENOENT' });
    assert.equal(statSync(outside).mode & 0o777, 0o555);
    assert.equal(readFileSync(join(outside, 'kept.txt'), 'utf8'), 'invented\n');
  } finally {
    chmodSync(outside, 0o700);
  }
});
