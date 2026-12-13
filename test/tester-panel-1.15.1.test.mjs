/**
 * omelette-fleet :: test/tester-panel-1.15.1.test.mjs
 * The 1.15.1 panel's fix round, the rules no other file pins (second pass of the tester):
 *   - sweepRun's `halted` is checked before the chmod too, not only before the rm;
 *   - the not-removed line names the rm's code only when it is neither 0 nor 1, never its stderr, and a chmod that ends
 *     non-zero alone fails nothing;
 *   - releaseWorkDir with `ifEmpty` forgets the directory it was given (shutdown's removeWorkDirs never takes it) and
 *     leaves one takeWorkDir never listed alone;
 *   - a hard kill followed by an abort signals the group once.
 * Every process a fake CLI starts ends on its own within HOLD_MS and is killed in `finally`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSweeper, sweepRun } from '../core/runs.mjs';
import { releaseWorkDir, removeWorkDirs, runProcess, takeWorkDir } from '../core/spawn.mjs';

const HOLD_MS = 4000;
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-panel-')));
const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

/** A run as the sweep sees it: the three directories and `out`, each holding a file, and an owner record. */
function makeRun(base) {
  const dir = join(base, 'run-1');
  mkdirSync(dir);
  for (const d of ['clone', 'tmp', 'home', 'out']) {
    mkdirSync(join(dir, d));
    writeFileSync(join(dir, d, 'f'), 'x\n');
  }
  writeFileSync(join(dir, 'owner.json'), JSON.stringify({ v: 1, pid: 1001, tool: 't', made: new Date().toISOString(), kept: false, ended: true }));
  return dir;
}
/** runProcess's stand-in for the sweep: `/bin/rm` empties the three directories (never `out`), whatever `rm` answers. */
function spawnWith({ chmod, rm }, calls = []) {
  const spawn = async (o) => {
    const isRm = o.args.includes('/bin/rm');
    calls.push(isRm ? 'rm' : 'chmod');
    if (isRm) {
      const at = o.args.indexOf('/bin/rm');
      for (const d of o.args.slice(at + 2)) for (const name of readdirSync(d)) rmSync(join(d, name), { recursive: true, force: true });
      return rm;
    }
    return chmod;
  };
  return spawn;
}

