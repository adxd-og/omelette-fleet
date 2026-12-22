// The repro read denials, Task 1 (plan git show 376fc0a:docs/superpowers/plans/2026-11-28-repro-read-denials.md; spec
// git show 376fc0a:docs/superpowers/specs/2026-11-28-repro-read-denials-design.md, «Two new parameters»): the two values of
// units/mistral/repro.sb that depend on where the OS temp root lies — TMPREAD, the part of it the profile denies
// reading, and RUNUP, the directories that stay stat-able on the way down to the run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertNodeReach, deniedPlace, nodeReach, readDenied, readEnv, runUp } from '../core/seatbelt.mjs';

// Moved from gemini_test's renderProfileB row (Task 2): the places TMPREAD and repro.sb's fixed subpaths name, in order.
test('readDenied: the per-user temp root by its parent, then /private/tmp, /private/var/tmp, /Volumes, /Users/Shared', () => {
  assert.deepEqual(readDenied('/private/var/folders/ab/cd0/T'), ['/private/var/folders/ab/cd0', '/private/tmp', '/private/var/tmp', '/Volumes', '/Users/Shared']);
});

// Debt U1: the one rule for a PATH entry, a toolchain and runUp's chain — readDenied's places and every per-user temp area.
test('deniedPlace: the place that holds a path, another per-user temp area included; null for a lookalike, an ancestor and a system directory', () => {
  const T = '/private/var/folders/ab/cd0/T';
  for (const [path, tmproot, place] of [
    [`${T}/x`, T, '/private/var/folders/ab/cd0'],
    ['/private/var/folders/zz/yy/T/tools/bin', T, '/private/var/folders/zz/yy'],
    ['/private/var/folders/zz/yy', '/t', '/private/var/folders/zz/yy'],
    ['/t', '/t', '/t'],
    ['/private/tmp/x', T, '/private/tmp'],
    ['/private/var/tmp', T, '/private/var/tmp'],
    ['/Volumes/Ext/bin', T, '/Volumes'],
    ['/Users/Shared/bin', T, '/Users/Shared'],
    ['/private/var/folders/zz', '/t', null],
    ['/private/var/foldersx/zz/yy', '/t', null],
    ['/tx', '/t', null],
    ['/usr/bin', T, null],
  ]) assert.equal(deniedPlace(path, tmproot), place, `${path} (tmproot ${tmproot})`);
});

test('runUp: every directory from the outermost denied place down to the run, anchored, literal', () => {
  assert.equal(runUp({ tmproot: '/private/var/folders/ab/cd0/T', run: '/private/var/folders/ab/cd0/T/omelette-mistral-repro/run-1' }),
    '^(/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/omelette-mistral-repro|/private/var/folders/ab/cd0/T/omelette-mistral-repro/run-1)$');
  // a temp root under /private/tmp: the chain starts at /private/tmp
  assert.equal(runUp({ tmproot: '/private/tmp/x', run: '/private/tmp/x/r/run-1' }), '^(/private/tmp|/private/tmp/x|/private/tmp/x/r|/private/tmp/x/r/run-1)$');
  // regex characters reach the profile escaped
  assert.equal(runUp({ tmproot: '/t+a.b', run: '/t+a.b/run-1' }), '^(/t\\+a\\.b|/t\\+a\\.b/run-1)$');
  // a run under no denied place: a regex no path matches
  assert.equal(runUp({ tmproot: '/t', run: '/r/run-1' }), '^$');
  assert.throws(() => runUp({ tmproot: 't', run: '/r' }), /absolute/);
});

test('readEnv: the denied part of the temp root as a path, the chain as a regex', () => {
  assert.deepEqual(readEnv({ tmproot: '/private/var/folders/ab/cd0/T', run: '/private/var/folders/ab/cd0/T/o/run-1', prefix: '/usr/local' }), {
    OMELETTE_REPRO_TMPREAD: '/private/var/folders/ab/cd0',
    OMELETTE_REPRO_RUNUP: '^(/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/o|/private/var/folders/ab/cd0/T/o/run-1)$',
  });
});

// T1-F1: node lstats every component of its script's path, so a node whose prefix lies under a denied place needs
// the directories down to the prefix's lib/node_modules stat-able (bin, npm and corepack are NODE's; the prefix, lib and
// lib/node_modules are not, since the fix round on finding B).
test('readEnv: RUNUP also holds the directories from the outermost denied place down to the node prefix\'s lib/node_modules', () => {
  const tmproot = '/private/var/folders/ab/cd0/T';
  const run = '/private/var/folders/ab/cd0/T/o/run-1';
  const runChain = '/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/o|/private/var/folders/ab/cd0/T/o/run-1';
  assert.equal(readEnv({ tmproot, run, prefix: '/Volumes/Ext/node/v20' }).OMELETTE_REPRO_RUNUP,
    '^(/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/o|/private/var/folders/ab/cd0/T/o/run-1|/Volumes|/Volumes/Ext|/Volumes/Ext/node|/Volumes/Ext/node/v20|/Volumes/Ext/node/v20/lib|/Volumes/Ext/node/v20/lib/node_modules)$');
  // a prefix under no denied place adds nothing to the run's chain
  assert.equal(readEnv({ tmproot, run, prefix: '/usr/local' }).OMELETTE_REPRO_RUNUP, `^(${runChain})$`);
  // a prefix under the same place as the run adds only what the run's chain lacks: no directory twice
  assert.equal(readEnv({ tmproot, run, prefix: '/private/var/folders/ab/cd0/T/n/v20' }).OMELETTE_REPRO_RUNUP,
    `^(${runChain}|/private/var/folders/ab/cd0/T/n|/private/var/folders/ab/cd0/T/n/v20|/private/var/folders/ab/cd0/T/n/v20/lib|/private/var/folders/ab/cd0/T/n/v20/lib/node_modules)$`);
});

