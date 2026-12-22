/**
 * omelette-fleet :: test/tester-debt-S5.test.mjs
 * Debt S5: a commit's snapshot is compared with its commit, "every path and content".
 * The trees the implementer's rows do not hold: a link to a directory, a submodule,
 * a file standing where the snapshot belongs, a SHA-256 repository.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureSnapshot } from '../scripts/eval-run.mjs';

const tmp = (p) => mkdtempSync(join(tmpdir(), p));

// The git the runner starts must read no configuration of the operator's.
process.env.HOME = tmp('s5-home-');
process.env.XDG_CONFIG_HOME = join(process.env.HOME, 'no-config');

const MODULE = new URL('../scripts/eval-run.mjs', import.meta.url).href;

function git(cwd, args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', timeout: 5000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

/** A repository whose one commit holds what `fill` puts there. */
function repoWith(fill, init = []) {
  const repo = tmp('s5-repo-');
  git(repo, ['init', '-q', ...init]);
  writeFileSync(join(repo, 'a.js'), 'export const a = 1;\n');
  git(repo, ['add', '.']);
  fill?.(repo);
  git(repo, ['commit', '-q', '-m', 'one']);
  return { repo, commit: git(repo, ['rev-parse', 'HEAD']) };
}

const snapPath = () => join(tmp('s5-snap-'), 'snap');

/**
 * Make the snapshot, look at it again, then pass it as the operator's own, in a
 * child of this node: a walk that never ends is killed, not waited for.
 */
function lookTwice({ repo, commit }) {
  const path = snapPath();
  const code = `
    import { statSync } from 'node:fs';
    import { ensureSnapshot } from ${JSON.stringify(MODULE)};
    const at = ${JSON.stringify({ repo, commit, path })};
    ensureSnapshot(at);
    const made = statSync(at.path).ino;
    ensureSnapshot(at);
    const reused = statSync(at.path).ino === made;
    let refused = null;
    try { ensureSnapshot({ ...at, given: true }); } catch (e) { refused = e.message; }
    console.log(JSON.stringify({ reused, refused }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 5000 });
  assert.equal(r.signal, null, `node ${process.version}: the snapshot was not read within 5 s`);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('a commit holding a link to a directory: its own snapshot is reused, and accepted as a --snapshot', () => {
  const at = repoWith((repo) => {
    mkdirSync(join(repo, 'real'));
    writeFileSync(join(repo, 'real', 'f'), 'f\n');
    symlinkSync('real', join(repo, 'alias'));
    git(repo, ['add', '.']);
  });
  assert.deepEqual(lookTwice(at), { reused: true, refused: null }, `node ${process.version}`);
});

test('a commit holding links to their own parent directory: the second look at its snapshot ends', () => {
  const at = repoWith((repo) => {
    mkdirSync(join(repo, 'one'));
    mkdirSync(join(repo, 'two'));
    symlinkSync('..', join(repo, 'one', 'up'));
    symlinkSync('..', join(repo, 'two', 'up'));
    git(repo, ['add', '.']);
  });
  assert.deepEqual(lookTwice(at), { reused: true, refused: null }, `node ${process.version}`);
});

test('a submodule is an empty directory of the snapshot: reused so, and made again when a file or a link stands there', () => {
  const at = repoWith((repo) => git(repo, ['update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},deps/sub`]));
  const path = snapPath();
  ensureSnapshot({ ...at, path });
  const sub = join(path, 'deps', 'sub');
  const first = statSync(path).ino;
  ensureSnapshot({ ...at, path });
  assert.equal(statSync(path).ino, first, 'reused');
  for (const stand of [() => writeFileSync(sub, ''), () => symlinkSync('..', sub)]) {
    rmdirSync(sub);
    stand();
    assert.throws(() => ensureSnapshot({ ...at, path, given: true }), /differs from commit[^]*deps\/sub/);
    ensureSnapshot({ ...at, path });
    assert.equal(statSync(sub).isDirectory(), true);
  }
});

test('a file where the snapshot belongs, on the path with no history guard (Gemini): made again by default, refused and left when given', () => {
  const at = { ...repoWith(), guard: false };
  const path = snapPath();
  writeFileSync(path, 'mine');
  assert.throws(() => ensureSnapshot({ ...at, path, given: true }), /--snapshot[^]*differs from commit/);
  assert.equal(readFileSync(path, 'utf8'), 'mine');
  ensureSnapshot({ ...at, path });
  assert.equal(readFileSync(join(path, 'a.js'), 'utf8'), 'export const a = 1;\n');
});

test('a SHA-256 repository: its snapshot is reused, and a changed file is still found', () => {
  const at = repoWith(undefined, ['--object-format=sha256']);
  assert.equal(at.commit.length, 64);
  const short = { repo: at.repo, commit: at.commit.slice(0, 12), path: snapPath() };
  ensureSnapshot(short);
  const first = statSync(short.path).ino;
  ensureSnapshot({ ...short, given: true });
  assert.equal(statSync(short.path).ino, first);
  rmSync(join(short.path, 'a.js'));
  writeFileSync(join(short.path, 'a.js'), 'export const a = 2;\n');
  assert.throws(() => ensureSnapshot({ ...short, given: true }), /differs from commit[^]*a\.js/);
});
