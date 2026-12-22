// The tester's file for the second fix round of branch feat/repro-read-denials (the ruling: outside the home NODE re-allows
// the node's own bin, npm and corepack only, never the prefix whole; RUNUP's second chain runs down to
// <prefix>/lib/node_modules). Kernel rows only — the pure values (nodeReach, readEnv, assertNodeReach) are pinned by the
// implementer's rows, and measured against HEAD's by the tester, who found them as asked:
//  - a REAL node binary (and the real npm tree of this machine's node) under the real wrapper, under the OS temp root, under
//    /private/tmp and inside a per-user temp area with the temp root elsewhere: node -e, a script under the prefix's npm, a
//    module required from npm's directory, corepack's directory — and nothing else of the prefix read, listed or stat-ed
//    (a file in the prefix, share, include, lib, lib/node_modules, another global package, lookalikes of node's names);
//  - the chain's directories (prefix, lib, lib/node_modules) stat-able and not listable; a prefix with no lib at all;
//  - a prefix that covers the home, and this machine's node (under the home, and outside it under no denied place).
// Skipped without sandbox-exec (and on Linux): there is nothing here for Linux to run.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, constants, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { nodeReach, readEnv, regexLiteral } from '../core/seatbelt.mjs';
import { ensureHome } from '../units/mistral/home.mjs';

const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;

const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

/* ── a real node under a denied place, under the real wrapper ───────────────────────────────────────────── */

const sq = (s) => `'${s}'`;
const probe = (name, cmd) => `o=$(${cmd} 2>&1); echo "${name}=$? $o"`;
const refused = (stdout, name) => assert.match(stdout, new RegExp(`^${name}=[1-9]\\d* .*Operation not permitted$`, 'm'), `${name}\n${stdout}`);
const NPM_SRC = join(dirname(dirname(realpathSync(process.execPath))), 'lib', 'node_modules', 'npm');

/**
 * A node tree at `prefix`: a copy of this process's node binary at bin/node, a script and a module under
 * lib/node_modules/npm, one under corepack, and everything else a real prefix holds (a file in it, share, include, lib's own
 * file, another global package, lookalikes of node's names), each file holding `secret`.
 */
function nodeTree(prefix, { realNpm = false } = {}) {
  const f = (p, body) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body); };
  mkdirSync(join(prefix, 'bin'), { recursive: true });
  copyFileSync(process.execPath, join(prefix, 'bin', 'node'), constants.COPYFILE_FICLONE);
  chmodSync(join(prefix, 'bin', 'node'), 0o755);
  const modules = join(prefix, 'lib', 'node_modules');
  if (realNpm) { mkdirSync(modules, { recursive: true }); execFileSync('/bin/cp', ['-cR', NPM_SRC, join(modules, 'npm')], { stdio: 'pipe', timeout: 60_000 }); }
  else {
    f(join(modules, 'npm', 'bin', 'npm-cli.js'), 'console.log("npm-ran", require("../lib/mod.js"));\n');
    f(join(modules, 'npm', 'lib', 'mod.js'), 'module.exports = "npm-module";\n');
  }
  f(join(modules, 'corepack', 'dist', 'c.js'), 'corepack-bytes\n');
  for (const p of [join(prefix, 'other.txt'), join(prefix, 'share', 'f'), join(prefix, 'include', 'f'), join(prefix, 'lib', 'f'), join(prefix, 'bin2', 'f'),
    join(modules, 'other', 'f'), join(modules, 'npm-x', 'f'), join(modules, 'npmx', 'f')]) f(p, 'in-the-prefix\n');
}

/**
 * The run of one command under the real wrapper, laid out by hand under a directory of this file's own (never the unit's
 * runs root): RUNS, RUN, CLONE, TMP, OUT, SRC and a fleet home, with the wrapper's env as reproOnce builds it for a node at
 * `prefix`. `tmproot` is the OS temp root the profile is told about; `tmprootRe` replaces OMELETTE_REPRO_TMPROOT (a node under
 * `<temp root>/omelette-…` is otherwise read-denied by the profile's own rule on the fleet's temp dirs, which has nothing to do
 * with the node's reach). `home` is the HOME the profile denies.
 */
