/**
 * omelette-fleet :: test/keep-clean-lane.test.mjs
 * Spec 2026-12-04 keep-clean, Design B: a standing ledger over
 * hygiene.laneMaxKB with two handoffs or more is cut at its last one — every
 * line kept, never over an existing archive, one handoff left alone — and the
 * guard's print after the cut still shows the last handoff.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepLedgers } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { GIT_SKIP, ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const NOW = new Date('2026-12-04T12:00:00.000Z');
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const FENCE = '`'.repeat(3);
const FILL = 'x'.repeat(70000);
const TAIL = ['## Handoff (2026-12-03 - second)', '**State** main clean', '**Next action** nothing'];
/** 70 134 bytes, two handoffs, the last dated 2026-12-03. */
const LANE = ledger('main', '## Handoff (2026-12-01 - first)', FILL, ...TAIL);
const LAST = LANE.indexOf('## Handoff (2026-12-03');
const CUT = 'lane: ledger-lane.md cut at its last handoff — the lines above it → .omelette/archive/ledger-lane-2026-12-03.md';
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });

test('a lane ledger over 64 KB with two handoffs: the lines above the last go to the archive, the ledger keeps its header, the pointer line and the last handoff — every line kept, in order', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const r = sweep(p);
  assert.deepEqual(r.lines, [CUT]);
  assert.equal(r.archived, 1);
  const archived = p.read('.omelette/archive/ledger-lane-2026-12-03.md');
  const rewritten = p.read('.omelette/ledger-lane.md');
  assert.equal(archived, LANE.slice(0, LAST));
  assert.equal(rewritten, `# ledger\nbranch: main\n\nearlier lines: archive/ledger-lane-2026-12-03.md\n\n${LANE.slice(LAST)}`);
  assert.equal(archived + rewritten.slice(rewritten.indexOf('## Handoff (2026-12-03')), LANE, 'the archive and the ledger hold the original\'s lines in order');
  const after = p.snapshot();
  assert.deepEqual(sweep(p).lines, [], 'one handoff left: the next sweep leaves it');
  assert.deepEqual(p.snapshot(), after);
});

test('one handoff, at or under the limit, a limit of 0, or a heading quoted in a fence: left alone, nothing said', () => {
  for (const [what, text, hygiene] of [
    ['one handoff', ledger('main', FILL, ...TAIL), H],
    ['under the limit', ledger('main', '## Handoff (2026-12-01 - first)', 'x'.repeat(100), ...TAIL), H],
    ['laneMaxKB 0', LANE, { ...H, laneMaxKB: 0 }],
    ['a heading in a fence', ledger('main', FENCE, '## Handoff (2026-11-30 - quoted)', FENCE, FILL, ...TAIL), H],
  ]) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', text);
    const before = p.snapshot();
    assert.deepEqual(sweep(p, { hygiene }).lines, [], what);
    assert.deepEqual(p.snapshot(), before, what);
  }
});

test('an open plan\'s ledger is never cut, whatever its size', { skip: GIT_SKIP }, () => {
  const p = project();
  p.git(['branch', 'feat/big']);
  p.write('.omelette/ledger-big.md', ledger('feat/big', '## Handoff (2026-12-01 - first)', FILL, ...TAIL));
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, []);
  assert.deepEqual(p.snapshot(), before);
});

test('an archive name that exists is refused and nothing is written; --dry-run prints the cut and writes nothing', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  p.write('.omelette/archive/ledger-lane-2026-12-03.md', 'an earlier cut\n');
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md not cut — .omelette/archive/ledger-lane-2026-12-03.md exists; left in place']);
  assert.deepEqual(p.snapshot(), before);

  const d = project({ git: false });
  d.write('.omelette/ledger-lane.md', LANE);
  const dBefore = d.snapshot();
  assert.deepEqual(sweep(d, { dryRun: true }).lines, [CUT]);
  assert.deepEqual(d.snapshot(), dBefore);
});

