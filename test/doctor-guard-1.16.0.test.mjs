/**
 * omelette-fleet :: test/doctor-guard-1.16.0.test.mjs
 * 1.16.0 T6.2 and T9's rider (spec .omelette/specs/2026-12-13-guard-pass-design.md): doctor's guard line names the
 * fence tools — Write, Edit, NotebookEdit — no PreToolUse entry matches, and the mod's `enabledPlugins` is read from
 * the project's settings.local.json and settings.json before the user's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = join(import.meta.dirname, '..', 'bin', 'omelette-fleet.mjs');
const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-doctor116-')));
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const env = { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' };
  const run = (args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, encoding: 'utf8', env });
  const written = run(['rules', '--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const lines = written.stdout.split('\n');
  const at = lines.indexOf('{ "hooks": {');
  const snippet = JSON.parse(lines.slice(at, at + 6).join('\n'));
  const command = snippet.hooks.PreToolUse[0].hooks[0].command;
  const group = (matcher) => ({ ...(matcher === undefined ? {} : { matcher }), hooks: [{ type: 'command', command }] });
  const projectSettings = join(proj, '.claude', 'settings.json');
  const settings = (preToolUse, extra = {}) => writeFileSync(projectSettings, JSON.stringify({ hooks: { ...snippet.hooks, PreToolUse: preToolUse }, ...extra }));
  const guardLine = () => run(['doctor']).stdout.split('\n').find((l) => l.startsWith('guard ')) || '';
  return { dir, proj, group, settings, guardLine };
}

test('doctor: the guard line names the fence tools no PreToolUse entry matches', () => {
  const f = fixture();
  for (const [groups, line] of [
    [[f.group('Bash|Write|Edit|NotebookEdit')], 'settings hook wired (PreToolUse Bash|Write|Edit|NotebookEdit, SubagentStop)'],
    [[f.group()], 'settings hook wired (PreToolUse *, SubagentStop)'],
    [[f.group('Bash|Write')], 'settings hook wired (PreToolUse Bash|Write — Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
    [[f.group('Bash|Write|Edit')], 'settings hook wired (PreToolUse Bash|Write|Edit — NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
    [[f.group('Bash'), f.group('Write')], 'settings hook wired (PreToolUse Bash, PreToolUse Write — Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
    [[f.group('Bash|Write'), f.group('Edit|NotebookEdit')], 'settings hook wired (PreToolUse Bash|Write, SubagentStop)'],
    [[f.group('Write')], 'settings hook not wired (PreToolUse Write — Bash, Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)'],
  ]) {
    f.settings(groups);
    assert.equal(f.guardLine(), `guard         ${line}`, JSON.stringify(groups.map((g) => g.matcher)));
  }
});

test('doctor: the mod is read from the project\'s settings.local.json, then its settings.json, then the user\'s', () => {
  const f = fixture();
  const all = [f.group('Bash|Write|Edit|NotebookEdit')];
  f.settings(all);
  const user = join(f.dir, '.claude');
  mkdirSync(join(user, 'plugins'), { recursive: true });
  writeFileSync(join(user, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'omelette-fleet@omelette-fleet': [{ scope: 'user', version: PKG_VERSION }] } }));
  const enabled = ` · mod omelette-fleet enabled, installed ${PKG_VERSION} — the mod answers first`;
  const disabled = ` · mod omelette-fleet installed ${PKG_VERSION}, not enabled — the second delivery is absent`;
  const plugins = (value) => ({ enabledPlugins: { 'omelette-fleet@omelette-fleet': value } });
  const local = join(f.proj, '.claude', 'settings.local.json');

  writeFileSync(join(user, 'settings.json'), JSON.stringify(plugins(true)));
  assert.ok(f.guardLine().endsWith(enabled), `the user's alone: ${f.guardLine()}`);
  writeFileSync(local, JSON.stringify(plugins(false)));
  assert.ok(f.guardLine().endsWith(disabled), `the project's local false wins over the user's true: ${f.guardLine()}`);
  writeFileSync(join(user, 'settings.json'), JSON.stringify(plugins(false)));
  writeFileSync(local, JSON.stringify(plugins(true)));
  assert.ok(f.guardLine().endsWith(enabled), `the project's local true wins over the user's false: ${f.guardLine()}`);
  writeFileSync(local, '{}');
  writeFileSync(join(user, 'settings.json'), JSON.stringify(plugins(true)));
  f.settings(all, plugins(false));
  assert.ok(f.guardLine().endsWith(disabled), `the project's settings.json before the user's: ${f.guardLine()}`);
  f.settings(all, { enabledPlugins: { 'other@x': true } });
  assert.ok(f.guardLine().endsWith(enabled), `a project file naming another plugin falls through to the user's: ${f.guardLine()}`);
});