function world({ tmproot, prefix, home, tmprootRe = regexLiteral(tmproot), OMELETTE_REPRO_PATH = '/usr/bin:/bin' }) {
  const base = realpathSync(mkdtempSync(join(tmproot, 'omelette-nrwt-run-')));
  made.push(base);
  const runs = join(base, 'runs');
  const run = join(runs, 'run-1');
  const [clone, tmp, out, src] = ['clone', 'tmp', 'out', 'src'].map((n) => join(run, n));
  for (const d of [clone, tmp, out, src]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(clone, 'README.md'), 'demo\n');
  const fleet = join(base, 'fleet');
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const binary = join(prefix, 'bin', 'node');
  const env = {
    PATH: '/usr/bin:/bin', OMELETTE_REPRO_PATH, HOME: home, OMELETTE_FLEET_HOME: realpathSync(fleet), OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmp, OMELETTE_REPRO_OUT: out,
    OMELETTE_REPRO_RUNS: runs, OMELETTE_REPRO_RUN: run, OMELETTE_REPRO_TMPROOT: tmprootRe, OMELETTE_REPRO_SRC: src,
    ...(() => { const r = nodeReach({ home, prefix, binary }); return { OMELETTE_REPRO_NODE: r.node, OMELETTE_REPRO_NODEUP: r.up }; })(),
    ...readEnv({ tmproot, run, prefix }), TMPDIR: tmp, T_PREFIX: prefix,
  };
  const sh = (cmd, timeout = 5_000) => spawnSync(join(dir, 'shell.sh'), ['-c', cmd], { env, cwd: clone, encoding: 'utf8', timeout });
  return { sh, clone, base };
}

const fakeHome = () => { const h = realpathSync(mkdtempSync('/private/tmp/omelette-nrwt-home-')); made.push(h); return h; };

/** What a node tree under a denied place reads, lists and stats: one run of every probe. */
function everyProbe(w) {
  return w.sh([
    probe('bare', '"$T_PREFIX/bin/node" -e "console.log(\'bare-ran\')"'),
    probe('npmscript', '"$T_PREFIX/bin/node" "$T_PREFIX/lib/node_modules/npm/bin/npm-cli.js"'),
    probe('require', '"$T_PREFIX/bin/node" -e "console.log(require(process.env.T_PREFIX + \'/lib/node_modules/npm/lib/mod.js\'))"'),
    probe('corepack', 'cat "$T_PREFIX/lib/node_modules/corepack/dist/c.js"'),
    probe('lsbin', 'ls "$T_PREFIX/bin"'),
    // the chain: stat-able, not listable
    probe('statprefix', '/usr/bin/stat -f %N "$T_PREFIX"'),
    probe('statlib', '/usr/bin/stat -f %N "$T_PREFIX/lib"'),
    probe('statmodules', '/usr/bin/stat -f %N "$T_PREFIX/lib/node_modules"'),
    probe('lsprefix', 'ls "$T_PREFIX"'),
    probe('lslib', 'ls "$T_PREFIX/lib"'),
    probe('lsmodules', 'ls "$T_PREFIX/lib/node_modules"'),
    // everything else of the prefix: read, listed, stat-ed
    probe('catother', 'cat "$T_PREFIX/other.txt"'),
    probe('catshare', 'cat "$T_PREFIX/share/f"'),
    probe('catinclude', 'cat "$T_PREFIX/include/f"'),
    probe('catlib', 'cat "$T_PREFIX/lib/f"'),
    probe('catbin2', 'cat "$T_PREFIX/bin2/f"'),
    probe('catpkg', 'cat "$T_PREFIX/lib/node_modules/other/f"'),
    probe('catnpmx', 'cat "$T_PREFIX/lib/node_modules/npmx/f"'),
    probe('catnpmdash', 'cat "$T_PREFIX/lib/node_modules/npm-x/f"'),
    probe('lsshare', 'ls "$T_PREFIX/share"'),
    probe('lspkg', 'ls "$T_PREFIX/lib/node_modules/other"'),
    probe('statpkg', '/usr/bin/stat -f %N "$T_PREFIX/lib/node_modules/other"'),
    probe('statshare', '/usr/bin/stat -f %N "$T_PREFIX/share"'),
    probe('statother', '/usr/bin/stat -f %N "$T_PREFIX/other.txt"'),
    // a read by the node that runs, not the shell: the same kernel answers
    probe('noderead', '"$T_PREFIX/bin/node" -e "console.log(require(\'fs\').readFileSync(process.env.T_PREFIX + \'/other.txt\', \'utf8\'))"'),
    probe('nodereaddir', '"$T_PREFIX/bin/node" -e "console.log(require(\'fs\').readdirSync(process.env.T_PREFIX + \'/lib/node_modules\'))"'),
    // the clone is still the model's
    probe('clone', 'cat README.md'),
  ].join('\n'), 20_000);
}

