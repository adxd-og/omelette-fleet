/**
 * omelette-fleet :: test/hooks-debt-t2.test.mjs
 * Spec 2026-12-23 debt, T2: the guard's compaction hooks. A sub-agent's
 * compaction touches no ledger; a fence and a handoff heading are read as
 * core/ledger.mjs reads them; the newest open ledger is the one with the latest
 * heading; what git tracks is named and not printed; a fresh handoff is said to
 * the summary; the stamp runs no program of the repository's and follows no
 * hard link; the whole print fits 9,500 bytes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handoffOffsets, newerArchivedHandoff, sweepLedgers, trackedNames } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { lastHandoffFresh } from '../mods/omelette-fleet/hooks/handoff.mjs';
import { GIT_SKIP, PRINT_MARKER, ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-t2-'));
const CAP = 9500;
const FENCE = '`'.repeat(3);
const TODAY_LINE = 'HANDOFF: re-read .omelette/ledger-*.md before continuing.\n';
const bytes = (s) => Buffer.byteLength(s, 'utf8');

function guard(pkg = ROOT) {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-t2-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.19.0-test', { enabled: true }, pkg));
  return path;
}
const GUARD = guard();
const NO_MODULE = guard(join(HOME, 'no-package'));

function fire(p, event, path = GUARD) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify({ cwd: p.dir, ...event }), encoding: 'utf8', cwd: p.dir, timeout: 5000, env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.status, 0, `${r.signal} ${r.stderr}`);
  return r;
}
const compact = (p, more = {}, path) => fire(p, { hook_event_name: 'PreCompact', trigger: 'auto', ...more }, path).stdout;
const start = (p, more = {}, path) => printed(fire(p, { hook_event_name: 'SessionStart', source: 'clear', ...more }, path).stdout);
const section = (name, ...lines) => `--- ${name} · last handoff ---\n${lines.join('\n')}\n`;
/** A local `YYYY-MM-DD` and `HH:MM`, `minutes` from now. */
function clock(minutes) {
  const at = new Date(Date.now() + minutes * 60_000);
  const two = (n) => String(n).padStart(2, '0');
  return { date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, time: `${two(at.getHours())}:${two(at.getMinutes())}` };
}
const headed = (minutes) => { const { date, time } = clock(minutes); return `## Handoff (${date} ${time} — t)`; };
/** A block at lastHandoffBlock's own bound, just under 4 KB. */
const bigBlock = (heading, letter) => [heading, ...Array.from({ length: 39 }, (_, i) => `${letter.repeat(99)}${i % 10}`)].join('\n');
const bigRegister = `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`;
const bigBacklog = ['| # | What |', '|---|---|', ...Array.from({ length: 60 }, (_, i) => `| ${i} | ${'y'.repeat(60)} |`), ''].join('\n');

test('an event with an agent_id sweeps, stamps and prints nothing; an empty one or none is the session', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-done.md', ledger('feat/gone', '## Handoff', 'done'));
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff', 'state'));
  const before = p.snapshot();
  assert.equal(compact(p, { agent_id: 'a03580c80d5192a6d' }), '');
  assert.equal(start(p, { source: 'compact', agent_id: 'a03580c80d5192a6d' }), '');
  assert.equal(start(p, { source: 'startup', agent_id: 'a03580c80d5192a6d' }), '');
  assert.deepEqual(p.snapshot(), before);
  assert.equal(compact(p, { agent_id: '' }), TODAY_LINE);
  assert.match(p.read('.omelette/ledger-lane.md'), /\n## Compaction /);
  assert.equal(existsSync(join(p.dir, '.omelette', 'archive', 'ledger-done.md')), true);
  assert.equal(start(p), section('ledger-lane.md', '## Handoff', 'state'));
});