test('at most one cut a sweep: a refusal is not the one cut, the standing ledgers after the cut one wait and are counted, the same under --dry-run', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-a.md', LANE);
  p.write('.omelette/archive/ledger-a-2026-12-03.md', 'an earlier cut\n');
  p.write('.omelette/ledger-b.md', LANE);
  p.write('.omelette/ledger-c.md', LANE);
  p.write('.omelette/ledger-d.md', '# notes without a branch: header\n'); // untracked: not a standing ledger, not counted
  const refusedA = 'lane: ledger-a.md not cut — .omelette/archive/ledger-a-2026-12-03.md exists; left in place';
  const lines = [
    'untracked: ledger-d.md (no branch: header — add one, or move it to archive/ by hand)',
    refusedA,
    'lane: ledger-b.md cut at its last handoff — the lines above it → .omelette/archive/ledger-b-2026-12-03.md',
    'lane: 1 more standing ledger(s) not looked at in this sweep',
  ];
  const before = p.snapshot();
  const dry = sweep(p, { dryRun: true });
  assert.deepEqual(dry.lines, lines);
  assert.deepEqual(p.snapshot(), before);
  const r = sweep(p);
  assert.deepEqual(r.lines, lines);
  assert.equal(r.archived, dry.archived);
  assert.equal(p.read('.omelette/ledger-c.md'), LANE, 'the standing ledger after the cut one waits whole');
  assert.deepEqual(sweep(p).lines.slice(1), [refusedA, 'lane: ledger-c.md cut at its last handoff — the lines above it → .omelette/archive/ledger-c-2026-12-03.md']);
});

test('a heading without a date takes the sweep\'s day, and CRLF line ends are kept byte for byte', () => {
  const p = project({ git: false });
  const crlf = ['# ledger', 'branch: main', '', '## Handoff - first', FILL, '## Handoff - second', 'next', ''].join('\r\n');
  p.write('.omelette/ledger-lane.md', crlf);
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md cut at its last handoff — the lines above it → .omelette/archive/ledger-lane-2026-12-04.md']);
  const at = crlf.indexOf('## Handoff - second');
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-04.md'), crlf.slice(0, at));
  assert.equal(p.read('.omelette/ledger-lane.md'), `# ledger\r\nbranch: main\r\n\nearlier lines: archive/ledger-lane-2026-12-04.md\n\n${crlf.slice(at)}`);
});

test('a ledger that is not valid UTF-8, or whose name is not a plan name, is named and left whole', () => {
  const p = project({ git: false });
  const bytes = Buffer.concat([Buffer.from(LANE.slice(0, 100)), Buffer.from([0xff, 0xfe]), Buffer.from(LANE.slice(100))]);
  writeFileSync(join(p.dir, '.omelette', 'ledger-lane.md'), bytes);
  p.write('.omelette/ledger-two words.md', LANE);
  assert.deepEqual(sweep(p).lines, [
    'lane: ledger-lane.md not cut — not valid UTF-8',
    'lane: ledger-two words.md not cut — its name is not a plan name',
  ]);
  assert.ok(readFileSync(join(p.dir, '.omelette', 'ledger-lane.md')).equals(bytes));
  assert.equal(p.read('.omelette/ledger-two words.md'), LANE);
  assert.equal(existsSync(join(p.dir, '.omelette', 'archive')), false);
});

