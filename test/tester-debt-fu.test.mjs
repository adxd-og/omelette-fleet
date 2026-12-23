/**
 * omelette-fleet :: test/tester-debt-fu.test.mjs
 * Debt plan FU, the tester's rows: a paid answer beside a stray status line, a
 * refusal far into one line of agy's words, and the time the unit takes over a
 * long `error` of agy's envelope.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { readRound } from '../units/gemini/test.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';

const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });
const envelope = (over) => JSON.stringify({ status: 'ERROR', response: '', ...over });

/** gemini_research with every spawn answered in-process by `run`; no wait before a retry. */
async function research(run) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-fu-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  let spawns = 0;
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: async () => { spawns++; return run; },
          retry: (fn, opts) => boundedRetry(fn, { ...opts, delayMs: 1 }),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  const out = await rt.callTool('gemini_research', { prompt: 'q' });
  return { ...out, spawns };
}

// A log line that says nothing but a status is not the run's envelope while the whole envelope stands above it.
test('a whole answer followed by a line that holds a status alone is still the answer, and is not run twice', async () => {
  const whole = JSON.stringify({ status: 'SUCCESS', response: 'paid answer', conversation_id: 'c-1' });
  for (const trailing of ['{"status":"SUCCESS"}', '{"status":"ERROR"}']) {
    const out = await research(res({ stdout: `${whole}\n${trailing}\n` }));
    assert.equal(out.spawns, 1, `${trailing}: ${out.text}`);
    assert.equal(out.text, 'paid answer', trailing);
  }
});

const REFUSAL = 'a tool required the "read_file" permission that headless mode cannot prompt for.';
/** Words ahead of the refusal on its own line: more than the 500 characters an error shows. */
const AHEAD = 'the tool call failed. '.repeat(30);

test('a refusal far into one line of the envelope\'s error is still shown, and is not retried', async () => {
  for (const error of [`${AHEAD}${REFUSAL}`, { details: AHEAD, message: REFUSAL }]) {
    const out = await research(res({ stdout: envelope({ error }) }));
    assert.equal(out.spawns, 1, out.text);
    assert.match(out.text, /required the \\?"read_file\\?" permission/);
  }
});

test('gemini_test: a round that ended early shows the refusal it names, however far into its line it stands', () => {
  const end = readRound({ code: 1, stdout: envelope({ error: `${AHEAD}${REFUSAL}` }), stderr: '' }).end;
  assert.match(end, /required the "read_file" permission/);
});

/**
 * interpretAgy over an envelope, in a child that is killed at 5 s: a match that
 * goes back over its input holds the whole server, and no timer in it can fire.
 * `error` is the source text of an expression, built in the child.
 */
function interpretIn5s(response, error) {
  const adapter = new URL('../units/gemini/adapter.mjs', import.meta.url).href;
  const code = `
    import { interpretAgy } from ${JSON.stringify(adapter)};
    const stdout = JSON.stringify({ status: ${JSON.stringify(response ? 'SUCCESS' : 'ERROR')}, response: ${JSON.stringify(response)}, error: ${error} });
    try { interpretAgy({ stdout, stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false }, { timeoutS: 30, allow: [] }); } catch { /* an error in time is in time */ }
    process.stdout.write('done');
  `;
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 5000, killSignal: 'SIGKILL', encoding: 'utf8' });
}

test('an error of 400 000 characters holding a URL that ends in punctuation is read within 5 s', () => {
  const r = interpretIn5s('', "'https://' + '.'.repeat(400000) + 'a'");
  assert.equal(r.stdout, 'done', `killed by ${r.signal}: ${r.stderr}`);
});

test('a successful answer beside an error of 400 000 letters is returned within 5 s', () => {
  const r = interpretIn5s('paid answer', "'a'.repeat(400000)");
  assert.equal(r.stdout, 'done', `killed by ${r.signal}: ${r.stderr}`);
});

// --- rows for what no other row held (the mutation check) --------------------------

/** A runtime whose every spawn is answered by `answer(o)`; `call` gives the tool's result and the spawns so far. */
function rig(answer) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-fu-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  let spawns = 0;
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: async (o) => { spawns++; return answer(o); },
          retry: (fn, opts) => boundedRetry(fn, { ...opts, delayMs: 1 }),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  return async (tool = 'gemini_research') => ({ ...(await rt.callTool(tool, { prompt: 'q' })), spawns });
}

const SIGN_IN_LEAD = 'Gemini error: agy asked for a sign-in — run `agy` once and sign in, then call again';

