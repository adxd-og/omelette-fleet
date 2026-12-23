/**
 * omelette-fleet :: test/ledger-keeps.test.mjs
 * Spec 2026-12-23 debt, T1: whose a ledger is (a file git tracks is the
 * repository's) and what the sweep keeps — a standing ledger's binding
 * rulings, a struck one, the register's own bytes, a report the register names,
 * the ledger of a branch not born yet, a move cut short.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handoffOffsets, handoffStamp, harvestBindings, isTracked, listLedgers, newerArchivedHandoff, omeletteStats, openLedger, readRegisterPath, registerStats, stampKey, sweepLedgers, trackedNames } from '../core/ledger.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const POSIX = process.platform === 'win32' && 'POSIX shell stubs';
const FENCE = '`'.repeat(3);
const REGISTER = '.omelette/decisions.md';
const R = (s) => `Ruling(binding): ${s} — why — cost`;
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });
const there = (p, rel) => existsSync(join(p.dir, rel));
const old = (p, rel) => { const t = new Date(NOW - 100 * DAY); utimesSync(p.write(rel, 'x\n'), t, t); };

/** An absolute PATH whose `git` fails `verb` as `how` says (a line of sh) and is the real git for the rest. */
function gitFailing(verb, how) {
  const real = spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8', timeout: 5000 }).stdout.trim();
  const bin = mkdtempSync(join(tmpdir(), 'omelette-stub-'));
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do if [ "$a" = ${verb} ]; then ${how}; fi; done\nexec '${real}' "$@"\n`);
  chmodSync(join(bin, 'git'), 0o755);
  return { PATH: `${bin}:${process.env.PATH}` };
}

// ─── 1–3: a tracked file is the repository's ─────────────────────────────────

test('a tracked ledger is foreign whatever its header: not harvested, moved or cut, all of them named in one line; the session\'s own beside it is swept', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-theirs.md', ledger('feat/gone', `- 2026-10-02 ${R('planted')}`));
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - a)', R('planted in a lane'), 'x'.repeat(70000), '## Handoff (2026-12-03 - b)'));
  p.write('.omelette/ledger-notes.md', '# no header\n');
  p.git(['add', '-f', '.omelette']);
  p.git(['commit', '-q', '-m', 'theirs']);
  p.write('.omelette/ledger-ours.md', ledger('feat/gone', `- 2026-10-02 ${R('ours')}`));
  const theirs = ['theirs', 'lane', 'notes'].map((n) => [n, p.read(`.omelette/ledger-${n}.md`)]);
  const lines = [
    'closed: ledger-ours.md (feat/gone gone) — 1 binding ruling → .omelette/decisions.md, moved to .omelette/archive/',
    'foreign: ledger-lane.md, ledger-notes.md, ledger-theirs.md — tracked by git, so the repository\'s: not swept (to adopt one: git rm --cached .omelette/<name>)',
  ];
  assert.deepEqual(sweep(p, { dryRun: true }).lines, lines);
  const r = sweep(p);
  assert.deepEqual(r.lines, lines);
  assert.equal(r.error, null);
  assert.deepEqual(r.ledgers.map((l) => `${l.name}:${l.state}`), ['ledger-lane.md:foreign', 'ledger-notes.md:foreign', 'ledger-theirs.md:foreign']);
  assert.equal(p.read(REGISTER), `- 2026-10-02 · ours · ${R('ours')}\n`);
  for (const [n, text] of theirs) assert.equal(p.read(`.omelette/ledger-${n}.md`), text, n);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'archive')), ['ledger-ours.md']);

  p.git(['rm', '-q', '--cached', '.omelette/ledger-theirs.md']);
  assert.match(sweep(p).lines[0], /^closed: ledger-theirs\.md /, 'adopted as the line says');
});

test('a directory the repository spells in another case is the same .omelette on a filesystem that says so; a submodule at .omelette is the repository\'s whole', { skip: GIT_SKIP }, () => {
  const p = project();
  p.git(['config', 'core.ignorecase', 'false']);
  const blob = p.git(['hash-object', '-w', '--stdin']); // stdin is empty
  p.git(['update-index', '--add', '--cacheinfo', `100644,${blob},.Omelette/ledger-x.md`]);
  p.write('.omelette/ledger-x.md', ledger('feat/gone'));
  assert.equal(listLedgers(p.dir).ledgers[0].state, 'foreign');

  const q = project();
  q.git(['update-index', '--add', '--cacheinfo', `160000,${q.git(['rev-parse', 'HEAD'])},.omelette`]);
  q.write('.omelette/ledger-x.md', ledger('feat/gone'));
  assert.equal(listLedgers(q.dir).ledgers[0].state, 'foreign');
});

test('trackedNames: the tracked names under .omelette from the project\'s directory, none for an ignored one, or why git could not say', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  p.write('sub/.omelette/backlog.md', 'x\n');
  p.write('sub/.omelette/mine.md', 'x\n');
  p.git(['add', '-f', 'sub/.omelette/backlog.md']);
  const sub = trackedNames(join(p.dir, 'sub'));
  assert.deepEqual([isTracked(sub, '.omelette/backlog.md'), isTracked(sub, '.omelette/mine.md')], [true, false]);
  assert.deepEqual(trackedNames(p.dir), { names: new Set() });
  assert.deepEqual(trackedNames(project({ git: false }).dir), { error: 'not-a-repo', command: 'ls-files' });
  const broken = trackedNames(p.dir, { env: gitFailing('ls-files', 'echo "fatal: index file corrupt" >&2; exit 128') });
  assert.deepEqual(broken, { error: 'git-failed', command: 'ls-files', detail: 'fatal: index file corrupt' });
  assert.equal(isTracked(broken, '.omelette/backlog.md'), false);
});

test('asking what is tracked runs no fsmonitor program the repository\'s config names', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  const ran = join(p.dir, '.git', 'ran');
  const hook = p.write('.git/monitor', `#!/bin/sh\n: >> '${ran}'\nprintf 'tok\\0/\\0'\n`);
  chmodSync(hook, 0o755);
  p.write('.omelette/ledger-x.md', ledger('feat/x'));
  p.git(['add', '-f', '.omelette']);
  p.git(['config', 'core.fsmonitor', hook]);
  p.git(['status', '--porcelain']); // the index gains its fsmonitor record
  assert.equal(existsSync(ran), true, 'the fixture runs it');
  rmSync(ran);
  assert.equal(isTracked(trackedNames(p.dir), '.omelette/ledger-x.md'), true);
  assert.equal(existsSync(ran), false);
});

