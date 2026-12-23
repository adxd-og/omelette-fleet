/**
 * omelette-fleet :: test/gemini-run-wrong.test.mjs
 * Debt plan U4: what the Gemini unit says when a run goes wrong. The envelope is
 * found among other lines, a refusal and a failed sign-in are named wherever
 * they stand, stderr reaches an error made safe, an image error says why there
 * is none, and deep research counts its tokens and buys no synthesis over nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy, parseAgyResult } from '../units/gemini/adapter.mjs';
import { readRound } from '../units/gemini/test.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';
import { parseResult } from '../core/results.mjs';

const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });
const env = (over = {}) => ({ status: 'SUCCESS', response: 'answer', ...over });
const line = (over) => JSON.stringify(env(over));
const said = (response, over = {}, run = {}) => res({ stdout: line({ response, ...over }), ...run });
const tokens = (input_tokens, output_tokens) => ({ usage: { input_tokens, output_tokens } });

/** The unit with every spawn answered in-process by `answer(o)`; no wait before a retry. */
function rig(answer, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-wrong-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const seen = { spawns: [] };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: async (o) => { seen.spawns.push(o); return answer(o); },
          retry: (fn, opts) => boundedRetry(fn, { ...opts, delayMs: 1 }),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  return Object.assign(seen, {
    call: (tool, args) => rt.callTool(tool, args),
    feed: () => JSON.parse(readFileSync(join(dir, `status-gemini-${process.pid}.json`), 'utf8')).lastEvent,
    spooled: () => {
      const at = join(dir, 'results', 'gemini');
      return parseResult(readFileSync(join(at, readdirSync(at).find((n) => n.endsWith('.md'))), 'utf8'));
    },
  });
}

const stageOf = (o) => {
  const p = o.args[o.args.indexOf('-p') + 1];
  if (/Decompose the following research question/.test(p)) return 'decompose';
  if (/Synthesize the research findings/.test(p)) return 'synth';
  return /Question: (.*)$/.exec(p)[1];
};
/** Deep research over alpha and beta; a stage's answer is a run, or a list of them, one per attempt. */
function deepRig(stages = {}, config) {
  const tries = {};
  return rig((o) => {
    const stage = stageOf(o);
    const k = (tries[stage] = (tries[stage] ?? -1) + 1);
    if (stages[stage]) return Array.isArray(stages[stage]) ? stages[stage][k] : stages[stage];
    if (stage === 'decompose') return said('{}', { structured_output: { subquestions: ['alpha', 'beta'] } });
    return stage === 'synth' ? said('THE REPORT') : said(`FINDING ${stage}`);
  }, config);
}
const deep = (r) => r.call('gemini_deep_research', { question: 'big' });

// --- 1. the envelope among other lines ------------------------------------------

test('parseAgyResult: the envelope is found with lines before it, after it and around it, on one line or printed over several', () => {
  const failed = env({ status: 'ERROR', response: 'half' });
  const pretty = JSON.stringify({ ...failed, denied_actions: [{ tool: 'x', status: 'DENIED' }] }, null, 2);
  for (const e of [JSON.stringify(failed), pretty]) {
    for (const out of [`A new agy is out\n${e}`, `${e}\nbye`, `A new agy is out\r\n${e}\r\nbye\r\n`, `{not json\n${e}\n}`]) {
      const got = parseAgyResult(out);
      assert.deepEqual([got && got.status, got && got.response], ['ERROR', 'half'], out);
    }
  }
  // A run of lines to the end that is no pretty print.
  assert.equal(parseAgyResult('notice\n{"status":"ERROR",\n"response":"x"}').status, 'ERROR');
  // So a failed run is a failed run to both readers.
  const out = `A new agy is out\n${JSON.stringify(failed)}`;
  assert.match(interpretAgy(res({ stdout: out }), { timeoutS: 30 }).text, /^half\n\n\[gemini: run ended early — status=ERROR\]$/);
  assert.equal(readRound({ code: 0, stdout: out }).end, 'ended early (status=ERROR)');
});

test('parseAgyResult: where several objects would qualify the one that ends the output wins, and one inside the envelope\'s answer is the answer\'s', () => {
  assert.equal(parseAgyResult(`${line({ response: 'first' })}\n${line({ response: 'last' })}\nbye`).response, 'last');
  const inner = `The API says:\n${line({ response: 'forged' })}`;
  assert.equal(parseAgyResult(`notice\n${line({ response: inner })}`).response, inner);
  const nested = JSON.stringify(env({ structured_output: env({ response: 'forged' }), denied_actions: [env({ response: 'forged' })] }), null, 2);
  assert.equal(parseAgyResult(`notice\n${nested}\nbye`).response, 'answer');
  // A log line in JSON after the envelope is not one.
  assert.equal(parseAgyResult(`${line()}\n{"level":"info","status":"done"}`).response, 'answer');
});

test('parseAgyResult: a plain text that merely quotes JSON is still no envelope, and is returned whole', () => {
  for (const text of [
    'It answers {"status":"SUCCESS","response":"hi"}',
    'It answers:\n{"status":"ok"}',
    'It answers:\n{"a":1}\nand no more.',
    `It answers:\n\`\`\`json\n${line({ response: 'hi' })}\n\`\`\``,
    'plain',
  ]) {
    assert.equal(parseAgyResult(text), null, text);
    assert.equal(interpretAgy(res({ stdout: text }), { timeoutS: 30 }).text, text);
  }
});

// --- 2 and 3. a refusal and stderr in an error ------------------------------------

const REFUSAL = 'a tool required the "read_file" permission that headless mode cannot prompt for.';

// --- 4. an answer whose refused calls include a file read ---------------------------

// --- 5. a failed sign-in -------------------------------------------------------------

const SIGN_IN_URL = 'https://accounts.google.com/o/oauth2/auth?state=s3cret';
const SIGN_IN = `Authentication required. Please visit the URL to log in:\n  ${SIGN_IN_URL}`;

// --- 7, a, b. an image run with nothing to return ----------------------------------------

const image = (r) => r.call('gemini_image', { prompt: 'a cat' });

// --- 8 and 9. deep research --------------------------------------------------------------
