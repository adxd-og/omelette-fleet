/**
 * omelette-fleet :: test/tester-guard-pass-2-t1.test.mjs
 * 1.17.0, T1 of the guard's second pass, the tester's rows: forms the five rules imply
 * that the spec's list and the coder's file do not hold. The rendered guard is fired as
 * Claude Code fires it (a child process, the event on stdin, exit 2 refuses). A refused
 * row that is not marked "cost" ran its commit through a fake `git` in bash 3.2 or zsh
 * 5.9 on 2026-12-16 (the shell is named in its comment, none: both); a control, and a
 * row marked "cost" (the rule's accepted cost: a git write named in a text the guard
 * cannot end one way), ran no git write in either.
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t1-tester-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const WRITE = 'git commit -m x';
/** A quoted heredoc: text no shell runs, which names a git write. */
const TEXT = `cat <<'EOF'\n${WRITE}\nEOF`;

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

test('rule 2: `$$(` in an unquoted heredoc body is text whatever program the heredoc feeds — the outer shell expands it, `#` starts no comment, `$(…)` runs', () => {
  rows([
    [`sh <<EOF\n$$( # $(${WRITE})\n)\nEOF`, 2], //          both shells commit
    [`python3 <<EOF\n$$( # $(${WRITE})\n)\nEOF`, 2],
    [`read x <<EOF\n$$( # $(${WRITE})\n)\nEOF`, 2],
    [`catx <<EOF\n$$( # $(${WRITE})\n)\nEOF`, 2],
    ['sh <<EOF\n$$( # $(date)\n)\nEOF', 0],
    [`sh <<'EOF'\n$$( # $(${WRITE})\n)\nEOF`, 0], //       a quoted body expands nothing
  ]);
});

test('rule 5: zsh takes the blanks after a digitless `\\x` into the escape, so the `#` behind them is no comment and the line after it runs', () => {
  rows([
    [`eval $'echo \\x # note; ${WRITE}'`, 2], //            zsh commits: NUL and `#` are one word
    [`eval $'echo \\x\t# note; ${WRITE}'`, 2], //           zsh: a tab too
    [`eval $'echo \\x  # note; ${WRITE}'`, 2], //           zsh: two blanks
    [`eval $'echo a\\x # note; ${WRITE}'`, 2], //           zsh
    ["eval $'echo \\x # note; echo done'", 0],
    ["eval $'echo \\x00 # note; echo done'", 0],
    [`eval $'echo \\x00 # note; ${WRITE}'`, 0], //          `\\x00` takes no blank: `#` is a comment in both shells
  ]);
});

test('rule 5: an escape bash 3.2 keeps as written and zsh drops (`\\#`, a blank) is read both ways — the `sh` bash hands it to reads `\\#` as a literal `#`', () => {
  rows([
    [`sh -c $'echo \\# x; ${WRITE}'`, 2], //                bash commits
    [`sh -c $'echo \\ # x; ${WRITE}'`, 2], //               bash: the escaped blank joins `#` to the word
    ["sh -c $'echo \\# x; echo done'", 0],
    // the accepted cost: bash hands `sh` the line `echo hi \# git commit -m x`, zsh reads `#` as a comment — git runs in neither,
    // but the guard refuses that line when typed (1.16.0 too), and the write is named in text the two shells end apart
    [`sh -c $'echo hi \\# ${WRITE}'`, 2],
    ["sh -c $'echo hi \\# x; echo done'", 0], //            the same shape naming no git write
  ]);
});

test('rule 5: an escape bash 3.2 keeps as written, `\\` + newline, is a line continuation to the `sh` that reads it: `g\\` + newline + `it` is git', () => {
  rows([
    [`sh -c $'g\\\nit commit -m x'`, 2], //                 bash commits
    [`eval $'g\\\nit commit -m x'`, 2], //                  bash
    [`echo $'g\\\nit commit -m x' | sh`, 2], //             bash
    ["sh -c $'echo a\\\n; echo done'", 0],
  ]);
});

test('rule 5: a NUL ends the word it stands in and nothing else — `;` right behind it ends that word, and the text goes on', () => {
  rows([
    [`eval $'echo a\\x00;${WRITE}'`, 2], //                 zsh commits
    [`eval $'echo a\\x00b;${WRITE}'`, 2], //                zsh
    [`eval $'echo a\\x00b&&${WRITE}'`, 2], //               zsh
    ["eval $'echo a\\x00;echo done'", 0],
  ]);
});

test('rule 1: a line continuation between `$` and the quote of an ANSI-C span inside a substitution — `\\\'` closes nothing in it', () => {
  rows([
    [`echo $(echo $\\\n'\\')' ) ; ${TEXT}`, 0], //          ANSI-C span `')`; the `)` after it closes the substitution
    [`echo $(echo $\\\n'a\\')' ) ; ${WRITE}`, 2],
  ]);
});

