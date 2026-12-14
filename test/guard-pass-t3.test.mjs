/**
 * omelette-fleet :: test/guard-pass-t3.test.mjs
 * 1.16.0, names, blanks, globs (the guard pass, T3), T9's guard riders and the forms routed to T3 (D7, a glued `(`,
 * `--` behind a wrapper, zsh's precommand words, `repeat N` and `always {`). The rendered guard is fired as Claude
 * Code fires it — a child process, the event on stdin, exit 2 refuses — and every refused command stands beside a
 * control that passes. Each refused command ran its write in bash 3.2.57 or zsh 5.9 (as noted) on 2026-12-14, with a
 * fake `git` first on PATH that only logs its argv, save the rows marked as accepted over-refusals; each control ran
 * nothing or printed a text. bsdtar hands its compress program a PATH of its own, so the tar row ran `echo RAN`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

/** The guard exactly as `rules --hooks` writes it, in a throwaway directory. */
function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t3-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, pushes, stashes, tags, branches or opens worktrees; report instead';
const TREE = 'omelette-coder never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead';
const WRITE = 'git commit -m x';
/** eval of escaped backquotes: only eval's joined words hold the substitution that commits. */
const EVAL = 'eval \\`git commit -m x\\`';
const EVAL_ECHO = 'eval \\`echo echo hi\\`';
/** Three characters `\s` matches that no shell takes for a blank: a no-break space and the line and paragraph separators. */
const NBSP = String.fromCharCode(0xa0);
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

const fire = (path, event) => spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
const bash = (command, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', ...(agent ? { agent_type: agent } : {}), tool_input: { command } });

/**
 * Each row `[command, said]`: `said` is the sentence omelette-coder is refused with, or '' where the command passes;
 * a row that passes for the coder passes for the main thread too.
 */
function said(list) {
  const path = guard();
  for (const [command, sentence] of list) {
    const r = fire(path, bash(command, 'omelette-coder'));
    assert.equal(r.signal, null, `the guard hung: ${JSON.stringify(command)}`);
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), sentence, JSON.stringify(command));
    if (sentence) continue;
    const main = fire(path, bash(command));
    assert.equal(main.status, 0, `main thread: ${JSON.stringify(command)} → ${main.status} ${main.stderr}`);
    assert.equal((main.stderr || '').trim(), '', JSON.stringify(command));
  }
}

test('controls: the over-refusal budget passes as the main thread and as omelette-coder', () => {
  said([
    ['echo "it\'s $(date)"', ''],
    ['git log --format="%h %s" | head', ''],
    ['git switch main', ''],
    ["git branch --list 'feat/*'", ''],
    ['tar -czf a.tgz src', ''],
    ['tar -xzf a.tgz', ''],
    ['echo a # git commit', ''],
    ['x[1]=y', ''],
    [`cat <<'EOF'\n${WRITE}\nEOF`, ''],
  ]);
  // A branch it creates is refused to the coder by the history rule, as before; the main thread runs it.
  said([['git switch -c feat/x', REFUSAL]]);
  const main = fire(guard(), bash('git switch -c feat/x'));
  assert.equal(main.status, 0, main.stderr);
});

test('rule 1: `tar` and `cpio` left the set that runs nothing — a heredoc handed to either is read as commands', () => {
  said([
    // bsdtar hands the body to `sh` (both shells: RAN)
    [`tar --use-compress-program=sh -xf - <<'EOF'\n${WRITE}\nEOF`, REFUSAL],
    // `cpio -i` ran nothing of its body: an accepted over-refusal, the operator's ruling (no list of exec options)
    [`cpio -i <<'EOF'\n${WRITE}\nEOF`, REFUSAL],
    [`tar -xf - <<'EOF'\nhello\nEOF`, ''],
    [`cpio -i <<'EOF'\nhello\nEOF`, ''],
  ]);
});

