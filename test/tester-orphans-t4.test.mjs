/**
 * omelette-fleet :: test/tester-orphans-t4.test.mjs
 * orphans D, edges test/stragglers.test.mjs leaves open: the 600 s boundary, the three etime forms at the boundary,
 * the plan's reading of «a node process» / «names a path» / «of this package», a row of both classes, a linked temp
 * root and a linked package root, the ancestor walk past one level, the 160-character cut, a ps killed by a signal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyStragglers, describeStraggler, parsePs, scanStragglers } from '../core/stragglers.mjs';

const T = '/var/folders/xy/T';
const W = { roots: ['/opt/fleet'], tmpRoots: [T], self: 900 };
const pids = (text, where = W) => classifyStragglers(parsePs(text), where).map((s) => s.pid);
/** ps lines as `pid ppid etime command`, given this user's uid column after ppid (orphans-2 T3), joined. */
const withUid = (lines) => lines.map((l) => l.replace(/^(\s*\d+\s+\d+)\s/, `$1 ${process.getuid()} `)).join('\n');

test('older than 10 minutes means above 600 s: 10:00 is not, 10:01 is — in mm:ss, hh:mm:ss and d-hh:mm:ss alike', () => {
  const text = withUid([
    `  1 5 10:00 node ${T}/omelette-a/x`,
    `  2 5 10:01 node ${T}/omelette-a/x`,
    `  3 5 00:10:00 node ${T}/omelette-a/x`,
    `  4 5 00:10:01 node ${T}/omelette-a/x`,
    `  5 5 00-00:10:00 node ${T}/omelette-a/x`,
    `  6 5 00-00:10:01 node ${T}/omelette-a/x`,
  ]);
  assert.deepEqual(pids(text), [2, 4, 6]);
  assert.deepEqual(pids(text, { ...W, minAgeS: 599 }).sort(), [1, 2, 3, 4, 5, 6]);
});

test('a node process is a first word node or nodejs, bare or by path; the path is a word, a = value or a file URL under <temp root>/omelette-', () => {
  const text = withUid([
    `  1 5 20:00 node ${T}/omelette-a/x`,
    `  2 5 20:00 nodejs ${T}/omelette-a/x`,
    `  3 5 20:00 /opt/n/bin/node --flag=${T}/omelette-a/x`,
    `  4 5 20:00 node file://${T}/omelette-a/x.mjs`,
    `  5 5 20:00 node-gyp ${T}/omelette-a/x`,
    `  6 5 20:00 python ${T}/omelette-a/x`,
    `  7 5 20:00 node x${T}/omelette-a/x`,
    `  8 5 20:00 node ${T}/other/omelette-a/x`,
    `  9 5 20:00 node ${T}x/omelette-a/x`,
    ` 10 5 20:00 node ${T}/omelette-`,
    ` 11 5 20:00 node ${T}/notomelette-a/x`,
    ` 12 5 xx:yy node ${T}/omelette-a/x`,
  ]);
  assert.deepEqual(pids(text), [1, 2, 3, 4]);
});

test('a server is its file as a word of its own, for each of the four units, with args after it, with a parent of pid 1 only', () => {
  const text = withUid([
    ' 1 1 00:03 node /opt/fleet/servers/gemini.mjs --stdio',
    ' 2 1 00:03 node /opt/fleet/servers/grok.mjs',
    ' 3 1 00:03 /usr/bin/node /opt/fleet/servers/codex.mjs',
    ' 4 1 00:03 node /opt/fleet/servers/mistral.mjs',
    ' 5 1 00:03 node /opt/fleet/servers/gemini.mjs.bak',
    ' 6 1 00:03 node /opt/fleet/servers/gemini.mjsx',
    ' 7 1 00:03 node /opt/fleet/servers/other.mjs',
    ' 8 2 00:03 node /opt/fleet/servers/gemini.mjs',
    ' 9 1 xx node /opt/fleet/servers/gemini.mjs',
  ]);
  assert.deepEqual(pids(text), [1, 2, 3, 4, 9]);
  assert.equal(classifyStragglers(parsePs(text), W).find((s) => s.pid === 9).ageS, null);
});