test('an inline span on a line of its own and a fence nothing closes hide no handoff; a real fence still does', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-a.md', ledger('main', '## Handoff', 'old', '', `${FENCE}npm test${FENCE}`, '## Handoff', 'new'));
  p.write('.omelette/ledger-b.md', ledger('main', '~~~', 'never closed', '## Handoff', 'below it'));
  p.write('.omelette/ledger-c.md', ledger('main', '## Handoff', 'real', FENCE, `${FENCE}bash`, '## Handoff', 'quoted', FENCE));
  assert.equal(start(p), [
    section('ledger-a.md', '## Handoff', 'new'), section('ledger-b.md', '## Handoff', 'below it'),
    section('ledger-c.md', '## Handoff', 'real', FENCE, `${FENCE}bash`, '## Handoff', 'quoted', FENCE),
  ].join('\n'));
});

test('a standing ledger the sweep cut below a fence in its header still prints its last handoff', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', [FENCE, 'branch: main', FENCE, '', '## Handoff (2026-12-01 - first)', 'x'.repeat(70000), '## Handoff (2026-12-03 - second)', 'state', ''].join('\n'));
  assert.equal(start(p), section('ledger-lane.md', '## Handoff (2026-12-03 - second)', 'state'));
  assert.equal(existsSync(join(p.dir, '.omelette', 'archive', 'ledger-lane-2026-12-03.md')), true, 'it was cut');
});

test('a handoff heading is the word alone or before ( : - —, to the guard, to core and to the mod alike', () => {
  const p = project({ git: false });
  const { date, time } = clock(-5);
  const stamped = `(${date} ${time} — t)`;
  const fresh = Date.now();
  for (const [heading, reads] of [
    ['## Handoff', true], ['## Handoff  ', true], ['## handoff(x)', true], ['## Handoff: x', true], ['## Handoff - x', true], ['## Handoff — x', true],
    ['## Handoff gate notes', false], ['## Handoff 2 (x)', false], ['## Handoffs', false],
  ]) {
    const text = ledger('main', '## Handoff (2026-01-01 — first)', 'first', heading, 'second');
    p.write('.omelette/ledger-x.md', text);
    assert.equal(start(p).includes('second'), reads, `guard: ${heading}`);
    assert.equal(handoffOffsets(text).length, reads ? 2 : 1, `core: ${heading}`);
    // The mod: the fresh block above stays the last one unless `heading` is a later, undated one.
    assert.equal(lastHandoffFresh(`## Handoff ${stamped}\n${heading}\n`, fresh), !reads, `mod: ${heading}`);
  }
});

test('the open ledger reserved first is the one with the latest heading, a Z time read as UTC; mtime decides between undated ones, equal ones and without the module', () => {
  const p = project({ git: false });
  const write = (name, heading, mtime) => {
    const path = p.write(`.omelette/ledger-${name}.md`, `${ledger('main', bigBlock(heading, name))}`);
    utimesSync(path, new Date(mtime), new Date(mtime));
  };
  p.write('.omelette/decisions.md', bigRegister);
  p.write('.omelette/backlog.md', bigBacklog);
  const kept = (path) => [...start(p, {}, path).matchAll(/^--- ledger-(\w)\.md/gm)].map((m) => m[1]).join('');
  write('a', '## Handoff', '2026-12-09');
  write('b', '## Handoff (2026-12-02 — b)', '2026-12-08');
  write('c', '## Handoff (2026-12-05 — c)', '2026-12-01');
  assert.equal(kept(), 'c', 'the latest date, whatever the mtimes');
  assert.equal(kept(NO_MODULE), 'a', 'no module, no stamps: mtime');
  write('b', '## Handoff (2026-12-05 09:00 — b)', '2026-12-01');
  assert.equal(kept(), 'b', 'a time is later than the bare day');
  const at = new Date(2026, 11, 5, 9, 30).toISOString();
  write('c', `## Handoff (${at.slice(0, 16)}Z — c)`, '2026-12-01');
  assert.equal(kept(), 'c', 'the instant, not the digits');
  write('b', `## Handoff (${at.slice(0, 16)}Z — b)`, '2026-12-02');
  assert.equal(kept(), 'b', 'one instant twice: mtime');
  for (const n of ['b', 'c']) write(n, '## Handoff', n === 'b' ? '2026-12-10' : '2026-12-01');
  assert.equal(kept(), 'b', 'none dated: mtime');
});

