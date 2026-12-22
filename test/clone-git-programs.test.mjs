// Audit 3, task H: the units' git runs nothing the reviewed repository or the model wrote, is handed the allowlist's
// environment, and reads no excludes file of the operator's. Every scenario was measured on git 2.38.1 and 2.54.0.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as core from '../core/clone.mjs';
import { ALLOWED_ENV } from '../core/spawn.mjs';
import { checkDeps } from '../units/gemini/test-run.mjs';

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
// No maintenance of its own after a commit: it runs on in the background, and a repository copied then loses files under the copy.
const GENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'maintenance.auto', GIT_CONFIG_VALUE_0: 'false', ...ID };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: GENV, timeout: 20_000 }).toString();
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'clone-git-programs-')));
const ROOT = join(BASE, 'runs');
mkdirSync(ROOT);
after(() => rmSync(BASE, { recursive: true, force: true }));

/** The program a hostile config names: it appends its label to LOG, and a filter then passes its input through. */
const MARK = join(BASE, 'mark');
const LOG = join(BASE, 'ran.log');
writeFileSync(MARK, `#!/bin/sh\necho "$1" >> ${JSON.stringify(LOG)}\ncase "$1" in filter-*) exec /bin/cat ;; esac\nexit 0\n`);
chmodSync(MARK, 0o755);
/** The labels of the programs that ran since the last call, sorted, each once. */
const ran = () => {
  const labels = existsSync(LOG) ? [...new Set(readFileSync(LOG, 'utf8').split('\n').filter(Boolean))].sort() : [];
  rmSync(LOG, { force: true });
  return labels;
};

let n = 0;
/** A committed repository holding `files` (README.md and b.txt when none are given). */
function committed(files = { 'README.md': 'one\n', 'b.txt': 'b\n' }, at = join(BASE, `repo-${n++}`)) {
  mkdirSync(at, { recursive: true });
  gitIn(at, 'init', '-q');
  for (const [p, content] of Object.entries(files)) {
    mkdirSync(dirname(join(at, p)), { recursive: true });
    writeFileSync(join(at, p), content);
  }
  gitIn(at, 'add', '-A');
  gitIn(at, 'commit', '-qm', 'one');
  return at;
}
const open = (cwd, extra = {}) => core.prepareClone({ cwd, unit: 'gemini', tool: 'gemini_test', root: ROOT, ...extra });
const gitDirOf = (run) => join(run.runDir, 'out', 'git');
const YESTERDAY = new Date(Date.now() - 86_400_000);
/** `paths` under `dir` given another mtime than the index recorded: git compares their content next time. */
const touch = (dir, paths) => { for (const p of paths) utimesSync(join(dir, p), YESTERDAY, YESTERDAY); };
/** Runs `fn` with `vars` in process.env (undefined deletes), restoring every name after. */
function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

