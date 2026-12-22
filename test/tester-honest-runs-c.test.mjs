// honest-runs C (a toolchain under a denied place), tested from the spec (git show 376fc0a:docs/superpowers/specs/2026-12-09-honest-runs-design.md,
// section C) and not from the implementer's rows: every denied place, each way a path reaches one (given, through a link from an
// allowed place, through a link out of the copy), the two exemptions and their edges, the PATH filter, assertNodeReach's
// boundary — with the kernel (sandbox-exec, profile B) as the witness where a row says it denies or allows a read.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime, locateBin } from '../core/unit.mjs';
import { assertNodeReach, nodeEnv } from '../core/seatbelt.mjs';
import { discardRun, pathWithoutDenied, prepareTestRun, profileBArgs, runTestCommand, testPath, toolchainReach } from '../units/gemini/test-run.mjs';

const DARWIN = process.platform === 'darwin';
const SAVED_TMPDIR = process.env.TMPDIR;
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'hr-c-')));
// This file's own temp root, as the other gemini_test files do: a server started with a TMPDIR that is not the per-user one.
process.env.TMPDIR = BASE;
const outside = []; // directories made under /private/tmp, /private/var/tmp, /Users/Shared and the user cache dir: removed after
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of outside) rmSync(d, { recursive: true, force: true });
  rmSync(BASE, { recursive: true, force: true });
});
const ROW = { skip: !DARWIN, timeout: 30_000 };
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;
const KROW = { skip: !KERNEL, timeout: 30_000 };

/** An executable file at `path` (parents made). */
function put(path, text = '#!/bin/sh\nexit 0\n') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
  return path;
}
/** A fresh directory directly under `parent` (an outside place: removed after the file), resolved. */
function fresh(parent, label) {
  const d = realpathSync(mkdtempSync(join(parent, `hr-c-${label}-`)));
  outside.push(d);
  return d;
}

const HOME = join(BASE, 'home');
mkdirSync(HOME);
const FAKE_TMP = join(BASE, 'T'); // a temp root of its own, for the rows that need an "allowed" place beside the denied one
mkdirSync(FAKE_TMP);
const ALLOW = join(BASE, 'ok'); // outside the row's temp root; on macOS still in the user's temp area, which the rule denies whatever the root
mkdirSync(ALLOW);
const fleetNode = nodeEnv({ home: HOME, prefix: '/opt/fleet-node', binary: '/opt/fleet-node/bin/node' });
const SAME = { node: fleetNode.OMELETTE_REPRO_NODE, up: fleetNode.OMELETTE_REPRO_NODEUP };
const reach = (o) => toolchainReach({ home: HOME, base: fleetNode, tmproot: FAKE_TMP, ...o });

// The user cache dir (`.../C`) lies under the per-user layout's denied parent; the temp root's own sibling `T` is the root a
// server started by launchd has.
const CACHE = DARWIN ? realpathSync(execFileSync('/usr/bin/getconf', ['DARWIN_USER_CACHE_DIR'], { timeout: 5_000 }).toString().trim()) : null;
const PER_USER_T = CACHE === null ? null : join(dirname(CACHE), 'T');

// ── toolchainReach: every denied place, three ways in ─────────────────────────────────────────────────────────────────────

/** [label, a directory the row may write in under that place, the text the refusal names, tmproot for the call] */
function places() {
  return [
    ['the temp root', FAKE_TMP, `under ${FAKE_TMP}`, FAKE_TMP],
    ['/private/tmp', fresh('/private/tmp', 'a'), 'under /private/tmp', FAKE_TMP],
    ['/private/var/tmp', fresh('/private/var/tmp', 'b'), 'under /private/var/tmp', FAKE_TMP],
    ['/Users/Shared', fresh('/Users/Shared', 'c'), 'under /Users/Shared', FAKE_TMP],
    ['the per-user layout\'s parent of T (the cache dir)', fresh(CACHE, 'd'), `under ${dirname(CACHE)}`, PER_USER_T],
  ];
}

