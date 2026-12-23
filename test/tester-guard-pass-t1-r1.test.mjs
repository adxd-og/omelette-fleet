/**
 * omelette-fleet :: test/tester-guard-pass-t1-r1.test.mjs
 * 1.16.0, T1 after fix round 1, the second tester's rows. Each row was run in bash 3.2.57 and zsh 5.9 on
 * 2026-12-14 with a fake `git` first on PATH that only logs its argv (a row that must be refused ran the
 * write in at least one of the two; a control ran nothing). The guard is fired as Claude Code fires it, the
 * event on stdin; exit 2 refuses. Rows titled DEFECT are forms that run a git write and pass today: they
 * stay failing until the guard reads them.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t1-r1-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const WRITE = 'git commit -m x';
const bs = (n) => '\\'.repeat(n);

/** Each row `[command, code]`: 2 is refused with the role's sentence, 0 passes in silence. */
function rows(list) {
  const path = guard();
  for (const [command, code] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 5000 });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? REFUSAL : '', JSON.stringify(command));
  }
}

test('DEFECT: eval joins its words behind `command --` and `builtin --`, as it does behind `command` (bash 3.2 runs the commit)', () => {
  rows([
    ['command -- eval g\\it commit -m x', 2],
    ['builtin -- eval g\\it commit -m x', 2],
    [`command -- eval \\\`${WRITE}\\\``, 2],
    ['command -- eval ec\\ho hi', 0],
  ]);
});

test('DEFECT: eval joins its words behind zsh\'s precommand modifiers `noglob` and `nocorrect` (zsh 5.9 runs the commit)', () => {
  rows([
    ['noglob eval g\\it commit -m x', 2],
    ['nocorrect eval g\\it commit -m x', 2],
    ['x=1 noglob eval g\\it commit -m x', 2],
    ['noglob eval ec\\ho hi', 0],
  ]);
});

test('DEFECT: eval joins its words after zsh\'s `repeat N` and inside an `always` block (zsh 5.9 runs the commit)', () => {
  rows([
    ['repeat 1 eval g\\it commit -m x', 2],
    ['repeat 1 do eval g\\it commit -m x; done', 2],
    ['{ true } always { eval g\\it commit -m x }', 2],
    ['repeat 1 eval ec\\ho hi', 0],
    ['{ true } always { eval ec\\ho hi }', 0],
  ]);
});

test('a backslash that ends the whole command line is dropped by both shells, at the top level too', () => {
  rows([
    ['git commit\\', 2],
    ['git commit -m x\\', 2],
    ['eval git commit\\', 2],
    // an even run is a literal backslash: the subcommand is `commit\`, which is no commit
    ['git commit\\\\', 0],
    ['git log\\', 0],
  ]);
});

test('a run of backslashes before a substitution in a body fed to a shell is read as the two shells read it: n = 4k+1 hands the inner shell an even run, which runs the substitution', () => {
  rows([
    [`bash <<EOF\necho ${bs(12)}$(${WRITE})\nEOF`, 2],
    // five: the outer shell leaves `\\$(`, and the inner shell runs the substitution after one literal backslash
    [`bash <<EOF\necho ${bs(5)}$(${WRITE})\nEOF`, 2],
    [`bash <<EOF\necho ${bs(3)}$(echo hi)\nEOF`, 0],
    [`sh <<EOF\necho ${bs(6)}\`${WRITE}${bs(6)}\`\nEOF`, 2],
    [`zsh <<EOF\n${bs(4)}$(${WRITE})\nEOF`, 2],
    [`cat <<EOF | sh\necho ${bs(4)}$(${WRITE})\nEOF`, 2],
    [`cat <<EOF | sh\necho ${bs(3)}$(${WRITE})\nEOF`, 0],
  ]);
});

test('eval joins its words behind a glued `(` wherever a command starts, not only at the head of the line', () => {
  rows([
    ['! (eval g\\it commit -m x)', 2],
    ['time (eval g\\it commit -m x)', 2],
    ['{ (eval g\\it commit -m x); }', 2],
    ['if true; then (eval g\\it commit -m x); fi', 2],
    ['( (eval g\\it commit -m x) )', 2],
    ['{ (eval ec\\ho hi); }', 0],
    ['! (eval ec\\ho hi)', 0],
  ]);
});

test('a long run of words that each start a command is read once, not once per start: 50 000 `! ` words and 20 000 `time ` words answer in a fraction of a second, and the quadratic walk does not', () => {
  const path = guard();
  for (const command of ['! '.repeat(50000) + 'echo a', 'time '.repeat(20000) + 'echo a', '( '.repeat(50000) + 'eval a', 'case x in ' + 'x) '.repeat(30000) + 'echo a']) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 8000 });
    assert.equal(r.signal, null, `the guard did not answer in 8 s: ${command.slice(0, 20)}`);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms for ${command.length} bytes`);
  }
});
