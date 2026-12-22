/**
 * omelette-fleet :: test/hooks-fence.test.mjs
 * The reviewer's write fence (guard rule 5), driven through the rendered guard
 * as a child process: exit code + stderr. Complements the `fence:` rows of
 * hooks.test.mjs with the paths and neighbours those rows leave open.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-fence2-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-fence2-'));
  mkdirSync(join(dir, '.omelette', 'reports'), { recursive: true });
  return dir;
};

/** One PreToolUse event for the guard; `cwd` is both the event's and the process's. */
function fire(cwd, { agent = 'omelette-reviewer', tool = 'Write', input }) {
  const event = { hook_event_name: 'PreToolUse', agent_type: agent, tool_name: tool, cwd, tool_input: input };
  if (agent === null) delete event.agent_type;
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd: tmpdir(), timeout: 20000 });
  assert.equal(r.signal, null, 'the guard hung');
  return { code: r.status, err: (r.stderr || '').trim() };
}
const write = (cwd, file_path, extra = {}) => fire(cwd, { input: { file_path, content: 'x' }, ...extra });

test('fence: a ".." component is refused before anything is resolved (1.16.0) — wherever it would land', () => {
  const dir = project();
  for (const base of ['', `${dir}/`]) {
    const up = write(dir, `${base}.omelette/reports/../x-review.md`);
    assert.equal(up.code, 2, `leaves reports/: ${up.err}`);
    assert.equal(up.err, FENCE);
    const around = write(dir, `${base}.omelette/reports/sub/../x-review.md`);
    assert.equal(around.code, 2, `a .. component: ${around.err}`);
    assert.equal(around.err, FENCE);
  }
});

test('fence: only <name>-review.md exactly — a bare suffix, a longer one, another case, the directory itself', () => {
  const dir = project();
  for (const name of ['-review.md', 'x-review.md.bak', 'x-review.MD', 'x-review.txt', 'x-review.md/.', 'x-review.md/..', '']) {
    const r = write(dir, `.omelette/reports/${name}`);
    assert.equal(r.code, 2, `${JSON.stringify(name)}: ${r.err}`);
    assert.equal(r.err, FENCE);
  }
  assert.equal(write(dir, '.omelette/reports').code, 2, 'the directory itself');
  assert.equal(write(dir, 'x-review.md').code, 2, 'a -review.md outside the folder');
  assert.equal(write(dir, join(dir, 'src', 'x-review.md')).code, 2, 'a -review.md beside the sources');
});

test("fence: another project's reports/ is not this project's", () => {
  const dir = project();
  const other = project();
  const r = write(dir, join(other, '.omelette', 'reports', 'x-review.md'));
  assert.equal(r.code, 2, r.err);
  assert.equal(r.err, FENCE);
  assert.equal(write(other, join(other, '.omelette', 'reports', 'x-review.md')).code, 0, 'the same path from its own cwd');
});

// 1.8.0 release fix (branch review F8): a project with no .omelette/ yet takes its
// first report — an absent directory is no link — where this row refused it.
test('fence: it fails closed on a cwd that does not exist; a project with no .omelette/ takes its first report', () => {
  const dir = project();
  const gone = write(join(dir, 'nope'), join(dir, 'nope', '.omelette', 'reports', 'x-review.md'));
  assert.equal(gone.code, 2, gone.err);
  assert.equal(gone.err, FENCE);
  const bare = mkdtempSync(join(tmpdir(), 'omelette-fence2-bare-'));
  const none = write(bare, '.omelette/reports/x-review.md');
  assert.equal(none.code, 0, none.err);
  assert.equal(none.err, '');
});

test('fence: the fence is the reviewer\'s alone — the main thread, the coder and the tester write where they like', () => {
  const dir = project();
  for (const agent of [null, 'omelette-coder', 'omelette-coder-medium', 'omelette-tester']) {
    for (const tool of ['Write', 'Edit']) {
      const r = fire(dir, { agent, tool, input: { file_path: join(dir, 'src', 'a.js'), content: 'x' } });
      assert.equal(r.code, 0, `${agent ?? 'main thread'} ${tool}: ${r.err}`);
    }
  }
  assert.equal(fire(dir, { agent: 'omelette-coder', tool: 'NotebookEdit', input: { notebook_path: join(dir, 'n.ipynb') } }).code, 0);
});

