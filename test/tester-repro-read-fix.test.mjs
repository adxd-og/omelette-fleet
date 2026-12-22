// The tester's file for the release's fix round on branch feat/repro-read-denials (spec
// git show 376fc0a:docs/superpowers/specs/2026-11-28-repro-read-denials-design.md and the round's two rulings): finding A, every per-user temp
// area (/private/var/folders/<a>/<b>) denied by repro.sb's own static rule whatever the temp root, with the metadata chain of
// runUp agreeing; finding B, assertNodeReach. Only what the implementer's rows leave open:
//  - assertNodeReach's string-prefix lookalikes (a prefix that is the leading text of a place, not its parent), a prefix equal
//    to the home or `/`, and a prefix under a per-user temp area, which passes;
//  - the kernel with a temp root that is not the per-user layout (a directory inside the real per-user temp dir): other
//    programs' temp files, the per-user dir, its parent and the cache dir beside it and a system area are neither read nor
//    listed, while node (a script, `node --test`, realpath), git, python3 and npm run in the clone and the adapter's own
//    chmod and rm through the wrapper work — what the chain from <a>/<b> down is for;
//  - the same temp root with a node prefix inside the per-user area but outside the temp root: it runs, its parent is
//    stat-able, nothing else of the area is.
// Kernel rows skip without sandbox-exec (and on Linux); the pure rows run everywhere.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { assertNodeReach } from '../core/seatbelt.mjs';
import { ensureHome } from '../units/mistral/home.mjs';
import { clearRun, fixModes, nodeEnv, pathEnv, prepareClone, readEnv, regexLiteral, removeRun } from '../units/mistral/repro.mjs';

const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;

const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

/* ── assertNodeReach's boundaries ───────────────────────────────────────────────────────────────────────── */

test('assertNodeReach: a prefix that only starts like a denied place or an ancestor of one is not it; a prefix equal to the home, or `/`, re-allows the binary alone; one inside a per-user temp area passes', () => {
  const home = '/Users/x';
  const T = '/private/var/folders/ab/cd0/T';
  const check = (prefix, tmproot = T, h = home) => assertNodeReach({ home: h, prefix, binary: `${prefix === '/' ? '' : prefix}/bin/node`, tmproot });
  for (const prefix of [
    '/private/tmpx', '/Volumesx', '/Users/Sharedx', '/private/var/tmpx', '/private/var/foldersx',
    // the leading text of a place's name: not a directory that holds it
    '/private/t', '/private/var/tm', '/Vol', '/Users/Share', '/private/var/fold',
    // under a denied place, or under a per-user temp area: the node's own tree
    '/private/tmp/node', '/Volumes/Ext', '/Users/Shared/node', '/private/var/tmp/node', '/private/var/folders/zz/yy/T/node', '/private/var/folders/ab/cd0/T/node',
  ]) {
    assert.equal(check(prefix), undefined, prefix);
    assert.equal(check(prefix, '/t'), undefined, `${prefix} (tmproot /t)`);
  }
  // the binary alone is what NODE re-allows: the home itself, and a prefix above it
  assert.equal(check('/Users/x'), undefined, 'prefix = home');
  assert.equal(check('/'), undefined, 'prefix /');
  assert.equal(check('/Users'), undefined, 'prefix above the home');
  // a home that lies in a place does not make its own node a refusal
  assert.equal(check('/private/tmp/h/.nvm/v20', T, '/private/tmp/h'), undefined, 'under a home in /private/tmp');
});

test('assertNodeReach: /private/var and a per-user area itself throw whatever the temp root; the message names the prefix, the place and what to do', () => {
  const home = '/Users/x';
  for (const [prefix, tmproot] of [['/private/var', '/t'], ['/private/var', '/private/var/folders/ab/cd0/T'], ['/private/var/folders/ab/cd0', '/t'], ['/private', '/t'], ['/private/tmp', '/t']]) {
    assert.throws(
      () => assertNodeReach({ home, prefix, binary: `${prefix}/bin/node`, tmproot }),
      (e) => e instanceof Error && e.message.includes(JSON.stringify(prefix)) && /run the fleet on a node installed elsewhere$/.test(e.message),
      `${prefix} (tmproot ${tmproot})`,
    );
  }
});