test('rule 2: git is git by any case, by name, by path, past a wrapper and in a re-read word; its subcommand is compared as written', () => {
  said([
    ['GIT commit -m x', REFUSAL], //                  both shells run git: the volume is case-insensitive
    ['Git commit -m x', REFUSAL],
    ['/usr/bin/GIT commit -m x', REFUSAL],
    ['command GIT commit -m x', REFUSAL],
    ["sh -c 'gIt commit -m x'", REFUSAL],
    // five substitutions down, past the depth the guard reads: a span that names git is refused, in any case
    ['echo $(echo $(echo $(echo $(echo $(GIT commit -m x)))))', REFUSAL],
    ['echo $(echo $(echo $(echo $(echo $(echo hi)))))', ''],
    ['git COMMIT -m x', ''], //                       git: `cannot handle COMMIT as a builtin`, nothing written
    ['GIT log --oneline', ''],
    ['echo GITHUB', ''],
    // a NON_EXEC name is not folded: `CAT` fails closed (an accepted over-refusal: this volume runs cat for it)
    [`CAT <<'EOF'\n${WRITE}\nEOF`, REFUSAL],
  ]);
});

test('rule 3: blanks are space and tab — every other character `\\s` matches is a character of the word, and a `#` behind one opens no comment', () => {
  said([
    // both shells: `x<c>#y` is one word, and the commit runs
    [`echo x${NBSP}#y; ${WRITE}`, REFUSAL],
    [`echo x\r#y; ${WRITE}`, REFUSAL], //             the form that decided it: a `\r` separates nothing
    [`echo x\f#y; ${WRITE}`, REFUSAL],
    [`echo x\v#y; ${WRITE}`, REFUSAL],
    [`echo x${LS}#y; ${WRITE}`, REFUSAL],
    [`echo x${PS}#y; ${WRITE}`, REFUSAL],
    ['echo a\t# git commit', ''], //                  a tab is a blank
    // A comment runs to the newline, a `\r` in it and all; a word a `\r` leads is one word (both: not found)
    [`echo a # x\r ${WRITE}`, ''],
    [`echo hi;\r${WRITE}`, ''],
    [`true\r${WRITE}`, ''],
    [`echo hi\r;${WRITE}`, REFUSAL], //               a `;` still separates
  ]);
});

test('rule 4: a subscripted array assignment is read as `name=(…)` is — a `#` glued to its `)` opens no comment in bash', () => {
  said([
    [`a[1]=(x)#x; ${WRITE}`, REFUSAL], //             bash runs the commit, zsh reads a comment
    [`a[1]+=(x)#x; ${WRITE}`, REFUSAL],
    [`a[1]=(x) # ${WRITE}`, ''], //                   a `#` behind a blank is a comment to both
    ['a[1]=(x y); echo ok', ''],
  ]);
});

test('rule 5: an unquoted glob among `git switch`\'s words before `--` is refused, as checkout and restore refuse one', () => {
  said([
    ['git switch *', TREE], //                        both shells: a file named `-f` makes it `git switch -f main`
    ['git switch main *', TREE], //                   …and one named `--discard-changes` a discarding switch
    // the guard reads no file names: any glob is refused, these two that no option name matches as well
    ['git switch m?in', TREE],
    ['git switch [m]ain', TREE],
    ["git switch 'feat/*'", ''], //                   quoted: git's own word, no file name
    ['git switch feat/x', ''],
    ['git switch main -- *', ''],
  ]);
});

test('T9: a nested quote of the other kind is part of the word — `--exec \'echo --abort\'` is a rebase that runs a command', () => {
  said([
    [`sh -c "git rebase --exec 'echo --abort' main"`, REFUSAL],
    [`sh -c "git rebase --abort"`, ''],
  ]);
});

test('T9: the git rule answers Bash alone — a Write event that carries a command is not read as one', () => {
  const path = guard();
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Write', agent_type: 'omelette-coder', tool_input: { command: WRITE } };
  const r = fire(path, event);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((r.stderr || '').trim(), '');
  said([[WRITE, REFUSAL]]);
});

