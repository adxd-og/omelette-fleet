/**
 * omelette-fleet :: test/keep-clean-tester.test.mjs
 * Spec 2026-12-04 keep-clean, Design A, the cases test/keep-clean-reports.test.mjs
 * leaves open: the exact edges of an age and of the clock slack, what counts as
 * a `touched-*.md`, names in another Unicode form or with a newline, entries
 * that are no plain file, a backlog or ledger that cannot be read whole, a
 * closed ledger a collision holds, the fleet home, size labels, and the CLI's
 * own `ledger sweep` against the config it writes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, renameSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hygieneSettings } from '../core/config.mjs';
import { sweepLedgers } from '../core/ledger.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const NOW = new Date('2026-12-04T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const POSIX = process.platform === 'win32' && 'POSIX links and modes';
const ROOT = (process.getuid?.() === 0 && 'root reads a mode-000 file') || POSIX;

/** `rel` written with `text` and dated `ms` before NOW (a negative count: after it). */
function dated(p, rel, ms, text = 'x\n') {
  const path = p.write(rel, text);
  const t = new Date(NOW.getTime() - ms);
  utimesSync(path, t, t);
  return path;
}
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });
const there = (p, rel) => existsSync(join(p.dir, rel));
const R = '.omelette/reports/';

test('the age is strict at the exact edge: 14 days to the millisecond stays, 1 ms older goes; the same for 60 days', () => {
  const p = project({ git: false });
  dated(p, `${R}touched-edge.md`, 14 * DAY);
  dated(p, `${R}touched-over.md`, 14 * DAY + 1);
  dated(p, `${R}edge.md`, 60 * DAY);
  dated(p, `${R}over.md`, 60 * DAY + 1);
  assert.deepEqual(sweep(p).lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger']);
  assert.deepEqual(
    ['touched-edge.md', 'touched-over.md', 'edge.md', 'over.md'].map((n) => there(p, R + n)),
    [true, false, true, false],
  );
});

test('the clock slack is a minute: a file 60 s after now is kept and the rest is swept; one more millisecond stops the step', () => {
  const p = project({ git: false });
  dated(p, `${R}soon.md`, -60 * 1000);
  dated(p, `${R}old.md`, 100 * DAY);
  assert.deepEqual(sweep(p).lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.deepEqual([there(p, `${R}soon.md`), there(p, `${R}old.md`)], [true, false]);

  const q = project({ git: false });
  dated(q, `${R}ahead.md`, -60 * 1000 - 1);
  dated(q, `${R}old.md`, 100 * DAY);
  assert.deepEqual(sweep(q).lines, ['reports: ahead.md is dated after now — the clock may have jumped; nothing removed']);
  assert.equal(there(q, `${R}old.md`), true);
});

test('only touched-*.md is a touched record: a longer prefix, another extension or a trailing suffix keeps the 60-day age', () => {
  const p = project({ git: false });
  for (const n of ['touched-x.md', 'touched-x.json', 'touched-x.md.bak', 'xtouched-x.md', 'touched.md']) dated(p, R + n, 20 * DAY);
  assert.deepEqual(sweep(p).lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.deepEqual(
    ['touched-x.md', 'touched-x.json', 'touched-x.md.bak', 'xtouched-x.md', 'touched.md'].map((n) => there(p, R + n)),
    [false, true, true, true, true],
  );
});

test('a name in another Unicode form than the ledger writes it is the same name, and a name that only looks alike is not', () => {
  const nfc = 'café-review.md';
  const nfd = 'café-diff.md';
  const p = project({ git: false });
  // The ledger writes the first name in NFD and the second in NFC.
  p.write('.omelette/ledger-x.md', `# ledger x\n\n- 2026-12-01 ${nfc.normalize('NFD')} and ${nfd.normalize('NFC')}\n`);
  dated(p, R + nfc, 100 * DAY);
  dated(p, R + nfd, 100 * DAY);
  dated(p, `${R}cafe-review.md`, 100 * DAY); // not the same name as either
  const lines = sweep(p, { dryRun: true }).lines;
  assert.ok(lines.includes('reports: removed 1 (2 B), kept 2 named by an open ledger'), lines.join(' | '));
  sweep(p);
  assert.deepEqual([there(p, R + nfc), there(p, R + nfd), there(p, `${R}cafe-review.md`)].sort(), [false, true, true]);
});

test('a name with a newline or a control character is removed like any other and printed on one line, left or refused', { skip: POSIX }, () => {
  const p = project({ git: false });
  dated(p, `${R}two\nlines.md`, 100 * DAY);
  mkdirSync(join(p.dir, R, 'dir\nname'));
  utimesSync(join(p.dir, R, 'dir\nname'), new Date(NOW - 100 * DAY), new Date(NOW - 100 * DAY));
  const lines = sweep(p).lines;
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /[\n\r\u001b]/);
  assert.match(lines[0], /^reports: removed 1 \(2 B\), kept 0 named by an open ledger; left 1 not single regular files: dir.*name$/);
  assert.equal(there(p, `${R}two\nlines.md`), false);
  assert.equal(there(p, `${R}dir\nname`), true);

  const q = project({ git: false });
  dated(q, `${R}ahead\n\u001b[31m.md`, -DAY);
  const refused = sweep(q).lines;
  assert.equal(refused.length, 1);
  assert.doesNotMatch(refused[0], /[\n\r\u001b]/);
  assert.match(refused[0], /is dated after now — the clock may have jumped; nothing removed$/);
});

test('a backlog that is a link, a directory, unreadable or past 4 MiB keeps every report; an absent one does not', { skip: ROOT }, () => {
  const refused = (code) => [`reports: backlog.md could not be read for the names it holds (${code}) — nothing removed`];
  const setup = () => {
    const p = project({ git: false });
    dated(p, `${R}named.md`, 100 * DAY);
    dated(p, `${R}other.md`, 100 * DAY);
    return p;
  };
  const target = join(mkdtempSync(join(tmpdir(), 'omelette-bl-')), 'real.md');
  writeFileSync(target, '| named.md |\n');

  const link = setup();
  symlinkSync(target, join(link.dir, '.omelette', 'backlog.md'));
  assert.deepEqual(sweep(link).lines, refused('EINVAL'));
  assert.deepEqual([there(link, `${R}named.md`), there(link, `${R}other.md`)], [true, true]);

  const dangling = setup();
  symlinkSync(join(tmpdir(), 'omelette-no-such-backlog'), join(dangling.dir, '.omelette', 'backlog.md'));
  assert.deepEqual(sweep(dangling).lines, refused('EINVAL'));

  const dir = setup();
  mkdirSync(join(dir.dir, '.omelette', 'backlog.md'));
  assert.deepEqual(sweep(dir, { dryRun: true }).lines, refused('EINVAL'));
  assert.deepEqual(sweep(dir).lines, refused('EINVAL'));
  assert.equal(there(dir, `${R}other.md`), true);

  const big = setup();
  writeFileSync(join(big.dir, '.omelette', 'backlog.md'), Buffer.alloc(4 * 1024 * 1024 + 1, 0x61));
  assert.deepEqual(sweep(big).lines, refused('EFBIG'));
  assert.equal(there(big, `${R}other.md`), true);

  const edge = setup();
  writeFileSync(join(edge.dir, '.omelette', 'backlog.md'), `named.md${'a'.repeat(4 * 1024 * 1024 - 8)}`);
  assert.deepEqual(sweep(edge).lines, ['reports: removed 1 (2 B), kept 1 named by an open ledger'], 'exactly 4 MiB is read whole');

  const bad = setup();
  const b = join(bad.dir, '.omelette', 'backlog.md');
  writeFileSync(b, '| named.md |\n');
  chmodSync(b, 0o000);
  assert.deepEqual(sweep(bad).lines, refused('EACCES'));
  chmodSync(b, 0o644);
  assert.deepEqual(sweep(bad).lines, ['reports: removed 1 (2 B), kept 1 named by an open ledger']);
});

test('a ledger past 4 MiB, a ledger directory and several unreadable ledgers stop the step; the line counts them and names the first by name order', { skip: POSIX }, () => {
  const p = project({ git: false });
  dated(p, `${R}old.md`, 100 * DAY);
  p.write('.omelette/ledger-big.md', `# ledger\nbranch: main\n${'a'.repeat(4 * 1024 * 1024)}\n`);
  assert.deepEqual(sweep(p).lines, ['reports: ledger-big.md could not be read for the names it holds (EFBIG) — nothing removed']);
  assert.equal(there(p, `${R}old.md`), true);

  const q = project({ git: false });
  dated(q, `${R}old.md`, 100 * DAY);
  const real = join(mkdtempSync(join(tmpdir(), 'omelette-real-')), 'l.md');
  writeFileSync(real, ledger('main'));
  symlinkSync(real, join(q.dir, '.omelette', 'ledger-b.md'));
  mkdirSync(join(q.dir, '.omelette', 'ledger-a.md'));
  q.write('.omelette/ledger-c.md', ledger('main'));
  assert.deepEqual(sweep(q).lines, ['reports: 2 ledger file(s) in .omelette could not be read (ledger-a.md) — nothing removed']);
  assert.equal(there(q, `${R}old.md`), true);
});

test('an unreadable ledger says nothing while no report is past its keep', { skip: ROOT }, () => {
  const p = project({ git: false });
  const x = p.write('.omelette/ledger-x.md', '# ledger x\n');
  dated(p, `${R}fresh.md`, DAY);
  chmodSync(x, 0o000);
  assert.deepEqual(sweep(p).lines, []);
  chmodSync(x, 0o644);
});

test('a closed ledger whose archive name is taken stays in .omelette and still protects the reports it names', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', '- 2026-12-01 gone-review.md'));
  p.write('.omelette/archive/ledger-gone.md', 'an earlier plan of the same name\n');
  dated(p, `${R}gone-review.md`, 100 * DAY);
  dated(p, `${R}nobody.md`, 100 * DAY);
  assert.deepEqual(sweep(p).lines, [
    'collision: ledger-gone.md — .omelette/archive/ledger-gone.md exists; left in place',
    'reports: removed 1 (2 B), kept 1 named by an open ledger',
  ]);
  assert.deepEqual([there(p, `${R}gone-review.md`), there(p, `${R}nobody.md`)], [true, false]);
});

test('the fleet home is not a project: its .omelette/reports is never swept', () => {
  const p = project({ git: false });
  dated(p, `${R}old.md`, 100 * DAY);
  const r = sweepLedgers(p.dir, { now: NOW, hygiene: H, env: { PATH: process.env.PATH, OMELETTE_HOME: join(p.dir, '.omelette') } });
  assert.deepEqual(r.lines, []);
  assert.equal(there(p, `${R}old.md`), true);
});

test('a reports directory nobody can read, or a reports that is a plain file: nothing removed, one line', { skip: ROOT }, () => {
  const p = project({ git: false });
  dated(p, `${R}old.md`, 100 * DAY);
  chmodSync(join(p.dir, R), 0o000);
  const lines = sweep(p).lines;
  chmodSync(join(p.dir, R), 0o755);
  assert.deepEqual(lines, ['reports: .omelette/reports cannot be read (EACCES) — nothing removed']);
  assert.equal(there(p, `${R}old.md`), true);

  const q = project({ git: false });
  q.write('.omelette/reports', 'not a directory\n');
  assert.deepEqual(sweep(q).lines, ['reports: .omelette/reports is not a directory (a symlink is refused) — nothing removed']);
});

test('the size in the line: bytes under 1024, whole KB, MB with one decimal', () => {
  const size = (n) => {
    const p = project({ git: false });
    dated(p, `${R}old.md`, 100 * DAY, 'a'.repeat(n));
    return sweep(p).lines[0];
  };
  assert.equal(size(1023), 'reports: removed 1 (1023 B), kept 0 named by an open ledger');
  assert.equal(size(1024), 'reports: removed 1 (1 KB), kept 0 named by an open ledger');
  assert.equal(size(1536), 'reports: removed 1 (2 KB), kept 0 named by an open ledger');
  assert.equal(size(1048576), 'reports: removed 1 (1.0 MB), kept 0 named by an open ledger');
  assert.equal(size(1572864), 'reports: removed 1 (1.5 MB), kept 0 named by an open ledger');
});

test('the CLI: --dry-run prints the line and writes nothing, the real run removes, and set hygiene.<key>=0 keeps the file', { skip: POSIX }, () => {
  const home = mkdtempSync(join(tmpdir(), 'omelette-cli-home-'));
  const cli = (args, cwd) => {
    const r = spawnSync(process.execPath, [BIN, ...args], {
      cwd, encoding: 'utf8', timeout: 5000,
      env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0' },
    });
    return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
  };
  const old = new Date(Date.now() - 100 * DAY);
  const make = () => {
    const p = project({ git: false });
    utimesSync(p.write(`${R}old.md`, 'x\n'), old, old);
    return p;
  };
  const p = make();
  const dry = cli(['ledger', 'sweep', '--dry-run'], p.dir);
  assert.equal(dry.code, 0, dry.err);
  assert.equal(dry.out, 'reports: removed 1 (2 B), kept 0 named by an open ledger\ndry run — nothing written\n');
  assert.equal(there(p, `${R}old.md`), true);
  const real = cli(['ledger', 'sweep'], p.dir);
  assert.equal(real.code, 0, real.err);
  assert.equal(real.out, 'reports: removed 1 (2 B), kept 0 named by an open ledger\n');
  assert.equal(there(p, `${R}old.md`), false);
  assert.equal(cli(['ledger', 'sweep'], p.dir).out, 'sweep: nothing to do\n');

  assert.equal(cli(['set', 'hygiene.reportsKeepDays=0'], p.dir).code, 0);
  const q = make();
  assert.equal(cli(['ledger', 'sweep'], q.dir).out, 'sweep: nothing to do\n');
  assert.equal(there(q, `${R}old.md`), true);
  assert.equal(cli(['set', 'hygiene.reportsKeepDays=30'], q.dir).code, 0);
  assert.equal(cli(['ledger', 'sweep'], q.dir).out, 'reports: removed 1 (2 B), kept 0 named by an open ledger\n');
  assert.equal(there(q, `${R}old.md`), false);
});

/** A clock that runs `act` on its `n`th read (1 = the start; pass 1 reads once per entry, then once per file read for names, pass 2 once per candidate) and then stays at 0. */
const clockActing = (n, act) => {
  let calls = 0;
  return () => { if (++calls === n) act(); return 0; };
};

test('a report changed between the two passes is not removed: replaced by a newer file, by a link, hard-linked, rewritten, touched; one that vanished is not counted', { skip: POSIX }, () => {
  const base = (names = ['a.md']) => {
    const p = project({ git: false });
    for (const n of names) dated(p, R + n, 100 * DAY);
    return p;
  };
  const a = (p) => join(p.dir, R, 'a.md');
  const read = (p, rel) => p.read(rel);

  // Two entries: the fourth clock read comes after pass 1 (before the backlog is read for names), before pass 2.
  const fresh = base(['a.md', 'b.md']);
  assert.deepEqual(sweep(fresh, { clock: clockActing(4, () => { writeFileSync(a(fresh), 'newer\n'); }) }).lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.deepEqual([there(fresh, `${R}a.md`), there(fresh, `${R}b.md`)], [true, false]);
  assert.equal(read(fresh, `${R}a.md`), 'newer\n', 'a file another session rewrote');

  const touched = base();
  assert.deepEqual(sweep(touched, { clock: clockActing(3, () => { utimesSync(a(touched), NOW, NOW); }) }).lines, []);
  assert.equal(there(touched, `${R}a.md`), true, 'a file another session touched');

  const swapped = base();
  const outside = join(mkdtempSync(join(tmpdir(), 'omelette-out-')), 'theirs.md');
  writeFileSync(outside, 'theirs\n');
  utimesSync(outside, new Date(NOW - 100 * DAY), new Date(NOW - 100 * DAY));
  assert.deepEqual(sweep(swapped, { clock: clockActing(3, () => {
    symlinkSync(outside, `${a(swapped)}.tmp`);
    // rename over the old file: a.md is now a link to a file outside .omelette
    renameSync(`${a(swapped)}.tmp`, a(swapped));
  }) }).lines, []);
  assert.equal(there(swapped, `${R}a.md`), true);
  assert.equal(existsSync(outside), true);

  const linked = base();
  assert.deepEqual(sweep(linked, { clock: clockActing(3, () => { linkSync(a(linked), join(linked.dir, '.omelette', 'second-name.md')); }) }).lines, []);
  assert.equal(there(linked, `${R}a.md`), true);
  assert.equal(there(linked, '.omelette/second-name.md'), true);

  // A different file of the same size and the same mtime, under the same name: only its inode tells.
  const twin = base();
  assert.deepEqual(sweep(twin, { clock: clockActing(3, () => {
    writeFileSync(`${a(twin)}.twin`, 'x\n');
    utimesSync(`${a(twin)}.twin`, new Date(NOW - 100 * DAY), new Date(NOW - 100 * DAY));
    renameSync(`${a(twin)}.twin`, a(twin));
  }) }).lines, []);
  assert.equal(there(twin, `${R}a.md`), true, 'a twin with the same size and mtime');

  // The same file, longer, its mtime put back.
  const grown = base();
  assert.deepEqual(sweep(grown, { clock: clockActing(3, () => {
    appendFileSync(a(grown), 'more\n');
    utimesSync(a(grown), new Date(NOW - 100 * DAY), new Date(NOW - 100 * DAY));
  }) }).lines, []);
  assert.equal(there(grown, `${R}a.md`), true, 'a file another session appended to');

  const gone = base();
  assert.deepEqual(sweep(gone, { clock: clockActing(3, () => { unlinkSync(a(gone)); }) }).lines, []);
});

test('reports/ turned into a link, or swapped for another directory, between the passes: nothing removed through or beside it', { skip: POSIX }, () => {
  const p = project({ git: false });
  dated(p, `${R}old.md`, 100 * DAY);
  const aside = join(p.dir, '.omelette', 'reports-aside');
  const lines = sweep(p, { clock: clockActing(3, () => { renameSync(join(p.dir, R), aside); symlinkSync(aside, join(p.dir, '.omelette', 'reports')); }) }).lines;
  assert.deepEqual(lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; stopped — .omelette/reports changed under the sweep']);
  assert.equal(existsSync(join(aside, 'old.md')), true);

  const q = project({ git: false });
  dated(q, `${R}old.md`, 100 * DAY);
  const away = join(q.dir, '.omelette', 'reports-away');
  const copy = clockActing(3, () => {
    renameSync(join(q.dir, R), away);
    mkdirSync(join(q.dir, R));
    const t = new Date(NOW - 100 * DAY);
    utimesSync(q.write(`${R}old.md`, 'x\n'), t, t);
  });
  assert.deepEqual(sweep(q, { clock: copy }).lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; stopped — .omelette/reports changed under the sweep']);
  assert.equal(there(q, `${R}old.md`), true, 'the copy another session made');
  assert.equal(existsSync(join(away, 'old.md')), true);
});

test('a git that cannot answer, or a refused register: line, stops the whole sweep: the ledger step\'s line and no report removed', { skip: GIT_SKIP }, () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-x.md', ledger('feat/x', '- 2026-12-01 x'));
  dated(p, `${R}old.md`, 100 * DAY);
  const r = sweep(p);
  assert.equal(r.lines.length, 1);
  assert.match(r.lines[0], /^sweep: .* — nothing swept$/);
  assert.equal(there(p, `${R}old.md`), true);

  // A refused register: line stops it the same way.
  const q = project({ git: false });
  q.write('.omelette/decisions.md', 'register: /somewhere/else.md\n');
  dated(q, `${R}old.md`, 100 * DAY);
  assert.deepEqual(sweep(q).lines, ['register: /somewhere/else.md refused (absolute path) — nothing swept']);
  assert.equal(there(q, `${R}old.md`), true);
});

test('five left entries are named, the rest counted', { skip: POSIX }, () => {
  const make = (n) => {
    const p = project({ git: false });
    for (let i = 1; i <= n; i++) {
      mkdirSync(join(p.dir, R, `d${i}`), { recursive: true });
      utimesSync(join(p.dir, R, `d${i}`), new Date(NOW - 100 * DAY), new Date(NOW - 100 * DAY));
    }
    return p;
  };
  assert.deepEqual(sweep(make(5)).lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; left 5 not single regular files: d1, d2, d3, d4, d5']);
  assert.deepEqual(sweep(make(7)).lines, ['reports: removed 0 (0 B), kept 0 named by an open ledger; left 7 not single regular files: d1, d2, d3, d4, d5, +2 more']);
});

test('the 2 s deadline is passed only past 2000 ms: a clock exactly 2 s on does not stop the step', () => {
  const p = project({ git: false });
  for (const n of ['a.md', 'b.md']) dated(p, R + n, 100 * DAY);
  let calls = 0;
  assert.deepEqual(sweep(p, { clock: () => (++calls === 1 ? 0 : 2000) }).lines, ['reports: removed 2 (4 B), kept 0 named by an open ledger']);
});

test('a bad value in the hygiene block is a warning and the default, never a longer or shorter keep; with a broken config file the sweep removes nothing and says why', () => {
  const fleet = (text) => {
    const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
    writeFileSync(join(home, 'fleet.config.json'), text);
    return { PATH: process.env.PATH, OMELETTE_HOME: home };
  };
  const bad = hygieneSettings(fleet('{"version":1,"hygiene":{"touchedKeepDays":"x","reportsKeepDays":1.5,"laneMaxKB":-1,"keepAll":1}}'));
  assert.deepEqual([bad.touchedKeepDays, bad.reportsKeepDays, bad.laneMaxKB], [14, 60, 64]);
  assert.deepEqual(bad.sources, { touchedKeepDays: 'default', reportsKeepDays: 'default', laneMaxKB: 'default' });
  assert.deepEqual(bad.warnings, [
    'fleet config: hygiene.touchedKeepDays = "x" is invalid — ignored',
    'fleet config: hygiene.reportsKeepDays = 1.5 is invalid — ignored',
    'fleet config: hygiene.laneMaxKB = -1 is invalid — ignored',
    'fleet config: hygiene.keepAll is not a known key — ignored',
  ]);
  const flat = hygieneSettings(fleet('{"version":1,"hygiene":"abc"}'));
  assert.deepEqual([flat.touchedKeepDays, flat.reportsKeepDays], [14, 60]);
  assert.deepEqual(flat.warnings, ['fleet config: hygiene is not an object — ignored']);

  // The sweep reads those values: 1.5 days is not what a 30-day-old report is kept for.
  const p = project({ git: false });
  dated(p, `${R}month.md`, 30 * DAY);
  assert.deepEqual(sweepLedgers(p.dir, { now: NOW, env: fleet('{"version":1,"hygiene":{"reportsKeepDays":1.5}}') }).lines, []);
  assert.equal(there(p, `${R}month.md`), true);
  // A config that is not JSON: silent while nothing is past the default keep; past it, nothing is removed and the line says why.
  assert.equal(sweepLedgers(p.dir, { now: NOW, env: fleet('{not json') }).lines.length, 0, 'a 30-day report is inside the 60-day default');
  dated(p, `${R}year.md`, 400 * DAY);
  assert.match(sweepLedgers(p.dir, { now: NOW, env: fleet('{not json') }).lines.join('\n'), /^reports: the hygiene settings could not be read whole \(fleet config: [^\n]+\) — nothing removed$/);
  assert.equal(there(p, `${R}year.md`), true, 'a broken config removes nothing past the default keep (session ruling after Task 3)');
  // A huge value from the file keeps a file from 1970.
  const q = project({ git: false });
  utimesSync(q.write(`${R}old.md`, 'x\n'), new Date(0), new Date(0));
  assert.deepEqual(sweepLedgers(q.dir, { now: NOW, env: fleet('{"version":1,"hygiene":{"reportsKeepDays":1e305}}') }).lines, []);
  assert.equal(there(q, `${R}old.md`), true);
});
