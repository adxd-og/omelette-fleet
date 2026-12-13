/**
 * omelette-fleet :: test/orphans-2-stragglers.test.mjs
 * orphans-2 T3 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T3. The stragglers line"): this user's rows only,
 * the ancestor walk still over the whole table; a scratch name the fleet could have written (1–64 of [A-Za-z0-9._-]);
 * the note by class, in the guard's line and as doctor's closing row; PreCompact stamps the ledgers before it scans.
 * doctor and the guard run from package copies whose core/stragglers.mjs is a stub, never from this checkout.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classifyStragglers, parsePs, stragglerLine, stragglerNote } from '../core/stragglers.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const T = '/var/folders/xy/T';
const W = { roots: ['/opt/fleet'], tmpRoots: [T], self: 900, uid: 501 };
const pids = (text, where = W) => classifyStragglers(parsePs(text), where).map((s) => s.pid);

const SERVER_REASON = 'nothing killed: a server with no parent may still be finishing a call';
const SCRATCH_REASON = 'nothing killed: a process under a fleet scratch may be a call or a test still running';
const server = (pid) => ({ pid, ppid: 1, ageS: 29000, kind: 'server', path: '/opt/fleet/servers/gemini.mjs' });
const scratch = (pid) => ({ pid, ppid: 1, ageS: 36000, kind: 'scratch', path: `${T}/omelette-a` });

test('parsePs reads the uid column; a row of another uid is dropped, while an ancestor of another uid still shields its chain', () => {
  const text = [
    `   10     1  501 20:00 node ${T}/omelette-a/session`,
    `   20    10    0 20:00 /usr/bin/sudo node ${T}/omelette-a/shell`,
    `   30    20  501 20:00 node ${T}/omelette-a/runner`,
    `   40     1    0 20:00 node ${T}/omelette-a/root-owned`,
    `   50     1  501 20:00 node ${T}/omelette-a/mine`,
    `   60     1  501 20:00 node`,
  ].join('\n');
  assert.deepEqual(parsePs(text)[3], { pid: 40, ppid: 1, uid: 0, etime: '20:00', ageS: 1200, command: `node ${T}/omelette-a/root-owned` });
  // 30's parent 20 is root's: the walk reads it anyway, so 10 above it is an ancestor too and is not listed.
  assert.deepEqual(pids(text, { ...W, self: 30 }), [50]);
  assert.deepEqual(pids(text, { ...W, self: 999 }), [10, 30, 50]);
  assert.deepEqual(pids(text, { ...W, self: 999, uid: null }).sort(), [10, 30, 40, 50], 'uid null drops nothing');
  assert.deepEqual(pids(text, { ...W, self: 999, uid: 0 }), [40]);
});

test('a scratch name is 1–64 of [A-Za-z0-9._-], ended by /, whitespace or the end; anything else is not a row', () => {
  const n64 = `A${'b'.repeat(62)}9`;
  const text = [
    `  1 5 501 20:00 node ${T}/omelette-${n64}/x`,
    `  2 5 501 20:00 node ${T}/omelette-${n64}b/x`,
    `  3 5 501 20:00 node ${T}/omelette-a$b/x`,
    `  4 5 501 20:00 node ${T}/omelette-aé/x`,
    `  5 5 501 20:00 node ${T}/omelette-a:b`,
    `  6 5 501 20:00 node ${T}/omelette-Az09._-`,
    `  7 5 501 20:00 node --x=${T}/omelette-q.r --y`,
    `  8 5 501 20:00 node ${T}/omelette-a"/x`,
  ].join('\n');
  const found = classifyStragglers(parsePs(text), W);
  assert.deepEqual(found.map((s) => s.pid), [1, 6, 7]);
  assert.equal(found[0].path, `${T}/omelette-${n64}`);
  assert.equal(found[1].path, `${T}/omelette-Az09._-`);
  assert.equal(found[2].path, `${T}/omelette-q.r`);
});

test('the note by class: a server among the rows → the server note; scratch rows only → the scratch note; the line reads its listed rows', () => {
  assert.equal(stragglerNote([server(1)]), SERVER_REASON);
  assert.equal(stragglerNote([scratch(1)]), SCRATCH_REASON);
  assert.equal(stragglerNote([scratch(1), server(2)]), SERVER_REASON);
  assert.ok(stragglerLine({ ok: true, found: [scratch(1)] }).endsWith(` (${SCRATCH_REASON})`));
  assert.ok(stragglerLine({ ok: true, found: [scratch(1), server(2)] }).endsWith(` (${SERVER_REASON})`));
  // A server past LINE_MAX is not listed: the line speaks for the three it lists.
  assert.ok(stragglerLine({ ok: true, found: [scratch(1), scratch(2), scratch(3), server(4)] }).endsWith(`; … 1 more (${SCRATCH_REASON})`));
});

/** A copy of this package — every entry a link — whose core/stragglers.mjs answers `found` instead of running ps. */
function pkgCopy(found) {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-o2s-pkg-'))), 'pkg');
  mkdirSync(join(dir, 'core'), { recursive: true });
  for (const name of readdirSync(ROOT)) if (name !== 'core' && name !== '.git') symlinkSync(join(ROOT, name), join(dir, name));
  for (const name of readdirSync(join(ROOT, 'core'))) if (name !== 'stragglers.mjs') symlinkSync(join(ROOT, 'core', name), join(dir, 'core', name));
  writeFileSync(join(dir, 'core', 'stragglers.mjs'), [
    `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'stragglers.mjs')).href)};`,
    `export const scanStragglers = () => ({ ok: true, found: ${JSON.stringify(found)} });`,
    '',
  ].join('\n'));
  return dir;
}
function doctorStragglers(found) {
  const pkg = pkgCopy(found);
  const home = dirname(pkg);
  const gone = join(home, 'no-such-cli');
  const r = spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', join(pkg, 'bin', 'omelette-fleet.mjs'), 'doctor'], {
    cwd: home, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(home, 'no-path'), HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone },
  });
  assert.equal(r.signal, null, `doctor timed out: ${r.stdout}${r.stderr}`);
  const lines = r.stdout.split('\n');
  const at = lines.findIndex((l) => l.startsWith('stragglers'));
  assert.ok(at >= 0, r.stdout + r.stderr);
  const rows = [lines[at]];
  for (let i = at + 1; i < lines.length && lines[i].startsWith(' '.repeat(14)); i++) rows.push(lines[i]);
  return rows;
}