test('T9: a subshell\'s parentheses come off a program word by counting from the ends — 100 000 `)` read in linear time', () => {
  // Measured on 2026-12-14: 80 ms with the count, 6.5 s with the regexp (the mutant guard-program-name-quadratic). The
  // budget is ten times the first, under a fifth of the second (docs/DECISIONS.md, 2026-11-11).
  const path = guard();
  const command = `"${')'.repeat(100000)}x" <<'EOF'\nhi\nEOF`;
  const started = Date.now();
  const r = fire(path, bash(command, 'omelette-coder'));
  const ms = Date.now() - started;
  assert.equal(r.signal, null, 'the guard hung');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(ms < 800, `${ms} ms for a program word of 100 000 \`)\``);
});

test('D7: the git word, its global options and the subcommand are compared after quote removal, as the shell hands them to git', () => {
  said([
    ['g\\it commit -m x', REFUSAL], //                both shells run the commit
    ['git comm\\it -m x', REFUSAL],
    ['\\git c\\ommit -m x', REFUSAL],
    ['git -\\C . commit -m x', REFUSAL], //           both: git -C . commit -m x
    ['g\\it log --oneline', ''],
    ['git comm\\it-tree HEAD^{tree}', ''], //        `commit-tree` commits nothing
    ['grep -r g\\it src', ''],
    ['echo g\\it', ''],
  ]);
});

test('eval\'s words are joined behind a glued `(`, behind `--`, behind zsh\'s precommand words, after `repeat N` and inside `always {`', () => {
  said([
    // both shells (zsh: `builtin`; its `command` runs no builtin)
    ['(builtin eval g\\it commit -m x)', REFUSAL],
    ['(command eval g\\it commit -m x)', REFUSAL],
    [`(builtin ${EVAL})`, REFUSAL],
    [`(command ${EVAL})`, REFUSAL],
    // bash 3.2 (`command --`, `builtin --`), zsh (`exec --`)
    ['command -- eval g\\it commit -m x', REFUSAL],
    ['builtin -- eval g\\it commit -m x', REFUSAL],
    [`command -- ${EVAL}`, REFUSAL],
    [`builtin -- ${EVAL}`, REFUSAL],
    [`true; exec -- ${EVAL}`, REFUSAL],
    // zsh's precommand modifiers
    [`noglob ${EVAL}`, REFUSAL],
    [`nocorrect ${EVAL}`, REFUSAL],
    [`x=1 noglob ${EVAL}`, REFUSAL],
    [`time nocorrect ${EVAL}`, REFUSAL],
    [`! nocorrect ${EVAL}`, REFUSAL],
    [`x=1 - ${EVAL}`, REFUSAL],
    // zsh: `repeat N` and `always {` open a command position, and so does a `{` behind a function's names
    [`repeat 1 ${EVAL}`, REFUSAL],
    [`repeat 1 do ${EVAL}; done`, REFUSAL],
    [`repeat 1 { ${EVAL} }`, REFUSAL],
    [`{ true } always { ${EVAL} }`, REFUSAL],
    [`function f g { ${EVAL}; }; g`, REFUSAL],
    // the same words around an eval that runs nothing
    [`(builtin ${EVAL_ECHO})`, ''],
    [`command -- ${EVAL_ECHO}`, ''],
    [`noglob ${EVAL_ECHO}`, ''],
    [`repeat 1 ${EVAL_ECHO}`, ''],
    [`{ true } always { ${EVAL_ECHO} }`, ''],
    ['command -- ls', ''],
    ['noglob ls *.md', ''],
    ['echo repeat 1 eval x', ''],
  ]);
});

test('fix round 1, rule 4: the subscripted form is read in any word — behind eval, past an escaped `]` or a quoted subscript', () => {
  said([
    // bash 3.2 commits (eval, like a declaration builtin, reads `a[1]=(x)` as one word); zsh reads a comment or a glob
    [`eval a[1]=(x)#x; ${WRITE}`, REFUSAL],
    [`declare a[1\\]=(x)#x; ${WRITE}`, REFUSAL], //   bash 3.2 ends the subscript at an escaped `]`
    [`declare a["1"]=(x)#x; ${WRITE}`, REFUSAL],
    [`declare a[1]=x]=(y)#z; ${WRITE}`, REFUSAL], //  both shells commit
  ]);
});

