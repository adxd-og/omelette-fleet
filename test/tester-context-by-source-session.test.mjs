// Independent probes of scripts/context-by-source.mjs's window and session row,
// through the CLI. Only what the coder's file leaves open: the edge of the
// window for sub-agent transcripts (since inclusive, before exclusive, as for
// the session's requests) and the `session` object of --json beside --agents.
// Synthetic transcripts only, built here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'context-by-source.mjs');
const usage = (input, cacheWrite, cacheRead, output) => ({ input_tokens: input, cache_creation_input_tokens: cacheWrite, cache_read_input_tokens: cacheRead, output_tokens: output });
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });

const EDGE = '2026-12-01T10:00:00.000Z';
const agent = (timestamp, id) => [
  { type: 'user', isSidechain: true, timestamp, message: { role: 'user', content: 'go' } },
  { type: 'assistant', isSidechain: true, timestamp, message: { id: `msg_${id}`, model: 'claude-opus-5-5', role: 'assistant', usage: usage(1, 1, 1, 1), content: [{ type: 'text', text: 'x' }] } },
].map((e) => JSON.stringify(e)).join('\n') + '\n';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'tester-cbs-session-'));
  roots.push(root);
  mkdirSync(join(root, 'subagents'));
  writeFileSync(join(root, 'session.jsonl'), JSON.stringify({ type: 'assistant', timestamp: EDGE, message: { id: 'msg_s', usage: usage(1, 2, 3, 4), content: [] } }) + '\n');
  writeFileSync(join(root, 'subagents', 'agent-early.jsonl'), agent('2026-12-01T09:59:59.999Z', 'early'));
  writeFileSync(join(root, 'subagents', 'agent-edge.jsonl'), agent(EDGE, 'edge'));
  writeFileSync(join(root, 'subagents', 'agent-late.jsonl'), agent('2026-12-01T10:00:00.001Z', 'late'));
  return root;
}
const run = (root, ...args) => spawnSync(process.execPath, [SCRIPT, join(root, 'session.jsonl'), join(root, 'subagents'), '--json', ...args], { encoding: 'utf8', timeout: 5000 });
const ids = (out) => { assert.equal(out.status, 0, out.stderr); return JSON.parse(out.stdout).records.map((r) => r.id).sort(); };

test('a sub-agent transcript starting exactly at --since is in, exactly at --before is out', () => {
  const root = fixture();
  assert.deepEqual(ids(run(root, '--since', EDGE)), ['edge', 'late'], 'since is inclusive');
  assert.deepEqual(ids(run(root, '--before', EDGE)), ['early'], 'before is exclusive');
  assert.deepEqual(ids(run(root, '--since', EDGE, '--before', '2026-12-01T10:00:00.001Z')), ['edge']);
});

test('--json --agents carries the same session object as --json alone, and the old keys', () => {
  const root = fixture();
  const alone = JSON.parse(run(root).stdout);
  const withAgents = JSON.parse(run(root, '--agents').stdout);
  assert.deepEqual(withAgents.session, { requests: 1, meanContext: 6, peak: 6, usage: { input: 1, cacheWrite: 2, cacheRead: 3, output: 4 }, window: { since: null, before: null } });
  assert.deepEqual(withAgents, alone);
  assert.ok(withAgents.summary && Array.isArray(withAgents.records));
});