/* ── the kernel: a temp root that is not the per-user layout ───────────────────────────────────────────── */

const USER_T = (() => {
  if (!KERNEL) return null;
  try {
    const t = realpathSync(execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8', timeout: 5_000 }).trim());
    return /^\/private\/var\/folders\/[^/]+\/[^/]+\/T$/.test(t) ? t : null;
  } catch { return null; }
})();
const SKIP = !KERNEL || !USER_T;

const GIT_ID = ['-c', 'user.name=omelette test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];

/** Run `fn` with TMPDIR set to `dir` (os.tmpdir() reads it at every call), then restore it. */
function withTmpdir(dir, fn) {
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  try { return fn(); } finally { if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved; }
}

/** A directory of ours in the real per-user temp dir, removed after the file. */
function ours(tag) {
  const d = realpathSync(mkdtempSync(join(USER_T, `omelette-fixt-${tag}-`)));
  made.push(d);
  return d;
}

/**
 * A real run (prepareClone) whose temp root is `root`, a directory inside the real per-user temp dir: tempReadRoot gives
 * the root itself, so the per-user area is denied by repro.sb's static rule alone. The repro wrapper's env as reproOnce
 * builds it; `prefix`, when given, is a node prefix NODE re-allows (nodeEnv) and readEnv chains down to the parent of.
 */
function runAt(root, { prefix } = {}) {
  const src = ours('src');
  const git = (...a) => execFileSync('git', ['-C', src, ...a], { stdio: 'pipe', timeout: 5_000 });
  git('init', '-q');
  writeFileSync(join(src, 'README.md'), 'demo\n');
  writeFileSync(join(src, 'x.js'), 'console.log("x-ran");\n');
  writeFileSync(join(src, 'ok.test.mjs'), "import test from 'node:test';\ntest('ok', () => {});\n");
  git('add', '-A');
  git(...GIT_ID, 'commit', '-qm', 'one');
  const run = withTmpdir(root, () => prepareClone({ cwd: src }));
  const fleet = ours('fleet');
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const home = realpathSync(homedir());
  const reach = prefix ? nodeEnv({ home, prefix, binary: join(prefix, 'bin', 'node') }) : nodeEnv({ home });
  const env = {
    PATH: '/usr/bin:/bin', ...pathEnv({ home, tmproot: root }), HOME: home, TMPDIR: run.tmp, OMELETTE_FLEET_HOME: realpathSync(fleet),
    OMELETTE_REPRO_CLONE: run.clone, OMELETTE_REPRO_TMP: run.tmp, OMELETTE_REPRO_OUT: run.out,
    OMELETTE_REPRO_RUNS: realpathSync(dirname(run.runDir)), OMELETTE_REPRO_RUN: run.runDir,
    OMELETTE_REPRO_TMPROOT: regexLiteral(root), OMELETTE_REPRO_SRC: realpathSync(run.top),
    ...reach, ...readEnv({ tmproot: root, run: run.runDir, ...(prefix ? { prefix } : {}) }),
  };
  const wrapper = join(dir, 'shell.sh');
  const sh = (cmd) => spawnSync(wrapper, ['-c', cmd], { env, cwd: run.clone, encoding: 'utf8', timeout: 5_000 });
  return { run, env, wrapper, sh, done: () => removeRun(run.runDir) };
}

const status = (w, cmd) => w.sh(`${cmd} >/dev/null 2>&1; echo $?`).stdout.trim();

test('a temp root that is not the per-user layout: every per-user temp area is still neither read nor listed, a system area included; node, git, python3 and npm run in the clone, and chmod and rm through the wrapper work', { skip: SKIP }, () => {
  const root = ours('troot');
  const other = ours('other');
  writeFileSync(join(other, 'f'), 'user-temp-bytes\n');
  const w = runAt(root);
  try {
    assert.equal(w.env.OMELETTE_REPRO_TMPREAD, root, 'the temp root is read by itself, not by its parent: only the static rule covers the rest of the area');
    // the control: the clone, the run's tmp, and what the tools of a reproduction do
    const ok = (name, cmd) => assert.equal(status(w, cmd), '0', `${name}: ${cmd}`);
    ok('clone', 'cat README.md');
    ok('tmp', 'echo x > "$TMPDIR/f" && cat "$TMPDIR/f"');
    ok('node script', '[ "$(node x.js)" = x-ran ]');
    ok('node --test', 'node --test');
    ok('node realpath', 'node -e \'require("fs").realpathSync("README.md")\'');
    ok('git', 'git status --short');
    ok('python3', 'python3 -c "import os, tempfile; assert tempfile.gettempdir() == os.environ[\'TMPDIR\']"');
    if (existsSync(join(dirname(process.execPath), 'npm'))) ok('npm', 'npm --version');
    // what must not be read or listed: another program's temp file, the per-user temp dir, its parent, the cache dir beside it
    const area = dirname(USER_T);
    const refused = [`cat ${join(other, 'f')}`, `ls ${other}`, `ls ${USER_T}`, `ls ${area}`, `ls ${join(area, 'C')}`];
    // a system area (the `zz` one holds the root user's caches) where the machine has one
    const zz = '/private/var/folders/zz';
    if (existsSync(zz)) {
      const child = readdirSync(zz).find((n) => existsSync(join(zz, n)));
      if (child) refused.push(`ls ${join(zz, child)}`, `ls ${join(zz, child, 'C')}`);
    }
    for (const cmd of refused) {
      const r = w.sh(`${cmd}; echo status=$?`);
      assert.doesNotMatch(r.stdout, /user-temp-bytes/, cmd);
      assert.match(r.stdout, /^status=[1-9]/m, `${cmd}\n${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /Operation not permitted/, `${cmd}\n${r.stderr}`);
    }
    // the adapter's own chmod and rm run through the wrapper under this profile
    assert.equal(fixModes({ wrapper: w.wrapper, env: w.env, paths: [w.run.clone, w.run.tmp] }), true, 'chmod -R through the wrapper');
    clearRun({ wrapper: w.wrapper, env: w.env, paths: [w.run.clone, w.run.tmp] });
    assert.equal(existsSync(join(w.run.clone, 'README.md')), false, 'rm -rf through the wrapper emptied the clone');
  } finally { w.done(); }
});

test('a node prefix inside the per-user temp area but outside the temp root: it runs, the directories down to its parent are stat-able, no sibling in the area is, nothing beside the prefix is read or listed', { skip: SKIP }, () => {
  const root = ours('troot');
  const holder = ours('node');
  const sibling = ours('sibling');
  const prefix = join(holder, 'v20');
  mkdirSync(join(prefix, 'bin'), { recursive: true });
  writeFileSync(join(prefix, 'bin', 'tool'), '#!/bin/sh\necho tool-ran\n');
  chmodSync(join(prefix, 'bin', 'tool'), 0o755);
  writeFileSync(join(holder, 'beside'), 'beside-the-prefix\n');
  const w = runAt(root, { prefix });
  try {
    const area = dirname(USER_T);
    const stat = (p) => status(w, `/usr/bin/stat -f %N ${JSON.stringify(p)}`);
    const exec = w.sh(`${prefix}/bin/tool`);
    assert.match(exec.stdout, /^tool-ran$/m, exec.stdout + exec.stderr);
    // metadata only, down to the parent of the prefix
    for (const p of [area, USER_T, holder, prefix, root]) assert.equal(stat(p), '0', `stat ${p}`);
    // nothing else of the area: a sibling is not even stat-able; the cache dir, the holder and the temp dir are not listable
    for (const p of [sibling, join(area, 'C')]) assert.notEqual(stat(p), '0', `stat ${p}`);
    for (const cmd of [`cat ${holder}/beside`, `ls ${holder}`, `ls ${USER_T}`, `ls ${area}`, `ls ${sibling}`]) {
      const r = w.sh(`${cmd}; echo status=$?`);
      assert.doesNotMatch(r.stdout, /beside-the-prefix/, cmd);
      assert.match(r.stdout, /^status=[1-9]/m, `${cmd}\n${r.stdout}${r.stderr}`);
    }
  } finally { w.done(); }
});
