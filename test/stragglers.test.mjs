/**
 * omelette-fleet :: test/stragglers.test.mjs
 * orphans D (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, D), the scan: ps lines of the three elapsed
 * forms, the two classes and what is not one, the scanning process and its ancestors left out, the guard's line, a ps
 * that is missing, slow or failing, and a live orphan made here (its own bound: 5 s).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os, { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PS_ARGV, classifyStragglers, etimeSeconds, formatAge, parsePs, psBinary, scanStragglers, stragglerLine } from '../core/stragglers.mjs';

// Recorded on macOS 2026-12-09 (`ps -axo pid=,ppid=,etime=,command=`), paths replaced; procps prints the same columns.
// The uid column (orphans-2 T3) is this user's, so the default `uid` of classifyStragglers keeps every row.
const ME = process.getuid();
const PS_TEXT = [
  `    1     0 ${ME} 02-22:43:17 /sbin/launchd`,
  ` 4242     1 ${ME}    08:03:20 node /opt/fleet/servers/gemini.mjs`,
  ` 4243  4617 ${ME}    08:03:20 node /opt/fleet/servers/grok.mjs`,
  ` 4244     1 ${ME}    08:03:20 node /opt/other/servers/codex.mjs`,
  ` 4250     1 ${ME}    08:03:20 node /x/opt/fleet/servers/gemini.mjs`,
  ` 4245     1 ${ME}       11:00 /usr/local/bin/node /var/folders/xy/T/omelette-t7-Ab12Cd/fake-agy-group`,
  ` 4246     1 ${ME}       09:59 /usr/local/bin/node /var/folders/xy/T/omelette-t7-Zz99Yy/fake-agy-group`,
  ` 4247   777 ${ME} 01-02:00:00 node --test /private/var/folders/xy/T/omelette-mutants-Qq11Ww/work/test/a.test.mjs`,
  ` 4248     1 ${ME}    10:00:00 /bin/sleep 600 /var/folders/xy/T/omelette-x-Aa11Bb/f`,
  ` 4249     1 ${ME}    10:00:00 node /var/folders/xy/T/omelette-gemini-research-Cc22Dd`,
  `  777     1 ${ME}       00:05 /bin/zsh`,
  'not a ps line',
  '',
].join('\n');
const WHERE = { roots: ['/opt/fleet'], tmpRoots: ['/var/folders/xy/T', '/private/var/folders/xy/T'], self: 900 };
/** What closes every stragglers line: a listed server may be draining a call, so the reader is told nothing was killed. */
const NOTE = ' (nothing killed: a server with no parent may still be finishing a call)';
/** What closes a line whose listed rows are all scratch processes (orphans-2 T3). */
const SCRATCH_NOTE = ' (nothing killed: a process under a fleet scratch may be a call or a test still running)';

test('etimeSeconds reads the three elapsed forms ps prints, and nothing else', () => {
  assert.equal(etimeSeconds('00:01'), 1);
  assert.equal(etimeSeconds('07:58:00'), 28680);
  assert.equal(etimeSeconds('02-07:48:45'), 2 * 86400 + 7 * 3600 + 48 * 60 + 45);
  for (const bad of ['', '5', 'abc', '1:2:3:4', null]) assert.equal(etimeSeconds(bad), null, String(bad));
});

test('parsePs keeps pid, parent, age and the whole command of each ps line, and skips a line of another shape', () => {
  const rows = parsePs(PS_TEXT);
  assert.equal(rows.length, 11);
  assert.deepEqual(rows[1], { pid: 4242, ppid: 1, uid: ME, etime: '08:03:20', ageS: 29000, command: 'node /opt/fleet/servers/gemini.mjs' });
  assert.deepEqual(rows[7], { pid: 4247, ppid: 777, uid: ME, etime: '01-02:00:00', ageS: 93600, command: 'node --test /private/var/folders/xy/T/omelette-mutants-Qq11Ww/work/test/a.test.mjs' });
});

