/**
 * omelette-fleet :: test/tester-guard-pass-t5b-r1.test.mjs
 * The tester's pins for the T5b fix round (spec .omelette/specs/2026-12-13-guard-pass-design.md, T5.4–T5.6 and the
 * session's rulings on the round): what test/hooks-curated-writers-cd-1.16.0.test.mjs and test/tester-guard-pass-t5b.test.mjs
 * leave unpinned — the group depth the xargs pipeline is counted by (nested groups, `!`, a `case` pattern's `)`), the
 * wrappers after which `cd` still is the shell's own, rsync's operands, a recursive rm's spellings behind xargs.
 * Every shape was run against /bin/bash 3.2.57 and zsh 5.9 with a recording `rm` on PATH: the rows that pass name the
 * word the shells hand to rm (or the directory they leave the write in).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-r1-')));
  for (const d of ['.omelette/reports', 'docs', 'src', 'sub']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  writeFileSync(join(dir, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(dir, 'docs', 'DECISIONS.md'), '# decisions\n');
  return dir;
}

/** The guard started as a process for each event, as Claude Code starts it: `rows` of one test go this way, the rest to one process. */
const started = (path, events, { cwd }) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000 });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** Every row as the main thread and as omelette-coder: the exit, and on 2 the curated sentence. */
function rows(cwd, list, answer = guardBatch) {
  for (const agent of [undefined, 'omelette-coder']) {
    const answers = answer(guardPath, list.map(([command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) })), { cwd });
    for (const [i, [command, code]] of list.entries()) {
      const r = answers[i];
      assert.equal(r.status, code, `${JSON.stringify(command)} (${agent || 'main thread'}) should exit ${code}: ${r.stderr}`);
      if (code === 2) assert.ok(r.stderr.includes('never rewritten'), `${JSON.stringify(command)}: ${r.stderr}`);
      else assert.equal(r.stderr.trim(), '', JSON.stringify(command));
    }
  }
}

test('the commands of nested groups share the pipeline that reads the outer one; a group closed before the pipe does not', () => {
  // Run: rm gets `a .omelette` from each of the first four, and only ls's words from the controls.
  rows(project(), [
    ['( (echo a); echo .omelette ) | xargs rm -rf', 2],
    ['{ { echo a; }; echo .omelette; } | xargs rm -rf', 2],
    ['{ ( echo a ); echo .omelette; } | xargs rm -rf', 2],
    ['( { echo a; } ; echo .omelette ) | xargs rm -rf', 2],
    ['{ echo a; } | { echo .omelette; } | xargs rm -rf', 2],
    ['( (echo a); echo b ); echo .omelette; ls | xargs rm -rf', 0],
    ['{ (echo a); (echo b); } ; echo .omelette; ls | xargs rm -rf', 0],
    ['( ( ( echo a ) ) ) ; echo .omelette; ls | xargs rm -rf', 0],
    ['(echo a) ; (echo .omelette) ; ls | xargs rm -rf', 0],
    // A `)` the shell reads as a character (`\)`), and a word that holds its own `(` (`f()`), close nothing: the group
    // goes on to its real end, and the echo before them is still read by the xargs after it.
    ['(echo .omelette; echo a \\); echo b) | xargs rm -rf', 2],
    ['(echo .omelette; echo a\\) ; echo b) | xargs rm -rf', 2],
    ['(echo .omelette; f() { :; }) | xargs rm -rf', 2],
  ]);
});

test('a `!` opens no group and a `)` that ends a case pattern closes none: the pipeline after them is its own', () => {
  // Run: rm gets `docs src sub` from each — nothing of the first command reaches the xargs.
  rows(project(), [
    ['! echo .omelette; ls | xargs rm -rf', 0],
    ['! echo a | xargs rm; echo .omelette; ls | xargs rm -rf', 0],
    ['case x in x) true;; esac; echo .omelette; ls | xargs rm -rf', 0],
    ['{ echo a; }; echo .omelette; ls | xargs rm -rf', 0],
  ]);
});

test('xargs reads every spelling of a recursive rm as rm does: -fR, --recursive, -fr, behind xargs options', () => {
  rows(project(), [
    ['echo .omelette | xargs -n1 -P2 rm -fR', 2],
    ['echo .omelette | xargs rm --recursive', 2],
    ['echo .omelette | xargs rm -fr', 2],
    ['echo .omelette | xargs -0 rm -rf', 2],
    ['echo .omelette | xargs -n1 rm -v', 0],
    // A later xargs in the pipeline does not undo the recursive one before it; only an rm is read as rm -r.
    ['echo .omelette | xargs rm -rf | xargs rm -f', 2],
    ['echo .omelette | xargs cp -r src', 0],
  ]);
});

test('rsync: the destination of a delete is the last operand alone, whatever the option\'s place; --remove-source-files reads every source, globs included', () => {
  // Run (/usr/bin/rsync, openrsync): `src/ .omelette/ --delete` empties .omelette of what src lacks; `--delete .omelette/ out/`
  // touches out only; `--remove-source-files .omelette/b* out/` removes backlog.md after copying it.
  rows(project(), [
    ['rsync -a src/ .omelette/ --delete', 2],
    ['rsync -a --delete .omelette/ out/', 0],
    ['rsync -a --remove-source-files .omelette/b* out/', 2],
    ['rsync -a --remove-source-files src/x .omelette/ledger-x.md out/', 2],
    ['rsync -a --remove-source-files src/x src/y out/', 0],
  ], started);
});

test('DEFECT a wrapper that is not the shell\'s own cd after `time` or an assignment: `time time cd x`, `FOO=1 time cd x` leave the shell where it was', () => {
  // Run: the second `time` (after a `time`, an assignment or `-p time`) is /usr/bin/time, which runs /usr/bin/cd — the
  // write that follows lands in the old directory: bash 3.2 and zsh 5.9 hit it for `time time cd sub` and `time time time cd sub`;
  // bash alone for `FOO=1 time cd sub` and `time -p time cd sub`. The ruling: refused whenever any reachable directory hits.
  rows(project(), [
    ['time time cd sub && echo x > .omelette/backlog.md', 2],
    ['time time time cd sub && rm .omelette/b*', 2],
    ['FOO=1 time cd sub && echo x > .omelette/backlog.md', 2],
    ['time -p time cd sub && find . -name backlog.md -delete', 2],
    ['time cd sub && echo x > .omelette/backlog.md', 0],
    ['builtin builtin cd sub && echo x > .omelette/backlog.md', 0],
  ]);
});

test('DEFECT xargs fed by a substitution or by an if/case compound in its pipeline: the word the compound prints is the word rm gets', () => {
  // Run: rm receives .omelette/backlog.md from each. The rule (T5.5): a word of the same pipeline that names a curated file.
  rows(project(), [
    ['echo $(echo .omelette/backlog.md) | xargs rm', 2],
    ['echo `echo .omelette/backlog.md` | xargs rm', 2],
    ['echo "$(echo .omelette)" | xargs rm -rf', 2],
    ['if true; then echo .omelette/backlog.md; fi | xargs rm', 2],
    ['case x in x) echo .omelette/backlog.md;; esac | xargs rm', 2],
    ['( case x in x) echo .omelette;; esac ) | xargs rm -rf', 2],
    ['echo $(date) | xargs rm', 0],
  ]);
});
