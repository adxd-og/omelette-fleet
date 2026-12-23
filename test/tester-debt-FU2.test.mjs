/**
 * omelette-fleet :: test/tester-debt-FU2.test.mjs
 * Debt plan FU, the tester's second round: what stands across the 64 KB cut of
 * an envelope's `error`, and the edges of the quota reading, the envelope's
 * order, the answer and the throwaway directory that no other row held.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy, parseAgyResult } from '../units/gemini/adapter.mjs';
import { readRound } from '../units/gemini/test.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });
const envelope = (over) => JSON.stringify({ status: 'ERROR', response: '', ...over });

// A made-up home, so the rows read the same on every machine.
const HOME = '/Users/fu2-tester-home';
const HALF = 32 * 1024;

/** The error of a run with no answer whose envelope's `error` is `error`, with HOME as the operator's home. */
function errorOf(error) {
  const was = process.env.HOME;
  process.env.HOME = HOME;
  try {
    interpretAgy(res({ stdout: envelope({ error }) }), { timeoutS: 30, allow: [] });
  } catch (e) {
    return e.message;
  } finally {
    process.env.HOME = was;
  }
  return assert.fail('the run has no answer: it throws');
}

/** A URL that fills the first half up to `sep`, so that the cut falls after the eighth character of the home. */
function homeAcrossTheFirstCut(sep) {
  const url = 'https://host.example/';
  const head = `${url}${'k'.repeat(HALF - url.length - sep.length - 8)}${sep}${HOME}/x`;
  return errorOf(`${head} ${'y '.repeat(HALF + 10)}`);
}

test('the home across the first cut is not shown in part where a line break or a tab stands before it', () => {
  for (const sep of ['\n', '\t']) {
    const shown = homeAcrossTheFirstCut(sep);
    assert.ok(!shown.includes('/Users'), JSON.stringify(shown.slice(0, 120)));
  }
});

// A URL ends at any whitespace, so what is left of the home after one of these stands in the open.
test('the home across the first cut is not shown in part where other whitespace stands before it', () => {
  for (const sep of ['\r', '\u00a0', '\u3000']) {
    const shown = homeAcrossTheFirstCut(sep);
    assert.ok(!shown.includes('/Users'), JSON.stringify(shown.slice(0, 120)));
  }
});

test('the home across the last cut is not shown in part where the last half is one word', () => {
  // The last half opens on the home's ninth character and holds no whitespace at all.
  const tail = `${HOME.slice(9)}/${'b'.repeat(HALF - HOME.slice(9).length - 1)}`;
  const shown = errorOf(`https://host.example/${'a'.repeat(HALF + 500)} ${HOME.slice(0, 9)}${tail}`);
  assert.ok(!shown.includes('tester-home'), JSON.stringify(shown.slice(0, 120)));
});

test('gemini_test: the quota\'s words on two sides of a lone carriage return or a line separator are two lines', () => {
  for (const br of ['\r', '\u2028', '\u2029']) {
    for (const stderr of [`your quota${br}limit`, `your quota${br}was exceeded`, `reached${br}the quota`]) {
      assert.match(readRound({ code: 1, stdout: '', stderr }).end, /^failed/, JSON.stringify(stderr));
    }
  }
});

test('parseAgyResult: of two objects that say no more than how a run ended, the last one is taken', () => {
  const first = { status: 'ERROR', error: { code: 429 } };
  const last = { status: 'TIMEOUT', error: { code: 503 } };
  assert.deepEqual(parseAgyResult(`${JSON.stringify(first)}\n${JSON.stringify(last)}\nbye`), last);
});

test('a response that holds text is the answer, whatever structured_output stands beside it', () => {
  const stdout = envelope({ status: 'SUCCESS', response: 'the answer', structured_output: { subquestions: ['alpha'] } });
  assert.equal(interpretAgy(res({ stdout }), { timeoutS: 30 }).text, 'the answer');
});

test('no error of a research run names its throwaway directory by its real path either', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-fu2-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          // The path as the process in that directory sees it: on macOS not the spelling the unit was given.
          spawn: async (o) => res({ stdout: envelope({ error: `cannot write ${realpathSync(o.cwd)}/a` }) }),
          retry: (fn) => fn(),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  const out = await rt.callTool('gemini_research', { prompt: 'q' });
  assert.equal(out.text, 'Gemini error: agy run ended with no answer (status=ERROR): cannot write <run directory>/a');
});

test('an error of a research run holds no half of a character, wherever agy\'s words are cut', () => {
  const long = `x${'😀'.repeat(600)}`;
  for (const said of [{ stdout: envelope({ error: long }) }, { stderr: long }, { stderr: `${long}y` }, { stderr: `${long}y\na tool required the "command" permission that was not granted` }]) {
    let shown = '';
    assert.throws(() => interpretAgy(res({ code: 1, ...said }), { timeoutS: 30 }), (e) => { shown = e.message; return true; });
    assert.ok(shown.isWellFormed() && shown.includes('😀'), JSON.stringify(shown.slice(-40)));
  }
});

test('gemini_test: the part of a line shown round a refusal holds no half of a character', () => {
  const refusal = 'a tool required the "command" permission that was not granted';
  for (const pad of ['', 'x']) {
    const { end } = readRound(res({ stdout: envelope({ error: `${'😀'.repeat(400)}${pad}${refusal}${pad}${'😀'.repeat(400)}` }) }));
    assert.ok(end.isWellFormed() && end.includes('required the "command" permission'), JSON.stringify(end));
  }
});
