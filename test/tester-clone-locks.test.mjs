// prepareClone must write nothing into the operator's work tree (docs/SECURITY.md: "It never writes into a project on its own"),
// `.git/` included, and `dirty` keeps its meaning with the flag in place.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '../core/clone.mjs';

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const GENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: GENV, timeout: 5_000 }).toString();
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-locks-')));
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'tester-locks-runs-')));
after(() => { rmSync(BASE, { recursive: true, force: true }); rmSync(ROOT, { recursive: true, force: true }); });
let n = 0;
function committed() {
  const dir = join(BASE, `repo-${n++}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  // The setup commit must not start git's detached maintenance: its
  // objects/maintenance.lock comes and goes on its own and is not prepareClone's.
  gitIn(dir, 'config', 'maintenance.auto', 'false');
  gitIn(dir, 'config', 'gc.auto', '0');
  writeFileSync(join(dir, 'README.md'), 'one\n');
  writeFileSync(join(dir, 'b.txt'), 'b\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}
const open = (cwd) => core.prepareClone({ cwd, unit: 'gemini', tool: 'gemini_test', root: ROOT });

/** Every entry under `dir` (the work tree with its .git): path -> type, size, mtime and content hash. */
function snapshot(dir, rel = '', out = {}) {
  for (const name of readdirSync(join(dir, rel)).sort()) {
    const p = rel ? `${rel}/${name}` : name;
    const st = lstatSync(join(dir, p));
    if (st.isDirectory()) { out[p] = 'dir'; snapshot(dir, p, out); }
    else if (st.isSymbolicLink()) out[p] = `link ${readlinkSync(join(dir, p))}`;
    else out[p] = `${st.size} ${st.mtimeMs} ${createHash('sha1').update(readFileSync(join(dir, p))).digest('hex')}`;
  }
  return out;
}

// Each state a work tree can be in when a unit clones it; whichever way `dirty` comes out, nothing may be written.
const states = {
  'clean': { dirty: false, make: () => {} },
  'a tracked file whose mtime alone changed': { dirty: false, make: (d) => { const t = new Date(Date.now() + 60_000); utimesSync(join(d, 'b.txt'), t, t); } },
  'a tracked file whose content changed': { dirty: true, make: (d) => writeFileSync(join(d, 'b.txt'), 'changed\n') },
  'a staged change': { dirty: true, make: (d) => { writeFileSync(join(d, 'README.md'), 'staged\n'); gitIn(d, 'add', 'README.md'); } },
  'an untracked file': { dirty: true, make: (d) => writeFileSync(join(d, 'new.txt'), 'new\n') },
  'a staged change plus a stale stat': { dirty: true, make: (d) => {
    const t = new Date(Date.now() + 60_000); utimesSync(join(d, 'b.txt'), t, t);
    writeFileSync(join(d, 'README.md'), 'staged\n'); gitIn(d, 'add', 'README.md');
  } },
};

for (const [name, { dirty, make }] of Object.entries(states)) {
  test(`${name}: dirty is ${dirty}, and the work tree and its .git are left exactly as they were`, () => {
    const dir = committed();
    make(dir);
    const before = snapshot(dir);
    const run = open(dir);
    assert.equal(run.dirty, dirty);
    assert.deepEqual(snapshot(dir), before);
    rmSync(run.runDir, { recursive: true, force: true });
  });
}