test('git that cannot say what is tracked: nothing is moved, cut, harvested or removed, and the line says why', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', `- 2026-10-02 ${R('a')}`));
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - a)', R('b'), 'x'.repeat(70000), '## Handoff (2026-12-03 - b)'));
  old(p, '.omelette/reports/old.md');
  const before = p.snapshot();
  assert.deepEqual(sweep(p, { env: gitFailing('ls-files', 'echo "fatal: index file corrupt" >&2; exit 128') }).lines, ['sweep: git ls-files failed (fatal: index file corrupt) — nothing swept']);
  assert.deepEqual(p.snapshot(), before);
});

test('a tracked .omelette/decisions.md redirects nothing; an untracked one may name a tracked register', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write(REGISTER, 'register: docs/D.md\n');
  p.write('docs/D.md', '# D\n');
  p.git(['add', 'docs/D.md']);
  p.write('.omelette/ledger-a.md', ledger('feat/a', `- 2026-10-02 ${R('a')}`));
  assert.equal(sweep(p).register.rel, 'docs/D.md');
  assert.equal(p.read('docs/D.md'), `# D\n- 2026-10-02 · a · ${R('a')}\n`);

  p.git(['add', '-f', REGISTER]);
  assert.deepEqual(readRegisterPath(p.dir, { tracked: trackedNames(p.dir) }), { path: join(p.dir, REGISTER), rel: REGISTER, via: null });
  p.write('.omelette/ledger-b.md', ledger('feat/b', `- 2026-10-02 ${R('b')}`));
  assert.equal(sweep(p).register.rel, REGISTER);
  assert.equal(p.read('docs/D.md'), `# D\n- 2026-10-02 · a · ${R('a')}\n`, 'the file the repository named gains nothing');
});

test('a report the repository tracks is not the sweep\'s to remove, whatever its age', { skip: GIT_SKIP }, () => {
  const p = project();
  old(p, '.omelette/reports/theirs.md');
  p.git(['add', '-f', '.omelette/reports/theirs.md']);
  old(p, '.omelette/reports/ours.md');
  assert.deepEqual(sweep(p).lines, ['reports: removed 1 (2 B), kept 0 named by an open ledger']);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'reports')), ['theirs.md']);
});