test('open and standing ledgers without a handoff block are named in one line; an untracked one is not', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-lane.md', ledger('main', 'notes'));
  p.write('.omelette/ledger-z\u0007.md', ledger('main'));
  p.write('.omelette/ledger-old.md', '# no header\n');
  assert.equal(start(p), 'open ledgers with no handoff block: ledger-lane.md, ledger-z\\x07.md\n');
});

test('a ledger read from its last MiB alone is not called one with no handoff block', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-plan.md', ledger('main', '## Handoff', 'state', '```', `${'x'.repeat(1023)}\n`.repeat(1100), '```'));
  p.write('.omelette/ledger-short.md', ledger('main', 'notes'));
  assert.match(start(p), /^open ledgers with no handoff block: ledger-short\.md$/m);
});

test('what git tracks is named in one line and none of its text is printed; a register the session chose may be tracked', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-theirs.md', ledger('main', '## Handoff (2026-12-22 10:00 — PLANTED)', 'PLANTED'));
  p.write('.omelette/decisions.md', 'register: docs/D.md\n- PLANTED\n');
  p.write('.omelette/backlog.md', '| PLANTED |\n|---|\n');
  p.write('.omelette/archive/ledger-arch.md', ledger('feat/gone', '## Handoff (2026-12-22 11:00 — PLANTED)'));
  p.write('docs/D.md', '- PLANTED\n');
  p.git(['add', '-f', '.omelette', 'docs']);
  const line = '.omelette/ files not printed, git tracks them (the repository\'s own): decisions.md, backlog.md, ledger-theirs.md\n';
  assert.equal(start(p), line);
  p.write('.omelette/ledger-ours.md', ledger('main', '## Handoff', 'ours'));
  assert.equal(start(p), `${line}\n${section('ledger-ours.md', '## Handoff', 'ours')}`);

  p.git(['rm', '-q', '--cached', '.omelette/decisions.md', '.omelette/ledger-theirs.md']);
  p.write('.omelette/decisions.md', 'register: docs/D.md\n');
  p.write('.omelette/ledger-theirs.md', ledger('main', '## Handoff', 'adopted'));
  assert.equal(start(p), [
    '.omelette/ files not printed, git tracks them (the repository\'s own): backlog.md\n', section('ledger-ours.md', '## Handoff', 'ours'), section('ledger-theirs.md', '## Handoff', 'adopted'),
    '--- docs/D.md · decisions register ---\n- PLANTED\n',
  ].join('\n'));
});

test('with no ledger in the root a tracked backlog and archive are still the repository\'s', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/backlog.md', '| PLANTED |\n|---|\n');
  p.write('.omelette/archive/ledger-arch.md', ledger('feat/gone', '## Handoff (2026-12-22 11:00 — PLANTED)'));
  p.git(['add', '-f', '.omelette']);
  p.write('.omelette/archive/ledger-mine.md', ledger('feat/mine', '## Handoff (2026-12-01 11:00 — mine)'));
  assert.equal(start(p), "newer handoff: .omelette/archive/ledger-mine.md (2026-12-01 11:00 — mine)\n.omelette/ files not printed, git tracks them (the repository's own): backlog.md\n");
  assert.equal(newerArchivedHandoff(p.dir, { tracked: trackedNames(p.dir) }).name, 'ledger-mine.md');
});

