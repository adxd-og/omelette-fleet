/**
 * omelette-fleet :: test/guard-pass-2-t1.test.mjs
 * 1.17.0, where a text ends, six forms (the guard's second pass, T1). The rendered
 * guard is fired as Claude Code fires it — a child process, the event on stdin,
 * exit 2 refuses — and every refused command stands beside a control that
 * passes. A refused command ran its commit through a fake `git` in bash 3.2 or
 * in zsh 5.9 on 2026-12-16, the shell named in its comment (none: both), unless
 * the comment says it is the rule's accepted cost; a control ran in both and
 * neither reached git, except the two whose comment names the read-only git
 * they run.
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t1-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, pushes, stashes, tags, branches or opens worktrees; report instead';
/** The sentence for a git word or subcommand the guard does not read: a brace expansion's, a substitution's. */
const UNREAD = `${REFUSAL} — a command substitution where git or its subcommand goes is not read`;
const TOO_DEEP ='omelette-coder: command too deep to read (over 1 MiB of bracket scanning) — split it, or write the file with Write';
const WRITE = 'git commit -m x';
/** A heredoc whose body no shell runs: the text after a command the guard must still end where the shells end it. */
const TEXT = `cat <<'EOF'\n${WRITE}\nEOF`;
/** `$`, a line continuation, `(`. */
const JOINED = '$\\\n(';

/** The guard's answer to one Bash command of `omelette-coder`, with the time it took. */
function fire(path, command) {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
  const started = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
  r.ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}

/** Each row `[command, code, sentence]`: 2 is refused with the role's sentence (or the one the row names), 0 passes in silence. */
function rows(list) {
  const path = guard();
  for (const [command, code, sentence = REFUSAL] of list) {
    const r = fire(path, command);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? sentence : '', JSON.stringify(command));
  }
}

/** `inner` as the argument of `depth` nested `sh -c $'…'`, each level's text ending in `tail`, which that level decodes. */
function nested(depth, inner, tail) {
  let text = inner;
  for (let k = 0; k < depth; k++) text = `sh -c $'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}${tail}'`;
  return text;
}

test('the controls the spec names pass', () => {
  rows([
    [`cat <<EOF\n${WRITE}\nEOF`, 0],
    [`cat <<\\EOF\n$(${WRITE})\nEOF`, 0],
    ['echo "pid $$ (x)"', 0],
    ['echo "$$(" ; echo ")"', 0],
    ["echo ${x:-$'a\\'b'}", 0],
    ["echo $'a\\x41'", 0],
    ['echo "a\\\nb"', 0],
  ]);
});

test('rule 1: a line continuation is gone before a heredoc\'s word is read — `<<\\` + newline + ` EOF` is `<< EOF`, the delimiter `EOF` unquoted', () => {
  rows([
    [`cat <<\\\n EOF\nEOF\n${WRITE}`, 2], //            A5
    [`cat <<\\\nEOF\nEOF\n${WRITE}`, 2],
    [`cat << \\\n EOF\nEOF\n${WRITE}`, 2],
    [`cat <<\\\n\\\n EOF\nEOF\n${WRITE}`, 2], //        two continuations
    [`cat <<\\\n EOF\n${WRITE}\nEOF`, 0], //            the body is text
    [`cat <<\\\n 'EOF'\n$(${WRITE})\nEOF`, 0], //       the word behind the continuation is quoted: the body expands nothing
    // `<<\` + newline + `-EOF`: bash 3.2 reads `<<-` and the tab-indented `EOF` closes; zsh reads the delimiter `-EOF`
    [`cat <<\\\n-EOF\n\tEOF\n${WRITE}`, 2], //          bash
    [`cat <<\\\n-EOF\n-EOF\n${WRITE}\nEOF`, 2], //      zsh
    ['cat <<\\\n-EOF\n\tEOF\necho done', 0],
  ]);
});

test('rule 1: what a `$` opens in a heredoc\'s word stands past the line continuation — `<<$\\` + newline + `\'EOF\'` is `<<$\'EOF\'`, and `"EOF"` behind it ends at `EOF` in bash 3.2 and at `$EOF` in zsh', () => {
  rows([
    [`cat <<$\\\n'EOF'\nEOF\n${WRITE}`, 2],
    [`cat <<$\\\n'EOF'\n$(${WRITE})\nEOF`, 0], //       the body under the ANSI-C word expands nothing
    ['cat <<$\\\n"EOF"\nEOF\ngit stash', 2], //         bash
    ['cat <<$\\\n"EOF"\n$EOF\ngit stash', 2], //        zsh
    ['cat <<$\\\n"EOF"\nEOF\necho done', 0],
    ['cat <<$\\\n(x)\n$(x)\ngit stash', 2], //          the word is `$(x)`, as written, and its line ends the body
    ['cat <<$\\\nEOF\ngit stash\n$EOF', 0], //          a `$` that opens nothing: the word is `$EOF`
  ]);
});

