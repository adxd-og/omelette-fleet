/**
 * omelette-fleet :: test/tester-orphans-kill-settle.test.mjs
 * Tester's file for orphans-2 T2 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T2. A call ends"). It adds what
 * test/orphans-kill-settle.test.mjs leaves unpinned:
 *   - a hard kill after the leader's exit follows the rule on BOTH halves: a group empty at the exit gets no signal even
 *     when it has a member again at the kill, and one that had a member at the exit gets none when it is empty again;
 *   - settle 'exit' does not take the new bound: a call under it is not settled early, nor marked PIPES-HELD;
 *   - the pipes are destroyed (not just abandoned) when the bound fires: a process that ran the call can exit at once;
 *   - nothing settles twice: one exit line, though the destroyed pipes close afterwards.
 * Every process a fake CLI starts ends on its own within HOLD_MS (4 s) and is killed in `finally`; the bound is shortened
 * through runProcess's `killSettleMs`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runProcess } from '../core/spawn.mjs';

const HOLD_MS = 4000;
const SPAWN_URL = pathToFileURL(new URL('../core/spawn.mjs', import.meta.url).pathname).href;

const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tkill-settle-')));
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** A fake CLI that leaves a detached holder on its pipes (HOLD_MS), prints `answer` and exits 3; `exits: false` keeps the CLI itself alive for HOLD_MS, `holder: false` leaves none. */
function cli(dir, { holder = true, exits = true } = {}) {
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
      ? `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOLD_MS})'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }); appendFileSync(${JSON.stringify(holders)}, h.pid + '\\n'); h.unref();`
      : '',
    "process.stdout.write('answer\\n');",
    exits ? 'process.exit(3);' : `setTimeout(() => process.exit(0), ${HOLD_MS});`,
  ].join('\n'));
  chmodSync(bin, 0o755);
  const pid = () => {
    const n = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : NaN;
    return n > 0 ? n : NaN;
  };
  return {
    bin,
    pid,
    reaped: () => {
      if (!(pid() > 0)) return false;
      try { process.kill(pid(), 0); return false; } catch (e) { return e.code === 'ESRCH'; }
    },
    cleanup: () => { if (existsSync(holders)) for (const l of readFileSync(holders, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l)); },
  };
}

/**
 * The group's membership, simulated as a function of the time since `t0`: `looksEmpty(ms)` says whether the existence
 * probe (`kill(-pgid, 0)`) throws ESRCH. Signals (sig !== 0) are recorded, never delivered; everything else is real.
 */
function simulateGroup(t, looksEmpty) {
  const real = process.kill.bind(process);
  const sent = [];
  const clock = { t0: Date.now() };
  t.mock.method(process, 'kill', (pid, sig) => {
    if (typeof pid === 'number' && pid < 0) {
      if (sig !== 0) { sent.push([pid, sig]); return true; }
      if (looksEmpty(Date.now() - clock.t0)) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
      return true;
    }
    return real(pid, sig);
  });
  return { sent, clock };
}

const exitLines = (lines) => lines.filter((l) => l.startsWith('exit '));