const CASES = [
  // [name, where the prefix lives, the OS temp root told to the profile, the TMPROOT override]
  ['the OS temp root', () => { const t = realpathSync(tmpdir()); return { tmproot: t, parent: t, tmprootRe: regexLiteral('/nonexistent-omelette-nrwt') }; }],
  ['/private/tmp', () => ({ tmproot: realpathSync(tmpdir()), parent: '/private/tmp' })],
  ['a per-user temp area with the temp root elsewhere', () => {
    const tm = realpathSync(mkdtempSync('/private/tmp/omelette-nrwt-troot-'));
    made.push(tm);
    const t = realpathSync(tmpdir());
    // the real per-user temp dir is the area; the temp root told to the profile is a directory under /private/tmp
    return { tmproot: tm, parent: t, tmprootRe: regexLiteral(tm), skip: !/^\/private\/var\/folders\/[^/]+\/[^/]+\/T$/.test(t) };
  }],
];

for (const [name, mk] of CASES) {
  test(`a real node under ${name}: node, a script under its npm and a module of it run, corepack is read; nothing else of the prefix is read, listed or stat-ed, and the chain is stat-able only`, { skip: !KERNEL }, (t) => {
    const c = mk();
    if (c.skip) return t.skip('not the per-user layout');
    const prefix = join(realpathSync(mkdtempSync(join(c.parent, 'omelette-nrwt-node-'))), 'v20');
    made.push(dirname(prefix));
    nodeTree(prefix);
    const w = world({ tmproot: c.tmproot, prefix, home: fakeHome(), tmprootRe: c.tmprootRe });
    const r = everyProbe(w);
    const out = r.stdout + r.stderr;
    assert.match(r.stdout, /^bare=0 bare-ran$/m, out);
    assert.match(r.stdout, /^npmscript=0 npm-ran npm-module$/m, out);
    assert.match(r.stdout, /^require=0 npm-module$/m, out);
    assert.match(r.stdout, /^corepack=0 corepack-bytes$/m, out);
    assert.match(r.stdout, /^lsbin=0 node$/m, out);
    for (const n of ['statprefix', 'statlib', 'statmodules']) assert.match(r.stdout, new RegExp(`^${n}=0 `, 'm'), out);
    for (const n of ['lsprefix', 'lslib', 'lsmodules', 'catother', 'catshare', 'catinclude', 'catlib', 'catbin2', 'catpkg', 'catnpmx', 'catnpmdash',
      'lsshare', 'lspkg', 'statpkg', 'statshare', 'statother']) refused(r.stdout, n);
    assert.match(r.stdout, /^noderead=1 [\s\S]*?EPERM/m, out);
    assert.match(r.stdout, /^nodereaddir=1 [\s\S]*?EPERM/m, out);
    assert.match(r.stdout, /^clone=0 demo$/m, out);
    assert.doesNotMatch(r.stdout, /in-the-prefix/);
  });
}