// ─── 4–6: the register ───────────────────────────────────────────────────────

test('a standing ledger\'s binding rulings reach the register at every sweep, before the cut; the ledger is not moved or marked, and only a sweep that added one says so', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R('first')}`));
  const lane = p.read('.omelette/ledger-lane.md');
  const line = (n, s) => `standing: ledger-lane.md — ${n} binding ruling${s} → .omelette/decisions.md`;
  const before = p.snapshot();
  assert.deepEqual(sweep(p, { dryRun: true }).lines, [line(1, '')]);
  assert.deepEqual(p.snapshot(), before);
  assert.deepEqual(sweep(p).lines, [line(1, '')]);
  assert.equal(p.read('.omelette/ledger-lane.md'), lane);
  assert.equal(p.read(REGISTER), `- 2026-12-01 · lane · ${R('first')}\n`);
  assert.deepEqual(sweep(p).lines, []);

  appendFileSync(join(p.dir, '.omelette', 'ledger-lane.md'), ['## Handoff (2026-12-02 - a)', `- 2026-12-02 ${R('second')}`, `- 2026-12-02 ${R('third')}`, 'x'.repeat(70000), '## Handoff (2026-12-03 - b)', ''].join('\n'));
  assert.deepEqual(sweep(p).lines, [line(2, 's'), 'lane: ledger-lane.md cut at its last handoff — the lines above it → .omelette/archive/ledger-lane-2026-12-03.md']);
  assert.equal(p.read(REGISTER), ['first', 'second', 'third'].map((s, i) => `- 2026-12-0${i ? 2 : 1} · lane · ${R(s)}\n`).join(''));
});

test('a lane that gained a ruling and a handoff after its rulings were taken is not cut in that sweep: the next one takes the ruling, then cuts', () => {
  const p = project({ git: false });
  const lane = p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - a)', 'x'.repeat(70000), '## Handoff (2026-12-02 - b)'));
  p.write('.omelette/reports/young.md', 'x\n');
  utimesSync(join(p.dir, '.omelette', 'reports', 'young.md'), NOW, NOW);
  let asked = 0; // the reports step asks the clock first between the two reads of the lane
  const clock = () => { if (++asked === 1) appendFileSync(lane, `${R('late')}\n## Handoff (2026-12-03 - c)\n`); return 0; };
  assert.deepEqual(sweep(p, { clock }).lines, ['lane: ledger-lane.md not cut — it changed while it was being cut; the next sweep tries again']);
  assert.deepEqual(sweep(p).lines.map((l) => l.split(' — ')[0]), ['standing: ledger-lane.md', 'lane: ledger-lane.md cut at its last handoff']);
  assert.match(p.read(REGISTER), /late — why — cost\n$/);
});

test('a struck ruling is never appended again, from a closed ledger or a standing one, however the strike is joined to it', { skip: GIT_SKIP }, () => {
  for (const strike of [' — superseded by 1.12.0', ' superseded by x', '. — Superseded by: y (2026-12-01)', ' (superseded by z)']) {
    const p = project();
    p.write('.omelette/ledger-gone.md', ledger('feat/gone', `- 2026-12-01 ${R('old')}`));
    p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R('old')}`, R('old')));
    const register = ['gone', 'lane'].map((plan) => `- 2026-11-01 · ${plan} · ${R('old')}${strike}\n`).join('');
    p.write(REGISTER, register);
    assert.equal(sweep(p).lines.length, 1, strike);
    assert.equal(p.read(REGISTER), register, strike);
  }
});

test('two rulings that differ in their last sign alone are two', () => {
  const p = project({ git: false });
  const rulings = ['C', 'C++', '10', '10%'].map((end) => `Ruling(binding): a — why — ${end}`);
  p.write('.omelette/ledger-lane.md', ledger('main', ...rulings.map((r) => `- 2026-12-01 ${r}`)));
  sweep(p);
  for (const r of rulings) assert.ok(p.read(REGISTER).includes(`· ${r}\n`), r);
});

test('the register is appended to, never rewritten: the same file, its earlier bytes kept even where they are not UTF-8, a last line without its newline ended first', { skip: POSIX }, () => {
  const p = project({ git: false });
  const path = p.write(REGISTER, '');
  const bytes = Buffer.concat([Buffer.from('# D\r\n'), Buffer.from([0xff, 0xfe, 0xe9]), Buffer.from('\n- no newline at the end')]);
  writeFileSync(path, bytes);
  const { ino } = statSync(path);
  p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R('a')}`));
  sweep(p);
  assert.ok(readFileSync(path).equals(Buffer.concat([bytes, Buffer.from(`\n- 2026-12-01 · lane · ${R('a')}\n`)])));
  assert.equal(statSync(path).ino, ino);
});

