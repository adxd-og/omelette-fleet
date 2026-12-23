/**
 * omelette-fleet :: test/tester-debt-s1.test.mjs
 * Spec 2026-12-23, S1: a conversion to fixtures/guard-batch.mjs changes no answer. A guard started as a process shows
 * the test everything written to its stdout and stderr, by any route; a table that asserts an empty stderr goes red on
 * a stray write. Run against a stand-in for the guard whose command names the descriptor it writes to by itself.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardBatch } from './fixtures/guard-batch.mjs';

const standIn = join(mkdtempSync(join(tmpdir(), 'omelette-guard-batch-fd-')), 'guard.mjs');
writeFileSync(standIn, `
import { writeSync } from 'node:fs';
let text = '';
for await (const c of process.stdin) text += c;
writeSync(Number(JSON.parse(text).tool_input.command), 'written past the stream\\n');
`);

test('what an event writes to fd 1 or fd 2 itself is not lost: the batch fails and shows it', () => {
  for (const fd of [1, 2]) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: String(fd) } };
    let seen;
    try { seen = guardBatch(standIn, [event]).map((r) => r.stdout + r.stderr).join(''); }
    catch (e) { seen = e.message; }
    assert.match(seen, /written past the stream/, `fd ${fd}: the batch answered as if the guard had said nothing`);
  }
});
