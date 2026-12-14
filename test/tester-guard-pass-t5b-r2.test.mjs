/**
 * omelette-fleet :: test/tester-guard-pass-t5b-r2.test.mjs
 * The tester's pins for the T5b fix round 2 (spec .omelette/specs/2026-12-13-guard-pass-design.md, T5.6: after
 * `cd x &&` only the new directory counts when the shell is sure to have moved): the spots where `time` is the shell's
 * keyword (`(`, `else`, `do`, as `{` and `then` already are), the ones where it is /usr/bin/time (`while`, `until`,
 * `elif`), and a `&` before a cd, which makes it no pipeline's member. Every shape was run against /bin/bash 3.2.57 and
 * zsh 5.9 in a scratch fixture: the rows that pass leave both shells in sub, the rows that are refused leave one of
 * them where it was.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-r2-')));
  for (const d of ['.omelette/reports', 'docs', 'src', 'sub']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  writeFileSync(join(dir, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(dir, 'docs', 'DECISIONS.md'), '# decisions\n');
  return dir;
}

/** Every row as the main thread and as omelette-coder: the exit, and on 2 the curated sentence. */
function rows(cwd, list) {
  for (const agent of [undefined, 'omelette-coder']) {
    for (const [command, code] of list) {
      const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
      const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000 });
      assert.equal(r.signal, null, `the guard hung on ${command}`);
      assert.equal(r.status, code, `${JSON.stringify(command)} (${agent || 'main thread'}) should exit ${code}: ${r.stderr}`);
      if (code === 2) assert.match(r.stderr, /backlog\.md is appended to, never rewritten/, JSON.stringify(command));
      else assert.equal((r.stderr || '').trim(), '', JSON.stringify(command));
    }
  }
}

const W = 'echo x > .omelette/backlog.md';

test('`time` after `(`, `else` and `do` is the shell\'s keyword: the cd moves the shell, the write is read in sub alone', () => {
  rows(project(), [
    [`(time cd sub && ${W})`, 0],
    [`if false; then :; else time cd sub && ${W}; fi`, 0],
    [`for i in 1; do time cd sub && ${W}; done`, 0],
    [`if false\nthen :\nelse\ntime cd sub && ${W}\nfi`, 0],
    [`for i in 1\ndo\ntime cd sub && ${W}\ndone`, 0],
    // The same words with a `time` that is /usr/bin/time (a second one, an assignment before it) read the old directory too.
    [`(time time cd sub && ${W})`, 2],
    [`if false; then :; else time time cd sub && ${W}; fi`, 2],
    [`for i in 1; do FOO=1 time cd sub && ${W}; done`, 2],
  ]);
});

test('`time` after `while`, `until` and `elif` is /usr/bin/time in bash: the cd may leave the shell where it was', () => {
  rows(project(), [
    [`while time cd sub && ${W}; do break; done`, 2],
    [`until time cd sub && ${W}; do break; done`, 2],
    [`if false; then :; elif time cd sub && ${W}; then :; fi`, 2],
  ]);
});

test('a `&` or a `;` before a cd makes it no pipeline\'s member: the and-list is read in sub alone; a pipeline before it does not leak', () => {
  rows(project(), [
    [`true & cd sub && ${W}`, 0],
    [`true & time cd sub && ${W}`, 0],
    [`cat f | grep x && cd sub && ${W}`, 0],
    [`ls | wc -l; cd sub && ${W}`, 0],
    [`true | cd sub && ${W}`, 2],
  ]);
});