test('a row of both classes is listed once, as a server, whatever its age', () => {
  const text = withUid([` 1 1 20:00:00 node /opt/fleet/servers/gemini.mjs ${T}/omelette-a/x`]);
  const found = classifyStragglers(parsePs(text), W);
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'server');
  assert.equal(found[0].path, '/opt/fleet/servers/gemini.mjs');
});

test('every ancestor of the scanning process is left out, not only its parent', () => {
  const text = withUid([
    ` 10 1 20:00 node ${T}/omelette-a/session`,
    ` 20 10 20:00 node ${T}/omelette-a/shell`,
    ` 30 20 20:00 node ${T}/omelette-a/runner`,
    ` 40 1 20:00 node ${T}/omelette-a/other`,
  ]);
  assert.deepEqual(pids(text, { ...W, self: 30 }), [40]);
  assert.deepEqual(pids(text, { ...W, self: 999 }), [10, 20, 30, 40]);
});

test('the temp root and the package root are read as given and as their real paths, through a link', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-t4-')));
  const realTmp = join(base, 'real-tmp');
  const linkTmp = join(base, 'link-tmp');
  const realPkg = join(base, 'real-pkg');
  const linkPkg = join(base, 'link-pkg');
  mkdirSync(realTmp); mkdirSync(realPkg);
  symlinkSync(realTmp, linkTmp); symlinkSync(realPkg, linkPkg);
  const text = withUid([
    ` 1 5 20:00 node ${realTmp}/omelette-a/x`,
    ` 2 5 20:00 node ${linkTmp}/omelette-b/x`,
    ` 3 1 00:03 node ${realPkg}/servers/grok.mjs`,
    ` 4 1 00:03 node ${linkPkg}/servers/codex.mjs`,
    ` 5 5 20:00 node ${base}/elsewhere/omelette-c/x`,
  ]);
  const ps = join(base, 'ps');
  writeFileSync(ps, `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(text)});\n`);
  chmodSync(ps, 0o755);
  // Given as a link: the link's spelling and its real path both count. Given as the real path: that one only.
  for (const [root, tmpRoot, want] of [[linkPkg, linkTmp, [1, 2, 3, 4]], [realPkg, realTmp, [1, 3]]]) {
    const r = scanStragglers({ root, tmpRoot, ps, self: 900, upS: Infinity, timeoutMs: 3000 });
    assert.equal(r.ok, true, r.why);
    assert.deepEqual(r.found.map((s) => s.pid).sort(), want, `root ${root}`);
  }
});

test('a ps killed by a signal is { ok: false }, not a scan of its half output', { timeout: 10_000 }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-t4-sig-')));
  const ps = join(dir, 'ps');
  writeFileSync(ps, `#!${process.execPath}\nprocess.stdout.write(' 1 1 ${process.getuid()} 00:03 node /opt/fleet/servers/gemini.mjs\\n');\nsetTimeout(() => process.kill(process.pid, 'SIGKILL'), 50);\n`);
  chmodSync(ps, 0o755);
  const r = scanStragglers({ root: '/opt/fleet', ps, timeoutMs: 3000 });
  assert.equal(r.ok, false);
  assert.equal(typeof r.why, 'string');
});

test('a printed path is cut to 160 characters, the last an ellipsis; 160 is kept whole', () => {
  const base = { pid: 1, ageS: 5, kind: 'scratch' };
  const p160 = `/${'a'.repeat(159)}`;
  assert.ok(describeStraggler({ ...base, path: p160 }).endsWith(` ${p160}`));
  const cut = describeStraggler({ ...base, path: `${p160}b` });
  const shown = cut.slice(cut.lastIndexOf(' ') + 1);
  assert.equal([...shown].length, 160);
  assert.ok(shown.endsWith('…'));
});
