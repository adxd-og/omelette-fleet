/**
 * omelette-fleet :: test/tester-debt-MOD2.test.mjs
 * Debt mod 4: a snapshot that differs is moved aside only once its successor is
 * there to take its place. A re-make whose extraction fails leaves it where it
 * stands; one whose last step fails says where the old one went; one whose old
 * snapshot is taken away meanwhile goes on.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { ensureSnapshot } from '../scripts/eval-run.mjs';

const tmp = (p) => mkdtempSync(join(tmpdir(), p));

// The git the runner starts must read no configuration of the operator's.
process.env.HOME = tmp('mod2-home-');
process.env.XDG_CONFIG_HOME = join(process.env.HOME, 'no-config');

function git(cwd, args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', timeout: 5000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

/** A snapshot of a one-file repository that differs from it, and a call that makes it again with these stubs first on its PATH (`$SNAP` is the snapshot's path, `/usr/bin/tar "$@"` and `"$GIT" "$@"` the real ones). */
function differing(stubs) {
  const repo = tmp('mod2-repo-');
  git(repo, ['init', '-q']);
  writeFileSync(join(repo, 'a.js'), 'export const a = 1;\n');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'one']);
  const commit = git(repo, ['rev-parse', 'HEAD']);
  const parent = tmp('mod2-snap-');
  const path = join(parent, 'snap');
  ensureSnapshot({ repo, commit, path });
  writeFileSync(join(path, 'notes.txt'), 'a reviewer\'s note');
  const bin = tmp('mod2-bin-');
  const real = spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8', timeout: 5000 }).stdout.trim();
  for (const [name, stub] of Object.entries(stubs)) writeFileSync(join(bin, name), `#!/bin/sh\nSNAP='${path}'\nGIT='${real}'\n${stub}\n`, { mode: 0o755 });
  const again = () => {
    const before = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${before}`;
    try { return ensureSnapshot({ repo, commit, path }); } finally { process.env.PATH = before; }
  };
  return { parent, path, again };
}
const STUB = { skip: process.platform === 'win32' && 'a shell stub' };

test('a re-make whose extraction fails leaves the snapshot that differs at its path, with nothing beside it', STUB, () => {
  const { parent, path, again } = differing({ tar: 'echo no-space-left >&2; exit 2' });
  const { ino } = statSync(path);
  assert.throws(again, /tar could not extract the snapshot: no-space-left/);
  assert.deepEqual(readdirSync(parent), ['snap']);
  assert.equal(statSync(path).ino, ino);
  assert.equal(readFileSync(join(path, 'notes.txt'), 'utf8'), 'a reviewer\'s note');
});

test('a snapshot taken away during the extraction is made all the same', STUB, () => {
  const { parent, path, again } = differing({ tar: 'mv "$SNAP" "$SNAP.gone"; exec /usr/bin/tar "$@"' });
  assert.equal(again(), path);
  assert.deepEqual(readdirSync(path), ['a.js']);
  assert.deepEqual(readdirSync(parent).sort(), ['snap', 'snap.gone']);
});

test('a last step that fails says where the old snapshot went', STUB, () => {
  // The new one is gone, by the git that looks at it last, when it is to take the path.
  const { parent, path, again } = differing({ git: '"$GIT" "$@"; code=$?; case "$PWD" in *.tmp-*) rm -rf "$PWD";; esac; exit $code' });
  assert.throws(again, (e) => {
    const at = / — the snapshot that was there is at (.+)$/.exec(e.message)?.[1];
    return Boolean(at) && readFileSync(join(at, 'notes.txt'), 'utf8') === 'a reviewer\'s note';
  });
  assert.ok(!existsSync(path), parent);
});