test('an archive that is a symlink: not cut, nothing written through it', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const elsewhere = mkdtempSync(join(tmpdir(), 'omelette-elsewhere-'));
  symlinkSync(elsewhere, join(p.dir, '.omelette', 'archive'));
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md not cut — .omelette/archive is not a directory']);
  assert.equal(p.read('.omelette/ledger-lane.md'), LANE);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('a fence the header lines open and the cut part closes, another below the last handoff: not cut — the rewrite would hide its last handoff from the print', () => {
  const p = project({ git: false });
  const fenced = [FENCE, 'branch: main', FENCE, '', '## Handoff (2026-12-01 - first)', FILL, ...TAIL, FENCE, 'npm test', FENCE, ''].join('\n');
  p.write('.omelette/ledger-lane.md', fenced);
  const before = p.snapshot();
  const refused = ['lane: ledger-lane.md not cut — its last handoff would not read as one after the cut (a fence opens in its header)'];
  assert.deepEqual(sweep(p, { dryRun: true }).lines, refused);
  assert.deepEqual(sweep(p).lines, refused);
  assert.deepEqual(p.snapshot(), before);
});

test('a .omelette turned into a link before the cut — even a link to the same directory: not cut, nothing written through it', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const day = new Date(NOW.getTime() - 24 * 60 * 60 * 1000);
  utimesSync(p.write('.omelette/reports/young.md', 'x\n'), day, day);
  const moved = join(p.dir, 'moved-omelette');
  let calls = 0;
  // The reports step reads the clock to start, then before its first entry: there `.omelette` moves aside and a link to it takes its name.
  const clock = () => {
    if (++calls === 2) { renameSync(join(p.dir, '.omelette'), moved); symlinkSync(moved, join(p.dir, '.omelette')); }
    return 0;
  };
  assert.deepEqual(sweep(p, { clock }).lines, ['lane: ledger-lane.md not cut — .omelette is not a directory of this project']);
  assert.equal(readFileSync(join(moved, 'ledger-lane.md'), 'utf8'), LANE);
  assert.equal(existsSync(join(moved, 'archive')), false);
});

/** A fleet home whose config file holds `text`, as the env a sweep reads it through. */
function fleet(text) {
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  writeFileSync(join(home, 'fleet.config.json'), text);
  return { PATH: process.env.PATH, OMELETTE_HOME: home };
}

test('a fleet config that cannot be read whole: a ledger that would be cut is not, one line names the first warning, the same under --dry-run; a valid config cuts as before', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const env = fleet('{not json');
  let message;
  try { JSON.parse('{not json'); } catch (e) { message = e.message; }
  const warning = `fleet config: ${join(env.OMELETTE_HOME, 'fleet.config.json')}: ${message}`.slice(0, 200);
  const refused = [`lane: ledger-lane.md not cut — the hygiene settings could not be read whole (${warning})`];
  const before = p.snapshot();
  assert.deepEqual(sweepLedgers(p.dir, { now: NOW, env, dryRun: true }).lines, refused);
  assert.deepEqual(sweepLedgers(p.dir, { now: NOW, env }).lines, refused);
  assert.deepEqual(p.snapshot(), before);
  assert.equal(existsSync(join(p.dir, '.omelette', 'archive')), false);

  const q = project({ git: false });
  q.write('.omelette/ledger-lane.md', LANE);
  assert.deepEqual(sweepLedgers(q.dir, { now: NOW, env: fleet(JSON.stringify({ version: 1, hygiene: { laneMaxKB: 64 } })) }).lines, [CUT]);
  assert.equal(q.read('.omelette/archive/ledger-lane-2026-12-03.md'), LANE.slice(0, LAST));
});

test('a fleet config that cannot be read whole says nothing about a ledger that would not be cut anyway', () => {
  const env = fleet('{not json');
  for (const [what, text] of [
    ['under the limit', ledger('main', '## Handoff (2026-12-01 - first)', 'x'.repeat(100), ...TAIL)],
    ['one handoff', ledger('main', FILL, ...TAIL)],
  ]) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', text);
    const before = p.snapshot();
    assert.deepEqual(sweepLedgers(p.dir, { now: NOW, env }).lines, [], what);
    assert.deepEqual(p.snapshot(), before, what);
  }
});

