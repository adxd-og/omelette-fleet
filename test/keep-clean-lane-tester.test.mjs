/**
 * omelette-fleet :: test/keep-clean-lane-tester.test.mjs
 * The tester's pass over keep-clean Design B (the lane cut): the size boundary,
 * the heading grammar the cut shares with the guard's print (each input class
 * checked against the guard's own SessionStart print, before and after), a
 * second cut, a ledger changed under the cut, a failed rewrite, the CLI.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { appendFileSync, chmodSync, existsSync, linkSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sweepLedgers } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { ledger, printed, project } from './fixtures/ledger-1.7.3.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const NOW = new Date('2026-12-04T12:00:00.000Z');
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const HEAD = '# ledger\nbranch: main\n\n';
const FIRST = '## Handoff (2026-12-01 - first)';
const X = 'x'.repeat(70000);
const T3 = '`'.repeat(3);
const T4 = '`'.repeat(4);
const sweep = (p, opts = {}) => sweepLedgers(p.dir, { now: NOW, hygiene: H, ...opts });
const cutLine = (file, name = 'ledger-lane.md') => `lane: ${name} cut at its last handoff — the lines above it → .omelette/archive/${file}`;

test('the limit is strict: a ledger of exactly 64 KB is left, one byte more is cut', () => {
  const mid = '\n## Handoff (2026-12-03)\nx\n';
  const base = `${HEAD}${FIRST}\n`;
  for (const [size, cut] of [[65536, false], [65537, true]]) {
    const text = base + 'y'.repeat(size - Buffer.byteLength(base + mid)) + mid;
    assert.equal(Buffer.byteLength(text), size);
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', text);
    assert.deepEqual(sweep(p).lines, cut ? [cutLine('ledger-lane-2026-12-03.md')] : [], `${size} bytes`);
    assert.equal(existsSync(join(p.dir, '.omelette', 'archive')), cut, `${size} bytes`);
  }
});

// The cases: where the cut must land (`@@` marks it) and the date its archive takes.
// Each is also run through the guard's own print, before and after the cut.
const CASES = [
  ['trailing spaces and a tab after the heading', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)  \t \nstate\n`, '2026-12-03'],
  ['a tab between ## and Handoff, a time after the date', `${FIRST}\n${X}\n@@##\tHandoff (2026-12-03 14:05 — tab)\nstate\n`, '2026-12-03'],
  ['##Handoff without a space is no heading', `${FIRST}\n${X}\n@@## Handoff (2026-12-02)\nx\n##Handoff (2026-12-03)\ny\n`, '2026-12-02'],
  ['## Handoffs is a heading about handoffs', `${FIRST}\n${X}\n@@## Handoff (2026-12-02)\nx\n## Handoffs and why\ny\n`, '2026-12-02'],
  ['an indented or mid-line heading is none', `${FIRST}\n${X}\n@@## Handoff (2026-12-02)\n  ## Handoff (2026-12-03)\nfoo ## Handoff (2026-12-04)\n`, '2026-12-02'],
  ['any case', `${FIRST}\n${X}\n@@## HANDOFF (2026-12-03)\nstate\n`, '2026-12-03'],
  ['lone CR line ends', `${FIRST}\r${X}\r@@## Handoff (2026-12-03)\rstate\r`, '2026-12-03'],
  ['U+2028 line ends', `${FIRST} ${X} @@## Handoff (2026-12-03) state\n`, '2026-12-03'],
  ['U+2029 line ends', `${FIRST} ${X} @@## Handoff (2026-12-03) state\n`, '2026-12-03'],
  ['CRLF line ends', `${FIRST}\r\n${X}\r\n@@## Handoff (2026-12-03)\r\nstate\r\n`, '2026-12-03'],
  ['a ~~~ fence quoting a later heading', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)\n~~~\n## Handoff (2026-12-09 - quoted)\n~~~\n`, '2026-12-03'],
  ['a four-tick fence holding a three-tick line', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)\n${T4}\n${T3}\n## Handoff (2026-12-09 - quoted)\n${T3}\n${T4}\n`, '2026-12-03'],
  ['~~~ does not close a ``` fence', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)\n${T3}\n~~~\n## Handoff (2026-12-09 - quoted)\n~~~\n${T3}\n`, '2026-12-03'],
  ['a fence indented three spaces is a fence', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)\n   ${T3}\n## Handoff (2026-12-09 - quoted)\n   ${T3}\n`, '2026-12-03'],
  ['four spaces is no fence', `${FIRST}\n${X}\n    ${T3}\n@@## Handoff (2026-12-03)\nstate\n`, '2026-12-03'],
  ['a heading quoted in a fence above the last', `${FIRST}\n${X}\n${T3}\n## Handoff (2026-12-02 - quoted)\n${T3}\n@@## Handoff (2026-12-03)\nstate\n`, '2026-12-03'],
  ['the last line is a bare heading, no final newline, no date: the sweep\'s day', `${FIRST}\n${X}\nstate\n@@## Handoff`, '2026-12-04'],
  ['a date followed by a digit is no date', `${FIRST}\n${X}\n@@## Handoff (2026-12-031 - x)\nstate\n`, '2026-12-04'],
  ['two backticks at the start of a line are no fence', `${FIRST}\n${X}\n\`\`inline\`\` text\n@@## Handoff (2026-12-03)\nstate\n`, '2026-12-03'],
  ['a handoff above the branch: line stays with the header', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)\nstate\n`, '2026-12-03', '## Handoff (2026-11-30 - above the header)\nbranch: main\n\n'],
  ['the branch: line on line 5, a second one below it', `${FIRST}\n${X}\n@@## Handoff (2026-12-03)\nstate\n`, '2026-12-03', '# ledger\n\nnotes\n\nbranch: main\nbranch: feat/other\n\n'],
];

let guardFile;
/** The guard's SessionStart print for `dir`; `laneMaxKB` 0 in the fleet config keeps its sweep from cutting. */
function guardPrint(dir, { cuts }) {
  if (!guardFile) {
    guardFile = join(mkdtempSync(join(tmpdir(), 'omelette-guard-')), HOOK_FILES[0]);
    writeFileSync(guardFile, renderHookFile(HOOK_FILES[0], '1.7.3', { enabled: true }));
  }
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  if (!cuts) writeFileSync(join(home, 'fleet.config.json'), JSON.stringify({ version: 1, hygiene: { laneMaxKB: 0 } }));
  const r = spawnSync(process.execPath, [guardFile], {
    input: JSON.stringify({ cwd: dir, hook_event_name: 'SessionStart', source: 'compact' }),
    encoding: 'utf8', cwd: dir, timeout: 20000, env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return printed(r.stdout);
}

test('the cut lands on the last handoff the guard\'s print reads — every input class: the archive and the ledger hold the original in order, one pointer, and the print is the same after the cut', () => {
  for (const bom of ['', '﻿']) {
    for (const [what, body, date, head = HEAD] of CASES) {
      const at = head.length + body.indexOf('@@');
      const text = bom + head + body.replace('@@', '');
      const p = project({ git: false });
      p.write('.omelette/ledger-lane.md', text);
      const file = `ledger-lane-${date}.md`;
      const label = `${what}${bom ? ' (BOM)' : ''}`;
      const cutAt = at + bom.length;
      const before = guardPrint(p.dir, { cuts: false });
      assert.notEqual(before, '', `${label}: the print shows a handoff`);
      assert.deepEqual(p.snapshot(), { '.omelette/': 'dir', '.omelette/ledger-lane.md': text }, `${label}: laneMaxKB 0 touched nothing`);
      assert.deepEqual(sweep(p).lines, [cutLine(file)], label);
      const archived = p.read(`.omelette/archive/${file}`);
      const rewritten = p.read('.omelette/ledger-lane.md');
      assert.equal(archived, text.slice(0, cutAt), `${label}: the archive is everything above the last handoff`);
      const headerEnd = text.indexOf('branch: main\n') + 'branch: main\n'.length;
      assert.equal(rewritten, `${text.slice(0, headerEnd)}\nearlier lines: archive/${file}\n\n${text.slice(cutAt)}`, label);
      assert.equal(guardPrint(p.dir, { cuts: true }), before, `${label}: the print after the cut is the print before it`);
      assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'archive')), [file], label);
    }
  }
});

