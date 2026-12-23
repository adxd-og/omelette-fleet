/**
 * omelette-fleet :: test/panel-1.15.1.test.mjs
 * The 1.15.1 release panel's fix round, the rules that live in core/spawn.mjs and in a server's shutdown:
 *   - a process group is signalled once: neither a second kill nor the settle at the pipe bound signals it again, and
 *     it leaves the live list with the signal (so killLiveGroups does not signal it either);
 *   - at the pipe bound stdin is destroyed with stdout and stderr: the rest of a write is not delivered after the call;
 *   - a server told to stop starts no more sweeps.
 * Every process a fake CLI starts ends on its own within HOLD_MS, and is killed in `finally`; the pipe bound is
 * shortened through runProcess's `killSettleMs`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { killLiveGroups, liveGroupCount, runProcess } from '../core/spawn.mjs';
import { sweepRuns } from '../core/runs.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import gemini from '../units/gemini/adapter.mjs';

/** How long a process a fake CLI leaves holds the pipes, at most: its own timeout. */
const HOLD_MS = 4000;

const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-panel-1151-')));

/** The pid a fake wrote to `pidFile` (whole, by a rename); NaN, never 0, until then: `process.kill(0, …)` would name this very process group. */
const pidIn = (pidFile) => () => {
  const n = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : NaN;
  return n > 0 ? n : NaN;
};
const writePid = (pidFile) => [
  `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid));`,
  `renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
];

/**
 * A fake CLI. It writes its pid, leaves a member of its own process group holding its stdout and stderr for HOLD_MS,
 * prints `answer` and exits 3.
 */
function cli(dir) {
  const bin = join(dir, 'fake-cli');
  const pidFile = join(dir, 'cli-pid');
  const holders = join(dir, 'holder-pids');
  writeFileSync(bin, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { appendFileSync, renameSync, writeFileSync } = require('fs');",
    ...writePid(pidFile),
    `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOLD_MS})'], { stdio: ['ignore', 'inherit', 'inherit'] }); appendFileSync(${JSON.stringify(holders)}, h.pid + '\\n'); h.unref();`,
    "process.stdout.write('answer\\n');",
    'process.exit(3);',
  ].join('\n'));
  chmodSync(bin, 0o755);
  const pid = pidIn(pidFile);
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

/**
 * The signals (not the existence probes) sent to a process group, recorded and never delivered: the member lives on,
 * so the group id still has one after the kill — what a stranger that took the id would look like to the probe.
 */
