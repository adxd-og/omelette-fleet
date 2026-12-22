/**
 * omelette-fleet :: test/audit-2-e-end-word.test.mjs
 * 1.17.5: the end word of a gemini_test round that failed, with an envelope or
 * without one, shows the error, which is the last line of agy's stderr.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRound, roundLine } from '../units/gemini/test.mjs';

test('a round with no envelope shows the last non-empty line of agy\'s stderr, made safe and cut to 200 characters', () => {
  const shown = (stderr) => {
    const { end } = readRound({ stdout: '', stderr, code: 1, killed: false });
    return roundLine({ k: 1, agyEnd: end, agyMs: 1000, testEnd: 'not run', testMs: null });
  };
  const line = (why) => `round 1 · agy: failed — agy exited 1: ${why} (1.0 s) · test command: not run`;
  for (const [stderr, why] of [
    ['starting\nloading\nError: model is not available\n', 'Error: model is not available'],
    // What is empty once made safe is no line: blanks, and a terminal reset alone.
    ['loading\r\nError: no such model\r\n\n  \n\u001b[0m\n', 'Error: no such model'],
    [`loading\nError: ${'y'.repeat(300)}\n`, `Error: ${'y'.repeat(193)}`],
    // Made safe before the cut, so no piece of a URL is left at it.
    [`loading\n${'z'.repeat(190)} https://example.test/${'a'.repeat(50)}\n`, `${'z'.repeat(190)} <url remo`],
  ]) assert.equal(shown(stderr), line(why));
});

test('a round whose envelope names a failed status shows the last non-empty line of agy\'s stderr too', () => {
  const end = (stderr) => readRound({ stdout: JSON.stringify({ status: 'ERROR', response: 'half' }), stderr, code: 1, killed: false }).end;
  assert.equal(end('I1222 starting\nError: model is not available\n\n  \n\u001b[0m\n'), 'ended early (status=ERROR): Error: model is not available');
  assert.equal(end(`I1222 starting\n${'y'.repeat(300)}`), `ended early (status=ERROR): ${'y'.repeat(200)}`);
  assert.equal(end(' \n\u001b[0m\n'), 'ended early (status=ERROR)');
});
