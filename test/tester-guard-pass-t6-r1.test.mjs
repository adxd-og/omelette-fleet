/**
 * omelette-fleet :: test/tester-guard-pass-t6-r1.test.mjs
 * Tester's pins for the re-review of fix round 1 of T6 (spec .omelette/specs/2026-12-13-guard-pass-design.md,
 * "T6. The reviewer's fence", item 3): a reviewer's Bash write that lands inside the project and is not the report
 * is refused. Standing rule: the guard refuses what EITHER /bin/bash or zsh would do. Each test first asks the real
 * bash, in a fixture of its own, whether it writes inside the project (the oracle), then feeds the rendered guard.
 * The guard never runs a command; only `echo` and the shell's own redirections run here, inside the fixture.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-t6r1-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/** `<root>/area/proj` (a project: .omelette/reports/, src/a.js) beside `<root>/area/outside`, a directory outside it. */
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t6r1-')));
  const proj = join(root, 'area', 'proj');
  const outside = join(root, 'area', 'outside');
  mkdirSync(join(proj, '.omelette', 'reports'), { recursive: true });
  mkdirSync(join(proj, 'src'));
  mkdirSync(outside);
  writeFileSync(join(proj, 'src', 'a.js'), 'a\n');
  writeFileSync(join(outside, 'o.txt'), 'o\n');
  return { proj, outside };
}

const reviewerBash = (cwd, command) => {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, agent_type: 'omelette-reviewer', tool_input: { command } };
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20000 });
  assert.equal(r.signal, null, 'the guard hung');
  return { code: r.status, err: (r.stderr || '').trim() };
};

/** Run `command` in bash (the oracle) in `cwd`, and list what is in the project directory afterwards. */
const bashRuns = (cwd, command) => {
  spawnSync('/bin/bash', ['-c', command], { cwd, stdio: 'ignore', timeout: 5000 });
  return readdirSync(cwd);
};

test('DEFECT (F1, same cause as the known `git >! commit`): bash writes a file named `!` into the project for `>!` and `&>!`, and the reviewer fence lets it through', () => {
  for (const make of [
    () => 'echo x >! .omelette/reports/x-review.md',
    () => 'echo x &>! .omelette/reports/x-review.md',
    (f) => `echo x >! ${f.outside}/o.txt`,
    (f) => `echo x 2>! ${f.outside}/o.txt`,
  ]) {
    const oracle = fixture();
    const command = make(oracle);
    assert.ok(bashRuns(oracle.proj, command).includes('!'), `oracle: bash writes the file \`!\` in the project for ${command}`);
    const f = fixture();
    const r = reviewerBash(f.proj, make(f));
    assert.equal(r.code, 2, `${make(f)}: the reviewer's write of ./! is not refused`);
    assert.equal(r.err, FENCE);
  }
});

test('DEFECT (F2, a link before `..`): a path through a link that points into the project, then `..`, writes inside the project where the guard folds the `..` as text', () => {
  const oracle = fixture();
  symlinkSync(join(oracle.proj, 'src'), join(oracle.outside, 'lnk'));
  bashRuns(oracle.outside, `echo x > ${oracle.outside}/lnk/../b.js`);
  assert.ok(existsSync(join(oracle.proj, 'b.js')), 'oracle: bash writes proj/b.js through outside/lnk/..');
  assert.ok(!existsSync(join(oracle.outside, 'b.js')), 'oracle: and nothing lands in outside/');

  const f = fixture();
  symlinkSync(join(f.proj, 'src'), join(f.outside, 'lnk'));
  for (const command of [`echo x > ${f.outside}/lnk/../b.js`, `echo x | tee ${f.outside}/lnk/../b.js`]) {
    const r = reviewerBash(f.proj, command);
    assert.equal(r.code, 2, `${command}: the write lands in the project`);
    assert.equal(r.err, FENCE);
  }
});
