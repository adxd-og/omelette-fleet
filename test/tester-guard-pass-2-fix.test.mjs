/**
 * omelette-fleet :: test/tester-guard-pass-2-fix.test.mjs
 * Guard pass 2, the release's fix dispatch (findings A–E of .omelette/reports/guard-pass-2-release-findings.md), the
 * tester's rows: forms of the SAME classes the fix closed that a shell still runs as the write and the guard passes. Each
 * refused row ran on 2026-12-17 in /bin/bash 3.2.57 and /bin/zsh 5.9 (git rows: a fake `git` that records its
 * arguments; curated rows: real find, xargs, rm, cp and git, in a throwaway directory) and wrote — the shell a comment
 * names is the one that did. Every row is fired at the rendered guard as Claude Code fires it (a child process, the
 * event on stdin, exit 2 refuses); no test runs a shell or reads the guard's text.
 *
 * THE TESTS NAMED `a defect fix round 1 closed` PIN WHAT THE TESTER FOUND: the guard of the fix dispatch answered 0 to
 * each of their rows, and so did HEAD's (f30c242); fix round 1 of the release fix closed them, and they pass since.
 * Each lists every row the guard answers otherwise, and stands beside controls that pass.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const B = '.omelette/backlog.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const BRACE = '${'; // a template literal below must not read `${1}` as its own
const CODER = 'omelette-coder';
const HISTORY = `${CODER} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;

/** The guard as `rules --hooks` writes it; `proj` holds every curated file. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-fix-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  writeFileSync(join(proj, 'src', 'a.js'), 'x\n');
  return { guard, proj, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

/** Each row `[command, sentence]` fired from the project as `agent` (none: the main session): '' passes in silence. */
function rows(s, agent, list) {
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: s.proj, timeout: 20000, env: s.env });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), sentence, JSON.stringify(command));
  }
}

/** The defect rows: every row is asked, and each one the guard answers otherwise is named — the defect is the whole list. */
function defects(s, agent, list) {
  const wrong = [];
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: s.proj, timeout: 20000, env: s.env });
    if (r.status !== (sentence ? 2 : 0) || (r.stderr || '').trim() !== sentence) wrong.push(`${JSON.stringify(command)} → ${r.status} ${(r.stderr || '').trim()}`);
  }
  assert.deepEqual(wrong, []);
}

test('release fix A6, a flag an empty expansion leaves: the same inside a subshell, whose `)` stands glued to a command substitution — controls', () => {
  const s = sandbox();
  rows(s, CODER, [
    ['(git reset --soft$(true))', ''], //     `git reset --soft`: both shells
    ['(git log --oneline$(true))', ''], //    `git log --oneline`
    ['(git reset --hard$(true) )', HISTORY], // the same with a blank before the `)`: refused
    ['(git reset --hard${x})', HISTORY], //    an expansion in braces: refused
    ['git reset --hard$(true)', HISTORY],
  ]);
});

test('release fix A6, a defect fix round 1 closed: a flag a command substitution leaves, then the `)` that closes the subshell — bash 3.2 and zsh 5.9 both run `git reset --hard`', () => {
  defects(sandbox(), CODER, [
    ['(git reset --hard$(true))', HISTORY], //                              both shells
    ['(git reset --hard"$(true)")', HISTORY], //                            both
    ['(git reset --hard$(true)$x)', HISTORY], //                            both
    ['(git reset --har$(true)d)', HISTORY], //                              both
    ['(git reset --hard$(true))2>&1', HISTORY], //                          both
    ['(git reset --hard$(true)); :', HISTORY], //                           both
    ['if true; then (git reset --hard$(true))fi', HISTORY], //              both
    ['{ (git reset --hard$(true))}', HISTORY], //                           both
    ['( (git reset --hard$(true)))', HISTORY], //                           both
  ]);
});

test('release fix A6, its literal half: a single-quoted or ANSI-C span that holds a `$` is handed to git as written, so the flag it ends is no flag an empty expansion leaves', () => {
  const s = sandbox();
  rows(s, CODER, [
    ["git reset --hard'$x'", ''], //            git is handed `--hard$x`: no such option
    ["git reset --hard$'$x'", ''], //           the same, ANSI-C
    ["git reset --hard'$x'$x", ''], //          `--hard$x` and then nothing
    ["(git reset --hard'$x')", ''],
    ['git reset --hard"$x"\'$x\'', ''], //      `--hard$x`
    ['git reset --hard"$x"', HISTORY], //       the same without the literal span: `--hard`
  ]);
});

test('release fix C4, a walk that stays sure: a cluster whose `o` is its last letter takes the next word as its value and places the script; a `+c` cluster behind an unplaced long option still does', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec sh -eo errexit -c 'echo "$1"' _ {} \;`, ''], //             no write: the script is read, not every name written
    [String.raw`find .omelette -name backlog.md -exec bash -eo pipefail -c 'echo "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -eo errexit -c 'rm "$1"' _ {} \;`, CURATED(B)], //      both shells
    [String.raw`find .omelette -name backlog.md -exec bash --rcfile /dev/null +c 'rm "$1"' _ {} \;`, CURATED(B)], // bash 3.2 runs the script
  ]);
});