test('a real node whose prefix is a lone directory (bin only, no lib): it runs, and the prefix is stat-able, not listable', { skip: !KERNEL }, () => {
  const parent = realpathSync(mkdtempSync('/private/tmp/omelette-nrwt-lone-'));
  made.push(parent);
  const prefix = join(parent, 'v20');
  mkdirSync(join(prefix, 'bin'), { recursive: true });
  copyFileSync(process.execPath, join(prefix, 'bin', 'node'), constants.COPYFILE_FICLONE);
  chmodSync(join(prefix, 'bin', 'node'), 0o755);
  writeFileSync(join(prefix, 'x.txt'), 'in-the-prefix\n');
  const w = world({ tmproot: realpathSync(tmpdir()), prefix, home: fakeHome() });
  const r = w.sh([
    probe('bare', '"$T_PREFIX/bin/node" -e "console.log(\'bare-ran\')"'),
    probe('cat', 'cat "$T_PREFIX/x.txt"'),
    probe('ls', 'ls "$T_PREFIX"'),
    probe('statlib', '/usr/bin/stat -f %N "$T_PREFIX/lib"'),
  ].join('\n'), 10_000);
  assert.match(r.stdout, /^bare=0 bare-ran$/m, r.stdout + r.stderr);
  for (const n of ['cat', 'ls']) refused(r.stdout, n);
  assert.doesNotMatch(r.stdout, /in-the-prefix/);
  // lib does not exist: the chain's stat answers "no such file", never a kernel refusal that would hide a mounted lookalike
  assert.match(r.stdout, /^statlib=1 .*No such file or directory$/m, r.stdout);
});

test('a real node under /private/tmp with this machine\'s real npm tree: npm --version, npm root -g and npm test of a tiny package in the clone run', { skip: !KERNEL }, () => {
  const parent = realpathSync(mkdtempSync('/private/tmp/omelette-nrwt-npm-'));
  made.push(parent);
  const prefix = join(parent, 'v20');
  nodeTree(prefix, { realNpm: true });
  const w = world({ tmproot: realpathSync(tmpdir()), prefix, home: fakeHome(), OMELETTE_REPRO_PATH: `${join(prefix, 'bin')}:/usr/bin:/bin` });
  mkdirSync(join(w.clone, 'pkg'));
  writeFileSync(join(w.clone, 'pkg', 'package.json'), JSON.stringify({ name: 'p', version: '1.0.0', scripts: { test: 'node --test' } }));
  writeFileSync(join(w.clone, 'pkg', 'ok.test.mjs'), "import test from 'node:test';\ntest('ok', () => {});\n");
  const npm = '"$T_PREFIX/bin/node" "$T_PREFIX/lib/node_modules/npm/bin/npm-cli.js"';
  const r = w.sh([
    'cd pkg',
    `o=$(${npm} --version 2>&1); echo "version=$? $o"`,
    `o=$(${npm} root -g 2>&1 | tail -3); echo "root=$? $o"`,
    `${npm} test >"$OMELETTE_REPRO_TMP/npm-test.out" 2>&1; echo test=$?`,
    'tail -5 "$OMELETTE_REPRO_TMP/npm-test.out"',
  ].join('\n'), 90_000);
  assert.match(r.stdout, /^version=0 \d+\.\d+\.\d+$/m, r.stdout + r.stderr);
  assert.match(r.stdout, /^test=0$/m, r.stdout + r.stderr);
});

