/**
 * omelette-fleet :: test/tester-debt-s1b.test.mjs
 * fixtures/timer-held.mjs, which the «no timer outlives the work» rows measure with (spec 2026-12-23, T6 amended: the
 * controls set no timer): a leftover timer must show, whichever of node's ways set it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { UNHELD, heldMs } from './fixtures/timer-held.mjs';

/** One run of `code` in a node of its own, in ms; `flags` are node's. */
const lived = (code, ...flags) => () => {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [...flags, '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 5000 });
  assert.equal(r.status, 0, r.stderr);
  return performance.now() - t0;
};

test('a leftover 1 s timer holds the run past its control, set through the global, node:timers or node:timers/promises', { timeout: 60_000 }, async () => {
  const ways = {
    'the global setTimeout': 'setTimeout(() => {}, 1000);',
    'node:timers': "import { setTimeout } from 'node:timers'; setTimeout(() => {}, 1000);",
    'node:timers/promises': "import { setTimeout } from 'node:timers/promises'; setTimeout(1000);",
  };
  const unseen = [];
  for (const [way, code] of Object.entries(ways)) {
    const held = await heldMs(lived(code), lived(code, '--import', UNHELD));
    if (!(held > 500)) unseen.push(`${way}: ${held.toFixed(0)} ms`);
  }
  assert.deepEqual(unseen, []);
});
