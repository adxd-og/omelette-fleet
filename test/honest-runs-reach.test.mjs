/**
 * omelette-fleet :: test/honest-runs-reach.test.mjs
 * honest-runs C: a toolchain under a place the test profile denies reading is refused before a turn is spent, but for
 * what the profile re-allows after its deny (this run's copy, the server's own node prefix); a program under the home
 * is the reach's to re-allow, wherever the home lies.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { nodeEnv, tempReadRoot } from '../core/seatbelt.mjs';
import { toolchainReach } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'honest-reach-')));
after(() => rmSync(BASE, { recursive: true, force: true }));
const TMPROOT = realpathSync(tmpdir());
const HOME = join(BASE, 'home');
mkdirSync(HOME);
/** An executable file at `rel` under BASE, its parents made; its path. */
const file = (rel) => {
  const p = join(BASE, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, '#!/bin/sh\n', { mode: 0o755 });
  return p;
};
const FLEET_NODE = nodeEnv({ home: HOME, prefix: '/opt/fleet-node', binary: '/opt/fleet-node/bin/node' });
const SAME = { node: FLEET_NODE.OMELETTE_REPRO_NODE, up: FLEET_NODE.OMELETTE_REPRO_NODEUP };
const needs = (real, place) => `gemini: the test command needs ${JSON.stringify(real)}, which lives under ${place} — the test profile does not read it; install the toolchain elsewhere`;

test('toolchainReach refuses a program outside the home under the temp read root, naming it and the place', () => {
  const prog = file('tools/run');
  assert.throws(() => toolchainReach({ home: HOME, binaries: [prog], base: FLEET_NODE, tmproot: TMPROOT }), { message: needs(prog, tempReadRoot(TMPROOT)) });
});

test('toolchainReach refuses one under /private/tmp, naming /private/tmp', { skip: process.platform !== 'darwin' }, () => {
  const dir = realpathSync(mkdtempSync('/private/tmp/honest-reach-'));
  try {
    const prog = join(dir, 'run');
    writeFileSync(prog, '#!/bin/sh\n', { mode: 0o755 });
    assert.throws(() => toolchainReach({ home: HOME, binaries: [prog], base: FLEET_NODE, tmproot: TMPROOT }), { message: needs(prog, '/private/tmp') });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Debt U1: BASE lies in this user's per-user temp area, which the temp root of the row does not cover.
test('toolchainReach refuses a program in another per-user temp area, naming it and the area', { skip: !/^\/private\/var\/folders\//.test(BASE) }, () => {
  const prog = file('area/run');
  const area = BASE.split('/').slice(0, 6).join('/');
  assert.throws(() => toolchainReach({ home: HOME, binaries: ['/usr/bin/true', prog], base: FLEET_NODE, tmproot: '/nonexistent-temp-root' }), { message: needs(prog, area) });
});

test('toolchainReach passes what the profile re-allows after its deny: a program in this run\'s copy, and one in the server\'s own node prefix', () => {
  const copy = join(BASE, 'run-x', 'clone');
  const runner = file('run-x/clone/node_modules/.bin/runner');
  assert.deepEqual(toolchainReach({ home: HOME, binaries: [runner], base: FLEET_NODE, copy, tmproot: TMPROOT }), SAME);
  assert.throws(() => toolchainReach({ home: HOME, binaries: [runner], base: FLEET_NODE, tmproot: TMPROOT }), { message: needs(runner, tempReadRoot(TMPROOT)) }, 'the exemption is the copy\'s, not the temp root\'s');
  const prefix = join(BASE, 'fleet-node');
  const node = file('fleet-node/bin/node');
  const own = nodeEnv({ home: HOME, prefix, binary: node });
  assert.deepEqual(toolchainReach({ home: HOME, binaries: [node], base: own, tmproot: TMPROOT }), { node: own.OMELETTE_REPRO_NODE, up: own.OMELETTE_REPRO_NODEUP });
});

test('toolchainReach leaves a program under the home to the reach, wherever the home lies', () => {
  const tool = file('home/.local/share/t/bin/tool');
  const reach = toolchainReach({ home: HOME, binaries: [tool], base: FLEET_NODE, tmproot: TMPROOT });
  assert.ok(new RegExp(reach.node).test(tool), reach.node);
});

// honest-runs C: the one place the repro profile denies after its NODE allow.
import { assertNodeReach } from '../core/seatbelt.mjs';

test('assertNodeReach refuses a node whose prefix lies under <temp root>/omelette-: the profile denies it there after allowing node\'s own; elsewhere under the temp root it passes', () => {
  const home = '/Users/x';
  const T = '/private/var/folders/ab/cd0/T';
  for (const prefix of [`${T}/omelette-x`, `${T}/omelette-gemini-test/node/v20`]) {
    assert.throws(() => assertNodeReach({ home, prefix, binary: `${prefix}/bin/node`, tmproot: T }), {
      message: `the node this server runs on has its prefix at ${JSON.stringify(prefix)}, under ${T}/omelette-* — the sandbox profile denies reading every omelette-* directory of the temp root after it allows node's own, so node cannot read its prefix and npm does not start; run the fleet on a node installed elsewhere`,
    }, prefix);
  }
  for (const prefix of [`${T}/node`, `${T}/omelettex`, `${T}/x/omelette-y`]) {
    assert.equal(assertNodeReach({ home, prefix, binary: `${prefix}/bin/node`, tmproot: T }), undefined, prefix);
  }
});