test('a second cut: the new archive holds the first pointer, the ledger keeps one pointer line, and a cut on the same handoff date is refused', () => {
  const p = project({ git: false });
  const one = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-02 - b)\nstate b\n`;
  p.write('.omelette/ledger-lane.md', one);
  assert.deepEqual(sweep(p).lines, [cutLine('ledger-lane-2026-12-02.md')]);
  const kept = p.read('.omelette/ledger-lane.md');
  appendFileSync(join(p.dir, '.omelette', 'ledger-lane.md'), `${X}\n## Handoff (2026-12-05 - c)\nstate c\n`);
  const grown = p.read('.omelette/ledger-lane.md');
  assert.deepEqual(sweep(p).lines, [cutLine('ledger-lane-2026-12-05.md')]);
  const at = grown.indexOf('## Handoff (2026-12-05');
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-05.md'), grown.slice(0, at));
  assert.ok(p.read('.omelette/archive/ledger-lane-2026-12-05.md').startsWith(kept.slice(0, kept.indexOf('\n\n## Handoff (2026-12-02'))), 'the first pointer went with the archive');
  assert.equal(p.read('.omelette/ledger-lane.md'), `${HEAD.slice(0, -1)}\nearlier lines: archive/ledger-lane-2026-12-05.md\n\n## Handoff (2026-12-05 - c)\nstate c\n`);
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-02.md'), one.slice(0, one.indexOf('## Handoff (2026-12-02')), 'the first archive is untouched');

  appendFileSync(join(p.dir, '.omelette', 'ledger-lane.md'), `${X}\n## Handoff (2026-12-05 - d)\nstate d\n`);
  const before = p.snapshot();
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md not cut — .omelette/archive/ledger-lane-2026-12-05.md exists; left in place']);
  assert.deepEqual(p.snapshot(), before);
});

