/**
 * omelette-fleet :: test/tester-debt-C4.test.mjs
 * C4 (with C3's fix round), the tester's rows: `next` where an `install` has
 * nothing left to change, a guard started bare through a home variable, and the
 * guard line under an OMELETTE_HOME that is not absolute.
 * HOME, OMELETTE_HOME and PATH are the test's own: no vendor CLI, no `gh`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const posix = process.platform !== 'win32';
const EVENTS = ['PreToolUse', 'PreCompact', 'SessionStart', 'SubagentStop'];

function sandbox() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-c4-')));
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const gone = join(dir, 'no-such-cli');
  const env = { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const run = (args, over = {}) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd: proj, encoding: 'utf8', env: { ...env, ...over }, timeout: 5000 });
    assert.equal(r.signal, null, `${args.join(' ')} timed out`);
    return r;
  };
  const line = (head, over) => run(['doctor'], over).stdout.split('\n').find((l) => l.startsWith(`${head} `)) || '';
  return { dir, proj, env, run, line };
}

const json = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
};

test('doctor: with every entry `install` could write already in the user scope, and .mcp.json shadowing them, `next` names .mcp.json', () => {
  const s = sandbox();
  // mistral's CLI is not there, so `install` skips it: nothing it does changes what runs here.
  const units = ['gemini', 'grok', 'codex'];
  const entries = (path) => ({ mcpServers: Object.fromEntries(units.map((u) => [`omelette-${u}`, { command: 'node', args: [path(u)] }])) });
  json(join(s.dir, '.claude.json'), entries((u) => join(ROOT, 'servers', `${u}.mjs`)));
  json(join(s.proj, '.mcp.json'), entries((u) => `/elsewhere/servers/${u}.mjs`));
  const next = s.line('next', { AGY_BIN: process.execPath, GROK_BIN: process.execPath, CODEX_BIN: process.execPath });
  assert.ok(next.includes(join(s.proj, '.mcp.json')), next);
});

test('doctor: the guard started with no `node` through `$HOME`, `${HOME}` or `~` is not wired, as under its full path', { skip: !posix && 'the executable bit' }, () => {
  const s = sandbox();
  assert.equal(s.run(['rules', '--global', '--hooks']).status, 0);
  for (const home of ['$HOME', '"${HOME}"', '~']) {
    const command = `${home}/.claude/hooks/omelette-guard.mjs`;
    json(join(s.dir, '.claude', 'settings.json'), { hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: 'command', command }] }]])) });
    assert.match(s.line('hooks'), /global: v\S+ \(NOT wired \(/, command);
  }
});

test('rules --global --hooks --remove under a config directory reached through a link drops the record under both names of the script', { skip: !posix && 'symlinks need privileges' }, () => {
  const s = sandbox();
  mkdirSync(join(s.dir, 'dotfiles'));
  symlinkSync(join(s.dir, 'dotfiles'), join(s.dir, 'link'));
  // The link is above the config directory: one that is itself a link is refused.
  const over = { CLAUDE_CONFIG_DIR: join(s.dir, 'link', 'claude') };
  const records = () => Object.keys(JSON.parse(readFileSync(join(s.env.OMELETTE_HOME, 'guards.json'), 'utf8')));
  assert.equal(s.run(['rules', '--global', '--hooks'], over).status, 0);
  assert.equal(records().length, 2, 'the link and the real path are both recorded');
  assert.equal(s.run(['rules', '--global', '--hooks', '--remove'], over).status, 0);
  assert.deepEqual(records(), []);
});

test('doctor: under an OMELETTE_HOME that is not absolute, a guards.json planted there records no guard', () => {
  const s = sandbox();
  assert.equal(s.run(['rules', '--hooks']).status, 0);
  const guard = join(s.proj, '.claude', 'hooks', 'omelette-guard.mjs');
  json(join(s.dir, '.claude', 'settings.json'), { enabledPlugins: { 'omelette-fleet@omelette-fleet': true } });
  json(join(s.dir, '.claude', 'plugins', 'installed_plugins.json'), { plugins: { 'omelette-fleet@omelette-fleet': [{ version }] } });
  json(join(s.proj, 'fh', 'guards.json'), { [guard]: { sha256: createHash('sha256').update(readFileSync(guard)).digest('hex'), version } });
  // The mod itself reads no record under such a home, so it runs no guard.
  const line = s.line('guard', { OMELETTE_HOME: 'fh' });
  assert.ok(!line.includes('the mod answers first'), line);
});