function recordGroupSignals(t) {
  const real = process.kill.bind(process);
  const sent = [];
  t.mock.method(process, 'kill', (pid, sig) => {
    if (typeof pid === 'number' && pid < 0 && sig !== 0) { sent.push([pid, sig]); return true; }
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

test('a group is signalled once: the hard-kill timer after an abort and the settle at the bound (killGroupOnExit) send nothing more, though its id still has a member', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch());
  const sent = recordGroupSignals(t);
  const lines = [];
  const controller = new AbortController();
  try {
    // The abort is the first kill; the timer (1 s) is a second one; the bound (2 s after the abort) settles the call.
    const call = runProcess({ bin: fake.bin, args: [], signal: controller.signal, hardKillMs: 1000, killSettleMs: 2000, killGroupOnExit: true, log: (m) => lines.push(m) });
    await until(fake.reaped, 'the CLI to exit');
    controller.abort();
    const r = await call;
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']]);
    assert.equal(r.cancelled, true);
    assert.equal(r.killed, true);
    assert.equal(r.code, 3);
    assert.match(lines.find((l) => l.startsWith('exit ')) || '', / · PIPES-HELD/, 'the call settled at the bound, through `done`');
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test('a signalled group leaves the live list with the signal: liveGroupCount no longer counts it and killLiveGroups does not signal it', { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch());
  const sent = recordGroupSignals(t);
  const controller = new AbortController();
  const before = liveGroupCount();
  try {
    const call = runProcess({ bin: fake.bin, args: [], signal: controller.signal, killSettleMs: 1000 });
    await until(fake.reaped, 'the CLI to exit');
    assert.equal(liveGroupCount(), before + 1, 'the group had a member at the exit: still listed');
    controller.abort();
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']]);
    assert.equal(liveGroupCount(), before);
    assert.equal(killLiveGroups(), 0);
    assert.deepEqual(sent, [[-fake.pid(), 'SIGKILL']], 'killLiveGroups signalled the group a second time');
    await call;
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

// Node destroys a child's stdin at the child's own exit, so the bound's destroy matters only for a leader still alive
// then (its kill had no effect): the kill is swallowed here, and the leader reads its stdin only once the call settled.
test('at the bound stdin is destroyed too: a leader still alive then finds its stdin closed after what the pipe held, not the rest of the write', { timeout: 20_000 }, async (t) => {
  const dir = scratch();
  const bin = join(dir, 'fake-cli');
  const pidFile = join(dir, 'cli-pid');
  const go = join(dir, 'go');
  const count = join(dir, 'count');
  const TEXT = 1 << 20;
  writeFileSync(bin, [
    `#!${process.execPath}`,
    "const { existsSync, renameSync, writeFileSync } = require('fs');",
    ...writePid(pidFile),
    `const end = Date.now() + ${HOLD_MS};`,
    'const wait = setInterval(() => {',
    '  if (Date.now() > end) process.exit(1);',
    `  if (!existsSync(${JSON.stringify(go)})) return;`,
    '  clearInterval(wait);',
    '  let n = 0;',
    `  process.stdin.on('data', (c) => { n += c.length; }).on('end', () => { writeFileSync(${JSON.stringify(count)}, String(n)); process.exit(0); });`,
    '}, 10);',
  ].join('\n'));
  chmodSync(bin, 0o755);
  const pid = pidIn(pidFile);
  const sent = recordGroupSignals(t);
  const lines = [];
  try {
    const r = await runProcess({ bin, args: [], stdinText: 'x'.repeat(TEXT), hardKillMs: 2000, killSettleMs: 200, log: (m) => lines.push(m) });
    assert.deepEqual(sent, [[-pid(), 'SIGKILL']]);
    assert.equal(r.signal, 'SIGKILL', 'the leader\'s exit was never seen');
    assert.match(lines.find((l) => l.startsWith('exit ')) || '', / · PIPES-HELD/);
    writeFileSync(go, '');
    await until(() => existsSync(count), 'the leader to read its stdin to the end');
    const read = Number(readFileSync(count, 'utf8'));
    assert.ok(read < TEXT, `the leader read ${read} of ${TEXT} bytes: stdin was still being written after the bound`);
  } finally {
    t.mock.restoreAll();
    killQuietly(pid());
  }
});

test('a server told to stop starts no more sweeps: after shutdown a pass over a root holding a run to sweep starts nothing', async () => {
  const base = scratch();
  const root = join(base, 'runs');
  const run = join(root, 'run-1');
  mkdirSync(join(run, 'clone'), { recursive: true });
  writeFileSync(join(run, 'clone', 'f'), 'x\n');
  writeFileSync(join(run, 'owner.json'), JSON.stringify({ v: 1, pid: 1001, tool: 't', made: new Date().toISOString(), kept: false, ended: true }));
  const rt = createUnitRuntime(gemini, { env: { PATH: process.env.PATH, HOME: base, OMELETTE_HOME: base } });
  try {
    rt.shutdown();
    const spawned = [];
    let clockReads = 0;
    const r = await sweepRuns({ root, tool: 't', now: () => { clockReads++; return Date.now(); }, spawn: async (o) => { spawned.push(o); } });
    assert.deepEqual(r, { removed: [], failed: [] });
    assert.equal(clockReads, 0, 'a pass was started');
    assert.deepEqual(spawned, []);
    assert.ok(existsSync(join(run, 'clone', 'f')));
  } finally { rmSync(base, { recursive: true, force: true }); }
});
