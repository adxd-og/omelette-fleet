/**
 * omelette-fleet :: test/interrupt.test.mjs
 * An interrupt stops the vendor run (audit 2026-12-22, Task 1). A vendor CLI leads a process group of its own, so no
 * signal sent to the fleet reaches it: whoever is told to stop has to kill it. Three ways in, one outcome — the vendor
 * child and its grandchild gone, no work or probe directory left, no status snapshot left:
 *   - SIGINT to a unit server (SIGTERM and SIGHUP: test/tester-1.6.0-u1, test/tester-1.6.0-t7);
 *   - a signal to `omelette-fleet call`, alone or as a terminal's Ctrl-C delivers it, to the whole foreground group;
 *   - a signal to `doctor --probe-sandbox` / `--probe-models`, whose runs are the CLI's own children.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callUnitServer } from '../core/client.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const CODEX_SERVER = join(ROOT, 'servers', 'codex.mjs');
const DEADLINE_MS = 10_000;
/** Longer than every wait of one test together: a fake that is gone was killed, it did not reach its own end. */
const FAKE_LIFE_MS = 45_000;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };

/** Poll `check` until it returns truthy or the deadline passes; fails past it. */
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
 * A fake codex: it answers doctor's version, login and bundled-models probes, and for a run starts a grandchild in its
 * own process group, writes the pids — its parent's too — to `pidFile` and sleeps.
 */
function fakeCodex(base, pidFile) {
  const p = join(base, 'fake-codex');
  writeFileSync(p, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { renameSync, writeFileSync } = require('fs');",
    'const a = process.argv.slice(2);',
    "if (a[0] === '--version') { console.log('codex-cli 0.159.2'); process.exit(0); }",
    "if (a[0] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }",
    "if (a[0] === 'debug') { console.log('{\"models\":[]}'); process.exit(0); }",
    `const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${FAKE_LIFE_MS})'], { stdio: 'ignore' });`,
    `writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, JSON.stringify({ vendor: process.pid, grandchild: g.pid, parent: process.ppid }));`,
    `renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});`,
    `setTimeout(() => {}, ${FAKE_LIFE_MS});`,
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

/**
 * `node <argv>` in a scratch world — its own HOME, OMELETTE_HOME and TMPDIR — with the fake codex, and codex registered
 * as ours for `--probe-sandbox`. `detached` makes it a group leader, so `-child.pid` is its foreground group and no
 * other. `input` is written to its stdin, which then stays open.
 */
function start(argv, { detached = false, input = '' } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-interrupt-')));
  mkdirSync(join(base, 'tmp'));
  writeFileSync(join(base, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { command: 'node', args: [CODEX_SERVER] } } }));
  const pidFile = join(base, 'pids.json');
  const gone = join(base, 'no-such');
  const env = {
    PATH: '/usr/bin:/bin', HOME: base, TMPDIR: join(base, 'tmp'), OMELETTE_HOME: base, OMELETTE_UPDATE_CHECK: '0',
    CODEX_BIN: fakeCodex(base, pidFile), AGY_BIN: gone, GROK_BIN: gone, VIBE_BIN: gone,
  };
  const child = spawn(process.execPath, argv, { cwd: base, env, detached, stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (c) => { output += c; });
  }
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  if (input) child.stdin.write(input);
  let exit = null;
  child.on('exit', (code, signal) => { exit = { code, signal }; });
  const said = () => `· the last of its output:\n${output.slice(-1500)}`;
  return {
    child,
    get output() { return output; },
    /** The pids of the vendor run, once it is up. */
    vendorUp: () => until(() => JSON.parse(readFileSync(pidFile, 'utf8')), () => `the fake codex to start ${said()}`),
    exited: () => until(() => exit, () => `the process to exit ${said()}`),
    /** The vendor's group is gone, and so is everything the run made on disk. */
    async nothingLeft(pids) {
      await until(() => !alive(pids.vendor) && !alive(pids.grandchild), () => `the vendor group to be gone ${said()}`);
      assert.deepEqual(readdirSync(join(base, 'tmp')), [], `left in the temp directory ${said()}`);
      assert.deepEqual(readdirSync(base).filter((n) => /^status-.*\.json$/.test(n)), [], `left in the fleet home ${said()}`);
    },
    cleanUp(pids) {
      killQuietly(child.pid);
      if (pids) for (const pid of Object.values(pids)) killQuietly(pid);
    },
  };
}

const CALL = [BIN, 'call', 'codex', 'codex_research', '{"prompt":"run long"}'];