test('rule 1: what a `$` opens stands past the line continuation — `$\\` + newline + `(` is `$(`, outside quotes in both shells', () => {
  rows([
    [`echo ${JOINED}${WRITE})`, 2],
    [`echo ${JOINED}date +%Y); ${TEXT}`, 0],
    [`echo $(echo ${JOINED}${WRITE}))`, 2], //          in a substitution
    [`echo \`echo ${JOINED}${WRITE})\``, 2], //         in a backquoted one
    [`cat <<EOF\n${JOINED}${WRITE})\nEOF`, 2], //       in a heredoc body that is expanded
    [`echo $\\\n{x:-$(${WRITE})}`, 2], //               `$\` + newline + `{` is `${`
    [`echo \${x:-${JOINED}${WRITE})}`, 2],
    ['echo $\\\n((1+1))', 0],
    [`x=$(printf "%s\\\n" abc\\\ndef)\n${TEXT}`, 0], // continuations that join nothing the guard reads apart
    // past the depth the guard reads to, a continuation is gone too: the git word a substitution makes, and `gi\` + newline + `t`
    [`echo ${JOINED}echo ${JOINED}echo ${JOINED}echo ${JOINED}echo ${JOINED}${JOINED}printf gi)t commit -m x)))))`, 2, UNREAD],
    [`echo $(echo $(echo $(echo $(echo $(gi\\\nt commit -m x)))))`, 2],
    [`echo ${JOINED}echo ${JOINED}echo ${JOINED}echo ${JOINED}echo ${JOINED}echo hi)))))`, 0],
  ]);
});

test('rule 1: an operator split by a line continuation is read as bash 3.2 joins it, and as zsh reads it where zsh runs anything', () => {
  rows([
    [`cat <\\\n(${WRITE})`, 2], //                      bash: `<(`; zsh runs nothing
    [`echo x >\\\n(${WRITE})`, 2], //                   bash: `>(`
    ['git >\\\n| x commit -m x', 2], //                 bash: `>|`, x its target
    ['git >\\\n> x commit -m x', 2], //                 bash: `>>`
    ['git >\\\n& x commit -m x', 2], //                 bash: `>&`
    ['git &\\\n> x commit -m x', 2], //                 bash: `&>`, x its target; zsh runs a bare `git` in the background
    [`echo &\\\n> x ${WRITE}`, 2], //                   zsh: `&` separates, and `> x git commit -m x` commits
    ['git tag v1 &\\\n> x --list', 2], //               zsh creates the tag; bash lists
    ['git tag -l v1 &\\\n> x', 0], //                   `git tag -l v1` in both
    [`echo a >\\\n /dev/null; ${TEXT}`, 0],
    [`true &&\\\n  echo ok; ${TEXT}`, 0],
  ]);
});

test('rule 2: `$$` is the process id and the `(` behind it opens nothing — what follows is still expanded text, where `#` starts no comment', () => {
  rows([
    [`cat <<EOF\n$$( # $(${WRITE})\n)\nEOF`, 2], //     A6a
    [`cat <<EOF\n$$(echo $(${WRITE}))\nEOF`, 2],
    [`echo "$$( # $(${WRITE})\n)"`, 2], //              the same inside "…"
    ['cat <<EOF\n$$( # $(date +%Y)\n)\nEOF', 0],
    [`cat <<EOF\n$$(${WRITE})\nEOF`, 0], //             text: the pid, then `(git commit -m x)`
    [`echo "pid $$(x)" > f; ${TEXT}`, 0],
  ]);
});

test('rule 2: the outer shell expands an unquoted body before the script it feeds is read — a `#` of that script hides no `$(…)` and no backquote', () => {
  rows([
    [`sh <<EOF\n# $(${WRITE})\nEOF`, 2],
    [`sh <<EOF\necho hi # \`${WRITE}\`\nEOF`, 2],
    ['{\ncat <<EOF\n$$( # $(git stash)\n)\nEOF\n}', 2], // a body inside a group still open is read as a script too
    [`sh <<EOF\nsh <<IN\n# $(${WRITE})\nIN\nEOF`, 2], //   the outer shell expands the inner heredoc's lines with the rest
    [`sh <<'EOF'\n# $(${WRITE})\nEOF`, 0],
    [`sh <<EOF\n# \\$(${WRITE})\nEOF`, 0], //              escaped: the script's comment holds `$(…)` as text
    ['sh <<EOF\n# $(date +%Y) `date`\nEOF', 0],
  ]);
});

