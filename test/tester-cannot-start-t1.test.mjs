// cannot-start, Task 1, tester (spec 2026-11-28-cannot-start-design.md, A and «A failure even if it works»).
// profile-at-start.test.mjs imports home.mjs and test-run.mjs directly, so it cannot tell a profile read when the server's
// modules load from one read when the tool is first used (a dynamic import on the way from the adapter, a read moved into
// a function). Here a copy of the package is entered the way a server enters it — through the unit's adapter only —
// repro.sb is replaced on disk right after, and only then are the tool modules used. A server that loaded them lazily
// would take the replacement. Also: a repro.sb that cannot be read stops the load rather than yielding an empty profile.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-cs-t1-')));
after(() => rmSync(BASE, { recursive: true, force: true }));

let n = 0;
/** A copy of the package a server would run from. */
function pkg() {
  const p = join(BASE, `pkg-${++n}`);
  for (const d of ['core', 'units']) cpSync(join(ROOT, d), join(p, d), { recursive: true });
  cpSync(join(ROOT, 'package.json'), join(p, 'package.json'));
  return p;
}
const url = (p, ...rest) => pathToFileURL(join(p, ...rest)).href;
const LATER = '(version 1)\n(allow default)\n';

test('entering the gemini unit through its adapter reads repro.sb already: profileBArgs afterwards hands the text of that moment', async () => {
  const p = pkg();
  const sb = join(p, 'units', 'mistral', 'repro.sb');
  const atLoad = readFileSync(sb, 'utf8');
  await import(url(p, 'units', 'gemini', 'adapter.mjs'));
  writeFileSync(sb, LATER);
  const { profileBArgs } = await import(url(p, 'units', 'gemini', 'test-run.mjs'));
  const home = join(BASE, 'h1');
  const run = { runDir: join(BASE, 'r1'), clone: join(BASE, 'r1', 'clone'), tmp: join(BASE, 'r1', 'tmp'), out: join(BASE, 'r1', 'out'), top: join(BASE, 'top1') };
  for (const d of [run.clone, run.tmp, run.out, run.top, join(home, '.fleet')]) mkdirSync(d, { recursive: true });
  const args = profileBArgs(run, { home, fleet: join(home, '.fleet'), reach: { node: '^(/n)(/|$)', up: '^$' } });
  assert.equal(args.at(-1), atLoad);
});

test('entering the mistral unit through its adapter reads repro.sb already: ensureHome afterwards renders the text of that moment', async () => {
  const p = pkg();
  const sb = join(p, 'units', 'mistral', 'repro.sb');
  const atLoad = readFileSync(sb, 'utf8');
  await import(url(p, 'units', 'mistral', 'adapter.mjs'));
  writeFileSync(sb, LATER);
  const { ensureHome } = await import(url(p, 'units', 'mistral', 'home.mjs'));
  const { dir } = ensureHome({ home: join(BASE, 'fleet2'), profile: 'repro' });
  assert.equal(readFileSync(join(dir, 'repro.sb'), 'utf8'), atLoad);
});

test('a repro.sb that cannot be read stops the unit\'s modules from loading, in each unit\'s chain', async () => {
  for (const unit of ['gemini', 'mistral']) {
    const p = pkg();
    rmSync(join(p, 'units', 'mistral', 'repro.sb'));
    await assert.rejects(import(url(p, 'units', unit, 'adapter.mjs')), /repro\.sb|ENOENT/);
  }
});

// A mutant that renders repro.sb into the review home too (the line the diff rewrote) passed every existing file.
test('ensureHome gives the review home no repro.sb, the repro home the load-time text', async () => {
  const p = pkg();
  const atLoad = readFileSync(join(p, 'units', 'mistral', 'repro.sb'), 'utf8');
  const { ensureHome } = await import(url(p, 'units', 'mistral', 'home.mjs'));
  const home = join(BASE, 'fleet3');
  const review = ensureHome({ home, profile: 'review' });
  assert.equal(existsSync(join(review.dir, 'repro.sb')), false);
  const repro = ensureHome({ home, profile: 'repro' });
  assert.equal(readFileSync(join(repro.dir, 'repro.sb'), 'utf8'), atLoad);
});
