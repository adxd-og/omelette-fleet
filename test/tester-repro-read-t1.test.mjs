// The tester's file for Task 1 of the repro read denials (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-repro-read-denials-design.md,
// plan git show 376fc0a:docs/superpowers/plans/2026-11-28-repro-read-denials.md). Only what the implementer's rows leave open:
//  - the pure helpers' boundaries (a lookalike place, a run under /Volumes, a missing path),
//  - spec «A failure even if it works»: a node installed under a denied place that ran before and no longer does —
//    a real node binary, run under the real wrapper, running a script that lives under its own prefix (what npm is).
// Kernel rows skip without sandbox-exec (and on Linux); the pure rows run everywhere.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNUP_NONE, readDenied, readEnv, runUp, tempReadRoot } from '../core/seatbelt.mjs';
import { ensureHome } from '../units/mistral/home.mjs';
import { nodeEnv, prepareClone, regexLiteral, removeRun, runsRoot } from '../units/mistral/repro.mjs';

const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;

const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

/* ── the pure helpers ───────────────────────────────────────────────────────────────────────────────────── */

test('tempReadRoot: only the per-user layout /private/var/folders/<a>/<b>/T is read by its parent; any other root, and a lookalike, by itself', () => {
  assert.equal(tempReadRoot('/private/var/folders/ab/cd0/T'), '/private/var/folders/ab/cd0');
  for (const t of ['/private/var/folders/ab/cd0/T/x', '/private/var/folders/ab/cd0/Tx', '/private/var/folders/ab/c/d/T', '/private/var/folders/T', '/private/tmp/x', '/var/folders/ab/cd0/T']) {
    assert.equal(tempReadRoot(t), t, t);
  }
});

test('runUp: a place that only starts with a denied name is not that place; a run under /Volumes, /Users/Shared or /private/var/tmp is chained from it', () => {
  assert.equal(runUp({ tmproot: '/t', run: '/private/tmpx/r/run-1' }), RUNUP_NONE);
  assert.equal(runUp({ tmproot: '/t', run: '/Volumesx/r/run-1' }), RUNUP_NONE);
  assert.equal(runUp({ tmproot: '/t', run: '/Volumes/D/r/run-1' }), '^(/Volumes|/Volumes/D|/Volumes/D/r|/Volumes/D/r/run-1)$');
  assert.equal(runUp({ tmproot: '/t', run: '/Users/Shared/r' }), '^(/Users/Shared|/Users/Shared/r)$');
  assert.equal(runUp({ tmproot: '/t', run: '/private/var/tmp/r/run-1' }), '^(/private/var/tmp|/private/var/tmp/r|/private/var/tmp/r/run-1)$');
  // a run that IS a denied place: itself alone, nothing above it
  assert.equal(runUp({ tmproot: '/t', run: '/Volumes' }), '^(/Volumes)$');
});

test('runUp: a run that is not an absolute string throws, naming it', () => {
  for (const run of ['r/run-1', '', undefined, null, 7]) assert.throws(() => runUp({ tmproot: '/t', run }), /absolute run/, String(run));
  assert.throws(() => runUp({ tmproot: undefined, run: '/r' }), /absolute tmproot/);
});

test('readEnv: a run outside every denied place still names the denied part of the temp root, and a regex nothing matches', () => {
  assert.deepEqual(readEnv({ tmproot: '/private/var/folders/ab/cd0/T', run: '/elsewhere/run-1', prefix: '/usr/local' }), {
    OMELETTE_REPRO_TMPREAD: '/private/var/folders/ab/cd0', OMELETTE_REPRO_RUNUP: RUNUP_NONE,
  });
  assert.equal(readDenied('/private/var/folders/ab/cd0/T')[0], '/private/var/folders/ab/cd0');
});

/* ── a node under a denied place, under the real profile ────────────────────────────────────────────────── */

/**
 * A real run of a fresh git repo and the repro wrapper's env for it, as reproOnce builds it, with NODE naming
 * `prefix` (a copy of this process's node binary at `prefix/bin/node`, and a script at
 * `prefix/lib/node_modules/npm/bin/npm-cli.js`, which is where npm lives).
 */
