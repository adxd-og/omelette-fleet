// 1.13.0 T5 (plan git show 376fc0a:docs/superpowers/plans/2026-11-24-1.13.0-neon-tester.md, T5; spec
// git show 376fc0a:docs/superpowers/specs/2026-11-23-neon-tester-design.md, «The tool» and «The boundary»):
// gemini_test's run directory — a HEAD clone of the work tree's top with the session's patch
// applied and committed under an isolated git, and a scratch home that links the Keychains only.
// Git only, every platform. HOME, XDG_CONFIG_HOME and TMPDIR point into one temp base for the
// whole file: no row reads the real home, and testRunsRoot() is this file's own.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { cloneDiff, removeRun } from '../core/clone.mjs';
import { locateBin } from '../core/unit.mjs';
import { checkDeps, copyDeps, discardRun, prepareTestRun, relocateVenv, testDiff, testRunsRoot } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'neon-test-')));
const HOME = join(BASE, 'home');
const OPERATOR = join(BASE, 'operator');
mkdirSync(HOME);
mkdirSync(join(OPERATOR, 'Library', 'Keychains'), { recursive: true });
const SAVED = Object.fromEntries(['HOME', 'XDG_CONFIG_HOME', 'TMPDIR', 'GIT_CONFIG_GLOBAL'].map((k) => [k, process.env[k]]));
process.env.HOME = HOME;
process.env.XDG_CONFIG_HOME = join(HOME, '.config');
process.env.TMPDIR = BASE;
delete process.env.GIT_CONFIG_GLOBAL;
after(() => {
  for (const [k, v] of Object.entries(SAVED)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  rmSync(BASE, { recursive: true, force: true });
});

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
/** git as the test runs it: no system config; the global one is <HOME>/.gitconfig, absent unless a row writes it. */
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', ...ID }, timeout: 5_000 }).toString();

// Each row's budget, ten times its time under a full `npm test` (2026-11-25): a run made (≤ 400 ms), a run made then
// refused (≤ 210 ms), a refusal before any run dir (≤ 100 ms).
const MADE = { timeout: 4_000 };
const UNDONE = { timeout: 2_000 };
const REFUSED = { timeout: 1_000 };

let n = 0;
/** A work tree with one commit of `files` (path → content; a `{ link }` value is a symlink). */
function workTree(files = {}) {
  const dir = join(BASE, `w${++n}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  for (const [p, c] of Object.entries({ 'README.md': 'one\n', ...files })) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p)); else writeFileSync(join(dir, p), c);
  }
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}
/** The work tree's change as the session writes it: `git add -N` of new files, `git diff HEAD`, to a file outside the tree. */
function patchOf(dir, newFiles = []) {
  if (newFiles.length) gitIn(dir, 'add', '-N', '--', ...newFiles);
  const p = join(BASE, `p${++n}.patch`);
  writeFileSync(p, gitIn(dir, 'diff', 'HEAD'));
  return p;
}
const shortHead = (dir) => gitIn(dir, 'rev-parse', '--short', 'HEAD').trim();
const runs = () => (existsSync(testRunsRoot()) ? readdirSync(testRunsRoot()).filter((e) => e.startsWith('run-')).sort() : []);
const open = (cwd, patch) => prepareTestRun({ cwd, patch, home: OPERATOR });

test('the patch is applied and committed: the clone holds the patched file, HEAD\'s author is omelette-fleet, and cloneDiff of the untouched clone is empty', MADE, () => {
  const work = workTree();
  const at = shortHead(work);
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    assert.equal(readFileSync(join(run.clone, 'README.md'), 'utf8'), 'two\n');
    assert.equal(gitIn(run.clone, 'log', '-1', '--format=%an <%ae>|%s').trim(), 'omelette-fleet <gemini-test@omelette.invalid>|gemini_test: the patch under test');
    assert.equal(gitIn(run.clone, 'rev-parse', '--short', 'HEAD~1').trim(), at, 'the patch commit sits on the work tree\'s HEAD');
    assert.equal(run.head, at, 'the run names the work tree\'s commit, not the patch commit');
    assert.equal(run.top, realpathSync(work));
    assert.deepEqual(Object.keys(run.ids).sort(), ['clone', 'home', 'tmp']);
    assert.equal(cloneDiff(run.clone, join(run.out, 'git')), '');
  } finally { removeRun(run.runDir); }
});

test('a patch with a new file (git add -N, git diff HEAD) applies', MADE, () => {
  const work = workTree();
  mkdirSync(join(work, 'src'));
  writeFileSync(join(work, 'src', 'new.mjs'), 'export const x = 1;\n');
  const run = open(work, patchOf(work, ['src/new.mjs']));
  try {
    assert.equal(readFileSync(join(run.clone, 'src', 'new.mjs'), 'utf8'), 'export const x = 1;\n');
    assert.match(gitIn(run.clone, 'ls-tree', '-r', '--name-only', 'HEAD'), /^src\/new\.mjs$/m, 'the new file is in the patch commit');
    assert.equal(cloneDiff(run.clone, join(run.out, 'git')), '');
  } finally { removeRun(run.runDir); }
});

test('a patch that does not apply is refused naming HEAD, and no run-* is left under testRunsRoot()', UNDONE, () => {
  const work = workTree();
  const p = join(BASE, `p${++n}.patch`);
  writeFileSync(p, 'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-not what HEAD holds\n+two\n');
  const before = runs();
  assert.throws(() => open(work, p), (e) => e.message === `gemini: the patch does not apply to HEAD ${shortHead(work)}: error: README.md: patch does not apply`);
  assert.deepEqual(runs(), before);
});

test('a patch that applies and changes nothing is refused naming HEAD, and no run-* is left', UNDONE, () => {
  const work = workTree();
  const p = join(BASE, `p${++n}.patch`);
  const hunk = (from, to) => `diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-${from}\n+${to}\n`;
  writeFileSync(p, hunk('one', 'two') + hunk('two', 'one'));
  const before = runs();
  assert.throws(() => open(work, p), (e) => e.message === `gemini: the patch changes nothing at HEAD ${shortHead(work)}`);
  assert.deepEqual(runs(), before);
});

test('an empty patch, a relative path and a missing file are refused before any run dir exists', REFUSED, () => {
  const work = workTree();
  const empty = join(BASE, `p${++n}.patch`);
  writeFileSync(empty, '');
  const big = join(BASE, `p${++n}.patch`);
  writeFileSync(big, '');
  truncateSync(big, 16 * 1024 * 1024 + 1);
  const real = join(BASE, `p${++n}.patch`);
  writeFileSync(real, 'diff --git a/x b/x\n');
  const linked = join(BASE, `p${++n}.patch`);
  symlinkSync(real, linked);
  const before = runs();
  const notFile = (got) => (e) => e.message === `gemini: "patch" must be an absolute path to a regular file (got ${JSON.stringify(got)})`;
  assert.throws(() => open(work, empty), (e) => e.message === `gemini: the patch ${empty} is empty`);
  assert.throws(() => open(work, 'rel.patch'), notFile('rel.patch'));
  const missing = join(BASE, 'missing.patch');
  assert.throws(() => open(work, missing), notFile(missing));
  assert.throws(() => open(work, linked), notFile(linked), 'a symlink is not followed');
  assert.throws(() => open(work, BASE), notFile(BASE), 'a directory');
  assert.throws(() => open(work, big), (e) => e.message === `gemini: the patch ${big} is larger than 16 MB`);
  assert.deepEqual(runs(), before);
});

test('a patch that writes through a committed symlink is refused', UNDONE, () => {
  const work = workTree({ 'sub/a.txt': 'a\n', link: { link: 'sub' } });
  const p = join(BASE, `p${++n}.patch`);
  writeFileSync(p, 'diff --git a/link/new.txt b/link/new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/link/new.txt\n@@ -0,0 +1 @@\n+new\n');
  const before = runs();
  assert.throws(() => open(work, p), (e) => e.message === `gemini: the patch does not apply to HEAD ${shortHead(work)}: error: affected file 'link/new.txt' is beyond a symbolic link`);
  assert.deepEqual(runs(), before);
});

test('a mode-only patch commits', MADE, () => {
  const work = workTree({ 'run.sh': '#!/bin/sh\n' });
  chmodSync(join(work, 'run.sh'), 0o755);
  const run = open(work, patchOf(work));
  try {
    assert.match(gitIn(run.clone, 'ls-tree', 'HEAD', 'run.sh'), /^100755 blob /);
    assert.equal(statSync(join(run.clone, 'run.sh')).mode & 0o111, 0o111);
  } finally { removeRun(run.runDir); }
});

test('cwd below the top is refused, naming the top', REFUSED, () => {
  const work = workTree({ 'sub/a.txt': 'a\n' });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const p = patchOf(work);
  const before = runs();
  const below = join(work, 'sub');
  assert.throws(() => open(below, p), (e) => e.message === `gemini: ${below} is not the top of its git work tree (${realpathSync(work)}) — gemini_test clones the top; pass it as cwd`);
  // No work tree at all: the same refusal, git's own words in place of the top, before core's repro wording.
  const plain = join(BASE, `plain${++n}`);
  mkdirSync(plain);
  assert.throws(() => open(plain, p), (e) => e.message.startsWith(`gemini: ${plain} is not the top of its git work tree (`) && e.message.endsWith(') — gemini_test clones the top; pass it as cwd'));
  assert.deepEqual(runs(), before);
});

test('the scratch home holds Library/Keychains linked to <home>/Library/Keychains and nothing else', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    assert.equal(run.home, join(run.runDir, 'home'));
    assert.deepEqual(readdirSync(run.home), ['Library']);
    assert.equal(lstatSync(join(run.home, 'Library')).mode & 0o777, 0o700);
    assert.deepEqual(readdirSync(join(run.home, 'Library')), ['Keychains']);
    const link = join(run.home, 'Library', 'Keychains');
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(readlinkSync(link), join(OPERATOR, 'Library', 'Keychains'));
  } finally { removeRun(run.runDir); }
});

test('a work tree hook does not run', MADE, () => {
  const work = workTree();
  const marker = join(BASE, `hook-ran-${++n}`);
  writeFileSync(join(work, '.git', 'hooks', 'post-commit'), `#!/bin/sh\necho ran > '${marker}'\n`, { mode: 0o755 });
  // The operator's global config points every repository's hooks at the work tree's: git would run them in the clone.
  writeFileSync(join(HOME, '.gitconfig'), `[core]\n\thooksPath = ${join(work, '.git', 'hooks')}\n`);
  try {
    const control = workTree();
    gitIn(control, 'commit', '-q', '--allow-empty', '-m', 'control');
    assert.ok(existsSync(marker), 'the control commit ran the hook: the global hooksPath is live');
    rmSync(marker);
    writeFileSync(join(work, 'README.md'), 'two\n');
    const run = open(work, patchOf(work));
    try {
      assert.equal(gitIn(run.clone, 'log', '-1', '--format=%s').trim(), 'gemini_test: the patch under test');
      assert.equal(existsSync(marker), false);
    } finally { removeRun(run.runDir); }
  } finally { rmSync(join(HOME, '.gitconfig'), { force: true }); }
});

// 1.13.0 T6: `deps` — checked before any run dir exists, copied by `cp -c` into the clone, left out of the diff, a
// venv's console scripts relocated. The refusals run everywhere; the copy rows need macOS's `cp -c`.
const DARWIN = process.platform === 'darwin';
// Budgets as above: checkDeps alone runs git a few times (≤ 270 ms under a full `npm test`), a copy row makes a run (≤ 500 ms).
const CHECKED = { timeout: 2_000 };
const COPIED = { ...MADE, skip: !DARWIN };

/** `tree` written under `dir` after its commit: path → content, or `{ link }` for a symlink. */
function writeTree(dir, tree) {
  for (const [p, c] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p)); else writeFileSync(join(dir, p), c);
  }
  return dir;
}
const check = (top, deps, devOf) => checkDeps({ top, deps, root: testRunsRoot(), ...(devOf ? { devOf } : {}) });
const refusal = (entry, tail) => (e) => e.message === `gemini: deps entry ${JSON.stringify(entry)} ${tail}`;
/** A run of `work` with a one-line patch, its deps checked and copied. */
function runWithDeps(work, deps) {
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  copyDeps(run, check(work, deps));
  return run;
}

