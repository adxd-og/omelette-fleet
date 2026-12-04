/**
 * omelette-fleet :: test/keep-clean-reports.test.mjs
 * Spec 2026-12-04 keep-clean, Design A: the sweep's reports step — the two
 * ages and their keys, 0 as never, a name a ledger or the backlog holds, what
 * is left and named, nothing outside .omelette/reports, --dry-run, a file
 * dated after now, the 2 s deadline.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, linkSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepLedgers } from '../core/ledger.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const OLD = new Date(NOW.getTime() - 100 * DAY);

/** `rel` written with `text` and dated `days` before NOW (a negative count: after it). */
function aged(p, rel, days, text = 'x\n') {
  const path = p.write(rel, text);
  const t = new Date(NOW.getTime() - days * DAY);
  utimesSync(path, t, t);
  return path;
}
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });
const there = (p, rel) => existsSync(join(p.dir, rel));

test('a touched record past 14 days and any other report past 60 go; younger ones and everything outside .omelette/reports stay; a second sweep says nothing', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/touched-omelette-coder-aaaa1111.md', 15);
  aged(p, '.omelette/reports/touched-omelette-tester-bbbb2222.md', 13);
  aged(p, '.omelette/reports/plan-review.md', 61);
  aged(p, '.omelette/reports/plan-diff.md', 59);
  aged(p, '.omelette/evals/old.md', 400);
  aged(p, '.omelette/spike/old.md', 400);
  aged(p, '.omelette/old-top.md', 400);
  aged(p, 'docs/old.md', 400);
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger']);
  delete before['.omelette/reports/touched-omelette-coder-aaaa1111.md'];
  delete before['.omelette/reports/plan-review.md'];
  assert.deepEqual(p.snapshot(), before);
  assert.deepEqual(sweep(p).lines, []);
});

test('0 is never; the keys come from the fleet config when the caller hands none', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/touched-x.md', 400);
  aged(p, '.omelette/reports/other.md', 400);
  const before = p.snapshot();
  assert.deepEqual(sweep(p, { hygiene: { ...H, touchedKeepDays: 0, reportsKeepDays: 0 } }).lines, []);
  assert.deepEqual(p.snapshot(), before);
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  writeFileSync(join(home, 'fleet.config.json'), JSON.stringify({ version: 1, hygiene: { touchedKeepDays: 1, reportsKeepDays: 0 } }));
  const r = sweepLedgers(p.dir, { now: NOW, env: { PATH: process.env.PATH, OMELETTE_HOME: home } });
  assert.deepEqual(r.lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.equal(there(p, '.omelette/reports/touched-x.md'), false);
  assert.equal(there(p, '.omelette/reports/other.md'), true);
});

test('a report an open ledger or the backlog names stays whatever its age — inside a longer path, in another case; a ledger the sweep archives protects nothing', { skip: GIT_SKIP }, () => {
  const p = project();
  p.git(['branch', 'feat/open']);
  p.write('.omelette/ledger-open.md', ledger('feat/open', '- 2026-12-01 the diff is in `.omelette/reports/open-diff.patch` · see it'));
  p.write('.omelette/ledger-lane.md', ledger('main', '- 2026-12-01 lane note: lane-notes.md'));
  p.write('.omelette/backlog.md', '| item | where |\n|---|---|\n| audit | REPORTS/BACKLOG-AUDIT.MD |\n');
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', '- 2026-12-01 gone-review.md'));
  for (const n of ['open-diff.patch', 'lane-notes.md', 'backlog-audit.md', 'gone-review.md']) aged(p, `.omelette/reports/${n}`, 100);
  const lines = [
    'closed: ledger-gone.md (feat/gone gone) — 0 binding rulings → .omelette/decisions.md, moved to .omelette/archive/',
    'reports: removed 1 (2 B), kept 3 named by an open ledger',
  ];
  // --dry-run leaves the closed ledger in .omelette/: one the sweep would move is not a ledger it could not read.
  assert.deepEqual(sweep(p, { dryRun: true }).lines, lines);
  assert.deepEqual(sweep(p).lines, lines);
  for (const n of ['open-diff.patch', 'lane-notes.md', 'backlog-audit.md']) assert.equal(there(p, `.omelette/reports/${n}`), true, n);
  assert.equal(there(p, '.omelette/reports/gone-review.md'), false);
});

