// orphans F (task 9), tester's rows: what the existing rows leave open — the strip's shape (a prefix, not a list; the
// two set names win over the server's own), and the unit's own diff form steered by names other than GIT_CONFIG_COUNT.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '../core/clone.mjs';
import { BILLING_ENV } from '../core/spawn.mjs';
import { checkDeps, discardRun, prepareTestRun } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-t9-')));
const SAVED_TMP = process.env.TMPDIR;
process.env.TMPDIR = BASE;
after(() => { if (SAVED_TMP === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMP; rmSync(BASE, { recursive: true, force: true }); });
let n = 0;

/** Runs `fn` with `vars` in process.env (undefined deletes), restoring every name after. */
function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

// Audit 3, task H: the base is the allowlist now (gitBaseEnv, once withoutGitVars), so GIT, git_x, XGIT_DIR and GITHUB_TOKEN
// go as every name off the allowlist does; the GIT_ prefix still takes a name an OMELETTE_ENV_PASSTHROUGH pattern admits.
test('gitBaseEnv keeps the allowlist and strips by the GIT_ prefix — a name a passthrough pattern admits goes, GIT and git_x named there stay — and takes every billing name', () => {
  const billing = Object.fromEntries(BILLING_ENV.map((k) => [k, 'secret']));
  const env = {
    ...billing, GIT_FUTURE_KNOB_9: '1', GIT_: 'bare', GIT: 'no', git_x: 'lower', GITHUB_TOKEN: 'tok', XGIT_DIR: 'x', PATH: '/usr/bin', LANG: 'C',
    OMELETTE_ENV_PASSTHROUGH: 'GIT_*,GIT,git_x,OPENAI_API_KEY,MISTRAL_API_KEY',
  };
  const out = core.gitBaseEnv(env);
  assert.deepEqual(Object.keys(out).sort(), ['GIT', 'LANG', 'PATH', 'git_x']);
  assert.deepEqual(env.GIT_FUTURE_KNOB_9, '1', 'the input is not changed');
});

test("the server's own GIT_CONFIG_NOSYSTEM, GIT_CONFIG_GLOBAL and GIT_LFS_SKIP_SMUDGE never win over the values git is handed", () => {
  const env = withEnv({ GIT_CONFIG_NOSYSTEM: '0', GIT_CONFIG_GLOBAL: '/elsewhere/gitconfig', GIT_LFS_SKIP_SMUDGE: '0', GIT_FUTURE_KNOB_9: '1', OPENAI_API_KEY: 'sk' }, () => ({
    iso: core.isolatedGitEnv(), clone: core.cloneGitEnv(),
  }));
  for (const e of [env.iso, env.clone]) {
    assert.equal(e.GIT_CONFIG_NOSYSTEM, '1');
    assert.equal(e.GIT_CONFIG_GLOBAL, '/dev/null');
    assert.equal('GIT_FUTURE_KNOB_9' in e, false);
    assert.equal('OPENAI_API_KEY' in e, false);
  }
  assert.equal(env.iso.GIT_LFS_SKIP_SMUDGE, undefined);
  assert.equal(env.clone.GIT_LFS_SKIP_SMUDGE, '1');
});

// The unit's real diff form, on each git of this machine: names that point git elsewhere or run a program.
for (const bin of ['/opt/homebrew/bin', '/usr/bin']) {
  test(`${bin}/git: GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, GIT_EXTERNAL_DIFF, GIT_CONFIG_PARAMETERS and GIT_ATTRIBUTES_FILE in the server's environment do not steer prepareClone or cloneDiff`, (t) => {
    if (!existsSync(`${bin}/git`)) return t.skip(`no ${bin}/git`);
    const id = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const mk = (name) => {
      const dir = join(BASE, `${name}-${n++}`);
      mkdirSync(dir);
      const g = (...a) => execFileSync(`${bin}/git`, ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, ...id }, timeout: 5000 });
      g('init', '-q');
      writeFileSync(join(dir, 'a.txt'), 'one\n');
      g('add', '-A');
      g('commit', '-qm', 'one');
      return { dir, g };
    };
    const good = mk('good');
    const decoy = mk('decoy');
    writeFileSync(join(good.dir, '.gitattributes'), '*.txt filter=x\n');
    good.g('add', '-A');
    good.g('commit', '-qm', 'attrs');
    const marker = join(BASE, `ran-${n++}`);
    const evil = join(BASE, `evil-${n++}.sh`);
    writeFileSync(evil, `#!/bin/sh\ntouch '${marker}'\nexit 0\n`, { mode: 0o755 });
    const attrs = join(BASE, `attrs-${n++}`);
    writeFileSync(attrs, '*.txt filter=y\n');
    const vars = {
      PATH: `${bin}:${process.env.PATH}`,
      GIT_DIR: join(decoy.dir, '.git'), GIT_WORK_TREE: decoy.dir, GIT_INDEX_FILE: join(decoy.dir, '.git', 'index'),
      GIT_EXTERNAL_DIFF: evil, GIT_ATTRIBUTES_FILE: attrs,
      GIT_CONFIG_PARAMETERS: `'filter.x.clean'='touch ${marker}; cat' 'diff.external'='${evil}'`,
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'filter.y.clean', GIT_CONFIG_VALUE_0: `touch '${marker}'; cat`,
    };
    const run = withEnv(vars, () => {
      const r = core.prepareClone({ cwd: good.dir, unit: 'gemini', tool: 'gemini_test', root: BASE });
      writeFileSync(join(r.clone, 'a.txt'), 'changed in the clone\n');
      const diff = core.cloneDiff(r.clone, join(r.runDir, 'out', 'git'), { indexFile: join(BASE, `idx-${n++}`) });
      const paths = core.changedPaths(r.clone, join(r.runDir, 'out', 'git'), { indexFile: join(BASE, `idx-${n++}`) });
      return { r, diff, paths };
    });
    assert.equal(realpathSync(run.r.top), realpathSync(good.dir), 'the clone is of the named work tree, not GIT_DIR\'s');
    assert.match(run.diff, /^\+changed in the clone$/m);
    assert.match(run.diff, /^-one$/m);
    assert.deepEqual([...run.paths], ['a.txt']);
    assert.equal(existsSync(marker), false, 'a program of the server\'s environment ran');
  });
}

