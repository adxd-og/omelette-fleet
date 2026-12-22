/**
 * omelette-fleet :: test/tester-debt-C5.test.mjs
 * Tester rows for debt C5 (spec .omelette/specs/2026-12-23-debt-design.md, "C5 — Runtime"): the cases of Required 1
 * and 2 the implementer's rows leave open. Every process a fake CLI starts ends on its own within HOLD_MS, and is
 * killed in `finally`. The hard kill runs on a mocked clock: it fires at `tick`, once the event it follows was seen.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from '../core/spawn.mjs';
import { boundedRetry } from '../core/unit.mjs';

const HOLD_MS = 4000;
const HARD_MS = 1500;
const SETTLE_MS = 500;

const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

/**
 * A fake CLI: it leaves a process holding its stdout and stderr (`holder: 'detached'` in a group of its own,
 * `'member'` in the CLI's own group), writes `answer\n`, then runs `end`.
 */
function cli({ holder, end, answer = 'answer\n' }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-c5-')));
  const bin = join(dir, 'fake-cli');
  const pidFile = join(dir, 'cli-pid');
  const holders = join(dir, 'holder-pids');
  writeFileSync(bin, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { appendFileSync, renameSync, writeFileSync } = require('fs');",
    `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOLD_MS})'], { detached: ${holder === 'detached'}, stdio: ['ignore', 'inherit', 'inherit'] });`,
    `appendFileSync(${JSON.stringify(holders)}, h.pid + '\\n'); h.unref();`,
    `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid));`,
    `renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    `process.stdout.write(${JSON.stringify(answer)}, () => { ${end} });`,
  ].join('\n'));
  chmodSync(bin, 0o755);
  return {
    bin,
    /** The CLI has exited and this process has reaped it, so runProcess has seen its `exit`. */
    reaped: () => {
      const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0;
      if (!(pid > 0)) return false;
      try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
    },
    cleanup: () => { if (existsSync(holders)) for (const l of readFileSync(holders, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l)); },
  };
}

const realSetTimeout = setTimeout;

/** Run `fake` to its exit, then fire the hard kill and, with `bound`, the pipe bound: without it `close` must come. */
async function killedAfterItsExit(t, fake, { bound = true } = {}) {
  const lines = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = runProcess({ bin: fake.bin, args: [], hardKillMs: HARD_MS, killSettleMs: SETTLE_MS, log: (m) => lines.push(m) });
  const end = Date.now() + HOLD_MS;
  while (!fake.reaped()) {
    assert.ok(Date.now() < end, 'gave up waiting for the CLI to exit');
    await new Promise((res) => realSetTimeout(res, 10));
  }
  t.mock.timers.tick(HARD_MS);
  if (bound) t.mock.timers.tick(SETTLE_MS);
  const r = await call;
  return { r, exit: lines.find((l) => l.startsWith('exit ')) || '' };
}

test('a leader that a signal ended before the hard kill did not exit with code 0: killed, though it wrote an answer', { timeout: 20_000 }, async (t) => {
  const fake = cli({ holder: 'detached', end: "process.kill(process.pid, 'SIGTERM');" });
  try {
    const { r } = await killedAfterItsExit(t, fake);
    assert.equal(r.code, null);
    assert.equal(r.signal, 'SIGTERM');
    assert.equal(r.stdout, 'answer\n');
    assert.equal(r.killed, true);
  } finally { t.mock.timers.reset(); fake.cleanup(); }
});

test('exit 0 with the pipes held from inside the CLI\'s own group, so the hard kill itself closes them: not killed', { timeout: 20_000 }, async (t) => {
  const fake = cli({ holder: 'member', end: 'process.exit(0);' });
  try {
    const { r, exit } = await killedAfterItsExit(t, fake, { bound: false });
    assert.equal(r.code, 0);
    assert.equal(r.stdout, 'answer\n');
    assert.equal(r.killed, false);
    assert.match(exit, / · HARD-KILLED/);
    assert.doesNotMatch(exit, / · PIPES-HELD/, 'the pipes closed with the group, not at the bound');
  } finally { t.mock.timers.reset(); fake.cleanup(); }
});

test('exit 0 with the pipes held and nothing but blank lines written is no answer: still killed', { timeout: 20_000 }, async (t) => {
  const fake = cli({ holder: 'detached', end: 'process.exit(0);', answer: '\n \n' });
  try {
    const { r } = await killedAfterItsExit(t, fake);
    assert.equal(r.code, 0);
    assert.equal(r.killed, true);
  } finally { t.mock.timers.reset(); fake.cleanup(); }
});

test('boundedRetry: a call already cancelled when its first attempt fails rejects without the wait, with that error', { timeout: 5_000 }, async () => {
  const controller = new AbortController();
  let attempts = 0;
  const first = async () => { attempts++; controller.abort(); throw new Error('the backend hung up'); };
  // The wait is longer than the test's own timeout: a rejection at all means it was not waited for.
  await assert.rejects(
    boundedRetry(first, { delayMs: 60_000, signal: controller.signal }),
    /^Error: cancelled\b.*the backend hung up/,
  );
  assert.equal(attempts, 1);
});

test('a run with no `cwd` whose process directory was removed names that directory, not a missing CLI', { timeout: 20_000 }, async () => {
  const home = process.cwd();
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-c5-own-')));
  try {
    process.chdir(dir);
    process.cwd(); // as a server does at its start: node keeps the path
    rmSync(dir, { recursive: true });
    await assert.rejects(runProcess({ bin: process.execPath, args: ['-e', ''], hardKillMs: HOLD_MS, notFoundHelp: 'install the thing' }), (e) => {
      assert.ok(e.message.includes(dir), e.message);
      assert.match(e.message, /is gone/);
      return true;
    });
  } finally { process.chdir(home); }
});
