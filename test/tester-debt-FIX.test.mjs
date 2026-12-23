/**
 * omelette-fleet :: test/tester-debt-FIX.test.mjs
 * The tester's rows for the debt plan's last fixes (4f1153b..e518263): a hook's node doctor cannot name, a capped stderr
 * that is one line, a `.git/HEAD` git goes past, and a cd the walk does not follow. The rendered guard answers the
 * events; nothing a row spells is run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { runProcess } from '../core/spawn.mjs';

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-fix-')));
const BIN = join(import.meta.dirname, '..', 'bin', 'omelette-fleet.mjs');

function put(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

test('doctor: a node named by a path doctor does not expand is not verified, in the shell form and with args', () => {
  const dir = fresh();
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const gone = join(dir, 'no-such-cli');
  const env = { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const run = (args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, encoding: 'utf8', env, timeout: 30000 });
  assert.equal(run(['rules', '--hooks']).status, 0);
  const script = '"$CLAUDE_PROJECT_DIR"/.claude/hooks/omelette-guard.mjs';
  const events = ['PreToolUse', 'PreCompact', 'SessionStart', 'SubagentStop'];
  const hooksLine = (hook) => {
    put(join(proj, '.claude', 'settings.json'), JSON.stringify({ hooks: Object.fromEntries(events.map((e) => [e, [{ hooks: [{ type: 'command', ...hook }] }]])) }));
    return run(['doctor']).stdout.split('\n').find((l) => l.startsWith('hooks ')) || '';
  };
  // Which node each of these starts, and whether one is there, doctor cannot say.
  for (const hook of [
    { command: `"$NVM_BIN/node" ${script}` },
    { command: `"\${VOLTA_HOME}/bin/node" ${script}` },
    { command: `~no-such-user/bin/node ${script}` },
    { command: '$HOME/no-such/node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/omelette-guard.mjs'] },
  ]) {
    assert.match(hooksLine(hook), /\(wired, not verified: PreToolUse, PreCompact, SessionStart, SubagentStop/, JSON.stringify(hook));
  }
});

test('a stderr past its cap that is one line with its newline is not thrown away', async () => {
  const code = "process.stderr.write('word '.repeat(2000) + 'the reason\\n')";
  const { stderr } = await runProcess({ bin: process.execPath, args: ['-e', code] });
  assert.ok(stderr.endsWith('word the reason\n'), `kept: ${JSON.stringify(stderr.slice(-40))}`);
});

test('a .git whose HEAD has a blank git does not take is gone past: the project above is still read', () => {
  const dir = fresh();
  const guard = join(dir, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const outer = join(dir, 'outer');
  const inner = join(outer, 'inner');
  for (const at of [outer, inner]) for (const name of ['refs', 'objects']) mkdirSync(join(at, '.git', name), { recursive: true });
  put(join(outer, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  put(join(outer, '.omelette', 'backlog.md'), '# backlog\n');
  const answer = (head) => {
    put(join(inner, '.git', 'HEAD'), head);
    const r = spawnSync(process.execPath, [guard], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: inner, tool_input: { command: 'git stash -a' } }),
      encoding: 'utf8', env: { ...process.env, HOME: dir }, timeout: 20000,
    });
    return r.status;
  };
  assert.equal(answer('ref: refs/heads/main\n'), 0, 'git stops here');
  // git's blanks are the space, the tab, the CR and the newline (run on 2.54: past this .git, the outer backlog stashed).
  assert.equal(answer('ref:\vrefs/heads/main\n'), 2);
});

test('a cd the walk does not follow, with no other cd beside it, leaves the wide reading', () => {
  const dir = fresh();
  const guard = join(dir, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const outer = join(dir, 'outer');
  const inner = join(outer, 'inner');
  for (const at of [outer, inner]) {
    for (const name of ['refs', 'objects']) mkdirSync(join(at, '.git', name), { recursive: true });
    put(join(at, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  }
  put(join(outer, '.omelette', 'backlog.md'), '# backlog\n');
  mkdirSync(join(outer, 'src'));
  symlinkSync(join(outer, 'src'), join(inner, 'lnk')); // zsh takes both forms below into the outer repository
  for (const command of ['noglob cd lnk; git stash -a', 'repeat 1 cd lnk; git clean -fdx :/']) {
    const r = spawnSync(process.execPath, [guard], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: inner, tool_input: { command } }),
      encoding: 'utf8', env: { ...process.env, HOME: dir }, timeout: 20000,
    });
    assert.equal(r.status, 2, command);
  }
});
