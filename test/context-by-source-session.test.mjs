// scripts/context-by-source.mjs — the orchestrating session's own row: its
// requests read out of the session transcript by the sub-agent rule, inside a
// --since / --before window, printed after the per-agent table with --agents
// and carried as `session` in --json. Every transcript here is synthetic,
// built entry by entry in a temp directory.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseSession, renderMarkdown, summarise } from '../scripts/context-by-source.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'context-by-source.mjs');
const REPO = '/home/someone/omelette-fleet';

const usage = (input, cacheWrite, cacheRead, output) => ({ input_tokens: input, cache_creation_input_tokens: cacheWrite, cache_read_input_tokens: cacheRead, output_tokens: output });
// The session's own entries: one per content block, the blocks of one request under one message id, each stamped.
const turn = (id, timestamp, u) => ({ type: 'assistant', isSidechain: false, timestamp, message: { id, model: 'claude-fable-5-2', role: 'assistant', usage: u, content: [{ type: 'text', text: 'SECRET-SESSION-TEXT' }] } });
const said = (timestamp, content) => ({ type: 'user', isSidechain: false, timestamp, message: { role: 'user', content } });
const at = (iso) => Date.parse(iso);

// Three requests with contexts 1 000, 2 000 and 3 000: mean 2 000, peak 3 000.
const SESSION = [
  said('2026-12-01T09:00:00.000Z', 'go'),
  turn('msg_1', '2026-12-01T09:00:01.000Z', usage(10, 990, 0, 5)),
  turn('msg_1', '2026-12-01T09:00:02.000Z', usage(10, 990, 0, 40)), // the same request: its output is the largest seen, 40
  turn('msg_1', '2026-12-01T09:00:03.000Z', usage(10, 990, 0, 25)),
  turn('msg_2', '2026-12-01T10:00:00.000Z', usage(5, 995, 1000, 7)),
  // A sub-agent's entry in the session file, marked as sub-agent transcripts mark theirs: not the session's.
  { ...turn('msg_side', '2026-12-01T10:15:00.000Z', usage(0, 0, 900_000, 99)), isSidechain: true, agentId: 'a1' },
  // Another entry type nesting an assistant message: only a top-level assistant entry is a request.
  { type: 'progress', timestamp: '2026-12-01T10:20:00.000Z', data: { type: 'agent_progress', message: { type: 'assistant', message: { id: 'msg_prog', usage: usage(0, 0, 800_000, 1) } } } },
  said('2026-12-01T10:59:00.000Z', 'next'),
  turn('msg_3', '2026-12-01T11:00:00.000Z', usage(1, 999, 2000, 9)),
];
const WHOLE = { requests: 3, meanContext: 2000, peak: 3000, usage: { input: 16, cacheWrite: 2984, cacheRead: 3000, output: 56 }, window: { since: null, before: null } };
const NOTHING = { requests: 0, meanContext: null, peak: 0, usage: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 } };

test('the session is measured by the sub-agent rule: one request per message id, output the largest seen; a sub-agent entry is not the session\'s', () => {
  assert.deepEqual(analyseSession(SESSION), WHOLE);
  // The mean is raw in the object; the table rounds it like every other number.
  const t = '2026-12-01T09:00:00.000Z';
  assert.equal(analyseSession([turn('x', t, usage(0, 0, 1, 0)), turn('y', t, usage(0, 0, 2, 0))]).meanContext, 1.5);
});

test('a request is inside the window by its first entry\'s timestamp: since inclusive, before exclusive', () => {
  const window = (since, before) => {
    const s = analyseSession(SESSION, { since: since && at(since), before: before && at(before) });
    return [s.requests, s.usage.output];
  };
  assert.deepEqual(window('2026-12-01T09:30:00Z'), [2, 16], 'msg_2 and msg_3');
  assert.deepEqual(window(null, '2026-12-01T10:30:00Z'), [2, 47], 'msg_1 and msg_2');
  assert.deepEqual(window('2026-12-01T09:30:00Z', '2026-12-01T10:30:00Z'), [1, 7], 'msg_2 alone');
  assert.deepEqual(window('2026-12-01T10:00:00Z'), [2, 16], 'a request at the --since instant is inside');
  assert.deepEqual(window(null, '2026-12-01T10:00:00Z'), [1, 40], 'a request at the --before instant is outside');
  // A request whose entries straddle a bound counts once, whole, where it started.
  assert.deepEqual(window(null, '2026-12-01T09:00:02Z'), [1, 40], 'msg_1 started before the bound: its later entries still count');
  assert.deepEqual(window('2026-12-01T09:00:02Z'), [2, 16], 'msg_1 started before the bound: none of it counts');
  // Bounds print as the instants read, offsets resolved.
  assert.deepEqual(analyseSession(SESSION, { since: at('2026-12-01T11:30:00+02:00'), before: at('2026-12-01T10:30:00Z') }).window,
    { since: '2026-12-01T09:30:00.000Z', before: '2026-12-01T10:30:00.000Z' });
  // An entry with no timestamp is in the whole file, and in no bounded window.
  const bare = turn('m0', undefined, usage(1, 0, 0, 1));
  assert.equal(analyseSession([bare]).requests, 1);
  assert.equal(analyseSession([bare], { before: at('2030-01-01T00:00:00Z') }).requests, 0);
});