test('a program, an interpreter or a venv binary under each denied place is refused with its real path and the place, given directly, through a link from an allowed place, or through a link out of the copy', ROW, () => {
  for (const [label, dir, where, tmproot] of places()) {
    const real = put(join(dir, 'bin', 'tool'));
    const copy = join(BASE, `copy-${label.replace(/\W/g, '')}`);
    mkdirSync(copy, { recursive: true });
    const viaAllowed = join(ALLOW, `to-${label.replace(/\W/g, '')}`);
    symlinkSync(real, viaAllowed);
    const outOfCopy = join(copy, 'node_modules', '.bin', 'x');
    mkdirSync(dirname(outOfCopy), { recursive: true });
    symlinkSync(real, outOfCopy);
    const want = new RegExp(`the test command needs ${JSON.stringify(real).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}, which lives ${where.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`);
    for (const [how, binaries, o] of [
      ['given', [real], {}],
      ['through a link from an allowed place', [viaAllowed], {}],
      ['through a link out of the copy', [outOfCopy], { copy }],
      ['second in the list, after a binary that passes', ['/usr/bin/true', real], {}],
    ]) {
      assert.throws(() => reach({ binaries, tmproot, ...o }), want, `${label}, ${how}`);
    }
  }
});

test('what passed before still passes: system programs, a program under the home wherever the home lies (an nvm layout), a name that does not resolve', () => {
  assert.deepEqual(reach({ binaries: ['/usr/bin/true', '/bin/sh', '/usr/bin/env', join(BASE, 'missing')] }), SAME);
  for (const tmproot of [FAKE_TMP, BASE]) assert.deepEqual(reach({ binaries: [HOME], tmproot }), SAME, `the home itself adds nothing, tmproot ${tmproot}`);
  if (existsSync('/opt/homebrew/bin')) assert.deepEqual(reach({ binaries: [realpathSync('/opt/homebrew/bin/' + readdirSync('/opt/homebrew/bin')[0])].filter((p) => !p.startsWith('/Users/')) }).up, SAME.up);
  // The home is under the temp root here, the tests' own layout: a program under it is the reach's, not refused.
  const nvm = join(HOME, '.nvm', 'versions', 'node', 'v20.0.0');
  const cli = put(join(nvm, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), '#!/usr/bin/env node\n');
  put(join(nvm, 'bin', 'node'));
  symlinkSync('../lib/node_modules/npm/bin/npm-cli.js', join(nvm, 'bin', 'npm'));
  for (const tmproot of [FAKE_TMP, BASE, HOME, join(HOME, '.nvm')]) {
    const r = toolchainReach({ home: HOME, binaries: [join(nvm, 'bin', 'npm')], base: fleetNode, tmproot });
    assert.ok(new RegExp(r.node).test(cli), `${tmproot}: ${r.node}`);
  }
});

// ── the two exemptions and their edges ────────────────────────────────────────────────────────────────────────────────────

test('the copy\'s exemption is the copy: a link inside it that resolves out of it, a sibling whose name starts with the copy\'s path, and the run\'s own tmp are refused; a link from outside into the copy passes', () => {
  const runDir = join(FAKE_TMP, 'omelette-gemini-test', 'run-1');
  const copy = join(runDir, 'clone');
  const inCopy = put(join(copy, 'node_modules', '.bin', 'runner'));
  const sibling = put(join(runDir, 'clone-evil', 'runner')); // a string prefix of the copy's path, not a path in it
  const tmp = put(join(runDir, 'tmp', 'runner'));
  const out = put(join(runDir, 'out', 'runner'));
  const linkOut = join(copy, 'node_modules', '.bin', 'escapes');
  symlinkSync(tmp, linkOut);
  const linkIn = join(ALLOW, 'into-copy');
  symlinkSync(inCopy, linkIn);
  const inner = join(copy, 'node_modules', '.bin', 'inner');
  symlinkSync('runner', inner);
  assert.deepEqual(reach({ binaries: [inCopy, linkIn, inner], copy }), SAME);
  for (const p of [sibling, tmp, out, linkOut]) {
    assert.throws(() => reach({ binaries: [p], copy }), { message: new RegExp(`needs ${JSON.stringify(realpathSync(p)).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}, which lives under ${FAKE_TMP.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`) }, p);
  }
  assert.throws(() => reach({ binaries: [inCopy] }), /which lives under/, 'no copy named: the exemption is not the temp root\'s');
});