/** The files of a hostile repository, each with the attribute line that names a driver of the config below. */
const HOSTILE_FILES = {
  'a.txt': 'filter=evil', 'p.bin': 'filter=proc', 'dot.d': 'filter=a.b', 'eq.e': 'filter=a=b', 'inc.i': 'filter=inc', 'incif.j': 'filter=incif',
  'wt.w': 'filter=wt', 'info.dat': null, 'd.diff': 'diff=evil', 'plain.md': null,
};
const HOOKS = ['post-index-change', 'post-checkout', 'reference-transaction', 'pre-commit', 'post-commit', 'fsmonitor-watchman', 'pre-auto-gc'];
const filter = (name, label) => `[filter "${name}"]\n\tclean = ${MARK} filter-${label}-clean\n\tsmudge = ${MARK} filter-${label}-smudge\n`;
/** A `.git/config` tail naming MARK in every form git takes a program from a repository's own config. */
const hostileConfig = () => [
  '[core]', `\tfsmonitor = ${MARK} fsmonitor`, `\tsshCommand = ${MARK} sshCommand`, `\tpager = ${MARK} pager`, `\thooksPath = ${join(BASE, 'hooks')}`,
  `\talternateRefsCommand = ${MARK} alternateRefsCommand`,
  filter('evil', 'evil'), `[filter "proc"]\n\tprocess = ${MARK} filter-proc-process\n`, filter('a.b', 'dot'), filter('a=b', 'eq'), filter('info', 'info'),
  '[diff]', `\texternal = ${MARK} diff-external`, '[diff "evil"]', `\ttextconv = ${MARK} textconv`, `\tcommand = ${MARK} diff-command`,
  '[include]', `\tpath = ${join(BASE, 'inc.config')}`, '[includeIf "gitdir:/**"]', `\tpath = ${join(BASE, 'incif.config')}`,
  '[extensions]', '\tworktreeConfig = true', '[uploadpack]', `\tpackObjectsHook = ${MARK} packObjectsHook`,
  '[pager]', `\tstatus = ${MARK} pager-status`, `\tdiff = ${MARK} pager-diff`, '[gpg]', `\tprogram = ${MARK} gpg`, '',
].join('\n');
writeFileSync(join(BASE, 'inc.config'), filter('inc', 'inc'));
writeFileSync(join(BASE, 'incif.config'), filter('incif', 'incif'));
/** Every hook of HOOKS, each running MARK, in `dir`. */
function plantHooks(dir) {
  mkdirSync(dir, { recursive: true });
  for (const h of HOOKS) { writeFileSync(join(dir, h), `#!/bin/sh\nexec ${MARK} hook-${h}\n`); chmodSync(join(dir, h), 0o755); }
}
plantHooks(join(BASE, 'hooks'));
/** `gitDir`'s config, worktree config, info/attributes and hooks made hostile. */
function makeHostile(gitDir) {
  appendFileSync(join(gitDir, 'config'), hostileConfig());
  writeFileSync(join(gitDir, 'config.worktree'), filter('wt', 'wt'));
  mkdirSync(join(gitDir, 'info'), { recursive: true });
  writeFileSync(join(gitDir, 'info', 'attributes'), 'info.dat filter=info\n');
  plantHooks(join(gitDir, 'hooks'));
}
/** A repository committed clean, its `.git` then made hostile and every file touched. */
function hostile() {
  const files = Object.fromEntries(Object.keys(HOSTILE_FILES).map((name) => [name, `${name} content\n`]));
  files['.gitattributes'] = Object.entries(HOSTILE_FILES).filter(([, a]) => a).map(([name, a]) => `${name} ${a}\n`).join('');
  const dir = committed(files);
  makeHostile(join(dir, '.git'));
  touch(dir, Object.keys(HOSTILE_FILES));
  return dir;
}

test("no program the reviewed repository's own config names runs in any git of core/clone.mjs", () => {
  const src = hostile();
  ran();
  const run = open(src);
  assert.deepEqual(ran(), [], 'prepareClone');
  assert.equal(run.dirty, false, 'files touched and not changed are not uncommitted work');
  assert.deepEqual(readdirSync(join(run.runDir, 'out')), ['git'], 'the git dir the question was put to is gone');
  // The model's side: the same config, attributes and hooks in the clone's own .git, every file touched, one edited, one new.
  makeHostile(join(run.clone, '.git'));
  touch(run.clone, Object.keys(HOSTILE_FILES));
  writeFileSync(join(run.clone, 'a.txt'), 'edited\n');
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  const o = { indexFile: join(run.runDir, 'out', 'diff.index') };
  const diff = core.cloneDiff(run.clone, gitDirOf(run), o);
  assert.deepEqual(ran(), [], 'cloneDiff');
  assert.match(diff, /^\+edited$/m);
  assert.match(diff, /^\+\+\+ b\/new\.txt$/m);
  assert.deepEqual(core.changedPaths(run.clone, gitDirOf(run), o), ['a.txt', 'new.txt']);
  assert.deepEqual(ran(), [], 'changedPaths');
  assert.deepEqual(core.untrackedPast(run.clone, gitDirOf(run), o), ['new.txt']);
  assert.deepEqual(ran(), [], 'untrackedPast');
  assert.deepEqual(core.ignoredPast(run.clone, gitDirOf(run), o), []);
  assert.deepEqual(ran(), [], 'ignoredPast');
  assert.equal(core.ignoreRules(run.clone, gitDirOf(run), { ...o, paths: ['new.txt', 'a.txt'] }).size, 0);
  assert.deepEqual(ran(), [], 'ignoreRules');
  assert.match(core.cloneDiff(run.clone, gitDirOf(run)), /^\+edited$/m);
  assert.deepEqual(ran(), [], 'cloneDiff on the git dir\'s own index');
  core.assertRun(run, 'moved');
  assert.equal(core.removeRun(run.runDir), true);
  assert.deepEqual(ran(), [], 'removeRun');
});