test('rule 3: bash 3.2 pairs the bracket behind `"$$` on its way to the closing `"`, zsh closes the string at the next `"` — both ends are read', () => {
  rows([
    [`( echo "$$(: " # ";cat <<'true'\n${WRITE}\ntrue\n) # " )`, 2], //        A6b: zsh
    [`echo "$$(" ; ${WRITE} ; echo ")"`, 2], //                                 zsh
    [`echo "$\${" ; ${WRITE} ; echo "}"`, 2], //                                zsh
    [`echo "$$\\\n(" ; ${WRITE} ; echo ")"`, 2], //                             zsh
    // bash's end, the write behind a `#` that is a comment to zsh only (zsh: unmatched `"`); spelled out, as the cost names it
    [`echo "$$(" # ")\n" ; ${WRITE} ; echo "\n"`, 2], //                        bash
    [`echo "$$(x)"; ${TEXT}`, 0], //                                            a plain bracket ends the same way in both
    [`echo "$\${x}"; ${TEXT}`, 0],
  ]);
});

test('rule 3: inside "…" bash 3.2 joins `$\\` + newline + `(` into a substitution and zsh joins nothing — both readings', () => {
  rows([
    [`echo "${JOINED}echo " # "; ${WRITE}\n)" # "`, 2], //                      A7: bash
    [`echo "${JOINED}${WRITE})"`, 2], //                                        bash runs what the substitution holds
    [`echo "${JOINED}echo # " ; ${WRITE} ; echo "\n)"`, 2], //                  zsh: the string ends at the next `"`
    [`echo "${JOINED}echo # " ; git {commit,-m} x ; echo "\n)"`, 2, UNREAD], // zsh: …read as a command, braces and all
    [`echo "${JOINED}date +%Y)"; ${TEXT}`, 0], //                               nothing before the `)` moves the string's end
    [`echo "${JOINED}a "b") "; echo done`, 0],
    [`echo ${`"${JOINED}a "b") " `.repeat(400)}`, 0], //                        many such strings, no git: one reading more, not one each
    [`echo "cost 5$\\\n per unit"; ${TEXT}`, 0],
  ]);
});

test('rule 4: inside an unquoted `${…}`, `$\'…\'` is an ANSI-C span — `\\\'` does not close it and `\\x7d` is no `}`', () => {
  rows([
    [`echo \${x:-"'"$'a\\'\\x7d # '}; ${WRITE} # '}`, 2], //    A8
    [`echo \${x:-$'a\\'} # '}; ${WRITE} # '}`, 2], //           its shorter row
    [`echo \${x:-$\\\n'a\\'} # '}; ${WRITE} # '}`, 2], //       the `'` past a line continuation
    [`echo \${x:-$'a\\'b'}; ${TEXT}`, 0],
    [`echo \${x:-$'a\\x7d'}; ${TEXT}`, 0],
  ]);
});

test('rule 5: a digitless `\\x` or `\\u` stays as written in bash 3.2 and the text goes on; a NUL does not cut the text zsh\'s `eval` reads', () => {
  rows([
    [`sh -c $'echo \\x; ${WRITE}'`, 2], //                      A9: bash
    [`sh -c $'echo \\u; ${WRITE}'`, 2], //                      bash
    [`sh -c $'echo \\U; ${WRITE}'`, 2], //                      bash
    [`eval $'echo \\x; ${WRITE}'`, 2], //                       both
    [`eval $'echo \\x00; ${WRITE}'`, 2], //                     zsh
    ["sh -c $'git p\\ush origin'", 2], //                       bash: `\u` with no digit is `\u`… and the word is `push`
    ["sh -c $'echo \\x; git rebase main\\x00 --abort'", 2], //  bash: on past `\x`, and the true NUL cuts `--abort` off
    ["eval $'git tag\\x00-l v1'", 2], //                        zsh: the NUL and the rest of its word are gone — `git tag v1`
    [`echo $'echo \\x00; ${WRITE}' | sh`, 2], //                zsh: the word reaches `sh` uncut on its stdin
    [`sh -c $'sh -c $\\'echo \\\\x; ${WRITE}\\''`, 2], //       a level down
    // a second reading under a second reading is read as a command too, braces and all
    ["sh -c $'echo \\x; sh -c $\\'echo \\\\x; {git,commit} -m x\\''", 2, UNREAD], // bash
    ["sh -c $'echo \\x; echo done'", 0],
    ["sh -c $'echo \\x41'", 0],
    [`echo $'a\\x41'; ${TEXT}`, 0],
    ["eval $'gi\\x00t commit -m x'", 0], //                     the program is `gi` in both
    ["git $'comm\\xit' -m x", 0], //                            git is handed `comm\\xit` (bash) or `comm` (zsh): no subcommand of either
  ]);
});

