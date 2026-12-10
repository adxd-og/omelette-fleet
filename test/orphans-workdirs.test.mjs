/**
 * omelette-fleet :: test/orphans-workdirs.test.mjs
 * orphans B (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, B): a unit server stopped by SIGTERM during a
 * call removes the call's work directory before it exits — each unit's research tool, Mistral's review spool — and
 * never a directory the caller passed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseWorkDir, removeWorkDirs, takeWorkDir } from '../core/spawn.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEADLINE_MS = 10_000;

/** Poll `check` until it returns truthy or the deadline passes; fails past it. */
async function until(check, what) {
  const end = Date.now() + DEADLINE_MS;
  let v;
  while (Date.now() < end) {
    try { v = check(); } catch { v = undefined; }
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out after ${DEADLINE_MS} ms waiting for ${what}`);
}

/** `promise`, or a failure once the deadline passes. */
function within(promise, what) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`timed out after ${DEADLINE_MS} ms waiting for ${what}`)), DEADLINE_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

/** A fake vendor CLI: writes its pid and the directory it was handed (its cwd, or $TMPDIR) to `pidFile`, then sleeps 60 s. */
function fakeCli(dir, name, pidFile, from) {
  const p = join(dir, name);
  writeFileSync(p, [
    `#!${process.execPath}`,
    "const { renameSync, writeFileSync } = require('fs');",
    `const dir = ${from === 'tmpdir' ? 'process.env.TMPDIR' : 'process.cwd()'};`,
    `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, JSON.stringify({ pid: process.pid, dir }));`,
    `renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    'setTimeout(() => {}, 60000);',
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

const UNITS = {
  gemini: { binEnv: 'AGY_BIN', tool: 'gemini_research', from: 'cwd' },
  codex: { binEnv: 'CODEX_BIN', tool: 'codex_research', from: 'cwd' },
  grok: { binEnv: 'GROK_BIN', tool: 'grok_research', from: 'cwd' },
  mistral: { binEnv: 'VIBE_BIN', tool: 'mistral_security_review', from: 'tmpdir' },
};

/** `unit`'s server in a scratch world (its own OMELETTE_HOME, HOME and TMPDIR), one call sent with `args(base)`. */
function startCall(unit, args) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-b-')));
  for (const d of ['home', 'tmp', 'project']) mkdirSync(join(base, d));
  const pidFile = join(base, 'pid.json');
  const u = UNITS[unit];
  const env = {
    PATH: process.env.PATH, HOME: join(base, 'home'), TMPDIR: join(base, 'tmp'), OMELETTE_HOME: base, OMELETTE_UPDATE_CHECK: '0',
    [u.binEnv]: fakeCli(base, `fake-${unit}`, pidFile, u.from),
  };
  const child = spawn(process.execPath, [join(ROOT, 'servers', `${unit}.mjs`)], { env, cwd: base, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stdout.on('data', () => {});
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (c) => { stderr += c; });
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: u.tool, arguments: args(base) } })}\n`);
  return { base, child, exited, pidFile, get stderr() { return stderr; } };
}

const ownDir = (unit) => (base) => (unit === 'mistral' ? { prompt: 'review', cwd: join(base, 'project') } : { prompt: 'run long' });

for (const unit of Object.keys(UNITS)) {
  test(`SIGTERM during ${UNITS[unit].tool}: the call's work directory is gone when the server has exited`, { timeout: 25_000 }, async () => {
    const s = startCall(unit, ownDir(unit));
    let fake = null;
    try {
      fake = await until(() => JSON.parse(readFileSync(s.pidFile, 'utf8')), 'the fake CLI to start');
      assert.ok(fake.dir.startsWith(join(s.base, 'tmp')), `a directory the unit made under its temp root: ${fake.dir}`);
      assert.ok(existsSync(fake.dir), `the work directory exists during the call: ${fake.dir}`);
      process.kill(s.child.pid, 'SIGTERM');
      assert.deepEqual(await within(s.exited, 'the server to exit on SIGTERM'), { code: 0, signal: null });
      assert.equal(existsSync(fake.dir), false, `left behind: ${fake.dir}\n${s.stderr}`);
      assert.match(s.stderr, /shutdown: removed 1 work dir\(s\)/);
    } finally {
      try { s.child.kill('SIGKILL'); } catch { /* already gone */ }
      if (fake) killQuietly(fake.pid);
    }
  });
}

test('SIGTERM during a call that names its own cwd: that directory stays, and nothing is counted as removed', { timeout: 25_000 }, async () => {
  const s = startCall('gemini', (base) => ({ prompt: 'run long', cwd: join(base, 'project') }));
  let fake = null;
  try {
    fake = await until(() => JSON.parse(readFileSync(s.pidFile, 'utf8')), 'the fake CLI to start');
    assert.equal(fake.dir, join(s.base, 'project'));
    process.kill(s.child.pid, 'SIGTERM');
    assert.deepEqual(await within(s.exited, 'the server to exit on SIGTERM'), { code: 0, signal: null });
    assert.equal(existsSync(join(s.base, 'project')), true);
    assert.doesNotMatch(s.stderr, /work dir/);
  } finally {
    try { s.child.kill('SIGKILL'); } catch { /* already gone */ }
    if (fake) killQuietly(fake.pid);
  }
});

test('releaseWorkDir removes only what takeWorkDir listed: a directory never taken survives, and a second release is a no-op', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-b-release-')));
  const callers = join(base, 'callers');
  mkdirSync(callers);
  releaseWorkDir(callers);
  assert.equal(existsSync(callers), true, 'a directory takeWorkDir never listed was removed');
  const taken = takeWorkDir(join(base, 'w-'));
  releaseWorkDir(taken);
  assert.equal(existsSync(taken), false, 'a listed directory is removed at its release');
  mkdirSync(taken); // the same path again, made by someone else
  releaseWorkDir(taken);
  assert.equal(existsSync(taken), true, 'a second release of the same directory removed it again');
  assert.equal(removeWorkDirs(), 0, 'nothing is left listed');
});