test('fence: NotebookEdit is read by notebook_path, Write and Edit by file_path — the other field is not a path', () => {
  const dir = project();
  const ok = '.omelette/reports/x-review.md';
  assert.equal(fire(dir, { tool: 'NotebookEdit', input: { notebook_path: ok } }).code, 0);
  const wrongField = fire(dir, { tool: 'NotebookEdit', input: { file_path: ok } });
  assert.equal(wrongField.code, 2, wrongField.err);
  assert.equal(wrongField.err, FENCE);
  for (const tool of ['Write', 'Edit']) {
    const r = fire(dir, { tool, input: { notebook_path: ok } });
    assert.equal(r.code, 2, `${tool} with notebook_path: ${r.err}`);
  }
  const split = fire(dir, { tool: 'NotebookEdit', input: { notebook_path: 'src/n.ipynb', file_path: ok } });
  assert.equal(split.code, 2, 'the notebook_path decides, not a file_path beside it');
});

test('fence: the git rule still applies to the reviewer after the fence — status passes, commit is refused', () => {
  const dir = project();
  assert.equal(fire(dir, { tool: 'Bash', input: { command: 'git status' } }).code, 0);
  const commit = fire(dir, { tool: 'Bash', input: { command: 'git commit -m x' } });
  assert.equal(commit.code, 2);
  assert.match(commit.err, /^omelette-reviewer never commits/);
});

test('fence: the curated rules answer first — an existing curated file is refused with its own text, a new one by the fence', () => {
  const dir = project();
  const backlog = join(dir, '.omelette', 'backlog.md');
  const fresh = write(dir, backlog);
  assert.equal(fresh.code, 2);
  assert.equal(fresh.err, FENCE, 'absent: the curated rule lets a new file through, the fence does not');
  writeFileSync(backlog, 'old\n');
  const rewrite = write(dir, backlog);
  assert.equal(rewrite.code, 2);
  assert.match(rewrite.err, /is appended to, never rewritten/, 'the curated text, not the fence');
  assert.notEqual(rewrite.err, FENCE);
  const append = fire(dir, { input: { file_path: backlog, content: 'old\nmore\n' } });
  assert.equal(append.code, 2, 'an append the curated rule allows is still outside the reviewer\'s fence');
  assert.equal(append.err, FENCE);
});

test('fence: one level only — a report inside an existing subdirectory of reports/ is refused, written or not yet', () => {
  const dir = project();
  mkdirSync(join(dir, '.omelette', 'reports', 'sub'));
  writeFileSync(join(dir, '.omelette', 'reports', 'sub', 'old-review.md'), 'old\n');
  for (const name of ['sub/old-review.md', 'sub/new-review.md']) {
    for (const tool of ['Write', 'Edit']) {
      const r = fire(dir, { tool, input: { file_path: `.omelette/reports/${name}` } });
      assert.equal(r.code, 2, `${tool} ${name}: ${r.err}`);
      assert.equal(r.err, FENCE);
    }
  }
});

test('fence (round 3): a dangling reports/ link refuses, even though no directory is there yet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-fence2-'));
  mkdirSync(join(dir, '.omelette'));
  const outside = mkdtempSync(join(tmpdir(), 'omelette-fence2-out-'));
  symlinkSync(join(outside, 'later'), join(dir, '.omelette', 'reports'));
  const r = write(dir, '.omelette/reports/x-review.md');
  assert.equal(r.code, 2, r.err);
  assert.equal(r.err, FENCE);
});

test('fence (round 3): a .omelette linked out of the project anchors nothing — by the project path or the real one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-fence2-'));
  const outside = mkdtempSync(join(tmpdir(), 'omelette-fence2-out-'));
  mkdirSync(join(outside, 'reports'));
  symlinkSync(outside, join(dir, '.omelette'));
  for (const path of ['.omelette/reports/x-review.md', join(dir, '.omelette', 'reports', 'x-review.md'), join(outside, 'reports', 'x-review.md'), join(outside, 'x-review.md')]) {
    const r = write(dir, path);
    assert.equal(r.code, 2, `${path}: ${r.err}`);
    assert.equal(r.err, FENCE);
  }
  // the other roles are not the reviewer: the main thread and the coder write through the same link
  for (const agent of [null, 'omelette-coder', 'omelette-tester']) {
    assert.equal(write(dir, join(outside, 'reports', 'x-review.md'), { agent }).code, 0, `${agent ?? 'main thread'}`);
  }
});

