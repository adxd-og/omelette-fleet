/**
 * omelette-fleet :: test/tester-audit-1-t1.test.mjs
 * Audit 2026-12-22, Task 1 — the interrupt cases test/interrupt.test.mjs does not run: a second Ctrl-C while `call` is
 * still stopping its server, an answer that reaches `call` after the signal, a `call` whose server is gone while its own
 * output is not being read, and plain `doctor` (no probe flag) interrupted while one of its own CLI probes is up.
 * Signals go only to processes a test started, by pid.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const DEADLINE_MS = 10_000;
/** Longer than every wait of one test together: a fake that is gone was killed, it did not reach its own end. */
const FAKE_LIFE_MS = 45_000;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

async function until(check, what) {
  const end = Date.now() + DEADLINE_MS;
  let v;
  while (Date.now() < end) {
    try { v = check(); } catch { v = undefined; }
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out after ${DEADLINE_MS} ms waiting for ${what()}`);
}

/**
 * A scratch world with a fake codex, then `omelette-fleet <args>` in it. The fake starts a grandchild in its own group
 * and writes the pids once it reaches the step named by `hangAt`: `--version` (doctor's probe) or `exec` (a run).
 * A run waits for the file `release`, then answers; with `bigAnswer` it answers 2 MB at once. `deafServer` preloads the unit server so that SIGINT does nothing
 * to it — the stand-in for a signal it has not met yet when its answer goes out.
 */
function start(args, { hangAt = 'exec', deafServer = false, bigAnswer = false, unread = false } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-interrupt2-')));
  mkdirSync(join(base, 'tmp'));
  const pidFile = join(base, 'pids.json');
  const release = join(base, 'release');
  const fake = join(base, 'fake-codex');
  writeFileSync(fake, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const fs = require('fs');",
    'const a = process.argv.slice(2);',
    'const hang = () => {',
    `  const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${FAKE_LIFE_MS})'], { stdio: 'ignore' });`,
    `  fs.writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, JSON.stringify({ vendor: process.pid, grandchild: g.pid, parent: process.ppid }));`,
    `  fs.renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    '  g.unref();',
    '  return g;',
    '};',
    `if (a[0] === '--version' && ${JSON.stringify(hangAt)} === '--version') { hang(); setTimeout(() => {}, ${FAKE_LIFE_MS}); }`,
    "else if (a[0] === '--version') { console.log('codex-cli 0.159.2'); }",
    "else if (a[0] === 'login') { console.log('Logged in using ChatGPT'); }",
    `else if (${bigAnswer}) {`,
    `  fs.writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, JSON.stringify({ parent: process.ppid }));`,
    `  fs.renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    "  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: 'x'.repeat(2_000_000) } }));",
    "  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }));",
    '}',
    'else {',
    '  const g = hang();',
    `  const end = Date.now() + ${FAKE_LIFE_MS};`,
    '  const t = setInterval(() => {',
    `    if (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < end) return;`,
    '    clearInterval(t);',
    "    g.kill('SIGKILL');",
    "    console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: 'LATE ANSWER' } }));",
    "    console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }));",
    '  }, 20);',
    '}',
  ].join('\n'));
  chmodSync(fake, 0o755);
  const gone = join(base, 'no-such');
  const env = {
    PATH: '/usr/bin:/bin', HOME: base, TMPDIR: join(base, 'tmp'), OMELETTE_HOME: base, OMELETTE_UPDATE_CHECK: '0',
    CODEX_BIN: fake, AGY_BIN: gone, GROK_BIN: gone, VIBE_BIN: gone,
  };
  if (deafServer) {
    const preload = join(base, 'deaf.cjs');
    writeFileSync(preload, [
      "if (require('path').basename(process.argv[1] || '') === 'codex.mjs') {",
      '  const on = process.on;',
      "  process.on = function (ev, fn) { return on.call(this, ev, ev === 'SIGINT' ? () => {} : fn); };",
      '}',
    ].join('\n'));
    env.NODE_OPTIONS = `--require ${preload}`;
  }
  const child = spawn(process.execPath, [BIN, ...args], { cwd: base, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    if (!(unread && stream === child.stdout)) stream.on('data', (c) => { output += c; });
  }
  child.on('error', () => {});
  let exit = null;
  child.on('exit', (code, signal) => { exit = { code, signal }; });
  const said = () => `· the last of its output:\n${output.slice(-1500)}`;
  return {
    base,
    child,
    release: () => writeFileSync(release, ''),
    get output() { return output; },
    vendorUp: () => until(() => JSON.parse(readFileSync(pidFile, 'utf8')), () => `the fake codex to start ${said()}`),
    exited: () => until(() => exit, () => `the process to exit ${said()}`),
    async groupGone(pids) {
      await until(() => !alive(pids.vendor) && !alive(pids.grandchild), () => `the vendor group to be gone ${said()}`);
    },
    cleanUp(pids) {
      killQuietly(child.pid);
      if (pids) for (const pid of Object.values(pids)) killQuietly(pid);
    },
  };
}

