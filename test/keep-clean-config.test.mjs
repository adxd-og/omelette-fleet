/**
 * omelette-fleet :: test/keep-clean-config.test.mjs
 * Spec 2026-12-04 keep-clean, Design A and B: the three keys, their defaults,
 * and 0 as a value (never).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hygieneSettings } from '../core/config.mjs';

function home(config) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cfg-'));
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return dir;
}

test('hygiene: 14 days for touched records, 60 for any other report, 64 KB for the lane ledger, by default', () => {
  const s = hygieneSettings({ OMELETTE_HOME: home() });
  assert.deepEqual([s.touchedKeepDays, s.reportsKeepDays, s.laneMaxKB], [14, 60, 64]);
  assert.deepEqual(s.sources, { touchedKeepDays: 'default', reportsKeepDays: 'default', laneMaxKB: 'default' });
  assert.deepEqual(s.warnings, []);
});

test('hygiene: a key named like an Object.prototype member is still an unknown key', () => {
  for (const key of ['toString', 'constructor']) {
    const s = hygieneSettings({ OMELETTE_HOME: home({ hygiene: { [key]: 1 } }) });
    assert.deepEqual(s.warnings, [`fleet config: hygiene.${key} is not a known key — ignored`], key);
  }
});

test('hygiene: 0 is a value the file can hold (never), read with its source', () => {
  const s = hygieneSettings({ OMELETTE_HOME: home({ version: 1, hygiene: { touchedKeepDays: 0, reportsKeepDays: 0, laneMaxKB: 0 } }) });
  assert.deepEqual([s.touchedKeepDays, s.reportsKeepDays, s.laneMaxKB], [0, 0, 0]);
  assert.deepEqual(s.sources, { touchedKeepDays: 'file', reportsKeepDays: 'file', laneMaxKB: 'file' });
  assert.deepEqual(s.warnings, []);
});
