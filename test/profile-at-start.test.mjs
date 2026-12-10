// cannot-start, Task 1 (plan git show 376fc0a:docs/superpowers/plans/2026-12-05-cannot-start.md; spec
// git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, A): units/mistral/repro.sb is read once, when the unit's
// modules load. A copy of the package is imported, then its repro.sb is replaced on disk BEFORE the first call of
// either tool — an update landing under a running server — and what ensureHome renders and what profileBArgs returns
// are still the text that was there at load. A lazy read, a read at call time and `-f` all fail here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'profile-at-start-')));
after(() => rmSync(BASE, { recursive: true, force: true }));

// The package as a server holds it: core, units, and package.json (core/update.mjs reads the version at load).
const PKG = join(BASE, 'pkg');
for (const d of ['core', 'units']) cpSync(join(ROOT, d), join(PKG, d), { recursive: true });
cpSync(join(ROOT, 'package.json'), join(PKG, 'package.json'));
const SB = join(PKG, 'units', 'mistral', 'repro.sb');
const AT_LOAD = readFileSync(SB, 'utf8');
const { ensureHome } = await import(pathToFileURL(join(PKG, 'units', 'mistral', 'home.mjs')).href);
const { profileBArgs } = await import(pathToFileURL(join(PKG, 'units', 'gemini', 'test-run.mjs')).href);
// The update lands after the modules loaded and before either tool is first called.
const LATER = '(version 1)\n(allow default)\n';
writeFileSync(SB, LATER);

test('ensureHome renders the repro home\'s repro.sb from the text read at load, not from the file as it is now', () => {
  assert.notEqual(AT_LOAD, LATER);
  const { dir } = ensureHome({ home: join(BASE, 'fleet'), profile: 'repro' });
  assert.equal(readFileSync(join(dir, 'repro.sb'), 'utf8'), AT_LOAD);
});

test('profileBArgs hands the text read at load with -p, and names no file', () => {
  const runDir = join(BASE, 'runs', 'run-1');
  const run = { runDir, clone: join(runDir, 'clone'), tmp: join(runDir, 'tmp'), out: join(runDir, 'out'), top: join(BASE, 'work') };
  for (const d of [run.clone, run.tmp, run.out, run.top]) mkdirSync(d, { recursive: true });
  const home = join(BASE, 'home');
  mkdirSync(join(home, '.fleet'), { recursive: true });
  const args = profileBArgs(run, { home, fleet: join(home, '.fleet'), reach: { node: '^(/n)(/|$)', up: '^$' } });
  assert.equal(args.at(-2), '-p');
  assert.equal(args.at(-1), AT_LOAD);
  assert.equal(args.includes('-f'), false);
});
