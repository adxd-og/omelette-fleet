/**
 * omelette-fleet :: test/tester-guard-pass-2-t1c.test.mjs
 * 1.17.0, T1c of the guard's second pass, the tester's rows: three forms the coder's file and the spec's rulings
 * leave open. The rendered guard is fired as Claude Code fires it (a child process, the event on stdin, exit 2
 * refuses). Each defect row ran in bash 3.2.57 or zsh 5.9 on 2026-12-17 through a fake `git` that records its
 * arguments one by one: the shell named in its comment ran the history write the guard passes, and the guard's
 * answer is the row's second element. The rows are left failing while the guard passes them: arbitration is the
 * orchestrator's. No test runs a real shell.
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t1c-tester-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';

const CONFIG = 'omelette-coder never writes git config (a git config write, or an alias or include set with -c or --config-env); report instead';
const TREE = 'omelette-coder never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead';

/** Each row `[command, code, sentence]`: 2 is refused with the role's sentence (or the one the row names), 0 passes in silence. */
function rows(list) {
  const path = guard();
  for (const [command, code, sentence = REFUSAL] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? sentence : '', JSON.stringify(command));
  }
}

test('T1c, zsh: `\\M` makes a byte past 0x7f whatever sits next to it, so a `\\M-\\C-j` is no newline and the comment goes on — a control, in either order', () => {
  rows([
    ["eval $'echo # \\M-\\C-jgit commit -m x'", 0], //   neither shell commits: bash keeps `\\M-\\C-j`, zsh makes the byte 0x8a
    ["eval $'echo # \\C-\\M-jgit commit -m x'", 0], //   the other order
    ["eval $'echo # \\M-jgit commit -m x'", 0], //       a lone `\\M-j`
    ["eval $'echo # \\M\\Cjgit commit -m x'", 0], //     no dashes
    ["eval $'echo \\M-\\C-j; git commit -m x'", 2], //   the same escape before a `;`: the commit is on the line either way
  ]);
});

test('T1c: a word of git written with a control escape or a NUL is read for the other classes too — its `config` and `checkout` are the same words to the shell that cuts them', () => {
  rows([
    ["git $'config\\c@x' a.b c", 2, CONFIG], //        bash: git is handed `config`
    ["git $'config\\C@x' a.b c", 2, CONFIG], //        zsh
    ["git config$'\\0'zz a.b c", 2, CONFIG], //        zsh
    ["git $'checkout\\c@x' .", 2, TREE], //            bash
    ["git $'checkout\\0'x .", 2, TREE], //             zsh
    ["git $'clean\\c@x' -f", 2, TREE], //              bash
    ["git $'restore\\c@x' f", 2, TREE], //             bash
  ]);
});
