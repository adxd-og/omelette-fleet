/**
 * omelette-fleet :: test/hooks-newer-handoff.test.mjs
 * honest-runs E, the print: after a sweep archived the plan just merged, the start print names a later handoff in
 * .omelette/archive/ in one line, first and inside the reserved slot; it stands alone when no open ledger has a
 * handoff; a guard beside a core without the reading prints nothing more than before.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { INVISIBLE_CHARS, visible } from '../core/log.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { PRINT_MARKER, ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-newer-'));
after(() => rmSync(HOME, { recursive: true, force: true }));

function guard(pkg = ROOT) {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-newer-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.14.6', { enabled: true }, pkg));
  return path;
}
/** The guard's print on `clear` for the project at `dir`, less its marker line. */
function print(path, dir) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify({ cwd: dir, hook_event_name: 'SessionStart', source: 'clear' }), encoding: 'utf8', cwd: dir, timeout: 20_000,
    env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return printed(r.stdout);
}
const LANE = (heading) => ledger('main', heading, 'state lane');
const GATE = (heading) => ledger('feat/gate', heading, 'state gate', 'closed 2026-12-05T21:10:00.000Z by sweep — 0 binding rulings → .omelette/decisions.md');
const lane = (heading) => `--- ledger-lane.md · last handoff ---\n${heading}\nstate lane\n`;
const LINE = 'newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 21:03 — gate-tells merged)\n';

test('a later archived handoff is named first, in one line, before the handoff the print reserves; an earlier one is not', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 15:00 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, p.dir), `${LINE}\n${lane('## Handoff (2026-12-05 15:00 — lane)')}`);
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 21:30 — lane)'));
  assert.equal(print(g, p.dir), lane('## Handoff (2026-12-05 21:30 — lane)'));
});

test('the same day without times: the shown counts 00:00 and the archived 23:59, so the line shows; a tie shows it too', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 — gate)'));
  assert.equal(print(g, p.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — gate)\n\n${lane('## Handoff (2026-12-05 — lane)')}`);
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 21:03 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, p.dir), `${LINE}\n${lane('## Handoff (2026-12-05 21:03 — lane)')}`);
});

test('an open ledger without a handoff is named after the line, and with no ledger in the root it stands alone', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '- 2026-12-05 tried: x — failed — y'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, p.dir), `${LINE}open ledgers with no handoff block: ledger-lane.md\n`);
  const empty = project({ git: false });
  empty.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(g, empty.dir), LINE);
});

test('the line is paid for inside the reserved slot: a print at its cap keeps it, the newest handoff after it', () => {
  const p = project({ git: false });
  const block = (tag) => [`## Handoff (2026-11-04 — ${tag})`, ...Array.from({ length: 39 }, (_, i) => `${tag[0].repeat(99)}${i % 10}`)];
  const a = p.write('.omelette/ledger-a.md', ledger('main', ...block('alpha')));
  const b = p.write('.omelette/ledger-b.md', ledger('main', ...block('beta')));
  utimesSync(b, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
  utimesSync(a, new Date('2026-11-02T00:00:00Z'), new Date('2026-11-02T00:00:00Z'));
  p.write('.omelette/decisions.md', `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`);
  p.write('.omelette/backlog.md', ['| # | What |', '|---|---|', ...Array.from({ length: 60 }, (_, i) => `| ${i} | ${'y'.repeat(60)} |`), ''].join('\n'));
  p.write('.omelette/archive/ledger-old.md', GATE('## Handoff (2026-11-05 — release out)'));
  const out = print(guard(), p.dir);
  assert.ok(Buffer.byteLength(PRINT_MARKER + out, 'utf8') <= 9500, `${Buffer.byteLength(PRINT_MARKER + out, 'utf8')} bytes`);
  assert.ok(out.startsWith(`newer handoff: .omelette/archive/ledger-old.md (2026-11-05 — release out)\n\n--- ledger-a.md · last handoff ---\n${block('alpha').join('\n')}\n`), out.slice(0, 300));
});

test('the line compares with every handoff in the root: an untracked ledger\'s later handoff keeps it out', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/ledger-notes.md', ['# notes', '', '## Handoff (2026-12-05 22:00 — notes)', 'state notes', ''].join('\n'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  const notes = '--- ledger-notes.md · last handoff ---\n## Handoff (2026-12-05 22:00 — notes)\nstate notes\n';
  assert.equal(print(g, p.dir), notes, 'the untracked one alone');
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 15:00 — lane)'));
  assert.equal(print(g, p.dir), `${lane('## Handoff (2026-12-05 15:00 — lane)')}\n${notes}`, 'beside an earlier open one');
});

test('the title is cut to 120 characters, then goes through clean(): an escape is never cut in half', () => {
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-gate.md', GATE(`## Handoff (2026-12-05 — a\u0007${'b'.repeat(200)})`));
  assert.equal(print(guard(), p.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — a\\x07${'b'.repeat(117)}…)\n`);
  const q = project({ git: false });
  q.write('.omelette/archive/ledger-gate.md', GATE(`## Handoff (2026-12-05 — ${'b'.repeat(117)}\u0007\u{202e}${'x'.repeat(10)})`));
  assert.equal(print(guard(), q.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — ${'b'.repeat(117)}\\x07\\u202e…)\n`);
});

test('the name and the title show every character core/log.mjs\'s INVISIBLE_CHARS lists escaped, bidi and zero-width ones included', () => {
  const g = guard();
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-g\u{202e}x\u{200b}.md', GATE('## Handoff (2026-12-05 — t)'));
  assert.equal(print(g, p.dir), 'newer handoff: .omelette/archive/ledger-g\\u202ex\\u200b.md (2026-12-05 — t)\n');
  // Every one a heading line can hold (a line break ends it); clean()'s own as \xNN, the rest as visible() writes them.
  const chars = [];
  for (let cp = 0; cp <= 0xe007f; cp++) if (INVISIBLE_CHARS.test(String.fromCodePoint(cp)) && ![0x0a, 0x0d, 0x2028, 0x2029].includes(cp)) chars.push(String.fromCodePoint(cp));
  const escaped = (c) => (/[\x00-\x1f\x7f-\x9f]/.test(c) ? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}` : visible(c));
  for (let i = 0; i < chars.length; i += 100) {
    const part = chars.slice(i, i + 100);
    const q = project({ git: false });
    q.write('.omelette/archive/ledger-gate.md', GATE(`## Handoff (2026-12-05 — a${part.join('')}z)`));
    assert.equal(print(g, q.dir), `newer handoff: .omelette/archive/ledger-gate.md (2026-12-05 — a${part.map(escaped).join('')}z)\n`, `from U+${part[0].codePointAt(0).toString(16)}`);
  }
});

test('a guard beside a core without the reading prints nothing more than before', () => {
  const pkg = mkdtempSync(join(tmpdir(), 'omelette-oldcore-'));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export { readRegisterPath, sweepLedgers } from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\n`);
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE('## Handoff (2026-12-05 15:00 — lane)'));
  p.write('.omelette/archive/ledger-gate.md', GATE('## Handoff (2026-12-05 21:03 — gate-tells merged)'));
  assert.equal(print(guard(pkg), p.dir), lane('## Handoff (2026-12-05 15:00 — lane)'));
});