function runWithNodeAt(where, tag) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `t1-read-${tag}-`)));
  const src = join(base, 'src');
  mkdirSync(src);
  const git = (...a) => execFileSync('git', ['-C', src, ...a], { stdio: 'pipe' });
  git('init', '-q');
  writeFileSync(join(src, 'README.md'), 'demo\n');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'one');
  const holder = realpathSync(mkdtempSync(join(where, `t1-read-node-${tag}-`)));
  made.push(holder);
  const prefix = join(holder, 'v20');
  mkdirSync(join(prefix, 'bin'), { recursive: true });
  mkdirSync(join(prefix, 'lib', 'node_modules', 'npm', 'bin'), { recursive: true });
  copyFileSync(process.execPath, join(prefix, 'bin', 'node'));
  chmodSync(join(prefix, 'bin', 'node'), 0o755);
  writeFileSync(join(prefix, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), 'console.log("npm-ran");\n');
  const home = realpathSync(homedir());
  const run = prepareClone({ cwd: src });
  const fleet = join(base, 'fleet');
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const env = {
    PATH: '/usr/bin:/bin', HOME: home, OMELETTE_FLEET_HOME: realpathSync(fleet), OMELETTE_REPRO_CLONE: run.clone, OMELETTE_REPRO_TMP: run.tmp,
    OMELETTE_REPRO_OUT: run.out, OMELETTE_REPRO_RUNS: realpathSync(runsRoot()), OMELETTE_REPRO_RUN: run.runDir,
    OMELETTE_REPRO_TMPROOT: regexLiteral(realpathSync(tmpdir())), OMELETTE_REPRO_SRC: realpathSync(run.top),
    ...nodeEnv({ home, prefix, binary: join(prefix, 'bin', 'node') }),
    ...readEnv({ tmproot: realpathSync(tmpdir()), run: realpathSync(run.runDir), prefix }), TMPDIR: run.tmp, T_PREFIX: prefix,
  };
  const sh = (cmd) => spawnSync(join(dir, 'shell.sh'), ['-c', cmd], { env, cwd: run.clone, encoding: 'utf8', timeout: 5000 });
  const done = () => { removeRun(run.runDir); rmSync(base, { recursive: true, force: true }); };
  return { sh, done, prefix, holder };
}

// Spec, «A failure even if it works»: «A node installed under a denied place that ran before and no longer does».
// node resolves a script's real path component by component (lstat), the directories above the prefix included;
// NODEUP only chains from HOME, so nothing lets a node outside HOME stat the way down to its own prefix.
for (const [name, where] of [['/private/tmp', '/private/tmp'], ['the OS temp root', tmpdir()]]) {
  test(`a node under ${name} (outside HOME) runs a script that lives under its own prefix, as it did before the read denials; the dir beside the prefix is still not read`, { skip: !KERNEL }, () => {
    const w = runWithNodeAt(where, name === '/private/tmp' ? 'ptmp' : 'troot');
    try {
      const bare = w.sh('"$T_PREFIX/bin/node" -e "console.log(\'bare-ran\')"');
      assert.match(bare.stdout, /bare-ran/, bare.stdout + bare.stderr);
      const script = w.sh('"$T_PREFIX/bin/node" "$T_PREFIX/lib/node_modules/npm/bin/npm-cli.js"');
      assert.match(script.stdout, /npm-ran/, script.stdout + script.stderr);
      assert.equal(script.status, 0, script.stderr);
      const beside = w.sh('ls "$T_PREFIX/.."');
      assert.notEqual(beside.status, 0, 'the dir that holds the prefix stays unlistable');
      assert.match(beside.stdout + beside.stderr, /Operation not permitted/);
    } finally { w.done(); }
  });
}

/* ── the older denies, one at a time, where no new rule shadows them ─────────────────────────────────────── */