test("the two classes: a server of this package whose parent is pid 1, a node older than 10 minutes under the temp root's omelette-*", () => {
  assert.deepEqual(classifyStragglers(parsePs(PS_TEXT), WHERE), [
    { pid: 4247, ppid: 777, ageS: 93600, kind: 'scratch', path: '/private/var/folders/xy/T/omelette-mutants-Qq11Ww' },
    { pid: 4249, ppid: 1, ageS: 36000, kind: 'scratch', path: '/var/folders/xy/T/omelette-gemini-research-Cc22Dd' },
    { pid: 4242, ppid: 1, ageS: 29000, kind: 'server', path: '/opt/fleet/servers/gemini.mjs' },
    { pid: 4245, ppid: 1, ageS: 660, kind: 'scratch', path: '/var/folders/xy/T/omelette-t7-Ab12Cd' },
  ]);
});

test('a ps row whose command holds U+2028 is parsed, the whole command kept', () => {
  assert.deepEqual(parsePs(` 4251     1 ${ME}       11:00 node /opt/a\u2028b/x.mjs\n`).map((r) => [r.pid, r.command]), [[4251, 'node /opt/a\u2028b/x.mjs']]);
});

test("a server row is a node's: `node`, bare or by a path that may hold a space, or the scanner's own binary — not an editor holding the file open", (t) => {
  const own = process.execPath;
  t.after(() => { process.execPath = own; });
  process.execPath = '/opt/My Tools/bin/node22';
  const rows = parsePs([
    ` 4260     1 ${ME}       03:00 node /opt/fleet/servers/gemini.mjs`,
    ` 4261     1 ${ME}       02:00 /opt/My Tools/bin/node22 /opt/fleet/servers/grok.mjs`,
    ` 4262     1 ${ME}       01:00 vim /opt/fleet/servers/codex.mjs`,
  ].join('\n'));
  assert.deepEqual(classifyStragglers(rows, WHERE).map((s) => [s.pid, s.kind, s.path]), [
    [4260, 'server', '/opt/fleet/servers/gemini.mjs'],
    [4261, 'server', '/opt/fleet/servers/grok.mjs'],
  ]);
  // A name that is not node's is the scanner's own only: under another one the same row is not a node's.
  process.execPath = '/usr/local/bin/node';
  assert.deepEqual(classifyStragglers(rows, WHERE).map((s) => s.pid), [4260]);
});

test('a node at any absolute path with a space is a node; a word that begins another path, an option or a bare name before it is not', () => {
  const listed = (command) => classifyStragglers(parsePs(` 4260     1 ${ME}       03:00 ${command}`), WHERE).length === 1;
  for (const command of [
    '/Users/a/Library/Application Support/fnm/x/bin/node /opt/fleet/servers/grok.mjs',
    '/Users/a/Library/Application Support/fnm/x/bin/node --no-warnings /opt/fleet/servers/grok.mjs',
    '/Volumes/My  Big Disk/bin/nodejs /opt/fleet/servers/grok.mjs',
  ]) assert.equal(listed(command), true, command);
  for (const command of [
    'vim /x/node /opt/fleet/servers/grok.mjs',
    'sh /a/node /opt/fleet/servers/grok.mjs',
    '/bin/sh /a/node /opt/fleet/servers/grok.mjs',
    '/bin/sh -c node /opt/fleet/servers/grok.mjs',
    '/usr/bin/tail -f logs/node /opt/fleet/servers/grok.mjs',
    '/usr/bin/vim ./bin/node /opt/fleet/servers/grok.mjs',
    '/Users/a/My Tools/node-inspect /opt/fleet/servers/grok.mjs',
  ]) assert.equal(listed(command), false, command);
});