test('--dry-run on a name that is taken says it is refused, as a real run does, and writes nothing', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`);
  p.write('.omelette/archive/ledger-lane-2026-12-03.md', 'an earlier cut\n');
  const before = p.snapshot();
  const refused = ['lane: ledger-lane.md not cut — .omelette/archive/ledger-lane-2026-12-03.md exists; left in place'];
  assert.deepEqual(sweep(p, { dryRun: true }).lines, refused);
  assert.deepEqual(p.snapshot(), before);
});

test('a ledger that changes while it is being cut is not cut: the archive written for it is removed and every byte stays in the ledger', () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff - undated\nstate\n`;
  p.write('.omelette/ledger-lane.md', text);
  const path = join(p.dir, '.omelette', 'ledger-lane.md');
  // An undated handoff makes the cut ask the clock after it has read the ledger: another writer appends there.
  class LateWriter extends Date {
    toISOString() { appendFileSync(path, 'a line another session wrote\n'); return super.toISOString(); }
  }
  const r = sweepLedgers(p.dir, { now: new LateWriter(NOW.getTime()), hygiene: H });
  assert.deepEqual(r.lines, ['lane: ledger-lane.md not cut — it changed while it was being cut; the next sweep tries again']);
  assert.equal(r.archived, 0);
  assert.equal(readFileSync(path, 'utf8'), `${text}a line another session wrote\n`);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'archive')), [], 'the archive written for the cut was removed');
  assert.deepEqual(sweep(p).lines, [cutLine('ledger-lane-2026-12-04.md')], 'the next sweep cuts it');
});

test('a rewrite that fails removes the archive it made and leaves the ledger whole', { skip: (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) && 'needs a directory the process cannot write' }, () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`;
  p.write('.omelette/ledger-lane.md', text);
  p.write('.omelette/archive/old.txt', 'x');
  const archive = join(p.dir, '.omelette', 'archive');
  const omelette = join(p.dir, '.omelette');
  chmodSync(omelette, 0o555); // the archive directory stays writable; the ledger's new file cannot be made beside it
  let r;
  try {
    r = sweep(p);
  } finally {
    chmodSync(omelette, 0o755);
  }
  assert.deepEqual(r.lines, ['lane: ledger-lane.md not cut — it could not be rewritten (EACCES)']);
  assert.equal(r.archived, 0);
  assert.equal(p.read('.omelette/ledger-lane.md'), text);
  assert.deepEqual(readdirSync(archive), ['old.txt'], 'the archive file this call made is gone');
});

test('a hard-linked lane ledger is left whole under both names', () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`;
  const path = p.write('.omelette/ledger-lane.md', text);
  linkSync(path, join(p.dir, 'second-name.md'));
  assert.deepEqual(sweep(p).lines, ['lane: ledger-lane.md not cut — not a single regular file']);
  assert.equal(p.read('.omelette/ledger-lane.md'), text);
  assert.equal(p.read('second-name.md'), text);
  assert.equal(existsSync(join(p.dir, '.omelette', 'archive')), false);
});

