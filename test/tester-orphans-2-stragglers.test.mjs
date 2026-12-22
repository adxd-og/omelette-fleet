/**
 * omelette-fleet :: test/tester-orphans-2-stragglers.test.mjs
 * Tester's additions to orphans-2 T3 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T3. The stragglers line"),
 * for what test/orphans-2-stragglers.test.mjs leaves to a mutant: the uid filter on the real scan path (the default
 * `uid`, through a fake `ps`), doctor's closing row speaking for ALL rows found (not the first three) and absent for
 * `unknown`, and PreCompact's line on the path where its ledger half throws.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scanStragglers } from '../core/stragglers.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const T = '/var/folders/xy/T';

test('scanStragglers drops a row of another uid with no seam given: the default is this process\'s own uid', { timeout: 15_000 }, () => {
  const me = process.getuid();
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t3t-ps-')));
  const text = [
    ` 4242 1 ${me} 08:03:20 node /opt/fleet/servers/gemini.mjs`,
    ` 4243 1 ${me + 1} 08:03:20 node /opt/fleet/servers/grok.mjs`,
    ` 4244 1 ${me + 1} 20:00 node ${T}/omelette-theirs/x`,
    ` 4245 1 ${me} 20:00 node ${T}/omelette-mine/x`,
  ].join('\n');
  const ps = join(dir, 'ps');
  writeFileSync(ps, `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(text)});\n`);
  chmodSync(ps, 0o755);
  const r = scanStragglers({ root: '/opt/fleet', tmpRoot: T, ps, self: 900, upS: Infinity });
  assert.equal(r.ok, true);
  assert.deepEqual(r.found.map((s) => s.pid).sort(), [4242, 4245]);
});

/** A copy of this package — every entry a link — whose core/stragglers.mjs answers `scan` instead of running ps. */
function pkgCopy(scan) {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t3t-pkg-'))), 'pkg');
  mkdirSync(join(dir, 'core'), { recursive: true });
  for (const name of readdirSync(ROOT)) if (name !== 'core' && name !== '.git') symlinkSync(join(ROOT, name), join(dir, name));
  for (const name of readdirSync(join(ROOT, 'core'))) if (name !== 'stragglers.mjs') symlinkSync(join(ROOT, 'core', name), join(dir, 'core', name));
  writeFileSync(join(dir, 'core', 'stragglers.mjs'), [
    `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'stragglers.mjs')).href)};`,
    `export const scanStragglers = () => (${JSON.stringify(scan)});`,
    '',
  ].join('\n'));
  return dir;
}
function doctorRows(scan) {
  const pkg = pkgCopy(scan);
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

test("doctor's closing row speaks for every row found, not the three the guard lists; a failed scan has no closing row", { timeout: 20_000 }, () => {
  const scratch = (pid, ageS) => ({ pid, ppid: 1, ageS, kind: 'scratch', path: `${T}/omelette-a` });
  const server = { pid: 4, ppid: 1, ageS: 100, kind: 'server', path: '/opt/fleet/servers/gemini.mjs' };
  const rows = doctorRows({ ok: true, found: [scratch(1, 3000), scratch(2, 2000), scratch(3, 1000), server] });
  assert.equal(rows.length, 5, rows.join('\n'));
  assert.equal(rows[4], `${' '.repeat(14)}nothing killed — a server with no parent may still be finishing a call`);
  // The same four, the server first: still the server's reason, and exactly one closing row.
  const again = doctorRows({ ok: true, found: [{ ...server, ageS: 9000 }, scratch(1, 3000), scratch(2, 2000), scratch(3, 1000)] });
  assert.equal(again.length, 5, again.join('\n'));
  assert.match(again[4], /nothing killed — a server with no parent/);
  assert.deepEqual(doctorRows({ ok: false, why: 'ps ran past 5 s' }), ['stragglers    unknown (ps ran past 5 s)']);
});

/** A package whose ledger module's sweep answers an object that throws when its ledgers are read, and whose scan finds one server. */
function throwingGuard(handoff = { enabled: true }) {
  const pkg = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t3t-gpkg-')));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), [
    `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};`,
    "export const sweepLedgers = () => ({ get ledgers() { throw new Error('the ledger half threw'); } });",
    '',
  ].join('\n'));
  writeFileSync(join(pkg, 'core', 'stragglers.mjs'), [
    `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'stragglers.mjs')).href)};`,
    "export const scanStragglers = () => ({ ok: true, found: [{ pid: 4242, ppid: 1, ageS: 29000, kind: 'server', path: '/opt/fleet/servers/gemini.mjs' }] });",
    '',
  ].join('\n'));
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t3t-guard-'))), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.15.0', handoff, pkg));
  return path;
}

test('PreCompact still writes the stragglers line, and exits 0, when its ledger half throws', { timeout: 20_000 }, () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', 'a line'));
  const r = spawnSync(process.execPath, [throwingGuard()], {
    input: JSON.stringify({ cwd: p.dir, hook_event_name: 'PreCompact', trigger: 'manual' }), encoding: 'utf8', cwd: p.dir, timeout: 5000,
    env: { PATH: process.env.PATH, HOME: p.dir, OMELETTE_HOME: p.dir },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^stragglers: 1 — 4242 8h03m unit server with no parent \/opt\/fleet\/servers\/gemini\.mjs \(nothing killed: a server with no parent may still be finishing a call\)$/m);
});