test('the node-prefix exemption is the prefix\'s own bin, npm and corepack: a second toolchain beside it, a sibling that starts like it, and a lookalike of npm are refused', () => {
  const prefix = join(FAKE_TMP, 'np');
  const binary = put(join(prefix, 'bin', 'node'));
  const base = nodeEnv({ home: HOME, prefix, binary });
  const call = (p) => toolchainReach({ home: HOME, binaries: [p], base, tmproot: FAKE_TMP });
  const same = { node: base.OMELETTE_REPRO_NODE, up: base.OMELETTE_REPRO_NODEUP };
  for (const ok of [binary, put(join(prefix, 'bin', 'npm')), put(join(prefix, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')), put(join(prefix, 'lib', 'node_modules', 'corepack', 'dist', 'x.js'))]) {
    assert.deepEqual(call(ok), same, ok);
  }
  for (const bad of [put(join(prefix, 'lib', 'node_modules', 'other', 'bin', 'x')), put(join(prefix, 'lib', 'x')), put(join(FAKE_TMP, 'np2', 'bin', 'x')), put(join(prefix, 'lib', 'node_modules', 'npmx', 'bin', 'x')), put(join(FAKE_TMP, 'elsewhere', 'tool'))]) {
    assert.throws(() => call(bad), /which lives under/, bad);
  }
});

// ── the PATH ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('pathWithoutDenied keeps the order of what stays, drops every denied place by spelling or by real path, and leaves what it cannot place', ROW, () => {
  const tmpDir = fresh('/private/tmp', 'p1');
  const sharedDir = fresh('/Users/Shared', 'p2');
  const varTmp = fresh('/private/var/tmp', 'p3');
  const cacheDir = fresh(CACHE, 'p4');
  // A directory the profile reads is the system's own: every one a test can make lies in a denied place.
  const okA = '/usr/libexec';
  const okB = '/usr/sbin';
  const realOnly = varTmp.slice('/private'.length); // an allowed spelling, a denied real path: /var is /private/var
  const spellingOnly = join(FAKE_TMP, 'link-to-allowed'); // a denied spelling, an allowed real path
  symlinkSync(okA, spellingOnly);
  const slashTmp = `/tmp/${tmpDir.split('/').pop()}`; // /tmp is /private/tmp
  const inherited = [okB, tmpDir, '', realOnly, 'relative/bin', sharedDir, okA, spellingOnly, varTmp, join(FAKE_TMP, 'missing'), slashTmp, cacheDir, '/Volumes/nothing/bin', '/usr/bin'];
  // The cache dir lies in the user's temp area: denied under a temp root of this file's kind as on the per-user layout.
  for (const tmproot of [FAKE_TMP, PER_USER_T]) {
    assert.equal(pathWithoutDenied(inherited.join(':'), { tmproot }), [okB, '', 'relative/bin', okA, '/usr/bin'].join(':'), tmproot);
  }
  assert.equal(pathWithoutDenied('', { tmproot: FAKE_TMP }), '');
  assert.equal(pathWithoutDenied(undefined, { tmproot: FAKE_TMP }), '');
});

test('pathWithoutDenied: a spelling that only starts like a denied place is no denied place', () => {
  const lookalike = ['/private/tmpx/bin', '/private/var/tmpx/bin', '/Users/Sharedx/bin', '/Volumesx/bin', '/private/var/foldersx/zz/yy/bin', '/nonexistent-temp-rootx/bin'].join(':');
  assert.equal(pathWithoutDenied(lookalike, { tmproot: '/nonexistent-temp-root' }), lookalike);
});

test('the program is found on the filtered PATH, and so is the one the test command\'s own PATH gives: a same-named file in a denied entry ahead of a working one does not shadow it', ROW, () => {
  const shadowDir = fresh('/private/tmp', 'sh');
  const viaLink = join(ALLOW, 'shadow-link');
  symlinkSync(shadowDir, viaLink);
  const workDir = '/usr/bin';
  put(join(shadowDir, 'true'));
  const working = '/usr/bin/true';
  const inherited = [shadowDir, viaLink, workDir].join(':');
  assert.equal(locateBin('true', { PATH: pathWithoutDenied(inherited, { tmproot: FAKE_TMP }) }), working);
  const path = testPath({ program: working, home: HOME, inherited, tmproot: FAKE_TMP });
  assert.equal(path, [workDir, '/bin'].join(':'));
  // Kept in the order given, after the program's own directory.
  const second = '/usr/libexec';
  assert.equal(testPath({ program: working, home: HOME, inherited: [second, shadowDir, workDir, viaLink, '/usr/sbin'].join(':'), tmproot: FAKE_TMP }), [workDir, second, '/usr/sbin', '/bin'].join(':'));
  // A denied spelling whose real path is allowed (a link under the denied root to a directory outside it): the spelling
  // alone gives EPERM under the profile, so the entry is left off — and a link spelled elsewhere to a denied place too.
  const spelled = join(FAKE_TMP, 'spelled-link');
  symlinkSync(second, spelled);
  assert.equal(testPath({ program: working, home: HOME, inherited: [spelled, second, '/usr/sbin'].join(':'), tmproot: FAKE_TMP }), [workDir, second, '/usr/sbin', '/bin'].join(':'));
});

// ── assertNodeReach, through the real process.execPath ────────────────────────────────────────────────────────────────────

test('assertNodeReach: the node this process runs on, copied under <temp root>/omelette-x/, is refused; under <temp root>/omeletteX/, /other/ and through a link from omelette-x it is not', ROW, () => {
  const original = realpathSync(process.execPath);
  const probe = (exe) => {
    const code = `import { assertNodeReach } from ${JSON.stringify(new URL('../core/seatbelt.mjs', import.meta.url).href)};
      try { assertNodeReach({ home: ${JSON.stringify(HOME)}, tmproot: ${JSON.stringify(BASE)} }); console.log('passes'); } catch (e) { console.log('refused: ' + e.message); }`;
    return spawnSync(exe, ['--input-type=module', '-e', code], { timeout: 5_000 }).stdout?.toString().trim();
  };
  const install = (dir) => {
    mkdirSync(join(dir, 'bin'), { recursive: true });
    copyFileSync(original, join(dir, 'bin', 'node'));
    execFileSync('/bin/chmod', ['755', join(dir, 'bin', 'node')], { timeout: 5_000 });
    return join(dir, 'bin', 'node');
  };
  const refused = probe(install(join(BASE, 'omelette-x')));
  assert.match(refused, /^refused: the node this server runs on has its prefix at .*omelette-x", under .*\/omelette-\* /, refused);
  assert.equal(probe(install(join(BASE, 'omeletteX'))), 'passes');
  assert.equal(probe(install(join(BASE, 'other'))), 'passes');
  assert.equal(probe(install(join(BASE, 'omelette'))), 'passes', 'no dash after omelette: not the profile\'s pattern');
  assert.equal(probe(install(join(BASE, 'other', 'omelette-y'))), 'passes', 'the profile\'s pattern is anchored at the temp root: a nested omelette- directory is not denied');
  // A link spelled under omelette-x to a node installed elsewhere: node resolves its own path, the prefix is the real one.
  mkdirSync(join(BASE, 'omelette-link', 'bin'), { recursive: true });
  symlinkSync(join(BASE, 'other', 'bin', 'node'), join(BASE, 'omelette-link', 'bin', 'node'));
  assert.equal(probe(join(BASE, 'omelette-link', 'bin', 'node')), 'passes');
});

test('assertNodeReach: every other place keeps its old message, the new rule adds only the omelette- one', () => {
  const T = '/private/var/folders/ab/cd0/T';
  assert.throws(() => assertNodeReach({ home: '/Users/x', prefix: '/private/tmp', binary: '/private/tmp/bin/node', tmproot: T }), /is or holds/, 'unchanged: /private/tmp');
  assert.throws(() => assertNodeReach({ home: '/Users/x', prefix: T, binary: `${T}/bin/node`, tmproot: T }), /is or holds/);
  assert.equal(assertNodeReach({ home: '/Users/x', prefix: '/Volumes/Ext/n', binary: '/Volumes/Ext/n/bin/node', tmproot: T }), undefined);
  assert.equal(assertNodeReach({ home: '/Users/x', prefix: '/usr/local', binary: '/usr/local/bin/node', tmproot: T }), undefined);
});

// ── the kernel as witness ─────────────────────────────────────────────────────────────────────────────────────────────────

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID }, timeout: 5_000 }).toString();
let nWork = 0;
/** A prepared run over a one-file work tree and a home under /private/tmp with the keychain dir. */
function runWorld() {
  const home = fresh('/private/tmp', 'home');
  mkdirSync(join(home, '.omelette'));
  const work = join(BASE, `kw${++nWork}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `kp${nWork}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const run = prepareTestRun({ cwd: work, patch, home });
  return { home, fleet: join(home, '.omelette'), run };
}
/** Whether `cat file` succeeds under profile B for `run` with `reach`. */
const reads = (w, reachFor, file) => spawnSync('/usr/bin/sandbox-exec', [...profileBArgs(w.run, { home: w.home, fleet: w.fleet, reach: reachFor }), '/bin/cat', file], { timeout: 5_000 }).status === 0;

test('the kernel agrees with the refusal: what toolchainReach refuses under the denied places the profile does not read, and what it passes (the copy, the node prefix\'s own bin) it does', KROW, () => {
  const w = runWorld();
  try {
    const tmproot = realpathSync(tmpdir());
    const base = nodeEnv({ home: w.home });
    const plain = { node: base.OMELETTE_REPRO_NODE, up: base.OMELETTE_REPRO_NODEUP };
    // under /private/tmp (outside the home): denied by the kernel and refused
    const dir = fresh('/private/tmp', 'k');
    const denied = put(join(dir, 'tool'), 'x\n');
    assert.equal(reads(w, plain, denied), false, 'premise: the profile does not read /private/tmp');
    assert.throws(() => toolchainReach({ home: w.home, binaries: [denied], base, copy: w.run.clone, tmproot }), /which lives under \/private\/tmp/);
    // in the copy: read, and passes
    const inCopy = put(join(w.run.clone, 'node_modules', '.bin', 'runner'), 'x\n');
    assert.equal(reads(w, plain, inCopy), true, 'premise: the profile re-allows the copy');
    assert.deepEqual(toolchainReach({ home: w.home, binaries: [inCopy], base, copy: w.run.clone, tmproot }), plain);
    // a second toolchain in the copy's run dir but outside the copy: denied by the kernel and refused
    const inTmp = put(join(w.run.tmp, 'x'), 'x\n');
    assert.equal(reads(w, plain, inTmp), true, 'premise: the run\'s own tmp is readable');
    // under the node prefix: bin read, lib/x not; the refusal follows the kernel
    const prefix = join(BASE, 'kernel-np');
    const nodeBin = put(join(prefix, 'bin', 'node'), 'x\n');
    const own = nodeEnv({ home: w.home, prefix, binary: nodeBin });
    const ownReach = { node: own.OMELETTE_REPRO_NODE, up: own.OMELETTE_REPRO_NODEUP };
    const npm = put(join(prefix, 'bin', 'npm'), 'x\n');
    const other = put(join(prefix, 'lib', 'other', 'x'), 'x\n');
    assert.equal(reads(w, ownReach, npm), true, 'premise: the node prefix\'s bin is re-allowed');
    assert.equal(reads(w, ownReach, other), false, 'premise: nothing else under the prefix is');
    assert.deepEqual(toolchainReach({ home: w.home, binaries: [npm], base: own, tmproot }), ownReach);
    assert.throws(() => toolchainReach({ home: w.home, binaries: [other], base: own, tmproot }), /which lives under/);
    // a node under <temp root>/omelette-x: refused by assertNodeReach, and the kernel denies it after NODE's allow
    const omelettePrefix = join(BASE, 'omelette-kernel-np');
    const omeletteBin = put(join(omelettePrefix, 'bin', 'node'), 'x\n');
    const o = nodeEnv({ home: w.home, prefix: omelettePrefix, binary: omeletteBin });
    assert.equal(reads(w, { node: o.OMELETTE_REPRO_NODE, up: o.OMELETTE_REPRO_NODEUP }, omeletteBin), false, 'premise: node cannot read its own prefix under omelette-*');
    assert.throws(() => assertNodeReach({ home: w.home, prefix: omelettePrefix, binary: omeletteBin, tmproot }), /omelette-\*/);
    // a node under <temp root>/omeletteX and /other: read by the kernel, not refused
    for (const name of ['omeletteX-kernel-np', 'other-kernel-np']) {
      const pre = join(BASE, name);
      const bin = put(join(pre, 'bin', 'node'), 'x\n');
      const e = nodeEnv({ home: w.home, prefix: pre, binary: bin });
      assert.equal(reads(w, { node: e.OMELETTE_REPRO_NODE, up: e.OMELETTE_REPRO_NODEUP }, bin), true, `premise: ${name}`);
      assert.equal(assertNodeReach({ home: w.home, prefix: pre, binary: bin, tmproot }), undefined, name);
    }
  } finally { discardRun(w.run); }
});

test('under profile B a same-named file in a denied PATH entry ahead of a working one fails; the PATH testPath builds and the program runTestCommand runs find the working one', KROW, async () => {
  const w = runWorld();
  try {
    const shadowDir = fresh('/private/tmp', 'kshadow');
    put(join(shadowDir, 'uname'), '#!/bin/sh\necho shadow\n');
    const base = nodeEnv({ home: w.home });
    const plain = { node: base.OMELETTE_REPRO_NODE, up: base.OMELETTE_REPRO_NODEUP };
    const sandboxed = (PATH) => spawnSync('/usr/bin/sandbox-exec', [...profileBArgs(w.run, { home: w.home, fleet: w.fleet, reach: plain }), '/usr/bin/env', `PATH=${PATH}`, 'uname'], { cwd: w.run.clone, timeout: 5_000 });
    const unfiltered = sandboxed(`${shadowDir}:/usr/bin`);
    assert.notEqual(unfiltered.status, 0, 'premise: the shadow is what the unfiltered PATH finds, and the profile does not read it');
    // The real thing: runTestCommand's own PATH, from process.env.PATH.
    const unit = {
      name: 'hrc', label: 'hrc', bin: { env: 'AGY_BIN', default: 'agy' }, catalog: { find: () => null, list: () => [] },
      tools: [],
    };
    void unit;
    const saved = process.env.PATH;
    process.env.PATH = `${shadowDir}:${saved}`;
    try {
      const spawned = [];
      const ctx = { spawn: async (o) => { spawned.push(o); return { code: 0, signal: null, killed: false, cancelled: false }; } };
      await runTestCommand(ctx, w.run, { args: ['/usr/bin/env', 'uname'], round: 1, timeoutMs: 5000, reach: plain, home: w.home, fleet: w.fleet });
      const path = spawned[0].extraEnv.PATH;
      assert.equal(path.split(':').includes(shadowDir), false, path);
      assert.equal(path.split(':').includes('/usr/bin'), true, path);
      const ok = sandboxed(path);
      assert.equal(ok.status, 0, ok.stderr?.toString());
      assert.equal(ok.stdout.toString().trim(), 'Darwin');
    } finally { process.env.PATH = saved; }
  } finally { discardRun(w.run); }
});

// ── through the tool: the toolchain classes of the spec ───────────────────────────────────────────────────────────────────

const homes = [];
after(() => { for (const h of homes) rmSync(h, { recursive: true, force: true }); });
const NO_DONE = { stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote a test\nDONE', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
const isAgy = (o) => o.args.includes('--output-format');
const RUNS = join(BASE, 'omelette-gemini-test');
const runs = () => (existsSync(RUNS) ? readdirSync(RUNS).filter((d) => d.startsWith('run-')) : []);
let nTool = 0;
/** A world over the real gemini unit with a stubbed spawn: the files tracked (`files`), the ignored directories (`ignored`) holding `untracked`. */
function tool({ files = {}, ignored = [], untracked = {} } = {}) {
  const home = realpathSync(mkdtempSync(join('/private/tmp', 'hr-c-thome-')));
  homes.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const work = join(BASE, `tw${++nTool}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  const write = (tree) => { for (const [p, c] of Object.entries(tree)) { mkdirSync(dirname(join(work, p)), { recursive: true }); writeFileSync(join(work, p), c, { mode: 0o755 }); } };
  write({ 'README.md': 'one\n', ...(ignored.length ? { '.gitignore': ignored.map((d) => `/${d}/\n`).join('') } : {}), ...files });
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  write(untracked);
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `tpatch${nTool}`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const spawns = [];
  const wrapped = { ...gemini, tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: async (o) => { spawns.push(o); return isAgy(o) ? NO_DONE : { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false }; } }) } : t)) };
  const rt = createUnitRuntime(wrapped, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: '/usr/bin/true' }, onResult: () => {} });
  const call = async (args = {}, vars = {}) => {
    const put2 = { OMELETTE_ALLOW_REPRO: '1', HOME: home, ...vars };
    const saved = Object.fromEntries(Object.keys(put2).map((k) => [k, process.env[k]]));
    for (const [k, v] of Object.entries(put2)) process.env[k] = v;
    try { return await rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'], ...args }); } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  };
  return { home, work, spawns, call };
}
const testRun = (w) => w.spawns.filter((o) => !isAgy(o));

test('through gemini_test: a venv whose python leads under a denied place, a deps runner whose shebang names one, and a deps runner linked out of the copy are refused before agy is spawned and leave no run behind', ROW, async () => {
  const before = runs();
  // The cache dir lies in a per-user temp area this file's TMPDIR does not cover (debt U1).
  for (const [parent, place] of [['/private/tmp', '/private/tmp'], ['/private/var/tmp', '/private/var/tmp'], [CACHE, dirname(CACHE)]]) {
    const dir = fresh(parent, 'tool');
    const py = put(join(dir, 'python3'), '#!/bin/sh\n');
    const interp = put(join(dir, 'interp'), '#!/bin/sh\n');
    const venv = tool({ ignored: ['.venv'], untracked: { '.venv/pyvenv.cfg': 'home = x\n', '.venv/bin/pytest': '#!/bin/sh\nexit 0\n' } });
    symlinkSync(py, join(venv.work, '.venv', 'bin', 'python'));
    const shebang = tool({ ignored: ['.venv'], untracked: { '.venv/bin/pytest': `#!${interp}\n` } });
    const linked = tool({ ignored: ['node_modules'], untracked: { 'node_modules/.bin/x': '#!/bin/sh\n' } });
    rmSync(join(linked.work, 'node_modules', '.bin', 'x'));
    symlinkSync(put(join(dir, 'x'), '#!/bin/sh\n'), join(linked.work, 'node_modules', '.bin', 'x'));
    for (const [label, w, args, named] of [
      ['venv python', venv, { deps: ['.venv'], testCommand: ['.venv/bin/pytest'] }, py],
      ['shebang interpreter', shebang, { deps: ['.venv'], testCommand: ['.venv/bin/pytest'] }, interp],
      ['link out of the copy', linked, { deps: ['node_modules'], testCommand: ['node_modules/.bin/x'] }, join(dir, 'x')],
    ]) {
      const r = await w.call(args);
      assert.equal(r.isError, true, `${place} ${label}: ${r.text}`);
      assert.ok(r.text.includes(`the test command needs ${JSON.stringify(named)}, which lives under ${place} — the test profile does not read it; install the toolchain elsewhere`), `${place} ${label}: ${r.text}`);
      assert.equal(w.spawns.length, 0, `${place} ${label}: nothing spawned`);
    }
  }
  assert.deepEqual(runs(), before, 'every refused call removed its run');
});

test('through gemini_test: a venv whose python is /usr/bin/python3 and a runner in the venv are not refused', ROW, async () => {
  const w = tool({ ignored: ['.venv'], untracked: { '.venv/pyvenv.cfg': 'home = /usr/bin\n', '.venv/bin/pytest': '#!/bin/sh\nexit 0\n' } });
  symlinkSync('/usr/bin/python3', join(w.work, '.venv', 'bin', 'python'));
  const r = await w.call({ deps: ['.venv'], testCommand: ['.venv/bin/pytest'] });
  assert.equal(r.isError, undefined, r.text);
  assert.ok(testRun(w)[0].args[0].endsWith('/.venv/bin/pytest'));
});

test('through gemini_test: shadows in denied PATH entries (spelled, through a link, by /tmp) neither refuse the call nor reach the test command', ROW, async () => {
  const shadowDir = fresh('/private/tmp', 'shadow');
  put(join(shadowDir, 'node'), '#!/bin/sh\nexit 1\n');
  const viaLink = join(ALLOW, 'node-link');
  symlinkSync(shadowDir, viaLink);
  const slashTmp = `/tmp/${shadowDir.split('/').pop()}`;
  const w = tool();
  const r = await w.call({}, { PATH: `${shadowDir}:${viaLink}:${slashTmp}:${process.env.PATH}` });
  assert.equal(r.isError, undefined, r.text);
  const [run] = testRun(w);
  assert.equal(run.args[0], realpathSync(process.execPath), 'the working node, not the shadow');
  const entries = run.extraEnv.PATH.split(':');
  for (const e of [shadowDir, viaLink, slashTmp]) assert.equal(entries.includes(e), false, `${e} in ${run.extraEnv.PATH}`);

});

// The plan's ruling: the lookup's filter drops the denied places, not the home — a bare name found under the home (nvm's npm) is
// what the reach exists for. This world's home lies under /private/tmp, itself a denied place (the tests' own layout): the entry
// is under the home and under a denied place at once.
test('through gemini_test: nvm\'s npm, a bare name found only on a PATH entry under the home, still runs when the home itself lies under a denied place', ROW, async () => {
  const n = tool();
  const nvm = join(n.home, '.nvm', 'versions', 'node', 'v20.0.0');
  put(join(nvm, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), '#!/usr/bin/env node\n');
  mkdirSync(join(nvm, 'bin'), { recursive: true });
  symlinkSync(realpathSync(process.execPath), join(nvm, 'bin', 'node'));
  symlinkSync('../lib/node_modules/npm/bin/npm-cli.js', join(nvm, 'bin', 'npm'));
  const keep = process.env.PATH.split(':').filter((e) => !/\/\.nvm\//.test(e)).join(':');
  const r = await n.call({ testCommand: ['npm', 'test'] }, { PATH: `${join(nvm, 'bin')}:${keep}` });
  assert.equal(r.isError, undefined, r.text);
  const [npmRun] = testRun(n);
  assert.equal(npmRun.args[0], join(nvm, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
});

test('through gemini_test: a deps runner with #!/usr/bin/env node passes when a shadow node in a denied entry comes first on PATH', ROW, async () => {
  const shadowDir = fresh('/private/tmp', 'env');
  put(join(shadowDir, 'node'), '#!/bin/sh\nexit 1\n');
  const w = tool({ ignored: ['node_modules'], untracked: { 'node_modules/.bin/runner': '#!/usr/bin/env node\n' } });
  const r = await w.call({ deps: ['node_modules'], testCommand: ['node_modules/.bin/runner'] }, { PATH: `${shadowDir}:${process.env.PATH}` });
  assert.equal(r.isError, undefined, r.text);
  const [run] = testRun(w);
  assert.ok(run.args[0].endsWith('/node_modules/.bin/runner'), run.args[0]);
  assert.equal(run.extraEnv.PATH.split(':').includes(shadowDir), false);
});

