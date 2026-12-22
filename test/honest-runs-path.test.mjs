/**
 * omelette-fleet :: test/honest-runs-path.test.mjs
 * honest-runs C: an inherited PATH entry under a place the test profile denies reading is dropped by its spelling or
 * its real path — from the program's lookup (pathWithoutDenied) and from the test command's PATH (testPath) — neither
 * left nor refused. A temp root of the rows' own stands in for the server's.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathWithoutDenied, testPath } from '../units/gemini/test-run.mjs';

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