test('the scanning process and its ancestors are never listed, though they match', () => {
  const rows = parsePs(`${PS_TEXT}\n 5000  4245 ${ME}       00:01 node /var/folders/xy/T/omelette-t7-Ab12Cd/child\n`);
  assert.deepEqual(classifyStragglers(rows, { ...WHERE, self: 5000 }).map((s) => s.pid), [4247, 4249, 4242]);
  assert.deepEqual(classifyStragglers(rows, { ...WHERE, self: 4242 }).map((s) => s.pid), [4247, 4249, 4245]);
});

test("formatAge and the guard's line: three rows at most, then how many more; nothing for none or a failed scan; a path escaped", () => {
  assert.deepEqual([45, 660, 29000, 93600, null].map(formatAge), ['45s', '11m', '8h03m', '1d2h', '?']);
  const found = classifyStragglers(parsePs(PS_TEXT), WHERE);
  assert.equal(stragglerLine({ ok: true, found: [] }), '');
  assert.equal(stragglerLine({ ok: false, why: 'ps exited 1' }), '');
  assert.equal(stragglerLine({ ok: true, found: [found[2]] }), `stragglers: 1 — 4242 8h03m unit server with no parent /opt/fleet/servers/gemini.mjs${NOTE}`);
  assert.equal(stragglerLine({ ok: true, found }),
    'stragglers: 4 — 4247 1d2h node under a fleet scratch /private/var/folders/xy/T/omelette-mutants-Qq11Ww; '
    + '4249 10h00m node under a fleet scratch /var/folders/xy/T/omelette-gemini-research-Cc22Dd; '
    + `4242 8h03m unit server with no parent /opt/fleet/servers/gemini.mjs; … 1 more${NOTE}`);
  assert.equal(stragglerLine({ ok: true, found: [{ pid: 1, ppid: 1, ageS: 5, kind: 'scratch', path: '/t/omelette-a\u001b[2K\nb' }] }),
    `stragglers: 1 — 1 5s node under a fleet scratch /t/omelette-a\\u001b[2K\\u000ab${SCRATCH_NOTE}`);
});

/** A fake ps under `dir`: records its argv in `<dir>/argv`, then runs `body`. */
function fakePs(dir, body) {
  const p = join(dir, `ps-${Math.random().toString(36).slice(2)}`);
  writeFileSync(p, [`#!${process.execPath}`, `require('fs').writeFileSync(${JSON.stringify(join(dir, 'argv'))}, JSON.stringify(process.argv.slice(2)));`, body].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

test("scanStragglers runs ps with the spec's arguments and reads its rows; a missing, slow or failing ps is { ok: false }", { timeout: 15_000 }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-ps-')));
  const r = scanStragglers({ root: '/opt/fleet', tmpRoot: '/var/folders/xy/T', ps: fakePs(dir, `process.stdout.write(${JSON.stringify(PS_TEXT)});`), self: 900, upS: Infinity });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'argv'), 'utf8')), ['-axo', 'pid=,ppid=,uid=,etime=,command=']);
  assert.deepEqual([...PS_ARGV], ['-axo', 'pid=,ppid=,uid=,etime=,command=']);
  assert.equal(r.ok, true);
  // The temp root as given only (it does not exist here, so it has no real path): /private/var/… is not read as it.
  assert.deepEqual(r.found.map((s) => s.pid), [4249, 4242, 4245]);
  assert.deepEqual(scanStragglers({ root: '/opt/fleet', ps: null }), { ok: false, why: 'no ps at /bin/ps or /usr/bin/ps' });
  assert.deepEqual(scanStragglers({ root: '/opt/fleet', ps: join(dir, 'no-such-ps') }), { ok: false, why: 'ps: ENOENT' });
  assert.deepEqual(scanStragglers({ root: '/opt/fleet', ps: fakePs(dir, 'setTimeout(() => {}, 3000);'), timeoutMs: 1000 }), { ok: false, why: 'ps ran past 1 s' });
  assert.deepEqual(scanStragglers({ root: '/opt/fleet', ps: fakePs(dir, 'process.exit(1);') }), { ok: false, why: 'ps exited 1' });
});