test('SIGINT to a unit server ends the vendor group, the work directory and the snapshot, as SIGTERM does', { timeout: 60_000 }, async () => {
  const s = start([CODEX_SERVER], {
    input: [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'codex_research', arguments: { prompt: 'run long' } } },
    ].map((m) => `${JSON.stringify(m)}\n`).join(''),
  });
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(s.child.pid, 'SIGINT');
    const exit = await s.exited();
    await s.nothingLeft(pids);
    assert.deepEqual(exit, { code: 0, signal: null }, s.output);
    assert.match(s.output, /SIGINT: shutting down/);
  } finally { s.cleanUp(pids); }
});

test('callUnitServer hands `onSpawn` its server once, before it returns: the process that then answers', { timeout: 60_000 }, async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-interrupt-')));
  const spawned = [];
  const answer = callUnitServer({
    serverPath: CODEX_SERVER, tool: 'codex_models', timeoutS: 10,
    env: { PATH: '/usr/bin:/bin', HOME: base, TMPDIR: base, OMELETTE_HOME: base, OMELETTE_UPDATE_CHECK: '0' },
    onSpawn: (child) => spawned.push(child),
  });
  const atReturn = spawned.length;
  const { pid } = await answer;
  assert.equal(atReturn, 1, 'a signal that comes before the answer needs the process at once');
  assert.deepEqual(spawned.map((c) => c.pid), [pid]);
});

for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  test(`${signal} to \`call\` alone: its server ends the vendor run and goes, and the exit code is ${code}`, { timeout: 60_000 }, async () => {
    const s = start(CALL);
    let pids = null;
    try {
      pids = await s.vendorUp();
      process.kill(s.child.pid, signal);
      const exit = await s.exited();
      assert.equal(alive(pids.parent), false, 'the server outlived the CLI');
      await s.nothingLeft(pids);
      assert.deepEqual(exit, { code, signal: null }, s.output);
      assert.match(s.output, new RegExp(`omelette-fleet call: interrupted \\(${signal}\\)`));
    } finally { s.cleanUp(pids); }
  });

  test(`${signal} to \`doctor --probe-sandbox\`: the vendor run and the probe directory go, and the exit code is ${code}`, { timeout: 60_000 }, async () => {
    const s = start([BIN, 'doctor', '--probe-sandbox']);
    let pids = null;
    try {
      pids = await s.vendorUp();
      process.kill(s.child.pid, signal);
      const exit = await s.exited();
      await s.nothingLeft(pids);
      assert.deepEqual(exit, { code, signal: null }, s.output);
    } finally { s.cleanUp(pids); }
  });
}

test("a terminal's Ctrl-C during `call` reaches the CLI and its server together: the same end, exit 130", { timeout: 60_000 }, async () => {
  const s = start(CALL, { detached: true });
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(-s.child.pid, 'SIGINT'); // the group this test created: the CLI and its server, not the vendor's
    const exit = await s.exited();
    await s.nothingLeft(pids);
    assert.deepEqual(exit, { code: 130, signal: null }, s.output);
  } finally { s.cleanUp(pids); }
});

test('SIGINT to `call` after its own timeout, while the server is still being stopped: the vendor run ends too, exit 130', { timeout: 60_000 }, async () => {
  const s = start([...CALL, '--timeout', '3']);
  let pids = null;
  try {
    pids = await s.vendorUp();
    await until(() => s.output.includes('no answer after 3s'), () => 'the call to time out');
    assert.ok(alive(pids.vendor), 'the vendor run is still up when the signal comes');
    process.kill(s.child.pid, 'SIGINT');
    const exit = await s.exited();
    await s.nothingLeft(pids);
    assert.deepEqual(exit, { code: 130, signal: null }, s.output);
  } finally { s.cleanUp(pids); }
});

test('SIGINT to `call` with a server that does not answer the signal: the server is killed and the CLI still ends with 130', { timeout: 60_000 }, async () => {
  const s = start(CALL);
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(pids.parent, 'SIGSTOP');
    process.kill(s.child.pid, 'SIGINT');
    assert.deepEqual(await s.exited(), { code: 130, signal: null }, s.output);
    assert.equal(alive(pids.parent), false, 'the stopped server was left behind');
  } finally { s.cleanUp(pids); }
});

test('SIGINT to `doctor --probe-models`: the Codex run in flight ends with doctor, exit 130', { timeout: 60_000 }, async () => {
  const s = start([BIN, 'doctor', '--probe-models']);
  let pids = null;
  try {
    pids = await s.vendorUp();
    process.kill(s.child.pid, 'SIGINT');
    const exit = await s.exited();
    await s.nothingLeft(pids);
    assert.deepEqual(exit, { code: 130, signal: null }, s.output);
  } finally { s.cleanUp(pids); }
});
