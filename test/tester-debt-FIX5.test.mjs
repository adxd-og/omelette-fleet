/**
 * omelette-fleet :: test/tester-debt-FIX5.test.mjs
 * The tester's row for the bracket members a guard does not know by name (a7df32c): an equivalence class named by a
 * word, which no other row holds. The rendered guard answers the events; nothing a row spells is run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-fix5-')));

test('an equivalence class named by a word may hold any character, negated or not', () => {
  const guard = join(fresh(), 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const dir = fresh();
  for (const name of ['.git/refs', '.git/objects', '.omelette']) mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# a line\n');
  const commands = ['b[[=period=]]cklog.md', 'b[![=period=]]cklog.md'].map((glob) => `truncate -s 0 .omelette/${glob}`);
  const events = commands.map((command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, tool_input: { command } }));
  guardBatch(guard, events, { env: { ...process.env, HOME: fresh() } }).forEach((got, i) => {
    assert.equal(got.status, 2, commands[i]);
    assert.match(got.stderr, /backlog\.md is appended to, never rewritten/, commands[i]);
  });
});