test('checkDeps refuses an entry that is no relative path inside the work tree', CHECKED, () => {
  const work = workTree();
  for (const entry of ['.', './', '../x', 'a/../b', '/abs', '', 'a\nb', 5]) {
    assert.throws(() => check(work, [entry]), refusal(entry, 'must be a relative path inside the work tree'));
  }
});

test('checkDeps refuses an entry that is or holds .git or .omelette', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'vendored/\nstate/\n' }), { 'vendored/.git/HEAD': 'ref\n', 'state/.omelette/x': 'x\n' });
  for (const entry of ['.git', 'a/.git/x', '.omelette', 'vendored', 'state']) {
    assert.throws(() => check(work, [entry]), refusal(entry, 'is or holds .git or .omelette'));
  }
});

test("checkDeps refuses an entry at or under an agent's config directory, in the volume's own spelling: its copy would bring back what left the clone", CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': '.agents/\n_agent/\nnode_modules/\n' }), {
    '.agents/plugins/p/hooks.json': '{}\n', '_agent/hooks.json': '{}\n', 'node_modules/.agents/hooks.json': '{}\n',
  });
  const folds = existsSync(join(work, '.AGENTS'));
  for (const entry of ['.agents', './.agents/plugins', '_agent', ...(folds ? ['.AGENTS'] : [])]) {
    assert.throws(() => check(work, [entry]), refusal(entry, "is or lies under an agent's config directory (.gemini, .agents, .agent, _agents, _agent, .antigravity) — an agent run there would take it for its own setup"));
  }
  assert.deepEqual(check(work, ['node_modules']), ['node_modules']);
});

test('checkDeps refuses a symlink or a file: not a directory, a link not followed', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\nlnk\nnotes.txt\n' }), { 'node_modules/m/i.js': '1\n', lnk: { link: 'node_modules' }, 'notes.txt': 'n\n' });
  for (const entry of ['lnk', 'notes.txt', 'missing']) {
    assert.throws(() => check(work, [entry]), refusal(entry, 'is not a directory (a symlink is not followed)'));
  }
});

test('checkDeps refuses an entry under a symlinked parent: it resolves outside the work tree', CHECKED, () => {
  const outside = join(BASE, `outside${++n}`);
  mkdirSync(join(outside, 'deps'), { recursive: true });
  const work = writeTree(workTree({ '.gitignore': 'ext/\n' }), { ext: { link: outside } });
  assert.throws(() => check(work, ['ext/deps']), refusal('ext/deps', 'resolves outside the work tree'));
});

test('checkDeps refuses an ignored dir that holds tracked files', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'vendor/\n' }), { 'vendor/keep.js': 'k\n' });
  gitIn(work, 'add', '-f', 'vendor/keep.js');
  gitIn(work, 'commit', '-qm', 'vendor');
  assert.throws(() => check(work, ['vendor']), refusal('vendor', 'holds tracked files — only a directory git ignores whole is copied'));
});

test('checkDeps refuses an untracked dir git does not ignore', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'scratch/a.js': 'a\n' });
  assert.throws(() => check(work, ['scratch']), refusal('scratch', 'is not ignored by git — only a directory git ignores whole is copied'));
});

test('checkDeps refuses overlapping entries', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'a/\nnode_modules/\n' }), { 'a/b/x.js': 'x\n', 'node_modules/m/i.js': '1\n' });
  assert.throws(() => check(work, ['a', 'a/b']), (e) => e.message === 'gemini: deps entries "a" and "a/b" overlap');
  assert.throws(() => check(work, ['node_modules', 'node_modules/']), (e) => e.message === 'gemini: deps entries "node_modules" and "node_modules" overlap');
});

test('checkDeps refuses an entry on another volume than the runs root', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'node_modules/m/i.js': '1\n' });
  const devOf = (p) => (p === join(work, 'node_modules') ? 2 : 1);
  assert.throws(() => check(work, ['node_modules'], devOf), refusal('node_modules', `is on another volume than ${testRunsRoot()} — a copy-on-write clone (cp -c) is not possible; gemini_test copies dependencies within one volume only`));
});

test('checkDeps accepts "node_modules/" as node_modules, in the order given', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n.venv/\n' }), { 'node_modules/m/i.js': '1\n', '.venv/pyvenv.cfg': 'home = /usr/bin\n' });
  assert.deepEqual(check(work, ['node_modules/', '.venv']), ['node_modules', '.venv']);
});

test('a dep ignored only by the global excludes file is accepted', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'globaldeps/x.js': 'x\n' });
  assert.throws(() => check(work, ['globaldeps']), refusal('globaldeps', 'is not ignored by git — only a directory git ignores whole is copied'));
  const excludes = join(BASE, `global-ignore-${++n}`);
  writeFileSync(excludes, 'globaldeps/\n');
  writeFileSync(join(HOME, '.gitconfig'), `[core]\n\texcludesFile = ${excludes}\n`);
  try {
    assert.deepEqual(check(work, ['globaldeps']), ['globaldeps']);
  } finally { rmSync(join(HOME, '.gitconfig'), { force: true }); }
});

test('the copy is in the clone, the work tree\'s own copy unchanged after a write into the clone\'s, and cloneDiff names nothing under it', COPIED, () => {
  // Ignored by the work tree's own info/exclude, which the clone does not have: only the run's exclude keeps it out of the diff.
  const work = writeTree(workTree(), { 'node_modules/pkg/index.js': 'module.exports = 1;\n' });
  writeFileSync(join(work, '.git', 'info', 'exclude'), 'node_modules/\n');
  const run = runWithDeps(work, ['node_modules']);
  try {
    const copied = join(run.clone, 'node_modules', 'pkg', 'index.js');
    assert.equal(readFileSync(copied, 'utf8'), 'module.exports = 1;\n');
    writeFileSync(copied, 'module.exports = 2;\n');
    writeFileSync(join(run.clone, 'node_modules', 'pkg', 'new.js'), 'new\n');
    assert.equal(readFileSync(join(work, 'node_modules', 'pkg', 'index.js'), 'utf8'), 'module.exports = 1;\n');
    writeFileSync(join(run.clone, 'x.test.mjs'), 'test\n');
    const diff = cloneDiff(run.clone, join(run.out, 'git'));
    assert.match(diff, /^\+\+\+ b\/x\.test\.mjs$/m);
    assert.doesNotMatch(diff, /node_modules/);
  } finally { removeRun(run.runDir); }
});

test('a symlink inside the dep is copied as a link', COPIED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'node_modules/pkg/cli.js': 'cli\n', 'node_modules/.bin/tool': { link: '../pkg/cli.js' } });
  const run = runWithDeps(work, ['node_modules']);
  try {
    const link = join(run.clone, 'node_modules', '.bin', 'tool');
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(readlinkSync(link), '../pkg/cli.js');
  } finally { removeRun(run.runDir); }
});