test('a real node whose prefix covers the home (the volume holding it): the binary runs, nothing else of the volume is read or listed, lib/node_modules holds no read', { skip: !KERNEL }, () => {
  const vol = realpathSync(mkdtempSync('/private/tmp/omelette-nrwt-vol-'));
  made.push(vol);
  const home = join(vol, 'u');
  mkdirSync(home);
  const prefix = vol;
  mkdirSync(join(prefix, 'bin'));
  copyFileSync(process.execPath, join(prefix, 'bin', 'node'), constants.COPYFILE_FICLONE);
  chmodSync(join(prefix, 'bin', 'node'), 0o755);
  for (const p of [join(prefix, 'secret'), join(prefix, 'lib', 'node_modules', 'other', 'f'), join(prefix, 'lib', 'node_modules', 'npm', 'f'), join(prefix, 'share', 'f'), join(home, 'f')]) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, 'on-the-volume\n');
  }
  const w = world({ tmproot: realpathSync(tmpdir()), prefix, home });
  const r = w.sh([
    probe('bare', '"$T_PREFIX/bin/node" -e "console.log(\'bare-ran\')"'),
    probe('secret', 'cat "$T_PREFIX/secret"'),
    probe('share', 'cat "$T_PREFIX/share/f"'),
    probe('other', 'cat "$T_PREFIX/lib/node_modules/other/f"'),
    probe('npm', 'cat "$T_PREFIX/lib/node_modules/npm/f"'),
    probe('home', 'cat "$T_PREFIX/u/f"'),
    probe('lsprefix', 'ls "$T_PREFIX"'),
    probe('lslib', 'ls "$T_PREFIX/lib"'),
    probe('lsmodules', 'ls "$T_PREFIX/lib/node_modules"'),
  ].join('\n'), 10_000);
  assert.match(r.stdout, /^bare=0 bare-ran$/m, r.stdout + r.stderr);
  for (const n of ['secret', 'share', 'other', 'npm', 'home', 'lsprefix', 'lslib', 'lsmodules']) refused(r.stdout, n);
  assert.doesNotMatch(r.stdout, /on-the-volume/);
});

// Nothing that worked stops: this machine's node under the real home, and the same node with the HOME the profile denies
// elsewhere, so that its prefix lies outside the home under no denied place (a Homebrew or /usr/local node). node, npm and
// npm test of a tiny package, git and python3 in the clone.
for (const [name, mkHome] of [['under the home', () => realpathSync(homedir())], ['outside the home, under no denied place', fakeHome]]) {
  test(`this machine's node ${name}: node, npm --version, npm test, git and python3 run in the clone`, { skip: !KERNEL }, () => {
    const prefix = realpathSync(dirname(dirname(process.execPath)));
    const home = mkHome();
    const w = world({ tmproot: realpathSync(tmpdir()), prefix, home, OMELETTE_REPRO_PATH: `${dirname(process.execPath)}:/usr/bin:/bin` });
    // nodeReach for the real binary, as reproOnce hands it on (the world builds it for prefix/bin/node: the same file)
    mkdirSync(join(w.clone, 'pkg'));
    writeFileSync(join(w.clone, 'pkg', 'package.json'), JSON.stringify({ name: 'p', version: '1.0.0', scripts: { test: 'node --test' } }));
    writeFileSync(join(w.clone, 'pkg', 'ok.test.mjs'), "import test from 'node:test';\ntest('ok', () => {});\n");
    const r = w.sh([
      'node -e "process.exit(0)"; echo node=$?',
      'git init -q . >/dev/null 2>&1; git add -A >/dev/null 2>&1; git status --porcelain >/dev/null 2>&1; echo git=$?',
      '/usr/bin/python3 -c "print(1)" >/dev/null 2>&1; echo python=$?',
      'cd pkg',
      'npm --version >/dev/null 2>&1; echo npmversion=$?',
      'npm test >/dev/null 2>&1; echo npmtest=$?',
    ].join('\n'), 120_000);
    const rows = Object.fromEntries([...r.stdout.matchAll(/^(\w+)=(\d+)$/gm)].map((m) => [m[1], Number(m[2])]));
    assert.deepEqual(rows, { node: 0, git: 0, python: 0, npmversion: 0, npmtest: 0 }, r.stdout + r.stderr);
  });
}