test('the accepted cost: a git write named in a text the guard cannot end one way is refused, one that names none never is', () => {
  rows([
    // `$$(` in "…": bash 3.2 pairs the bracket, zsh closes the string at the next `"` (rule 3) — nothing runs in either shell here
    [`echo "$$(x" ; ${TEXT} ; echo ")"`, 2],
    [`echo $(echo "$$(" ; echo ")") ; ${TEXT}`, 2],
    // `$\` + newline + `(` in a string inside a substitution: bash joins it, zsh joins nothing in a string (rule 3)
    [`echo $(echo "$\\\n(a" ; echo ")") ; ${TEXT}`, 2],
    ['echo $(echo "$\\\n(a" ; echo ")") ; echo done', 0],
    ['echo "$$(x" ; echo ")"', 0],
    ['echo $(echo "$$(" ; echo ")") ; echo done', 0],
    // a line continuation in a substitution that joins what the guard reads apart (`<<`, `((`, a comment's `#`): bash joins, zsh parses it otherwise
    [`echo $(cat <\\\n<EOF\nx\nEOF\n) ; ${TEXT}`, 2],
    [`echo $( (\\\n(echo hi) ) ) ; ${TEXT}`, 2],
    [`echo $(echo a\\\n# b\n) ; ${TEXT}`, 2],
    ['echo $(cat <\\\n<EOF\nx\nEOF\n) ; echo done', 0],
    ['echo $( (\\\n(echo hi) ) ) ; echo done', 0],
    ['echo $(echo a\\\n# b\n) ; echo done', 0],
  ]);
});

test('rule 2: the outer shell expands the body whichever way it reaches a shell — `| sh` after the heredoc, or the last of two heredocs', () => {
  rows([
    [`cat <<EOF | sh\n# $(${WRITE})\nEOF`, 2], //            both shells commit
    [`sh <<A <<B\nfoo\nA\n# $(${WRITE})\nB`, 2], //          both
    ['cat <<EOF | sh\n# $(date)\nEOF', 0],
    [`cat <<'EOF' | sh\n# $(${WRITE})\nEOF`, 0], //          quoted: the script's comment holds `$(…)` as text
    [`sh <<A <<'B'\nfoo\nA\n# $(${WRITE})\nB`, 0],
    ['sh <<A <<B\nfoo\nA\n# $(date)\nB', 0],
  ]);
});

test('rule 2: `$$` pairs from the left — an odd run leaves a live `$(` behind it, an even one leaves text', () => {
  rows([
    [`cat <<EOF\n$$$(${WRITE})\nEOF`, 2], //                  both shells: the pid, then a substitution
    [`sh <<EOF\n$$$(${WRITE})\nEOF`, 2],
    [`cat <<EOF\n$$$$$(${WRITE})\nEOF`, 2],
    [`cat <<EOF\n$$$$(${WRITE})\nEOF`, 0], //                 two pids, then `(…)` as text: neither shell runs it
    ['cat <<EOF\n$$$(date)\nEOF', 0],
  ]);
});

test('rule 5: zsh takes a sign behind a digitless `\\x` into the escape — `\\x+a` is a newline, and the line after it commits', () => {
  rows([
    [`eval $'echo \\x+a${WRITE}'`, 2], //                     zsh commits: `+a` is the character 10, and `git` stands on its own line
    ["eval $'echo \\x+adone'", 0],
    [`eval $'echo \\x+0${WRITE}'`, 0], //                     `+0` is a NUL: `git` is part of its word, and `commit -m x` are echo's arguments
  ]);
});

test('rule 5: only `\\x` takes the blanks behind it — after `\\u` or `\\U` a `#` is a comment in every shell that reads it', () => {
  rows([
    [`eval $'echo \\u # note; ${WRITE}'`, 0],
    [`eval $'echo \\U # note; ${WRITE}'`, 0],
    [`sh -c $'echo \\u # note; ${WRITE}'`, 0],
  ]);
});

test('rule 5: the word a NUL stands in ends at each separator, `|` `&` `&&` a newline `$(` and `<(` included', () => {
  rows([
    [`eval $'echo a\\x00|${WRITE}'`, 2], //                   zsh commits
    [`eval $'echo a\\x00&${WRITE}'`, 2], //                   zsh
    [`eval $'echo a\\x00&&${WRITE}'`, 2], //                  zsh
    [`eval $'echo a\\x00\\n${WRITE}'`, 2], //                 zsh: the ANSI-C `\\n` is a newline
    [`eval $'echo a\\x00$(${WRITE})'`, 2], //                 zsh
    [`eval $'cat a\\x00<(${WRITE})'`, 2], //                  zsh
    ["eval $'echo a\\x00|cat'", 0],
    ["eval $'echo a\\x00\\necho done'", 0],
    ["eval $'echo a\\x00$(date)'", 0],
  ]);
});