test('a repository nested in the work tree as a gitlink is read the same way: its own config runs nothing, its own changes count', () => {
  const src = committed();
  const inner = committed({ 'i.txt': 'i\n', '.gitattributes': '*.txt filter=evil\n' }, join(src, 'inner'));
  gitIn(src, 'add', 'inner');
  gitIn(src, 'commit', '-qm', 'gitlink');
  makeHostile(join(inner, '.git'));
  touch(inner, ['i.txt']);
  ran();
  const clean = open(src);
  assert.deepEqual(ran(), []);
  assert.equal(clean.dirty, false);
  core.removeRun(clean.runDir);
  writeFileSync(join(inner, 'i.txt'), 'changed\n');
  const changed = open(src);
  assert.deepEqual(ran(), []);
  assert.equal(changed.dirty, true, 'a change inside the nested repository is uncommitted work');
  core.removeRun(changed.runDir);
  gitIn(inner, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'filter.evil.clean=', 'commit', '-qam', 'two');
  ran();
  const ahead = open(src);
  assert.deepEqual(ran(), []);
  assert.equal(ahead.dirty, true, 'a commit the gitlink does not name is uncommitted work');
  core.removeRun(ahead.runDir);
});

// Measured on git 2.38.1: upload-pack on the reviewed repository fetched a missing object from its promisor remote,
// running the remote's `uploadpack`, an ext:: URL and core.sshCommand. Git 2.54.0's upload-pack refuses the fetch itself.
for (const [how, remote] of Object.entries({
  'its uploadpack': `\turl = ${join(BASE, 'nowhere')}\n\tuploadpack = ${MARK} promisor-uploadpack\n[protocol "file"]\n\tallow = always\n`,
  'an ext:: URL': `\turl = ext::${MARK} promisor-ext\n[protocol "ext"]\n\tallow = always\n`,
})) {
  test(`a reviewed partial clone missing an object: the clone fails and its promisor remote runs nothing (${how})`, () => {
    const src = committed();
    const oid = gitIn(src, 'rev-parse', 'HEAD:b.txt').trim();
    unlinkSync(join(src, '.git', 'objects', oid.slice(0, 2), oid.slice(2)));
    appendFileSync(join(src, '.git', 'config'),
      `[core]\n\trepositoryformatversion = 1\n[extensions]\n\tpartialClone = origin\n[remote "origin"]\n\tpromisor = true\n\tpartialclonefilter = blob:none\n${remote}`);
    const before = readdirSync(ROOT).length;
    ran();
    assert.throws(() => open(src), /git .*clone/);
    assert.deepEqual(ran(), []);
    assert.equal(readdirSync(ROOT).length, before, 'the failed run is removed');
  });
}

/** A `git` that records its label and answers nothing, at `<dir>/<rel>/git`. */
function plantGit(dir, rel, label) {
  mkdirSync(join(dir, rel), { recursive: true });
  writeFileSync(join(dir, rel, 'git'), `#!/bin/sh\necho ${label} >> ${JSON.stringify(LOG)}\nexit 0\n`);
  chmodSync(join(dir, rel, 'git'), 0o755);
}

test('a relative PATH entry is never searched: a git the model plants at it in the clone does not run, and the diff is whole', () => {
  const run = open(committed());
  plantGit(run.clone, 'node_modules/.bin', 'planted-in-clone');
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  const o = { indexFile: join(run.runDir, 'out', 'diff.index') };
  ran();
  withEnv({ PATH: `node_modules/.bin:${process.env.PATH}` }, () => {
    const diff = core.cloneDiff(run.clone, gitDirOf(run), o);
    assert.match(diff, /^\+\+\+ b\/new\.txt$/m);
    assert.match(diff, /^\+\+\+ b\/node_modules\/\.bin\/git$/m);
    assert.deepEqual(core.changedPaths(run.clone, gitDirOf(run), o), ['new.txt', 'node_modules/.bin/git']);
    assert.deepEqual(core.untrackedPast(run.clone, gitDirOf(run), o), ['new.txt', 'node_modules/.bin/git']);
    assert.deepEqual(core.ignoredPast(run.clone, gitDirOf(run), o), []);
    assert.equal(core.ignoreRules(run.clone, gitDirOf(run), { ...o, paths: ['new.txt'] }).size, 0);
    assert.match(core.gitRun(['--version'], { cwd: run.clone }).text, /^git version /, 'gitRun given no env');
  });
  assert.deepEqual(ran(), []);
  core.removeRun(run.runDir);
});