test('a venv\'s console script is relocated and its interpreter link kept', COPIED, () => {
  const work = workTree({ '.gitignore': '.venv/\n' });
  const src = join(work, '.venv');
  const shebang = `#!${src}/bin/python\n`;
  writeTree(work, {
    '.venv/pyvenv.cfg': 'home = /usr/bin\n',
    '.venv/bin/python': { link: '/usr/bin/true' },
    '.venv/bin/tool': `${shebang}print(1)\n`,
    // A link to a script carrying the shebang, out of the copy: rewritten through, it would change the work tree's.
    '.venv/bin/tool-link': { link: join(src, 'bin', 'tool') },
    '.venv/bin/big': `${shebang}${'#'.repeat(64 * 1024)}\n`,
  });
  chmodSync(join(src, 'bin', 'tool'), 0o755);
  const run = runWithDeps(work, ['.venv']);
  try {
    const copy = join(run.clone, '.venv');
    assert.equal(readFileSync(join(copy, 'bin', 'tool'), 'utf8'), `#!${copy}/bin/python\nprint(1)\n`);
    assert.equal(statSync(join(copy, 'bin', 'tool')).mode & 0o777, 0o755);
    assert.equal(readFileSync(join(src, 'bin', 'tool'), 'utf8'), `${shebang}print(1)\n`, 'the work tree\'s script is unchanged');
    assert.ok(lstatSync(join(copy, 'bin', 'python')).isSymbolicLink());
    assert.equal(readlinkSync(join(copy, 'bin', 'python')), '/usr/bin/true');
    assert.equal(readlinkSync(join(copy, 'bin', 'tool-link')), join(src, 'bin', 'tool'));
    assert.ok(readFileSync(join(copy, 'bin', 'big'), 'utf8').startsWith(shebang), 'a file over 64 KB is left as it is');
    // The count: one script of the four entries under bin.
    const again = join(BASE, `venv-copy-${++n}`);
    cpSync(src, again, { recursive: true });
    assert.equal(relocateVenv(again, src), 1);
  } finally { removeRun(run.runDir); }
});

// cannot-start, Task 5 (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, C): pip's /bin/sh form of a
// console script, which it writes when the interpreter's path holds a space (or passes 512 bytes on macOS), is
// relocated too, and each script is written in the form the copy's path needs. relocateVenv over a hand-made bin:
// no git, no run, every platform.
const VENV_ROW = { timeout: 2_000 };
/** pip's /bin/sh form (distlib): the interpreter's path double-quoted when it holds a space, nothing escaped. */
const shForm = (exe, args = '') => `#!/bin/sh\n'''exec' ${exe.includes(' ') ? `"${exe}"` : exe}${args} "$0" "$@"\n' '''\n`;
const BODY = 'import sys\nfrom pip._internal.cli.main import main\nsys.exit(main())\n';
/** A venv's bin under `dir`: name → content, each 0755. */
function fakeVenv(dir, scripts) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  for (const [name, text] of Object.entries(scripts)) {
    writeFileSync(join(dir, 'bin', name), text);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  return dir;
}
/** A directory under BASE whose path is exactly `len` bytes (ASCII components of at most 201). */
function pathOfLength(len) {
  let p = join(BASE, `len-${++n}`);
  assert.ok(len - p.length >= 2, `BASE leaves room for ${len}`);
  while (len - p.length > 202) p = join(p, 'd'.repeat(200));
  p = join(p, 'e'.repeat(len - p.length - 1));
  mkdirSync(p, { recursive: true });
  assert.equal(Buffer.byteLength(p), len);
  return p;
}
/** python3 to read a rewritten script: on PATH, and not macOS's /usr/bin/python3 shim with no developer tools behind it. */
const PYTHON = (() => {
  const p = locateBin('python3');
  if (!p) return null;
  if (p === '/usr/bin/python3' && process.platform === 'darwin' && spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 5_000 }).status !== 0) return null;
  return p;
})();
// Every character sh reads inside double quotes, Python's own quote in runs of one to three, a command substitution,
// a parameter expansion and an ANSI-C quote.
const ODD = 'sp $HOME "q" `b` \\z \' \'\' \'\'\' $(echo Y) ${PATH} $\'x\'';

test('a /bin/sh script whose source path holds a space becomes the plain #! line when the copy\'s path holds no blank (a non-ASCII letter is none); its mode kept', VENV_ROW, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  // à is C3 A0 in UTF-8: read as latin1, A0 is a no-break space, which is not a blank here.
  const copy = fakeVenv(join(BASE, `venv-copy-à-${n}`, '.venv'), { pip: `${shForm(`${src}/bin/python3.15`)}${BODY}` });
  assert.equal(relocateVenv(copy, src), 1);
  assert.equal(readFileSync(join(copy, 'bin', 'pip'), 'utf8'), `#!${copy}/bin/python3.15\n${BODY}`);
  assert.equal(statSync(join(copy, 'bin', 'pip')).mode & 0o777, 0o755);
});

test('a script whose source path holds no space becomes the /bin/sh form, the copy\'s path double-quoted, when that path holds one: from the plain line and from the unquoted /bin/sh form, arguments and body kept', VENV_ROW, () => {
  const src = join(BASE, `venv-src-${++n}`, '.venv');
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), {
    pytest: `#!${src}/bin/python -E\n${BODY}`,
    pip: `${shForm(`${src}/bin/python3.15`)}${BODY}`,
  });
  assert.equal(relocateVenv(copy, src), 2);
  assert.equal(readFileSync(join(copy, 'bin', 'pytest'), 'utf8'), `#!/bin/sh\n'''exec' "${copy}/bin/python" "-E" "$0" "$@"\n' '''\n${BODY}`);
  assert.equal(readFileSync(join(copy, 'bin', 'pip'), 'utf8'), `#!/bin/sh\n'''exec' "${copy}/bin/python3.15" "$0" "$@"\n' '''\n${BODY}`);
});

test('a copy path holding $, ", a backtick, \\ and \' stays inert: the rewritten script execs exactly the copy\'s interpreter, and Python reads it under -W error', { timeout: 10_000 }, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  const copy = fakeVenv(join(BASE, `inert-${n}`, ODD), { pip: `${shForm(`${src}/bin/python3.15`)}${BODY}` });
  // The copy's "interpreter": a script that says what it was run as, so the exec needs no Python.
  writeFileSync(join(copy, 'bin', 'python3.15'), '#!/bin/sh\nprintf \'ran:%s|%s\\n\' "$0" "$1"\n');
  chmodSync(join(copy, 'bin', 'python3.15'), 0o755);
  assert.equal(relocateVenv(copy, src), 1);
  const pip = join(copy, 'bin', 'pip');
  const r = spawnSync(pip, [], { encoding: 'utf8', timeout: 5_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `ran:${copy}/bin/python3.15|${pip}\n`);
  if (PYTHON) {
    const py = spawnSync(PYTHON, ['-W', 'error', '-c', 'import sys; compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")', pip], { encoding: 'utf8', timeout: 5_000 });
    assert.equal(py.status, 0, py.stderr);
  }
});

test('a script in neither form is left byte for byte, and none is counted', VENV_ROW, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  const scripts = {
    envpy: '#!/usr/bin/env python3\nprint(1)\n',
    shell: '#!/bin/sh\necho hi\n',
    other: `${shForm('/elsewhere/bin/python3')}${BODY}`,
    third: `#!/bin/sh\n'''exec' "${src}/bin/python3" "$0" "$@"\necho x\n`,
    tail: `#!/bin/sh\n'''exec' "${src}/bin/python3" "$0" "$@"; touch x\n' '''\n${BODY}`,
  };
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), scripts);
  assert.equal(relocateVenv(copy, src), 0);
  for (const [name, text] of Object.entries(scripts)) assert.equal(readFileSync(join(copy, 'bin', name), 'utf8'), text, name);
});

test('the plain line is written while it fits 512 bytes, the /bin/sh form past it (pip\'s bound on macOS)', VENV_ROW, () => {
  const src = join(BASE, `venv-src-${++n}`, '.venv');
  const script = `#!${src}/bin/python\nprint(1)\n`;
  // '#!' + the copy + '/bin/python' + '\n' is 512 bytes for a copy path of 498, 513 for 499.
  const fits = fakeVenv(pathOfLength(498), { tool: script });
  const over = fakeVenv(pathOfLength(499), { tool: script });
  assert.equal(relocateVenv(fits, src), 1);
  assert.equal(relocateVenv(over, src), 1);
  assert.equal(readFileSync(join(fits, 'bin', 'tool'), 'utf8'), `#!${fits}/bin/python\nprint(1)\n`);
  assert.equal(readFileSync(join(over, 'bin', 'tool'), 'utf8'), `#!/bin/sh\n'''exec' "${over}/bin/python" "$0" "$@"\n' '''\nprint(1)\n`);
});

test('a plain line\'s arguments stay data in the /bin/sh form', { timeout: 10_000 }, () => {
  const src = fakeVenv(join(BASE, `venv-src-${++n}`, '.venv'), {});
  const mark = join(BASE, `mark-${n}`);
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), { pip: `#!${src}/bin/python3 -E $(/usr/bin/touch ${mark}) *\n${BODY}` });
  // The interpreter prints its arguments: /bin/echo on macOS, which runs no script as an interpreter; elsewhere a
  // /bin/sh script — a multi-call /bin/echo (uutils on Ubuntu) refuses to run under another name.
  for (const p of [join(src, 'bin', 'python3'), join(copy, 'bin', 'python3')]) {
    if (process.platform === 'darwin') symlinkSync('/bin/echo', p);
    else { writeFileSync(p, '#!/bin/sh\nprintf \'%s\\n\' "$*"\n'); chmodSync(p, 0o755); }
  }
  assert.equal(relocateVenv(copy, src), 1);
  const pip = join(copy, 'bin', 'pip');
  assert.equal(readFileSync(pip, 'utf8').split('\n')[1], `'''exec' "${copy}/bin/python3" "-E" ""'$'"(/usr/bin/touch" "${mark})" "*" "$0" "$@"`);
  // cwd holds a file, so a * left to sh would glob to it.
  const r = spawnSync(pip, [], { encoding: 'utf8', timeout: 5_000, cwd: join(copy, 'bin') });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `-E $(/usr/bin/touch ${mark}) * ${pip}\n`);
  assert.equal(existsSync(mark), false);
});

