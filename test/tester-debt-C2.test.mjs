// Debt C2 (spec 2026-12-23-debt-design.md, section C2), tester rows: a relative
// OMELETTE_HOME makes no directory through the CLI either, the place of a JSON error
// after a closed or a finished value, the cache's mtime and an unreadable guards.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configRefusal, loadFleetConfig } from '../core/config.mjs';
import { recordGuard } from '../core/guards.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'omelette-debt-c2-'));
const posix = process.platform !== 'win32';
const bitsBind = posix && process.getuid() !== 0;

// ── C2.2: the cache's key ────────────────────────────────────────────────────

test('an edit in place that keeps the size is read: the mtime alone tells', () => {
  const dir = tmp();
  const file = join(dir, 'fleet.config.json');
  const put = (timeoutS, seconds) => {
    writeFileSync(file, JSON.stringify({ units: { codex: { timeoutS } } }));
    utimesSync(file, seconds, seconds);
  };
  const read = () => loadFleetConfig({ OMELETTE_HOME: dir }).config.units.codex.timeoutS;
  put(600, 1000);
  assert.equal(read(), 600);
  put(700, 2000); // the same file, the same number of bytes
  assert.equal(read(), 700);
});

// ── C2.4: an OMELETTE_HOME that is not absolute — "No directory is made" ─────

for (const args of [['install', '--units', 'codex', '--force'], ['doctor']]) {
  test(`${args[0]} under a relative OMELETTE_HOME makes no directory where it was run`, () => {
    const dir = tmp();
    const proj = join(dir, 'proj');
    mkdirSync(proj);
    const r = spawnSync(process.execPath, [BIN, ...args], {
      cwd: proj,
      encoding: 'utf8',
      timeout: 5000,
      env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: 'rel-home', OMELETTE_UPDATE_CHECK: '0' },
    });
    assert.equal(r.signal, null, 'timed out');
    assert.deepEqual(readdirSync(proj, { recursive: true }), [], r.stdout);
  });
}

test('a blank OMELETTE_HOME is unset: the default home, and no refusal', () => {
  for (const blank of ['', '   ', '\n']) assert.equal(configRefusal({ OMELETTE_HOME: blank }), null, JSON.stringify(blank));
});

// ── C2.5: the place of the error ─────────────────────────────────────────────

test('a comma or a colon with nothing after it is named at the closer, also after a value or an empty block', () => {
  for (const [text, position] of [
    ['[1,]', 3],
    ['["a",]', 5],
    ['[[],]', 4],
    ['[{},]', 4],
    ['{"a":[],}', 8],
    ['{"a":}', 5],
    ['[,]', 1],
    ['{,}', 1],
    ['{}}', 2],
  ]) {
    assert.throws(() => JSON.parse(text), undefined, text);
    const dir = tmp();
    writeFileSync(join(dir, 'fleet.config.json'), text);
    assert.match(loadFleetConfig({ OMELETTE_HOME: dir }).error, new RegExp(`: not valid JSON at position ${position} \\(line 1, column ${position + 1}\\)$`), text);
  }
});

test('a string broken over two lines is named on the line where it breaks, not at the end of the file', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'fleet.config.json'), '{\n  "a": "first\nsecond",\n  "b": 1\n}\n');
  assert.match(loadFleetConfig({ OMELETTE_HOME: dir }).error, /: not valid JSON at position \d+ \(line 2, column \d+\)$/);
});

// ── C2.6: a guards.json that is there and cannot be read ─────────────────────

test('a guards.json nobody may read is not taken as empty: recordGuard throws naming it, and its records stay', { skip: !bitsBind && 'mode bits do not bind' }, () => {
  const dir = tmp();
  const file = join(dir, 'guards.json');
  const other = JSON.stringify({ '/elsewhere/guard.mjs': { sha256: 'a'.repeat(64), version: '0' } });
  writeFileSync(file, other);
  chmodSync(file, 0o000);
  try {
    assert.throws(() => recordGuard(join(dir, 'mine.mjs'), 'x', '1.0.0', { OMELETTE_HOME: dir }), (e) => e.message.includes(file));
  } finally { chmodSync(file, 0o600); }
  assert.equal(readFileSync(file, 'utf8'), other);
});