test('a ledger file the sweep cannot read keeps every report: nothing removed while it is there; once readable, it protects what it names', { skip: (process.getuid?.() === 0 && 'root reads a mode-000 file') || (process.platform === 'win32' && 'POSIX modes') }, () => {
  const p = project({ git: false });
  const x = p.write('.omelette/ledger-x.md', '# ledger x\n\n- 2026-12-01 x-review.md holds the review\n');
  aged(p, '.omelette/reports/x-review.md', 100);
  aged(p, '.omelette/reports/nobody.md', 100);
  chmodSync(x, 0o000);
  assert.deepEqual(sweep(p).lines, ['reports: 1 ledger file(s) in .omelette could not be read (ledger-x.md) — nothing removed']);
  assert.deepEqual([there(p, '.omelette/reports/x-review.md'), there(p, '.omelette/reports/nobody.md')], [true, true]);
  chmodSync(x, 0o644); // the snapshot reads every file: only now can it be taken
  const after = p.snapshot();
  delete after['.omelette/reports/nobody.md'];
  assert.deepEqual(sweep(p).lines, [
    'untracked: ledger-x.md (no branch: header — add one, or move it to archive/ by hand)',
    'reports: removed 1 (2 B), kept 1 named by an open ledger',
  ]);
  assert.deepEqual(p.snapshot(), after);
});

test('a ledger file that is a symlink keeps every report, the same line under --dry-run', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  const outside = join(mkdtempSync(join(tmpdir(), 'omelette-outside-')), 'ledger.md');
  writeFileSync(outside, ledger('main', '- 2026-12-01 y-review.md'));
  symlinkSync(outside, join(p.dir, '.omelette', 'ledger-y.md'));
  aged(p, '.omelette/reports/y-review.md', 100);
  aged(p, '.omelette/reports/nobody.md', 100);
  const before = p.snapshot();
  const refused = ['reports: 1 ledger file(s) in .omelette could not be read (ledger-y.md) — nothing removed'];
  assert.deepEqual(sweep(p, { dryRun: true }).lines, refused);
  assert.deepEqual(sweep(p).lines, refused);
  assert.deepEqual(p.snapshot(), before);
});

test('a link, a directory and a hard-linked file past their keep are left and named; the link\'s target is untouched', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  const outside = join(mkdtempSync(join(tmpdir(), 'omelette-outside-')), 'target.md');
  writeFileSync(outside, 'theirs\n');
  utimesSync(outside, OLD, OLD);
  mkdirSync(join(p.dir, '.omelette', 'reports'));
  symlinkSync(outside, join(p.dir, '.omelette', 'reports', 'link.md'));
  lutimesSync(join(p.dir, '.omelette', 'reports', 'link.md'), OLD, OLD);
  aged(p, '.omelette/reports/sub/inner.md', 100);
  utimesSync(join(p.dir, '.omelette', 'reports', 'sub'), OLD, OLD);
  aged(p, '.omelette/keep/source.md', 100);
  linkSync(join(p.dir, '.omelette', 'keep', 'source.md'), join(p.dir, '.omelette', 'reports', 'hard.md'));
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; left 3 not single regular files: hard.md, link.md, sub']);
  assert.deepEqual(p.snapshot(), before);
  assert.equal(readFileSync(outside, 'utf8'), 'theirs\n');
});

test('a symlinked reports directory, or a symlinked .omelette: nothing removed, through the link or beside it', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  const elsewhere = mkdtempSync(join(tmpdir(), 'omelette-elsewhere-'));
  writeFileSync(join(elsewhere, 'old.md'), 'keep\n');
  utimesSync(join(elsewhere, 'old.md'), OLD, OLD);
  symlinkSync(elsewhere, join(p.dir, '.omelette', 'reports'));
  assert.deepEqual(sweep(p).lines, ['reports: .omelette/reports is not a directory (a symlink is refused) — nothing removed']);
  assert.equal(readFileSync(join(elsewhere, 'old.md'), 'utf8'), 'keep\n');

  const q = project({ git: false });
  rmSync(join(q.dir, '.omelette'), { recursive: true });
  const real = mkdtempSync(join(tmpdir(), 'omelette-real-'));
  mkdirSync(join(real, 'reports'));
  writeFileSync(join(real, 'reports', 'old.md'), 'keep\n');
  utimesSync(join(real, 'reports', 'old.md'), OLD, OLD);
  symlinkSync(real, join(q.dir, '.omelette'));
  assert.deepEqual(sweep(q).lines, ['sweep: .omelette is not a directory of this project — nothing swept']);
  assert.equal(readFileSync(join(real, 'reports', 'old.md'), 'utf8'), 'keep\n');
});