// The fix round on the release review's finding: outside the home NODE re-allowed the node's prefix whole, so a node on a
// shared directory under a denied place (a volume, a cache dir) made all of it readable. NODE now re-allows the node's
// own three directories there, as under the home, and NODEUP stays empty: the chain outside the home is RUNUP's.
test('nodeReach: a prefix outside the home re-allows its bin, npm and corepack only, never the whole prefix, with no NODEUP chain', () => {
  assert.deepEqual(nodeReach({ home: '/Users/x', prefix: '/Volumes/Ext', binary: '/Volumes/Ext/bin/node' }), {
    node: '^(/Volumes/Ext/bin|/Volumes/Ext/lib/node_modules/npm|/Volumes/Ext/lib/node_modules/corepack)(/|$)', up: '^$',
  });
  assert.deepEqual(nodeReach({ home: '/Users/x', prefix: '/private/var/folders/ab/cd0/C', binary: '/private/var/folders/ab/cd0/C/bin/node' }), {
    node: '^(/private/var/folders/ab/cd0/C/bin|/private/var/folders/ab/cd0/C/lib/node_modules/npm|/private/var/folders/ab/cd0/C/lib/node_modules/corepack)(/|$)', up: '^$',
  });
});

// Proposed by gemini_test (Gemini 4 Neon) on the narrowing round, the one case of its file that killed a mutant no
// other row did: `covers` comparing the home and the prefix with no separator after the shorter path.
test('nodeReach: a prefix the home only begins like (/Users/x, home /Users/x2) does not hold the home: the three directories, not the binary alone', () => {
  assert.deepEqual(nodeReach({ home: '/Users/x2', prefix: '/Users/x', binary: '/Users/x/bin/node' }), {
    node: '^(/Users/x/bin|/Users/x/lib/node_modules/npm|/Users/x/lib/node_modules/corepack)(/|$)', up: '^$',
  });
});

test('runUp: an also entry that is not absolute throws', () => {
  assert.throws(() => runUp({ tmproot: '/t', run: '/r', also: ['n/v20'] }), /absolute/);
});

// The release review's finding A: repro.sb denies every per-user temp area (/private/var/folders/<a>/<b>) whatever the
// temp root, so a path in one is chained from that area down, like a path under any other denied place.
test('runUp: a path in a per-user temp area is chained from that area down, whatever the temp root; one level, or a lookalike, is under no denied place', () => {
  assert.equal(runUp({ tmproot: '/t', run: '/t/o/run-1', also: ['/private/var/folders/ab/cd0/T/n'] }),
    '^(/t|/t/o|/t/o/run-1|/private/var/folders/ab/cd0|/private/var/folders/ab/cd0/T|/private/var/folders/ab/cd0/T/n)$');
  assert.equal(runUp({ tmproot: '/t', run: '/private/var/folders/ab' }), '^$');
  assert.equal(runUp({ tmproot: '/t', run: '/private/var/foldersx/ab/cd0' }), '^$');
});

// The release review's finding B: NODE re-allows node's own directories at the top of its prefix (bin, npm, corepack),
// and the read deny spares what NODE matches, so outside the home a prefix that is or holds a denied place would open
// directories inside that place.
test('assertNodeReach: a node prefix outside the home that is or holds a denied place, or a per-user temp area, throws naming both; one under a place, one under the home, or one that holds the home, does not', () => {
  const home = '/Users/x';
  const T = '/private/var/folders/ab/cd0/T';
  const check = (prefix, tmproot = T) => assertNodeReach({ home, prefix, binary: `${prefix}/bin/node`, tmproot });
  for (const [prefix, tmproot, place] of [
    ['/private/tmp', T, '/private/tmp'],
    ['/Users/Shared', T, '/Users/Shared'],
    ['/Volumes', T, '/Volumes'],
    ['/private/var/tmp', T, '/private/var/tmp'],
    ['/private', T, '/private/var/folders/ab/cd0'],
    ['/private/var/folders/ab/cd0', T, '/private/var/folders/ab/cd0'],
    ['/private/var/folders/zz/yy', '/t', 'a per-user temp area (/private/var/folders/<a>/<b>)'],
    ['/private/var/folders/ab', T, '/private/var/folders/ab/cd0'],
    ['/private/var/folders/ab', '/t', 'a per-user temp area (/private/var/folders/<a>/<b>)'],
    ['/private/var/folders', T, '/private/var/folders/ab/cd0'],
    ['/private/var/folders', '/t', 'a per-user temp area (/private/var/folders/<a>/<b>)'],
    ['/t', '/t/tmp', '/t/tmp'],
    // the temp root itself: on the per-user layout it lies under the denied parent, and as a prefix it holds every program's temp files
    [T, T, T],
  ]) {
    assert.throws(() => check(prefix, tmproot), {
      message: `the node this server runs on has its prefix at ${JSON.stringify(prefix)}, which is or holds ${place} — a place the sandbox profile denies reading; run the fleet on a node installed elsewhere`,
    }, `${prefix} (tmproot ${tmproot})`);
  }
  for (const prefix of ['/private/tmp/node/v20', '/usr/local', '/opt/homebrew', '/Volumes/Ext/node/v20', '/Users/x/.nvm/versions/node/v20', '/Users']) {
    assert.equal(check(prefix), undefined, prefix);
  }
});
