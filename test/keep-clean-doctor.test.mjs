/**
 * omelette-fleet :: test/keep-clean-doctor.test.mjs
 * Spec 2026-12-04 keep-clean, Design D: doctor's `.omelette` row — files and
 * size, the reports and how many are past their keep, the lane ledger — and
 * its warnings.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const DAY = 24 * 60 * 60 * 1000;
function doctor(p, config) {
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  if (config !== undefined) writeFileSync(join(home, 'fleet.config.json'), JSON.stringify(config));
  const gone = join(home, 'no-such-cli');
  const r = spawnSync(process.execPath, [BIN, 'doctor'], {
    cwd: p.dir, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone },
  });
  return r.stdout || '';
}
/** The rows from `.omelette` up to `contract`. */
const block = (out) => out.slice(out.indexOf('\n.omelette ') + 1, out.indexOf('\ncontract ')).split('\n');

test('doctor prints what .omelette weighs above the ledgers row, counted after its own sweep, and warns about a lane ledger over hygiene.laneMaxKB', () => {
  const p = project({ git: false });
  // 70 085 bytes: one handoff, so the sweep leaves it; it names the old report, so the sweep keeps that.
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - only one)', 'see reports/old-review.md', 'x'.repeat(70000)));
  const old = new Date(Date.now() - 100 * DAY);
  utimesSync(p.write('.omelette/reports/old-review.md', 'old\n'), old, old);
  p.write('.omelette/reports/fresh.md', 'new\n');
  assert.deepEqual(block(doctor(p)), [
    '.omelette     3 files, 68 KB · reports 2 (1 past their keep) · lane ledger 69 KB',
    '              warning: lane ledger 69 KB — over hygiene.laneMaxKB (64)',
    'ledgers       0 open, 1 standing (ledger-lane.md), 0 untracked, 0 archived',
    '              reports: removed 0 (0 B), kept 1 named by an open ledger',
    'decisions     .omelette/decisions.md — none yet',
  ]);
});

test('doctor warns about an .omelette over 50 MB, says `lane ledger none` without a standing ledger, and prints no row without .omelette', () => {
  const p = project({ git: false });
  truncateSync(p.write('.omelette/evals/big.bin', ''), 51 * 1024 * 1024);
  assert.deepEqual(block(doctor(p)), [
    '.omelette     1 files, 51.0 MB · reports 0 (0 past their keep) · lane ledger none',
    '              warning: .omelette is 51.0 MB — over 50 MB',
    'ledgers       0 open, 0 untracked, 0 archived',
    'decisions     .omelette/decisions.md — none yet',
  ]);
  rmSync(join(p.dir, '.omelette'), { recursive: true });
  assert.doesNotMatch(doctor(p), /^\.omelette /m);
});

test('doctor warns under the .omelette row when the hygiene settings carry a warning, naming the first one', () => {
  const p = project({ git: false });
  p.write('.omelette/backlog.md', '# backlog\n');
  assert.deepEqual(block(doctor(p, { version: 1, hygiene: { reportsKeepDays: -1, laneMaxKB: 'x' } })).slice(0, 2), [
    '.omelette     1 files, 10 B · reports 0 (0 past their keep) · lane ledger none',
    '              warning: the hygiene settings could not be read whole (fleet config: hygiene.reportsKeepDays = -1 is invalid — ignored) — the sweep removes no report and cuts no ledger until it is fixed',
  ]);
  assert.doesNotMatch(doctor(p, { version: 1, hygiene: { reportsKeepDays: 30 } }), /could not be read whole/);
});
