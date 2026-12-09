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

test('testPath leaves an inherited entry under a denied place off the test command\'s PATH; the program\'s own directory and the ones it needs stay', () => {
  const T = join(BASE, 'tp-T');
  const home = join(BASE, 'tp-home');
  for (const d of [join(T, 'bin'), join(T, 'prog'), join(home, 'bin')]) mkdirSync(d, { recursive: true });
  const inherited = [join(T, 'bin'), join(home, 'bin'), '/usr/sbin'].join(':');
  assert.equal(testPath({ program: join(T, 'prog', 'run'), home, inherited, extra: [join(T, 'needs')], tmproot: T }),
    [join(T, 'prog'), join(T, 'needs'), '/usr/sbin', '/usr/bin', '/bin'].join(':'));
});