const CALL = ['call', 'codex', 'codex_research', '{"prompt":"run long"}'];

test('a second Ctrl-C while `call` is still stopping its server does not end the CLI before the server: exit 130', { timeout: 60_000 }, async () => {
  const s = start(CALL);
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(pids.parent, 'SIGSTOP'); // a server slow to go: the second signal lands in the stop window
    process.kill(s.child.pid, 'SIGINT');
    await until(() => s.output.includes('interrupted (SIGINT)'), () => 'the first signal to be met');
    process.kill(s.child.pid, 'SIGINT');
    assert.deepEqual(await s.exited(), { code: 130, signal: null }, s.output);
    assert.equal(alive(pids.parent), false, 'the server was left behind');
  } finally { s.cleanUp(pids); }
});

test('an answer that reaches `call` after it was interrupted does not turn the exit code back to 0', { timeout: 60_000 }, async () => {
  const s = start(CALL, { deafServer: true });
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(s.child.pid, 'SIGINT');
    await until(() => s.output.includes('interrupted (SIGINT)'), () => 'the signal to be met');
    s.release();
    const exit = await s.exited();
    assert.match(s.output, /LATE ANSWER/, 'the case under test: the answer did arrive');
    assert.deepEqual(exit, { code: 130, signal: null }, s.output);
  } finally { s.cleanUp(pids); }
});

test('SIGTERM to `call` whose server is gone while nobody reads its output: it ends at once, exit 143', { timeout: 60_000 }, async () => {
  const s = start(CALL, { bigAnswer: true, unread: true });
  try {
    const { parent } = await s.vendorUp();
    await until(() => !alive(parent), () => 'the server to have answered and gone');
    assert.equal(s.child.exitCode, null, 'the case under test: the CLI is still writing its answer out');
    process.kill(s.child.pid, 'SIGTERM');
    assert.deepEqual(await s.exited(), { code: 143, signal: null }, s.output);
  } finally { s.cleanUp(null); }
});

test("SIGINT to plain `doctor` while a CLI's --version probe is up: the probe's group goes, exit 130, no stack", { timeout: 60_000 }, async () => {
  const s = start(['doctor'], { hangAt: '--version' });
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(s.child.pid, 'SIGINT');
    const exit = await s.exited();
    await s.groupGone(pids);
    assert.deepEqual(exit, { code: 130, signal: null }, s.output);
    assert.doesNotMatch(s.output, /^\s+at /m, 'a stack trace was printed');
    assert.deepEqual(readdirSync(join(s.base, 'tmp')), []);
    assert.deepEqual(readdirSync(s.base).filter((n) => /^status-.*\.json$/.test(n)), []);
  } finally { s.cleanUp(pids); }
});