test('a hard kill after the exit of a CLI whose group was empty at the exit sends nothing, though the id has a member again', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch());
  // Empty for the first 800 ms (the CLI exits by ~250 ms even cold), occupied from then on: an id handed on. Kill at 1500.
  const { sent, clock } = simulateGroup(t, (ms) => ms < 800);
  const lines = [];
  try {
    clock.t0 = Date.now();
    const r = await runProcess({ bin: fake.bin, args: [], hardKillMs: 1500, killSettleMs: 300, log: (m) => lines.push(m) });
    assert.equal(r.killed, true);
    assert.equal(r.code, 3);
    assert.deepEqual(sent, [], 'a group signal for a group that was empty at the CLI exit');
    assert.equal(exitLines(lines).length, 1);
    assert.match(exitLines(lines)[0], / · PIPES-HELD/);
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('a hard kill after the exit of a CLI whose group had a member at the exit sends nothing once the group is empty', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch());
  // Occupied while the CLI exits (up to 800 ms), empty at the kill (1500 ms).
  const { sent, clock } = simulateGroup(t, (ms) => ms >= 800);
  try {
    clock.t0 = Date.now();
    const r = await runProcess({ bin: fake.bin, args: [], hardKillMs: 1500, killSettleMs: 300 });
    assert.equal(r.killed, true);
    assert.equal(r.code, 3);
    assert.deepEqual(sent, [], 'a group signal for a group that was empty at the kill');
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('settle \'exit\' takes no pipe bound of the kill: an abort after the exit does not settle it early, nor mark PIPES-HELD', { timeout: 20_000 }, async () => {
  const fake = cli(scratch());
  const lines = [];
  const controller = new AbortController();
  try {
    const call = runProcess({ bin: fake.bin, args: [], settle: 'exit', signal: controller.signal, killSettleMs: 100, log: (m) => lines.push(m) });
    const end = Date.now() + HOLD_MS;
    while (!fake.reaped()) { if (Date.now() > end) throw new Error('the CLI never exited'); await sleep(10); }
    const t0 = Date.now();
    controller.abort();
    const r = await call;
    const ms = Date.now() - t0;
    assert.equal(r.cancelled, true);
    assert.equal(r.code, 3);
    assert.equal(r.stdout, 'answer\n');
    assert.equal(exitLines(lines).length, 1);
    assert.doesNotMatch(exitLines(lines)[0], /PIPES-HELD/);
    // settle 'exit' answers SETTLE_PIPE_WAIT_MS (1 s) after the exit, not killSettleMs after the abort.
    assert.ok(ms >= 400, `settled ${ms} ms after the abort: the 'close' bound was taken`);
  } finally { fake.cleanup(); }
});

test('after the bound the pipes are destroyed: a process that ran the call exits at once, the holder still alive; one exit line', { timeout: 20_000 }, async () => {
  const dir = scratch();
  const fake = cli(dir);
  const script = join(dir, 'caller.mjs');
  writeFileSync(script, [
    `import { runProcess } from ${JSON.stringify(SPAWN_URL)};`,
    'const lines = [];',
    `const r = await runProcess({ bin: ${JSON.stringify(fake.bin)}, args: [], hardKillMs: 300, killSettleMs: 300, log: (m) => lines.push(m) });`,
    // The destroyed pipes close after the settle; a second settle would be a second line.
    "await new Promise((res) => setTimeout(res, 200));",
    "console.log(JSON.stringify({ killed: r.killed, code: r.code, exitLines: lines.filter((l) => l.startsWith('exit ')).length, held: /PIPES-HELD/.test(lines.join('\\n')) }));",
  ].join('\n'));
  try {
    const t0 = Date.now();
    const out = await new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'inherit'] });
      const killer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('the caller did not exit within 8 s')); }, 8000);
      let buf = '';
      p.stdout.on('data', (c) => { buf += c; });
      p.on('close', (code) => { clearTimeout(killer); resolve({ code, buf }); });
    });
    const ms = Date.now() - t0;
    assert.equal(out.code, 0);
    assert.deepEqual(JSON.parse(out.buf), { killed: true, code: 3, exitLines: 1, held: true });
    // About 1.0 s here (0.3 + 0.3 + 0.2 + start-up); the holder alone would keep it for 4 s. Budget: three times.
    assert.ok(ms < 5000, `the caller exited after ${ms} ms: a pipe stayed open`);
  } finally { fake.cleanup(); }
});

test('killGroupOnExit: a CLI that exited with an empty group is not signalled at the hard kill, nor when the call settles at the bound', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch());
  // The real group is empty throughout (the holder sits in a group of its own).
  const { sent } = simulateGroup(t, () => true);
  const lines = [];
  try {
    const r = await runProcess({ bin: fake.bin, args: [], hardKillMs: 1000, killSettleMs: 300, killGroupOnExit: true, log: (m) => lines.push(m) });
    assert.equal(r.killed, true);
    assert.equal(r.code, 3);
    assert.match(exitLines(lines)[0], / · PIPES-HELD/, 'the call settled at the bound, through `done`');
    assert.deepEqual(sent, [], 'a group signal for a group that was empty at the CLI exit');
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('killGroupOnExit: a leader whose exit was never seen is signalled at the hard kill, and not again when the call settles', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { holder: false, exits: false });
  // The kills are recorded and swallowed: the leader lives on, holding its own pipes.
  const { sent } = simulateGroup(t, () => false);
  try {
    const r = await runProcess({ bin: fake.bin, args: [], hardKillMs: 200, killSettleMs: 300, killGroupOnExit: true });
    assert.equal(r.signal, 'SIGKILL');
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']], 'a group is signalled once (the 1.15.1 panel)');
  } finally {
    t.mock.restoreAll();
    killQuietly(fake.pid());
    fake.cleanup();
  }
});
