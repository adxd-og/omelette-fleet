/**
 * omelette-fleet :: test/audit-2-e-print-timeout.test.mjs
 * 1.17.5: a run agy ended at its own `--print-timeout` is not bought twice, in
 * gemini_research and in every stage of gemini_deep_research. The unit runs a
 * fake agy binary that prints each form agy's changelog gives that timeout.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy } from '../units/gemini/adapter.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';
import { PARTIAL_MARK_RE } from '../core/partial.mjs';

const NO_ANSWER = 'agy run ended with no answer at its own print timeout of 30s (raise gemini.timeoutS in the fleet config)';
const MARKER = '[gemini: stopped at the 30s time limit — treat the answer as partial; raise gemini.timeoutS in the fleet config]';
const EXHAUSTED = 'Gemini quota exhausted — the Antigravity bucket is empty; try after the window resets.';

const said = (response, over = {}) => JSON.stringify({ status: 'SUCCESS', response, ...over });
const STDERR = '[agy] print timeout after 30s\n';
/** What agy leaves of a run it ended at its print timeout, `text` being what the model had written by then. */
const FORMS = {
  'exit 3 and stderr': (text) => ({ stdout: text && said(text), stderr: `a log line\n${STDERR}`, code: 3 }),
  'finished_reason': (text) => ({ stdout: said(text, { finished_reason: 'print_timeout' }) }),
  'status=TIMEOUT': (text) => ({ stdout: said(text, { status: 'TIMEOUT' }) }),
  'all three at once': (text) => ({ stdout: said(text, { status: 'TIMEOUT', finished_reason: 'print_timeout' }), stderr: STDERR, code: 3 }),
};

/**
 * The gemini unit on a fake agy: an executable that logs which stage it was
 * spawned for (research, decompose, a sub-question, synth) and prints what
 * `runs` holds for it — `{ stdout, stderr, code }` — or a whole answer.
 */
function rig(runs) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-print-timeout-'));
  const whole = { decompose: { stdout: said('{}', { structured_output: { subquestions: ['alpha', 'beta'] } }) }, synth: { stdout: said('THE REPORT') } };
  const fake = join(dir, 'fake-agy');
  writeFileSync(fake, [
    `#!${process.execPath}`,
    'const fs = require("node:fs");',
    'const prompt = process.argv[process.argv.indexOf("-p") + 1];',
    'const stage = /Decompose the following/.test(prompt) ? "decompose" : /Synthesize the research/.test(prompt) ? "synth"',
    '  : (/\\nQuestion: (.*)$/.exec(prompt) || [null, "research"])[1];',
    `fs.appendFileSync(${JSON.stringify(join(dir, 'spawns'))}, stage + "\\n");`,
    `const run = ${JSON.stringify({ ...whole, ...runs })}[stage] || { stdout: ${JSON.stringify(said('A FINDING'))} };`,
    'process.stdout.write(run.stdout || "");',
    'process.stderr.write(run.stderr || "");',
    'process.exitCode = run.code || 0;',
  ].join('\n'));
  chmodSync(fake, 0o755);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  let last;
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: async (a, ctx) => (last = await t.run(a, { ...ctx, retry: (fn, o) => boundedRetry(fn, { ...o, delayMs: 1 }) })),
    } : t)),
  }, { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: fake } });
  return {
    research: () => rt.callTool('gemini_research', { prompt: 'q' }),
    deep: () => rt.callTool('gemini_deep_research', { question: 'the big question' }),
    spawns: () => readFileSync(join(dir, 'spawns'), 'utf8').trim().split('\n').sort(),
    partial: () => last.partial,
  };
}

