/**
 * omelette-fleet :: test/clone-deadline.test.mjs
 * honest-runs A: the diff's git calls take a deadline. One already passed starts no git and throws ETIMEDOUT, as a
 * call killed at its bound does; one ahead changes nothing; none, nothing either.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '../core/clone.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'clone-deadline-')));
const ROOT = join(BASE, 'runs');
mkdirSync(ROOT);
after(() => rmSync(BASE, { recursive: true, force: true }));
const GENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: GENV, timeout: 5_000 }).toString();

let n = 0;
/** A run of a one-commit repository with one untracked file written in its clone, its out-dir git and a scratch index path. */
function opened() {
  const work = join(BASE, `w${++n}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  const run = core.prepareClone({ cwd: work, unit: 'gemini', tool: 'gemini_test', root: ROOT });
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  return { run, gitDir: join(run.runDir, 'out', 'git'), indexFile: join(BASE, `index-${n}`) };
}
const timedOut = (e) => !!e && e.code === 'ETIMEDOUT';

test('a deadline already passed: each of the diff\'s git functions throws ETIMEDOUT and starts no git', { timeout: 10_000 }, () => {
  const { run, gitDir, indexFile } = opened();
  // A `git` first on PATH that logs its argv and runs the real one: no call may reach it.
  const real = spawnSync('/usr/bin/which', ['git'], { timeout: 5_000 }).stdout.toString().trim();
  const bin = mkdtempSync(join(BASE, 'gitlog-'));
  const log = join(bin, 'calls');
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const saved = process.env.PATH;
  process.env.PATH = `${bin}:${saved}`;
  try {
    const past = Date.now() - 1;
    assert.throws(() => core.cloneDiff(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.changedPaths(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.untrackedPast(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.ignoredPast(run.clone, gitDir, { indexFile, deadline: past }), timedOut);
    assert.throws(() => core.ignoreRules(run.clone, gitDir, { indexFile, paths: ['new.txt'], deadline: past }), timedOut);
  } finally { process.env.PATH = saved; }
  let calls = '';
  try { calls = readFileSync(log, 'utf8'); } catch { /* no call made */ }
  assert.equal(calls, '', calls);
});

test('a deadline ahead: the same diff and names as without one', { timeout: 10_000 }, () => {
  const { run, gitDir, indexFile } = opened();
  const ahead = Date.now() + 60_000;
  assert.equal(core.cloneDiff(run.clone, gitDir, { indexFile, deadline: ahead }), core.cloneDiff(run.clone, gitDir, { indexFile }));
  assert.deepEqual(core.changedPaths(run.clone, gitDir, { indexFile, deadline: ahead }), ['new.txt']);
  assert.deepEqual(core.untrackedPast(run.clone, gitDir, { indexFile, deadline: ahead }), ['new.txt']);
  assert.deepEqual(core.ignoredPast(run.clone, gitDir, { indexFile, deadline: ahead }), []);
  assert.deepEqual([...core.ignoreRules(run.clone, gitDir, { indexFile, paths: ['new.txt'], deadline: ahead })], []);
});
