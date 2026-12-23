/**
 * omelette-fleet :: test/tester-orphans-t3.test.mjs
 * Tester's probes for orphans C: runProcess settle 'exit' — the tail, the kill fields, one settle, timers, outFd,
 * the process group. Fake children only (node -e), every one bounded.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, openSync, closeSync, readFileSync, realpathSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProcess } from '../core/spawn.mjs';
import { UNHELD, heldMs } from './fixtures/timer-held.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const node = process.execPath;
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-t3-')));
const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const killFile = (f) => { if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l)); };

/** Parent writes `payload`, leaves a grandchild on the pipes (detached or in-group) for holdMs, appends its pid to pidFile, exits. */
function script(dir, { payload, holdMs, detached, grandWrite = '' }) {
  const p = join(dir, 'parent.cjs');
  const pids = join(dir, 'pids');
  writeFileSync(p, [
    "const { spawn } = require('child_process'); const fs = require('fs');",
    `const c = spawn(process.execPath, ['-e', ${JSON.stringify(`setTimeout(() => { process.stdout.write(${JSON.stringify(grandWrite)}); }, ${Math.max(holdMs - 100, 0)}); setTimeout(() => {}, ${holdMs})`)}], { detached: ${detached}, stdio: ['ignore', 'inherit', 'inherit'] });`,
    `fs.appendFileSync(${JSON.stringify(pids)}, c.pid + '\\n'); c.unref();`,
    `fs.writeSync(1, ${JSON.stringify(payload)}); fs.writeSync(2, 'err-tail'); process.exit(0);`,
  ].join('\n'));
  return { p, pids };
}

test("settle 'exit': a large write just before exit is all there, stdout and stderr", { timeout: 15_000 }, async () => {
  const dir = scratch();
  const big = 'x'.repeat(300_000) + 'END';
  const s = script(dir, { payload: big, holdMs: 4000, detached: true });
  try {
    const r = await runProcess({ bin: node, args: [s.p], settle: 'exit', hardKillMs: 5000 });
    assert.equal(r.code, 0);
    assert.equal(r.stdout.length, big.length);
    assert.ok(r.stdout.endsWith('END'));
    assert.equal(r.stderr, 'err-tail');
  } finally { killFile(s.pids); }
});

test("settle 'exit': output that arrives during the 1 s wait is kept", { timeout: 15_000 }, async () => {
  const dir = scratch();
  const s = script(dir, { payload: 'first;', holdMs: 500, detached: true, grandWrite: 'late;' });
  try {
    const r = await runProcess({ bin: node, args: [s.p], settle: 'exit', hardKillMs: 5000 });
    assert.equal(r.stdout, 'first;late;');
  } finally { killFile(s.pids); }
});

test("settle 'exit': settles once and logs one exit line when close arrives after the pipes were destroyed", { timeout: 15_000 }, async () => {
  const dir = scratch();
  const s = script(dir, { payload: 'a', holdMs: 3000, detached: true });
  const lines = [];
  try {
    await runProcess({ bin: node, args: [s.p], settle: 'exit', hardKillMs: 5000, log: (l) => lines.push(l) });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(lines.filter((l) => l.startsWith('exit ')).length, 1, lines.join('\n'));
  } finally { killFile(s.pids); }
});

test("settle 'exit': a hard kill before the exit still reports killed and SIGKILL", { timeout: 15_000 }, async () => {
  const t0 = Date.now();
  const r = await runProcess({ bin: node, args: ['-e', 'setTimeout(() => {}, 30000)'], settle: 'exit', hardKillMs: 400 });
  assert.equal(r.killed, true);
  assert.equal(r.signal, 'SIGKILL');
  assert.equal(r.cancelled, false);
  assert.ok(Date.now() - t0 < 3000);
});

test("settle 'exit': an abort kills and reports cancelled", { timeout: 15_000 }, async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 300);
  const r = await runProcess({ bin: node, args: ['-e', 'setTimeout(() => {}, 30000)'], settle: 'exit', signal: ac.signal, hardKillMs: 10_000 });
  assert.equal(r.cancelled, true);
  assert.equal(r.killed, true);
  assert.equal(r.signal, 'SIGKILL');
});

test("settle 'exit': a missing binary still rejects, once", { timeout: 10_000 }, async () => {
  await assert.rejects(runProcess({ bin: '/no/such/omelette-bin', args: [], settle: 'exit', notFoundHelp: 'nope-help' }), /nope-help/);
});

test("settle 'exit': outFd mode has no pipes and still settles with the exit code", { timeout: 10_000 }, async () => {
  const dir = scratch();
  const f = join(dir, 'out');
  const fd = openSync(f, 'w');
  try {
    const r = await runProcess({ bin: node, args: ['-e', "console.log('to-file'); process.exit(3)"], settle: 'exit', outFd: fd });
    assert.equal(r.code, 3);
    assert.equal(r.stdout, '');
  } finally { closeSync(fd); }
  assert.equal(readFileSync(f, 'utf8'), 'to-file\n');
});

