/**
 * omelette-fleet :: test/hooks-stragglers.test.mjs
 * orphans D, the guard: with a straggler found, a SessionStart carries one line — alone in a project with no
 * .omelette, first in the print on `clear` — and PreCompact writes it to stderr; with none, a failed or throwing
 * scan, or a core without the module, nothing is printed. The scan is a fixture package's stub; the line is core's.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-strag-'));
after(() => rmSync(HOME, { recursive: true, force: true }));

/** A package root whose core/ledger.mjs is the real one and whose core/stragglers.mjs answers `scanBody` instead of running ps (null: no such module). */
function pkgWith(scanBody) {
  const pkg = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-pkg-')));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\n`);
  if (scanBody !== null) {
    writeFileSync(join(pkg, 'core', 'stragglers.mjs'), [
      `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'stragglers.mjs')).href)};`,
      `export const scanStragglers = () => { ${scanBody} };`,
      '',
    ].join('\n'));
  }
  return pkg;
}
function guard(pkg) {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-strag-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.14.7', { enabled: true }, pkg));
  return path;
}
function fire(path, event, cwd) {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20_000, env: { PATH: process.env.PATH, HOME } });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return r;
}
const bare = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-bare-')));
const ONE = "return { ok: true, found: [{ pid: 4242, ppid: 1, ageS: 29000, kind: 'server', path: '/opt/fleet/servers/gemini.mjs' }] };";
const LINE = 'stragglers: 1 — 4242 8h03m unit server with no parent /opt/fleet/servers/gemini.mjs (nothing killed: a server with no parent may still be finishing a call)';

test('a straggler found: a startup in a project with no .omelette carries the line alone, as its own SessionStart context', () => {
  const dir = bare();
  const r = fire(guard(pkgWith(ONE)), { cwd: dir, hook_event_name: 'SessionStart', source: 'startup' }, dir);
  assert.equal(r.stdout, JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${LINE}\n` } }));
});

test('PreCompact writes the same line to stderr, whatever the ledgers say', () => {
  const dir = bare();
  const r = fire(guard(pkgWith(ONE)), { cwd: dir, hook_event_name: 'PreCompact', trigger: 'manual' }, dir);
  assert.equal(r.stderr, `${LINE}\n`);
  assert.equal(r.stdout, '');
});

test('on clear the line opens the print, before the newest handoff', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-09 10:00 — lane)', 'state lane'));
  const r = fire(guard(pkgWith(ONE)), { cwd: p.dir, hook_event_name: 'SessionStart', source: 'clear' }, p.dir);
  assert.equal(printed(r.stdout), `${LINE}\n\n--- ledger-lane.md · last handoff ---\n## Handoff (2026-12-09 10:00 — lane)\nstate lane\n`);
});

test('none found, a failed scan, a scan that throws, and a core without the module: nothing is printed, on either event', () => {
  const dir = bare();
  for (const body of ['return { ok: true, found: [] };', "return { ok: false, why: 'ps ran past 2 s' };", "throw new Error('boom');", null]) {
    const g = guard(pkgWith(body));
    assert.equal(fire(g, { cwd: dir, hook_event_name: 'SessionStart', source: 'startup' }, dir).stdout, '', String(body));
    assert.equal(fire(g, { cwd: dir, hook_event_name: 'PreCompact', trigger: 'manual' }, dir).stderr, '', String(body));
  }
});