test('the rewrite keeps the ledger\'s mode', { skip: process.platform === 'win32' && 'POSIX modes' }, () => {
  const p = project({ git: false });
  const path = p.write('.omelette/ledger-lane.md', `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`);
  chmodSync(path, 0o600);
  assert.equal(sweep(p).lines.length, 1);
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('master and trunk ledgers are cut too, each to its own archive, in name order, one a sweep; the returned archived count includes them', () => {
  const p = project({ git: false });
  for (const [name, branch] of [['a-main', 'main'], ['b-master', 'master'], ['c-trunk', 'trunk']]) {
    p.write(`.omelette/ledger-${name}.md`, ledger(branch, FIRST, X, '## Handoff (2026-12-03)', 'state'));
  }
  const cuts = ['a-main', 'b-master', 'c-trunk'].map((n) => cutLine(`ledger-${n}-2026-12-03.md`, `ledger-${n}.md`));
  const more = (n) => `lane: ${n} more standing ledger(s) not looked at in this sweep`;
  const before = p.snapshot();
  const dry = sweep(p, { dryRun: true });
  assert.deepEqual(dry.lines, [cuts[0], more(2)]);
  assert.equal(dry.archived, 1, 'a dry run counts what a real run archives');
  assert.deepEqual(p.snapshot(), before);
  for (const [k, lines] of [[cuts[0], more(2)], [cuts[1], more(1)], [cuts[2]]].entries()) {
    const r = sweep(p);
    assert.deepEqual(r.lines, lines, `sweep ${k + 1}`);
    assert.equal(r.archived, k + 1, `sweep ${k + 1}`);
  }
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'archive')).sort(), ['a-main', 'b-master', 'c-trunk'].map((n) => `ledger-${n}-2026-12-03.md`));
});

test('the CLI: ledger sweep --dry-run prints the cut and writes nothing, ledger sweep cuts, the sweep right after is silent', () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`;
  p.write('.omelette/ledger-lane.md', text);
  const home = mkdtempSync(join(tmpdir(), 'omelette-home-'));
  const run = (...args) => spawnSync(process.execPath, [BIN, 'ledger', 'sweep', ...args], {
    cwd: p.dir, encoding: 'utf8', timeout: 20000,
    env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0' },
  });
  const before = p.snapshot();
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.ok(dry.stdout.startsWith(`${cutLine('ledger-lane-2026-12-03.md')}\n`), dry.stdout);
  assert.deepEqual(p.snapshot(), before);
  const real = run();
  assert.equal(real.status, 0, real.stderr);
  assert.equal(real.stdout, `${cutLine('ledger-lane-2026-12-03.md')}\n`);
  assert.equal(p.read('.omelette/archive/ledger-lane-2026-12-03.md'), text.slice(0, text.indexOf('## Handoff (2026-12-03')));
  const after = p.snapshot();
  const again = run();
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /lane:/);
  assert.match(again.stdout, /nothing to do/);
  assert.deepEqual(p.snapshot(), after);
});

// The steps between the archive and the rename cannot be reached by input alone, so these tests stand in for a
// second sweep or a failing disk at the points the spec names: the fs calls the cut makes are wrapped for one
// test (syncBuiltinESMExports makes the named imports of core/ledger.mjs see the wrapper) and put back after.
function withFs(patch, run) {
  const saved = {};
  for (const k of Object.keys(patch)) saved[k] = fs[k];
  try {
    Object.assign(fs, patch(fs));
    syncBuiltinESMExports();
    return run();
  } finally {
    Object.assign(fs, saved);
    syncBuiltinESMExports();
  }
}

test('both the archive and the rewritten ledger are synced, the ledger only after the archive is on disk and before it is renamed; bytes another sweep appended in between follow the old file into the new one', () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`;
  const path = p.write('.omelette/ledger-lane.md', text);
  const file = 'ledger-lane-2026-12-03.md';
  const at = text.indexOf('## Handoff (2026-12-03');
  const seen = [];
  const r = withFs((real) => {
    const fsync = real.fsyncSync;
    return {
      fsyncSync(fd) {
        seen.push({ ledger: readFileSync(path, 'utf8'), archive: existsSync(join(p.dir, '.omelette', 'archive', file)) ? readFileSync(join(p.dir, '.omelette', 'archive', file), 'utf8') : null });
        if (seen.length === 2) appendFileSync(path, 'appended by another session\n'); // the old file, still under its name
        return fsync(fd);
      },
    };
  }, () => sweep(p));
  assert.deepEqual(r.lines, [cutLine(file)]);
  assert.equal(seen.length, 2, 'one sync for the archive, one for the rewritten ledger');
  assert.equal(seen[0].ledger, text, 'the archive is synced before the ledger is touched');
  assert.equal(seen[1].ledger, text, 'the ledger is synced before it is renamed over the old one');
  assert.equal(seen[1].archive, text.slice(0, at), 'and after the archive is whole');
  assert.equal(p.read('.omelette/ledger-lane.md'), `${HEAD.slice(0, -1)}\nearlier lines: archive/${file}\n\n${text.slice(at)}appended by another session\n`);
});

