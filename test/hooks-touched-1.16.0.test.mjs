/**
 * omelette-fleet :: test/hooks-touched-1.16.0.test.mjs
 * 1.16.0 T8.2 (spec .omelette/specs/2026-12-13-guard-pass-design.md): the touched record names an interpreter that
 * ran inline code — once per program, after the paths, a record line and never a refusal — and the pane does not
 * count that line as a file.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { touchedLine } from '../mods/omelette-fleet/hooks/guard.mjs';

const ID = 'abcdef0123456789';
const NOTE = (program) => `- (${program} ran inline code: files it wrote are not listed — compare git status)`;

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-touched116-')));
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
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const useLine = (id, command) => JSON.stringify({ type: 'assistant', isSidechain: true, agentId: ID, message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });

function record(s, commands) {
  const transcript = join(s.subagents, `agent-${ID}.jsonl`);
  writeFileSync(transcript, `${commands.map((command, k) => useLine(`b${k}`, command)).join('\n')}\n`);
  const r = fire({ hook_event_name: 'SubagentStop', cwd: s.proj, agent_id: ID, agent_type: 'omelette-coder', agent_transcript_path: transcript }, s.proj, s.env);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, '');
  assert.equal(r.err, '');
  return readFileSync(join(s.proj, '.omelette', 'reports', `touched-omelette-coder-${ID.slice(0, 8)}.md`), 'utf8');
}

test('touched: an interpreter that ran inline code is one line per program, after the paths; a script or a module run is none', () => {
  const text = record(sandbox(), [
    `python3 -c "open('.omelette/backlog.md','w')"`,
    `node -e "require('fs').writeFileSync('x.txt','')"`,
    "python3 - <<'EOF'\nprint(1)\nEOF",
    "perl -pe 's/a/b/' f.txt",
    "timeout 5 ruby -e 'puts 1'",
    "osascript -e 'beep'",
    'echo x > a.txt',
    'node script.js',
    'python3 -m pytest',
    "bun <<'EOF'\nconsole.log(1)\nEOF",
  ]);
  assert.deepEqual(text.split('\n').filter((l) => l.startsWith('- ')), [
    '- a.txt (bash write)',
    NOTE('python3'), NOTE('node'), NOTE('perl'), NOTE('ruby'), NOTE('osascript'), NOTE('bun'),
  ], text);
  assert.ok(text.endsWith(`${NOTE('bun')}\n\ntool calls: 10 (Bash: 10)\n`), text);
  assert.ok(record(sandbox(), ['python3 -c "print(1)"']).endsWith(`${NOTE('python3')}\n\ntool calls: 1 (Bash: 1)\n`), 'no path: the line alone');
});

test('touched: inline code is never refused on its own — the record line is the whole of it', () => {
  const s = sandbox();
  writeFileSync(join(s.proj, '.omelette', 'backlog.md'), '# backlog\n');
  for (const command of [`python3 -c "open('.omelette/backlog.md','w')"`, `node -e "require('fs').writeFileSync('.omelette/backlog.md','')"`]) {
    for (const agent of [undefined, 'omelette-coder']) {
      const r = fire({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) }, s.proj, s.env);
      assert.equal(r.code, 0, `${command} (${agent || 'main thread'}): ${r.err}`);
    }
  }
});

test('the pane counts the record\'s files, not its interpreter lines', () => {
  const text = `# touched — omelette-coder ${ID}\n\ntranscript: t\n\n- a.txt (bash write)\n${NOTE('python3')}\n${NOTE('node')}\n\ntool calls: 3 (Bash: 3)\n`;
  assert.equal(touchedLine('r.md', text), 'touched: r.md — 1 file');
});
