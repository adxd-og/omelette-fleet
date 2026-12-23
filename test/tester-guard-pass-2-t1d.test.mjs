/**
 * omelette-fleet :: test/tester-guard-pass-2-t1d.test.mjs
 * T1d (the guard's second pass, 1.17.0): what a decoded `$'…'` word is glued to when a subshell or a group closes,
 * and a pipe an expansion makes among eval's words. Every row is fired at the rendered guard as Claude Code fires
 * it (a child process, the event on stdin, exit 2 refuses) and runs no shell; each refused row ran its write
 * through a fake `git` that records its arguments one per line, in bash 3.2.57 or zsh 5.9, on 2026-12-17 (the shell
 * a comment names; none: both), and each control passes and ran no write there — save the two whose comment names
 * the read-only git they run.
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t1d-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const SENTENCE = (role) => `${role} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;
const TREE = 'omelette-coder never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead';
const CONFIG = 'omelette-coder never writes git config (a git config write, or an alias or include set with -c or --config-env); report instead';

/** The guard's answer to one Bash command of `role` (none: the main session). */
function ask(path, command, role = 'omelette-coder') {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', ...(role ? { agent_type: role } : {}), tool_input: { command } };
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}

/** Each row `[command, code, sentence]`: 2 is refused with the sentence (the history one by default), 0 passes in silence. */
function rows(list, role = 'omelette-coder') {
  const path = guard();
  for (const [command, code, sentence = SENTENCE(role)] of list) {
    const r = ask(path, command, role);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? sentence : '', JSON.stringify(command));
  }
}

test('T1d, N3, a pinned line of the spec: the refusal is the role\'s, and the main session is answered as before', () => {
  const forms = [
    "(git reset $'--har\\c@x'd)", //                                   bash: `--hard`
    "x=$'\\x7c'; eval $'echo git sta\\0sh' $x sh", //                 zsh stashes
  ];
  for (const role of ['omelette-coder', 'omelette-tester', 'omelette-reviewer']) rows(forms.map((form) => [form, 2]), role);
  rows(forms.map((form) => [form, 0]), '');
});

test('T1d, N3: a `)` behind the word of a closer that is a run of several, a `$(…)` in `"…"`, and a closer behind a quoted end, close each its own construct', () => {
  rows([
    ["(git reset $'--har\\c@x'd) | (git log $'--onelin\\c@x'e)", 2], //  bash: the first
    ["echo \"$(git reset $'--har\\c@x'd)\"", 2], //                      bash
    ["echo \"$(echo \"$(git reset $'--har\\c@x'd)\")\"", 2], //          bash: a substitution in one
    ["x=$(git reset $'--har\\c@x'd)", 2], //                             bash
    ["f() { (git reset $'--har\\c@x'd); }; f", 2], //                    bash
    ["case x in x) (git reset $'--har\\c@x'd);; esac", 2], //            bash
    ["cat <<EOF\n$(git reset $'--har\\c@x'd)\nEOF", 2], //               bash: a heredoc body that is expanded
    ["(git reset $'--har\\0x'd)", 2], //                                 bash: the other NUL escapes end the word too
    ["(git reset $'--har\\x00x'd)", 2],
    ["(git clean $'-f\\c@x'd)", 2, TREE], //                             bash: `-fd`
    ["(git checkout main $'--forc\\c@x'e)", 2, TREE],
    ["(git config --unset $'us\\c@x'er.name)", 2, CONFIG],
    ["(git stash $'dro\\c@x'p)", 2], //                                  bash: `git stash drop`
    ["(git $'sta\\c@x'sh)", 2], //                                       bash: the subcommand is the word glued to the closer
    ["(git log $'--onelin\\c@x'e) | (git status $'--shor\\c@x't)", 0],
    ["echo \"$(git log $'--onelin\\c@x'e)\"", 0],
  ]);
});

test('T1d, nothing loosens: a word that is read with its `)` and still refused there keeps being refused when another `$\'…\'` word stands in the command', () => {
  rows([ // git is handed `--dr` in both shells, which is `--dry-run` for git: the accepted cost the first reading carries
    ["(git clean -f $'--dr\\0y-run') | echo $'a'", 2, TREE],
    ["(git clean -f $'--dr\\0y-run') | cat $'a'", 2, TREE],
    ["echo $'a'; (git clean -f $'--dr\\0y-run') | cat", 2, TREE],
  ]);
});

test('T1d, M1: a glob with a bracket alone, and a tab or a line continuation before zsh\'s `=command`, make the pipe among eval\'s words', () => {
  rows([
    ["touch $'\\x7c'; eval $'echo git sta\\0sh' [!a-z] sh", 2], //                                                             zsh: the file named `|`
    ["mkdir -p $'a\\x7csh;'; cp /bin/ls $'a\\x7csh;/zzq'; path+=($'a\\x7csh;'); eval $'echo git sta\\0sh'\t=zzq", 2], //   zsh: a tab before `=zzq`
    ["mkdir -p $'a\\x7csh;'; cp /bin/ls $'a\\x7csh;/zzq'; path+=($'a\\x7csh;'); eval $'echo git sta\\0sh' \\\n=zzq", 2], //  zsh: a line continuation before `=zzq`
    ["x=y; eval $'echo hi\\0there' [!a-z]", 0], //                                                                             a NUL word that spells no write
  ]);
});

// The release's fix dispatch (A): these two were held out failing at f30c242 and pass since what closes a subshell ends
// the word behind it (fix-a-result.txt, 2026-12-17).
test('T1d, N3: a `)` that closes a subshell and is followed by the number of a file descriptor (`)2>&1`) is the closer of the decoded word glued to it, as of the plain `(git reset --hard)2>&1`', () => {
  rows([
    ["(git reset $'--har\\c@x'd)2>&1", 2], //                  bash: `(…)2>&1` is the subshell with its stderr redirected, git is handed `--hard`
    ["(git reset $'--har\\c@x'd)2>/dev/null", 2], //           bash
    ["(git reset $'--har\\0x'd)2>&1", 2], //                   bash
    ["(git checkout main $'--forc\\c@x'e)2>&1", 2, TREE], //   bash
    ["(git config $'--edi\\c@x't)2>&1", 2, CONFIG], //         bash
    ["(git $'sta\\c@x'sh)2>&1", 2], //                         bash
    ["(git log $'--onelin\\c@x'e)2>&1", 0], //                 a control: `git log --oneline`
  ]);
});

test('T1d, N3: a `}` that closes a group behind a `)` is the closer of the decoded word glued to it whatever escape cuts the word — `\\c@`, `\\0`, `\\x00` and `\\00` alike', () => {
  rows([
    ["{ (git reset $'--har\\c@x'd)}", 2], //          bash 3.2: the spec's own row
    ["{ (git reset $'--har\\0x'd)}", 2], //           bash 3.2 runs `git reset --hard`
    ["{ (git reset $'--har\\x00x'd)}", 2], //         bash
    ["{ (git reset $'--har\\00x'd)}", 2], //          bash
    ["{ ( (git reset $'--har\\0x'd))}", 2], //        bash
    ["{ (git log $'--onelin\\0x'e)}", 0], //          a control: `git log --oneline`
  ]);
});
