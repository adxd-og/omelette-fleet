/**
 * omelette-fleet :: test/tester-honest-runs-e.test.mjs
 * honest-runs E, the tester's additions: only what test/ledger-newer-handoff.test.mjs and
 * test/hooks-newer-handoff.test.mjs leave unpinned — the exact edge of the twenty-ledger reach, the lstat of `.omelette`
 * and of a ledger file in archive/, a last heading with no date (no fallback to an earlier one), line endings other
 * than LF, the name and the title of the line through clean() by code point, and a core whose reading throws.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { newerArchivedHandoff } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-tester-e-'));
after(() => rmSync(HOME, { recursive: true, force: true }));

const day = (n) => new Date(Date.UTC(2026, 11, 1) + n * 86_400_000);
const stampAt = (p, name, heading, at) => {
  const path = p.write(`.omelette/archive/${name}`, ledger('feat/gone', heading, 'state'));
  if (at) utimesSync(path, at, at);
  return path;
};

test('the twentieth-newest archived ledger is read, the twenty-first is not', () => {
  const p = project({ git: false });
  const nn = (i) => String(i).padStart(2, '0');
  for (let i = 0; i <= 21; i++) {
    // a01 is the 21st newest by mtime, a02 the 20th: a01 carries the latest stamp, a02 the second latest.
    const heading = i === 1 ? '## Handoff (2026-12-31 — rank 21)' : i === 2 ? '## Handoff (2026-12-30 — rank 20)' : `## Handoff (2026-11-${nn(i + 1)} — ${i})`;
    stampAt(p, `ledger-a${nn(i)}.md`, heading, day(i));
  }
  assert.equal(newerArchivedHandoff(p.dir).name, 'ledger-a02.md');
});

test('.omelette itself a link: nothing, though the directory it leads to holds an archive', () => {
  const elsewhere = project({ git: false });
  stampAt(elsewhere, 'ledger-x.md', '## Handoff (2026-12-05 21:03 — elsewhere)');
  const p = project({ git: false });
  rmSync(join(p.dir, '.omelette'), { recursive: true });
  symlinkSync(join(elsewhere.dir, '.omelette'), join(p.dir, '.omelette'));
  assert.equal(newerArchivedHandoff(p.dir), null);
});

test('a ledger file in archive/ that is a link is not read', () => {
  const elsewhere = project({ git: false });
  const target = stampAt(elsewhere, 'ledger-real.md', '## Handoff (2026-12-30 — behind a link)');
  const p = project({ git: false });
  mkdirSync(join(p.dir, '.omelette', 'archive'));
  symlinkSync(target, join(p.dir, '.omelette', 'archive', 'ledger-link.md'));
  assert.equal(newerArchivedHandoff(p.dir), null);
});

test('a last heading with no date is no handoff of that ledger: no fallback to an earlier dated one', () => {
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-x.md', ledger('feat/gone', '## Handoff (2026-12-04 09:00 — dated)', 'state', '## Handoff', 'later, no date'));
  assert.equal(newerArchivedHandoff(p.dir), null);
});

test('an archived ledger with CRLF or bare-CR line ends reads whole: the title carries no line end', () => {
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-crlf.md', '# ledger\r\nbranch: feat/gone\r\n\r\n## Handoff (2026-12-05 21:03 — crlf)\r\nstate\r\n');
  assert.deepEqual(newerArchivedHandoff(p.dir), { name: 'ledger-crlf.md', date: '2026-12-05', time: '21:03', title: 'crlf' });
  const q = project({ git: false });
  q.write('.omelette/archive/ledger-cr.md', '# ledger\rbranch: feat/gone\r\r## Handoff (2026-12-05 — cr)\rstate\r');
  assert.deepEqual(newerArchivedHandoff(q.dir), { name: 'ledger-cr.md', date: '2026-12-05', time: null, title: 'cr' });
});

function guard(pkg = ROOT) {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-tester-e-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.14.6', { enabled: true }, pkg));
  return path;
}
function print(path, dir) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify({ cwd: dir, hook_event_name: 'SessionStart', source: 'clear' }), encoding: 'utf8', cwd: dir, timeout: 5_000,
    env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return printed(r.stdout);
}
const GATE = (heading) => ledger('feat/gate', heading, 'state gate');

test('the ledger\'s name goes through clean() in the line: a control character is shown escaped, never raw', () => {
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-g\u0007\u001b[2Jx.md', GATE('## Handoff (2026-12-05 — t)'));
  assert.equal(print(guard(), p.dir), 'newer handoff: .omelette/archive/ledger-g\\x07\\x1b[2Jx.md (2026-12-05 — t)\n');
});

test('a title longer than 120 characters is cut by characters, not UTF-16 units: 119 of them and an ellipsis', () => {
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-gate.md', GATE(`## Handoff (2026-12-05 — ${'😀'.repeat(200)})`));
  assert.equal(print(guard(), p.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — ${'😀'.repeat(119)}…)\n`);
  const q = project({ git: false });
  q.write('.omelette/archive/ledger-gate.md', GATE(`## Handoff (2026-12-05 — ${'b'.repeat(120)})`));
  assert.equal(print(guard(), q.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — ${'b'.repeat(120)})\n`, 'exactly 120 is not cut');
});

test('a core whose reading throws: the print is what it was, and still exits 0', () => {
  const pkg = mkdtempSync(join(tmpdir(), 'omelette-throwcore-'));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export { readRegisterPath, sweepLedgers } from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\nexport function newerArchivedHandoff() { throw new Error('boom'); }\n`);
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-05 15:00 — lane)', 'state lane'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate)'));
  assert.equal(print(guard(pkg), p.dir), '--- ledger-lane.md · last handoff ---\n## Handoff (2026-12-05 15:00 — lane)\nstate lane\n');
});