test('a relative PATH entry is never searched: a git the reviewed repository holds does not run when the server stands in it', () => {
  const src = committed({ 'README.md': 'one\n', '.gitignore': '/scratch/\n' });
  plantGit(src, 'bin', 'planted-in-work-tree');
  gitIn(src, 'add', '-A');
  gitIn(src, 'commit', '-qm', 'bin');
  mkdirSync(join(src, 'scratch'));
  writeFileSync(join(src, 'scratch', 'dep.js'), '');
  const stood = process.cwd();
  ran();
  try {
    process.chdir(src);
    withEnv({ PATH: `bin::.:${process.env.PATH}` }, () => {
      const run = open(src);
      assert.equal(run.dirty, false);
      core.removeRun(run.runDir);
      assert.deepEqual(checkDeps({ top: src, deps: ['scratch'], root: ROOT }), ['scratch']);
    });
  } finally {
    process.chdir(stood);
  }
  assert.deepEqual(ran(), []);
});

test("git's environment is the allowlist's: PATH's absolute entries, no GIT_* name, no billing key, nothing else of the server's", () => {
  const vars = {
    PATH: 'rel/bin::/usr/bin:.:/bin', HOME: '/home/op', LANG: 'C', XDG_CONFIG_HOME: '/home/op/.config', GITHUB_TOKEN: 'tok', NPM_TOKEN: 'tok',
    OMELETTE_SERVER_ONLY: 'x', GIT_DIR: '/elsewhere/.git', GIT_FUTURE_KNOB_9: '1', MISTRAL_API_KEY: 'sk', CODEX_ACCESS_TOKEN: 'tok',
    OMELETTE_ENV_PASSTHROUGH: 'GIT_*,OMELETTE_PASSED', OMELETTE_PASSED: 'operator', GIT_CONFIG_GLOBAL: '/elsewhere/gitconfig', GIT_LFS_SKIP_SMUDGE: '0',
  };
  const base = core.gitBaseEnv(vars);
  assert.deepEqual(base, { PATH: '/usr/bin:/bin', HOME: '/home/op', LANG: 'C', XDG_CONFIG_HOME: '/home/op/.config', OMELETTE_PASSED: 'operator' });
  assert.equal('PATH' in core.gitBaseEnv({ PATH: 'rel:.:', HOME: '/home/op' }), false, 'no absolute entry: no PATH at all, never an empty one');
  // The two built from the server's own environment: the same rule, and their own GIT_* names win over the server's.
  const { iso, clone } = withEnv(vars, () => ({ iso: core.isolatedGitEnv(), clone: core.cloneGitEnv() }));
  const own = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: '' };
  assert.deepEqual(Object.keys(iso).filter((k) => !ALLOWED_ENV.includes(k) && k !== 'OMELETTE_PASSED' && !(k in own)), []);
  assert.deepEqual({ PATH: iso.PATH, GIT_CONFIG_NOSYSTEM: iso.GIT_CONFIG_NOSYSTEM, GIT_CONFIG_GLOBAL: iso.GIT_CONFIG_GLOBAL, GIT_ALLOW_PROTOCOL: iso.GIT_ALLOW_PROTOCOL }, { PATH: '/usr/bin:/bin', ...own });
  assert.deepEqual(clone, { ...iso, GIT_LFS_SKIP_SMUDGE: '1' });
});

test("no git of a clone, its diff or the deps check is handed a variable of the server's outside the allowlist", () => {
  const dir = join(BASE, 'recorded');
  const rec = join(dir, 'git-env');
  mkdirSync(join(dir, 'bin'), { recursive: true });
  const real = process.env.PATH.split(':').filter((d) => d.startsWith('/')).map((d) => join(d, 'git')).find((p) => existsSync(p));
  writeFileSync(join(dir, 'bin', 'git'), `#!/bin/sh\n/usr/bin/env >> ${JSON.stringify(rec)}\nexec ${JSON.stringify(real)} "$@"\n`);
  chmodSync(join(dir, 'bin', 'git'), 0o755);
  const src = committed({ 'README.md': 'one\n', '.gitignore': '/scratch/\n' });
  mkdirSync(join(src, 'scratch'));
  withEnv({ PATH: `${join(dir, 'bin')}:${process.env.PATH}`, OMELETTE_SERVER_ONLY: 'server-only-zz9', GITHUB_TOKEN: 'token-zz9' }, () => {
    const run = open(src);
    writeFileSync(join(run.clone, 'new.txt'), 'new\n');
    assert.match(core.cloneDiff(run.clone, gitDirOf(run)), /new\.txt/);
    core.removeRun(run.runDir);
    assert.deepEqual(checkDeps({ top: src, deps: ['scratch'], root: ROOT }), ['scratch']);
  });
  const seen = readFileSync(rec, 'utf8');
  // Booleans, not assert.match: a failure must not print the environment it read.
  assert.equal(/^GIT_CONFIG_NOSYSTEM=1$/m.test(seen), true, 'the recording git ran');
  assert.equal(seen.includes('zz9'), false, "a git child received a variable of the server's outside the allowlist");
});

