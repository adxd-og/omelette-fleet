/**
 * omelette-fleet :: test/grok-error-paths.test.mjs
 * What a Grok run that went wrong hands back: one cut short, by the unit or not,
 * its captured text, a failed one its exit code and stderr's last line, a silent
 * one an error, and a prompt too long to start a process with is named as that,
 * once. Every run here goes through the real runner, with a script standing in
 * for the CLI.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/grok/adapter.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';

const SYSTEM = { type: 'system', subtype: 'init', session_id: 's' };
const delta = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } } });
const whole = (text, stop_reason = 'tool_use') => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'text', text }, ...(stop_reason === 'tool_use' ? [{ type: 'tool_use', id: 't', name: 'read_file', input: {} }] : [])], stop_reason },
});
const ndjson = (...lines) => lines.map((l) => `${JSON.stringify(l)}\n`).join('');

/**
 * The unit over a fake CLI that prints `stdout` and `stderr`, then exits `code`,
 * dies of the signal `dieOf`, or hangs until it is killed when `hang` is set.
 * `printed` exists once stdout is in the pipe; `spawns` counts the processes
 * asked for, `attempts` the runs.
 */
function rig({ stdout = '', stderr = '', code = 0, dieOf = '', hang = false } = {}, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-errors-'));
  const fake = join(dir, 'fake-grok.mjs');
  const printed = join(dir, 'printed');
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    `process.stderr.write(${JSON.stringify(stderr)});`,
    `process.stdout.write(${JSON.stringify(stdout)}, () => writeFileSync(${JSON.stringify(printed)}, ""));`,
    hang || dieOf ? 'setTimeout(() => {}, 5000);' : `process.exitCode = ${code};`,
    dieOf ? `process.stdout.write("", () => process.kill(process.pid, ${JSON.stringify(dieOf)}));` : '',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 5, ...config } } }));
  const seen = { spawns: 0, attempts: 0, printed };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: (o) => { seen.spawns += 1; return ctx.spawn({ ...o, args: [fake, ...o.args] }); },
          retry: (fn, opts) => boundedRetry(() => { seen.attempts += 1; return fn(); }, { ...opts, delayMs: 1 }),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath } },
  );
  return Object.assign(seen, {
    call: (tool, args = { prompt: 'q' }, request) => rt.callTool(tool, args, request),
    feed: () => JSON.parse(readFileSync(join(dir, `status-grok-${process.pid}.json`), 'utf8')).lastEvent,
  });
}

// --- 1. a run stopped from outside keeps everything it had written ------------------

const NARRATION = 'I will read the files.';
const MID_REPORT = ndjson(SYSTEM, delta(NARRATION), whole(NARRATION), delta('## Findings\n'), delta('1. the lock is never released'));
const CAPTURED = `${NARRATION}\n\n## Findings\n1. the lock is never released`;

test('a hard kill in a later turn returns the report as far as it got, not the first turn\'s narration alone', async () => {
  const r = rig({ stdout: MID_REPORT, hang: true }, { timeoutS: 1 });
  const out = await r.call('grok_code_review');
  assert.equal(out.isError, undefined, out.text);
  assert.equal(out.text, `${CAPTURED}\n\n[grok: hard-killed after 1s — treat the answer as partial; raise grok.timeoutS in the fleet config]`);
  assert.equal(r.feed().partial, true);
});

test('a cancel in a later turn returns the same text, under its own marker', async () => {
  const r = rig({ stdout: MID_REPORT, hang: true }, { cancel: 'kill' });
  const c = new AbortController();
  const watch = setInterval(() => { if (existsSync(r.printed)) c.abort(); }, 10);
  let out;
  try { out = await r.call('grok_code_review', { prompt: 'q' }, { id: 1, signal: c.signal }); } finally { clearInterval(watch); }
  assert.equal(out.text, `${CAPTURED}\n\n[grok: cancelled by the client — treat the answer as partial]`);
});

