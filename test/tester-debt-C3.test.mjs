/**
 * omelette-fleet :: test/tester-debt-C3.test.mjs
 * C3, the tester's rows: what `doctor` reads in a hook's command where the
 * other rows do not look, and the guard line over a guards.json that does not
 * read, with the mod, with the home copy alone and from a subdirectory.
 * HOME, OMELETTE_HOME and PATH are the test's own: no vendor CLI, no `gh`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const posix = process.platform !== 'win32';

function sandbox(name = 'proj') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-c3-')));
  const proj = join(dir, name);
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const gone = join(dir, 'no-such-cli');
  const env = { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const run = (args, cwd = proj) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env, timeout: 5000 });
    assert.equal(r.signal, null, `${args.join(' ')} timed out`);
    return r;
  };
  const line = (head, cwd) => run(['doctor'], cwd).stdout.split('\n').find((l) => l.startsWith(`${head} `)) || '';
  return { dir, proj, env, run, line };
}

/** The `hooks` object `rules --hooks` printed. */
function snippetOf(stdout) {
  const lines = stdout.split('\n');
  const start = lines.indexOf('{ "hooks": {');
  assert.ok(start >= 0, `no snippet in:\n${stdout}`);
  for (let end = start + 1; end <= lines.length; end++) {
    try { return JSON.parse(lines.slice(start, end).join('\n')); } catch { /* keep growing */ }
  }
  throw new Error(`no parseable snippet in:\n${stdout}`);
}

/** `rules --hooks` at a scope, its snippet merged into that scope's settings.json. */
function wire(s, args = [], settingsDir = join(s.proj, '.claude')) {
  const r = s.run(['rules', ...args, '--hooks']);
  assert.equal(r.status, 0, r.stderr);
  const snippet = snippetOf(r.stdout);
  mkdirSync(settingsDir, { recursive: true });
  writeFileSync(join(settingsDir, 'settings.json'), JSON.stringify(snippet));
  return snippet;
}

test('doctor: the printed snippet of a project whose path holds a quote, a space and a `$` is wired', { skip: !posix && 'POSIX quoting' }, () => {
  const s = sandbox("it's a $HOME; (project) #1");
  wire(s);
  assert.match(s.line('hooks'), /\(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/);
  assert.match(s.line('guard'), /^guard {9}settings hook wired \(/);
});

test('doctor: another script whose name ends in the guard\'s is not the guard, and a name in a comment or echoed before `||` wires nothing', () => {
  const s = sandbox();
  const printed = wire(s);
  const through = (command) => {
    writeFileSync(join(s.proj, '.claude', 'settings.json'), JSON.stringify({ hooks: Object.fromEntries(Object.entries(printed.hooks)
      .map(([event, groups]) => [event, groups.map((g) => ({ ...g, hooks: [{ type: 'command', command }] }))])) }));
    return s.line('hooks');
  };
  assert.match(through('node /opt/disabled-omelette-guard.mjs'), /\(wired, not verified: /);
  for (const command of ['node /opt/other.mjs # was omelette-guard.mjs', 'echo omelette-guard.mjs is off || true']) {
    assert.match(through(command), /\(NOT wired /, command);
  }
});

test('doctor: over a guards.json that does not read, an enabled mod is said to run no guard, and no advice comes before the file', () => {
  const s = sandbox();
  wire(s);
  const user = join(s.dir, '.claude');
  mkdirSync(join(user, 'plugins'), { recursive: true });
  writeFileSync(join(user, 'settings.json'), JSON.stringify({ enabledPlugins: { 'omelette-fleet@omelette-fleet': true } }));
  writeFileSync(join(user, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'omelette-fleet@omelette-fleet': [{ version }] } }));
  writeFileSync(join(s.dir, 'guards.json'), '[]');
  const guard = s.line('guard');
  assert.ok(guard.includes(` · mod omelette-fleet enabled, installed ${version} — the mod runs no guard · ${join(s.dir, 'guards.json')} is not a JSON object, `), guard);
  assert.ok(guard.indexOf('rules --hooks') > guard.indexOf('guards.json'), guard);
});

test('doctor: the guards.json advice renders the copy that is there — the home one with --global, the project one in the project\'s root', () => {
  const home = sandbox();
  wire(home, ['--global'], join(home.dir, '.claude'));
  writeFileSync(join(home.dir, 'guards.json'), '{');
  assert.ok(home.line('guard').endsWith(': fix the file, or remove it and run omelette-fleet rules --global --hooks'), home.line('guard'));
  // `next` names the same command, and both where both copies are.
  writeFileSync(join(home.dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { command: 'node', args: [join(ROOT, 'servers', 'codex.mjs')] } } }));
  assert.ok(home.line('next').endsWith(' is not valid JSON: fix the file, or remove it and run omelette-fleet rules --global --hooks'), home.line('next'));
  home.run(['rules', '--hooks']);
  assert.ok(home.line('next').endsWith(' and run omelette-fleet rules --hooks in each project and omelette-fleet rules --global --hooks'), home.line('next'));

  const s = sandbox();
  wire(s);
  writeFileSync(join(s.dir, 'guards.json'), '{');
  mkdirSync(join(s.proj, '.git'));
  const sub = join(s.proj, 'sub');
  mkdirSync(join(sub, '.claude'), { recursive: true });
  writeFileSync(join(sub, '.claude', 'settings.json'), readFileSync(join(s.proj, '.claude', 'settings.json')));
  const guard = s.line('guard', sub);
  assert.ok(guard.endsWith(`: fix the file, or remove it and run omelette-fleet rules --hooks in ${s.proj}`), guard);
});