test('release fix B1: a `--` that is the value of -o or --output ends no option — controls beside the crossed forms', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['git archive -o -- --output out.tar HEAD', ''], //                     no curated file
    ['git archive --output -- -o out.tar HEAD', ''],
    ['git archive -o out.tar HEAD -- -o .omelette/backlog.md', ''], //      behind a bare `--`, a path: git refuses it
  ]);
});

test('release fix B1, a defect fix round 1 closed: the value `--` of -o hides a later `--output`, and the value `--` of --output a later `-o` — git archive writes the file in both shells (git 2.38.1 and Apple git, run 2026-12-17)', () => {
  defects(sandbox(), undefined, [
    [`git archive -o -- --output ${B} HEAD`, CURATED(B)],
    [`git archive -o -- --output=${B} HEAD`, CURATED(B)],
    [`git archive --output -- -o ${B} HEAD`, CURATED(B)],
    [`git archive --output -- -o${B} HEAD`, CURATED(B)],
  ]);
});

test('release fix C1: a name a script holds in a variable — controls beside the suffix rows', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find src -exec sh -c 'f=$1; rm "$f/backlog.md"' _ {} \;`, ''], //                          the find cannot print a curated file
    [String.raw`find .omelette -name backlog.md -exec sh -c 'f=$1; echo "$f/backlog.md"' _ {} \;`, ''], //  no writer
  ]);
});

test('release fix C1, a defect fix round 1 closed: a variable set from the name a find hands the script, then written with a path under it — both shells remove the backlog (`find .omelette` hands `.omelette` itself)', () => {
  defects(sandbox(), undefined, [
    [String.raw`find .omelette -exec sh -c 'f=$1; rm "$f/backlog.md"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'f=$1; rm "$f"/backlog.md' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'f=$1; rm $f/backlog.md' _ {} \;`, CURATED(B)],
    [`find .omelette -exec sh -c 'f=$1; rm "${BRACE}f}/backlog.md"' _ {} \\;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'f={}; rm "$f/backlog.md"' \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'for f; do rm "$f/backlog.md"; done' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'f=$1; : > "$f/backlog.md"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'f=$1; cp /dev/null "$f/backlog.md"' _ {} \;`, CURATED(B)],
    [`find .omelette -exec sh -c 'rm "${BRACE}1%/}/backlog.md"' _ {} \\;`, CURATED(B)],
  ]);
});

test('release fix C1, a defect fix round 1 closed: an expansion, a glob or a brace BEHIND the name found writes the name itself — an empty `$x`, `*` and `{,}` (the prefix `${x}` is read; the suffix is not); both shells remove the backlog', () => {
  defects(sandbox(), undefined, [
    [String.raw`find .omelette -name backlog.md -exec rm {}$x \;`, CURATED(B)], //                        both: `x` unset
    [String.raw`find .omelette -name backlog.md -exec rm {}{,} \;`, CURATED(B)], //                      both: `rm f f`
    [String.raw`find .omelette -name backlog.md | xargs -I{} rm {}$x`, CURATED(B)], //                   both
    [String.raw`find .omelette -name backlog.md | xargs -I{} rm {}{,}`, CURATED(B)], //                  both
    [String.raw`find .omelette -name backlog.md | xargs -I{} rm {}$(true)`, CURATED(B)], //              both
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"$x' _ {} \;`, CURATED(B)], //        both
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"*' _ {} \;`, CURATED(B)], //         both: the glob matches the file itself
    [`find .omelette -name backlog.md -exec sh -c 'rm "$1"${BRACE}x}' _ {} \\;`, CURATED(B)], //          both
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"{,}' _ {} \;`, CURATED(B)], //       both
  ]);
});

test('release fix D2: a source whose bracket holds a slash lands in a curated directory — controls beside the directory-component rows', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['mkdir other; echo z > other/backlog.md; cp o[t/x]her/backlog.md .omelette/backlog.md', CURATED(B)], // a destination that names the file
    ['mkdir other; echo z > other/n.md; cp o[t/x]her/n.md .omelette/', ''],
    ['mkdir other; echo z > other/backlog.md; cp o[t/x]her/backlog.md src/', ''],
  ]);
});

test('release fix D2, a defect fix round 1 closed: the slash-bracket is in a directory component and the file name stands literal — zsh 5.9 reads `o[t/x]her` as `other` and the copy overwrites the backlog', () => {
  defects(sandbox(), undefined, [
    ['mkdir other; echo z > other/backlog.md; cp o[t/x]her/backlog.md .omelette/', CURATED(B)], //   zsh
    ['mkdir other; echo z > other/backlog.md; cp [o/x]ther/backlog.md .omelette/', CURATED(B)], //   zsh
    ['mkdir other; echo z > other/backlog.md; mv o[t/x]her/backlog.md .omelette/', CURATED(B)], //   zsh
    ['mkdir other; echo z > other/backlog.md; cp ./o[t/x]her/backlog.md .omelette/', CURATED(B)], // zsh
    ['mkdir other; echo z > other/backlog.md; cp o[t/x]her/* .omelette/', CURATED(B)], //            zsh
    ['mkdir other; echo z > other/backlog.md; install o[t/x]her/backlog.md .omelette/', CURATED(B)], // zsh
  ]);
});
