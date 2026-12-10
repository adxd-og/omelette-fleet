/**
 * omelette-fleet :: test/orphans-settle.test.mjs
 * orphans C (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, C): a CLI that answers and exits but leaves a
 * detached child holding its pipes — runProcess with settle 'exit' answers within 1 s of the exit, the default still
 * waits for the pipes, and doctor's version and login probes answer at once.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProcess } from '../core/spawn.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

/** A fake CLI whose `--version` and `models` answer, leave a detached child holding stdout and stderr `holdS` s, and exit 0. */
function leavingCli(dir, holdS) {
  const p = join(dir, 'fake-leaving');
  const pids = join(dir, 'left-pids');
  writeFileSync(p, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { appendFileSync } = require('fs');",
    'const a = process.argv.slice(2);',
    `const leave = () => { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${holdS * 1000})'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }); appendFileSync(${JSON.stringify(pids)}, c.pid + '\\n'); c.unref(); };`,
    "if (a[0] === '--version') { leave(); console.log('fake 1.2.3'); process.exit(0); }",
    "if (a[0] === 'models') { leave(); console.log('model-a'); process.exit(0); }",
    'process.exit(1);',
  ].join('\n'));
  chmodSync(p, 0o755);
  return { bin: p, cleanup: () => { if (existsSync(pids)) for (const l of readFileSync(pids, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l)); } };
}
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-c-')));

test("settle 'exit' answers when the CLI exits, though a detached child still holds its pipes", { timeout: 20_000 }, async () => {
  const fake = leavingCli(scratch(), 8);
  try {
    const t0 = Date.now();
    const r = await runProcess({ bin: fake.bin, args: ['--version'], hardKillMs: 10_000, settle: 'exit' });
    const ms = Date.now() - t0;
    assert.equal(r.code, 0);
    assert.equal(r.stdout, 'fake 1.2.3\n');
    // About 1.2 s here (the 1 s wait included); waiting for the pipes would take the child's 8 s.
    assert.ok(ms < 7000, `answered after ${ms} ms`);
  } finally { fake.cleanup(); }
});

test("settle 'exit': a CLI group that emptied at the exit gets no signal when the wait ends — its id is free by then", { timeout: 20_000 }, async (t) => {
  const fake = leavingCli(scratch(), 8);
  const kill = t.mock.method(process, 'kill');
  try {
    const r = await runProcess({ bin: fake.bin, args: ['--version'], hardKillMs: 10_000, settle: 'exit' });
    assert.equal(r.stdout, 'fake 1.2.3\n');
    const sent = kill.mock.calls.map((c) => c.arguments).filter(([pid, sig]) => pid < 0 && sig !== 0);
    assert.deepEqual(sent, [], 'a group signal after the exit of a CLI whose own group was empty');
  } finally { kill.mock.restore(); fake.cleanup(); }
});

test('the default settle still waits for the pipes to close', { timeout: 20_000 }, async () => {
  const fake = leavingCli(scratch(), 3);
  try {
    const t0 = Date.now();
    const r = await runProcess({ bin: fake.bin, args: ['--version'], hardKillMs: 10_000 });
    const ms = Date.now() - t0;
    assert.equal(r.stdout, 'fake 1.2.3\n');
    assert.ok(ms >= 2500, `answered after ${ms} ms, before the child let go of the pipes`);
  } finally { fake.cleanup(); }
});

test("doctor's version and login probes answer though the CLI left a child on its pipes", { timeout: 45_000 }, () => {
  const dir = scratch();
  const fake = leavingCli(dir, 20);
  const gone = join(dir, 'no-such-cli');
  try {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [BIN, 'doctor'], {
      cwd: dir, encoding: 'utf8', timeout: 35_000,
      // No gh, no claude: nothing here reaches the network.
      env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: fake.bin, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone },
    });
    const ms = Date.now() - t0;
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^ {2}version {5}fake 1\.2\.3$/m);
    assert.match(r.stdout, /^ {2}login {7}OK — agy models listed 1 line\(s\)$/m);
    // About 2.3 s here; one probe waiting for the pipes would take its child's 20 s.
    assert.ok(ms < 14_000, `doctor took ${ms} ms`);
  } finally { fake.cleanup(); }
});
