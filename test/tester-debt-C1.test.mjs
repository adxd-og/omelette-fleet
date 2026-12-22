/**
 * omelette-fleet :: test/tester-debt-C1.test.mjs
 * Debt C1, the session's ruling the implementer's tests leave open: with no
 * `claude` on PATH, fields `install` does not carry over are named, and no copy
 * of the entry is written for them alone.
 *
 * HOME and OMELETTE_HOME are the test's own, and PATH holds no `claude`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');

test('install with no claude over an entry that holds only fields it does not carry over names them and writes no copy', { skip: process.platform === 'win32' && 'a shebang' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-tester-debt-c1-'));
  const vendor = join(dir, 'vendor');
  writeFileSync(vendor, `#!${process.execPath}\n`);
  chmodSync(vendor, 0o755);
  const registry = JSON.stringify({ mcpServers: { 'omelette-codex': { type: 'stdio', command: 'node', args: ['/elsewhere/codex.mjs'], env: {}, headers: { Authorization: 'Bearer s3cret' } } } });
  writeFileSync(join(dir, '.claude.json'), registry);

  const r = spawnSync(process.execPath, [BIN, 'install', '--units', 'codex'], {
    cwd: dir, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(dir, 'no-claude-here'), HOME: dir, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0', CODEX_BIN: vendor },
  });

  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /NOT kept, install does not carry over: headers$/m);
  assert.equal(existsSync(join(dir, 'fleet', 'install-restore')), false, 'no copy for them alone');
  assert.match(r.stdout, /^ +claude mcp add -s user omelette-codex -- node /m);
  assert.doesNotMatch(r.stdout + r.stderr, /s3cret|add-json|install-restore/);
  assert.equal(readFileSync(join(dir, '.claude.json'), 'utf8'), registry);
});
