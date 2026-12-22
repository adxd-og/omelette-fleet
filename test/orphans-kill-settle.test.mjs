/**
 * omelette-fleet :: test/orphans-kill-settle.test.mjs
 * orphans-2 T2 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T2. A call ends"): under settle 'close', once the
 * hard kill or the abort has fired, the pipes get KILL_SETTLE_MS, and the call then settles though a process the kill
 * did not reach still holds them; a kill after the leader's exit signals its group only when the group had a member at
 * the exit and still has one. The bound is shortened through runProcess's `killSettleMs`. Every process a fake CLI
 * starts ends on its own within HOLD_MS, and is killed in `finally`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KILL_SETTLE_MS, runProcess } from '../core/spawn.mjs';

/** How long a process a fake CLI leaves holds the pipes, at most: its own timeout. */
const HOLD_MS = 4000;
/** The shortened bound, well under HOLD_MS: a `close` that came first would be the holder's own end. */
const SETTLE_MS = 500;
/** The hard kill of the first test: the fake CLI exits after 20–40 ms here (230 ms cold), so it has exited by then. */
const HARD_MS = 1500;

const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-kill-settle-')));

/**
 * A fake CLI. It writes its pid to `pidFile` (whole, by a rename), leaves a process holding its stdout and stderr for
 * HOLD_MS — `holder: 'detached'` in a group of its own (setsid), `'member'` in the CLI's own group, `null` none — prints
 * `answer` (`answer\n`) and exits `code`; with `exits: false` it holds the pipes itself for `lifeMs`, then exits 0.
 */
function cli(dir, { holder = 'detached', exits = true, code = 3, lifeMs = HOLD_MS, answer = 'answer\n' } = {}) {
  const bin = join(dir, 'fake-cli');
  const pidFile = join(dir, 'cli-pid');
  const holders = join(dir, 'holder-pids');
  writeFileSync(bin, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { appendFileSync, renameSync, writeFileSync } = require('fs');",
    `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid));`,
    `renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    holder
      ? `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOLD_MS})'], { detached: ${holder === 'detached'}, stdio: ['ignore', 'inherit', 'inherit'] }); appendFileSync(${JSON.stringify(holders)}, h.pid + '\\n'); h.unref();`
      : '',
    `process.stdout.write(${JSON.stringify(answer)});`,
    exits ? `process.exit(${code});` : `setTimeout(() => process.exit(0), ${lifeMs});`,
  ].join('\n'));
  chmodSync(bin, 0o755);
  // NaN, never 0, until the CLI wrote its pid: `process.kill(0, …)` would name this very process group.
  const pid = () => {
    const n = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : NaN;
    return n > 0 ? n : NaN;
  };
  return {
    bin,
    pid,
    /** The CLI has exited and this process has reaped it, so runProcess has seen its `exit`. */
    reaped: () => {
      if (!(pid() > 0)) return false;
      try { process.kill(pid(), 0); return false; } catch (e) { return e.code === 'ESRCH'; }
    },
    cleanup: () => { if (existsSync(holders)) for (const l of readFileSync(holders, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l)); },
  };
}

/** The group signals (not the existence probes) passed to `process.kill`, recorded; delivered only with `deliver`. */
function recordGroupSignals(t, { deliver }) {
  const real = process.kill.bind(process);
  const sent = [];
  t.mock.method(process, 'kill', (pid, sig) => {
    if (typeof pid === 'number' && pid < 0 && sig !== 0) {
      sent.push([pid, sig]);
      return deliver ? real(pid, sig) : true;
    }
    return real(pid, sig);
  });
  return sent;
}

/** Wait for `check` to hold, polling; the cap is a hang detector, not the thing tested. */
async function until(check, what) {
  const end = Date.now() + HOLD_MS;
  while (!check()) {
    if (Date.now() > end) throw new Error(`gave up waiting for ${what}`);
    await new Promise((res) => setTimeout(res, 10));
  }
}