// Second pass. The older read denies of SRC, FLEET and OUT were measured by rows whose fixtures lie under the OS temp
// root; the temp-root deny now covers those places too, so dropping the older rule left every such row green (mutation
// check). Here the three parameters name directories of this checkout — outside the temp root, /private/tmp and the
// other denied places on any machine whose checkout is not under one of them — so each older rule is the only one that
// can refuse the read.
const ROOT = realpathSync(dirname(dirname(fileURLToPath(import.meta.url))));
const underDenied = readDenied(realpathSync(tmpdir())).some((p) => ROOT === p || ROOT.startsWith(`${p}/`));

test('SRC, FLEET and OUT are each refused by their own rule when they lie outside every place the temp-root deny covers; a file beside them is read', { skip: !KERNEL || underDenied }, () => {
  const w = runWithEnv({ OMELETTE_REPRO_SRC: join(ROOT, 'core'), OMELETTE_FLEET_HOME: join(ROOT, 'units'), OMELETTE_REPRO_OUT: join(ROOT, 'hooks') });
  try {
    const r = w.sh([
      `o=$(cat ${JSON.stringify(join(ROOT, 'package.json'))} 2>&1); echo "control=$? $(echo "$o" | head -c 12)"`,
      `o=$(cat ${JSON.stringify(join(ROOT, 'core', 'seatbelt.mjs'))} 2>&1); echo "src=$? $o"`,
      `o=$(cat ${JSON.stringify(join(ROOT, 'units', 'mistral', 'repro.sb'))} 2>&1); echo "fleet=$? $o"`,
      `o=$(cat ${JSON.stringify(join(ROOT, 'hooks', 'omelette-guard.mjs'))} 2>&1); echo "out=$? $o"`,
    ].join('\n'));
    assert.match(r.stdout, /^control=0 /m, r.stdout + r.stderr);
    for (const name of ['src', 'fleet', 'out']) assert.match(r.stdout, new RegExp(`^${name}=[1-9]\\d* .*Operation not permitted$`, 'm'), `${name}\n${r.stdout}`);
  } finally { w.done(); }
});

// The release's re-review: the read denies of RUNS and of TMPROOT/omelette- were isolated only by rows whose fixtures
// lie in the per-user temp area, which the static rule now covers whatever TMPREAD is. Here RUNS and TMPROOT name
// directories of this checkout (`units`, and `mods`, which holds `omelette-fleet`), so each rule alone can refuse.
test('RUNS and TMPROOT/omelette- are each refused by their own rule when they lie outside every denied place; a file beside them is read', { skip: !KERNEL || underDenied }, () => {
  const w = runWithEnv({ OMELETTE_REPRO_RUNS: join(ROOT, 'units'), OMELETTE_REPRO_RUN: join(ROOT, 'units', 'mistral'), OMELETTE_REPRO_TMPROOT: regexLiteral(join(ROOT, 'mods')) });
  try {
    const r = w.sh([
      `o=$(cat ${JSON.stringify(join(ROOT, 'package.json'))} 2>&1); echo "control=$? $(echo "$o" | head -c 12)"`,
      `o=$(cat ${JSON.stringify(join(ROOT, 'units', 'gemini', 'models.js'))} 2>&1); echo "runs=$? $o"`,
      `o=$(cat ${JSON.stringify(join(ROOT, 'mods', 'omelette-fleet', '.claude-plugin', 'plugin.json'))} 2>&1); echo "omelette=$? $o"`,
    ].join('\n'));
    assert.match(r.stdout, /^control=0 /m, r.stdout + r.stderr);
    for (const name of ['runs', 'omelette']) assert.match(r.stdout, new RegExp(`^${name}=[1-9]\\d* .*Operation not permitted$`, 'm'), `${name}\n${r.stdout}`);
  } finally { w.done(); }
});