test('an archive name another sweep takes between the check and the create is not written over', () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`;
  p.write('.omelette/ledger-lane.md', text);
  const target = join(p.dir, '.omelette', 'archive', 'ledger-lane-2026-12-03.md');
  const r = withFs((real) => {
    const open = real.openSync;
    return {
      openSync(path, flags, mode) {
        if (path === target) writeFileSync(target, 'the other sweep\'s archive\n');
        return open(path, flags, mode);
      },
    };
  }, () => sweep(p));
  assert.deepEqual(r.lines, ['lane: ledger-lane.md not cut — .omelette/archive/ledger-lane-2026-12-03.md exists; left in place']);
  assert.equal(readFileSync(target, 'utf8'), 'the other sweep\'s archive\n');
  assert.equal(p.read('.omelette/ledger-lane.md'), text);
});

test('an archive that does not read back whole is removed and the ledger is left as it was', () => {
  const p = project({ git: false });
  const text = `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`;
  p.write('.omelette/ledger-lane.md', text);
  const target = join(p.dir, '.omelette', 'archive', 'ledger-lane-2026-12-03.md');
  const r = withFs((real) => {
    const fsync = real.fsyncSync;
    return {
      fsyncSync(fd) {
        const out = fsync(fd);
        if (existsSync(target)) truncateSync(target, 10); // the disk kept less than was written
        return out;
      },
    };
  }, () => sweep(p));
  assert.deepEqual(r.lines, ['lane: ledger-lane.md not cut — .omelette/archive/ledger-lane-2026-12-03.md did not read back whole']);
  assert.equal(p.read('.omelette/ledger-lane.md'), text);
  assert.deepEqual(readdirSync(join(p.dir, '.omelette', 'archive')), []);
});

test('a ledger whose branch: line comes after its last handoff is not cut — the rewrite would repeat lines', () => {
  const p = project({ git: false });
  const text = `## Handoff (2026-12-01 - a)\n## Handoff (2026-12-02 - b)\nbranch: main\n${X}\n`;
  p.write('.omelette/ledger-lane.md', text);
  const before = p.snapshot();
  const refused = ['lane: ledger-lane.md not cut — its branch: line is not above its last handoff'];
  assert.deepEqual(sweep(p, { dryRun: true }).lines, refused);
  assert.deepEqual(sweep(p).lines, refused);
  assert.deepEqual(p.snapshot(), before);
});

test('--dry-run says what a real run would: an archive that is a link or a file is refused in both', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  for (const make of [
    (p) => symlinkSync(mkdtempSync(join(tmpdir(), 'omelette-elsewhere-')), join(p.dir, '.omelette', 'archive')),
    (p) => p.write('.omelette/archive', 'a file where the directory should be'),
  ]) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', `${HEAD}${FIRST}\n${X}\n## Handoff (2026-12-03)\nstate\n`);
    make(p);
    const before = p.snapshot();
    const refused = ['lane: ledger-lane.md not cut — .omelette/archive is not a directory'];
    assert.deepEqual(sweep(p, { dryRun: true }).lines, refused);
    assert.deepEqual(sweep(p).lines, refused);
    assert.deepEqual(p.snapshot(), before);
  }
});
