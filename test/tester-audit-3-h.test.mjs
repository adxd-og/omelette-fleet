// Audit 3, task H, the tester's rows: what test/clone-git-programs.test.mjs leaves open.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { changedSince } from '../core/check.mjs';
import * as core from '../core/clone.mjs';
import { trackedNames } from '../core/ledger.mjs';
import { checkDeps } from '../units/gemini/test-run.mjs';

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', timeout: 5_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID } }).toString();
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-audit-3-h-')));
const ROOT = join(BASE, 'runs');
mkdirSync(ROOT);
after(() => rmSync(BASE, { recursive: true, force: true }));

const MARK = join(BASE, 'mark');
const LOG = join(BASE, 'ran.log');
writeFileSync(MARK, `#!/bin/sh\necho "$1" >> ${JSON.stringify(LOG)}\nexit 1\n`);
chmodSync(MARK, 0o755);
const ran = () => {
  const labels = existsSync(LOG) ? [...new Set(readFileSync(LOG, 'utf8').split('\n').filter(Boolean))] : [];
  rmSync(LOG, { force: true });
  return labels;
};

let n = 0;
function write(dir, files) {
  for (const [p, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), content);
  }
}
function committed(files) {
  const dir = join(BASE, `repo-${n++}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  write(dir, files);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}
function dirtyOf(cwd) {
  const run = core.prepareClone({ cwd, unit: 'gemini', tool: 'gemini_test', root: ROOT });
  core.removeRun(run.runDir);
  return run.dirty;
}

for (const mode of ['--cone', '--no-cone']) {
  test(`sparse checkout (${mode}): a file outside it that is there and changed is uncommitted work, as git status says`, () => {
    const src = committed({ 'keep/a.txt': 'a\n', 'out/b.txt': 'b\n' });
    gitIn(src, 'sparse-checkout', 'set', mode, mode === '--cone' ? 'keep' : '/keep/');
    assert.equal(existsSync(join(src, 'out', 'b.txt')), false, 'the checkout is sparse');
    assert.equal(dirtyOf(src), false, 'sparse and unchanged');
    write(src, { 'out/b.txt': 'changed outside the sparse checkout\n' });
    // --no-optional-locks: a status that writes the index back clears the skip-worktree bit, and the case is gone.
    assert.equal(gitIn(src, '--no-optional-locks', 'status', '--porcelain'), ' M out/b.txt\n', 'git itself lists it');
    assert.equal(dirtyOf(src), true);
  });
}

/** `src` made a partial clone whose promisor remote's `uploadpack` is MARK, with the object `rev` names removed. */
function promisorWithout(src, rev) {
  const oid = gitIn(src, 'rev-parse', rev).trim();
  unlinkSync(join(src, '.git', 'objects', oid.slice(0, 2), oid.slice(2)));
  appendFileSync(join(src, '.git', 'config'),
    `[core]\n\trepositoryformatversion = 1\n[extensions]\n\tpartialClone = origin\n[remote "origin"]\n\tpromisor = true\n\tpartialclonefilter = blob:none\n\turl = ${join(BASE, 'nowhere')}\n\tuploadpack = ${MARK} promisor-uploadpack\n[protocol "file"]\n\tallow = always\n`);
}
// gemini_test calls checkDeps before it clones, so a clone that fails later does not keep these calls from running.
const depsCheck = (src, dep) => {
  ran();
  try { checkDeps({ top: src, deps: [dep], root: ROOT }); } catch { /* refused or accepted: the row is what ran */ }
  return ran();
};

test('deps check on a partial clone: check-ignore reading a sparse-checkout .gitignore it lacks starts no program of the repository\'s', () => {
  const src = committed({ 'keep/a.txt': 'a\n', 'out/.gitignore': 'dep/\n', 'out/b.txt': 'b\n' });
  gitIn(src, 'sparse-checkout', 'set', '--no-cone', '/keep/');
  write(src, { 'out/dep/x.js': 'x\n' });
  promisorWithout(src, 'HEAD:out/.gitignore');
  assert.deepEqual(depsCheck(src, 'out/dep'), []);
});

test('deps check on a partial clone: ls-files expanding a sparse index whose tree it lacks starts no program of the repository\'s', () => {
  const src = committed({ 'keep/a.txt': 'a\n', 'out/sub/b.txt': 'b\n', '.gitignore': '/dep/\n' });
  gitIn(src, 'sparse-checkout', 'init', '--cone', '--sparse-index');
  gitIn(src, 'sparse-checkout', 'set', 'keep');
  write(src, { 'dep/x.js': 'x\n' });
  promisorWithout(src, 'HEAD:out');
  assert.deepEqual(depsCheck(src, 'dep'), []);
});

// Every session start asks git what it tracks under .omelette/, and `check` diffs a commit: both in a repository somebody else may have set up.
test('the ledger sweep and check on a partial clone: a tree git lacks starts no program of the repository\'s', () => {
  const src = committed({ 'keep/a.txt': 'a\n', 'out/sub/b.txt': 'b\n' });
  gitIn(src, 'sparse-checkout', 'init', '--cone', '--sparse-index');
  gitIn(src, 'sparse-checkout', 'set', 'keep');
  const head = gitIn(src, 'rev-parse', 'HEAD').trim();
  promisorWithout(src, 'HEAD:out');
  ran();
  trackedNames(src);
  assert.deepEqual(ran(), [], 'what the sweep asks');
  changedSince({ hash: head, root: src });
  assert.deepEqual(ran(), [], 'what check asks');
});

test('a submodule that is not checked out is no uncommitted work (a superproject cloned without its submodules)', () => {
  const lib = committed({ 'l.txt': 'l\n' });
  const sup = committed({ 's.txt': 's\n' });
  gitIn(sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'mod');
  gitIn(sup, 'commit', '-qm', 'submodule');
  gitIn(sup, 'submodule', 'deinit', '-q', '-f', 'mod');
  assert.equal(existsSync(join(sup, 'mod', 'l.txt')), false, 'not checked out');
  assert.equal(gitIn(sup, '--no-optional-locks', 'status', '--porcelain'), '');
  assert.equal(dirtyOf(sup), false);
});

test('a sha256 repository: clean is clean, a changed file is uncommitted work', () => {
  const src = join(BASE, `repo-${n++}`);
  mkdirSync(src);
  gitIn(src, 'init', '-q', '--object-format=sha256');
  write(src, { 'a.txt': 'a\n' });
  gitIn(src, 'add', '-A');
  gitIn(src, 'commit', '-qm', 'one');
  assert.equal(dirtyOf(src), false);
  write(src, { 'a.txt': 'changed\n' });
  assert.equal(dirtyOf(src), true);
});

test('a blobless partial clone whose HEAD is whole is still cloned, reads clean, and its ignored deps entry is accepted', () => {
  const up = committed({ 'a.txt': 'one\n', '.gitignore': '/dep/\n' });
  write(up, { 'a.txt': 'two\n' });
  gitIn(up, 'commit', '-qam', 'two');
  gitIn(up, 'config', 'uploadpack.allowFilter', 'true');
  const src = join(BASE, `repo-${n++}`);
  gitIn(BASE, 'clone', '-q', '--filter=blob:none', `file://${up}`, src);
  write(src, { 'dep/x.js': 'x\n' });
  assert.match(gitIn(src, 'rev-list', '--objects', '--all', '--missing=print'), /^\?/m, 'an older blob was never fetched');
  assert.equal(dirtyOf(src), false);
  assert.deepEqual(checkDeps({ top: src, deps: ['dep'], root: ROOT }), ['dep']);
});