test('fix round 1, F2: exec\'s options are stepped over as both shells read them — glued, clustered, `-a` taking `--`', () => {
  said([
    // zsh 5.9 commits; bash 3.2 finds no program `eval`
    [`exec -ax ${EVAL}`, REFUSAL],
    [`exec -cla x ${EVAL}`, REFUSAL],
    [`exec -al ${EVAL}`, REFUSAL], //                 `-a` takes the rest of its cluster: the name is `l`
    [`exec -a -- ${EVAL}`, REFUSAL], //               …or the next word, `--` included
    [`exec -c - ${EVAL}`, REFUSAL], //                zsh's `-` behind exec's options
    // any other letter is a usage error in both shells, which run nothing
    [`exec -x ${EVAL}`, ''],
  ]);
});

test('fix round 1, F3: every word that decides a refusal is read with its escapes off, as the program receives it', () => {
  // The sentence of a subcommand the guard leaves unread — xargs hands it one, or a brace expansion makes an option.
  const UNREAD = `${REFUSAL} — a command substitution where git or its subcommand goes is not read`;
  said([
    // both shells hand the word on unescaped, the program as git reads it
    ['git rebase --ex\\ec --abort main', REFUSAL], // `--exec --abort main`: a rebase whose command is `--abort`
    ['git branch --sor\\t -l x', REFUSAL], //         `--sort -l x`: creates `x`
    ['git {\\-C,.} commit -m x', UNREAD], //          `git -C . commit -m x`, as `{-C,.}` is read
    ['echo v1 | xarg\\s git tag', REFUSAL],
    ['echo commit | xargs -I {} git \\{\\} -m x', UNREAD],
    // sudo receives `-u` (not run here); GNU xargs `--replace` (BSD xargs refuses the option)
    ['echo commit -m x | xargs sudo \\-u x git', UNREAD],
    ['echo commit | xargs -\\-replace git {} -m x', UNREAD],
    // zsh 5.9 commits: a precommand word or an option of exec escaped is the same word
    [`ex\\ec ${EVAL}`, REFUSAL],
    [`exec -\\c ${EVAL}`, REFUSAL],
    ['git rebase --abort', ''],
    ['git branch -\\l', ''],
    // an escaped `=` makes no assignment: both shells run a command named `x=1`, not found
    [`x\\=1 ${EVAL}`, ''],
  ]);
});

test('fix round 1, F3: a curated path written with an escape is the path the shell opens', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t3-curated-'));
  mkdirSync(join(dir, '.omelette'));
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  const path = guard();
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of ['echo x > .omelette/backlo\\g.md', 'r\\m .omelette/backlog.md', 'rm .omelette/backlo\\g.md']) {
      const r = spawnSync(process.execPath, [path], { input: JSON.stringify({ ...bash(command, agent), cwd: dir }), encoding: 'utf8', cwd: dir, timeout: 20000 });
      assert.equal(r.status, 2, `${agent ?? 'main'}: ${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
      assert.match(r.stderr, /is appended to, never rewritten/, JSON.stringify(command));
    }
    const read = spawnSync(process.execPath, [path], { input: JSON.stringify({ ...bash('cat .omelette/backlo\\g.md', agent), cwd: dir }), encoding: 'utf8', cwd: dir, timeout: 20000 });
    assert.equal(read.status, 0, read.stderr);
  }
});

test('fix round 1 controls: the words beside F1–F3 pass as the main thread and as omelette-coder', () => {
  said([
    ["git log --grep='\\-\\-hard'", ''],
    ['echo a\\[1\\]=x', ''],
    ['declare -a arr', ''],
    ['local x=1', ''],
    ['export PATH=/x:$PATH', ''],
    ['exec node server.js', ''],
    ['exec -a name node x.js', ''],
  ]);
});
