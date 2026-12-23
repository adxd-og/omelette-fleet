/**
 * omelette-fleet :: test/tester-debt-fc.test.mjs
 * The tester's rows for task FC of the debt plan: what a mutant of the
 * tracked-register rule and of the node rule survived in the implementer's rows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { sweepLedgers } from '../core/ledger.mjs';
import { classifyStragglers, parsePs } from '../core/stragglers.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const RULING = 'Ruling(binding): a — why — cost';
const sweep = (p) => sweepLedgers(p.dir, { now: NOW, hygiene: H }).lines;
/** A repository on `main` with `tracked` in its index, a register redirect to `value` and a standing ledger on `branch`. */
function setup(tracked, value, branch = 'main') {
  const p = project();
  p.write(tracked, '# D\n');
  p.git(['add', 'docs']);
  p.write('.omelette/decisions.md', `register: ${value}\n`);
  p.write('.omelette/ledger-lane.md', ledger(branch, `- 2026-12-01 ${RULING}`));
  return p;
}
const onBranch = (p, name) => p.git(['symbolic-ref', 'HEAD', `refs/heads/${name}`]);

test('a standing ledger on master or trunk: its rulings are taken on that branch and wait on main', { skip: GIT_SKIP }, () => {
  for (const branch of ['master', 'trunk']) {
    const p = setup('docs/D.md', 'docs/D.md', branch);
    assert.deepEqual(sweep(p), [`standing: ledger-lane.md — 1 binding ruling(s) wait for ${branch}: docs/D.md is tracked and HEAD is not on that branch`]);
    onBranch(p, branch);
    assert.deepEqual(sweep(p), ['standing: ledger-lane.md — 1 binding ruling → docs/D.md']);
  }
});

test('a register named in another letter case than git holds it is the tracked file, on a filesystem that ignores case', { skip: GIT_SKIP }, (t) => {
  const p = setup('docs/D.md', 'Docs/d.md');
  if (!existsSync(join(p.dir, 'Docs', 'd.md'))) return t.skip('this filesystem tells letter cases apart');
  onBranch(p, 'feat/other');
  assert.deepEqual(sweep(p), ['standing: ledger-lane.md — 1 binding ruling(s) wait for main: Docs/d.md is tracked and HEAD is not on that branch']);
  assert.equal(p.read('docs/D.md'), '# D\n');
});

test('an untracked register whose name reads as a pattern is not taken for the tracked file the pattern matches', { skip: GIT_SKIP }, () => {
  const p = setup('docs/D1.md', 'docs/D[1].md');
  onBranch(p, 'feat/other');
  assert.deepEqual(sweep(p), ['standing: ledger-lane.md — 1 binding ruling → docs/D[1].md']);
});

test('a path that ends in /node after a bare program name is that program\'s argument, not a node', () => {
  const listed = classifyStragglers(parsePs(` 4260     1 ${process.getuid?.() ?? 0}       03:00 vim src/node /opt/fleet/servers/grok.mjs`), { roots: ['/opt/fleet'], tmpRoots: [], self: 900 });
  assert.deepEqual(listed, []);
});
