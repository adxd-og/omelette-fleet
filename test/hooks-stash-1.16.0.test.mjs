/**
 * omelette-fleet :: test/hooks-stash-1.16.0.test.mjs
 * 1.16.0 T8.1 (spec .omelette/specs/2026-12-13-guard-pass-design.md): `git stash list` and `git stash show` read;
 * every other form of `git stash` writes (class HISTORY), and `xargs git stash` stays refused. The rows share one
 * process per list (fixtures/guard-batch.mjs); the first command starts a guard of its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const REFUSAL = (agent) => `${agent} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;

test('git stash: `list` or `show` as the first word reads; anything else there, and xargs, writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-stash116-'));
  const guard = join(dir, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.omelette'), { recursive: true });
  const eventOf = (command, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: agent, cwd: proj, tool_input: { command } });
  const run = (commands, agent) => guardBatch(guard, commands.map((command) => eventOf(command, agent)), { cwd: proj }).map((r, i) => [commands[i], r]);
  for (const agent of ['omelette-coder', 'omelette-reviewer']) {
    const list = spawnSync(process.execPath, [guard], { input: JSON.stringify(eventOf('git stash list', agent)), encoding: 'utf8', cwd: proj, timeout: 20000 });
    assert.deepEqual([list.signal, list.status, list.stderr], [null, 0, ''], `git stash list (${agent}) reads`);
    for (const [command, r] of run([
      'git stash show',
      'git stash show -p stash@{0}',
      'git stash list | wc -l',
      '(git stash list)',
      'git -C . stash list',
      'git stash list --date=relative',
      'git stash list --stat',
      // No file is written (git 2.38.1 and 2.54): no abbreviation, another option, past the `--` that stops options.
      'git stash list --out=f',
      'git stash list --output-indicator-new=x',
      'git stash list -- -- --output=f',
      'git stash show stash@{0} -- --output=f',
      'git stash show --output stash@{0}',
    ], agent)) {
      assert.equal(r.status, 0, `${command} (${agent}) reads: ${r.stderr}`);
      assert.equal(r.stderr, '', command);
    }
    for (const [command, r] of run([
      'git stash',
      'git stash push -m x',
      'git stash save x',
      'git stash pop',
      'git stash apply',
      'git stash drop',
      'git stash clear',
      'git stash branch x',
      'git stash create',
      'git stash store x',
      'git stash -p',
      'git stash --keep-index',
      'git stash -- list', // git 2.38.1 and 2.54: a push of the path `list`
      'git stash $X',
      'git stash $(echo list)',
      'git stash "list"',
      'git stash l?st',
      'git stash {list,drop}',
      'git stash list; git stash pop',
      // git's --output writes its file (git 2.38.1 and 2.54).
      'git stash list --output=f',
      'git stash list --output f',
      'git stash list "--output=f"',
      'git stash list -- --output=f', //                the first `--` is list's own: log still reads the option
      'git stash list --output', //                     its file is `refs/stash`, relative to the cwd
      'git stash list --end-of-options --output=f', //  2.38.1 writes, 2.54 does not
      'git stash show --output=f',
      'git stash show stash@{0} --output=f',
      'git stash show --output --stat', //              writes a file named `--stat`
      'git stash show --output stash@{0} --stat',
      'xargs git stash',
      'xargs git stash list',
    ], agent)) {
      assert.equal(r.status, 2, `${command} (${agent}) writes: ${r.stderr}`);
      assert.equal(r.stderr.trim(), REFUSAL(agent), command);
    }
  }
});