// ─── 7, 8, 10: what stays and what is finished ───────────────────────────────

test('a ledger opened on a branch with no commit yet is open; it is closed once HEAD names another branch', { skip: GIT_SKIP }, () => {
  const p = project();
  p.git(['symbolic-ref', 'HEAD', 'refs/heads/feat/first']);
  assert.deepEqual(openLedger(p.dir, 'first'), { rel: '.omelette/ledger-first.md', branch: 'feat/first' });
  const r = sweep(p);
  assert.deepEqual(r.lines, []);
  assert.equal(r.ledgers[0].state, 'open');
  p.git(['symbolic-ref', 'HEAD', 'refs/heads/main']);
  assert.match(sweep(p).lines[0], /^closed: ledger-first\.md /);
});

test('a report named only in the register is kept, one named by a ruling this very sweep takes there too, the same under --dry-run', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write(REGISTER, 'register: docs/D.md\n');
  p.write('docs/D.md', `- 2026-10-01 · p · ${R('see held.md')}\n`);
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', `- 2026-10-02 ${R('see fresh.md')}`));
  for (const n of ['held', 'fresh', 'nobody']) old(p, `.omelette/reports/${n}.md`);
  const kept = 'reports: removed 1 (2 B), kept 2 named by an open ledger';
  assert.equal(sweep(p, { dryRun: true }).lines[1], kept);
  assert.equal(sweep(p).lines[1], kept);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'reports')), ['fresh.md', 'held.md']);
});

test('a move cut short between its link and its unlink is finished: the archive already holds that very file', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  const text = `${ledger('feat/gone', `- 2026-10-02 ${R('a')}`)}closed 2026-12-04T11:00:00.000Z by sweep — 1 binding ruling → .omelette/decisions.md\n`;
  const src = p.write('.omelette/ledger-gone.md', text);
  p.write(REGISTER, `- 2026-10-02 · gone · ${R('a')}\n`);
  mkdirSync(join(p.dir, '.omelette', 'archive'));
  linkSync(src, join(p.dir, '.omelette', 'archive', 'ledger-gone.md'));
  const r = sweep(p);
  assert.deepEqual(r.lines, ['closed: ledger-gone.md (feat/gone gone) — 1 binding ruling → .omelette/decisions.md, moved to .omelette/archive/']);
  assert.equal(r.archived, 1);
  assert.equal(there(p, '.omelette/ledger-gone.md'), false);
  assert.equal(p.read('.omelette/archive/ledger-gone.md'), text);
  assert.equal(p.read(REGISTER), `- 2026-10-02 · gone · ${R('a')}\n`);
});

// ─── 9, 11, 12 ───────────────────────────────────────────────────────────────

test('an inline span at the start of a line opens no fence, and a fence that never closes hides nothing after it — for the rulings and the handoffs alike', () => {
  const inline = [`${FENCE}npm test${FENCE} is green`, R('a'), '## Handoff (2026-12-01)'].join('\n');
  const nested = [FENCE, 'x', `${FENCE}bash`, R('quoted'), FENCE, R('a'), '## Handoff (2026-12-01)'].join('\n'); // a line with an info string closes nothing
  const open = [`${FENCE}sh`, 'npm test', R('a'), '~~~', R('quoted'), '~~~', '## Handoff (2026-12-01)'].join('\n');
  for (const text of [inline, open, nested]) {
    assert.deepEqual(harvestBindings(text).map((b) => b.ruling), [R('a')], text);
    assert.deepEqual(handoffOffsets(text), [text.indexOf('## Handoff')], text);
  }
});

