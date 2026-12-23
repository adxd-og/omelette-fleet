/**
 * omelette-fleet :: test/tester-1.3.0-fix4.test.mjs
 *
 * Acceptance tests for Task 4 of
 * git show 376fc0a:docs/superpowers/plans/2026-09-24-1.3.0-P0-fixes.md (guard: G3, G4, G5, G7),
 * written BEFORE the fix lands, from the plan's "Behaviours to hold" (items
 * 1-6) and the plan's own verbatim command lists — not from any
 * implementation. This file never edits hooks/omelette-guard.mjs and drives
 * the guard exactly as test/hooks.test.mjs does: a real child process, the
 * PreToolUse event on stdin, the exit code and stderr as the answer, because
 * that is the hook's whole contract with Claude Code.
 *
 * Expected at the base commit (Step 4.2 of the plan): the G3, G4, G5 and G7
 * tests below are RED (the classifier reads a redirection target, a clustered
 * flag, --orphan/-t and a detached --column/--color value as harmless); the
 * git-fact test is GREEN already.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

/** The refusal names the agent it caught (hooks/omelette-guard.mjs, GUARDED_AGENTS). */
const REFUSAL = (agent) => `${agent} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;

/** The guard exactly as `rules --hooks` writes it, in a throwaway directory — as test/hooks.test.mjs's guard() does. */
function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-fix4-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return { dir, path };
}

/** One hook invocation: the event on stdin, the answer as code/stdout/stderr. */
function fire(path, input) {
  const r = spawnSync(process.execPath, [path], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8', timeout: 20000,
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const preToolUse = (over = {}) => ({
  hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder',
  tool_input: { command: 'git commit -m "x"' }, ...over,
});

const mustRefuse = (g, command) => {
  const r = fire(g.path, preToolUse({ tool_input: { command } }));
  assert.equal(r.code, 2, `${command} should be blocked: ${r.out}${r.err}`);
  assert.equal(r.err.trim(), REFUSAL('omelette-coder'), `${command}: wrong stderr`);
};
const mustPass = (g, command) => {
  const r = fire(g.path, preToolUse({ tool_input: { command } }));
  assert.equal(r.code, 0, `${command} should pass: ${r.out}${r.err}`);
  assert.equal(r.err, '', `${command}: unexpected stderr`);
};

// ---------------------------------------------------------------------------
// (1) G3 — a redirection is the shell's: its target is never a git argument.
// Behaviours to hold, item 1.
// ---------------------------------------------------------------------------
test('G3: a redirection is the shell\'s — the target is never read as a git argument', () => {
  const g = guard();
  for (const command of [
    'git rebase main > --abort',
    'git rebase main >--abort',
    'git rebase main 2> --abort',
    'git rebase main >> --abort',
    'git tag t > --list',
    'git tag t >--list',
    'git tag t 2> --list',
    'git tag t 2>> --list',
    'git tag t >| --list',
    'git tag t < --list',
    'git tag t &> --list',
    'git tag v1>out',
    'git tag v1 2>/dev/null',
    'git rebase main 2>/dev/null',
  ]) mustRefuse(g, command);
  for (const command of [
    'git tag > tags.txt',
    'git tag 2>/dev/null',
    'git tag 2>&1 | head -5',
    'git tag -l > tags.txt',
    'git tag -l 2>&1 | head -5',
    'git branch > branches.txt',
    'git branch 2>&1',
    'git rebase --abort > out.txt',
    'git rebase --abort 2>/dev/null',
    'git status > status.txt',
  ]) mustPass(g, command);
});

// ---------------------------------------------------------------------------
// (2) G4 — a branch is created however it is spelled: clusters, `--`,
// `--orphan`, `-t`/`--track`, quoted flags. Behaviours to hold, item 2.
// ---------------------------------------------------------------------------
test('G4: a branch is created however the flags are clustered, quoted, tracked or orphaned', () => {
  const g = guard();
  for (const command of [
    'git branch -q x',
    'git branch -qm a b',
    'git branch -- x',
    'git checkout -qb x',
    'git switch --orphan x',
    'git switch -qc x',
    'git branch --create-reflog x',
    'git branch -v x',
    'git branch --no-track x',
    'git branch --sort refname x',
    'git branch -t x origin/feat',
    'git checkout -t origin/feat',
    'git switch -t origin/feat',
    'git switch --track origin/feat',
    'git checkout "-b" x',
    "git switch '-c' x",
    'git branch -qc a b',
    'git branch -qu origin/x',
    'git checkout -qB x',
    'git switch -qC x',
    'git branch -q -- x',
    'git branch -d -- x', // a delete: refused since 1.19.0
  ]) mustRefuse(g, command);
  for (const command of [
    'git branch -l x',
    'git branch --contains HEAD x',
    'git branch --show-current',
    'git branch --column=always',
    'git checkout -',
    'git switch -',
    // The preserved allowance (Ruling 17): DWIM-created tracking branches for
    // an existing origin/<name> stay allowed — not a finding to "fix".
    'git checkout -q main',
    'git checkout main',
    'git switch main',
    'git checkout --detach',
    'git switch -d HEAD~1',
    'git switch --detach HEAD~1',
  ]) mustPass(g, command);
});

// ---------------------------------------------------------------------------
// (3) G5 — `--column` / `--color` take a value only when attached with `=`.
// Behaviours to hold, item 3.
// ---------------------------------------------------------------------------
test('G5: `--column` and `--color` take a value only ATTACHED — the word behind them is a tag name', () => {
  const g = guard();
  for (const command of ['git tag --column x', 'git tag --color x', 'git tag --column always', 'git tag --color always']) {
    mustRefuse(g, command);
  }
  for (const command of ['git tag --column=always', 'git tag --color=always', 'git tag -l --column always', 'git tag --column=always -l v*']) {
    mustPass(g, command);
  }
});

// ---------------------------------------------------------------------------
// (4) G7 — the scan stays linear in the command's length however many `git`
// invocations it holds. Behaviours to hold, item 4. A bound against blow-up
// (5 s of CPU), not a benchmark: the base commit is expected to blow this bound,
// by timeout or by SIGABRT, on the very first case (guardBatch fails on either
// and names the case).
// ---------------------------------------------------------------------------
test('G7: 32 000 invocations in one separator-free command are answered in linear time', () => {
  const g = guard();
  const rows = [
    ['git tag -l '.repeat(32000), 0, 'git tag -l ×32000'],
    ['git branch -l '.repeat(32000), 0, 'git branch -l ×32000'],
    // 1.10.1: `git checkout x git checkout x …` is a tree-ish and paths, refused since; `switch` takes no paths and keeps the row's point.
    ['git switch x '.repeat(32000), 0, 'git switch x ×32000'],
    ['git rebase --abort '.repeat(32000), 0, 'git rebase --abort ×32000'],
    [`echo ${'git tag x '.repeat(32000)}; git tag v1`, 2, 'echo …git tag x×32000; git tag v1'],
    [`echo ${'git checkout x '.repeat(32000)}; git checkout -b v1`, 2, 'echo …git checkout x×32000; git checkout -b v1'],
    [`echo ${'git branch -l '.repeat(32000)}; git branch v1`, 2, 'echo …git branch -l×32000; git branch v1'],
  ];
  for (const [i, r] of guardBatch(g.path, rows.map(([command]) => preToolUse({ tool_input: { command } }))).entries()) {
    const [command, code, label] = rows[i];
    assert.equal(r.status, code, `${label} (${command.length} chars): ${r.stderr.slice(0, 200)}`);
    assert.ok(r.cpuMs < 5000, `${label}: ${r.cpuMs} ms of CPU for ${command.length} characters — the scan is not linear`);
  }
});

// ---------------------------------------------------------------------------
// (5) The git facts behind G4 and G5, pinned against git itself in a
// disposable repository — the "measured, not assumed" style of
// test/hooks.test.mjs:985-1035. This never compares the tree against
// `git show HEAD:…` and pins no file size.
// ---------------------------------------------------------------------------
const gitAvailable = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;

function gitRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'omelette-fix4-git-'));
  const run = (...args) => spawnSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: repo,
      GIT_CONFIG_GLOBAL: join(repo, 'no-gitconfig'),
      GIT_CONFIG_SYSTEM: join(repo, 'no-gitconfig'),
      GIT_AUTHOR_NAME: 'x',
      GIT_AUTHOR_EMAIL: 'x@x',
      GIT_COMMITTER_NAME: 'x',
      GIT_COMMITTER_EMAIL: 'x@x',
    },
  });
  assert.equal(run('init', '-q', '-b', 'main').status, 0);
  assert.equal(run('commit', '-q', '--allow-empty', '-m', 'init').status, 0);
  return { repo, run };
}

test('git itself (G4, G5): the forms the fix now refuses write — measured, not assumed',
  { skip: !gitAvailable && 'git is not installed' }, () => {
    const { run } = gitRepo();
    const exists = (ref) => run('rev-parse', '--verify', '-q', ref).status === 0;
    const head = () => run('symbolic-ref', 'HEAD').stdout.trim();

    for (const [args, ref] of [
      [['tag', '--column', 'always'], 'refs/tags/always'],
      [['tag', '--color', 'tc'], 'refs/tags/tc'],
      [['branch', '-q', 'b1'], 'refs/heads/b1'],
      [['branch', '-v', 'b2'], 'refs/heads/b2'],
      [['branch', '--', 'b3'], 'refs/heads/b3'],
      [['branch', '--create-reflog', 'b4'], 'refs/heads/b4'],
      [['branch', '--sort', 'refname', 'b5'], 'refs/heads/b5'],
    ]) {
      const r = run(...args);
      assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stdout}${r.stderr}`);
      assert.ok(exists(ref), `git ${args.join(' ')} should have written ${ref}`);
    }

    // `-qm` renames b1 to b6: b1 stops existing, b6 starts.
    assert.equal(run('branch', '-qm', 'b1', 'b6').status, 0);
    assert.ok(!exists('refs/heads/b1'), 'git branch -qm b1 b6 should have renamed b1 away');
    assert.ok(exists('refs/heads/b6'), 'git branch -qm b1 b6 should have created b6');

    assert.equal(run('checkout', '-qb', 'c1').status, 0);
    assert.equal(head(), 'refs/heads/c1', 'git checkout -qb c1 should move HEAD to a new branch');
    assert.equal(run('checkout', '-q', 'main').status, 0);
    assert.equal(run('switch', '-qc', 'c2').status, 0);
    assert.equal(head(), 'refs/heads/c2', 'git switch -qc c2 should move HEAD to a new branch');
    assert.equal(run('checkout', '-q', 'main').status, 0);
    assert.equal(run('switch', '-q', '--orphan', 'c3').status, 0);
    assert.equal(head(), 'refs/heads/c3', 'git switch --orphan c3 should move HEAD to a new branch');
  });
