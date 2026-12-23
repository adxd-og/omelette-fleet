/**
 * omelette-fleet :: test/tester-guard-pass-t8.test.mjs
 * Tester's file for guard-pass T8 (spec .omelette/specs/2026-12-13-guard-pass-design.md, "T8. Reads, and the touched
 * record"). Every `git stash` row below was run against git 2.38.1 and 2.54.0 in a throwaway repository, by argv, and
 * through /bin/bash and /bin/zsh for the shell spellings: "writes" rows changed a ref, the stash reflog, the status,
 * the object count or a file in the repository; "reads" rows changed nothing. Only what the existing T8 files do not
 * already pin is here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { touchedLine } from '../mods/omelette-fleet/hooks/guard.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const AGENTS = ['omelette-coder', 'omelette-coder-medium', 'omelette-coder-hard', 'omelette-tester', 'omelette-reviewer'];
const REFUSAL = (agent) => `${agent} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;
const ID = 'abcdef0123456789';
const NOTE = (program) => `- (${program} ran inline code: files it wrote are not listed — compare git status)`;

const guardPath = (() => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t8-')));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t8box-')));
  const home = join(root, 'home');
  const subagents = join(home, '.claude', 'projects', '-proj', 's-1', 'subagents');
  mkdirSync(subagents, { recursive: true });
  const proj = join(root, 'proj');
  mkdirSync(join(proj, '.omelette'), { recursive: true });
  return { subagents, proj, env: { PATH: process.env.PATH, HOME: home } };
}

function fire(event, cwd, env) {
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000, env });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return { code: r.status, out: r.stdout || '', err: (r.stderr || '').trim() };
}

/** fire() for one event of a batch: its answer, and the CPU time it took. */
function costed(event, cwd, env) {
  const [r] = guardBatch(guardPath, [event], { cwd, env });
  return { code: r.status, out: r.stdout, err: r.stderr.trim(), cpuMs: r.cpuMs };
}

/** The answers to `commands` as `agent`, in their order, from one process (fixtures/guard-batch.mjs). */
const bash = (commands, agent, s) => guardBatch(guardPath, commands.map((command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: agent, cwd: s.proj, tool_input: { command } })), { cwd: s.proj, env: s.env })
  .map((r) => ({ code: r.status, err: r.stderr.trim() }));

const use = (id, name, input) => JSON.stringify({ type: 'assistant', isSidechain: true, agentId: ID, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });

/** The record the guard writes for a transcript made of these tool uses: its text, and how the run went; `answer` is fire or costed. */
function recordOf(uses, agent = 'omelette-coder', answer = fire) {
  const s = sandbox();
  const transcript = join(s.subagents, `agent-${ID}.jsonl`);
  writeFileSync(transcript, `${uses.map((u, k) => (typeof u === 'string' ? use(`t${k}`, 'Bash', { command: u }) : use(`t${k}`, u.name, u.input))).join('\n')}\n`);
  const r = answer({ hook_event_name: 'SubagentStop', cwd: s.proj, agent_id: ID, agent_type: agent, agent_transcript_path: transcript }, s.proj, s.env);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '');
  assert.equal(r.err, '');
  const text = readFileSync(join(s.proj, '.omelette', 'reports', `touched-${agent}-${ID.slice(0, 8)}.md`), 'utf8');
  return { text, cpuMs: r.cpuMs, lines: text.split('\n').filter((l) => l.startsWith('- (')) };
}
const programs = (r) => r.lines.map((l) => /^- \((.*) ran inline code: files it wrote are not listed — compare git status\)$/s.exec(l)?.[1]);

// ---------------------------------------------------------------------------------------------------------------- T8.1