/** `body` run by a node of its own in the timezone `tz`; what it prints. */
function inZone(tz, body) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import * as L from ${JSON.stringify(new URL('../core/ledger.mjs', import.meta.url).href)};\n${body}`], { encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, TZ: tz } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test('stampKey: a Z time and a local one compare as instants; a missing time is the one handed in, local', () => {
  const key = (h, missing) => stampKey(handoffStamp(`## Handoff (${h})`), missing);
  assert.equal(key('2026-12-05 21:03Z'), Date.UTC(2026, 11, 5, 21, 3));
  assert.equal(key('2026-12-05 21:03'), new Date(2026, 11, 5, 21, 3).getTime());
  assert.equal(key('2026-12-05', '23:59'), new Date(2026, 11, 5, 23, 59).getTime());
  const p = project({ git: false });
  p.write('.omelette/archive/ledger-gone.md', '## Handoff (2026-12-05 21:03Z — merged)\n');
  const ask = `console.log(L.newerArchivedHandoff(${JSON.stringify(p.dir)}, { shown: '## Handoff (2026-12-05 22:00 — lane)' })?.name ?? 'none')`;
  assert.equal(inZone('Etc/GMT-3', ask), 'ledger-gone.md', '21:03Z is 00:03 there, after 22:00');
  assert.equal(inZone('Etc/GMT+3', ask), 'none', '21:03Z is 18:03 there');
  assert.equal(newerArchivedHandoff(p.dir)?.name, 'ledger-gone.md');
});

test('an undated ruling and the archive of a lane cut on an undated handoff take the local day', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff', R('undated'), 'x'.repeat(70000), '## Handoff'));
  inZone('Etc/GMT-3', `L.sweepLedgers(${JSON.stringify(p.dir)}, { now: new Date('2026-12-04T22:30:00.000Z'), hygiene: ${JSON.stringify(H)} })`);
  assert.equal(p.read(REGISTER), `- 2026-12-05 · lane · ${R('undated')}\n`);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'archive')), ['ledger-lane-2026-12-05.md']);
});

test('ledger open refuses the fleet home, one that is not there yet included, and writes nothing', { skip: GIT_SKIP }, () => {
  const refused = { error: '.omelette here is the fleet home, not a project\'s — run it in the project' };
  const p = project();
  const env = { ...process.env, OMELETTE_HOME: join(p.dir, '.omelette') };
  assert.deepEqual(openLedger(p.dir, 'x', { env }), refused);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette')), []);
  const q = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-home-')));
  assert.deepEqual(openLedger(q, 'x', { env: { ...process.env, OMELETTE_HOME: join(q, '.omelette') } }), refused);
  assert.deepEqual(readdirSync(q), []);
});

test('the show-ref failed line carries git\'s first stderr line', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  p.write('.omelette/ledger-gone.md', ledger('feat/gone'));
  const env = gitFailing('show-ref', 'printf "fatal: bad \\033[31mref\\nmore\\n" >&2; exit 128');
  const before = p.snapshot();
  const { lines } = sweep(p, { env });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^sweep: git show-ref failed \(fatal: bad [^\n\u001b]*ref\) — nothing swept$/);
  assert.deepEqual(p.snapshot(), before);
});

// ─── the release review of 1.19.0: a strike, a withdrawal, a tracked register, doctor's counts ───────────────

test('a register line struck with ~~ holds its ruling: whole, with superseded by after or inside, with a leading pointer in or before the strike, over the ruling alone', () => {
  const pointer = 'core/a.js:3 · `const a = 1`';
  const line = `2026-11-01 · lane · ${R('old')}`;
  const struck = [
    `- ~~${line}~~`,
    `- ~~${line}.~~ `,
    `- ~~${line}~~ — superseded by B`,
    `- ~~${line} — superseded by B~~`,
    `- ~~${pointer} · ${line}~~`,
    `- ${pointer} · ~~${line}~~ — superseded by B`,
    `- 2026-11-01 · lane · ~~${R('old')}~~ (superseded by B)`,
    `- 2026-11-01 · lane · ${R('old').replace(': ', ': ~~')}~~`,
    `- 2026-11-01 · lane · ${R('old').replace(': ', ': ~~')}~~ — superseded by B`,
  ];
  for (const s of struck) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R('old')}`));
    p.write(REGISTER, `${s}\n`);
    assert.deepEqual(sweep(p).lines, [], s);
    assert.equal(p.read(REGISTER), `${s}\n`, s);
  }
  // doctor counts by the same rule; a `~~` inside the ruling strikes nothing.
  const live = [R('use ~~this~~ that'), R('~~this~~ that')].map((r) => `- 2026-11-01 · lane · ${r}`);
  assert.deepEqual(registerStats([...struck, ...live].join('\n')), { entries: struck.length + 2, struck: struck.length, unstruck: live });
});

test('a ruling whose own words hold ~~ keeps them in its key: held as written, struck or not, and one that differs by them alone is another', () => {
  const [marked, plain] = ['Ruling(binding): drop ~~a~~', 'Ruling(binding): drop a'];
  for (const held of [`- 2026-11-01 · lane · ${marked}`, `- 2026-11-01 · lane · ${marked} — superseded by B`, `- ~~2026-11-01 · lane · ${marked}~~`]) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${marked}`, `- 2026-12-01 ${plain}`));
    p.write(REGISTER, `${held}\n`);
    sweep(p);
    assert.equal(p.read(REGISTER), `${held}\n- 2026-12-01 · lane · ${plain}\n`, held);
  }
});

