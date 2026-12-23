/**
 * omelette-fleet :: test/gemini-keeps-paid-tester.test.mjs
 * The tester's additions to gemini-keeps-paid.test.mjs: agy's `finished_reason`
 * field, a successful turn with quota words on stderr, a `denied_actions` of an
 * unexpected shape, and the refusals of the stages that leave no text behind.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy } from '../units/gemini/adapter.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';

const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });
const said = (response, over = {}, run = {}) => res({ stdout: JSON.stringify({ status: 'SUCCESS', response, ...over }), ...run });

/** The unit with every spawn answered in-process by `answer(prompt)`, and no wait before a retry. */
function rig(answer) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-paid-tester-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: async (o) => answer(o.args[o.args.indexOf('-p') + 1]),
          retry: (fn, opts) => boundedRetry(fn, { ...opts, delayMs: 1 }),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  return (tool, args) => rt.callTool(tool, args);
}

test('interpretAgy: an empty quota named in `finished_reason` alone is the quota error', () => {
  assert.throws(
    () => interpretAgy(said('', { status: 'ERROR', finished_reason: 'RESOURCE_EXHAUSTED' }, { code: 3 }), { timeoutS: 300 }),
    /quota exhausted/,
  );
});

test('interpretAgy: quota words on the stderr of a turn that succeeded leave the answer as it is', () => {
  const r = interpretAgy(said('the answer', {}, { stderr: 'RESOURCE_EXHAUSTED, retrying' }), { timeoutS: 300 });
  assert.equal(r.text, 'the answer');
  assert.equal(r.partial, undefined);
});

test('gemini_research: `denied_actions` of another shape never costs the answer; an entry named by `action` is named', async () => {
  for (const denied_actions of [{ read_url: 1 }, 'read_url', 2, null]) {
    const out = await rig(() => said('A description.', { denied_actions }))('gemini_research', { prompt: 'q' });
    assert.deepEqual([out.isError, out.text], [undefined, 'A description.'], JSON.stringify(denied_actions));
  }
  const out = await rig(() => said('A description.', { denied_actions: [{ action: 'command(ls /invented)' }, null] }))('gemini_research', { prompt: 'q' });
  assert.equal(out.text, 'A description.\n\n_(2 tool calls were refused in this run: command, unnamed)_');
});

test('deep research: the calls refused in the decomposition and in a gather that came back empty are counted', async () => {
  const call = rig((prompt) => {
    if (/Decompose the following research question/.test(prompt)) {
      return said('{}', { structured_output: { subquestions: ['alpha', 'beta'] }, denied_actions: ['read_file'] });
    }
    if (/Synthesize the research findings/.test(prompt)) return said('THE REPORT');
    return /Question: beta$/.test(prompt) ? said('', { denied_actions: ['command'] }) : said('FINDING alpha');
  });
  const out = await call('gemini_deep_research', { question: 'the big question' });
  assert.equal(out.text, '[gemini: 1 of 2 gathers failed: beta]\n\n_(2 tool calls were refused in this run: read_file, command)_\n_(the unit runs agy under its own allow list: an allow-rule in settings.json changes nothing here; set gemini.allowRead=true in the fleet config to let it read local files)_\n\nTHE REPORT');
});
