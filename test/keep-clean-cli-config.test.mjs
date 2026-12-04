/**
 * omelette-fleet :: test/keep-clean-cli-config.test.mjs
 * Spec 2026-12-04 keep-clean: the hygiene keys are set and shown like every
 * other top-level block, 0 included; a bad value is refused and nothing written.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
function cli(args, dir) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: dir, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

test('set hygiene.<key> writes the block and 0 is accepted; show hygiene prints the three keys with their sources', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cli-'));
  const s = cli(['set', 'hygiene.touchedKeepDays=0', 'hygiene.laneMaxKB=128'], dir);
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /^hygiene\.touchedKeepDays  14 \[default\] → 0 \[file\]$/m);
  assert.match(s.out, /^hygiene\.laneMaxKB  64 \[default\] → 128 \[file\]$/m);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')).hygiene, { touchedKeepDays: 0, laneMaxKB: 128 });
  const shown = cli(['show', 'hygiene'], dir);
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^hygiene$/m);
  assert.match(shown.out, /^\s+touchedKeepDays\s+0\s+file$/m);
  assert.match(shown.out, /^\s+reportsKeepDays\s+60\s+default$/m);
  assert.match(shown.out, /^\s+laneMaxKB\s+128\s+file$/m);
  assert.doesNotMatch(shown.out, /^workflow$/m, 'show hygiene shows that block only');
  assert.match(cli(['show'], dir).out, /^hygiene$/m, 'a bare show lists it with the other blocks');
});

test('set hygiene refuses a negative or fractional value, an unknown key and a missing key, and writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cli-'));
  for (const [arg, re] of [
    ['hygiene.laneMaxKB=-1', /invalid value for hygiene\.laneMaxKB: "-1" — expected a whole number 0 or above/],
    ['hygiene.reportsKeepDays=1.5', /invalid value for hygiene\.reportsKeepDays: "1\.5"/],
    ['hygiene.keepAll=1', /unknown key "keepAll" for the hygiene block — known keys: touchedKeepDays, reportsKeepDays, laneMaxKB/],
    ['hygiene=1', /"hygiene=1" is not hygiene\.<key>=<value>/],
  ]) {
    const r = cli(['set', arg], dir);
    assert.equal(r.code, 1, arg);
    assert.match(r.err, re, arg);
  }
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false);
});