test('a register line whose pointer is a line of a commit holds its ruling', () => {
  const p = project({ git: false });
  const held = `- git show b9d9b6b:docs/a-design.md:75 · \`The ladder is\` · 2026-11-01 · lane · ${R('old')}\n`;
  p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R('old')}`));
  p.write(REGISTER, held);
  sweep(p);
  assert.equal(p.read(REGISTER), held);
});

test('a ruling whose next line opens with Superseded by: is not harvested', () => {
  const withdrawn = [
    ['Superseded by: B'],
    ['', '  \t', '- 2026-12-02 03:26 Superseded by: B'],
    ['  * 2026-12-02 superseded BY: B'],
    ['\t- 09:26 SUPERSEDED BY: B'],
  ];
  for (const after of withdrawn) assert.deepEqual(harvestBindings([R('a'), ...after, R('b')].join('\n')).map((b) => b.ruling), [R('b')], after.join('|'));
  const stands = [
    ['- 2026-12-02 another line', '- Superseded by: B'],
    [FENCE, 'Superseded by: B', FENCE],
    ['- the ruling above is Superseded by: B'],
    ['- Superseded by B'],
  ];
  for (const after of stands) assert.deepEqual(harvestBindings([R('a'), ...after].join('\n')).map((b) => b.ruling), [R('a')], after.join('|'));
});

test('a closed ledger\'s withdrawn ruling is not taken with the ones that stand', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', `- 2026-12-01 ${R('a')}`, '- 2026-12-02 Superseded by: b', `- 2026-12-02 ${R('b')}`));
  assert.match(sweep(p).lines[0], / — 1 binding ruling → /);
  assert.equal(p.read(REGISTER), `- 2026-12-02 · gone · ${R('b')}\n`);
});

/** A repository on `main` whose register, `rel`, is tracked, with a standing ledger over the lane limit that holds one ruling. */
function trackedRegister(rel) {
  const p = project();
  p.write(REGISTER, `register: ${rel}\n`);
  p.write(rel, '# D\n');
  p.git(['add', 'docs']);
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - a)', `- 2026-12-01 ${R('a')}`, 'x'.repeat(70000), '## Handoff (2026-12-03 - b)'));
  return p;
}
const onBranch = (p, ref) => p.git(['symbolic-ref', 'HEAD', `refs/heads/${ref}`]);
const CUT = 'lane: ledger-lane.md cut at its last handoff — the lines above it → .omelette/archive/ledger-lane-2026-12-03.md';

test('a tracked register takes a standing ledger\'s rulings on that ledger\'s branch alone: on another one or on none nothing is written or cut, the line says so, and the rest of the sweep goes on', { skip: GIT_SKIP }, () => {
  const p = trackedRegister('docs/D[1].md'); // a name, not a pattern
  p.write('.omelette/ledger-gone.md', ledger('feat/gone', `- 2026-12-02 ${R('g')}`));
  const wait = 'standing: ledger-lane.md — 1 binding ruling(s) wait for main: docs/D[1].md is tracked and HEAD is not on that branch';
  const closed = 'closed: ledger-gone.md (feat/gone gone) — 1 binding ruling → docs/D[1].md, moved to .omelette/archive/';
  const lane = p.read('.omelette/ledger-lane.md');
  const head = p.git(['rev-parse', 'HEAD']);
  onBranch(p, 'feat/other');
  const before = p.snapshot();
  assert.deepEqual(sweep(p, { dryRun: true }).lines, [closed, wait]);
  assert.deepEqual(p.snapshot(), before);
  assert.deepEqual(sweep(p).lines, [closed, wait]);
  assert.equal(p.read('docs/D[1].md'), `# D\n- 2026-12-02 · gone · ${R('g')}\n`);
  p.git(['update-ref', '--no-deref', 'HEAD', head]); // detached
  assert.deepEqual(sweep(p).lines, [wait]);
  assert.equal(p.read('.omelette/ledger-lane.md'), lane);
  onBranch(p, 'main');
  assert.deepEqual(sweep(p).lines, ['standing: ledger-lane.md — 1 binding ruling → docs/D[1].md', CUT]);
  assert.ok(p.read('docs/D[1].md').endsWith(`- 2026-12-01 · lane · ${R('a')}\n`));
});