test('fence (round 3): a project reached through a symlinked cwd writes its report, before and after reports/ exists', () => {
  const real = mkdtempSync(join(tmpdir(), 'omelette-fence2-'));
  mkdirSync(join(real, '.omelette'));
  const via = join(mkdtempSync(join(tmpdir(), 'omelette-fence2-via-')), 'proj');
  symlinkSync(real, via);
  const first = write(via, `${via}/.omelette/reports/x-review.md`);
  assert.equal(first.code, 0, `no reports/ yet: ${first.err}`);
  assert.equal(write(via, '.omelette/reports/x-review.md').code, 0, 'relative, no reports/ yet');
  mkdirSync(join(real, '.omelette', 'reports'));
  assert.equal(write(via, `${via}/.omelette/reports/x-review.md`).code, 0, 'reports/ present');
  assert.equal(write(via, '.omelette/reports/x-review.md').code, 0, 'relative, reports/ present');
  assert.equal(write(via, `${real}/.omelette/reports/x-review.md`).code, 0, 'by the real path');
  assert.equal(write(via, '.omelette/x-review.md').code, 2, 'still only reports/');
});

const bash = (cwd, command) => fire(cwd, { tool: 'Bash', input: { command } });
/** Every call's exit code; each refusal must be the fence's sentence. */
const codes = (rows) => rows.map(([name, r]) => {
  assert.equal(r.err, r.code ? FENCE : '', name);
  return [name, r.code];
});
const report = (dir) => join(dir, '.omelette', 'reports', 'x-review.md');

test("fence: from a subdirectory the report is the project's, by Write and by Bash, and nothing else opens", () => {
  const dir = project();
  const sub = join(dir, 'src', 'deep');
  mkdirSync(sub, { recursive: true });
  assert.deepEqual(codes([
    ['Write the report', write(sub, report(dir))],
    ['Bash the report', bash(sub, `echo x > ${report(dir)}`)],
    ['another name', write(sub, join(dir, '.omelette', 'reports', 'x.md'))],
    ['a .. to it', write(sub, '../../.omelette/reports/x-review.md')],
    ['a source', bash(sub, `echo x > ${join(dir, 'src', 'a.js')}`)],
  ]), [['Write the report', 0], ['Bash the report', 0], ['another name', 2], ['a .. to it', 2], ['a source', 2]]);

  // From a subdirectory too, a reports/ linked out of the project is refused.
  const linked = mkdtempSync(join(tmpdir(), 'omelette-fence2-'));
  const outside = mkdtempSync(join(tmpdir(), 'omelette-fence2-out-'));
  mkdirSync(join(linked, '.omelette'));
  mkdirSync(join(linked, 'src'));
  symlinkSync(outside, join(linked, '.omelette', 'reports'));
  assert.deepEqual(codes([['through the link', write(join(linked, 'src'), report(linked))]]), [['through the link', 2]]);
});

/**
 * A main checkout and a linked worktree beside it, their pointer files as git writes them: the worktree's `.git` file
 * names `<main>/.git/worktrees/wt`, whose `commondir` is `../..` and whose `gitdir` names that `.git` file back.
 * `relative`: both pointers as `worktree.useRelativePaths` writes them.
 */
function worktree({ relative = false, reports = true } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fence2-wt-')));
  const main = join(root, 'main');
  const wt = join(root, 'wt');
  const admin = join(main, '.git', 'worktrees', 'wt');
  for (const dir of [admin, join(main, 'src'), join(wt, 'src')]) mkdirSync(dir, { recursive: true });
  if (reports) mkdirSync(join(main, '.omelette', 'reports'), { recursive: true });
  writeFileSync(join(wt, '.git'), `gitdir: ${relative ? '../main/.git/worktrees/wt' : admin}\n`);
  writeFileSync(join(admin, 'commondir'), '../..\n');
  writeFileSync(join(admin, 'gitdir'), `${relative ? '../../../../wt/.git' : join(wt, '.git')}\n`);
  return { root, main, wt, admin };
}