test("the operator's own excludes file hides nothing: a file it matches is in the dirty answer, the diff and the names, and not among the ignored", () => {
  const xdg = join(BASE, 'xdg');
  mkdirSync(join(xdg, 'git'), { recursive: true });
  writeFileSync(join(xdg, 'git', 'ignore'), '*.log\n');
  const src = committed();
  withEnv({ XDG_CONFIG_HOME: xdg }, () => {
    const run = open(src);
    assert.equal(run.dirty, false);
    writeFileSync(join(run.clone, 'new.log'), 'kept out of sight\n');
    const o = { indexFile: join(run.runDir, 'out', 'diff.index') };
    assert.match(core.cloneDiff(run.clone, gitDirOf(run), o), /^\+\+\+ b\/new\.log$/m);
    assert.deepEqual(core.changedPaths(run.clone, gitDirOf(run), o), ['new.log']);
    assert.deepEqual(core.ignoredPast(run.clone, gitDirOf(run), o), []);
    assert.equal(core.ignoreRules(run.clone, gitDirOf(run), { ...o, paths: ['new.log'] }).size, 0);
    core.removeRun(run.runDir);
    writeFileSync(join(src, 'work.log'), 'uncommitted\n');
    const dirty = open(src);
    assert.equal(dirty.dirty, true, 'an untracked file only the operator\'s excludes file names is uncommitted work');
    core.removeRun(dirty.runDir);
  });
});

/** prepareClone's `dirty` for `src`, and the lines it logged. */
function dirtyOf(src) {
  const logs = [];
  const run = open(src, { log: (l) => logs.push(l) });
  core.removeRun(run.runDir);
  return { dirty: run.dirty, logs };
}

// Debt U2: git reads `$XDG_CONFIG_HOME/git/attributes` whatever GIT_CONFIG_GLOBAL says, as it does the excludes file.
test("the operator's own attributes file shapes no diff: a file under its -diff shows its lines, one under its text no change nobody made", () => {
  const xdg = join(BASE, 'xdg-attributes');
  mkdirSync(join(xdg, 'git'), { recursive: true });
  writeFileSync(join(xdg, 'git', 'attributes'), '*.log -diff\n*.txt text\n');
  const src = committed({ 'a.log': 'one\n', 'crlf.txt': 'one\r\ntwo\r\n' });
  withEnv({ XDG_CONFIG_HOME: xdg }, () => {
    let staged;
    const run = open(src, {
      setup: ({ clone, env, config }) => {
        const g = (...a) => execFileSync('git', [...config, '-C', clone, ...a], { env, stdio: 'pipe', timeout: 5_000 }).toString();
        writeFileSync(join(clone, 'new.txt'), 'made\r\n');
        g('add', 'new.txt');
        staged = g('cat-file', '-p', ':new.txt');
      },
    });
    assert.equal(staged, 'made\r\n', "setup's git reads it neither");
    const o = { indexFile: join(run.runDir, 'out', 'diff.index') };
    // Another mtime: git compares the content instead of trusting the index's stat data.
    touch(run.clone, ['crlf.txt', 'new.txt']);
    assert.equal(core.cloneDiff(run.clone, gitDirOf(run), o), '');
    assert.deepEqual(core.changedPaths(run.clone, gitDirOf(run), o), []);
    writeFileSync(join(run.clone, 'a.log'), 'two\n');
    assert.match(core.cloneDiff(run.clone, gitDirOf(run), o), /^-one\n\+two$/m);
    core.removeRun(run.runDir);
    // The note about the operator's own tree goes by his git's rules, this file among them.
    touch(src, ['crlf.txt']);
    assert.equal(dirtyOf(src).dirty, true);
  });
});