test('after the guard\'s own sweep cuts the lane ledger, its SessionStart print still shows the last handoff', () => {
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  const guard = join(mkdtempSync(join(tmpdir(), 'omelette-guard-')), HOOK_FILES[0]);
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.7.3', { enabled: true }));
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', LANE);
  const r = spawnSync(process.execPath, [guard], {
    input: JSON.stringify({ cwd: p.dir, hook_event_name: 'SessionStart', source: 'compact' }),
    encoding: 'utf8', cwd: p.dir, timeout: 20000, env: { PATH: process.env.PATH, HOME: home },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-03.md'), LANE.slice(0, LAST));
  assert.equal(printed(r.stdout), `--- ledger-lane.md · last handoff ---\n${TAIL.join('\n')}\n`);
});

test('a cut is not a new event in the ledger: the rewritten ledger keeps the original\'s modification time', () => {
  const p = project({ git: false });
  const path = p.write('.omelette/ledger-lane.md', LANE);
  const old = new Date('2026-11-01T00:00:00.000Z'); // whole seconds: the time survives the round trip exactly
  utimesSync(path, old, old);
  const before = statSync(path).mtimeMs;
  assert.deepEqual(sweep(p).lines, [CUT]);
  assert.equal(p.read('.omelette/ledger-lane.md'), `# ledger\nbranch: main\n\nearlier lines: archive/ledger-lane-2026-12-03.md\n\n${LANE.slice(LAST)}`, 'the ledger was rewritten');
  assert.equal(Math.trunc(statSync(path).mtimeMs), Math.trunc(before));
});

test('after the guard\'s own sweep cuts an old lane ledger, its print still reserves the newer open plan\'s handoff, exactly as with laneMaxKB 0', { skip: GIT_SKIP }, () => {
  const guard = join(mkdtempSync(join(tmpdir(), 'omelette-guard-')), HOOK_FILES[0]);
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.7.3', { enabled: true }));
  const print = (dir, laneMaxKB) => {
    const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
    writeFileSync(join(home, 'fleet.config.json'), JSON.stringify({ version: 1, hygiene: { laneMaxKB } }));
    const r = spawnSync(process.execPath, [guard], {
      input: JSON.stringify({ cwd: dir, hook_event_name: 'SessionStart', source: 'compact' }),
      encoding: 'utf8', cwd: dir, timeout: 20000, env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home },
    });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    return printed(r.stdout);
  };
  // Each last handoff at lastHandoffBlock's own bound (40 lines, just under 4 KB) and a register past its 6 KB:
  // the print reserves the newest open ledger's handoff and has no room left for the other.
  const block = (tag) => [`## Handoff (2026-12-03 — ${tag})`, ...Array.from({ length: 39 }, (_, i) => `${tag[0].repeat(99)}${i % 10}`)];
  const lane = ledger('main', '## Handoff (2026-12-01 — first)', FILL, ...block('lane'));
  const p = project();
  p.git(['branch', 'feat/plan']);
  p.write('.omelette/decisions.md', `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`);
  const lanePath = p.write('.omelette/ledger-lane.md', lane);
  const planPath = p.write('.omelette/ledger-plan.md', ledger('feat/plan', ...block('plan')));
  const older = new Date('2026-11-01T00:00:00.000Z');
  const newer = new Date('2026-11-02T00:00:00.000Z');
  utimesSync(lanePath, older, older);
  utimesSync(planPath, newer, newer);

  const uncut = print(p.dir, 0);
  assert.equal(p.read('.omelette/ledger-lane.md'), lane, 'laneMaxKB 0 cuts nothing');
  assert.ok(uncut.startsWith(`--- ledger-plan.md · last handoff ---\n${block('plan').join('\n')}\n`), uncut.slice(0, 200));
  assert.equal(uncut.includes('ledger-lane.md'), false, 'the older handoff is dropped whole');

  const cut = print(p.dir, 64);
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-03.md'), lane.slice(0, lane.lastIndexOf('## Handoff')), 'the guard\'s sweep cut the lane ledger');
  assert.equal(cut, uncut);
});
