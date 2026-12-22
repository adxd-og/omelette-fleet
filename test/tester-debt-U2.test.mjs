// Tester's tests for debt U2 («The copy holds no link under an agent's config names»): what the task's own rows leave
// open. Git only, every platform. HOME, XDG_CONFIG_HOME and TMPDIR point into one temp base: no row reads the real
// home, and testRunsRoot() is this file's own.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { printedPath, takenOutLine } from '../core/clone.mjs';
import { checkDeps, discardRun, prepareTestRun, testChangedPaths, testDiff, testRunsRoot } from '../units/gemini/test-run.mjs';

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
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', ...ID }, timeout: 5_000 }).toString();

function workTree(name, files) {
  const dir = join(BASE, name);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p)); else writeFileSync(join(dir, p), c);
  }
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}

// Spec U2 points 1, 2 and 13: a link that bears one of the names agy runs is a link like any other. It is unlinked and
// listed under `links`, not under `agentFiles`, and what it pointed at is neither removed nor in the diff.
test('a link named like a file agy runs is taken out as a link: what it points at stays, and no diff shows either', { timeout: 10_000 }, () => {
  const work = workTree('w-links', {
    'README.md': 'one\n', 'shared/plugins/p/plugin.json': '{}\n', 'shared/hooks.json': '{"shared":1}\n',
    '.agents/plugins': { link: '../shared/plugins' }, '.agents/hooks.json': { link: '../shared/hooks.json' },
  });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, 'links.patch');
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const run = prepareTestRun({ cwd: work, patch, home: OPERATOR });
  try {
    assert.deepEqual(run.links, ['.agents/hooks.json', '.agents/plugins']);
    assert.deepEqual(run.agentFiles, []);
    for (const p of run.links) assert.equal(lstatSync(join(run.clone, p), { throwIfNoEntry: false }), undefined, p);
    assert.equal(readFileSync(join(run.clone, 'shared', 'hooks.json'), 'utf8'), '{"shared":1}\n');
    assert.equal(readFileSync(join(run.clone, 'shared', 'plugins', 'p', 'plugin.json'), 'utf8'), '{}\n');
    assert.equal(testDiff(run), '');
    assert.deepEqual(testChangedPaths(run), []);
    assert.equal(takenOutLine(run), "_(taken out of the copy before the run, 2 in all: .agents/hooks.json, .agents/plugins \u2014 links at or under an agent's config name)_");
  } finally { discardRun(run); }
});

// The session's ruling on U2 (deps are copied in after the removal): a `deps` entry at or under any one of the six names
// is refused, the two agy 1.6.2 also runs hooks from (`.agent`, `_agents`) among them.
test('checkDeps refuses a deps entry under each of the six agent config directories', { timeout: 10_000 }, () => {
  const names = ['.gemini', '.agents', '.agent', '_agents', '_agent', '.antigravity'];
  const work = workTree('w-deps', { 'README.md': 'one\n', '.gitignore': names.map((n) => `/${n}/\n`).join('') });
  for (const name of names) {
    mkdirSync(join(work, name, 'lib'), { recursive: true });
    writeFileSync(join(work, name, 'lib', 'hooks.json'), '{}\n');
    assert.throws(() => checkDeps({ top: work, deps: [`${name}/lib`], root: testRunsRoot() }), /is or lies under an agent's config directory/, name);
  }
});

// Spec U2 point 3, «made safe»: a quoted name keeps its own quotes and backslashes inside the quotes, and an invisible
// character past U+FFFF is written whole.
test('a name in the taken-out line cannot close its quotes, and an invisible character past U+FFFF is written whole', () => {
  assert.equal(printedPath('.agents/a\u3164\ufe0fb'), '".agents/a\\u3164\\ufe0fb"', 'a letter and a mark that print as nothing');
  assert.equal(printedPath('.agents/имя-é'), '.agents/имя-é');
  const line = takenOutLine({ links: ['.agents/a", b\\', '.agents/t\u{E0041}g'], agentFiles: [] });
  assert.equal(line, "_(taken out of the copy before the run, 2 in all: \".agents/a\\\", b\\\\\", \".agents/t\\udb40\\udc41g\" \u2014 links at or under an agent's config name)_");
});

// Spec U2 point 13: the tree and the index both, for a plugin vendored as a submodule too.
test('a submodule among the files agy runs leaves the index with its directory, and no diff shows it', { timeout: 10_000 }, () => {
  const work = workTree('w-gitlink', { 'README.md': 'one\n' });
  gitIn(work, 'update-index', '--add', '--cacheinfo', `160000,${gitIn(work, 'rev-parse', 'HEAD').trim()},.agents/plugins/vendored`);
  gitIn(work, 'commit', '-qm', 'a vendored plugin');
  mkdirSync(join(work, '.agents', 'plugins', 'vendored'), { recursive: true });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, 'gitlink.patch');
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD', '--', 'README.md'));
  const run = prepareTestRun({ cwd: work, patch, home: OPERATOR });
  try {
    assert.deepEqual(run.agentFiles, ['.agents/plugins']);
    assert.equal(gitIn(run.clone, 'ls-files', '--', '.agents'), '');
    assert.deepEqual([testDiff(run), testChangedPaths(run)], ['', []]);
  } finally { discardRun(run); }
});