test('dirty names every kind of uncommitted work, and nothing a .gitignore or the repository\'s info/exclude covers', () => {
  const made = (change) => { const src = committed({ 'README.md': 'one\n', 'b.txt': 'b\n', '.gitignore': '*.tmp\n' }); change(src); return dirtyOf(src).dirty; };
  assert.equal(made(() => {}), false, 'clean');
  assert.equal(made((s) => touch(s, ['b.txt'])), false, 'touched, same content');
  assert.equal(made((s) => writeFileSync(join(s, 'x.tmp'), '')), false, 'ignored by .gitignore');
  assert.equal(made((s) => { writeFileSync(join(s, '.git', 'info', 'exclude'), '*.mine\n'); writeFileSync(join(s, 'x.mine'), ''); }), false, 'ignored by info/exclude');
  assert.equal(made((s) => writeFileSync(join(s, 'b.txt'), 'changed\n')), true, 'modified');
  assert.equal(made((s) => { writeFileSync(join(s, 'b.txt'), 'changed\n'); gitIn(s, 'add', 'b.txt'); }), true, 'staged');
  assert.equal(made((s) => writeFileSync(join(s, 'new.txt'), '')), true, 'untracked');
  assert.equal(made((s) => unlinkSync(join(s, 'b.txt'))), true, 'deleted');
  assert.equal(made((s) => chmodSync(join(s, 'b.txt'), 0o755)), true, 'mode changed');
  assert.equal(made((s) => { chmodSync(join(s, 'b.txt'), 0o755); gitIn(s, 'config', 'core.filemode', 'false'); }), false, 'mode changed where the repository says modes are not trusted');
});

test('a work tree whose state git cannot read is taken as uncommitted work, with one log line saying so, and is still cloned', () => {
  const src = committed();
  writeFileSync(join(src, '.git', 'index'), 'not an index');
  const { dirty, logs } = dirtyOf(src);
  assert.equal(dirty, true);
  assert.equal(logs.filter((l) => /^gemini_test could not read the state of the work tree .* taken as uncommitted changes/.test(l)).length, 1, logs.join('\n'));
  assert.equal(dirtyOf(committed()).logs.some((l) => l.includes('could not read')), false);
});

test('a work tree nesting more repositories than one check reads is taken as uncommitted work, and the log line says how many it reads', () => {
  const src = committed();
  const seed = committed({ 'i.txt': 'i\n' }, join(BASE, 'seed'));
  for (let i = 0; i < 64; i++) cpSync(seed, join(src, `nested-${i}`), { recursive: true });
  gitIn(src, 'add', '-A');
  gitIn(src, 'commit', '-qm', 'sixty-four gitlinks');
  const { dirty, logs } = dirtyOf(src);
  assert.equal(dirty, true);
  assert.equal(logs.filter((l) => l.includes('could not read the state of the work tree') && l.includes('more than 64 repositories')).length, 1, logs.join('\n'));
});

test("a repository with a clean filter of its own gets its clone, its diff and its note: the filter never runs, a touched file under it reads as changed", () => {
  const src = join(BASE, `repo-${n++}`);
  mkdirSync(src);
  gitIn(src, 'init', '-q');
  appendFileSync(join(src, '.git', 'config'), `[filter "up"]\n\tclean = ${MARK} filter-own-clean | /usr/bin/tr a-z A-Z\n\tsmudge = /usr/bin/tr A-Z a-z\n\trequired = true\n`);
  writeFileSync(join(src, '.gitattributes'), '*.up filter=up\n');
  writeFileSync(join(src, 'f.up'), 'lower\n');
  ran();
  gitIn(src, 'add', '-A');
  gitIn(src, 'commit', '-qm', 'one');
  // The index made newer than its files, as it is once the operator's own git has looked at them: no entry is compared by content.
  const later = new Date(Date.now() + 5_000);
  utimesSync(join(src, '.git', 'index'), later, later);
  assert.deepEqual(ran(), ['filter-own-clean'], 'the commit ran the filter');
  const run = open(src);
  assert.equal(run.dirty, false);
  assert.equal(readFileSync(join(run.clone, 'f.up'), 'utf8'), 'LOWER\n', 'the clone holds what is committed, not smudged');
  writeFileSync(join(run.clone, 'f.up'), 'edited\n');
  assert.match(core.cloneDiff(run.clone, gitDirOf(run)), /^-LOWER\n\+edited$/m);
  core.removeRun(run.runDir);
  touch(src, ['f.up']);
  assert.equal(dirtyOf(src).dirty, true, 'never towards clean: the filter that would say "unchanged" is not run');
  assert.deepEqual(ran(), []);
});
