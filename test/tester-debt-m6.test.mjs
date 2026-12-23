/**
 * omelette-fleet :: test/tester-debt-m6.test.mjs
 * Tester rows for debt M6, the gate reading whose a ledger is: where git is
 * asked for the tracked names, how two names are compared, and a HEAD git
 * cannot answer about. Node rows, since the kit cannot run git or import core.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { isTracked } from '../core/ledger.mjs';
import { gateReading } from '../mods/omelette-fleet/hooks/handoff.mjs';

const STALE = 'branch: main\n\n## Handoff (2020-01-01 — old)\n';
const GIT_ENV = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull };
const git = (cwd, args) => spawnSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8', timeout: 5000 });

/** The engine over the real disk and the real git, for a session that started at `root` in an environment with `hostEnv`. */
const realEngine = (root, hostEnv = {}) => ({
  fs: {
    list: async (dir) => readdirSync(dir).map((name) => {
      const st = lstatSync(join(dir, name));
      return { name, kind: st.isFile() ? 'file' : 'dir', isLink: st.isSymbolicLink(), size: st.size, mtimeMs: st.mtimeMs };
    }),
    read: async (path) => readFileSync(path, 'utf8'),
    exists: async (path) => existsSync(path),
  },
  env: { get: async (name) => (name === 'PATH' ? process.env.PATH : undefined) },
  session: { root: async () => root },
  process: {
    run: async ([command, ...args], init) => {
      const ran = spawnSync(command, args, { cwd: init.cwd, env: { ...GIT_ENV, ...hostEnv, ...init.env }, encoding: 'utf8', timeout: init.timeoutMs });
      if (ran.error) throw ran.error;
      return { exitCode: ran.status, stdout: ran.stdout, stderr: ran.stderr, isStdoutTruncated: false, isStderrTruncated: false };
    },
  },
});

const hasGit = spawnSync('git', ['--version'], { timeout: 5000 }).status === 0;

test('the shell in a subdirectory: the tracked names are the project\'s, so its tracked ledger is left out and an untracked one counts', { skip: !hasGit && 'no git' }, async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gate-m6-')));
  assert.equal(git(root, ['init', '-q']).status, 0);
  mkdirSync(join(root, '.omelette'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, '.omelette', 'ledger-theirs.md'), STALE);
  assert.equal(git(root, ['add', '-f', '.omelette']).status, 0);
  const read = () => gateReading(realEngine(root), join(root, 'src'), Date.now());

  assert.deepEqual(await read(), { dir: `${root}/.omelette`, hasOpen: false, foreign: ['ledger-theirs.md'] });
  writeFileSync(join(root, '.omelette', 'ledger-mine.md'), STALE);
  assert.equal((await read()).hasOpen, true);
});

test('the pathspec variables Claude Code was started with change nothing of what git is found to track', { skip: !hasGit && 'no git' }, async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gate-m6-')));
  assert.equal(git(root, ['init', '-q']).status, 0);
  mkdirSync(join(root, '.omelette'));
  writeFileSync(join(root, '.omelette', 'ledger-theirs.md'), STALE);
  assert.equal(git(root, ['add', '-f', '.omelette']).status, 0);
  // GLOB with NOGLOB, and LITERAL with any other, are errors of git's own: exit 128.
  const [literal, glob, noglob, icase] = ['LITERAL', 'GLOB', 'NOGLOB', 'ICASE'].map((name) => ({ [`GIT_${name}_PATHSPECS`]: '1' }));
  for (const hostEnv of [literal, { ...glob, ...noglob }, { ...literal, ...icase }]) {
    assert.equal((await gateReading(realEngine(root, hostEnv), root, Date.now())).hasOpen, false, JSON.stringify(hostEnv));
  }
});

/** The engine for one ledger `name` reading `text`, each git run answered by `git(args)`. */
const stubEngine = (name, text, answer) => ({
  fs: {
    list: async () => [{ name, kind: 'file', isLink: false, size: text.length, mtimeMs: 0 }],
    read: async () => text,
  },
  env: { get: async () => '/usr/bin' },
  process: { run: async (argv) => ({ stdout: '', stderr: '', isStdoutTruncated: false, ...answer(argv) }) },
});

test('a tracked name that differs by a case folding only upper case finds (a long s) is the repository\'s, as core compares it', async () => {
  const tracked = '.omelette/ledger-\u017f.md';
  assert.equal(isTracked({ names: new Set(['.omelette/ledger-s.md']) }, tracked), true, 'core: one name');
  const $ = stubEngine('ledger-s.md', STALE, () => ({ exitCode: 0, stdout: `${tracked}\0` }));
  assert.equal((await gateReading($, '/proj', 0)).hasOpen, false);
});

test('a HEAD git cannot answer about leaves a stale ledger of a branch with no ref open', async () => {
  const $ = stubEngine('ledger-x.md', 'branch: feat/x\n', (argv) => ({ exitCode: argv.includes('ls-files') ? 0 : argv.includes('show-ref') ? 1 : 128 }));
  assert.equal((await gateReading($, '/proj', 0)).hasOpen, true);
});
