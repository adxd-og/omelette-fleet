/**
 * omelette-fleet :: test/guard-pass-controls.test.mjs
 * 1.16.0's over-refusal budget (spec .omelette/specs/2026-12-13-guard-pass-design.md, Tests: "Controls that must keep
 * passing"): one project, every control, as the main thread and as a guarded role. T8 adds the two `git stash` rows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const CONTROLS = [
  'echo "it\'s $(date)"',
  'echo "$(echo "a\\"b")"',
  'git log --format="%h %s" | head',
  'git stash list',
  'git stash show -p stash@{0}',
  'git switch main',
  "git branch --list 'feat/*'",
  'tar -czf a.tgz src',
  'rm .omelette/reports/*',
  "find . -name '*.tmp' -delete",
  'ls | xargs rm',
  'timeout 5 npm test',
  'cd sub && echo x > backlog.md',
  'echo x >> .omelette/backlog.md',
  // The fix dispatch's controls (.omelette/reports/guard-pass-fix-dispatch.md, "Controls that must stay exit 0").
  'time npm test',
  'git log | head',
  'git status 2>&1',
  'find . -name __pycache__ | xargs rm -rf',
  'rm -rf node_modules',
  'cd sub && echo x > notes.md',
  '(cd sub && npm test) && echo ok',
  'pushd sub && ls && popd',
  'mv .omelette/ledger-x.md .omelette/archive/',
  'rsync -a src/ out/',
  'env FOO=1 node x.js',
];

test('the over-refusal budget: every control passes, as the main thread and as omelette-coder', () => {
  const gdir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const guard = join(gdir, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-controls-')));
  for (const dir of ['.omelette/reports', 'sub', 'src']) mkdirSync(join(proj, dir), { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(proj, '.omelette', 'reports', 'old-review.md'), 'old\n');
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of CONTROLS) {
      const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
      const r = spawnSync(process.execPath, [guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: proj, timeout: 30000 });
      assert.equal(r.signal, null, `the guard hung on ${command}`);
      assert.equal(r.status, 0, `${JSON.stringify(command)} (${agent || 'main thread'}) should pass: ${r.stderr}`);
      assert.equal(r.stderr, '', JSON.stringify(command));
    }
  }
});
