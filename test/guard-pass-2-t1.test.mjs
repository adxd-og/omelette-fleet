/**
 * omelette-fleet :: test/guard-pass-2-t1.test.mjs
 * 1.17.0, where a text ends, six forms (the guard's second pass, T1). The rendered
 * guard is fired as Claude Code fires it — a child process, the event on stdin,
 * exit 2 refuses — and every refused command stands beside a control that
 * passes. A refused command ran its commit through a fake `git` in bash 3.2 or
 * in zsh 5.9 on 2026-12-16, the shell named in its comment (none: both), unless
 * the comment says it is the rule's accepted cost; a control ran in both and
 * neither reached git, except the two whose comment names the read-only git
 * they run. T1c's rows — the control escapes `\cX`, `\C-x`, `\M-x`, and what
 * stands behind zsh's NUL — ran the same way on 2026-12-17, and so did T1d's:
 * a decoded word glued to what closes a subshell or a group, and a pipe an
 * expansion makes. So did the release fix's (A): a plain word glued to such a
 * closer, and a flag an empty expansion leaves; a control there that reaches git
 * names the read-only git it runs.
 * The events of a table share one process (fixtures/guard-batch.mjs); every other row starts a guard of its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

/** The guard exactly as `rules --hooks` writes it, in a throwaway directory. */
function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t1-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
/** The sentence for a git word or subcommand the guard does not read: a brace expansion's, a substitution's. */
const UNREAD = `${REFUSAL} — a command substitution where git, its subcommand or a deciding argument goes is not read`;
/** The unread sentence with one name for whatever it says was not read (1.19.0): what it names is guard-debt.test.mjs's to pin. */
const unnamed = (err) => err.replace(/ — (?:a variable|a glob|a brace expansion|a word|what xargs hands over) where git,/, ' — a command substitution where git,');
const TOO_DEEP ='omelette-coder: command too deep to read (over 1 MiB of bracket scanning) — split it, or write the file with Write';
const TREE = 'omelette-coder never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead';
const CONFIG = 'omelette-coder never writes git config (a git config write, or an alias or include set with -c or --config-env); report instead';
const WRITE = 'git commit -m x';
/** A heredoc whose body no shell runs: the text after a command the guard must still end where the shells end it. */
const TEXT = `cat <<'EOF'\n${WRITE}\nEOF`;
/** `$`, a line continuation, `(`. */
const JOINED = '$\\\n(';

const eventOf = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } });

/** The guard's answer to one Bash command of `omelette-coder`, from a process of its own, with the time it took. */
function fire(path, command) {
  const started = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(eventOf(command)), encoding: 'utf8', timeout: 20000 });
  r.ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}

