/**
 * omelette-fleet :: test/tester-guard-pass-t1.test.mjs
 * 1.16.0, T1 (text a second shell reads), the tester's rows. Each one ran in
 * bash 3.2.57 and zsh 5.9 on 2026-12-14 with a fake `git` first on PATH that only
 * logs its arguments: a row that must be refused ran the write in both shells
 * (zsh only where noted), a control ran nothing. The guard is fired as Claude
 * Code fires it, the event on stdin; exit 2 refuses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t1-tester-'));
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

test('a body fed to a shell under an unquoted delimiter: two backslashes before a backquote leave one, and the span is live in the outer shell', () => {
  rows([
    // the backquote beside the `$(` the diff's own rows pin
    [`bash <<EOF\necho ${bs(2)}\`${WRITE}\`\nEOF`, 2],
    [`bash <<EOF\necho ${bs(6)}$(${WRITE})\nEOF`, 2],
    // an odd run ends in an escaped `$`: the inner shell receives `\$(` and runs nothing
    [`bash <<EOF\necho ${bs(3)}$(${WRITE})\nEOF`, 0],
    [`bash <<EOF\necho ${bs(7)}$(${WRITE})\nEOF`, 0],
    [`bash <<EOF\necho ${bs(4)}$(echo hi)\nEOF`, 0],
  ]);
});

test('a body fed to a shell under an unquoted delimiter: n backslashes before a substitution leave n/2 of them, and the outer shell runs it when n is even (4 and 8 are even)', () => {
  rows([
    [`bash <<EOF\necho ${bs(4)}$(${WRITE})\nEOF`, 2],
    [`bash <<EOF\necho ${bs(4)}\`${WRITE}\`\nEOF`, 2],
    [`bash <<EOF\necho ${bs(8)}$(${WRITE})\nEOF`, 2],
    [`bash <<EOF\necho "${bs(4)}$(${WRITE})"\nEOF`, 2],
  ]);
});

test('eval joins its words whatever stands before it on the line: after a separator, in a group', () => {
  rows([
    ['true && eval g\\it commit -m x', 2],
    ['echo a; eval g\\it commit -m x', 2],
    ['echo a\neval g\\it commit -m x', 2],
    ['{ eval g\\it commit -m x; }', 2],
    ['( eval g\\it commit -m x )', 2],
    ['(eval g\\it commit -m x)', 2],
    ['(eval ec\\ho hi)', 0],
    [`echo a | eval \\\`${WRITE}\\\``, 2],
    ['true && eval ec\\ho hi', 0],
    ['echo a; eval ec\\ho hi', 0],
  ]);
});

test('eval joins its words after a function header and after a case pattern', () => {
  rows([
    ['f() { eval g\\it commit -m x; }; f', 2],
    ['function f { eval g\\it commit -m x; }; f', 2],
    ['case x in x) eval g\\it commit -m x;; esac', 2],
    ["case x in x) eval 'git' commit\\ -m\\ x;; esac", 2],
    [`f() { eval \\\`${WRITE}\\\`; }; f`, 2],
    ['f() { eval ec\\ho hi; }; f', 0],
    ['case x in x) eval ec\\ho hi;; esac', 0],
  ]);
});

test('eval joins its words behind builtin, which runs eval as command does', () => {
  rows([
    ['builtin eval g\\it commit -m x', 2],
    ["builtin eval 'git' commit\\ -m\\ x", 2],
    ['builtin eval ec\\ho hi', 0],
  ]);
});

test('an escaped word that is only assigned, or handed to a process substitution, is read as the quoted spelling of it is', () => {
  rows([
    // `x='git commit -m x'` + `eval "$x"` on the next line is refused; the escaped spelling runs the same commit
    ['x=git\\ commit\\ -m\\ x\neval "$x"', 2],
    ['x=$(echo git\\ commit\\ -m\\ x)\neval "$x"', 2],
    ['echo git\\ commit\\ -m\\ x | tee >(sh)', 2],
    ['echo git\\ commit\\ -m\\ x > >(sh)', 2],
    ['x=echo\\ hi\neval "$x"', 0],
    ['echo my\\ file | tee >(cat)', 0],
  ]);
});

test('an escape that leaves a program named git plus a backslash is no git: nothing is run, so nothing is refused', () => {
  rows([
    ["sh -c 'git\\\\ log'", 0],
    ['sh -c git\\\\ log', 0],
  ]);
});
