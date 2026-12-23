/**
 * omelette-fleet :: test/honest-runs-path.test.mjs
 * honest-runs C: an inherited PATH entry under a place the test profile denies reading is dropped by its spelling or
 * its real path — from the program's lookup (pathWithoutDenied) and from the test command's PATH (testPath) — neither
 * left nor refused. A temp root of the rows' own stands in for the server's.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sandboxPath } from '../core/seatbelt.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { pathWithoutDenied, testPath } from '../units/gemini/test-run.mjs';
import mistral from '../units/mistral/adapter.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'honest-path-')));
after(() => rmSync(BASE, { recursive: true, force: true }));

// The kept entries are system directories, never BASE's: BASE lies under the OS temp root, itself a denied place.
test('pathWithoutDenied drops an entry under a denied place by its spelling, and keeps every other as given', () => {
  const T = join(BASE, 'p-T');
  mkdirSync(join(T, 'bin'), { recursive: true });
  const outOfDenied = join(T, 'to-sbin');
  symlinkSync('/usr/sbin', outOfDenied);
  const inherited = [join(T, 'bin'), outOfDenied, '/usr/sbin', 'relative/bin', join(T, 'missing')].join(':');
  assert.equal(pathWithoutDenied(inherited, { tmproot: T }), ['/usr/sbin', 'relative/bin'].join(':'));
});

test('pathWithoutDenied drops an entry whose spelling is no denied place and whose real path is one: /tmp is /private/tmp', { skip: process.platform !== 'darwin' }, () => {
  assert.equal(pathWithoutDenied(['/tmp', '/usr/sbin'].join(':'), { tmproot: join(BASE, 'p-T2') }), '/usr/sbin');
});

test('pathWithoutDenied keeps an entry on the home\'s account only when its real path is in the real home, and its spelling in the home or in no denied place', () => {
  const T = join(BASE, 'h-T');
  const home = join(BASE, 'h-home'); // outside every place T denies
  const inner = join(T, 'home'); // a home that lies under a denied place itself
  for (const d of [join(T, 'tools', 'bin'), join(T, 'other', 'bin'), join(home, 'own', 'bin'), join(inner, '.nvm', 'bin')]) mkdirSync(d, { recursive: true });
  symlinkSync(join(T, 'tools'), join(home, 'tools')); // ~/tools -> a denied place
  symlinkSync(join(T, 'other'), join(inner, 'other')); // out of the denied home, into the denied place around it
  symlinkSync(join(inner, '.nvm'), join(T, 'to-nvm')); // a denied spelling outside the home, into it
  assert.equal(pathWithoutDenied([join(home, 'tools', 'bin'), join(home, 'own', 'bin'), '/usr/sbin'].join(':'), { tmproot: T, home }),
    [join(home, 'own', 'bin'), '/usr/sbin'].join(':'));
  // An entry that does not resolve has no real path in the home: spelled under the denied place, it goes.
  assert.equal(pathWithoutDenied([join(inner, 'other', 'bin'), join(T, 'to-nvm', 'bin'), join(inner, '.nvm', 'bin'), join(inner, 'missing'), '/usr/sbin'].join(':'), { tmproot: T, home: inner }),
    [join(inner, '.nvm', 'bin'), '/usr/sbin'].join(':'));
});

test('testPath leaves an inherited entry under a denied place off the test command\'s PATH; the program\'s own directory and the ones it needs stay', () => {
  const T = join(BASE, 'tp-T');
  const home = join(BASE, 'tp-home');
  for (const d of [join(T, 'bin'), join(T, 'prog'), join(home, 'bin')]) mkdirSync(d, { recursive: true });
  const inherited = [join(T, 'bin'), join(home, 'bin'), '/usr/sbin'].join(':');
  assert.equal(testPath({ program: join(T, 'prog', 'run'), home, inherited, extra: [join(T, 'needs')], tmproot: T }),
    [join(T, 'prog'), join(T, 'needs'), '/usr/sbin', '/usr/bin', '/bin'].join(':'));
});

// Debt U1: the profile denies every per-user temp area, not the server's own alone.
test('an entry in another per-user temp area is left off both PATHs, by its spelling and by its real path', () => {
  const T = join(BASE, 'a-T');
  const home = join(BASE, 'a-home');
  assert.equal(pathWithoutDenied(['/private/var/folders/zz/yy/T/bin', '/private/var/folders/zz', '/usr/sbin'].join(':'), { tmproot: T, home }), '/private/var/folders/zz:/usr/sbin');
  if (process.platform !== 'darwin') return;
  // BASE lies in this user's own area, which is another one for a server whose temp root is a-T: /var is /private/var.
  const tools = join(BASE, 'a-tools');
  mkdirSync(tools);
  const viaVar = tools.replace(/^\/private/, '');
  const inherited = [tools, viaVar, '/usr/sbin'].join(':');
  assert.equal(pathWithoutDenied(inherited, { tmproot: T, home }), '/usr/sbin');
  assert.equal(testPath({ program: '/usr/bin/true', home, inherited, tmproot: T }), '/usr/bin:/usr/sbin:/bin');
});

// The release review of 1.19.0: a link in a denied directory spelled through another link, and the two places both profiles deny besides.
test('sandboxPath and pathWithoutDenied drop an entry whose directory resolves into a denied place, though its spelling and its own target lie in none', { skip: process.platform !== 'darwin' }, () => {
  const shared = mkdtempSync('/private/tmp/honest-path-');
  after(() => rmSync(shared, { recursive: true, force: true }));
  symlinkSync('/usr/sbin', join(shared, 'tools'));
  const viaTmp = join(shared, 'tools').replace(/^\/private/, '');
  assert.equal(sandboxPath({ dirs: [], home: join(BASE, 'no-home'), inherited: [viaTmp, '/usr/libexec'].join(':'), tmproot: join(BASE, 'no-T') }), '/usr/libexec:/usr/bin:/bin');
  assert.equal(pathWithoutDenied([viaTmp, '/usr/libexec'].join(':'), { tmproot: join(BASE, 'no-T'), home: join(BASE, 'no-home') }), '/usr/libexec');
  // The home itself in such a place, spelled through /tmp: its own directories stay.
  const home = join(shared, 'home');
  mkdirSync(join(home, 'bin'), { recursive: true });
  const homeBin = join(home, 'bin').replace(/^\/private/, '');
  assert.equal(pathWithoutDenied(homeBin, { tmproot: join(BASE, 'no-T'), home }), homeBin);
});

test('sandboxPath drops an entry in a directory of `denied`, given or resolved; its own `dirs` stay', () => {
  const D = join(BASE, 'denied');
  mkdirSync(D);
  symlinkSync('/usr/share', join(D, 'out'));
  // BASE is a denied place itself, so what these rows prove is told by system directories alone.
  const path = (denied, inherited, dirs = []) => sandboxPath({ dirs, home: join(BASE, 'no-home'), inherited: inherited.join(':'), tmproot: join(BASE, 'no-T'), denied });
  assert.equal(path(['/usr/share'], ['/usr/share', '/usr/share/man', '/usr/lib'], ['/usr/share/x']), '/usr/share/x:/usr/lib:/usr/bin:/bin');
  assert.equal(path([join(D, 'out')], ['/usr/share', '/usr/lib']), '/usr/lib:/usr/bin:/bin', 'a denied directory given through a link');
  assert.equal(path([], ['/usr/share', '/usr/lib']), '/usr/share:/usr/lib:/usr/bin:/bin');
});

const inDeniedPlace = ['/private/tmp', '/private/var/', '/Volumes', '/Users/Shared', realpathSync(tmpdir())].some((d) => realpathSync(ROOT).startsWith(d));
test('mistral_security_repro keeps the reviewed work tree and the fleet home off the commands\' PATH', { skip: (process.platform !== 'darwin' && 'macOS only') || (inDeniedPlace && 'the checkout lies in a place the profile denies whole'), timeout: 30_000 }, async () => {
  // Every temp directory is a denied place already: these two lie in the checkout, in the directory it ignores.
  const own = join(ROOT, '.omelette');
  mkdirSync(own, { recursive: true });
  const here = realpathSync(mkdtempSync(join(own, 'honest-path-')));
  try {
    const [work, fleet, kept] = ['work', 'fleet', 'kept'].map((n) => join(here, n));
    for (const d of [join(work, 'bin'), join(fleet, 'bin'), kept]) mkdirSync(d, { recursive: true });
    const inWork = (...args) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd: work, timeout: 5_000 });
    writeFileSync(join(work, 'README.md'), 'one\n');
    inWork('init', '-q');
    inWork('add', '-A');
    inWork('commit', '-qm', 'one');
    let seen = null;
    const stopped = {
      ...mistral,
      tools: mistral.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawnSync: () => ({ status: 0, stderr: '' }), spawn: async (o) => { seen = o; throw new Error('stopped here'); } }) } : t)),
    };
    const put = { OMELETTE_ALLOW_REPRO: '1', HOME: '/private/etc', PATH: [join(work, 'bin'), join(fleet, 'bin'), kept, '/usr/bin', '/bin'].join(':') };
    const saved = Object.fromEntries(Object.keys(put).map((k) => [k, process.env[k]]));
    const rt = createUnitRuntime(stopped, { env: { PATH: put.PATH, HOME: put.HOME, OMELETTE_HOME: fleet, VIBE_BIN: '/usr/bin/true' }, onResult: () => {} });
    Object.assign(process.env, put);
    let r;
    try {
      r = await rt.callTool('mistral_security_repro', { prompt: 'reproduce', cwd: work });
    } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
    assert.ok(seen, r.text);
    assert.equal(seen.extraEnv.OMELETTE_REPRO_PATH, [dirname(realpathSync(process.execPath)), kept, '/usr/bin', '/bin'].join(':'));
  } finally {
    rmSync(here, { recursive: true, force: true });
    try { rmdirSync(own); } catch { /* not empty: the checkout's own */ }
  }
});
