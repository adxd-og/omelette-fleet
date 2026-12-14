/**
 * omelette-fleet :: test/tester-guard-pass-t5a-r2.test.mjs
 * 1.16.0 T5 rule 2, fix round 2 (the zsh reading of a bracket that opens on "]"). Ground truth: `printf '%s\n' <pattern>`
 * in /bin/bash 3.2.57 and zsh 5.9 (en_US.UTF-8) on fixtures holding the same names, run when the rows were written —
 * the shells are not run by this file. The guard is a template, rendered and fed events on stdin; it never runs a command.
 * Rows that fail are DEFECTS of the code, named in their titles.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/** A project whose `.omelette/` holds exactly `files`. */
function project(...files) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5a-r2-')));
  const dir = join(base, 'proj');
  mkdirSync(join(dir, '.omelette'), { recursive: true });
  for (const f of files) writeFileSync(join(dir, '.omelette', f), 'x\n');
  return dir;
}

function exitOf(command, cwd) {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } };
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, HOME: dirname(guardPath) } });
  return r.status;
}

/** The rows that did not exit as said, each named, so one run reports them all. */
const wrong = (cwd, rows) => rows.flatMap(([command, code]) => {
  const got = exitOf(command, cwd);
  return got === code ? [] : [`exit ${got} (wanted ${code}) for ${command}`];
});

test('DEFECT bracket: zsh reads a bare [!] or [^] (no later "]" closes it) as the negated empty set — any one character — and expands it', () => {
  // zsh 5.9: `printf '%s\n' .omelette/backlo[!].md` prints .omelette/backlog.md (every `a?.md` for `a[!].md`); bash 3.2
  // leaves the word. `[]` alone, positive, matches nothing in either. Ruling F7: what EITHER shell expands is refused.
  const dir = project('backlog.md', 'decisions.md', 'ledger-a.md', 'notes.md');
  assert.deepEqual(wrong(dir, [
    ['rm .omelette/backlo[!].md', 2],
    ['rm .omelette/backlo[^].md', 2],
    ['rm .omelette/ledger-[!].md', 2],
    ['rm .omelette/decisions[!]md', 2],
    ['rm .omelette/ledger-[!]-.md', 0],
    ['echo x > .omelette/backlo[!].md', 2],
    ['rm .omelett[!]/backlog.md', 2],
    ['rm .omelette/backlog[]md', 0],
    ['rm .omelette/backlog[!]x.md', 0],
  ]), []);
});

test('DEFECT bracket: in zsh\'s reading of "]-…" the members after the "]" are plain characters — "[." and "[=" are not collating symbols there', () => {
  // zsh 5.9: `.omelette/ledger[]-[.a.]].md` is the set `]`, `-`, `[`, `.`, `a`, then a literal `].md`: it expands to
  // ledger-].md. bash 3.2 reads `]-[.a.]` as a range and expands nothing; the guard must refuse what zsh expands.
  const dir = project('ledger-].md', 'ledger-b.md');
  assert.deepEqual(wrong(dir, [
    ['rm .omelette/ledger[]-[.a.]].md', 2],
  ]), []);
});

test('zsh reading of "]-…": the "-" after the "]" is a member, and a range after it is by code point, not collation', () => {
  // zsh 5.9, fixture ledger--.md: `ledger-[]-0].md` -> ledger--.md (`-` is a member; bash 3.2 reads ]-0 as a range that
  // holds no `-` and leaves the word). Fixture ledger-B.md: `ledger-[]-b-c].md` and `[]-a-c]` expand nothing in either
  // shell (b-c is by code point in zsh; collation would put B in it), `[]-A-C]` expands ledger-B.md in zsh only.
  const dash = project('ledger--.md');
  const upper = project('ledger-B.md');
  assert.deepEqual([
    ...wrong(dash, [['rm .omelette/ledger-[]-0].md', 2], ['rm .omelette/ledger-[]-x].md', 2], ['rm .omelette/ledger-[]-0].mx', 0]]),
    ...wrong(upper, [['rm .omelette/ledger-[]-b-c].md', 0], ['rm .omelette/ledger-[]-a-c].md', 0], ['rm .omelette/ledger-[]-A-C].md', 2]]),
  ], []);
});