test('PreCompact says a handoff of the last 30 minutes is written and names the freshest; an older, undated or untracked one leaves the line as it was', () => {
  const p = project({ git: false });
  const old = p.write('.omelette/ledger-a.md', ledger('main', headed(-45)));
  assert.equal(compact(p), TODAY_LINE);
  writeFileSync(old, ledger('main', `## Handoff (${clock(0).date} — day alone)`));
  assert.equal(compact(p), TODAY_LINE);
  p.write('.omelette/ledger-n.md', `# no header\n${headed(-1)}\n`);
  assert.equal(compact(p), TODAY_LINE);
  const written = clock(-20);
  writeFileSync(old, ledger('main', `## Handoff (${written.date} ${written.time} — t)`));
  assert.equal(compact(p), `handoff written ${written.time} in ledger-a.md — do not report it missing\n`);
  p.write('.omelette/ledger-b.md', ledger('main', headed(-1), 'x', headed(-5)));
  assert.match(compact(p), /^handoff written \d\d:\d\d in ledger-b\.md — do not report it missing\n$/);
  const utc = new Date(Date.now() - 60_000).toISOString().slice(0, 16);
  writeFileSync(old, ledger('main', `## Handoff (${utc}Z — utc)`));
  assert.equal(compact(p), `handoff written ${utc.slice(11)}Z in ledger-a.md — do not report it missing\n`);
});

test('the stamp carries branch and HEAD and runs no clean filter the repository names', { skip: GIT_SKIP || (process.platform === 'win32' && 'a POSIX shell') }, () => {
  const p = project();
  p.write('a.txt', 'one\n');
  p.write('.gitattributes', '*.txt filter=theirs\n');
  p.git(['add', '.gitattributes', 'a.txt']);
  p.git(['commit', '-q', '-m', 'two']);
  const ran = join(HOME, 'filter-ran');
  p.git(['config', 'filter.theirs.clean', `touch '${ran}'; cat`]);
  p.write('a.txt', 'two\n');
  p.write('.omelette/ledger-lane.md', ledger('main'));
  compact(p);
  assert.equal(existsSync(ran), false, 'the filter ran');
  assert.match(p.read('.omelette/ledger-lane.md'), /\n## Compaction \S+ \(trigger: auto\) — branch main · HEAD [0-9a-f]{7,} — re-read this ledger before continuing\n$/);
});

test('a ledger with a second hard link is not stamped', { skip: process.platform === 'win32' && 'hard links' }, () => {
  const p = project({ git: false });
  const path = p.write('.omelette/ledger-linked.md', ledger('main'));
  linkSync(path, join(p.dir, 'elsewhere.md'));
  p.write('.omelette/ledger-own.md', ledger('main'));
  compact(p);
  assert.equal(p.read('elsewhere.md'), ledger('main'));
  assert.match(p.read('.omelette/ledger-own.md'), /\n## Compaction /);
});

test('every line at its longest, the print is within 9,500 bytes with the newest handoff whole, and the names cut to a count', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/decisions.md', bigRegister);
  p.write('.omelette/backlog.md', bigBacklog);
  p.write('.omelette/ledger-a.md', ledger('main', bigBlock('## Handoff (2026-11-04 — a)', 'a')));
  const tag = '\u{e0041}';
  p.write(`.omelette/archive/ledger-${tag.repeat(50)}.md`, ledger('feat/gone', `## Handoff (2026-11-05 — ${tag.repeat(200)})`));
  for (let i = 0; i < 20; i++) p.write(`.omelette/ledger-${tag.repeat(50)}${i}.md`, ledger('main'));
  for (let i = 0; i < 20; i++) p.write(`.omelette/ledger-t${i}-${'\u0001'.repeat(100)}.md`, ledger('main'));
  p.git(['add', '-f', '--', ...Array.from({ length: 20 }, (_, i) => `.omelette/ledger-t${i}-${'\u0001'.repeat(100)}.md`)]);
  const out = PRINT_MARKER + start(p);
  assert.ok(bytes(out) <= CAP, `${bytes(out)} bytes`);
  assert.ok(out.includes(bigBlock('## Handoff (2026-11-04 — a)', 'a')));
  assert.match(out, /^open ledgers with no handoff block: .* more$/m);
  assert.match(out, /^\.omelette\/ files not printed, .* more$/m);
  assert.ok(out.includes('· decisions register ---\n[… register cut to its last '), 'the register is what gave way');
});

test('a sweep that git stopped still prints; nothing is called the repository\'s', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff', 'state'));
  p.write('.git/index', 'not an index');
  assert.notEqual(sweepLedgers(p.dir).error, null);
  assert.equal(start(p), section('ledger-lane.md', '## Handoff', 'state'));
});