test('a kill between turns returns every finished turn once', async () => {
  // The second turn's deltas never came (a tail cap takes them first): its whole message still counts.
  const r = rig({ stdout: ndjson(SYSTEM, delta('turn one'), whole('turn one'), whole('turn two')), hang: true }, { timeoutS: 1 });
  assert.match((await r.call('grok_code_review')).text, /^turn one\n\nturn two\n\n\[grok: hard-killed/);
});

test('a kill after the result line returns the result alone: the run had answered', async () => {
  const stdout = MID_REPORT + ndjson({ type: 'result', subtype: 'success', is_error: false, result: 'THE REPORT', stop_reason: 'end_turn' });
  const r = rig({ stdout, hang: true }, { timeoutS: 1 });
  assert.match((await r.call('grok_code_review')).text, /^THE REPORT\n\n\[grok: hard-killed/);
});

// --- 2. so does a run that ended on its own without giving its answer ---------------

const result = (o) => ndjson({ type: 'result', subtype: 'success', is_error: false, result: null, stop_reason: null, ...o });
const failed = (o) => result({ subtype: 'error_during_execution', is_error: true, ...o });
const EARLY = (stopReason) => `\n\n[grok: run ended early — stopReason=${stopReason}]`;
const EXITED_1 = '\n\n[grok: CLI exited 1 — treat the answer as partial]';

for (const [ending, run, markers] of [
  ['the CLI exits 1 mid-turn', { stdout: MID_REPORT, code: 1 }, EARLY('tool_use') + EXITED_1],
  ['an outside signal ends it mid-turn', { stdout: MID_REPORT, dieOf: 'SIGTERM' }, EARLY('tool_use') + EARLY('SIGTERM')],
  ['a failed result line with errors[] and no result', { stdout: MID_REPORT + failed({ errors: ['request failed'] }), code: 1 }, EARLY('error_during_execution') + EXITED_1],
  ['a failed result line with an empty result, at exit 0', { stdout: MID_REPORT + failed({ result: '' }) }, EARLY('error_during_execution')],
  ['a tool call that needed approval, at exit 0', { stdout: MID_REPORT + result({ result: '', stop_reason: 'cancelled' }) }, EARLY('cancelled')],
  ['a successful result line with no text, at exit 0', { stdout: MID_REPORT + result({ result: '', stop_reason: 'end_turn' }) }, EARLY('tool_use')],
  ['a stream that just stops, at exit 0', { stdout: MID_REPORT }, EARLY('tool_use')],
]) {
  test(`${ending}: every captured turn comes back, marked partial`, async () => {
    const r = rig(run);
    const out = await r.call('grok_code_review');
    assert.equal(out.isError, undefined, out.text);
    assert.equal(out.text, CAPTURED + markers);
    assert.equal(r.feed().partial, true);
  });
}

test('a run that breaks off in its first turn is marked too, though no turn gave a stop reason', async () => {
  const out = await rig({ stdout: ndjson(SYSTEM, delta('finding one')) }).call('grok_code_review');
  assert.equal(out.text, `finding one${EARLY('unknown')}`);
});

test('a failure after a turn that ended cleanly is still marked', async () => {
  for (const line of [{ type: 'result', is_error: true, errors: ['API error 529'] }, { type: 'error', message: 'API error 529' }]) {
    const out = await rig({ stdout: ndjson(SYSTEM, whole('finding one', 'end_turn'), line) }).call('grok_code_review');
    assert.equal(out.text, `finding one${EARLY('error')}`);
  }
});

test('a finished run answers with its result alone, without the turns before it, whatever the exit code', async () => {
  const stdout = MID_REPORT + ndjson(whole('the last turn', 'end_turn')) + result({ result: 'THE REPORT' });
  assert.equal((await rig({ stdout }).call('grok_code_review')).text, 'THE REPORT');
  assert.equal((await rig({ stdout, code: 1 }).call('grok_code_review')).text, `THE REPORT${EXITED_1}`);
  // An error line printed after the answer takes nothing from it.
  assert.equal((await rig({ stdout: stdout + ndjson({ type: 'error', message: 'could not save the session' }) }).call('grok_code_review')).text, 'THE REPORT');
});

// The run the CLI finished without a result text: the last turn is the report, and the model ended it itself.
const THREE_TURNS = ndjson(SYSTEM, whole('I will read the files.'), whole('Now the tests.'), whole('THE REPORT', 'end_turn'));
const stopped = (stop_reason) => ({ type: 'stream_event', event: { type: 'message_delta', delta: { stop_reason } } });

for (const [ending, stdout] of [
  ['no result line', THREE_TURNS],
  ['a successful result line with a null result', THREE_TURNS + result({})],
  ['a successful result line with an empty result', THREE_TURNS + result({ result: '', stop_reason: 'end_turn' })],
  ['a last turn that came as deltas alone', ndjson(SYSTEM, whole('I will read the files.'), delta('THE '), delta('REPORT'), stopped('end_turn'))],
]) {
  test(`a run that exits 0 after a last turn of end_turn answers with that turn alone, unmarked: ${ending}`, async () => {
    const r = rig({ stdout });
    const out = await r.call('grok_code_review');
    assert.deepEqual([out.isError, out.text], [undefined, 'THE REPORT']);
    assert.ok(!r.feed().partial, JSON.stringify(r.feed()));
  });
}

const EVERY_TURN = 'I will read the files.\n\nNow the tests.\n\nTHE REPORT';
for (const [ending, run, text] of [
  ['a non-zero exit', { stdout: THREE_TURNS, code: 1 }, EVERY_TURN + EXITED_1],
  ['an outside signal', { stdout: THREE_TURNS, dieOf: 'SIGTERM' }, EVERY_TURN + EARLY('SIGTERM')],
  ['a failed result line with no text', { stdout: THREE_TURNS + failed({}) }, EVERY_TURN + EARLY('error_during_execution')],
  // end_turn is the stop of the turn it came with: the one cut open after it has none.
  ['a turn cut open after the one that said end_turn', { stdout: THREE_TURNS + ndjson(delta('One more')) }, `${EVERY_TURN}\n\nOne more${EARLY('unknown')}`],
  ['a turn that began after it and wrote nothing', { stdout: THREE_TURNS + ndjson({ type: 'stream_event', event: { type: 'message_start', message: {} } }) }, EVERY_TURN + EARLY('unknown')],
]) {
  test(`a turn of end_turn does not finish a run that ended otherwise, and every turn comes back marked: ${ending}`, async () => {
    const r = rig(run);
    assert.equal((await r.call('grok_code_review')).text, text);
    assert.equal(r.feed().partial, true);
  });
}

test('a failed result line with text and no subtype is the answer, marked as ended by an error', async () => {
  const line = { type: 'result', is_error: true, result: 'HALF THE REPORT', stop_reason: null };
  const r = rig({ stdout: ndjson(SYSTEM, whole('the last turn', 'end_turn'), line) });
  assert.equal((await r.call('grok_code_review')).text, `HALF THE REPORT${EARLY('error')}`);
  assert.equal(r.feed().partial, true);
});

test('a failed result line with text gives the answer too, whatever its subtype: the turns before it are left out', async () => {
  for (const subtype of ['error_max_turns', 'error_during_execution']) {
    const out = await rig({ stdout: MID_REPORT + failed({ subtype, result: 'HALF THE REPORT' }), code: 1 }).call('grok_code_review');
    assert.equal(out.text, `HALF THE REPORT${EARLY(subtype)}${EXITED_1}`);
  }
});

test('an outside signal that leaves no text is named in the error, with or without output', async () => {
  for (const [stdout, said] of [[ndjson(SYSTEM), 'grok run ended with no answer (stopReason=unknown) — grok was ended by SIGTERM: (no stderr)'], ['', 'grok was ended by SIGTERM: (no stderr)']]) {
    const out = await rig({ stdout, dieOf: 'SIGTERM' }).call('grok_code_review');
    assert.equal(out.isError, true, out.text);
    assert.equal(out.text, `Grok error: ${said}`);
  }
});

// --- 3. a run that failed says why ---------------------------------------------------

test('a run that printed its first line and failed names the exit code and stderr\'s last line', async () => {
  const r = rig({ stdout: ndjson(SYSTEM), stderr: 'WARN slow start\nError: usage limit reached\n\n', code: 1 });
  const out = await r.call('grok_code_review');
  assert.equal(out.isError, true);
  assert.equal(out.text, 'Grok error: grok run ended with no answer (stopReason=unknown) — grok exited 1: Error: usage limit reached');
});

test('a failure the CLI reported on stdout carries the exit code and stderr\'s last line too', async () => {
  const stdout = ndjson(SYSTEM, { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['request failed'] });
  const out = await rig({ stdout, stderr: 'Error: 429 from upstream', code: 1 }).call('grok_code_review');
  assert.equal(out.text, 'Grok error: grok CLI error: request failed — grok exited 1: Error: 429 from upstream');
});

test('exit 0 with nothing on stdout is an error, with what stderr said', async () => {
  for (const [stderr, said] of [['', '(no stderr)'], ['note\npermission required: read_file was not run\n', 'permission required: read_file was not run']]) {
    const r = rig({ stderr });
    const out = await r.call('grok_research');
    assert.equal(out.isError, true, out.text);
    assert.equal(out.text, `Grok error: grok produced no answer — grok exited 0: ${said}`);
    assert.equal(r.spawns, 2, 'an empty run keeps its one retry');
    assert.equal(r.feed().status, 'error');
  }
});

test('a run that failed before it printed anything shows stderr\'s last line alone', async () => {
  const out = await rig({ stderr: `WARN ${'w'.repeat(100)}\nError: usage limit reached\n\n`, code: 1 }).call('grok_code_review');
  assert.deepEqual([out.isError, out.text], [true, 'Grok error: grok exited 1: Error: usage limit reached']);
});

test('no control or bidi character the CLI printed is left in an error, on any path to one', async () => {
  const raw = 'Error: \u001b[31mdenied\u009b2K \u202egnp.exe';
  const shown = 'Error: \\u001b[31mdenied\\u009b2K \\u202egnp.exe';
  const failedLine = ndjson(SYSTEM, { type: 'result', is_error: true, subtype: raw, errors: [raw] });
  for (const [tool, run, text] of [
    ['grok_code_review', { stderr: raw, code: 1 }, `grok exited 1: ${shown}`],
    ['grok_code_review', { stderr: raw }, `grok produced no answer — grok exited 0: ${shown}`],
    ['grok_code_review', { stdout: ndjson(SYSTEM), stderr: raw, code: 1 }, `grok run ended with no answer (stopReason=unknown) — grok exited 1: ${shown}`],
    ['grok_code_review', { stdout: failedLine, stderr: raw, code: 1 }, `grok CLI error: ${shown} — grok exited 1: ${shown}`],
    ['grok_code_review', { stdout: ndjson(SYSTEM, stopped(raw)) }, `grok run ended with no answer (stopReason=${shown}) — grok exited 0: (no stderr)`],
    ['grok_image', { stdout: `line one\n${raw}`, stderr: raw }, `image run finished without a saved image path on disk — grok exited 0: ${shown}. Raw output: line one\n${shown}`],
  ]) {
    const r = rig({ ...run });
    const out = await r.call(tool);
    assert.deepEqual([out.isError, out.text], [true, `Grok error: ${text}`]);
    assert.doesNotMatch(r.feed().error, /[\u001b\u0080-\u009f\u202a-\u202e]/);
  }
});

test('an image run with no file names the exit code and stderr\'s last line beside its raw output', async () => {
  const r = rig({ stdout: 'I could not do it.', stderr: 'Error: image quota spent\n', code: 1 });
  const out = await r.call('grok_image');
  assert.equal(out.isError, true);
  assert.match(out.text, /without a saved image path on disk — grok exited 1: Error: image quota spent\. Raw output: I could not do it\./);
  assert.equal(r.spawns, 1);
});

test('a cancelled, killed or capped image run with no path says where an image saved before that is', async () => {
  const NOTE = "an image saved before that is under Grok's session directory (~/.grok/sessions, or GROK_HOME)";
  const NO_PATH = 'image run finished without a saved image path on disk';
  for (const stdout of ['', 'Generating the image.']) {
    const killed = await rig({ stdout, hang: true }, { timeoutS: 1 }).call('grok_image');
    assert.equal(killed.isError, true);
    assert.ok(killed.text.startsWith(`Grok error: ${stdout ? NO_PATH : 'grok hard-killed after 1s'}`), killed.text);
    assert.equal(killed.text.split(NOTE).length, 2, killed.text);

    const r = rig({ stdout, hang: true }, { cancel: 'kill' });
    const stop = new AbortController();
    const watch = setInterval(() => { if (existsSync(r.printed)) { clearInterval(watch); stop.abort(); } }, 10);
    const cancelled = await r.call('grok_image', { prompt: 'q' }, { id: 1, signal: stop.signal }).finally(() => clearInterval(watch));
    assert.equal(cancelled.isError, true);
    assert.equal(cancelled.text.split(NOTE).length, 2, cancelled.text);
  }
  const capped = await rig({ stdout: 'n'.repeat(2000) }, { outputCap: 300 }).call('grok_image');
  assert.ok(capped.text.startsWith(`Grok error: ${NO_PATH}`), capped.text);
  assert.equal(capped.text.split(NOTE).length, 2, capped.text);
  // A review has no image to look for.
  const review = await rig({ hang: true }, { timeoutS: 1 }).call('grok_code_review');
  assert.ok(!review.text.includes('session directory'), review.text);
});

test('a failure reported as an object is shown as its text, never as [object Object]', async () => {
  const failed = (o) => ndjson(SYSTEM, { type: 'result', subtype: 'error_during_execution', is_error: true, ...o });
  for (const [line, said] of [
    [failed({ errors: [{ code: 'rate_limit' }, null, 'slow down'] }), '{"code":"rate_limit"}; slow down'],
    [failed({ errors: [], result: { code: 'rate_limit' } }), '{"code":"rate_limit"}'],
  ]) {
    const out = await rig({ stdout: line, code: 1 }).call('grok_code_review');
    assert.equal(out.text, `Grok error: grok CLI error: ${said} — grok exited 1: (no stderr)`);
  }
});

test('a run Grok cancelled itself, with no answer, is not bought a second time', async () => {
  for (const reason of ['cancelled', 'Cancelled']) {
    const r = rig({ stdout: ndjson(SYSTEM, stopped(reason)) });
    const out = await r.call('grok_research');
    assert.ok(out.text.includes(`run ended with no answer (stopReason=${reason})`), out.text);
    assert.equal(r.spawns, 1, reason);
  }
  const other = rig({ stdout: ndjson(SYSTEM, stopped('refusal')) });
  await other.call('grok_research');
  assert.equal(other.spawns, 2, 'another stop keeps its one retry');
});

// --- 4. a prompt too long to start a process with ------------------------------------

/** Run `fn` as if this machine were `platform`: the bound must not depend on where the tests run. */
async function onPlatform(platform, fn) {
  const own = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...own, value: platform });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', own); }
}