test('rule 5: zsh reads the number of an `\\x` over the two characters behind it — blanks, a sign, digits — so a newline, a `-` or a digit behind a blank is the escape\'s', () => {
  rows([
    [`eval $'echo \\x\n# note; ${WRITE}'`, 2], //       zsh: a newline is a blank to it, and the `#` is glued to the NUL
    ["eval $'echo # \\x agit commit -m x'", 2], //      zsh: `\x a` is a newline, which ends the comment
    ["eval $'git\\x - commit -m x'", 2], //             zsh: the blank and the sign are the NUL's, and the program is git
    [`eval $'echo \\x   # note; ${WRITE}'`, 0], //      a third blank stays, and the `#` behind it is a comment
    [`eval $'echo \\x- # note; ${WRITE}'`, 0], //       no blank is taken behind the sign
    [`eval $'echo \\x 4 # note; ${WRITE}'`, 0], //      the character 4, then a comment
  ]);
});

test('rule 5: behind a NUL, a character a backslash escapes ends no word and opens no quote', () => {
  rows([
    [`eval $'echo \\x00\\\\" " #"; ${WRITE}'`, 2], //           zsh: `\"` is the NUL's word, `" #"` a string, then the commit
    ["eval $'echo \\x00\\\\\\' \\' #\\'; git stash'", 2], //    zsh: the same with `\'`
    [`eval $'echo \\x00\\\\ # c; ${WRITE}'`, 2], //             zsh: an escaped blank ends no word, and the `#` is glued to it
    [`eval $'echo \\'a\\x00\\\\\\' ; ${WRITE}'`, 2], //         zsh: inside '…' the backslash escapes nothing and the `'` closes
    ["eval $'git tag\\x00\\\\-l v1'", 2], //                    zsh: `\-l` goes with the NUL's word — `git tag v1`
    [`eval $'echo \\x00" " #"; ${WRITE}'`, 0], //               an unescaped `"` opens the string, and `#"; …` is a comment
    [`eval $'echo \\x00\\\\\\\\" " #"; ${WRITE}'`, 0], //       an escaped backslash, then that same `"`
  ]);
});

test('rule 5, its accepted cost: `sh -c $\'echo \\x00; git commit -m x\'` runs the commit in neither shell and is refused — the guard does not know that `sh` is a program', () => {
  // `sh() { eval "$2"; }` before it makes the same word a text zsh reads on, and zsh commits (run 2026-12-16).
  rows([
    [`sh -c $'echo \\x00; ${WRITE}'`, 2],
    [`sh -c $'echo \\0; ${WRITE}'`, 2],
    [`sh() { eval "$2"; }; sh -c $'echo \\x00; ${WRITE}'`, 2], // zsh
    ["sh -c $'echo \\x00; echo done'", 0],
  ]);
});

test('the second readings of one command share an allowance: past it the command is refused whole, in bounded time', () => {
  // Four levels, each ending in a digitless escape inside a word: three full-length readings a level, 81 of the text.
  // Measured 2026-12-16 on 195 KB: 0.23 s with the allowance, 2.8 s reading every one, 0.17 s for the control, which
  // holds no such escape. The bound is relative to that control on the machine the test runs on.
  const path = guard();
  const small = fire(path, nested(4, 'echo abc; '.repeat(100), '; echo a\\xgb c'));
  assert.equal(small.status, 0, small.stderr);
  assert.equal((small.stderr || '').trim(), '');
  const control = fire(path, nested(4, 'echo abc; '.repeat(20000), '; echo axgb c'));
  assert.equal(control.status, 0, control.stderr);
  const large = fire(path, nested(4, 'echo abc; '.repeat(20000), '; echo a\\xgb c'));
  assert.equal(large.status, 2, large.stderr);
  assert.equal((large.stderr || '').trim(), TOO_DEEP);
  assert.ok(large.ms < 6 * control.ms, `${large.ms.toFixed(0)} ms against the control's ${control.ms.toFixed(0)} ms`);
});
