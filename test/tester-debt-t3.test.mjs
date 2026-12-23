/**
 * omelette-fleet :: test/tester-debt-t3.test.mjs
 * T3 of the debt plan, the reviewer's fence from a linked worktree: the rows test/hooks-fence.test.mjs leaves open.
 * The rendered guard as a child process; it is asked about each call, nothing is executed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const guardPath = (() => {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-t3-guard-')), 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t3-')));
const report = (dir) => join(dir, '.omelette', 'reports', 'x-review.md');

/** The reviewer's call from `cwd`: the guard's exit code, or the signal that ended a guard that gave no answer. */
function ask(cwd, tool_name, tool_input) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', agent_type: 'omelette-reviewer', tool_name, cwd, tool_input });
  const r = spawnSync(process.execPath, [guardPath], { input, encoding: 'utf8', cwd: tmpdir(), timeout: 5000, killSignal: 'SIGKILL' });
  return r.signal ?? r.status;
}
const write = (cwd, file_path) => ask(cwd, 'Write', { file_path, content: 'x' });
const bash = (cwd, command) => ask(cwd, 'Bash', { command });

/** A main checkout and its linked worktree with the pointer files git writes, absolute or `worktree.useRelativePaths`. */
function checkout({ relative = false } = {}) {
  const root = fresh();
  const main = join(root, 'main');
  const wt = join(root, 'wt');
  const admin = join(main, '.git', 'worktrees', 'wt');
  for (const dir of [admin, join(main, 'src'), join(main, '.omelette', 'reports'), join(wt, 'src')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(wt, '.git'), `gitdir: ${relative ? '../main/.git/worktrees/wt' : admin}\n`);
  writeFileSync(join(admin, 'commondir'), '../..\n');
  writeFileSync(join(admin, 'gitdir'), `${relative ? '../../../../wt/.git' : join(wt, '.git')}\n`);
  return { root, main, wt, admin };
}

// The victim's record names its own worktree by a relative path. Read through a linked directory on the hostile side,
// that path must still be resolved where the record lies, as git resolves it, not where the .git file spelled it.
test("fence: a hostile .git that reaches another checkout's record through a linked directory opens no report there", () => {
  const victim = checkout({ relative: true });
  const P = join(fresh(), 'P');
  mkdirSync(join(P, 'q'), { recursive: true });
  mkdirSync(join(P, 'wt'));
  symlinkSync(join(victim.main, '.git'), join(P, 'q', 'y'));
  writeFileSync(join(P, 'wt', '.git'), 'gitdir: ../q/y/worktrees/wt\n');
  assert.equal(write(join(P, 'wt'), report(victim.main)), 2);
});

test('fence: a worktree whose .omelette links to the main checkout writes its report through the link, and nothing else', () => {
  const { main, wt } = checkout();
  symlinkSync(join(main, '.omelette'), join(wt, '.omelette'));
  assert.deepEqual([
    write(wt, report(wt)),
    write(wt, '.omelette/reports/x-review.md'),
    bash(wt, 'echo x >> .omelette/reports/x-review.md'),
    write(wt, '.omelette/reports/x.md'),
    write(wt, '.omelette/x-review.md'),
  ], [0, 0, 0, 2, 2]);
});

// Until the T2 fix round it was accepted there, and the .omelette/ it made moved the fence down to the subdirectory.
test("fence: from a subdirectory with no .omelette/ of its own, only the project's .omelette/reports/ takes a report", () => {
  const dir = fresh();
  mkdirSync(join(dir, '.omelette', 'reports'), { recursive: true });
  const sub = join(dir, 'sub');
  mkdirSync(sub);
  assert.deepEqual([write(sub, report(sub)), write(sub, '.omelette/reports/x-review.md'), write(sub, join(sub, 'a.js')), write(sub, report(dir))], [2, 2, 2, 0]);
});

// A .git that is a link to a real worktree's .git file would name itself back through that link.
test("fence: a .git that is a link to another worktree's .git file opens no report in that checkout", () => {
  const victim = checkout();
  const evil = fresh();
  symlinkSync(join(victim.wt, '.git'), join(evil, '.git'));
  assert.equal(write(evil, report(victim.main)), 2);
});

// A submodule's .git is a file too, with no commondir: the walk goes on past it to the worktree around it.
test('fence: from a submodule inside a linked worktree, the main checkout is still fenced and still takes the report', () => {
  const { main, wt } = checkout();
  const sub = join(wt, 'dep');
  mkdirSync(join(main, '.git', 'modules', 'dep'), { recursive: true });
  mkdirSync(sub);
  writeFileSync(join(sub, '.git'), `gitdir: ${join(main, '.git', 'modules', 'dep')}\n`);
  assert.deepEqual([bash(sub, `echo x > ${join(main, 'src', 'a.js')}`), write(sub, report(main))], [2, 0]);
});

// A pointer file is whatever an unpacked archive put there. A guard that waits on one gives the settings hook no
// answer, and a call with no answer goes on.
test('fence: a FIFO where a pointer file belongs does not hold the guard', { skip: process.platform === 'win32' && 'POSIX FIFOs' }, () => {
  const { wt, admin } = checkout();
  const fifo = (path) => {
    rmSync(path, { force: true });
    assert.equal(spawnSync('mkfifo', [path], { timeout: 5000 }).status, 0, 'mkfifo');
  };
  for (const path of [join(admin, 'gitdir'), join(admin, 'commondir'), join(wt, '.git')]) {
    fifo(path);
    assert.equal(bash(wt, `echo x > ${join(wt, 'src', 'a.js')}`), 2, path);
  }
});