test('each word with a character special to sh or Python reaches the interpreter as written, and Python reads the script under -W error', { timeout: 10_000 }, () => {
  const src = join(BASE, `venv-src-${++n}`, '.venv');
  const words = ['a"b', "c'd", 'e`f', 'g\\h', 'i$j', "k'''l", '~', ';', '&', '|', '>x'];
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), { pip: `#!${src}/bin/python3 ${words.join(' ')}\n${BODY}` });
  // The copy's "interpreter": a script that prints each argument it was given on its own line.
  writeFileSync(join(copy, 'bin', 'python3'), '#!/bin/sh\nprintf \'%s\\n\' "$@"\n');
  chmodSync(join(copy, 'bin', 'python3'), 0o755);
  assert.equal(relocateVenv(copy, src), 1);
  const pip = join(copy, 'bin', 'pip');
  const r = spawnSync('/bin/sh', [pip], { encoding: 'utf8', timeout: 5_000, cwd: join(copy, 'bin') });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${[...words, pip].join('\n')}\n`);
  if (PYTHON) {
    const py = spawnSync(PYTHON, ['-W', 'error', '-c', 'import sys; compile(open(sys.argv[1], "rb").read(), sys.argv[1], "exec")', pip], { encoding: 'utf8', timeout: 5_000 });
    assert.equal(py.status, 0, py.stderr);
  }
});

test('a /bin/sh source keeps its arguments as read when the copy is written in the /bin/sh form', VENV_ROW, () => {
  const src = join(BASE, `venv src ${++n}`, '.venv');
  const copy = fakeVenv(join(BASE, `venv copy ${n}`, '.venv'), { pip: `${shForm(`${src}/bin/python3`, ' -E -s')}${BODY}` });
  assert.equal(relocateVenv(copy, src), 1);
  assert.equal(readFileSync(join(copy, 'bin', 'pip'), 'utf8').split('\n')[1], `'''exec' "${copy}/bin/python3" -E -s "$0" "$@"`);
});

test('run.deps[0].chain names the copy\'s dev and ino, and each directory between the clone and it', COPIED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n', 'pkg/index.js': 'i\n' }), { 'pkg/lib/node_modules/m/i.js': '1\n' });
  const run = runWithDeps(work, ['pkg/lib/node_modules']);
  try {
    const copy = join(run.clone, 'pkg', 'lib', 'node_modules');
    assert.equal(run.deps.length, 1);
    assert.equal(run.deps[0].rel, 'pkg/lib/node_modules');
    assert.equal(run.deps[0].copy, copy);
    const paths = [join(run.clone, 'pkg'), join(run.clone, 'pkg', 'lib'), copy];
    assert.deepEqual(run.deps[0].chain, paths.map((p) => { const st = lstatSync(p); return { path: p, dev: st.dev, ino: st.ino }; }));
    assert.equal(lstatSync(join(run.clone, 'pkg', 'lib')).mode & 0o777, 0o755, 'the parent the clone lacked is made 0755');
  } finally { removeRun(run.runDir); }
});

// The fix round of T6: what the patch put at a copy's target or above it, a glob in an entry, the copies left out of
// the diff by the unit itself, a failed copy leaving no run, the venv log line.
/** A patch file adding `path` as a symlink to `target`, or (no target) as a one-line file. */
function addPatch(path, target) {
  const body = target === undefined
    ? `new file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+x\n`
    : `new file mode 120000\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+${target}\n\\ No newline at end of file\n`;
  const p = join(BASE, `p${++n}.patch`);
  writeFileSync(p, `diff --git a/${path} b/${path}\n${body}`);
  return p;
}
const EXISTS = 'cannot be copied: it already exists in the patched tree (HEAD plus the patch) — a dependency directory is one git ignores whole';
const notDir = (at) => `cannot be copied: ${JSON.stringify(at)} is not a directory in the patched tree (HEAD plus the patch)`;
/** A run dir gone whatever modes it holds: the rows' own cleanup, not the unit's. */
function scrub(dir) {
  if (!existsSync(dir)) return;
  execFileSync('/bin/chmod', ['-R', 'u+rwX', dir], { stdio: 'ignore', timeout: 5_000 });
  rmSync(dir, { recursive: true, force: true });
}

test('copyDeps refuses a link, a file and a directory the patch put at the target, and a link at its parent — and leaves no run', { ...COPIED, timeout: 8_000 }, () => {
  const cases = [
    { entry: 'node_modules', patch: (outside) => addPatch('node_modules', outside), tail: EXISTS },
    { entry: 'node_modules', patch: () => addPatch('node_modules'), tail: EXISTS },
    { entry: 'node_modules', patch: () => addPatch('node_modules/x.js'), tail: EXISTS },
    { entry: 'pkg/node_modules', patch: (outside) => addPatch('pkg', outside), tail: notDir('pkg') },
  ];
  for (const { entry, patch, tail } of cases) {
    const outside = join(BASE, `outside${++n}`);
    mkdirSync(outside);
    const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { [`${entry}/m/i.js`]: '1\n' });
    const before = runs();
    const run = open(work, patch(outside));
    try {
      assert.throws(() => copyDeps(run, check(work, [entry])), refusal(entry, tail), tail);
      assert.deepEqual(readdirSync(outside), [], 'nothing landed where the link points');
      assert.deepEqual(runs(), before, 'the run is removed');
    } finally { scrub(run.runDir); }
  }
});

// Budgets: ten times each row's time under a full `npm test` (2026-11-25) — the four refusals 1060 ms, the glob row
// 120 ms, the testDiff row 280 ms, the failed copy and discardRun 590 ms, the log row 200 ms.
test('checkDeps refuses a glob character', REFUSED, () => {
  const work = workTree();
  for (const entry of ['te*', 'a?', '[x]', 'a\\b']) {
    assert.throws(() => check(work, [entry]), refusal(entry, 'holds a glob character (* ? [ ] \\) — name the directory literally'));
  }
});

test('testDiff leaves the copies out whatever the clone\'s .gitignore says', { ...COPIED, timeout: 2_800 }, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'node_modules/pkg/index.js': 'i\n' });
  const run = runWithDeps(work, ['node_modules']);
  try {
    writeFileSync(join(run.clone, '.gitignore'), 'node_modules/\n!/node_modules/\n');
    mkdirSync(join(run.clone, 'test'));
    writeFileSync(join(run.clone, 'test', 'new.test.mjs'), 't\n');
    const diff = testDiff(run);
    assert.match(diff, /^\+\+\+ b\/test\/new\.test\.mjs$/m);
    assert.match(diff, /^\+\+\+ b\/\.gitignore$/m);
    assert.doesNotMatch(diff, /^diff --git a\/node_modules\//m);
  } finally { scrub(run.runDir); }
});

test('prepareTestRun\'s run has deps: []; a copy that fails after an earlier entry was copied leaves no run, read-only directories included', { ...COPIED, timeout: 5_500 }, () => {
  const outside = join(BASE, `outside${++n}`);
  mkdirSync(outside);
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'node_modules/ro/i.js': '1\n', 'pkg/node_modules/m/i.js': '1\n' });
  const ro = join(work, 'node_modules', 'ro');
  chmodSync(ro, 0o555);
  try {
    const before = runs();
    const run = open(work, addPatch('pkg', outside));
    try {
      assert.deepEqual(run.deps, []);
      assert.throws(() => copyDeps(run, check(work, ['node_modules', 'pkg/node_modules'])), refusal('pkg/node_modules', notDir('pkg')));
      assert.deepEqual(runs(), before, 'the run, the 0555 copy in it, is removed');
    } finally { scrub(run.runDir); }
    // discardRun alone: a 0555 directory holding a file under the clone, tmp and home.
    writeFileSync(join(work, 'README.md'), 'two\n');
    const held = open(work, patchOf(work));
    try {
      for (const d of [held.clone, held.tmp, held.home]) {
        mkdirSync(join(d, 'ro'));
        writeFileSync(join(d, 'ro', 'f'), 'f\n');
        chmodSync(join(d, 'ro'), 0o555);
      }
      assert.equal(discardRun(held), true);
      assert.equal(existsSync(held.runDir), false);
    } finally { scrub(held.runDir); }
  } finally { chmodSync(ro, 0o755); }
});

test('the log line says when a venv had no script relocated', { ...COPIED, timeout: 2_000 }, () => {
  const work = writeTree(workTree({ '.gitignore': '.venv/\n' }), { '.venv/pyvenv.cfg': 'home = /usr/bin\n', '.venv/bin/tool': '#!/elsewhere/.venv/bin/python\nprint(1)\n' });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    const lines = [];
    copyDeps(run, check(work, ['.venv']), { log: (l) => lines.push(l) });
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^gemini_test: deps entry "\.venv" copied \(cp -c\) in \d+\.\d s, a venv with no script relocated — its scripts may name another spelling of its path$/);
  } finally { scrub(run.runDir); }
});

test('copyDeps runs once per run: a second call is refused, and the run and its first copy stay', COPIED, () => {
  const work = writeTree(workTree(), { 'node_modules/i.js': 'i\n', 'pkg/node_modules/j.js': 'j\n' });
  writeFileSync(join(work, '.git', 'info', 'exclude'), 'node_modules/\n');
  const run = runWithDeps(work, ['node_modules']);
  try {
    assert.throws(() => copyDeps(run, ['pkg/node_modules']), (e) => e.message === 'gemini: copyDeps already ran for this run');
    assert.deepEqual(run.deps.map((d) => d.rel), ['node_modules']);
    assert.ok(existsSync(join(run.clone, 'node_modules', 'i.js')));
  } finally { discardRun(run); }
});

// 1.13.0 T8: the test program — a name on gemini.testPrograms or a path under a deps entry — and the toolchain the
// kernel re-allows under the home for it. Pure, every platform: fixtures are directories under this file's BASE.
import { renameSync as renameT8 } from 'node:fs';
import { nodeEnv as nodeEnvT8 } from '../core/seatbelt.mjs';
import { assertDeps, checkTestCommand, parsePrograms, resolveProgram, shebangOf, toolchainReach } from '../units/gemini/test-run.mjs';

const PURE = { timeout: 1_000 };
/** A fixture tree under a fresh dir of BASE: path → content (an executable file), or `{ link }` for a symlink. */
function fixture(tree) {
  const dir = join(BASE, `f${++n}`);
  mkdirSync(dir);
  for (const [p, c] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p));
    else { writeFileSync(join(dir, p), c); chmodSync(join(dir, p), 0o755); }
  }
  return dir;
}
/** A run as resolveProgram reads it: its dir, its clone and the clone's tree, and a work tree top of its own (`top`, a tree or empty). */
function fakeRun(tree = {}, top = {}) {
  const runDir = fixture(Object.fromEntries(Object.entries(tree).map(([p, c]) => [`clone/${p}`, c])));
  mkdirSync(join(runDir, 'clone'), { recursive: true });
  return { runDir, clone: join(runDir, 'clone'), top: fixture(top) };
}
const NOT_UNDER = (w) => (e) => e.message === `gemini: ${JSON.stringify(w)} is not under a deps entry — a program in the copy outside the dependencies is a file the model can write`;

test('a bare name not on testPrograms is refused naming the list and the set command', PURE, () => {
  assert.throws(() => resolveProgram({ word: 'bash', programs: ['node', 'npm'], deps: [], run: fakeRun() }),
    (e) => e.message === 'gemini: "bash" is not on gemini.testPrograms (node, npm) — name a program on it, add one with omelette-fleet set gemini.testPrograms=…, or name a path under a deps entry');
});

test('a bare name resolves through the absolute PATH entries only', PURE, () => {
  const dir = fixture({ 'rel/node': '#!/bin/sh\n', 'abs/node': '#!/bin/sh\n' });
  const saved = process.cwd();
  process.chdir(dir);
  try {
    const run = fakeRun();
    assert.equal(resolveProgram({ word: 'node', programs: ['node'], deps: [], run, env: { PATH: `rel:${join(dir, 'abs')}` } }), join(dir, 'abs', 'node'));
    assert.throws(() => resolveProgram({ word: 'node', programs: ['node'], deps: [], run, env: { PATH: 'rel' } }), (e) => e.message === 'gemini: "node" is not found in PATH');
  } finally { process.chdir(saved); }
});

test('paths not under a deps entry are refused', PURE, () => {
  const run = fakeRun({ 'run.sh': '#!/bin/sh\n', 'scripts/x': '#!/bin/sh\n', 'x': '#!/bin/sh\n', 'node_modules/.bin/y': '#!/bin/sh\n' });
  const resolve = (word) => resolveProgram({ word, programs: ['node'], deps: ['node_modules'], run });
  assert.throws(() => resolve('run.sh'), /^Error: gemini: "run\.sh" is not on gemini\.testPrograms \(node\)/, 'a name with no slash is a program name');
  for (const w of ['scripts/x', 'node_modules/../x', '/usr/bin/env', 'node_modules/', 'node_modules//']) assert.throws(() => resolve(w), NOT_UNDER(w), w);
  assert.equal(resolve('./node_modules/.bin/y'), join(run.clone, 'node_modules', '.bin', 'y'));
});

test('a deps link that lands in the copy outside its dep is refused', PURE, () => {
  const run = fakeRun({ 'evil.sh': '#!/bin/sh\n', 'node_modules/.bin/x': { link: '../../evil.sh' } });
  assert.throws(() => resolveProgram({ word: 'node_modules/.bin/x', programs: [], deps: ['node_modules'], run }),
    (e) => e.message === 'gemini: "node_modules/.bin/x" resolves into the copy outside its dependency directory');
  assert.throws(() => resolveProgram({ word: 'node_modules/.bin/none', programs: [], deps: ['node_modules'], run }),
    (e) => e.message === 'gemini: "node_modules/.bin/none" is not a file in the copy');
});

test('a deps link to a program outside the run is accepted', PURE, () => {
  const run = fakeRun({ '.venv/bin/python': { link: '/usr/bin/true' }, 'node_modules/.bin/v': { link: '../v/cli.js' }, 'node_modules/v/cli.js': '#!/bin/sh\n' });
  assert.equal(resolveProgram({ word: '.venv/bin/python', programs: [], deps: ['.venv', 'node_modules'], run }), join(run.clone, '.venv', 'bin', 'python'));
  assert.equal(resolveProgram({ word: 'node_modules/.bin/v', programs: [], deps: ['.venv', 'node_modules'], run }), join(run.clone, 'node_modules', '.bin', 'v'));
});

/** Every path in `hits` matches `re`, every path in `misses` does not. */
function covers(re, hits, misses) {
  const r = new RegExp(re);
  for (const p of hits) assert.ok(r.test(p), `${re} should match ${p}`);
  for (const p of misses) assert.ok(!r.test(p), `${re} should miss ${p}`);
}

test('reach: a system program adds nothing; an nvm-shaped prefix under the home adds bin, npm and corepack only; a uv-shaped prefix is re-allowed whole; a binary in ~/bin adds itself alone; the up chain covers each', PURE, () => {
  const home = fixture({
    '.nvm/versions/node/v20/bin/node': 'n', '.nvm/versions/node/v20/lib/node_modules/npm/bin/npm-cli.js': 'n',
    '.nvm/versions/node/v20/lib/node_modules/corepack/x.js': 'c', '.nvm/versions/node/v20/lib/node_modules/other/y.js': 'o',
    '.local/share/uv/python/cpython-3.12/bin/python3.12': 'p', '.local/share/uv/python/cpython-3.12/lib/python3.12/os.py': 'o',
    '.local/share/uv/other/z': 'z', 'bin/tool': 't', 'bin/other': 'o', '.ssh/id': 's',
  });
  const base = nodeEnvT8({ home, prefix: '/opt/fleet-node', binary: '/opt/fleet-node/bin/node' });
  const system = toolchainReach({ home, binaries: ['/bin/echo'], base });
  assert.deepEqual(system, { node: base.OMELETTE_REPRO_NODE, up: base.OMELETTE_REPRO_NODEUP });
  const nvm = join(home, '.nvm/versions/node/v20');
  const uv = join(home, '.local/share/uv/python/cpython-3.12');
  const reach = toolchainReach({ home, binaries: ['/bin/echo', join(nvm, 'bin/node'), join(uv, 'bin/python3.12'), join(home, 'bin/tool')], base });
  covers(reach.node,
    ['/opt/fleet-node/bin/node', join(nvm, 'bin/node'), join(nvm, 'lib/node_modules/npm/bin/npm-cli.js'), join(nvm, 'lib/node_modules/corepack/x.js'),
      uv, join(uv, 'lib/python3.12/os.py'), join(home, 'bin/tool')],
    [home, join(nvm, 'lib/node_modules/other/y.js'), join(nvm, 'lib'), join(home, '.local/share/uv/other/z'), join(home, 'bin/other'), join(home, 'bin'), join(home, '.ssh/id'), `${join(home, 'bin/tool')}x`]);
  covers(reach.up,
    [home, join(home, '.nvm'), join(nvm, 'lib'), join(nvm, 'lib/node_modules'), join(home, '.local'), join(home, '.local/share/uv/python'), join(home, 'bin')],
    [join(home, '.ssh'), join(home, '.local/share/uv/other'), join(home, '.local/share/uv/python/cpython-3.12/lib'), `${home}/`, '/opt']);
});

test('reach: a prefix that is a direct child of the home is re-allowed through its bin and lib only, and a binary outside a bin directory there alone', PURE, () => {
  const home = fixture({ '.cargo/bin/rg': 'r', '.cargo/lib/x': 'l', '.cargo/credentials.toml': 's', '.cargo/registry/y': 'y', '.ssh/tool': 't', '.ssh/id': 's' });
  const base = nodeEnvT8({ home, prefix: '/opt/fleet-node', binary: '/opt/fleet-node/bin/node' });
  const reach = toolchainReach({ home, binaries: [join(home, '.cargo/bin/rg'), join(home, '.ssh/tool')], base });
  covers(reach.node, [join(home, '.cargo/bin'), join(home, '.cargo/bin/rg'), join(home, '.cargo/lib'), join(home, '.cargo/lib/x'), join(home, '.ssh/tool')],
    [join(home, '.cargo'), join(home, '.cargo/credentials.toml'), join(home, '.cargo/registry'), join(home, '.cargo/registry/y'), join(home, '.ssh/id'), join(home, '.ssh')]);
  covers(reach.up, [home, join(home, '.cargo'), join(home, '.ssh')], [join(home, '.cargo/bin'), join(home, '.ssh/id')]);
});

test('shebangOf follows /usr/bin/env one level', PURE, () => {
  const dir = fixture({
    'bin/node': '#!/usr/bin/env other\n', 'env.js': '#!/usr/bin/env node\n', 'envs.js': '#!/usr/bin/env -S node --flag\n',
    'sh.sh': '#!/bin/sh -e\n', 'none.txt': 'no shebang\n', 'lost.js': '#!/usr/bin/env missing\n',
  });
  const env = { PATH: join(dir, 'bin') };
  assert.equal(shebangOf(join(dir, 'env.js'), { env }), join(dir, 'bin', 'node'), 'the interpreter is located, its own shebang not followed');
  assert.equal(shebangOf(join(dir, 'envs.js'), { env }), join(dir, 'bin', 'node'));
  assert.equal(shebangOf(join(dir, 'sh.sh'), { env }), '/bin/sh');
  assert.equal(shebangOf(join(dir, 'none.txt'), { env }), null);
  assert.equal(shebangOf(join(dir, 'lost.js'), { env }), null);
});

test('parsePrograms refuses a path and a space', PURE, () => {
  assert.deepEqual(parsePrograms(' node , npm,,python3 '), ['node', 'npm', 'python3']);
  assert.throws(() => parsePrograms('node,/usr/bin/x'), (e) => e.message === 'gemini: gemini.testPrograms holds "/usr/bin/x", not a program name');
  assert.throws(() => parsePrograms('node,my prog'), (e) => e.message === 'gemini: gemini.testPrograms holds "my prog", not a program name');
});

test('checkTestCommand refuses [], a string, 65 words and a newline', PURE, () => {
  const refused = (e) => e.message === 'gemini: "testCommand" must be an argv array of 1 to 64 strings with no control characters';
  for (const bad of [[], 'node --test', Array(65).fill('x'), ['node', 'a\nb'], ['node', ''], ['node', 7], ['x'.repeat(4097)]]) assert.throws(() => checkTestCommand(bad), refused, JSON.stringify(bad).slice(0, 40));
  assert.deepEqual(checkTestCommand(['node', '--test', 'x'.repeat(4096)]), ['node', '--test', 'x'.repeat(4096)]);
  assert.equal(checkTestCommand(Array(64).fill('x')).length, 64);
});

test('assertDeps catches an ancestor renamed and recreated', PURE, () => {
  const clone = fixture({ 'packages/a/node_modules/i.js': 'i' });
  const parts = ['packages', 'a', 'node_modules'];
  const chain = parts.map((_, i) => { const path = join(clone, ...parts.slice(0, i + 1)); const st = lstatSync(path); return { path, dev: st.dev, ino: st.ino }; });
  const run = { deps: [{ rel: 'packages/a/node_modules', copy: join(clone, 'packages/a/node_modules'), chain }] };
  assertDeps(run);
  renameT8(join(clone, 'packages'), join(clone, 'packages.old'));
  mkdirSync(join(clone, 'packages/a/node_modules'), { recursive: true });
  assert.throws(() => assertDeps(run), (e) => e.message === 'gemini: a dependency directory of the copy was replaced during the run — the test command is not run');
  rmSync(join(clone, 'packages'), { recursive: true });
  symlinkSync(join(clone, 'packages.old'), join(clone, 'packages'));
  assert.throws(() => assertDeps(run), /was replaced during the run/, 'a link to the original is not the directory');
});

// The session's ruling on T8 (2026-11-25): the test command's PATH gets the directories its program needs.
import { programDirs, programNeeds, testPath as testPathT8 } from '../units/gemini/test-run.mjs';

test('programDirs: a bare name found through a link gives the resolved directory it was found in and its interpreter\'s directory; a deps path gives only its interpreter\'s', PURE, () => {
  const dir = fixture({
    'real/v1/bin/node': '#!/bin/sh\n', 'real/v1/lib/npm/bin/npm-cli.js': '#!/usr/bin/env node\n', 'real/v1/bin/npm': { link: '../lib/npm/bin/npm-cli.js' },
    'link': { link: 'real' }, 'other/bin/tool': '#!/bin/sh\n',
  });
  const env = { PATH: join(dir, 'link', 'v1', 'bin') };
  const npm = resolveProgram({ word: 'npm', programs: ['npm'], deps: [], run: fakeRun(), env });
  assert.equal(npm, join(dir, 'real/v1/lib/npm/bin/npm-cli.js'));
  assert.deepEqual(programDirs({ word: 'npm', program: npm, env }), [join(dir, 'real/v1/bin')], 'resolved, not the link spelling');
  assert.deepEqual(programNeeds({ word: 'npm', program: npm, env }), { dirs: [join(dir, 'real/v1/bin')], interpreter: join(dir, 'real/v1/bin/node') });
  // A bare name whose script runs /bin/sh: the directory it was found in, and nothing for /bin.
  const tool = resolveProgram({ word: 'tool', programs: ['tool'], deps: [], run: fakeRun(), env: { PATH: join(dir, 'other/bin') } });
  assert.deepEqual(programDirs({ word: 'tool', program: tool, env: { PATH: join(dir, 'other/bin') } }), [dirname(realpathSync('/bin/sh'))]);
  const run = fakeRun({ 'node_modules/x/cli.js': '#!/usr/bin/env node\n', 'node_modules/.bin/x': { link: '../x/cli.js' }, 'node_modules/.bin/y': '#!/bin/sh\n' });
  const x = resolveProgram({ word: 'node_modules/.bin/x', programs: [], deps: ['node_modules'], run });
  assert.deepEqual(programDirs({ word: 'node_modules/.bin/x', program: x, env }), [join(dir, 'real/v1/bin')]);
  assert.deepEqual(programNeeds({ word: 'node_modules/.bin/x', program: x, env: { PATH: '/nowhere' } }), { dirs: [], interpreter: null });
});

test('testPath takes extra directories right after the program\'s, even under the home', PURE, () => {
  const root = realpathSync(mkdtempSync(join(BASE, 'path-')));
  const home = join(root, 'home');
  for (const d of ['home/.nvm/bin', 'home/x/bin', 'sys/a']) mkdirSync(join(root, d), { recursive: true });
  const program = join(home, '.nvm/lib/npm/bin/npm-cli.js');
  assert.equal(testPathT8({ program, home, extra: [join(home, '.nvm/bin'), join(root, 'sys/a')], inherited: `${join(home, 'x/bin')}:${join(root, 'sys/a')}:/bin` }),
    [join(home, '.nvm/lib/npm/bin'), join(home, '.nvm/bin'), join(root, 'sys/a'), '/bin', '/usr/bin'].join(':'));
});

// The fix round after T7–T8's tester (2026-11-25): holes and C1 controls in the command, a program in the work tree.
test('checkTestCommand refuses a hole and a C1 control, and returns a copy', PURE, () => {
  const refused = (e) => e.message === 'gemini: "testCommand" must be an argv array of 1 to 64 strings with no control characters';
  for (const bad of [new Array(2), ['node', , 'x'], ['node', '\u009b31m'], ['node', '\u0085']]) assert.throws(() => checkTestCommand(bad), refused, JSON.stringify(bad));
  const argv = ['node', '--test', ' é'];
  const got = checkTestCommand(argv);
  assert.deepEqual(got, argv);
  assert.notEqual(got, argv, 'a copy, not the argument');
});

test('resolveProgram refuses a bare name that resolves into the work tree', PURE, () => {
  const run = fakeRun({}, { 'node_modules/.bin/node': '#!/bin/sh\n' });
  const real = join(run.top, 'node_modules', '.bin', 'node');
  const message = `gemini: "node" resolves into the work tree (${JSON.stringify(real)}) — the test command cannot read the work tree; name a program outside it, or a path under a deps entry`;
  const env = { PATH: `${join(run.top, 'node_modules', '.bin')}:/usr/bin:/bin` };
  assert.throws(() => resolveProgram({ word: 'node', programs: ['node'], deps: [], run, env }), (e) => e.message === message);
  // The top spelled through a link: compared resolved.
  const link = join(BASE, `top-link-${++n}`);
  symlinkSync(run.top, link);
  assert.throws(() => resolveProgram({ word: 'node', programs: ['node'], deps: [], run: { ...run, top: link }, env }), (e) => e.message === message);
});

test('resolveProgram refuses a deps path whose link resolves into the work tree', PURE, () => {
  const run = fakeRun({}, { 'tools/x.sh': '#!/bin/sh\n' });
  mkdirSync(join(run.clone, 'node_modules', '.bin'), { recursive: true });
  const real = realpathSync(join(run.top, 'tools', 'x.sh'));
  symlinkSync(real, join(run.clone, 'node_modules', '.bin', 'x'));
  const message = `gemini: "node_modules/.bin/x" resolves into the work tree (${JSON.stringify(real)}) — the test command cannot read the work tree; name a program outside it, or a path under a deps entry`;
  assert.throws(() => resolveProgram({ word: 'node_modules/.bin/x', programs: [], deps: ['node_modules'], run }), (e) => e.message === message);
});

// The second fix round after the T9/T10 tester (2026-11-25): the notice's names come from the unit's own listing, which
// honours no ignore rule (a model-written .gitignore can ignore itself) and matches the base name in lower case.
import { testGuards } from '../units/gemini/test-run.mjs';

test('testGuards names an ignore file that ignores itself, an attributes file in another letter case, a changed tracked one, and nothing under a dependency copy', { ...COPIED, timeout: 5_000 }, () => {
  const work = writeTree(workTree({ 'pkg/.gitattributes': '*.bin binary\n' }), { 'node_modules/pkg/index.js': 'i\n', 'node_modules/pkg/.gitignore': '*\n' });
  writeFileSync(join(work, '.git', 'info', 'exclude'), 'node_modules/\n');
  const run = runWithDeps(work, ['node_modules']);
  try {
    // Whether this volume reads another letter case as the same file: the attributes file's part asserts only there.
    const caseless = existsSync(join(run.clone, 'README.MD'));
    writeFileSync(join(run.clone, '.gitignore'), '*\n');
    writeFileSync(join(run.clone, 'a.test.mjs'), 'ok\n');
    writeFileSync(join(run.clone, 'pkg', '.gitattributes'), '* -diff\n');
    if (caseless) writeFileSync(join(run.clone, '.GITATTRIBUTES'), '* -diff\n');
    assert.deepEqual(testGuards(run), [...(caseless ? ['.GITATTRIBUTES'] : []), '.gitignore', 'pkg/.gitattributes']);
  } finally { discardRun(run); }
});

// The release-review fix round (2026-11-25): what the run left that git ignores is named (testIgnored); an untracked
// guard under a directory a committed, unchanged rule ignores is no guard; .git or .omelette at any depth of a deps
// entry is refused; a link in the copy into the run's own directory is found before each agy round (findRunLink).
import { WALK_MAX, findRunLink, testChangedPaths, testIgnored } from '../units/gemini/test-run.mjs';

test('testIgnored names what the project\'s committed rules ignore, a whole directory as one entry, and never a dependency copy; a guard under a committed ignored directory is none, one under the model\'s own rule stays', { ...COPIED, timeout: 5_000 }, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n.env\n.pytest_cache/\n' }), { 'node_modules/pkg/index.js': 'i\n', 'node_modules/pkg/.gitignore': '*\n' });
  const run = runWithDeps(work, ['node_modules']);
  try {
    writeTree(run.clone, {
      'test/a.test.mjs': 'ok\n', 'test/node_modules/dep/index.js': 'module.exports = "shadow";\n', '.env': 'SECRET=1\n',
      '.pytest_cache/.gitignore': '*\n', '.pytest_cache/v/x': 'x\n', 'x/.gitignore': '*\n', 'x/a': 'a\n',
    });
    assert.deepEqual(testIgnored(run), ['.env', '.pytest_cache/', 'test/node_modules/', 'x/']);
    assert.deepEqual(testGuards(run), ['x/.gitignore']);
    assert.deepEqual(testChangedPaths(run), ['test/a.test.mjs']);
    const diff = testDiff(run);
    for (const p of ['.env', 'test/node_modules', 'node_modules/pkg']) assert.equal(diff.includes(p), false, p);
  } finally { discardRun(run); }
});

test('testIgnored lists an ignored directory that holds a dependency copy by what else it holds', { ...COPIED, timeout: 5_000 }, () => {
  const work = writeTree(workTree({ '.gitignore': 'vendor/\n' }), { 'vendor/node_modules/pkg/index.js': 'i\n' });
  const run = runWithDeps(work, ['vendor/node_modules']);
  try {
    assert.deepEqual(testIgnored(run), []);
    writeTree(run.clone, { 'vendor/planted.js': 'p\n', 'vendor/lib/a.js': 'a\n' });
    assert.deepEqual(testIgnored(run).sort(), ['vendor/lib/', 'vendor/planted.js']);
  } finally { discardRun(run); }
});

test('a guard under a directory the model\'s changed .gitignore ignores stays a guard', MADE, () => {
  const work = workTree({ '.gitignore': 'build/\n' });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    writeTree(run.clone, { '.gitignore': 'build/\ny/\n', 'y/.gitignore': '*\n', 'build/.gitattributes': '* -diff\n' });
    // The committed build/ rule decides build/, but its source is the .gitignore the model changed: no rule of HEAD's.
    assert.deepEqual(testGuards(run), ['.gitignore', 'build/.gitattributes', 'y/.gitignore']);
    assert.deepEqual(testIgnored(run), ['build/', 'y/']);
  } finally { discardRun(run); }
});

test('checkDeps refuses .git or .omelette at any depth, a link of that name included, and a tree past its walk bound', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': '.venv/\nvendor/\nclean/\nbig/\n' }), {
    '.venv/src/pkg/.git/HEAD': 'ref\n', 'vendor/a/.GIT': { link: '../x' }, 'clean/a/b/c.js': 'c\n', 'big/a': '1\n', 'big/b': '2\n', 'big/c/d': '3\n',
  });
  assert.throws(() => check(work, ['.venv']), refusal('.venv', 'holds .git or .omelette at ".venv/src/pkg/.git"'));
  assert.throws(() => check(work, ['vendor']), refusal('vendor', 'holds .git or .omelette at "vendor/a/.GIT"'));
  assert.deepEqual(check(work, ['clean']), ['clean']);
  assert.equal(WALK_MAX, 1_000_000);
  assert.throws(() => checkDeps({ top: work, deps: ['big'], root: testRunsRoot(), walkMax: 3 }), refusal('big', 'holds more than 3 entries — gemini_test walks at most that many looking for .git or .omelette'));
  assert.deepEqual(checkDeps({ top: work, deps: ['big'], root: testRunsRoot(), walkMax: 4 }), ['big']);
});

test('findRunLink finds a link into the run\'s directory outside the copy, resolving or dangling, and leaves the rest alone', { ...COPIED, timeout: 5_000 }, () => {
  // A dependency copy's usual links: one into the copy (node_modules/.bin), one to an interpreter outside the run (a venv's bin/python).
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), {
    'node_modules/pkg/bin.js': 'b\n', 'node_modules/.bin/tool': { link: '../pkg/bin.js' }, 'node_modules/.venv/bin/python': { link: '/usr/bin/python3' },
  });
  const run = runWithDeps(work, ['node_modules']);
  try {
    // A link that stays in the copy, or leads outside the run, is no finding — in a dependency copy as anywhere.
    writeTree(run.clone, { inside: { link: 'README.md' }, 'a/up': { link: '../README.md' }, sys: { link: '/usr/bin' }, 'a/gone': { link: 'nowhere' } });
    assert.deepEqual(findRunLink(run), {});
    writeTree(run.clone, { 'a/b/cfg': { link: '../../../home/.gemini/antigravity-cli' } });
    assert.deepEqual(findRunLink(run), { link: 'a/b/cfg', kind: 'run' }, 'dangling: resolved by its text');
    rmSync(join(run.clone, 'a', 'b', 'cfg'));
    writeTree(run.clone, { 'a/o': { link: join(run.runDir, 'out') } });
    assert.deepEqual(findRunLink(run), { link: 'a/o', kind: 'run' }, 'resolving: by its real path');
    rmSync(join(run.clone, 'a', 'o'));
    // A directory a test shut stops the walk: findRunLink changes no mode itself.
    writeTree(run.clone, { 'shut/t': { link: '../../tmp' } });
    chmodSync(join(run.clone, 'shut'), 0);
    assert.deepEqual(findRunLink(run), { unreadable: 'shut' });
    assert.equal(lstatSync(join(run.clone, 'shut')).mode & 0o777, 0);
    chmodSync(join(run.clone, 'shut'), 0o755);
    assert.deepEqual(findRunLink(run), { link: 'shut/t', kind: 'run' });
    assert.deepEqual(findRunLink(run, { max: 2 }), { tooMany: true });
  } finally { discardRun(run); }
});

// Fix round two (2026-11-25): a link's target is where the kernel lands a create through it, a target holding the run
// directory counts, and nothing in the copy is skipped.
test('findRunLink resolves a link as the kernel does: a `..` after a link of the copy goes to that link\'s real parent, dangling or not', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    // sub -> a/b/c: from it four `..` reach the run dir; read as text, sub/../../../../ leaves the run. .gemini does not exist yet.
    writeTree(run.clone, { 'a/b/c/x': 'x\n', sub: { link: 'a/b/c' }, lnk: { link: 'sub/../../../../home/.gemini/settings.json' } });
    assert.deepEqual(findRunLink(run), { link: 'lnk', kind: 'run' });
    rmSync(join(run.clone, 'lnk'));
    // deep -> d/e: from it two `..` return to the copy's root; read as text, they leave it.
    writeTree(run.clone, { 'd/e/x': 'x\n', deep: { link: 'd/e' }, back: { link: 'deep/../../README.md' }, 'back-gone': { link: 'deep/../../missing/new.txt' } });
    assert.deepEqual(findRunLink(run), {});
    // A `..` after a missing component: the kernel fails there, and the link is a finding.
    writeTree(run.clone, { past: { link: 'missing/../README.md' } });
    assert.deepEqual(findRunLink(run), { link: 'past', kind: 'unplaced' });
    rmSync(join(run.clone, 'past'));
    // On a volume that ignores letter case, the run dir spelled in capitals is the run dir.
    if (existsSync(join(run.clone, 'readme.md'))) {
      writeTree(run.clone, { caps: { link: `../../${run.runDir.split('/').pop().toUpperCase()}/home/x` } });
      assert.deepEqual(findRunLink(run), { link: 'caps', kind: 'run' });
    }
  } finally { discardRun(run); }
});

test('findRunLink finds a link to the run directory\'s ancestors — the runs root, the temp root, / — and not one to a sibling of the run or to /usr/share', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  const sibling = join(dirname(run.runDir), 'run-sibling');
  mkdirSync(sibling);
  try {
    writeTree(run.clone, { sib: { link: sibling }, share: { link: '/usr/share' }, 'sib-new': { link: join(sibling, 'new') } });
    assert.deepEqual(findRunLink(run), {});
    for (const target of [dirname(run.runDir), tmpdir(), '/', `${dirname(run.runDir)}/`]) {
      writeTree(run.clone, { 'z/up': { link: target } });
      assert.deepEqual(findRunLink(run), { link: 'z/up', kind: 'ancestor' }, target);
      rmSync(join(run.clone, 'z', 'up'));
    }
  } finally { discardRun(run); rmSync(sibling, { recursive: true, force: true }); }
});

// The session's probe on round two: the comparison goes by identity (dev:ino), not by the path's spelling.
test('findRunLink compares identities: an existing file in home/ is found; an ancestor with a missing tail, and the copy spelled absolutely, are not', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    mkdirSync(join(run.home, '.gemini'));
    writeFileSync(join(run.home, '.gemini', 'settings.json'), '{}\n');
    writeTree(run.clone, { 'src/x': 'x\n', 'n/m/abs': { link: join(run.runDir, 'clone', 'src') }, 'n/m/npm': { link: '../../../../../usr/local/lib/node_modules/x' } });
    // n/m/npm: up through the copy, the run and the runs root to the temp root, then usr/ does not exist there.
    writeTree(run.clone, { 'n/m/tmpnew': { link: join(tmpdir(), `nope-${process.pid}`, 'y') } });
    // An existing file in an ancestor of the run: the walk ends on it, a name below the ancestor — no finding.
    writeFileSync(join(tmpdir(), `file-${process.pid}`), 'f\n');
    writeTree(run.clone, { 'n/m/tmpfile': { link: join(tmpdir(), `file-${process.pid}`) } });
    assert.deepEqual(findRunLink(run), {});
    writeTree(run.clone, { file: { link: join(run.runDir, 'home', '.gemini', 'settings.json') } });
    assert.deepEqual(findRunLink(run), { link: 'file', kind: 'run' });
  } finally { discardRun(run); }
});

test('findRunLink sees the run through the Data volume\'s own spelling: /System/Volumes/Data<run>/home and /System/Volumes/Data itself are found', MADE, (t) => {
  const DATA = '/System/Volumes/Data';
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    const real = realpathSync.native(run.runDir);
    const id = (p) => { const s = statSync(p, { bigint: true }); return `${s.dev}:${s.ino}`; };
    let same = false;
    try { same = id(DATA + real) === id(real); } catch { /* no Data volume */ }
    if (!same) { t.skip('no Data volume spelling of the run directory'); return; }
    writeTree(run.clone, { 'src/x': 'x\n', in: { link: `${DATA}${real}/clone/src` }, nope: { link: `${DATA}/nope-${process.pid}/y` } });
    assert.deepEqual(findRunLink(run), {});
    for (const target of [`${DATA}${real}/home`, DATA]) {
      writeTree(run.clone, { x: { link: target } });
      assert.deepEqual(findRunLink(run), { link: 'x', kind: target === DATA ? 'ancestor' : 'run' }, target);
      rmSync(join(run.clone, 'x'));
    }
  } finally { discardRun(run); }
});

// RC2 of the fix round's re-check: volfs names a directory by device and inode, and no component under /.vol can be looked up.
test('findRunLink finds a link into /.vol: the scratch home named by device and inode, with or without a tail', MADE, (t) => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    const s = statSync(run.home, { bigint: true });
    const vol = `/.vol/${s.dev}/${s.ino}`;
    let reaches = false;
    try { reaches = statSync(vol, { bigint: true }).ino === s.ino; } catch { /* no volfs */ }
    if (!reaches) { t.skip('no volfs spelling of the scratch home'); return; }
    for (const target of [vol, `${vol}/.gemini/settings.json`]) {
      writeTree(run.clone, { x: { link: target } });
      assert.deepEqual(findRunLink(run), { link: 'x', kind: 'vol' }, target);
      rmSync(join(run.clone, 'x'));
    }
  } finally { discardRun(run); }
});

test('findRunLink walks the copy\'s .git and every dependency copy, and a chain of more than 40 links is a finding', { ...COPIED, timeout: 5_000 }, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'node_modules/pkg/index.js': 'i\n' });
  const run = runWithDeps(work, ['node_modules']);
  try {
    assert.deepEqual(findRunLink(run), {});
    for (const at of ['.git/planted', 'node_modules/pkg/planted']) {
      writeTree(run.clone, { [at]: { link: join(run.runDir, 'home', '.gemini') } });
      assert.deepEqual(findRunLink(run), { link: at, kind: 'run' });
      rmSync(join(run.clone, at));
    }
    // c01 -> c02 -> … -> c40 -> README.md is 40 links: no finding. c00 in front of it makes 41.
    const name = (i) => `c${String(i).padStart(2, '0')}`;
    for (let i = 1; i <= 40; i++) writeTree(run.clone, { [`chain/${name(i)}`]: { link: i === 40 ? '../README.md' : name(i + 1) } });
    assert.deepEqual(findRunLink(run), {});
    writeTree(run.clone, { 'chain/c00': { link: 'c01' } });
    assert.deepEqual(findRunLink(run), { link: 'chain/c00', kind: 'unplaced' });
    rmSync(join(run.clone, 'chain'), { recursive: true });
    writeTree(run.clone, { 'loop/a': { link: 'b' }, 'loop/b': { link: 'a' } });
    assert.equal(/^loop\/[ab]$/.test(findRunLink(run).link), true);
  } finally { discardRun(run); }
});

// honest-runs B: gemini_test's clone is logged under its own name.
test('the clone gemini_test makes is logged under gemini_test\'s name, never repro\'s', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const logs = [];
  const run = prepareTestRun({ cwd: work, patch: patchOf(work), home: OPERATOR, log: (l) => logs.push(l) });
  try {
    assert.ok(logs.some((l) => l.startsWith(`gemini_test clone of ${realpathSync(work)} at `)), logs.join('\n'));
    assert.equal(logs.some((l) => /\brepro\b/.test(l)), false, logs.join('\n'));
  } finally { removeRun(run.runDir); }
});

// honest-runs A: gemini_test's four diff steps hand their deadline to every git call.
test('testDiff, testChangedPaths, testGuards and testIgnored hand their deadline on: one already passed starts no git', MADE, () => {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    const past = Date.now() - 1;
    for (const f of [testDiff, testChangedPaths, testGuards, testIgnored]) {
      assert.throws(() => f(run, { deadline: past }), (e) => !!e && e.code === 'ETIMEDOUT', f.name);
    }
    assert.equal(testDiff(run, { deadline: Date.now() + 60_000 }), testDiff(run));
  } finally { removeRun(run.runDir); }
});

// honest-runs B: a dependency reached through a link that stays in the work tree is named for what it is.
test('checkDeps refuses an entry under a symlinked parent that stays inside the work tree: it is reached through a link', CHECKED, () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\nnm\n' }), { 'node_modules/m/i.js': '1\n', nm: { link: 'node_modules' } });
  assert.throws(() => check(work, ['nm/m']), refusal('nm/m', 'is reached through a link — name the directory itself'));
});

// orphans F: the deps check's check-ignore keeps the operator's global config (his core.excludesFile) but takes no GIT_*
// of the server's environment — an excludes file named only there ignores nothing.
test("the deps check is not steered by the server's GIT_CONFIG_*: an excludes file named only there ignores nothing", CHECKED, () => {
  const work = writeTree(workTree(), { 'node_modules/m/i.js': '1\n' });
  const excludes = join(BASE, `excludes-${++n}`);
  writeFileSync(excludes, 'node_modules/\n');
  const vars = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.excludesFile', GIT_CONFIG_VALUE_0: excludes };
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    assert.throws(() => check(work, ['node_modules']), refusal('node_modules', 'is not ignored by git — only a directory git ignores whole is copied'));
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

/** `fn` run with node:child_process's `name` replaced by a recorder that hands every call to the real one: the calls. */
async function recording(name, fn) {
  const real = childProcess[name];
  const calls = [];
  childProcess[name] = function (bin, args, opts) { calls.push({ bin, args, env: opts && opts.env }); return real.apply(this, arguments); };
  syncBuiltinESMExports();
  try { await fn(); } finally { childProcess[name] = real; syncBuiltinESMExports(); }
  return calls;
}

// orphans F: gemini_test's own helpers outside both profiles get PATH only — the cp of a dependency, discardRun's chmod.
test("copyDeps' cp and discardRun's chmod run with PATH=/usr/bin:/bin and nothing else of the server's environment", { ...COPIED, timeout: 6_000 }, async () => {
  const work = writeTree(workTree({ '.gitignore': 'node_modules/\n' }), { 'node_modules/m/i.js': '1\n' });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  const calls = await recording('execFileSync', () => {
    copyDeps(run, check(work, ['node_modules']));
    for (const d of [run.clone, run.tmp, run.home]) {
      mkdirSync(join(d, 'ro'));
      writeFileSync(join(d, 'ro', 'f'), 'f\n');
      chmodSync(join(d, 'ro'), 0o555);
    }
    assert.equal(discardRun(run), true);
  });
  const envOf = (bin) => calls.filter((c) => c.bin === bin).map((c) => c.env);
  assert.deepEqual(envOf('/bin/cp'), [{ PATH: '/usr/bin:/bin' }]);
  assert.deepEqual(envOf('/bin/chmod'), [{ PATH: '/usr/bin:/bin' }]);
});

// Debt U2: the removal comes after the patch is committed, so what the patch adds is covered and what it removes was
// there to remove. agy 1.6.2 runs these files unasked from the top of its git tree (measured 2026-12-23).
test('links under a config name and the files agy runs unasked, committed or added by the patch, are out of the copy; a patch that removes one applies; no diff, name or guard shows any', MADE, () => {
  const work = workTree({
    'skills/a.md': 'a\n', 'hooks.json': 'top\n', '.agents/old': { link: '../skills' }, '.agents/.gitattributes': { link: '../skills/a.md' }, '.agents/rules.md': 'rules\n',
    '.agents/hooks.json': '{}\n', '.agents/deep/hooks.json': 'not where agy looks\n', '.agent/mcp_config.json': '{}\n', '_agents/plugins/p/plugin.json': '{}\n',
    '_agents/plugins/p/l': { link: '../../../skills' }, '.gemini/hooks.json': 'agy runs none here\n',
  });
  rmSync(join(work, '.agents', 'old'));
  mkdirSync(join(work, '_agent'));
  writeFileSync(join(work, '_agent', 'hooks.json'), '{}\n');
  symlinkSync('skills', join(work, '.antigravity'));
  const run = open(work, patchOf(work, ['.antigravity', '_agent/hooks.json']));
  try {
    assert.deepEqual(run.links, ['.agents/.gitattributes', '.antigravity']);
    assert.deepEqual(run.agentFiles, ['.agent/mcp_config.json', '.agents/hooks.json', '_agent/hooks.json', '_agents/plugins']);
    assert.deepEqual(readdirSync(join(run.clone, '.agents')).sort(), ['deep', 'rules.md']);
    for (const p of ['.antigravity', ...run.agentFiles]) assert.equal(lstatSync(join(run.clone, p), { throwIfNoEntry: false }), undefined, p);
    for (const p of ['hooks.json', '.agents/deep/hooks.json', '.gemini/hooks.json', 'skills/a.md']) assert.equal(existsSync(join(run.clone, p)), true, p);
    assert.equal(testDiff(run), '');
    assert.deepEqual(testChangedPaths(run), []);
    assert.deepEqual(testGuards(run), []);
  } finally { removeRun(run.runDir); }
});

test('a hook file spelled in another case is out of the copy too, where the volume reads it as agy\'s', { ...MADE, skip: !existsSync(BASE.toUpperCase()) }, () => {
  const work = workTree({ '.AGENTS/Hooks.JSON': '{}\n', '_Agent/PLUGINS/p/hooks.json': '{}\n' });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const run = open(work, patchOf(work));
  try {
    assert.deepEqual(run.agentFiles, ['.AGENTS/Hooks.JSON', '_Agent/PLUGINS']);
    assert.equal(existsSync(join(run.clone, '.agents', 'hooks.json')) || existsSync(join(run.clone, '_agent', 'plugins')), false);
    assert.equal(testDiff(run), '');
  } finally { removeRun(run.runDir); }
});
