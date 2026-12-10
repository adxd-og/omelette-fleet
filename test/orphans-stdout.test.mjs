/**
 * omelette-fleet :: test/orphans-stdout.test.mjs
 * orphans A (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, A): a unit server whose client stopped reading
 * its stdout and stderr exits 0 — after initialize and tools/list, and after a call in flight has finished and been
 * spooled — and a log writes nothing more to a stderr that reported an error. The first two are the spike's repro
 * (the client destroys its read ends; the server's next write meets EPIPE) as tests.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as logMod from '../core/log.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GEMINI_SERVER = join(ROOT, 'servers', 'gemini.mjs');
const DEADLINE_MS = 10_000;

/** `promise`, or a failure once the deadline passes. */
function within(promise, what) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`timed out after ${DEADLINE_MS} ms waiting for ${what}`)), DEADLINE_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

const frame = (m) => `${JSON.stringify(m)}\n`;
const INITIALIZE = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'x', version: '0' } } };

/** The gemini server under a scratch OMELETTE_HOME, its stdout and stderr read ends destroyed at once by the client. */
function startDeaf(extraEnv = () => ({})) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-a-')));
  const env = { ...process.env, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...extraEnv(dir) };
  delete env.OMELETTE_STATUS;
  const child = spawn(process.execPath, [GEMINI_SERVER], { env, cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdout.destroy();
  child.stderr.destroy();
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  return { dir, child, exited };
}

/** A fake agy that answers after `ms`, marking first that it got there. */
function slowAgy(dir, ms) {
  const p = join(dir, 'fake-agy-slow');
  writeFileSync(p, [
    `#!${process.execPath}`,
    "const { writeFileSync } = require('fs');",
    'setTimeout(() => {',
    `  writeFileSync(${JSON.stringify(join(dir, 'answered'))}, String(Date.now()));`,
    "  process.stdout.write(JSON.stringify({ status: 'SUCCESS', response: 'the answer after the client left' }));",
    `}, ${ms});`,
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

test('a server whose client closed its stdout and stderr exits 0 after initialize and tools/list', { timeout: 15_000 }, async () => {
  const s = startDeaf();
  try {
    s.child.stdin.write(frame(INITIALIZE) + frame({ jsonrpc: '2.0', method: 'notifications/initialized' }) + frame({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
    assert.deepEqual(await within(s.exited, 'the server to exit'), { code: 0, signal: null });
  } finally {
    try { s.child.kill('SIGKILL'); } catch { /* already gone */ }
  }
});

test('a call in flight when the client stopped reading is finished and spooled, and only then does the server exit 0', { timeout: 20_000 }, async () => {
  const s = startDeaf((dir) => ({ AGY_BIN: slowAgy(dir, 1500) }));
  try {
    s.child.stdin.write(frame(INITIALIZE) + frame({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'gemini_research', arguments: { prompt: 'q' } } }));
    assert.deepEqual(await within(s.exited, 'the server to exit'), { code: 0, signal: null });
    assert.ok(existsSync(join(s.dir, 'answered')), 'the call ran to its end before the exit');
    const spool = join(s.dir, 'results', 'gemini');
    const records = readdirSync(spool).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(spool, f), 'utf8'));
    assert.equal(records.length, 1);
    assert.match(records[0], /the answer after the client left/);
  } finally {
    try { s.child.kill('SIGKILL'); } catch { /* already gone */ }
  }
});

// Last in the file: it closes this process's log to stderr for good.
test('once stderr reported an error, a log writes nothing more to it', () => {
  const log = logMod.makeLog('orphans');
  const real = process.stderr.write;
  const seen = [];
  process.stderr.write = function (chunk) { seen.push(String(chunk)); return true; };
  try {
    log('before');
    logMod.stderrClosed();
    log('after');
  } finally {
    process.stderr.write = real;
  }
  assert.deepEqual(seen, ['[orphans] before\n']);
  assert.equal(logMod.stderrWritable(), false);
});