/** A real run of a fresh git repo under the real wrapper with the default node; `over` replaces names of the wrapper's env. */
function runWithEnv(over) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 't1-read-env-')));
  const src = join(base, 'src');
  mkdirSync(src);
  const git = (...a) => execFileSync('git', ['-C', src, ...a], { stdio: 'pipe' });
  git('init', '-q');
  writeFileSync(join(src, 'README.md'), 'demo\n');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'one');
  const home = realpathSync(mkdtempSync(join(tmpdir(), 't1-read-home-')));
  const run = prepareClone({ cwd: src });
  const fleet = join(base, 'fleet');
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const env = {
    PATH: '/usr/bin:/bin', HOME: home, OMELETTE_FLEET_HOME: realpathSync(fleet), OMELETTE_REPRO_CLONE: run.clone, OMELETTE_REPRO_TMP: run.tmp,
    OMELETTE_REPRO_OUT: run.out, OMELETTE_REPRO_RUNS: realpathSync(runsRoot()), OMELETTE_REPRO_RUN: run.runDir,
    OMELETTE_REPRO_TMPROOT: regexLiteral(realpathSync(tmpdir())), OMELETTE_REPRO_SRC: realpathSync(run.top),
    ...nodeEnv({ home }), ...readEnv({ tmproot: realpathSync(tmpdir()), run: realpathSync(run.runDir) }), TMPDIR: run.tmp, ...over,
  };
  const sh = (cmd) => spawnSync(join(dir, 'shell.sh'), ['-c', cmd], { env, cwd: run.clone, encoding: 'utf8', timeout: 5000 });
  const done = () => { removeRun(run.runDir); rmSync(base, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); };
  return { sh, done };
}

/* ── the widening exposes the chain and nothing beside it ──────────────────────────────────────────────── */

// Fix round 1: RUNUP also holds the directories down to the node's prefix (since the narrowing of NODE, on down to its
// lib/node_modules); this row probes the ones down to the prefix's parent. Each is stat-able; none is
// listable; a sibling of the prefix and a sibling of its parent (a lookalike name included) are neither stat-able nor listable.
for (const [name, where, tag] of [['/private/tmp', '/private/tmp', 'ptmp'], ['the OS temp root', tmpdir(), 'troot']]) {
  test(`a node prefix under ${name}: the directories down to its parent are stat-able and not listable; a sibling of the prefix and a sibling of its parent are neither`, { skip: !KERNEL }, () => {
    const w = runWithNodeAt(where, `${tag}-beside`);
    const beside = `${w.holder}-beside`;
    const sibling = join(w.holder, 'v21');
    mkdirSync(beside);
    mkdirSync(sibling);
    writeFileSync(join(beside, 'f'), 'beside-parent\n');
    writeFileSync(join(sibling, 'f'), 'beside-prefix\n');
    made.push(beside);
    const q = (s) => `'${s}'`;
    const probe = (n, cmd) => `o=$(${cmd} 2>&1); echo "${n}=$? $o"`;
    try {
      const r = w.sh([
        probe('statholder', `/usr/bin/stat -f %N ${q(w.holder)}`),
        probe('statwhere', `/usr/bin/stat -f %N ${q(realpathSync(where))}`),
        probe('lsholder', `ls ${q(w.holder)}`),
        probe('lswhere', `ls ${q(realpathSync(where))}`),
        probe('statsibling', `/usr/bin/stat -f %N ${q(sibling)}`),
        probe('catsibling', `cat ${q(join(sibling, 'f'))}`),
        probe('statbeside', `/usr/bin/stat -f %N ${q(beside)}`),
        probe('lsbeside', `ls ${q(beside)}`),
        probe('catbeside', `cat ${q(join(beside, 'f'))}`),
      ].join('\n'));
      for (const n of ['statholder', 'statwhere']) assert.match(r.stdout, new RegExp(`^${n}=0 `, 'm'), r.stdout + r.stderr);
      for (const n of ['lsholder', 'lswhere', 'statsibling', 'catsibling', 'statbeside', 'lsbeside', 'catbeside']) {
        assert.match(r.stdout, new RegExp(`^${n}=[1-9]\\d* .*Operation not permitted$`, 'm'), `${n}\n${r.stdout}${r.stderr}`);
      }
      assert.doesNotMatch(r.stdout, /beside-parent|beside-prefix/);
    } finally { w.done(); }
  });
}