test('a .omelette turned into a link while the step looks — even a link to the same directory: nothing removed through it', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/old.md', 100);
  const moved = join(p.dir, 'moved-omelette');
  let calls = 0;
  // The second read is pass 1's first entry: `.omelette` moves aside and a link to it takes its name, so `reports/` keeps its inode.
  const clock = () => {
    if (++calls === 2) { renameSync(join(p.dir, '.omelette'), moved); symlinkSync(moved, join(p.dir, '.omelette')); }
    return 0;
  };
  assert.deepEqual(sweep(p, { clock }).lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; stopped — .omelette/reports changed under the sweep']);
  assert.equal(readFileSync(join(moved, 'reports', 'old.md'), 'utf8'), 'x\n');
});

test('--dry-run prints the line the real sweep prints, and writes nothing', () => {
  const make = () => {
    const p = project({ git: false });
    aged(p, '.omelette/reports/old.md', 100);
    aged(p, '.omelette/reports/touched-a.md', 30);
    return p;
  };
  const dry = make();
  const real = make();
  const before = dry.snapshot();
  const lines = sweep(dry, { dryRun: true }).lines;
  assert.deepEqual(lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger']);
  assert.deepEqual(dry.snapshot(), before);
  assert.deepEqual(sweep(real).lines, lines);
});

test('a file dated after now is kept, and while one is there the sweep removes nothing', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/ahead.md', -1);
  aged(p, '.omelette/reports/old.md', 100);
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['reports: ahead.md is dated after now — the clock may have jumped; nothing removed']);
  assert.deepEqual(p.snapshot(), before);
});