test('a spawn the operating system refuses with E2BIG names the prompt\'s size, once', () => onPlatform('darwin', async () => {
  // The system's own refusal: 3 MB is past macOS's whole command line and Linux's one argument.
  const r = rig();
  const out = await r.call('grok_code_review', { prompt: 'q'.repeat(3 * 1024 * 1024) });
  assert.equal(out.isError, true);
  assert.match(out.text, /^Grok error: the prompt is too long: 3145\d{3} bytes with the unit's own preamble, and the operating system refused the argument list \(E2BIG\) — shorten it or split the task$/);
  assert.deepEqual([r.spawns, r.attempts], [1, 1]);
}));

test('on Linux a prompt past the one-argument bound is refused before the spawn, by its bytes', () => onPlatform('linux', async () => {
  const r = rig({ stdout: ndjson({ type: 'result', subtype: 'success', result: 'ok' }) });
  // 65 500 characters, 131 000 bytes: only the preamble carries it past 131 071.
  const out = await r.call('grok_code_review', { prompt: 'é'.repeat(65500) });
  assert.match(out.text, /^Grok error: the prompt is too long: 131\d{3} bytes .*Linux takes at most 131071 in one argument/);
  assert.deepEqual([r.spawns, r.attempts], [0, 1]);
  assert.equal((await r.call('grok_code_review', { prompt: 'q'.repeat(65500) })).text, 'ok');
}));
