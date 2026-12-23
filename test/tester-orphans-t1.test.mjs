/**
 * omelette-fleet :: test/tester-orphans-t1.test.mjs
 * orphans A, event orders the implementer's rows do not run: a real child with core/jsonrpc.mjs's serve and core/log.mjs's
 * log, stdout and/or stderr destroyed by the client in different orders. Evidence: exit event, exit code, onShutdown
 * count (a file the hook appends to), stderr text, CPU time.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { heldMs } from './fixtures/timer-held.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const JSONRPC = new URL('../core/jsonrpc.mjs', import.meta.url).href;
const LOG = new URL('../core/log.mjs', import.meta.url).href;
const DEADLINE_MS = 8_000;
void ROOT;

const frame = (m) => `${JSON.stringify(m)}\n`;
const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'x', version: '0' } } };
const call = (id, name) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function within(promise, what) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), DEADLINE_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

/** A serve() fixture: `slow` finishes after 1200 ms and leaves `done`; `chatty` logs 40 lines; `boom` throws late. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-t1-'));
  const script = join(dir, 'fx.mjs');
  writeFileSync(script, [
    `import { serve } from ${JSON.stringify(JSONRPC)};`,
    `import { makeLog } from ${JSON.stringify(LOG)};`,
    "import { appendFileSync, writeFileSync } from 'node:fs';",
    `const dir = ${JSON.stringify(dir)};`,
    "const log = makeLog('fx');",
    'const t = (name) => ({ name, description: name, inputSchema: { type: "object", properties: {} } });',
    'serve({',
    '  serverInfo: { name: "fx", version: "0" }, log,',
    '  tools: [t("slow"), t("chatty"), t("boom"), t("epipe"), t("quick")],',
    '  onShutdown: () => appendFileSync(dir + "/shutdown", "x"),',
    '  callTool: async (name) => {',
    '    if (name === "slow") { await new Promise((r) => setTimeout(r, 1200)); writeFileSync(dir + "/done", "1"); }',
    '    if (name === "chatty") { for (let i = 0; i < 40; i++) log("line " + i); }',
    '    if (name === "boom") setTimeout(() => { throw new Error("late boom"); }, 20);',
    '    if (name === "epipe") setTimeout(() => { const e = new Error("write EPIPE"); e.code = "EPIPE"; throw e; }, 20);',
    '    return { text: "ok " + name };',
    '  },',
    '});',
  ].join('\n'));
  const child = spawn(process.execPath, [script], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  let err = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (c) => { err += c; });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (c) => { out += c; });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  return { dir, child, exited, err: () => err, out: () => out };
}

const shutdowns = (s) => (existsSync(join(s.dir, 'shutdown')) ? readFileSync(join(s.dir, 'shutdown'), 'utf8').length : 0);
const cpuSeconds = (pid) => {
  // `ps -o time=` prints [[dd-]hh:]mm:ss(.cc)
  const raw = execFileSync('ps', ['-o', 'time=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).trim();
  const parts = raw.split(/[-:]/).map(Number);
  return parts.reduce((a, n) => a * 60 + n, 0);
};
const kill = (s) => { try { s.child.kill('SIGKILL'); } catch { /* gone */ } };

test('stdin ends first, then stdout dies while the call is in flight: the call finishes, onShutdown runs once, exit 0', { timeout: 15_000 }, async () => {
  const s = fixture();
  try {
    s.child.stdin.write(frame(INIT) + frame(call(2, 'slow')));
    await sleep(300);
    s.child.stdin.end();
    await sleep(100);
    s.child.stdout.destroy(); // the response write will now meet EPIPE
    assert.deepEqual(await within(s.exited, 'exit'), { code: 0, signal: null });
    assert.ok(existsSync(join(s.dir, 'done')), 'the call finished');
    assert.equal(shutdowns(s), 1);
    assert.doesNotMatch(s.err(), /uncaught/);
  } finally { kill(s); }
});

test('stdout dies first, stdin ends later during the call: one drain, the call finishes, onShutdown once, exit 0', { timeout: 15_000 }, async () => {
  const s = fixture();
  try {
    s.child.stdout.destroy();
    s.child.stdin.write(frame(INIT) + frame(call(2, 'slow')));
    await sleep(500);
    s.child.stdin.end();
    assert.deepEqual(await within(s.exited, 'exit'), { code: 0, signal: null });
    assert.ok(existsSync(join(s.dir, 'done')), 'the call finished before the exit');
    assert.equal(shutdowns(s), 1);
    assert.doesNotMatch(s.err(), /uncaught/);
    assert.equal((s.err().match(/stdout closed by the client/g) || []).length, 1);
  } finally { kill(s); }
});