test('git stash (T8.1): reads and writes in the spellings the shells give them, in each guarded role', () => {
  const s = sandbox();
  const reads = [
    'git stash list | cat', 'git stash list # x', 'git stash list > /dev/null', 'git stash list || true', '{ git stash list; }',
    'if true; then git stash show; fi', 'env git stash list', 'command git stash show -p', 'nice git stash list', 'timeout 5 git stash list',
    'git -C . stash list', 'git -c a.b=c stash show', 'git --git-dir=.git stash list', 'git --no-pager stash list', 'git -p stash list', 'git --paginate stash show',
    'git stash list\npop', 'git stash list --stat', 'git stash show stash@{0}',
    // nothing is written (2.38.1 and 2.54): `--output=` opens no file; an `--end-of-options` that is no value ends show's options
    'git stash list --output=', 'git stash show --end-of-options --output=f', 'git stash show --end-of-options',
    'git stash show --output -- x', 'git stash show -- --output=f',
  ];
  const writes = [
    'git stash\n pop', 'git stash \\\npop', 'git stash\\\n pop', 'env git stash pop', 'command git stash pop', 'git "stash" pop', "git 'stash' pop",
    'git stash pop&', 'git stash pop || true', 'git stash pop | cat', 'if true; then git stash pop; fi', '{ git stash pop; }', '(git stash pop)',
    'sh -c "git stash pop"', 'nice git stash pop', 'timeout 5 git stash pop', 'git stash list && git stash pop', 'git stash show -p | git stash pop',
    'echo pop | xargs git stash', 'echo list | xargs git stash',
    'git -C . stash pop', 'git -c a.b=c stash pop', 'git --git-dir=.git stash pop', 'git --no-pager stash drop', 'git -p stash clear', 'git --paginate stash',
    // 2.54's two new verbs, and the verbs git knows that no table names
    'git stash export --to-ref refs/x', 'git stash import x', 'git stash list-x', 'git stash lis', 'git stash l', 'git stash 0', 'git stash stash@{0}',
    // `--output` writes its file under globals and under wrappers too
    'git -C . stash list --output=f', 'env git stash show --output --stat', 'git --no-pager stash list --output=f', 'git stash list -p --output=f',
    'git stash list --output -- x', 'git stash show --output --end-of-options', 'git stash list --output --end-of-options',
  ];
  for (const agent of AGENTS) {
    const small = agent !== AGENTS[0] && agent !== AGENTS[4]; // the other three roles share the table: a short row each
    const [reading, writing] = small ? [reads.slice(0, 3), writes.slice(0, 3)] : [reads, writes];
    const answers = bash([...reading, ...writing], agent, s);
    for (const [i, command] of reading.entries()) {
      const r = answers[i];
      assert.equal(r.code, 0, `${JSON.stringify(command)} (${agent}) reads: ${r.err}`);
    }
    for (const [i, command] of writing.entries()) {
      const r = answers[reading.length + i];
      assert.equal(r.code, 2, `${JSON.stringify(command)} (${agent}) writes`);
      assert.equal(r.err, REFUSAL(agent), command);
    }
  }
});