test('an age past the uptime by more than 60 s is no age: a scratch process is not listed, an orphan server is, with ?', { timeout: 15_000 }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-boot-')));
  const scan = (lines, o) => {
    const r = scanStragglers({ root: '/opt/fleet', tmpRoot: '/var/folders/xy/T', ps: fakePs(dir, `process.stdout.write(${JSON.stringify(lines.join('\n'))});`), self: 900, ...o });
    assert.equal(r.ok, true, r.why);
    return r;
  };
  // procps on a CI runner printed this age for a process seconds old; the uptime here is the machine's own.
  const fresh = scan([
    ` 4270     5 ${ME} 441077234-00:12:34 node /var/folders/xy/T/omelette-a/x`,
    ` 4271     1 ${ME} 441077234-00:12:34 node /opt/fleet/servers/gemini.mjs`,
  ]);
  assert.equal(stragglerLine(fresh), `stragglers: 1 — 4271 ? unit server with no parent /opt/fleet/servers/gemini.mjs${NOTE}`);
  // Up 1000 s: 17:40 is 1060 s, the last age kept; 17:41 is past the slack.
  const edge = scan([
    ` 4272     5 ${ME}      16:40 node /var/folders/xy/T/omelette-a/x`,
    ` 4273     5 ${ME}      17:40 node /var/folders/xy/T/omelette-a/x`,
    ` 4274     5 ${ME}      17:41 node /var/folders/xy/T/omelette-a/x`,
    ` 4275     1 ${ME}      17:41 node /opt/fleet/servers/grok.mjs`,
  ], { upS: 1000 });
  assert.deepEqual(edge.found.map((s) => [s.pid, s.ageS]), [[4273, 1060], [4272, 1000], [4275, null]]);
});

test('where the uptime cannot be read, the scan answers and drops no age', { timeout: 15_000 }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-noup-')));
  const ps = fakePs(dir, `process.stdout.write(${JSON.stringify(` 4270     5 ${ME} 9999-00:00:00 node /var/folders/xy/T/omelette-a/x\n`)});`);
  const real = os.uptime;
  os.uptime = () => { throw new Error('EPERM'); };
  syncBuiltinESMExports();
  try {
    assert.deepEqual(scanStragglers({ root: '/opt/fleet', tmpRoot: '/var/folders/xy/T', ps, self: 900 }).found.map((s) => s.pid), [4270]);
  } finally {
    os.uptime = real;
    syncBuiltinESMExports();
  }
});

test('a live orphan made here is found: a server of the package when its parent became pid 1, a scratch node otherwise', { timeout: 15_000 }, (t) => {
  const ps = psBinary();
  if (!ps) { t.skip('no ps on this machine'); return; }
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-live-')));
  mkdirSync(join(dir, 'servers'));
  const script = join(dir, 'servers', 'gemini.mjs');
  writeFileSync(script, 'setTimeout(() => process.exit(0), 5000);\n');
  const made = spawnSync(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, [${JSON.stringify(script)}], { detached: true, stdio: 'ignore' }); process.stdout.write(String(c.pid)); c.unref();`], { encoding: 'utf8', timeout: 5000 });
  const pid = Number(made.stdout);
  assert.ok(pid > 0, made.stderr);
  try {
    const r = scanStragglers({ root: dir, tmpRoot: tmpdir(), minAgeS: -1, timeoutMs: 5000 });
    assert.equal(r.ok, true, r.why);
    const hit = r.found.find((s) => s.pid === pid);
    if (!hit && !parsePs(spawnSync(ps, [...PS_ARGV], { encoding: 'utf8', timeout: 5000 }).stdout).some((row) => row.pid === pid)) {
      t.skip('ps does not show the orphan here (a sandbox that hides processes)');
      return;
    }
    assert.ok(hit, JSON.stringify(r.found));
    assert.equal(hit.kind, hit.ppid === 1 ? 'server' : 'scratch');
    assert.equal(hit.path, hit.kind === 'server' ? script : dir);
  } finally {
    try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  }
});