test('SIGTERM after stdout died, with a call in flight: exits 0 at once, onShutdown once', { timeout: 60_000 }, async () => {
  /** From the signal to the exit; a SIGKILL is the control, which no handler and no timer of the server's can hold. */
  const ended = (signal) => async () => {
    const s = fixture();
    try {
      s.child.stdout.destroy();
      s.child.stdin.write(frame(INIT) + frame(call(2, 'slow')));
      await sleep(400);
      const t0 = performance.now();
      s.child.kill(signal);
      assert.deepEqual(await within(s.exited, 'exit'), signal === 'SIGTERM' ? { code: 0, signal: null } : { code: null, signal });
      const ms = performance.now() - t0;
      if (signal === 'SIGTERM') assert.equal(shutdowns(s), 1);
      return ms;
    } finally { kill(s); }
  };
  const held = await heldMs(ended('SIGTERM'), ended('SIGKILL'));
  assert.ok(held < 500, `the 1 s flush cap, or the call in flight, against a dead stdout: ${held.toFixed(0)} ms past a SIGKILL`);
});

test('stderr dies alone: the server keeps answering on stdout, does not spin, and exits 0 when stdin ends', { timeout: 15_000 }, async () => {
  const s = fixture();
  try {
    s.child.stderr.destroy();
    s.child.stdin.write(frame(INIT) + frame(call(2, 'chatty')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (s.out().includes('"id":2')) { clearInterval(iv); r(); } }, 25); }), 'the chatty answer');
    s.child.stdin.write(frame(call(3, 'quick')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (s.out().includes('ok quick')) { clearInterval(iv); r(); } }, 25); }), 'a later answer');
    const a = cpuSeconds(s.child.pid);
    await sleep(1500);
    const b = cpuSeconds(s.child.pid);
    assert.ok(b - a < 0.5, `idle server burned ${b - a}s of CPU in 1.5 s`);
    s.child.stdin.end();
    assert.deepEqual(await within(s.exited, 'exit'), { code: 0, signal: null });
    assert.equal(shutdowns(s), 1);
  } finally { kill(s); }
});

test('a non-stdio uncaught error is still logged and the server does not exit', { timeout: 15_000 }, async () => {
  const s = fixture();
  try {
    s.child.stdin.write(frame(INIT) + frame(call(2, 'boom')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (/uncaught: Error: late boom/.test(s.err())) { clearInterval(iv); r(); } }, 25); }), 'the log line');
    s.child.stdin.write(frame(call(3, 'quick')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (s.out().includes('ok quick')) { clearInterval(iv); r(); } }, 25); }), 'an answer after the error');
    s.child.stdin.end();
    assert.deepEqual(await within(s.exited, 'exit'), { code: 0, signal: null });
  } finally { kill(s); }
});

test('an EPIPE-coded uncaught error while stdout and stderr both live is logged, not treated as a gone client', { timeout: 15_000 }, async () => {
  const s = fixture();
  try {
    s.child.stdin.write(frame(INIT) + frame(call(2, 'epipe')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (/uncaught: Error: write EPIPE/.test(s.err())) { clearInterval(iv); r(); } }, 25); }), 'the log line');
    s.child.stdin.write(frame(call(3, 'quick')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (s.out().includes('ok quick')) { clearInterval(iv); r(); } }, 25); }), 'an answer after the error');
    s.child.stdin.end();
    assert.deepEqual(await within(s.exited, 'exit'), { code: 0, signal: null });
  } finally { kill(s); }
});

test('stderr dead and a non-EPIPE uncaught error: the server does not take it for a gone client, it serves on', { timeout: 15_000 }, async () => {
  const s = fixture();
  try {
    s.child.stderr.destroy();
    s.child.stdin.write(frame(INIT) + frame(call(2, 'chatty'))); // writes to the dead stderr: stderr's error fires
    await within(new Promise((r) => { const iv = setInterval(() => { if (s.out().includes('"id":2')) { clearInterval(iv); r(); } }, 25); }), 'the chatty answer');
    s.child.stdin.write(frame(call(3, 'boom')));
    await sleep(400);
    s.child.stdin.write(frame(call(4, 'quick')));
    await within(new Promise((r) => { const iv = setInterval(() => { if (s.out().includes('ok quick')) { clearInterval(iv); r(); } }, 25); }), 'an answer after the error');
    s.child.stdin.end();
    assert.deepEqual(await within(s.exited, 'exit'), { code: 0, signal: null });
  } finally { kill(s); }
});