test("doctor closes its stragglers rows with the reason for every row found; none has no closing row", { timeout: 20_000 }, () => {
  const close = (reason) => `${' '.repeat(14)}${reason.replace(': ', ' — ')}`;
  assert.deepEqual(doctorStragglers([scratch(4249), server(4242)]), [
    `stragglers    4249 10h00m node under a fleet scratch ${T}/omelette-a`,
    `${' '.repeat(14)}4242 8h03m unit server with no parent /opt/fleet/servers/gemini.mjs`,
    close(SERVER_REASON),
  ]);
  assert.equal(close(SERVER_REASON), `${' '.repeat(14)}nothing killed — a server with no parent may still be finishing a call`);
  assert.deepEqual(doctorStragglers([scratch(4249)]), [
    `stragglers    4249 10h00m node under a fleet scratch ${T}/omelette-a`,
    `${' '.repeat(14)}nothing killed — a process under a fleet scratch may be a call or a test still running`,
  ]);
  assert.deepEqual(doctorStragglers([]), ['stragglers    none']);
});

/**
 * A guard over a package whose stragglers stub reads `ledgerPath` when it scans: the row it reports says whether the
 * compaction stamp was already there.
 */
function guardWithProbe(ledgerPath, handoff = { enabled: true }) {
  const pkg = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-o2s-gpkg-')));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\n`);
  writeFileSync(join(pkg, 'core', 'stragglers.mjs'), [
    `import { readFileSync } from 'node:fs';`,
    `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'stragglers.mjs')).href)};`,
    'export const scanStragglers = () => {',
    `  let text = ''; try { text = readFileSync(${JSON.stringify(ledgerPath)}, 'utf8'); } catch { /* none */ }`,
    "  return { ok: true, found: [{ pid: 4242, ppid: 1, ageS: 29000, kind: 'server', path: text.includes('## Compaction ') ? '/stamped' : '/not-stamped' }] };",
    '};',
    '',
  ].join('\n'));
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-o2s-guard-'))), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.15.0', handoff, pkg));
  return path;
}
function compact(guardPath, cwd) {
  const r = spawnSync(process.execPath, [guardPath], {
    input: JSON.stringify({ cwd, hook_event_name: 'PreCompact', trigger: 'manual' }), encoding: 'utf8', cwd, timeout: 5000,
    env: { PATH: process.env.PATH, HOME: cwd, OMELETTE_HOME: cwd },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return r;
}

test('PreCompact stamps the ledgers before it scans; with the handoff off the line is still written', { timeout: 20_000 }, () => {
  const p = project({ git: false });
  const path = p.write('.omelette/ledger-lane.md', ledger('main', 'a line'));
  const r = compact(guardWithProbe(path), p.dir);
  assert.match(p.read('.omelette/ledger-lane.md'), /\n## Compaction /);
  assert.equal(r.stderr, `stragglers: 1 — 4242 8h03m unit server with no parent /stamped (${SERVER_REASON})\n`);
  const q = project({ git: false });
  const qPath = q.write('.omelette/ledger-lane.md', ledger('main', 'a line'));
  const off = compact(guardWithProbe(qPath, { enabled: false }), q.dir);
  assert.equal(off.stderr, `stragglers: 1 — 4242 8h03m unit server with no parent /not-stamped (${SERVER_REASON})\n`);
  assert.equal(off.stdout, '');
});