const exitLine = (lines) => lines.find((l) => l.startsWith('exit ')) || '';

test('a CLI that exits and leaves a process in a group of its own on the pipes: the hard kill signals nothing, and the call settles the bound later', { timeout: 20_000 }, async (t) => {
  assert.equal(KILL_SETTLE_MS, 5000);
  const fake = cli(scratch());
  const sent = recordGroupSignals(t, { deliver: true });
  const lines = [];
  try {
    const t0 = Date.now();
    const r = await runProcess({ bin: fake.bin, args: [], hardKillMs: HARD_MS, killSettleMs: SETTLE_MS, log: (m) => lines.push(m) });
    const ms = Date.now() - t0;
    assert.equal(r.code, 3, 'the CLI exited on its own, before the hard kill');
    assert.equal(r.signal, null);
    assert.equal(r.killed, true);
    assert.equal(r.cancelled, false);
    assert.equal(r.stdout, 'answer\n');
    assert.deepEqual(sent, [], 'a group signal after the exit of a CLI whose group was empty');
    assert.match(exitLine(lines), / · PIPES-HELD/);
    // The bound counts from the kill. About 2.0 s here; the budget is three times that.
    assert.ok(ms >= HARD_MS + SETTLE_MS - 50, `settled after ${ms} ms, before the bound`);
    assert.ok(ms < 6000, `settled after ${ms} ms`);
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('…and the same under an abort that comes after the CLI exited', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch());
  const sent = recordGroupSignals(t, { deliver: true });
  const lines = [];
  const controller = new AbortController();
  try {
    // No hard kill: the abort is the only thing that can end this call.
    const call = runProcess({ bin: fake.bin, args: [], signal: controller.signal, killSettleMs: SETTLE_MS, log: (m) => lines.push(m) });
    await until(fake.reaped, 'the CLI to exit');
    const t0 = Date.now();
    controller.abort();
    const r = await call;
    const ms = Date.now() - t0;
    assert.equal(r.cancelled, true);
    assert.equal(r.killed, true);
    assert.equal(r.code, 3);
    assert.equal(r.signal, null);
    assert.equal(r.stdout, 'answer\n');
    assert.deepEqual(sent, [], 'a group signal after the exit of a CLI whose group was empty');
    assert.match(exitLine(lines), / · PIPES-HELD/);
    // About 0.5 s here; the budget is five times that.
    assert.ok(ms >= SETTLE_MS - 50, `settled ${ms} ms after the abort, before the bound`);
    assert.ok(ms < 2500, `settled ${ms} ms after the abort`);
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('a kill after the CLI exited still reaches what stayed in its group, and `close` settles as it always did', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { holder: 'member' });
  const sent = recordGroupSignals(t, { deliver: true });
  const lines = [];
  const controller = new AbortController();
  try {
    const call = runProcess({ bin: fake.bin, args: [], signal: controller.signal, killSettleMs: SETTLE_MS, log: (m) => lines.push(m) });
    await until(fake.reaped, 'the CLI to exit');
    controller.abort();
    const r = await call;
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']], 'the group kept a member: it is signalled');
    assert.equal(r.code, 3);
    assert.equal(r.signal, null);
    assert.equal(r.killed, true);
    assert.equal(r.stdout, 'answer\n');
    assert.doesNotMatch(exitLine(lines), /PIPES-HELD/);
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('a leader whose exit is never seen settles at the bound as killed: code null, signal SIGKILL', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { holder: null, exits: false });
  // The kill is recorded and swallowed: the leader lives on, holding its own pipes.
  const sent = recordGroupSignals(t, { deliver: false });
  const lines = [];
  try {
    const r = await runProcess({ bin: fake.bin, args: [], hardKillMs: 200, killSettleMs: SETTLE_MS, log: (m) => lines.push(m) });
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']], 'the leader had not exited: its group is signalled');
    assert.equal(r.code, null);
    assert.equal(r.signal, 'SIGKILL');
    assert.equal(r.killed, true);
    assert.match(exitLine(lines), / · PIPES-HELD/);
  } finally {
    t.mock.restoreAll();
    // Not yet exited (HOLD_MS), so not reaped: the pid is still the leader's.
    killQuietly(fake.pid());
    fake.cleanup();
  }
});

/* ── Debt C5: a run that ended by itself with code 0 was not killed ──────── */

/** runProcess on a clock the test moves: the hard kill and the bound fire at `tick`, not after a wait. */
function clockedRun(t, fake, o = {}) {
  const lines = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = runProcess({ bin: fake.bin, args: [], hardKillMs: HARD_MS, killSettleMs: SETTLE_MS, log: (m) => lines.push(m), ...o });
  return { call, lines, tick: (ms) => t.mock.timers.tick(ms) };
}

/** `until` with this process's real clock, for a test whose setTimeout is mocked. */
const realSetTimeout = setTimeout;
async function untilReal(check, what) {
  const end = Date.now() + HOLD_MS;
  while (!check()) {
    if (Date.now() > end) throw new Error(`gave up waiting for ${what}`);
    await new Promise((res) => realSetTimeout(res, 10));
  }
}

test('a CLI that exited 0 before the hard kill, its pipes held by a process it left: not killed, and the log line says what happened', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { code: 0 });
  try {
    const { call, lines, tick } = clockedRun(t, fake);
    await untilReal(fake.reaped, 'the CLI to exit');
    tick(HARD_MS);
    tick(SETTLE_MS);
    const r = await call;
    assert.equal(r.killed, false);
    assert.equal(r.cancelled, false);
    assert.equal(r.code, 0);
    assert.equal(r.signal, null);
    assert.equal(r.stdout, 'answer\n');
    assert.match(exitLine(lines), / · HARD-KILLED · PIPES-HELD/);
  } finally { t.mock.restoreAll(); t.mock.timers.reset(); fake.cleanup(); }
});

test('…but one that wrote nothing is killed all the same: there is no answer to keep whole, and a unit would retry it', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { code: 0, answer: '' });
  try {
    const { call, tick } = clockedRun(t, fake);
    await untilReal(fake.reaped, 'the CLI to exit');
    tick(HARD_MS);
    tick(SETTLE_MS);
    const r = await call;
    assert.equal(r.killed, true);
    assert.equal(r.stdout, '');
  } finally { t.mock.restoreAll(); t.mock.timers.reset(); fake.cleanup(); }
});

