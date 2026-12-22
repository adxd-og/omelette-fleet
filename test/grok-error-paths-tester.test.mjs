/**
 * omelette-fleet :: test/grok-error-paths-tester.test.mjs
 * Three points of Grok's error paths that test/grok-error-paths.test.mjs leaves open:
 * the exact byte at which Linux refuses a prompt, and two killed runs — one with an
 * empty `result` line, one whose last whole message held no text. The run is
 * answered by a stand-in for ctx.spawn: no process.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/grok/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const ndjson = (...lines) => lines.map((l) => `${JSON.stringify(l)}\n`).join('');

/** The unit with `answer` as every run's process result; `prompts` holds the -p argument of each spawn. */
function rig(answer) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-tester-c02-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 5 } } }));
  const prompts = [];
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: async (o) => {
            prompts.push(o.args[o.args.indexOf('-p') + 1]);
            return { stderr: '', code: 0, killed: false, capped: false, cancelled: false, ...answer };
          },
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath } },
  );
  return { prompts, call: (prompt) => rt.callTool('grok_code_review', { prompt }) };
}

async function onLinux(fn) {
  const own = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...own, value: 'linux' });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', own); }
}

test('on Linux a prompt of 131071 bytes is spawned and one of 131072 is refused', () => onLinux(async () => {
  const r = rig({ stdout: ndjson({ type: 'result', subtype: 'success', result: 'ok' }) });
  await r.call('x');
  const preamble = Buffer.byteLength(r.prompts[0]) - 1;

  const fits = await r.call('q'.repeat(131071 - preamble));
  assert.equal(fits.text, 'ok');
  assert.equal(Buffer.byteLength(r.prompts[1]), 131071);

  const over = await r.call('q'.repeat(131072 - preamble));
  assert.equal(over.isError, true);
  assert.match(over.text, /^Grok error: the prompt is too long: 131072 bytes /);
  assert.equal(r.prompts.length, 2);
}));

test('a result line with an empty result does not put the opening narration back in a killed run', async () => {
  const delta = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
  const stdout = ndjson(
    delta('I will read the files.'),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'I will read the files.' }], stop_reason: 'tool_use' } },
    delta('finding one'),
    { type: 'result', subtype: 'error_during_execution', is_error: true, result: '' },
  );
  const out = await rig({ stdout, code: null, killed: true }).call('q');
  assert.match(out.text, /^I will read the files\.\n\nfinding one\n\n\[grok: hard-killed after 5s/);
});

test('a killed run keeps the deltas that a whole message with no text did not repeat', async () => {
  const stdout = ndjson(
    { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'finding one' } } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'grep', input: {} }], stop_reason: 'tool_use' } },
  );
  const out = await rig({ stdout, code: null, killed: true }).call('q');
  assert.match(out.text, /^finding one\n\n\[grok: hard-killed after 5s/);
});