for (const [name, form] of Object.entries(FORMS)) {
  test(`gemini_research: agy's print timeout (${name}) with no text is one run and an error naming gemini.timeoutS`, async () => {
    const r = rig({ research: form('') });
    const out = await r.research();
    assert.deepEqual([out.isError, out.text], [true, `Gemini error: ${NO_ANSWER}`]);
    assert.deepEqual(r.spawns(), ['research']);
  });

  test(`gemini_research: agy's print timeout (${name}) with text is a partial answer under the one marker that names it`, async () => {
    const r = rig({ research: form('HALF AN ANSWER') });
    const out = await r.research();
    assert.deepEqual([out.isError, out.text], [undefined, `HALF AN ANSWER\n\n${MARKER}`]);
    assert.match(out.text, PARTIAL_MARK_RE);
    assert.equal(r.partial(), true);
    assert.deepEqual(r.spawns(), ['research']);
  });

  test(`deep research: agy's print timeout (${name}) is not retried in any stage, and its reason is told`, async () => {
    const decompose = rig({ decompose: form('') });
    const ended = await decompose.deep();
    assert.deepEqual([ended.isError, ended.text], [true, `Gemini error: ${NO_ANSWER}`]);
    assert.deepEqual(decompose.spawns(), ['decompose']);

    const gather = rig({ alpha: form(''), synth: { stdout: '', stderr: 'boom', code: 2 } });
    const findings = (await gather.deep()).text;
    assert.ok(findings.startsWith('[gemini: 1 of 2 gathers failed: alpha]'), findings);
    assert.ok(findings.includes(`_(gather failed: ${NO_ANSWER})_`), findings);
    assert.deepEqual(gather.spawns(), ['alpha', 'beta', 'decompose', 'synth', 'synth'], 'the synthesis failed another way: asked twice');

    const synth = rig({ synth: form('') });
    const unsynthesised = (await synth.deep()).text;
    assert.ok(unsynthesised.split('\n\n')[0].endsWith(`> Reason: ${NO_ANSWER}`), unsynthesised);
    assert.deepEqual(synth.spawns(), ['alpha', 'beta', 'decompose', 'synth']);
  });
}

test('a print timeout with no envelope and agy\'s own message alone on stdout is a run with no answer, bought once', async () => {
  const message = { stdout: STDERR, stderr: STDERR, code: 3 };
  assert.throws(() => interpretAgy({ ...message, killed: false }, { timeoutS: 30 }), { message: NO_ANSWER });
  const r = rig({ research: message });
  const out = await r.research();
  assert.deepEqual([out.isError, out.text], [true, `Gemini error: ${NO_ANSWER}`]);
  assert.deepEqual(r.spawns(), ['research']);
  // With the quota named on stderr, the quota is still the error.
  assert.throws(() => interpretAgy({ ...message, stderr: `RESOURCE_EXHAUSTED\n${STDERR}`, killed: false }, { timeoutS: 30 }), { message: EXHAUSTED });
  // What is too long to be a message is text the run was paid for.
  const long = 'a finding '.repeat(300).trim();
  assert.equal(interpretAgy({ ...message, stdout: long, killed: false }, { timeoutS: 30 }).text, `${long}\n\n${MARKER}`);
});

test('exit 3 is shared with the empty quota: the quota is the error where the run says quota, the timeout where it says only timeout', async () => {
  const QUOTA = 'Error: RESOURCE_EXHAUSTED: Individual quota reached.\n';
  for (const [name, run, error] of [
    ['quota on stderr', { stderr: QUOTA, code: 3 }, EXHAUSTED],
    ['quota on stdout', { stdout: QUOTA, code: 3 }, EXHAUSTED],
    ['quota, then the timeout', { stderr: `${QUOTA}${STDERR}`, code: 3 }, EXHAUSTED],
    ['the timeout alone', { stderr: STDERR, code: 3 }, NO_ANSWER],
  ]) {
    const r = rig({ research: run });
    const out = await r.research();
    assert.deepEqual([out.isError, out.text], [true, `Gemini error: ${error}`], name);
    assert.deepEqual(r.spawns(), ['research'], name);
  }
  // Text kept from a run both ended: the empty bucket is named under it, and the marker is the timeout's.
  const both = await rig({ research: { stdout: said('HALF AN ANSWER', { error: 'RESOURCE_EXHAUSTED' }), stderr: STDERR, code: 3 } }).research();
  assert.equal(both.text, `HALF AN ANSWER\n\n_(${EXHAUSTED})_\n\n${MARKER}`);
});

test('interpretAgy: a print timeout whose envelope the output cap cut open names both bounds; stderr\'s words on a run that ended well are no timeout', () => {
  const run = (over) => ({ stdout: '', stderr: STDERR, code: 3, killed: false, ...over });
  assert.throws(
    () => interpretAgy(run({ stdout: 'the tail of an answer"}', capped: true }), { timeoutS: 30, outputCap: 90 }),
    /^Error: agy reached its own print timeout of 30s and output exceeded the 90 char cap — raise gemini\.timeoutS or gemini\.outputCap in the fleet config$/,
  );
  const whole = interpretAgy(run({ stdout: said('A WHOLE ANSWER'), code: 0 }), { timeoutS: 30 });
  assert.deepEqual([whole.text, whole.partial], ['A WHOLE ANSWER', undefined]);
});