for (const [when, steps] of [
  ['before the hard kill', ({ controller }) => { controller.abort(); }],
  ['between the hard kill and the bound', ({ controller, tick }) => { tick(HARD_MS); controller.abort(); }],
]) {
  test(`…but a cancel ${when} keeps \`killed: true\`, whatever code the CLI exited with`, { timeout: 20_000 }, async (t) => {
    const fake = cli(scratch(), { code: 0 });
    const controller = new AbortController();
    try {
      const { call, tick } = clockedRun(t, fake, { signal: controller.signal });
      await untilReal(fake.reaped, 'the CLI to exit');
      steps({ controller, tick });
      tick(SETTLE_MS);
      const r = await call;
      assert.equal(r.code, 0);
      assert.equal(r.cancelled, true);
      assert.equal(r.killed, true);
    } finally { t.mock.restoreAll(); t.mock.timers.reset(); fake.cleanup(); }
  });
}

test('…and so does an exit 0 seen only after the hard kill', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { holder: null, exits: false, lifeMs: 1000 });
  // The kill is recorded and swallowed: the CLI reaches its own exit 0 after it.
  const sent = recordGroupSignals(t, { deliver: false });
  try {
    const { call, tick } = clockedRun(t, fake);
    await untilReal(() => fake.pid() > 0, 'the CLI to start');
    tick(HARD_MS);
    const r = await call;
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']]);
    assert.equal(r.code, 0);
    assert.equal(r.killed, true);
  } finally { t.mock.restoreAll(); t.mock.timers.reset(); fake.cleanup(); }
});