test('sweepRun told to halt before its first spawn starts neither the chmod nor the rm, leaves the run as it is and logs why', async () => {
  const base = scratch();
  try {
    const dir = makeRun(base);
    const calls = [];
    const logs = [];
    const ok = await sweepRun(dir, { tool: 't', row: 'r', log: (l) => logs.push(l), spawn: spawnWith({ chmod: { code: 0 }, rm: { code: 0 } }, calls), halted: () => true });
    assert.equal(ok, false);
    assert.deepEqual(calls, []);
    assert.deepEqual(logs, [`t sweep: not removed: ${dir} — the server is stopping`]);
    for (const d of ['clone', 'tmp', 'home', 'out']) assert.ok(existsSync(join(dir, d, 'f')), d);
    assert.ok(existsSync(join(dir, 'owner.json')));
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('the not-removed line names the rm only for a code other than 0 and 1 or a signal, and never its stderr', async () => {
  const base = scratch();
  try {
    // A removal that leaves the clone full: ENOTEMPTY, whatever the rm answered. `rm` is what the seam reports.
    const failing = async (rm) => {
      const dir = join(base, `run-${Math.random().toString(36).slice(2)}`);
      mkdirSync(join(dir, 'clone'), { recursive: true });
      writeFileSync(join(dir, 'clone', 'secret-file-name'), 'x\n');
      writeFileSync(join(dir, 'owner.json'), JSON.stringify({ v: 1, pid: 1001, tool: 't', made: new Date().toISOString(), kept: false, ended: true }));
      const logs = [];
      const spawn = async (o) => (o.args.includes('/bin/rm') ? rm : { code: 2, signal: null, stderr: 'chmod: nope' });
      assert.equal(await sweepRun(dir, { tool: 't', row: 'r', log: (l) => logs.push(l), spawn }), false);
      assert.equal(logs.length, 1, logs.join('\n'));
      return { line: logs[0], dir };
    };
    for (const [rm, suffix] of [
      [{ code: 1, signal: null, stderr: 'rm: secret-file-name: Operation not permitted' }, ''],
      [{ code: 0, signal: null, stderr: 'rm: secret-file-name: Operation not permitted' }, ''],
      [{ code: null, signal: null, stderr: 'secret-file-name' }, ''],
      [{ code: 2, signal: null, stderr: 'rm: secret-file-name: busy' }, ' (/bin/rm: code 2)'],
      [{ code: null, signal: 'SIGTERM', stderr: 'secret-file-name' }, ' (/bin/rm: signal SIGTERM)'],
    ]) {
      const { line, dir } = await failing(rm);
      assert.ok(line.startsWith(`t sweep: not removed: ${dir} — ENOTEMPTY`), line);
      assert.ok(line.endsWith(`'${dir}/clone'${suffix}`), line);
      assert.ok(!line.includes('Operation not permitted') && !line.includes('busy') && !line.includes('chmod: nope'), `a stderr text is in the line: ${line}`);
    }
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('a chmod that ends non-zero fails nothing, and an rm that ends 1 (every run, under the profile) does not either: the run goes whole', async () => {
  const base = scratch();
  try {
    const dir = makeRun(base);
    const calls = [];
    const logs = [];
    const ok = await sweepRun(dir, { tool: 't', row: 'r', log: (l) => logs.push(l), spawn: spawnWith({ chmod: { code: 1, signal: null }, rm: { code: 1, signal: null } }, calls) });
    assert.equal(ok, true, logs.join('\n'));
    assert.deepEqual(calls, ['chmod', 'rm']);
    assert.equal(existsSync(dir), false);
    assert.deepEqual(logs, [`t sweep: removed ${dir} (r)`]);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('releaseWorkDir with ifEmpty: a directory takeWorkDir never listed is left alone, and one it released but kept is not taken by removeWorkDirs', () => {
  const unlisted = mkdtempSync(join(tmpdir(), 'omelette-tester-panel-unlisted-'));
  const listed = takeWorkDir(join(tmpdir(), 'omelette-tester-panel-listed-'));
  try {
    releaseWorkDir(unlisted, { ifEmpty: true });
    assert.equal(existsSync(unlisted), true, 'an empty directory nobody listed was removed');
    writeFileSync(join(listed, 'image.png'), 'PNG');
    releaseWorkDir(listed, { ifEmpty: true });
    removeWorkDirs();
    assert.equal(readFileSync(join(listed, 'image.png'), 'utf8'), 'PNG', 'shutdown removed what the release left to the caller');
    assert.doesNotThrow(() => releaseWorkDir(listed, { ifEmpty: true }), 'a second release throws');
  } finally {
    rmSync(unlisted, { recursive: true, force: true });
    rmSync(listed, { recursive: true, force: true });
  }
});

test('a hard kill and then an abort before the pipe bound signal the group once', { timeout: 20_000 }, async (t) => {
  const dir = scratch();
  const bin = join(dir, 'fake-cli');
  const pidFile = join(dir, 'cli-pid');
  const holders = join(dir, 'holders');
  writeFileSync(bin, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { appendFileSync, renameSync, writeFileSync } = require('fs');",
    `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid)); renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOLD_MS})'], { stdio: ['ignore', 'inherit', 'inherit'] }); appendFileSync(${JSON.stringify(holders)}, h.pid + '\\n'); h.unref();`,
    'process.exit(3);',
  ].join('\n'));
  chmodSync(bin, 0o755);
  const pid = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : NaN);
  const real = process.kill.bind(process);
  const sent = [];
  t.mock.method(process, 'kill', (p, sig) => {
    if (typeof p === 'number' && p < 0 && sig !== 0) { sent.push([p, sig]); return true; }
    return real(p, sig);
  });
  const controller = new AbortController();
  try {
    // The timer kills at 300 ms; the abort comes at 700 ms, inside the bound (300 + 1500 ms).
    const call = runProcess({ bin, args: [], signal: controller.signal, hardKillMs: 300, killSettleMs: 1500 });
    await new Promise((res) => setTimeout(res, 700));
    controller.abort();
    const r = await call;
    assert.equal(r.killed, true);
    assert.equal(r.cancelled, true);
    assert.deepEqual(sent, [[-pid(), 'SIGKILL']]);
  } finally {
    t.mock.restoreAll();
    if (existsSync(holders)) for (const l of readFileSync(holders, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l));
    rmSync(dir, { recursive: true, force: true });
  }
});

/** The first of the stop's two checks a pass makes after its last run: the spool removal. One run, stopped in its chmod. */
test('a sweeper stopped during the only run\'s chmod removes no review spool afterwards', async () => {
  const base = scratch();
  try {
    const root = join(base, 'root');
    mkdirSync(root);
    const run = makeRun(root);
    const spool = join(root, 'review-old');
    mkdirSync(spool);
    writeFileSync(join(spool, 'prompt.md'), 'the brief\n');
    const old = (Date.now() - 48 * 3_600_000) / 1000;
    utimesSync(join(spool, 'prompt.md'), old, old);
    utimesSync(spool, old, old);
    const sweeper = createSweeper();
    const inner = spawnWith({ chmod: { code: 0 }, rm: { code: 0 } });
    const spawn = async (o) => { if (o.args.includes('/bin/chmod')) sweeper.stop(); return inner(o); };
    const done = await sweeper.sweepRuns({ root, tool: 't', log: () => {}, spawn, reviews: true });
    assert.deepEqual(done, { removed: [], failed: [run] });
    assert.ok(existsSync(join(spool, 'prompt.md')), 'the spool was removed after the stop');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

/**
 * settle 'exit' with killGroupOnExit: the group is signalled at the settle only when it had a member at the leader's exit
 * and still has one. `detached` puts the holder in a group of its own, so the leader's group is empty at its exit.
 */
for (const detached of [true, false]) {
  test(`settle 'exit' with killGroupOnExit: ${detached ? 'a group empty at the exit gets no signal at the settle' : 'a group that kept a member gets one signal at the settle'}`, { timeout: 20_000 }, async (t) => {
    const dir = scratch();
    const bin = join(dir, 'fake-cli');
    const holders = join(dir, 'holders');
    const pidFile = join(dir, 'cli-pid');
    writeFileSync(bin, [
      `#!${process.execPath}`,
      "const { spawn } = require('child_process');",
      "const { appendFileSync, renameSync, writeFileSync } = require('fs');",
      `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid)); renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
      `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOLD_MS})'], { detached: ${detached}, stdio: ['ignore', 'inherit', 'inherit'] }); appendFileSync(${JSON.stringify(holders)}, h.pid + '\\n'); h.unref();`,
      'process.exit(3);',
    ].join('\n'));
    chmodSync(bin, 0o755);
    const real = process.kill.bind(process);
    const sent = [];
    t.mock.method(process, 'kill', (p, sig) => {
      if (typeof p === 'number' && p < 0 && sig !== 0) { sent.push([p, sig]); return true; }
      return real(p, sig);
    });
    try {
      const r = await runProcess({ bin, args: [], settle: 'exit', killGroupOnExit: true });
      assert.equal(r.code, 3);
      const pid = Number(readFileSync(pidFile, 'utf8'));
      assert.deepEqual(sent, detached ? [] : [[-pid, 'SIGKILL']]);
    } finally {
      t.mock.restoreAll();
      if (existsSync(holders)) for (const l of readFileSync(holders, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l));
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
