/**
 * omelette-fleet :: test/doctor-guard-walk.test.mjs
 * 1.17.4: doctor's guard line looks for the project's rendered guard where the
 * mod does (mods/omelette-fleet/hooks/project.mjs): from the cwd upward to the
 * nearest `.git`, below HOME, then HOME's own copy. The CLI runs in a fixture:
 * HOME and OMELETTE_HOME inside it, no vendor CLI, no update check.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES } from '../core/rules.mjs';

const BIN = join(import.meta.dirname, '..', 'bin', 'omelette-fleet.mjs');
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const MOD = `guard         mod omelette-fleet enabled, installed ${VERSION}`;
const FIRST = `${MOD} — the mod answers first`;
const NONE = `${MOD} — no guard copy recorded by this install, the mod runs none: run omelette-fleet rules --hooks`;
const PROJECT_NOTE = ' · project guard not recorded by this install — the mod will not run it: run omelette-fleet rules --hooks';
const HOME_NOTE = ' · home guard not recorded by this install — the mod will not run it: run omelette-fleet rules --global --hooks';

/** A HOME with the mod enabled and a project `proj` in it, `sub` two directories down; no `.git` and no guard anywhere yet. */
function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-walk-')));
  const home = join(dir, 'home');
  const proj = join(home, 'work', 'proj');
  const sub = join(proj, 'core', 'deep');
  mkdirSync(sub, { recursive: true });
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
  const ref = 'omelette-fleet@omelette-fleet';
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [ref]: [{ scope: 'user', version: VERSION }] } }));
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { [ref]: true } }));
  const gone = join(dir, 'gone');
  const env = { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const cli = (cwd, args, over = {}) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...env, ...over }, timeout: 5000 });
    assert.equal(r.signal, null, `${args.join(' ')} timed out`);
    return r;
  };
  return {
    dir, home, proj, sub,
    guardIn: (at) => join(at, '.claude', 'hooks', HOOK_FILES[0]),
    /** `rules --hooks` in `at`: the guard rendered there, and recorded. */
    render: (at) => assert.equal(cli(at, ['rules', '--hooks']).status, 0),
    guardLine: (cwd, over) => cli(cwd, ['doctor'], over).stdout.split('\n').find((l) => l.startsWith('guard ')) ?? null,
  };
}

test('doctor in a subdirectory: the copy recorded at the project root is the one the mod runs, and nothing asks for another', () => {
  const f = fixture();
  mkdirSync(join(f.proj, '.git'));
  f.render(f.proj);
  assert.equal(f.guardLine(f.proj), FIRST);
  assert.equal(f.guardLine(f.sub), FIRST);

  // A nearer copy this install did not render is passed over for the root's, as the mod passes it over.
  mkdirSync(join(f.sub, '.claude', 'hooks'), { recursive: true });
  writeFileSync(f.guardIn(f.sub), '// a cloned guard\n');
  assert.equal(f.guardLine(f.sub), FIRST);
});

test('doctor in a subdirectory with no recorded copy: the advice names the project root, where the copy belongs', () => {
  const f = fixture();
  writeFileSync(join(f.proj, '.git'), 'gitdir: /elsewhere\n');   // a worktree's or a submodule's `.git` is a file
  assert.equal(f.guardLine(f.sub), `${NONE} in ${f.proj}`);
  assert.equal(f.guardLine(f.proj), NONE);

  f.render(f.proj);
  appendFileSync(f.guardIn(f.proj), '// edited\n');
  assert.equal(f.guardLine(f.sub), `${NONE} in ${f.proj}${PROJECT_NOTE} in ${f.proj}`);
  assert.equal(f.guardLine(f.proj), `${NONE}${PROJECT_NOTE}`);
});

test('doctor looks no further than the cwd\'s own project: not above its .git, and at the cwd alone with none', () => {
  const f = fixture();
  f.render(f.proj);
  assert.equal(f.guardLine(f.sub), NONE, 'no .git: the cwd alone');

  mkdirSync(join(f.proj, '.git'));
  mkdirSync(join(f.sub, '.git'));
  assert.equal(f.guardLine(f.sub), NONE, 'a repository of its own');
});

test('doctor never takes HOME for a project: its copy is the home one, from HOME itself and from a HOME kept in git', () => {
  const f = fixture();
  mkdirSync(join(f.home, '.git'));
  const other = join(f.home, 'other');
  mkdirSync(other);
  f.render(f.home);
  for (const cwd of [f.home, other]) assert.equal(f.guardLine(cwd), FIRST, cwd);

  appendFileSync(f.guardIn(f.home), '// edited\n');
  for (const cwd of [f.home, other]) assert.equal(f.guardLine(cwd), `${NONE}${HOME_NOTE}`, cwd);

  // HOME spelled through a link: the cwd a process reads is the real path.
  const link = join(f.dir, 'link');
  symlinkSync(f.home, link);
  assert.equal(f.guardLine(other, { HOME: link }), `${NONE}${HOME_NOTE}`);

  unlinkSync(f.guardIn(f.home));
  assert.equal(f.guardLine(other), NONE);
});
