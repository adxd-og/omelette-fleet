/**
 * omelette-fleet :: test/guard-batch.test.mjs
 * What fixtures/guard-batch.mjs owes the tables that go through it: an answer
 * per event from a fresh module, and a failure that names the event it stopped
 * at. Run against a stand-in for the guard, whose command says how it behaves.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardBatch } from './fixtures/guard-batch.mjs';

const standIn = join(mkdtempSync(join(tmpdir(), 'omelette-guard-batch-')), 'guard.mjs');
writeFileSync(standIn, `
let events = 0; // of this module instance
process.stderr.on('error', () => {});
let text = '';
for await (const c of process.stdin) text += c;
events++;
const { command } = JSON.parse(text).tool_input;
if (command === 'throw') throw new Error('broken');
if (command === 'exit 0') process.exit(0);
if (command === 'hang') for (;;);
if (command === 'refuse') process.exitCode = 2;
process.stdout.write(process.cwd());
process.stderr.write(\`\${command} \${events}\\n\`);
`);
const event = (command, agent_type) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type, tool_input: { command } });

test('every event is answered in order by a fresh instance: its own exit, its own output, no count carried over', () => {
  const got = guardBatch(standIn, [event('refuse'), JSON.stringify(event('pass')), ...Array(12).fill(event('refuse'))]);
  assert.deepEqual(got.map((r) => [r.status, r.stderr]), [[2, 'refuse 1\n'], [0, 'pass 1\n'], ...Array(12).fill([2, 'refuse 1\n'])]);
  assert.ok(got.every((r) => r.stdout === process.cwd() && r.cpuMs > 0), JSON.stringify(got[0]));
});

test('a batch that dies, ends early or runs past its timeout fails and names the first event without an answer: its command and its role', () => {
  const batch = (command, options) => () => guardBatch(standIn, [event('pass'), event(command, 'omelette-coder'), event('pass')], options);
  assert.throws(batch('throw'), /exited 1 with 1 of 3 answers; the first event without an answer: "throw" \(omelette-coder\)\n[^]*broken/);
  assert.throws(batch('exit 0'), /exited 0 with 1 of 3 answers; the first event without an answer: "exit 0" \(omelette-coder\)/);
  // The one event, so that a slow start of node names the same one.
  assert.throws(() => guardBatch(standIn, [event('hang')], { timeout: 2000 }), /ran past 2000 ms with 0 of 1 answers; the first event without an answer: "hang" \(main thread\)/);
});
