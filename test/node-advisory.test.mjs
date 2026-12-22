/**
 * omelette-fleet :: test/node-advisory.test.mjs
 * CVE-2026-143945: which Node versions `nodeAdvisory` flags, and the `node`
 * line `doctor` prints on one — run as a child with process.version redefined
 * by a preload, the way test/cli.test.mjs runs the CLI (isolated HOME and fleet
 * home, the update check off).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nodeAdvisory } from '../core/node-advisory.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');

test('nodeAdvisory flags the affected versions, naming the fixed one', () => {
  for (const [version, fixed] of [
    ['v26.0.0', '26.15.1'],
    ['v26.14.9', '26.15.1'],
    ['v26.15.0', '26.15.1'],
    ['v27.0.0-alpha.0.3.0', '27.0.0-alpha.0.4.0'],
  ]) {
    const text = nodeAdvisory(version);
    assert.equal(text, `${version} has CVE-2026-143945 (JSON.parse memory corruption, critical) — upgrade to ${fixed} or newer, then restart the sessions that run the units`);
  }
});

test('nodeAdvisory is null on a fixed or unaffected version and on a non-string', () => {
  for (const version of ['v26.15.1', 'v26.16.0', 'v27.0.0-alpha.0.4.0', 'v27.0.0', 'v24.22.3', 'v22.0.0', 'v20.19.5', undefined]) {
    assert.equal(nodeAdvisory(version), null, String(version));
  }
});

function doctor(dir, nodeArgs) {
  const r = spawnSync(process.execPath, [...nodeArgs, BIN, 'doctor'], {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout || '' };
}

test('doctor prints a node line on an affected version and keeps its exit code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-node-advisory-'));
  // Both versions are stated: the Node this file runs on may be an affected one.
  const as = (version) => {
    const preload = join(dir, `${version}.mjs`);
    writeFileSync(preload, `Object.defineProperty(process, 'version', { value: '${version}', configurable: true, enumerable: true, writable: false });\n`);
    return doctor(dir, ['--import', pathToFileURL(preload).href]);
  };
  const affected = as('v26.15.0');
  const plain = as('v26.15.1');
  const nodeLines = (out) => out.split('\n').filter((l) => l.startsWith('node          '));
  assert.equal(nodeLines(affected.out).length, 1, affected.out);
  assert.ok(nodeLines(affected.out)[0].startsWith('node          v26.15.0 has CVE-2026-143945'));
  assert.equal(affected.code, plain.code);
  assert.equal(nodeLines(plain.out).length, 0, plain.out);
});
