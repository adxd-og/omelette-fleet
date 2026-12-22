/**
 * omelette-fleet :: test/tester-debt-T1.test.mjs
 * Spec 2026-12-23 debt, T1, the tester's rows: a tracked ledger is not stamped
 * (T1.1), a struck ruling stays struck however the strike is joined to it, and
 * two different rulings never share a key (T1.5).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, renameSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { sweepLedgers } from '../core/ledger.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-t1-'));
const NOW = new Date('2026-12-04T12:00:00.000Z');
const H = { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 };
const REGISTER = '.omelette/decisions.md';
const POSIX = process.platform === 'win32' && 'POSIX shell stubs and hard links';
const sweep = (p) => sweepLedgers(p.dir, { now: NOW, hygiene: H });

test('PreCompact stamps the session\'s ledger and leaves a tracked one byte for byte', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-theirs.md', ledger('feat/gone'));
  p.git(['add', '-f', '.omelette/ledger-theirs.md']);
  p.write('.omelette/ledger-ours.md', ledger('main'));
  const theirs = p.read('.omelette/ledger-theirs.md');
  const guard = join(mkdtempSync(join(tmpdir(), 'omelette-guard-t1-')), HOOK_FILES[0]);
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.18.0', { enabled: true }, ROOT));
  const r = spawnSync(process.execPath, [guard], {
    input: JSON.stringify({ hook_event_name: 'PreCompact', trigger: 'auto', cwd: p.dir }),
    cwd: p.dir, encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(p.read('.omelette/ledger-ours.md'), /\n## Compaction /, 'the session\'s ledger is stamped');
  assert.equal(p.read('.omelette/ledger-theirs.md'), theirs, 'the repository\'s is not');
});

test('a struck ruling is not appended again when the strike is joined by a backtick, an arrow, a bracket or a colon', () => {
  const ruling = 'Ruling(binding): old — why — cost';
  for (const tail of [' — `superseded by 1.12.0`', ' → superseded by 1.12.0', ' [superseded by 1.12.0]', ': superseded by 1.12.0']) {
    const p = project({ git: false });
    p.write('.omelette/ledger-lane.md', ledger('main', ruling));
    const register = `- 2026-11-01 · lane · ${ruling}${tail}\n`;
    p.write(REGISTER, register);
    sweep(p);
    assert.equal(p.read(REGISTER), register, tail);
  }
});

test('two different rulings whose own words hold "superseded by" both reach the register', () => {
  const a = 'Ruling(binding): the words superseded by close a register line — a reader needs it — a dead ruling read as live';
  const b = 'Ruling(binding): the words superseded by never open one — the key is cut there — a ruling lost';
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${a}`, `- 2026-12-02 ${b}`));
  sweep(p);
  assert.equal(p.read(REGISTER), `- 2026-12-01 · lane · ${a}\n- 2026-12-02 · lane · ${b}\n`);
});

test('ls-files failing inside a repository stops the sweep when no ledger asks about a branch: nothing is cut, harvested or removed', { skip: GIT_SKIP || POSIX }, () => {
  const p = project();
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-01 - a)', 'Ruling(binding): a — why — cost', 'x'.repeat(70000), '## Handoff (2026-12-03 - b)'));
  const t = new Date(NOW - 100 * 24 * 60 * 60 * 1000);
  utimesSync(p.write('.omelette/reports/old.md', 'x\n'), t, t);
  const real = spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8', timeout: 5000 }).stdout.trim();
  const bin = mkdtempSync(join(tmpdir(), 'omelette-stub-t1-'));
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do if [ "$a" = ls-files ]; then echo "fatal: index file corrupt" >&2; exit 128; fi; done\nexec '${real}' "$@"\n`);
  chmodSync(join(bin, 'git'), 0o755);
  const before = p.snapshot();
  const r = sweepLedgers(p.dir, { now: NOW, hygiene: H, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.deepEqual(r.lines, ['sweep: git ls-files failed (fatal: index file corrupt) — nothing swept']);
  assert.deepEqual(p.snapshot(), before);
});

test('a move cut short is finished only while the root name is still the archived file: another file under it stays, a name already gone is no failure', { skip: GIT_SKIP || POSIX }, () => {
  // An undated ruling makes the sweep ask the day between its look at the two names and its unlink.
  for (const meanwhile of ['replaced', 'gone']) {
    const p = project();
    const src = p.write('.omelette/ledger-gone.md', ledger('feat/gone', 'Ruling(binding): a — why — cost'));
    mkdirSync(join(p.dir, '.omelette', 'archive'));
    linkSync(src, join(p.dir, '.omelette', 'archive', 'ledger-gone.md'));
    let done = false;
    class Meanwhile extends Date {
      getFullYear() {
        if (!done) {
          done = true;
          if (meanwhile === 'gone') unlinkSync(src);
          else renameSync(p.write('new.tmp', 'written by another session\n'), src);
        }
        return super.getFullYear();
      }
    }
    const { lines } = sweepLedgers(p.dir, { now: new Meanwhile(NOW.getTime()), hygiene: H });
    assert.equal(done, true);
    if (meanwhile === 'gone') {
      assert.match(lines[0], /, moved to \.omelette\/archive\/$/);
    } else {
      assert.equal(p.read('.omelette/ledger-gone.md'), 'written by another session\n');
      assert.match(lines[0], /^collision: ledger-gone\.md /);
    }
  }
});

test('a hard-linked register gains the line under both names', { skip: POSIX }, () => {
  const p = project({ git: false });
  const register = p.write(REGISTER, '# D\n');
  linkSync(register, join(p.dir, 'other-name.md'));
  p.write('.omelette/ledger-lane.md', ledger('main', '- 2026-12-01 Ruling(binding): a — why — cost'));
  sweep(p);
  assert.equal(p.read('other-name.md'), '# D\n- 2026-12-01 · lane · Ruling(binding): a — why — cost\n');
  assert.equal(p.read(REGISTER), p.read('other-name.md'));
});
