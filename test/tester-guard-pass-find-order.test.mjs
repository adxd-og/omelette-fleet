/**
 * omelette-fleet :: test/tester-guard-pass-find-order.test.mjs
 * The guard's find reader (1.16.0 fix): a name pattern or `-type d` that stands after an -exec action narrows nothing.
 * The implementer's rows cover `-delete` followed by a test; none covers a writing -exec followed by one
 * (mutant: `acted = true` dropped after an -exec survives). Truth run on macOS find: each refused row below removes
 * the backlog, every file under the start point goes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tfind-')));
  for (const d of ['.omelette', 'src']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, 'src', 'a.tmp'), 'a\n');
  return dir;
}

function exitOf(cwd, command, agent) {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000 });
  assert.equal(r.signal, null, `the guard hung on ${command}`);
  return r.status;
}

test('find: a name pattern or -type d after a writing -exec narrows nothing — refused like the same test after -delete', () => {
  const cwd = project();
  const refused = [
    "find . -exec rm {} + -name '*.tmp'",
    "find . -exec rm {} \\; -name '*.tmp'",
    'find . -exec rm {} \\; -type d',
    "find . -execdir rm {} + -iname '*.TMP'",
    "find .omelette -exec rm -rf {} + -path '*/src/*'",
  ];
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of refused) assert.equal(exitOf(cwd, command, agent), 2, `${command} (${agent || 'main thread'}) removes everything under the start point`);
  }
  // Controls: the pattern before the action narrows; an action that writes nothing here stays unread.
  // The outside start point is a directory of its own: on Linux the project lies under /tmp, and `find /tmp …` is then
  // rightly refused (orchestrator's ruling after CI, 2026-12-14: the spec never said the temp root is not /tmp).
  const outside = mkdtempSync(join(tmpdir(), 'omelette-find-order-outside-'));
  for (const command of ["find . -name '*.tmp' -exec rm {} +", "find . -exec cp {} /tmp/ \\; -name '*.tmp'", `find ${outside} -exec rm {} + -name '*.tmp'`]) {
    assert.equal(exitOf(cwd, command), 0, command);
  }
});

test('find: the reviewer is refused a writing -exec followed by a test, inside the project', () => {
  const cwd = project();
  assert.equal(exitOf(cwd, "find src -exec rm {} + -name '*.tmp'", 'omelette-reviewer'), 2);
  assert.equal(exitOf(cwd, 'find src -exec rm {} \\; -type d', 'omelette-reviewer'), 2);
});