/** Each row `[command, code, sentence]`: 2 is refused with the role's sentence (or the one the row names), 0 passes in silence. */
function rows(list) {
  const answers = guardBatch(guard(), list.map(([command]) => eventOf(command)));
  for (const [i, [command, code, sentence = REFUSAL]] of list.entries()) {
    const r = answers[i];
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal(unnamed(r.stderr.trim()), code === 2 ? sentence : '', JSON.stringify(command));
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
    // …and one zsh reads as a quoted heredoc's body, which only the unread rest refuses (fix-a-rule3-result.txt)
    [`echo "$$(" ; cat <<'E' ")"\n${WRITE}\nE`, 2], //                          bash
    [`echo "$$(x)" ; cat <<'E' ")"\n${WRITE}\nE`, 0],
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

// T1c, the control escapes: each row ran on 2026-12-17 through a fake `git` that records its arguments one by one.
test('T1c, C1: bash 3.2 makes a control character of `\\cX`, the low five bits of X — `\\cj` is the newline that ends a comment', () => {
  rows([
    ["sh -c $'echo # \\cjgit commit -m x'", 2], //                 C1: bash
    ["sh -c $'echo # \\cJgit commit -m x'", 2], //                 bash: `J` is `j` to it
    ["sh -c $'echo # \\c*git commit -m x'", 2], //                 bash: and so is `*`
    ["bash -c $'echo # \\cjgit commit -m x'", 2], //               bash
    ["eval $'echo # \\cjgit commit -m x'", 2], //                  bash
    ["echo $'echo # \\cjgit commit -m x' | sh", 2], //             bash
    ["sh -c $'sh -c $\\'echo # \\\\cjgit commit -m x\\''", 2], //   both: the inner `sh` decodes it
    ["sh -c $'echo # \\c\u0280; git commit -m x'", 2], //          bash: the first byte of U+0280 is 0xCA, a newline too
    ["sh -c $'git\\cicommit -m x'", 2], //                         bash: `\ci` is a tab, and the two words are git's
    ["sh -c $'git stash\\c@ list'", 2], //                         bash: `\c@` is a NUL and ends the string — `git stash`
    ["git $'commit\\c@x' -m x", 2], //                             bash: git is handed `commit`
    ["git $'comm\\c@x'it -m x", 2], //                             bash: the NUL ends the span, and the word goes on behind it
    ["sh -c $'echo hi \\\\cj'", 0], //                             an escaped backslash, then `cj`
    ["echo $'a\\cjb'", 0],
    ["sh -c $'echo # git commit -m x'", 0], //                     a comment to its end
    ["sh -c $'echo # \\cmgit commit -m x'", 0], //                 a carriage return ends no comment
    ["sh -c $'echo # \\cagit commit -m x'", 0], //                 nor does 0x01
    ["sh -c $'echo # x\\c'", 0], //                                a `\c` with nothing behind it
    ["git log $'--format=%h\\ci'", 0], //                          git log, with a tab (bash) or `ci` (zsh) in its format
  ]);
});

test('T1c, C1 in zsh: `\\C-x`, `\\Cx` and `\\M-x` are read behind the next character the span makes', () => {
  rows([
    ["eval $'echo # \\C-jgit commit -m x'", 2], //          zsh: a newline
    ["eval $'echo # \\Cjgit commit -m x'", 2], //           zsh: without the `-`
    ["eval $'echo # \\C-\\x6agit commit -m x'", 2], //      zsh: behind a decoded `j`
    ["eval $'echo # \\C-\\u0041jgit commit -m x'", 2], //   zsh: `\u0041` stands as `A`, and the control is the `j`'s
    ["eval $'echo \\M #; git commit -m x'", 2], //          zsh: the blank becomes a byte past 0x7f, and the `#` is glued to it
    ["sh -c $'git stash\\C@ list'", 2], //                  zsh: `\C@` is a NUL, and `sh` is handed `git stash`
    ["git $'stash\\C@zz'", 2], //                           zsh: git is handed `stash`
    ["eval $'echo # \\C-mgit commit -m x'", 0], //          a carriage return ends no comment
    ["eval $'echo \\C-j # git commit -m x'", 0], //         the newline first, then the comment
    ["git log $'--format=%h\\C-i'", 0], //                  git log, with a tab in its format (zsh)
  ]);
});

test('T1c, C2: in a text zsh reads on, its NUL ends nothing — a backquote, a `$(` and a quote behind it are live — and the word a program is handed ends there', () => {
  rows([
    ["eval $'echo \\0`git commit -m x`'", 2], //            C2: zsh
    ["eval $'echo \\0$(git commit -m x)'", 2], //           zsh
    ["eval $'echo \\0${x:-`git commit -m x`}'", 2], //      zsh
    ["eval $'echo \\0\"`git commit -m x`\"'", 2], //        zsh
    ["echo $'echo \\0`git commit -m x`' | sh", 2], //       zsh
    ["eval $'echo \\0; git \"stash\\0 list\"'", 2], //      zsh: git is handed `stash`, the string cut at its NUL
    ["sh -c $'git stash\\0'\" list\"", 2], //               zsh: `sh` is handed `git stash`, the text behind the span cut off too
    ["git commit$'\\0'zz -m x", 2], //                      zsh: git is handed `commit`
    ["git stash$'\\0'\" list\"", 2], //                     zsh: and `stash`
    ["eval $'echo \\0`date`'", 0],
    ["eval $'git tag -l\\0`true`'", 0], //                  `git tag -l` in both
  ]);
});

test('T1c, C2 through a pipe: the bash that reads what zsh wrote drops the NUL, and the two sides are one word', () => {
  rows([
    ["echo $'git sta\\0sh' | sh", 2], //                zsh
    ["sh <<<$'git comm\\0it -m x'", 2], //              zsh
    ["echo $'echo hi; git sta\\0sh' | sh", 2], //       zsh: read from the `;` before the word on
    ["echo $'git \\\\\nsta\\0sh' | sh", 2], //          zsh: a newline behind a backslash starts no command, and the line is read whole
    ["echo git $'comm\\0it' -m x | sh", 2], //          zsh: a word of `echo`
    ["eval $'echo git sta\\0sh | sh'", 2], //           zsh: the pipe among eval's words
    ["eval $'echo git sta\\0sh' | sh", 2], //           zsh: and around them
    ["eval $'echo git sta\\0sh \\x7c sh'", 2], //        zsh: the pipe is the span's own `\x7c`
    ["eval $'echo g\\0it' commit -m x \\| sh", 2], //    zsh: eval's words joined, then the two sides of the NUL
    ["eval $'echo g\\0it' commit -m x", 0], //          the same words and no pipe: `echo` writes to no reader
    ["git $'sta\\0sh'", 0], //                          git is handed `sta` in both
    ["echo git $'sta\\0sh'", 0], //                     no pipe, no reader
    ["eval $'git sta\\0sh'", 0], //                     `git sta` in both
    ["echo $'git log\\0x --oneline' | sh", 0], //       `git logx --oneline` (zsh), `git log` (bash)
  ]);
});

test('T1c, its accepted cost: a word is read as each reader would read it, so two commands that commit in neither shell are refused', () => {
  rows([
    ["sh -c $'echo \\0`git commit -m x`'", 2], //       `sh` is handed `echo `: the guard does not know that `sh` is a program
    ["eval $'echo \\0\\'`git commit -m x`\\''", 2], //  the backquotes stand in '…', and a quoted word is read as a line of its own
    ["echo $'git sta\\0sh'", 0], //                     nothing reads what this `echo` writes (text since 1.19.0)
  ]);
});

// T1d: each row ran on 2026-12-17 through the same fake `git`; the shell a comment names is the one that ran the write.
test('T1d, N3: the `)` and `}` that close a subshell or a group behind a decoded word are no part of it — for a history, a tree and a config write alike', () => {
  rows([
    ["(git reset $'--har\\c@x'd)", 2], //                          N3: bash hands git `--hard`
    ["(git checkout origin/main $'--trac\\c@x'k)", 2], //          N3: bash, `--track`
    ["( (git reset $'--har\\c@x'd))", 2], //                       bash: two of them
    ["(git reset $'--har\\c@x'\"d\")", 2], //                      bash: behind a quoted end
    ["(git reset --hard$'\\c@(')", 2], //                          bash: the `(` is the span's own, behind its NUL
    ["sh -c \"(git reset \\$'--har\\\\c@x'd)\"", 2], //            both: the inner `sh` is a bash
    ["(echo git reset $'--har\\0d') | sh", 2], //                  zsh: the bash on the pipe drops the NUL
    ["{ echo git reset $'--har\\0d'} | sh", 2], //                 zsh closes the group at a `}` glued to the word
    ["{ (git reset $'--har\\c@x'd)}", 2], //                       bash closes it at a `}` behind the `)`
    ["(git checkout main $'--forc\\c@x'e)", 2, TREE], //           bash
    ["(git restore --staged f $'--worktre\\c@x'e)", 2, TREE], //   bash
    ["(git config $'--edi\\c@x't)", 2, CONFIG], //                 bash
    ["(git log $'--onelin\\c@x'e)", 0], //                         `git log --oneline` in bash
    ["(git reset $'--sof\\c@x't)", 0], //                          `git reset --soft` in bash
    ["(echo $'a\\c@x'b)", 0],
    ["{ git reset $'--har\\c@x'd}", 0], //                         bash closes no group at a `}` glued to the word, and runs nothing
    ["git checkout $'ma\\0in'\\}| cat", 0], //                     an escaped `}` is the word's: `git checkout ma}` (bash), `ma` (zsh)
    ["{ echo git log $'--onelin\\0e'} | sh", 0], //                `git log --oneline` on the pipe (zsh)
  ]);
});

test('T1d, N3: what else ends a word inside a construct — `;`, `|`, `&`, a redirection, the `)` of `$(…)`, a backquote, the `;` before a `}` — ends the decoded one', () => {
  rows([ // bash hands git `--hard` in each
    ["git reset $'--har\\c@x'd; echo", 2],
    ["git reset $'--har\\c@x'd|cat", 2],
    ["git reset $'--har\\c@x'd&", 2],
    ["git reset $'--har\\c@x'd>/dev/null", 2],
    ["echo $(git reset $'--har\\c@x'd)", 2],
    ["echo `git reset $'--har\\c@x'd`", 2],
    ["{ git reset $'--har\\c@x'd; }", 2],
  ]);
});

test('T1d, N3, its accepted cost: the word is still read with its `)` in it, the word no shell makes, so what that reading refused stays refused', () => {
  rows([
    ["(git clean -f $'--dr\\0y-run') | cat", 2, TREE], //   git is handed `--dr` in both
    ["(git clean -f $'--dry-run') | cat", 0], //            `git clean -f --dry-run` in both
  ]);
});

// The release's fix dispatch: each row ran on 2026-12-17 through the same fake `git` (fix-a-result.txt,
// fix-a-controls-result.txt); the shell a comment names is the one that ran the write.
test('release fix A1–A3: what closes a subshell ends the word behind it — an fd number, a reserved word or a `}` glued to the `)` starts a word of its own', () => {
  rows([
    ['(git reset --hard)2>/dev/null', 2],
    ['(git reset --hard)2>&1', 2],
    ['(git reset --hard)1>/dev/null', 2],
    ['if true; then (git reset --hard)fi', 2],
    ['if (git stash)then :; fi', 2],
    ['for i in 1; do (git reset --hard)done', 2],
    ['case x in x) (git reset --hard)esac', 2],
    ['{ (git reset --hard)}', 2],
    ['(git log)2>/dev/null', 0], //               `git log`
    ['if true; then (git status)fi', 0], //       `git status`
    ['(git stash list)2>&1', 0], //               `git stash list`
    ['git checkout $(echo ma)in', 0], //          the `)` of a substitution ends no word: `git checkout main`
    ['git checkout +(main)x', 0], //              nor does a glued group's: a pattern neither shell runs git for
  ]);
});

test('release fix A4–A5: zsh closes a group at a `}` glued to the word, and what closes the command is no word xargs hands git', () => {
  rows([
    ['{ git reset --hard}', 2], //                                             zsh
    ['( echo commit -m x | xargs git )', 2, UNREAD],
    ['(echo commit -m x|xargs git)', 2, UNREAD],
    ['if true; then (echo commit -m x | xargs git -C .)fi', 2, UNREAD], //    `-C .` is git's, `fi` is not
    ['{ echo commit -m x | xargs git}', 2, UNREAD], //                         zsh
    ['{ echo commit -m x | xargs git }', 2, UNREAD], //                        zsh
    ['{ git log --oneline}', 0], //                                            `git log --oneline` (zsh)
    ['echo . | xargs -I{} git -C {} status', 0], //                            `git -C . status`: `{}` closes nothing
    ['( echo a | xargs echo )', 0],
  ]);
});

// Fix round 1 of the release fix: each row ran on 2026-12-17 through the same fake `git` (round1-area-result.txt), the
// `-c`, `--exec-path` and `-C }` rows through git 2.38.1 and 2.54 too (round1-r2-realgit-result.txt): each commit
// row committed in the shell its comment names.
test('fix round 1: a `)` the shell keeps in the word ends nothing, and a word behind a closing `)` — a redirection\'s included — is none of git\'s', () => {
  rows([
    ['git -c a.b=x\\) commit -m x', 2], //                                                     both: git is handed `a.b=x)`
    ['git -ca.b=x\\) commit -m x', 2], //                                                      both
    ['git --exec-path=x\\) commit -m x', 2], //                                                both
    ['(git -c a.b=x\\) commit -m x)', 2], //                                                   both
    ['if true; then (echo commit -m x | xargs git -C "$(pwd)")fi', 2, UNREAD], //             both
    ['if true; then (echo commit -m x | xargs git -C "$(pwd)") fi', 2, UNREAD], //            both
    ['if true; then (echo commit -m x | xargs git 2>&1)fi', 2, UNREAD], //                    both
    ['if true; then (echo commit -m x | xargs git -C . 2>/dev/null)fi', 2, UNREAD], //        both
    ['for i in 1; do (echo commit -m x | xargs git 2>&1)done', 2, UNREAD], //                 both
    ['echo commit -m x | (xargs git)', 2, UNREAD], //                                          both
    ['echo commit -m x | (xargs -n9 git -C .)', 2, UNREAD], //                                 both
    ['echo commit -m x | ( (xargs git))', 2, UNREAD], //                                       both
    ['git -c a.b=x\\) log -1', 0], //                                                          `git log`
    ['(git reset --hard\\))', 0], //                                                           git is handed `--hard)`
    ['(git reset --soft$(true))', 0],
    ['echo commit | (xargs echo)', 0],
  ]);
});

test('fix round 1: a `}` is the word\'s own to bash, and closes the command in zsh — git\'s words are read both ways', () => {
  rows([
    ['git -c a.b=x} commit -m x', 2], //                                bash: git is handed `a.b=x}`
    ['git -c a.b=} commit -m x', 2], //                                 bash
    ['{ git -c a.b=x} commit -m x; }', 2], //                           bash
    ['{ mkdir \\}; git -C } commit -m x; }', 2], //                     bash: a directory `}`, its repository above it
    ['{ echo commit -m x | xargs git --no-pager}', 2, UNREAD], //       zsh
    ['{ echo commit -m x | xargs git -C . }', 2, UNREAD], //            zsh
    ['{ git reset --hard${x}}', 2], //                                  zsh
    ['git -c a.b=x\\} commit -m x', 2], //                              both: an escaped `}` closes nothing
    ['{ git -c a.b=x} log -1; }', 0], //                                `git log` (bash)
    ['{ git status; }', 0],
    ['{ echo a | xargs echo }', 0],
  ]);
});

// Fix round 2 of the release fix: each row ran on 2026-12-17 through the same fake `git` (round2-git-result.txt); a
// refused row ran its write in the shell its comment names, a control ran the read it names or nothing.
test('fix round 2: a word behind a subshell\'s `)` starts after the command ended, and a spaced `)` closes the word before it — a read stays a read', () => {
  rows([
    ['if true; then (git branch)fi', 0], //                  `git branch`, both shells
    ['{ (git tag)}', 0], //                                   `git tag`
    ['for i in 1; do (git branch)done', 0], //               `git branch`
    ['(git tag)fi', 0], //                                    a syntax error in both: nothing runs
    ['if true; then (git branch b)fi', 2], //                 both
    ['if true; then ( git commit -m x )fi', 2], //            both
    ['( echo commit -m x | xargs git )', 2, UNREAD], //       both
  ]);
});

test('fix round 2: a `(` that opens a word at argument position is zsh\'s glob group, the word\'s own — save behind a case header\'s `in`', () => {
  rows([
    ['mkdir xy; git -C (x)y commit -m x', 2], //               zsh: `git -C xy commit -m x`
    ['mkdir xy; git --git-dir (x)y reset --hard', 2], //       zsh
    ['git -C (x) commit -m x', 2], //                          neither shell runs it (zsh: no match); refused as HEAD refused it
    ['case x in (x)git commit -m x;; esac', 2], //             bash: the pattern `(x)`, then the commit
    ['echo commit -m x | case x in (x)xargs git;; esac', 2, UNREAD], // bash, then xargs commits (round3-nit-git-result.txt)
    ['mkdir xy; git -C (x)y log -1', 0], //                    zsh: `git -C xy log -1`
  ]);
});

test('fix round 2: zsh closes the group at a `}` behind a word only zsh decodes, in each reading zsh makes', () => {
  rows([
    ["{ git $'reset\\C@x' --hard}", 2], //                     zsh: `git reset --hard`
    ['{ git reset\0x --hard}', 2], //                          a NUL of the command's own: read as zsh ends the word
    ["{ git $'log\\C@x' --oneline}", 0], //                    zsh: `git log --oneline`
    ['{ git log\0x --oneline}', 0],
  ]);
});

test('release fix A6: a flag an empty expansion leaves is read as that flag', () => {
  rows([
    ['git reset --hard${x}', 2], //     `x` unset
    ['git reset --hard"$x"', 2],
    ['git reset --hard$(true)', 2],
    ['git reset ${x}--hard', 2],
    ['git reset --soft${x}', 0], //     `git reset --soft`
    ["git reset '--hard$x'", 0], //     git is handed `--hard$x`, literal
    ['git log --format=$f -1', 0],
  ]);
});

test('T1d, M1: a pipe an expansion makes is a pipe — zsh joins eval\'s words once it has expanded them, and the bash on that pipe drops the NUL', () => {
  rows([ // zsh stashes in each, or commits
    ["x=$'\\x7c'; eval $'echo git sta\\0sh' $x sh", 2], //                                 M1
    ["x=$'\\174'; eval $'echo git sta\\0sh' \"$x\" sh", 2], //                             the variable quoted
    ["p=$'\\x7c'; eval echo git $'sta\\0sh' $p sh", 2], //                                 a word of `echo` is the NUL's
    ["x=$'\\x7c'; eval $'echo g\\0it' commit -m x $x sh", 2],
    ["eval $'echo git sta\\0sh' \"$(echo $'\\x7c')\" sh", 2], //                           a command substitution's output
    ["eval $'echo git sta\\0sh' `printf '\\174'` sh", 2], //                               a backquote's
    ["touch $'\\x7c'; eval $'echo git sta\\0sh' ? sh", 2], //                              a glob over a file named `|`
    ["touch $'\\x7c'; eval $'echo git sta\\0sh' * sh", 2],
    ["touch $'\\x7c'; eval $'echo git sta\\0sh' [^a-z] sh", 2],
    ["touch $'\\x7c'; setopt extendedglob; eval $'echo git sta\\0sh' ^mark sh", 2],
    ["z() { sh; }; eval $'{ echo git sta\\0sh' {~..y} $'\\n}'", 2], //                     the brace range holds `}`, `|` and `{`
    ["hash -d p=$'\\x7c'; eval $'echo git sta\\0sh' ~p sh", 2], //                         a named directory
    ["mkdir -p $'a\\x7csh;'; cp /bin/ls $'a\\x7csh;/zzq'; path+=($'a\\x7csh;'); eval $'echo git sta\\0sh' =zzq", 2], // the path of a command
    ["zsh -c \"echo git \\$'sta\\\\0sh' `printf '\\\\174'` sh\"", 2], //                   both: in a string another shell is handed
    ["x=y; eval echo $x", 0],
    ["x=y; eval $'echo hi\\0there' $x", 0], //                                             a NUL word that spells no write
    ["x=$'\\x7c'; eval $'echo git lo\\0g' $x sh", 0], //                                   `git log` on the pipe (zsh)
    ["eval $'echo git sta\\0sh' --format=x", 0], //                                        a `=` inside a word is no path of a command
  ]);
});

test('T1d, M1, its accepted cost: a NUL word that spells a write beside an expansion is refused, whatever the expansion makes', () => {
  rows([
    ["x=y; eval $'echo git sta\\0sh' $x", 2], //   no pipe comes of `$x`, and nothing reads what `echo` writes
    ["echo git $'sta\\0sh' *.md", 2], //           no `eval`, no reader
    ["x=1; git $'sta\\0sh' $x", 2], //             git is handed `sta 1` in both
  ]);
});

test('the second readings of one command share an allowance: past it the command is refused whole, in bounded time', () => {
  // Four levels, each ending in a digitless escape inside a word: three second readings of each line, two of them the
  // line's length, where a line can have six — and a nesting with more of them a level spends the allowance sooner:
  // the same four levels ending in zsh's NUL (`\C@`) in place of `\x` are past it from 1 135 characters, against 3 375
  // here (measured 2026-12-17).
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
