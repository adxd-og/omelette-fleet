/**
 * omelette-fleet :: test/guard-pass-t1.test.mjs
 * 1.16.0, text a second shell reads (the guard pass, T1). The rendered guard is
 * fired as Claude Code fires it — a child process, the event on stdin, exit 2
 * refuses — and every refused command stands beside a control that passes. Each
 * refused command ran its `echo RAN` analog in bash 3.2 and in zsh 5.9 on
 * 2026-12-14 (save the one row marked as an accepted over-refusal), and each
 * control's analog ran nothing or printed a text.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

/** The guard exactly as `rules --hooks` writes it, in a throwaway directory. */
function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t1-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const WRITE = 'git commit -m x';

/** Each row `[command, code]`: 2 is refused with the role's sentence, 0 passes in silence. */
function rows(list) {
  const path = guard();
  for (const [command, code] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? REFUSAL : '', JSON.stringify(command));
  }
}

test('a word a shell reads again is read with the first shell\'s quote removal: a backslash outside quotes comes off, its character stays', () => {
  rows([
    ['sh -c git\\ commit\\ -m\\ x', 2],
    ['sh -c echo\\ hi', 0],
    // a quoted piece and an escape in one word: the escape comes off too
    ["sh -c 'git'\\ commit\\ -m\\ x", 2],
    // the character stays and is live to the inner shell: `\#` there opens a comment, and nothing runs
    ['sh -c echo\\ \\#\\ git\\ commit\\ -m\\ x', 0],
    // an escaped word is read wherever its quoted spelling is: nothing runs here, but `echo "git commit"` is
    // refused, and so is this (an accepted over-refusal: the same text piped into `sh` commits)
    ['echo git\\ commit', 2],
    ['ls my\\ file.txt', 0],
    ['grep -r foo\\ bar src', 0],
  ]);
});

test('a backslash that ends a text a shell reads again is dropped, as both shells drop it', () => {
  rows([
    ['sh -c git\\ commit\\\\', 2],
    ["sh -c 'git commit\\'", 2],
    ['sh -c echo\\ hi\\\\', 0],
  ]);
});

test('eval\'s words are one command line: joined by one space, each with its escapes off', () => {
  rows([
    ['eval git\\ commit\\ -m\\ x', 2],
    ['eval echo\\ hi', 0],
    ['eval g\\it commit -m x', 2],
    ['eval ec\\ho hi', 0],
    // a `case` pattern glued to the command: its last piece is the program
    ['case x in x)eval g\\it commit -m x;; esac', 2],
    ['case x in x)eval ec\\ho hi;; esac', 0],
  ]);
});

test('a heredoc body a shell is fed under an unquoted delimiter is read as that shell receives it; under a quoted one, as written', () => {
  rows([
    [`bash <<EOF\necho \\$(${WRITE})\nEOF`, 2],
    [`cat <<EOF\necho \\$(${WRITE})\nEOF`, 0],
    ["bash <<'EOF'\necho \\$(echo hi)\nEOF", 0],
    [`bash <<'EOF'\necho \\$(${WRITE})\nEOF`, 0],
    // `\`` loses its backslash, and a backslash-newline joins the lines
    [`bash <<EOF\necho \\\`${WRITE}\\\`\nEOF`, 2],
    [`bash <<EOF\necho \\$(git com\\\nmit -m x)\nEOF`, 2],
    // `\\` loses one backslash: the inner shell receives `\$(` and runs nothing ...
    [`bash <<EOF\necho \\\\\\$(${WRITE})\nEOF`, 0],
    // ... and before a substitution the outer shell runs it is still read: the outer shell commits
    [`bash <<EOF\necho \\\\$(${WRITE})\nEOF`, 2],
  ]);
});

test('eval of escaped backquotes runs the backquoted span its joined words hold', () => {
  rows([
    [`eval \\\`${WRITE}\\\``, 2],
    ['eval \\`echo echo hi\\`', 0],
  ]);
});