// The rest of the unit's git sites, each steered by a name the server's environment carries: a decoy repository and an
// empty index. Each row fails when its own site (workTreeTop, setup's apply and commit, ls-files, status) inherits.
const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, ...ID }, timeout: 5000 }).toString();
function repo(files = {}) {
  const dir = join(BASE, `r${n++}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  for (const [p, c] of Object.entries({ 'README.md': 'one\n', ...files })) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), c); }
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}

test("prepareTestRun's patch lands in the clone, not in the repository GIT_DIR and GIT_INDEX_FILE of the server's environment name", () => {
  const work = repo();
  const decoy = repo();
  const decoyHead = gitIn(decoy, 'rev-parse', 'HEAD');
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `p${n++}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const run = withEnv({ GIT_DIR: join(decoy, '.git'), GIT_WORK_TREE: decoy, GIT_INDEX_FILE: join(decoy, '.git', 'index') }, () => prepareTestRun({ cwd: work, patch, home: BASE }));
  try {
    assert.equal(readFileSync(join(run.clone, 'README.md'), 'utf8'), 'two\n');
    assert.equal(gitIn(run.clone, 'log', '-1', '--format=%s').trim(), 'gemini_test: the patch under test');
    assert.equal(gitIn(decoy, 'rev-parse', 'HEAD'), decoyHead, 'the decoy repository took no commit');
    assert.equal(gitIn(decoy, 'status', '--porcelain'), '', 'the decoy repository took no patch');
  } finally { discardRun(run); }
});

test("checkDeps still finds a tracked file under a deps entry when the server's GIT_INDEX_FILE names an empty index", () => {
  const work = repo({ '.gitignore': 'vendor/\n' });
  mkdirSync(join(work, 'vendor'));
  writeFileSync(join(work, 'vendor', 'keep.js'), 'k\n');
  gitIn(work, 'add', '-f', 'vendor/keep.js');
  gitIn(work, 'commit', '-qm', 'vendor');
  const empty = join(BASE, `empty-index-${n++}`);
  const root = join(BASE, 'runs-root');
  mkdirSync(root, { recursive: true });
  withEnv({ GIT_INDEX_FILE: empty }, () => {
    assert.throws(() => checkDeps({ top: work, deps: ['vendor'], root }), (e) => /holds tracked files/.test(e.message));
  });
});

test("a work tree's tracked file changed to the same size is not run through a clean filter the server's GIT_CONFIG_COUNT defines, in prepareClone's dirty check", () => {
  const work = repo({ 'f.txt': 'aaaa\n' });
  writeFileSync(join(work, '.gitattributes'), '*.txt filter=x\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'attributes');
  writeFileSync(join(work, 'f.txt'), 'bbbb\n');
  const marker = join(BASE, `status-ran-${n++}`);
  const run = withEnv({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'filter.x.clean', GIT_CONFIG_VALUE_0: `touch '${marker}'; cat` },
    () => core.prepareClone({ cwd: work, unit: 'gemini', tool: 'gemini_test', root: BASE }));
  assert.equal(run.dirty, true);
  assert.equal(existsSync(marker), false, 'the filter ran in the work tree\'s status');
});