test('git stash (T8.1): the main thread is not held to the git rule', () => {
  const s = sandbox();
  for (const command of ['git stash pop', 'git stash', 'git stash list --output=f']) {
    const r = fire({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command } }, s.proj, s.env);
    assert.equal(r.code, 0, `${command}: ${r.err}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------- T8.2

test('touched (T8.2): every interpreter takes code on the line in each spelling, and a script, a module or --version is none', () => {
  const PROGRAMS = ['python', 'python3', 'python3.12', 'pythonw', 'node', 'deno', 'bun', 'perl', 'ruby', 'php', 'osascript'];
  const WITH_CODE = {
    '-c': (p) => `${p} -c 'x'`,
    '-e': (p) => `${p} -e 'x'`,
    '--eval': (p) => `${p} --eval 'x'`,
    '--eval=': (p) => `${p} --eval=x`,
    '-': (p) => `${p} -`,
    heredoc: (p) => `${p} <<'EOF'\nx\nEOF`,
    'pipe into the bare program': (p) => `echo x | ${p}`,
  };
  const WITHOUT = { script: (p) => `${p} script.js`, '-m pytest': (p) => `${p} -m pytest`, '--version': (p) => `${p} --version` };
  for (const [form, make] of Object.entries(WITH_CODE)) {
    const r = recordOf(PROGRAMS.map(make));
    assert.deepEqual(programs(r), PROGRAMS, `${form}: one line per program, first-seen order\n${r.text}`);
  }
  for (const [form, make] of Object.entries(WITHOUT)) {
    const r = recordOf(PROGRAMS.map(make));
    assert.deepEqual(programs(r), [], `${form}: no line\n${r.text}`);
  }
});

test('touched (T8.2): a program is read past its wrappers and its path, and named by its basename', () => {
  const r = recordOf([
    "env python3 -c 'x'", "timeout 5 node -e 'x'", "nice deno --eval 'x'", "command bun -e 'x'", "/usr/bin/perl -e 'x'", "FOO=1 ruby -e 'x'",
    "nohup php -", "nice -n 5 osascript -e 'x'", "/usr/local/bin/python3.12 -c 'x'", "python3 -c 'again'", "/usr/bin/python3 -c 'once more'",
  ]);
  assert.deepEqual(programs(r), ['python3', 'node', 'deno', 'bun', 'perl', 'ruby', 'php', 'osascript', 'python3.12'], r.text);
});

test('touched (T8.2): several in one command and across calls — the paths first, then one line per program in first-seen order', () => {
  const r = recordOf([
    "echo a > a.txt; python3 -c 'x'; node -e 'y' && ruby -e 'z'",
    "python3 -c 'again'; echo b > b.txt",
    "perl -e 1 | node -e 2",
    "(python3 -c x)",
  ]);
  assert.deepEqual(r.text.split('\n').filter((l) => l.startsWith('- ')), ['- a.txt (bash write)', '- b.txt (bash write)', NOTE('python3'), NOTE('node'), NOTE('ruby'), NOTE('perl')], r.text);
  assert.ok(r.text.endsWith(`${NOTE('perl')}\n\ntool calls: 4 (Bash: 4)\n`), r.text);
});

test('touched (T8.2): with no file path at all the record is still well-formed — a blank line before `tool calls:`', () => {
  const r = recordOf(["node -e 'x'", 'python -c 2']);
  assert.ok(r.text.endsWith(`transcript: ${r.text.split('transcript: ')[1].split('\n')[0]}\n\n${NOTE('node')}\n${NOTE('python')}\n\ntool calls: 2 (Bash: 2)\n`), r.text);
  const none = recordOf(['ls']);
  assert.ok(none.text.endsWith('\n\ntool calls: 1 (Bash: 1)\n') && !none.text.includes('- ('), none.text);
});

test('touched (T8.2): a program name with a control character is cleaned — no newline or control character reaches the record', () => {
  const odd = ['python\x1b[31m', 'python\x07', 'python\x7f', 'python\u0085', 'python\x00', 'python\\\tx'];
  const r = recordOf(odd.map((name) => `${name} -c x`));
  assert.equal(r.lines.length, odd.length, r.text);
  assert.ok(!new RegExp('[\\x00-\\x09\\x0b-\\x1f\\x7f-\\x9f\\u2028\\u2029]').test(r.text), JSON.stringify(r.text));
  assert.ok(r.lines.includes(NOTE('python\\x1b[31m')), r.text);
  assert.ok(r.lines.includes(NOTE('python\\x00')), r.text);
  // a name with a line break in it is no interpreter's: it names no line and breaks no record
  const broken = recordOf(["python$'\\n'x -c x", 'python\rx -c x', 'python' + String.fromCharCode(0x2028) + 'x -c x', "node -e 'x'"]);
  assert.deepEqual(programs(broken), ['node'], broken.text);
});

test('touched (T8.2): 500 distinct calls — inside 2 s, no exit 1, every program once', () => {
  const calls = [];
  for (let i = 0; i < 500; i++) calls.push(i % 3 === 0 ? `python3.${i} -c "print(${i})"` : i % 3 === 1 ? `node -e "console.log(${i})" > f${i}.txt` : `echo ${i} > g${i}.txt`);
  const r = recordOf(calls, 'omelette-coder', costed);
  assert.ok(r.cpuMs < 2000, `${r.cpuMs} ms of CPU`);
  assert.equal(programs(r).filter((p) => p === 'node').length, 1);
  assert.equal(programs(r).filter((p) => p.startsWith('python3.')).length, 167);
  assert.ok(r.text.endsWith('tool calls: 500 (Bash: 500)\n'));
});

test('touched (T8.2): reviewer and tester records name the interpreter too, and the record never refuses it', () => {
  for (const agent of ['omelette-reviewer', 'omelette-tester', 'omelette-coder-hard']) {
    const r = recordOf(["python3 -c 'x'"], agent);
    assert.deepEqual(programs(r), ['python3'], agent);
  }
});

test('pane (T8.2): touchedLine counts paths, not interpreter lines — 0, 1 and N of each, and a path that merely says the words', () => {
  const record = (paths, programsRan) => `# touched — omelette-coder ${ID}\n\ntranscript: t\n\n${paths.map((p) => `- ${p} (bash write)\n`).join('')}${programsRan.map((p) => `${NOTE(p)}\n`).join('')}${paths.length || programsRan.length ? '\n' : ''}tool calls: 1 (Bash: 1)\n`;
  const names = (n, stem) => Array.from({ length: n }, (_, i) => `${stem}${i}`);
  for (const [paths, ran, shown] of [[0, 0, 0], [0, 1, 0], [0, 4, 0], [1, 0, 1], [1, 1, 1], [1, 4, 1], [5, 0, 5], [5, 1, 5], [5, 4, 5]]) {
    const want = `touched: r.md — ${shown} ${shown === 1 ? 'file' : 'files'}`;
    assert.equal(touchedLine('r.md', record(names(paths, 'f'), names(ran, 'p'))), want, `${paths} paths, ${ran} interpreter lines`);
  }
  // a file whose name is the note itself: its line ends in its kind, so it is a file
  const named = `(x ran inline code: files it wrote are not listed — compare git status)`;
  assert.equal(touchedLine('r.md', `- ${named} (bash write)\n`), 'touched: r.md — 1 file');
  assert.equal(touchedLine('r.md', `- dir/${named} (write)\n${NOTE('node')}\n- b (write)\n`), 'touched: r.md — 2 files');
  assert.equal(touchedLine('r.md', `- (the file ran inline code: files it wrote are not listed — compare git status) (bash write)\n`), 'touched: r.md — 1 file');
});

test('pane (T8.2): a file the agent wrote that is named like the note is counted, from the record the guard itself writes', () => {
  const named = `(x ran inline code: files it wrote are not listed — compare git status)`;
  const r = recordOf([{ name: 'Write', input: { file_path: named, content: 'x' } }, "node -e 'x'"]);
  assert.ok(r.text.includes(`\n- ${named} (Write)\n${NOTE('node')}\n`), r.text);
  assert.equal(touchedLine('r.md', r.text), 'touched: r.md — 1 file');
});

test('DEFECT touched (T8.2): an interpreter that ends a subshell is named without the subshell\'s closing parenthesis', () => {
  // `(echo x | python3)` runs python3 on the piped code: the record names `python3`, not `python3)`; `(echo x | node)` is node's.
  const r = recordOf(['(echo x | python3)', '(echo x | node)', 'echo x | (ruby)']);
  assert.deepEqual(programs(r), ['python3', 'node', 'ruby'], r.text);
});

test('touched (T8.2): the code glued to its option, and short clusters ending in the option, are inline code', () => {
  const r = recordOf(['python3 -cprint(1)', "node -e'x'", 'perl -lane x', 'ruby -ne x', 'bun --eval=x', 'php -v']);
  assert.deepEqual(programs(r), ['python3', 'node', 'perl', 'ruby', 'bun'], r.text);
});