test('fence: from a linked worktree the report is accepted there and in the main checkout, and both are fenced', () => {
  for (const shape of [{}, { relative: true }, { reports: false }]) {
    for (const own of [false, true]) {
      const { root, main, wt } = worktree(shape);
      if (own) mkdirSync(join(wt, '.omelette'));
      for (const cwd of [wt, join(wt, 'src')]) {
        const name = `${JSON.stringify(shape)}, its own .omelette/ ${own}, from ${cwd === wt ? 'its root' : 'src/'}`;
        assert.deepEqual(codes([
          ['Write in main', write(cwd, report(main))],
          ['Bash in main', bash(cwd, `echo x > ${report(main)}`)],
          ['Write in the worktree', write(cwd, report(wt))],
          ['Bash in the worktree', bash(cwd, `echo x > ${report(wt)}`)],
          ["main's source", bash(cwd, `echo x > ${join(main, 'src', 'a.js')}`)],
          ["main's source, after a cd", bash(cwd, `cd ${main} && echo x > src/a.js`)],
          ["the worktree's source", bash(cwd, `echo x > ${join(wt, 'src', 'a.js')}`)],
          ['both, from above', bash(cwd, `rm -rf ${root}`)],
          ['another name in main', write(cwd, join(main, '.omelette', 'reports', 'x.md'))],
          ['beside both', bash(cwd, `echo x > ${join(root, 'out.txt')}`)],
        ]), [
          ['Write in main', 0], ['Bash in main', 0], ['Write in the worktree', 0], ['Bash in the worktree', 0],
          ["main's source", 2], ["main's source, after a cd", 2], ["the worktree's source", 2], ['both, from above', 2],
          ['another name in main', 2], ['beside both', 0],
        ], name);
      }
    }
  }
});

test("fence: from a worktree, a reports/ linked out of the main checkout is refused, and the other roles are not fenced", () => {
  const { root, main, wt } = worktree({ reports: false });
  mkdirSync(join(root, 'out'));
  mkdirSync(join(main, '.omelette'));
  symlinkSync(join(root, 'out'), join(main, '.omelette', 'reports'));
  assert.deepEqual(codes([['linked out', write(wt, report(main))]]), [['linked out', 2]]);
  for (const agent of [null, 'omelette-coder', 'omelette-tester']) {
    assert.equal(fire(wt, { agent, tool: 'Bash', input: { command: `echo x > ${join(main, 'src', 'a.js')}` } }).code, 0, agent ?? 'main thread');
  }
});

// A `.git` file is text the project's author wrote. What it names may be fenced, never opened: a report is accepted in
// another checkout only where that checkout's own .git records this worktree.
test('fence: a .git file that points at a repository which does not record it opens nothing there', () => {
  const victim = worktree();
  const evil = join(victim.root, 'evil');
  const fake = join(evil, 'fake');
  mkdirSync(fake, { recursive: true });
  const back = `${join(evil, '.git')}\n`;
  const point = (gitdir, commondir) => {
    writeFileSync(join(evil, '.git'), gitdir);
    if (commondir !== undefined) writeFileSync(join(fake, 'commondir'), commondir);
  };
  writeFileSync(join(fake, 'gitdir'), back);
  const answers = () => codes([
    ["the victim's report", write(evil, report(victim.main))],
    ["the victim's source", bash(evil, `echo x > ${join(victim.main, 'src', 'a.js')}`)],
    ['its own report', write(evil, report(evil))],
    ['its own source', bash(evil, 'echo x > a.js')],
    ['outside both', bash(evil, `echo x > ${join(victim.root, 'out.txt')}`)],
  ]).map(([, code]) => code);

  // The victim's own record, which names the victim's worktree and not this directory.
  point(`gitdir: ${victim.admin}\n`);
  assert.deepEqual(answers(), [2, 2, 0, 2, 0], "the victim's record");
  // A record of its own making that names this directory back, its commondir the victim's .git.
  point(`gitdir: ${fake}\n`, `${join(victim.main, '.git')}\n`);
  assert.deepEqual(answers(), [2, 2, 0, 2, 0], 'a made-up record');
  // Pointers that name no checkout: the victim is outside the fence, as any other project is, and closed to the report.
  for (const [name, gitdir, commondir] of [
    ['a commondir that is no .git', `gitdir: ${fake}\n`, `${victim.main}\n`],
    ['a commondir over 8 KiB', `gitdir: ${fake}\n`, `${join(victim.main, '.git')}${'\n'.repeat(8192)}`],
    ['a target with no commondir', `gitdir: ${join(victim.main, '.git')}\n`],
    ['no gitdir: line', `${victim.admin}\n`],
    ['a NUL', `gitdir: ${victim.admin}\0\n`],
    ['nothing', ''],
  ]) {
    point(gitdir, commondir);
    assert.deepEqual(answers(), [2, 0, 0, 2, 0], name);
  }
});