test('past the 2 s deadline the step stops and says how many are left; before every file was looked at, it removes nothing', () => {
  const p = project({ git: false });
  for (const n of ['a.md', 'b.md', 'c.md']) aged(p, `.omelette/reports/${n}`, 100);
  // The clock is read once to start, once per entry while looking, once before the backlog is read for names, once per entry while removing: the eighth read is past 2 s.
  let calls = 0;
  assert.deepEqual(sweep(p, { clock: () => (++calls < 8 ? 0 : 5000) }).lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger; stopped at 2 s — 1 left']);
  assert.deepEqual([there(p, '.omelette/reports/a.md'), there(p, '.omelette/reports/b.md'), there(p, '.omelette/reports/c.md')], [false, false, true]);

  const q = project({ git: false });
  for (const n of ['a.md', 'b.md']) aged(q, `.omelette/reports/${n}`, 100);
  let early = 0;
  assert.deepEqual(sweep(q, { clock: () => (++early < 3 ? 0 : 5000) }).lines, ['reports: stopped at 2 s before every file was looked at — 1 not looked at; nothing removed']);
  assert.deepEqual([there(q, '.omelette/reports/a.md'), there(q, '.omelette/reports/b.md')], [true, true]);
});

test('the deadline is looked at before each file read for names — each ledger, then the backlog: past it, nothing removed, the same under --dry-run', () => {
  const p = project({ git: false });
  aged(p, '.omelette/reports/old.md', 100);
  p.write('.omelette/ledger-a.md', ledger('main', '- a'));
  p.write('.omelette/ledger-b.md', ledger('main', '- b'));
  const before = p.snapshot();
  const stopped = ['reports: stopped at 2 s reading the ledgers for names — nothing removed'];
  // The clock is read once to start, once for the one entry, then before ledger-a.md (3), ledger-b.md (4) and the backlog (5).
  for (const late of [4, 5]) {
    for (const dryRun of [true, false]) {
      let calls = 0;
      assert.deepEqual(sweep(p, { dryRun, clock: () => (++calls < late ? 0 : 5000) }).lines, stopped, `read ${late}`);
    }
  }
  assert.deepEqual(p.snapshot(), before);
});

test('the ledgers and the backlog are read for names up to one total: at it they are read whole, one byte past it nothing is removed, the same under --dry-run', () => {
  const MIB = 1024 * 1024;
  const make = (extra) => {
    const p = project({ git: false });
    aged(p, '.omelette/reports/old.md', 100);
    const text = ledger('main', 'a'.repeat(600 * 1024));
    p.write('.omelette/ledger-a.md', text);
    p.write('.omelette/backlog.md', 'b'.repeat(MIB - Buffer.byteLength(text) + extra));
    return p;
  };
  const at = make(0);
  assert.deepEqual(sweep(at, { namesTotalMax: MIB }).lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  const over = make(1);
  const before = over.snapshot();
  const refused = ['reports: the ledgers and the backlog hold more than 1 MiB to read for names — nothing removed'];
  assert.deepEqual(sweep(over, { namesTotalMax: MIB, dryRun: true }).lines, refused);
  assert.deepEqual(sweep(over, { namesTotalMax: MIB }).lines, refused);
  assert.deepEqual(over.snapshot(), before);
});

/** A fleet home whose config file holds `text`, as the env a sweep reads it through. */
function fleet(text) {
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  writeFileSync(join(home, 'fleet.config.json'), text);
  return { PATH: process.env.PATH, OMELETTE_HOME: home };
}
const unread = (warning) => `reports: the hygiene settings could not be read whole (${warning}) — nothing removed`;
const fromConfig = (p, env, opts = {}) => sweepLedgers(p.dir, { now: NOW, env, ...opts });

test('a fleet config that is not JSON: no report removed, one line names why, the same under --dry-run; the ledger step still moves a closed ledger', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', '- 2026-12-01 nothing to keep'));
  aged(p, '.omelette/reports/old.md', 100);
  const env = fleet('{not json');
  let message;
  try { JSON.parse('{not json'); } catch (e) { message = e.message; }
  const lines = [
    'closed: ledger-gone.md (feat/gone gone) — 0 binding rulings → .omelette/decisions.md, moved to .omelette/archive/',
    unread(`fleet config: ${join(env.OMELETTE_HOME, 'fleet.config.json')}: ${message}`.slice(0, 200)),
  ];
  const before = p.snapshot();
  assert.deepEqual(fromConfig(p, env, { dryRun: true }).lines, lines);
  assert.deepEqual(p.snapshot(), before);
  assert.deepEqual(fromConfig(p, env).lines, lines);
  assert.equal(there(p, '.omelette/reports/old.md'), true);
  assert.equal(there(p, '.omelette/archive/ledger-gone.md'), true, 'the ledger step is not held by the hygiene settings');
});

test('a hygiene value of -1 or "x", or a key nobody knows: nothing removed and the first warning named, made visible and cut to 200 characters; a valid config removes as before', () => {
  for (const [block, warning] of [
    [{ reportsKeepDays: -1 }, 'fleet config: hygiene.reportsKeepDays = -1 is invalid — ignored'],
    [{ reportsKeepDays: 'x' }, 'fleet config: hygiene.reportsKeepDays = "x" is invalid — ignored'],
    [{ [`k\u001b${'x'.repeat(300)}`]: 1 }, `fleet config: hygiene.k\\u001b${'x'.repeat(171)}`],
  ]) {
    const p = project({ git: false });
    aged(p, '.omelette/reports/old.md', 100);
    const env = fleet(JSON.stringify({ version: 1, hygiene: block }));
    const before = p.snapshot();
    assert.deepEqual(fromConfig(p, env, { dryRun: true }).lines, [unread(warning)], warning);
    assert.deepEqual(fromConfig(p, env).lines, [unread(warning)], warning);
    assert.deepEqual(p.snapshot(), before, warning);
  }
  const p = project({ git: false });
  aged(p, '.omelette/reports/old.md', 100);
  assert.deepEqual(fromConfig(p, fleet(JSON.stringify({ version: 1, hygiene: { reportsKeepDays: 30 } }))).lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.equal(there(p, '.omelette/reports/old.md'), false);
});

test('a broken config says nothing while no report is past its keep, or there is no reports directory', () => {
  const env = fleet('{not json');
  const p = project({ git: false });
  aged(p, '.omelette/reports/young.md', 59);
  aged(p, '.omelette/reports/touched-young.md', 13);
  assert.deepEqual(fromConfig(p, env).lines, []);
  const q = project({ git: false });
  assert.deepEqual(fromConfig(q, env).lines, []);
});