test('an empty window is zeros with a dash for the mean, never NaN', () => {
  const empty = analyseSession(SESSION, { since: at('2027-01-01T00:00:00Z') });
  assert.deepEqual(empty, { ...NOTHING, window: { since: '2027-01-01T00:00:00.000Z', before: null } });
  assert.deepEqual(analyseSession([]), { ...NOTHING, window: { since: null, before: null } });
  const md = renderMarkdown(summarise([]), [], { agents: true, session: empty });
  assert.equal(md.split('\n').at(-1), '| 0 | — | 0 | 0 | 0 | 0 | 0 | since 2027-01-01T00:00:00.000Z |');
  assert.doesNotMatch(md, /NaN/);
});

const HEADER = '| Requests | Mean ctx | Peak ctx | Fresh input tok Σ | Cache-write tok Σ | Cache-read tok Σ | Output tok Σ | Window |';
const RULE = '|---:|---:|---:|---:|---:|---:|---:|---|';

test('with agents, a Session table follows the per-agent table: one row, numbers formatted as the rest, the window as printed bounds', () => {
  const lines = renderMarkdown(summarise([]), [], { agents: true, session: analyseSession(SESSION) }).split('\n');
  assert.deepEqual(lines.slice(-6), ['', 'Session', '', HEADER, RULE, '| 3 | 2 000 | 3 000 | 16 | 2 984 | 3 000 | 56 | whole file |']);
  assert.match(lines.at(-8), /^\| Agent \| Role \|/, 'the per-agent table comes first');
  const row = (since, before) => renderMarkdown(summarise([]), [], { agents: true, session: analyseSession(SESSION, { since: since && at(since), before: before && at(before) }) }).split('\n').at(-1);
  assert.equal(row('2026-12-01T09:30:00Z', '2026-12-01T10:30:00Z'), '| 1 | 2 000 | 2 000 | 5 | 995 | 1 000 | 7 | since 2026-12-01T09:30:00.000Z / before 2026-12-01T10:30:00.000Z |');
  assert.equal(row(null, '2026-12-01T10:30:00Z'), '| 2 | 1 500 | 2 000 | 15 | 1 985 | 1 000 | 47 | before 2026-12-01T10:30:00.000Z |');
  // Without agents the session changes nothing.
  assert.equal(renderMarkdown(summarise([]), [], { session: analyseSession(SESSION) }), renderMarkdown(summarise([]), []));
});