test("settle 'exit': no timer outlives the call — a fast child lets the caller's process end at once", { timeout: 60_000 }, async () => {
  const code = `import { runProcess } from ${JSON.stringify(join(ROOT, 'core', 'spawn.mjs'))};`
    + `await runProcess({ bin: process.execPath, args: ['-e', '0'], settle: 'exit' });`;
  const lived = (...first) => () => {
    const t0 = performance.now();
    const r = spawnSync(node, [...first, '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(r.status, 0, r.stderr);
    return performance.now() - t0;
  };
  const held = await heldMs(lived(), lived('--import', UNHELD));
  assert.ok(held < 500, `the process lived ${held.toFixed(0)} ms past one no timer holds: the 1 s pipe wait`);
});

test("settle 'exit' with killGroupOnExit: a child left in the group is killed, as on the close path", { timeout: 15_000 }, async () => {
  const dir = scratch();
  const s = script(dir, { payload: 'a', holdMs: 8000, detached: false });
  try {
    await runProcess({ bin: node, args: [s.p], settle: 'exit', killGroupOnExit: true, hardKillMs: 5000 });
    const pid = Number(readFileSync(s.pids, 'utf8').split('\n')[0]);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(alive(pid), false, 'the in-group grandchild survived killGroupOnExit');
  } finally { killFile(s.pids); }
});

test("settle 'exit': a child left in the leader's group when the wait ends is killed, with no killGroupOnExit", { timeout: 15_000 }, async () => {
  const dir = scratch();
  const s = script(dir, { payload: 'a', holdMs: 8000, detached: false });
  try {
    const r = await runProcess({ bin: node, args: [s.p], settle: 'exit', hardKillMs: 5000 });
    const pid = Number(readFileSync(s.pids, 'utf8').split('\n')[0]);
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(r.killed, false, 'an answered probe is not reported as killed');
    assert.equal(alive(pid), false, 'the probe left its in-group grandchild running');
  } finally { killFile(s.pids); }
});

test("settle 'exit': the pipes are destroyed, so a grandchild holding them does not keep the caller's process alive", { timeout: 20_000 }, () => {
  const dir = scratch();
  const s = script(dir, { payload: 'a', holdMs: 10_000, detached: true });
  const code = `import { runProcess } from ${JSON.stringify(join(ROOT, 'core', 'spawn.mjs'))};`
    + `await runProcess({ bin: process.execPath, args: [${JSON.stringify(s.p)}], settle: 'exit', hardKillMs: 4000 });`;
  try {
    const t0 = Date.now();
    const r = spawnSync(node, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 15_000 });
    const ms = Date.now() - t0;
    assert.equal(r.status, 0, r.stderr);
    // About 1.1 s here (the 1 s wait included); held by the pipes, it would live the grandchild's 10 s.
    assert.ok(ms < 7000, `the caller's process lived ${ms} ms, held by the pipes`);
  } finally { killFile(s.pids); }
});

test("doctor's codex bundled-catalog probe answers though the CLI left a child on its pipes", { timeout: 45_000 }, () => {
  const dir = scratch();
  const pids = join(dir, 'left-pids');
  const fake = join(dir, 'fake-codex');
  const json = JSON.stringify({ models: [{ slug: 'zz-model', visibility: 'list', priority: 1 }] });
  writeFileSync(fake, [
    `#!${node}`,
    "const { spawn } = require('child_process'); const fs = require('fs');",
    "const a = process.argv.slice(2).join(' ');",
    `const leave = () => { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 14000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }); fs.appendFileSync(${JSON.stringify(pids)}, c.pid + '\\n'); c.unref(); };`,
    "if (a === '--version') { console.log('codex-cli 9.9.9'); process.exit(0); }",
    "if (a === 'login status') { console.log('Logged in using ChatGPT'); process.exit(0); }",
    `if (a === 'debug models --bundled') { leave(); console.log(${JSON.stringify(json)}); process.exit(0); }`,
    'process.exit(1);',
  ].join('\n'));
  chmodSync(fake, 0o755);
  const gone = join(dir, 'no-such-cli');
  try {
    const t0 = Date.now();
    const r = spawnSync(node, [join(ROOT, 'bin', 'omelette-fleet.mjs'), 'doctor'], {
      cwd: dir, encoding: 'utf8', timeout: 35_000,
      env: { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', CODEX_BIN: fake, AGY_BIN: gone, GROK_BIN: gone, VIBE_BIN: gone },
    });
    const ms = Date.now() - t0;
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /CLI default zz-model/);
    assert.ok(ms < 9000, `doctor took ${ms} ms`);
  } finally { killFile(pids); }
});
