/**
 * omelette-fleet :: test/tester-audit-2-e.test.mjs
 * Tester, wave 2 Task E: a run agy ended at its print timeout AND the output cap
 * trimmed, with the envelope still whole, is named by both bounds. A capped run
 * is never a whole answer (1.6.0), and the timeout's own marker does not
 * replace the cap's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

test('gemini_research: a print timeout whose envelope survived the output cap carries the time limit marker and the capped one, after one run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-tester-audit-2-e-'));
  const fake = join(dir, 'fake-agy');
  // The cap keeps the tail: what it drops here is the blank lead, so the envelope still parses.
  const envelope = JSON.stringify({ status: 'SUCCESS', response: 'HALF AN ANSWER', finished_reason: 'print_timeout' });
  writeFileSync(fake, [
    `#!${process.execPath}`,
    `require("node:fs").appendFileSync(${JSON.stringify(join(dir, 'spawns'))}, "x");`,
    `process.stdout.write("\\n".repeat(4000) + ${JSON.stringify(envelope)});`,
  ].join('\n'));
  chmodSync(fake, 0o755);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, outputCap: 1000 } } }));
  const rt = createUnitRuntime(unit, { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: fake } });

  const out = await rt.callTool('gemini_research', { prompt: 'q' });

  assert.equal(out.isError, undefined, out.text);
  assert.equal(out.text, 'HALF AN ANSWER\n\n'
    + '[gemini: stopped at the 30s time limit — treat the answer as partial; raise gemini.timeoutS in the fleet config]\n\n'
    + '[gemini: output capped at 1000 chars — the beginning of the stream was dropped; treat the answer as partial]');
  assert.equal(readFileSync(join(dir, 'spawns'), 'utf8'), 'x');
});