// The CLI, end to end: the session file beside its subagents/ directory.
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });
const jsonl = (entries) => entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
const notice = (id, description) => JSON.stringify({
  type: 'user',
  message: { content: `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<summary>Agent "${description}" finished</summary>\n<usage><subagent_tokens>1000</subagent_tokens><tool_uses>1</tool_uses><duration_ms>60000</duration_ms></usage>\n</task-notification>` },
});
// One sub-agent: its brief at `timestamp`, one Read request, the Read's result.
const subagent = (timestamp, file) => jsonl([
  { type: 'user', isSidechain: true, timestamp, message: { role: 'user', content: 'go' } },
  { type: 'assistant', isSidechain: true, timestamp, message: { id: `msg_${file}`, model: 'claude-opus-5-5', role: 'assistant', usage: usage(1, 100, 1000, 10), content: [{ type: 'tool_use', id: `t_${file}`, name: 'Read', input: { file_path: `${REPO}/${file}` } }] } },
  { type: 'user', isSidechain: true, timestamp, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t_${file}`, content: 'x'.repeat(40) }] } },
]);
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'context-by-source-session-'));
  roots.push(root);
  mkdirSync(join(root, 'subagents'));
  // The session file is live while it is read: its last line may be half written.
  writeFileSync(join(root, 'session.jsonl'), [notice('a1', 'Implement P1'), notice('a2', 'Implement P2'), ...SESSION.map((e) => JSON.stringify(e)), '{"type":"assistant","mess'].join('\n'));
  writeFileSync(join(root, 'subagents', 'agent-a1.jsonl'), subagent('2026-12-01T09:10:00.000Z', 'a.mjs'));
  writeFileSync(join(root, 'subagents', 'agent-a2.jsonl'), subagent('2026-12-01T10:10:00.000Z', 'b.mjs'));
  return root;
}
const run = (root, ...args) => spawnSync(process.execPath, [SCRIPT, join(root, 'session.jsonl'), join(root, 'subagents'), ...args], { encoding: 'utf8', timeout: 5000, env: { ...process.env, TZ: 'UTC' } });

test('--json carries the session object beside summary and records; the window cuts sub-agent transcripts by their first entry too', () => {
  const root = fixture();
  const out = run(root, '--json', '--since', '2026-12-01T09:30:00Z', '--before', '2026-12-01T10:30:00Z');
  assert.equal(out.status, 0, out.stderr);
  const parsed = JSON.parse(out.stdout);
  assert.deepEqual(Object.keys(parsed), ['summary', 'records', 'session']);
  assert.deepEqual(parsed.session, { requests: 1, meanContext: 2000, peak: 2000, usage: { input: 5, cacheWrite: 995, cacheRead: 1000, output: 7 }, window: { since: '2026-12-01T09:30:00.000Z', before: '2026-12-01T10:30:00.000Z' } });
  assert.deepEqual(parsed.records.map((r) => r.id), ['a2'], 'a1 started at 09:10, before --since');
});

test('with --agents the CLI prints the Session table last: no transcript content, no path, the bound as the instant read and never the text given', () => {
  const root = fixture();
  const out = run(root, '--agents', '--since', '2026-12-01 (/home/someone)'); // V8 reads the parenthesis as a comment
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.stdout.trimEnd().split('\n').slice(-5), ['Session', '', HEADER, RULE, '| 3 | 2 000 | 3 000 | 16 | 2 984 | 3 000 | 56 | since 2026-12-01T00:00:00.000Z |']);
  assert.doesNotMatch(out.stdout, /SECRET|someone|\/home\//);
  assert.ok(!out.stdout.includes(root));
});

// What the script printed for this fixture before the session row existed: its stdout, run as of 9e6eb06.
const BEFORE_THE_ROW = [
  '| Role | Agents | Mean peak context (tokens) | Mean requests | Logged text by source (chars): brief · Read · Bash-read · Bash other · Grep/Glob · Edit · attachments · own output (thinking, text, tool inputs) | Read calls whose range overlaps an earlier Read of the same file | Crossed 200k |',
  '|---|---:|---:|---:|---|---:|---:|',
  '| coder | 2 | 1 101 | 1 | 2 % · 43 % · 0 % · 0 % · 0 % · 0 % · 0 % · 54 % (184) | 0 of 2 | 0 |',
  '',
  'planners — files read most (reads across all 0 agents): ',
  '',
  'coders — files read most (reads across all 2 agents): a.mjs ×1 · b.mjs ×1',
  '',
  'Crossed 200k: 0 of 2. After the crossing, logged input by source (chars), summed:',
  'read – · bash-read – · bash – · search – · edit – · other – (0 chars); crossing at request  of ',
  'Compaction markers seen in sub-agent transcripts: 0. Models: claude-opus-5-5',
  '',
].join('\n');

test('without --agents the markdown is byte for byte what the script printed before the session row', () => {
  const out = run(fixture());
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, BEFORE_THE_ROW);
});

test('an unparseable --since or --before is a usage error: exit 2 with the usage line', () => {
  const root = fixture();
  for (const args of [['--since', 'yesterday'], ['--before', 'nope'], ['--since']]) {
    const out = run(root, '--agents', ...args);
    assert.equal(out.status, 2, args.join(' '));
    assert.match(out.stderr, /^usage: node scripts\/context-by-source\.mjs <session\.jsonl> <subagents dir> \[--agents\] \[--json\] \[--since <ISO time>\] \[--before <ISO time>\]\n$/);
    assert.equal(out.stdout, '');
  }
});

test('--since=X and --before=X mean what the two-word forms mean', () => {
  const root = fixture();
  const [since, before] = ['2026-12-01T09:30:00Z', '2026-12-01T10:30:00Z'];
  const words = run(root, '--json', '--since', since, '--before', before);
  const joined = run(root, '--json', `--since=${since}`, `--before=${before}`);
  assert.equal(joined.status, 0, joined.stderr);
  assert.equal(JSON.parse(joined.stdout).session.requests, 1, 'the window cuts');
  assert.equal(joined.stdout, words.stdout);
});

test('a flag given twice, a word that starts with -- and is no known flag, and a value on a flag that takes none are usage errors', () => {
  const root = fixture();
  const time = '2026-12-01T09:30:00Z';
  for (const args of [
    ['--since', time, '--since', time], ['--since', time, `--since=${time}`], [`--before=${time}`, `--before=${time}`], ['--agents', '--agents'],
    ['--sinse', time], [`--until=${time}`], ['--'], ['--agents=yes'], ['--since='],
  ]) {
    const out = run(root, ...args);
    assert.equal(out.status, 2, args.join(' '));
    assert.match(out.stderr, /^usage: node scripts\/context-by-source\.mjs /, args.join(' '));
    assert.equal(out.stdout, '', args.join(' '));
  }
});