test('a register tracked as .omelette/decisions.md, or named through a linked directory, waits for the branch too; an untracked one does not, and one that lacks nothing asks nothing', { skip: GIT_SKIP || POSIX }, () => {
  const own = project();
  own.write(REGISTER, '# D\n');
  own.git(['add', '-f', REGISTER]);
  own.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R('a')}`));
  onBranch(own, 'feat/other');
  assert.match(sweep(own).lines[0], /wait for main: \.omelette\/decisions\.md is tracked/);

  const linked = trackedRegister('docs/D.md');
  symlinkSync('docs', join(linked.dir, 'notes'));
  linked.write(REGISTER, 'register: notes/D.md\n');
  onBranch(linked, 'feat/other');
  assert.match(sweep(linked).lines[0], /wait for main: notes\/D\.md is tracked/);

  const untracked = trackedRegister('docs/D.md');
  untracked.write(REGISTER, 'register: docs/mine.md\n'); // docs/D.md beside it is tracked
  onBranch(untracked, 'feat/other');
  assert.deepEqual(sweep(untracked).lines, ['standing: ledger-lane.md — 1 binding ruling → docs/mine.md', CUT]);

  const whole = trackedRegister('docs/D.md');
  whole.write('docs/D.md', `- 2026-12-01 · lane · ${R('a')}\n`);
  onBranch(whole, 'feat/other');
  assert.deepEqual(sweep(whole, { env: gitFailing('symbolic-ref', 'exit 128') }).lines, [CUT]);
});

test('git that cannot say whether the register is tracked, or what HEAD names: nothing written, the ledger not cut, the rest swept', { skip: GIT_SKIP || POSIX }, () => {
  const no = 'echo "fatal: no" >&2; exit 128';
  // The sweep's first ls-files, for .omelette/, is answered; the one for the register is not.
  for (const [verb, how] of [['ls-files', `case "$*" in *docs*) ${no};; esac`], ['symbolic-ref', no]]) {
    const p = trackedRegister('docs/D.md');
    old(p, '.omelette/reports/old.md');
    const lane = p.read('.omelette/ledger-lane.md');
    const r = sweep(p, { env: gitFailing(verb, how) });
    assert.equal(r.error, null);
    assert.deepEqual(r.lines, [`standing: ledger-lane.md — 1 binding ruling(s) wait: git ${verb} failed (fatal: no)`, 'reports: removed 1 (2 B), kept 0 named by an open ledger'], verb);
    assert.equal(p.read('docs/D.md'), '# D\n');
    assert.equal(p.read('.omelette/ledger-lane.md'), lane);
  }
});

test('omeletteStats leaves a tracked ledger and tracked reports out of its counts, by one git call; when git cannot say, nothing is known to be tracked', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  p.write('.omelette/ledger-theirs.md', ledger('main', 'x'.repeat(5000)));
  old(p, '.omelette/reports/theirs.md');
  p.git(['add', '-f', '.omelette']);
  p.write('.omelette/ledger-ours.md', ledger('main'));
  old(p, '.omelette/reports/ours.md');
  p.write('.omelette/reports/new.md', 'x\n');
  const calls = join(p.dir, 'calls');
  const stats = (how) => omeletteStats(p.dir, { now: NOW, hygiene: H, env: gitFailing('ls-files', how) });
  const s = stats(`echo x >> '${calls}'`);
  assert.deepEqual([s.files, s.reports, s.pastKeep, s.lane.name], [5, 2, 1, 'ledger-ours.md']);
  assert.equal(readFileSync(calls, 'utf8'), 'x\n');
  const blind = stats('exit 128');
  assert.deepEqual([blind.reports, blind.pastKeep, blind.lane.name], [3, 2, 'ledger-theirs.md']);
});