test('a token request named with a stop or a bracket after it is no sign-in, and a path that only holds /token is one', async () => {
  for (const stderr of ['the request failed (https://accounts.google.com/o/oauth2/token).', 'no answer from https://id.example/oauth/token.']) {
    const out = await rig(() => res({ stderr, code: 1 }))();
    assert.ok(out.text.startsWith('Gemini error: agy exited 1: '), out.text);
    assert.equal(out.spawns, 2);
  }
  const out = await rig(() => res({ stderr: 'open https://id.example/oauth/tokens/authorize', code: 1 }))();
  assert.ok(out.text.startsWith(SIGN_IN_LEAD), out.text);
});

test('with no envelope\'s error quoted, stderr is read for the retry as before: a permission it names is not run twice', async () => {
  const out = await rig(() => res({ stderr: 'open /x: permission denied', code: 1 }))();
  assert.equal(out.spawns, 1, out.text);
});

test('the advice to add an allow rule is no refused tool call: beside it a failed sign-in is still a failed sign-in', async () => {
  const out = await rig(() => res({ stderr: 'add an allow-rule under permissions.allow\nAuthentication required', code: 1 }))();
  assert.ok(out.text.startsWith(`${SIGN_IN_LEAD}; agy said: `), out.text);
});

test('where agy prints a refusal and then its advice, the error opens on the refusal', async () => {
  const stderr = `${REFUSAL}\nadd an allow-rule under permissions.allow\nbye`;
  const out = await rig(() => res({ stderr, code: 1 }))();
  assert.ok(out.text.startsWith(`Gemini error: agy exited 1: ${REFUSAL}\n`), out.text);
});

test('a failed sign-in shows the envelope\'s finished_reason, and at most 500 characters of each source', async () => {
  const reason = await rig(() => res({ stdout: envelope({ finished_reason: 'keyring_locked' }), stderr: 'Authentication required', code: 1 }))();
  assert.equal(reason.text, `${SIGN_IN_LEAD}; agy said: keyring_locked`);
  const long = await rig(() => res({ stdout: envelope({ error: `e${'x'.repeat(900)}` }), stderr: `Authentication required\n${'y'.repeat(900)}`, code: 1 }))();
  assert.equal(long.text, `${SIGN_IN_LEAD}; agy said: e${'x'.repeat(499)}\n${'y'.repeat(500)}`);
});

test('gemini_image names no part of its directory: beside a failed sign-in, across a cut, or in the image\'s fault', async () => {
  const rows = [
    (o) => res({ stdout: envelope({ error: `Authentication required\n${'y'.repeat(465)} keyring in ${o.cwd} is locked` }), code: 1 }),
    // In these two the directory's name stands where the 500 characters end.
    (o) => res({ stdout: envelope({ error: `${'y'.repeat(450)} cannot write ${o.cwd}/a.png` }), code: 1 }),
    (o) => { writeFileSync(join(o.cwd, 'a\u0001b.png'), 'PNG'); return res({ stderr: 'boom', code: 1 }); },
  ];
  for (const row of rows) {
    let cwd = '';
    const out = await rig((o) => { cwd = o.cwd; return row(o); })('gemini_image');
    assert.equal(out.isError, true, out.text);
    assert.ok(!out.text.includes(cwd.slice(0, 12)), out.text);
  }
});

test('a .git whose HEAD is a named pipe is gone past, and the server is not held by it', { skip: process.platform === 'win32' }, () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-debt-fu-')));
  mkdirSync(join(top, '.agents'));
  writeFileSync(join(top, '.agents', 'hooks.json'), '{}');
  writeFileSync(join(top, '.git'), 'gitdir: elsewhere\n');
  for (const d of ['objects', 'refs']) mkdirSync(join(top, 'a', '.git', d), { recursive: true });
  assert.equal(spawnSync('/usr/bin/mkfifo', [join(top, 'a', '.git', 'HEAD')], { timeout: 5000 }).status, 0);
  const home = mkdtempSync(join(tmpdir(), 'omelette-debt-fu-'));
  writeFileSync(join(home, 'fleet.config.json'), '{}');
  const at = (p) => JSON.stringify(new URL(p, import.meta.url).href);
  const code = `
    import unit from ${at('../units/gemini/adapter.mjs')};
    import { createUnitRuntime } from ${at('../core/unit.mjs')};
    const rt = createUnitRuntime(unit, { env: { ...process.env, OMELETTE_HOME: ${JSON.stringify(home)}, AGY_BIN: process.execPath } });
    const out = await rt.callTool('gemini_research', { prompt: 'q', cwd: ${JSON.stringify(join(top, 'a'))} });
    process.stdout.write(out.text);
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 5000, killSignal: 'SIGKILL', encoding: 'utf8' });
  assert.ok(r.stdout.includes(join(top, '.agents', 'hooks.json')), `signal=${r.signal} ${r.stdout}${r.stderr}`);
});
