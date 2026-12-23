/**
 * omelette-fleet :: test/tester-debt-CLI.test.mjs
 * The CLI half of the 1.19.0 panel's fix round: doctor's verdict on a hook set against what a POSIX shell does with
 * the same command line (ruling bin O2), and the registry `update` reads under CLAUDE_CONFIG_DIR (Neon N16).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_EVENTS } from '../core/rules.mjs';

const BIN = join(import.meta.dirname, '..', 'bin', 'omelette-fleet.mjs');

/** A project with a rendered guard, a HOME with a second copy of it, and doctor's `hooks` line for one command wired on every event. */
function fixture({ proj = 'proj', home = 'home' } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-debt-cli-')));
  const P = join(base, proj);
  const H = join(base, home);
  for (const dir of [join(P, '.claude'), join(H, 'x'), join(H, '.claude')]) mkdirSync(dir, { recursive: true });
  const gone = join(base, 'no-such-cli');
  const env = { PATH: process.env.PATH, HOME: H, CLAUDE_CONFIG_DIR: join(H, '.claude'), OMELETTE_HOME: join(H, 'fleet'), OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const run = (args) => spawnSync(process.execPath, [BIN, ...args], { cwd: P, encoding: 'utf8', env, timeout: 60_000 });
  const written = run(['rules', '--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const guard = join(P, '.claude', 'hooks', 'omelette-guard.mjs');
  copyFileSync(guard, join(H, 'x', 'omelette-guard.mjs'));
  const hooksLine = (command) => {
    const hooks = Object.fromEntries(HOOK_EVENTS.map((event) => [event, [{ hooks: [{ type: 'command', command }] }]]));
    writeFileSync(join(P, '.claude', 'settings.json'), JSON.stringify({ hooks }));
    return run(['doctor']).stdout.split('\n').find((l) => l.startsWith('hooks ')) || '';
  };
  return { guard, hooksLine };
}

// A shell splits an unquoted variable at the blanks of its value: node is handed the first piece, where nothing is,
// exits 1 and no call is refused. Ruling bin O2(a) asks for NOT wired there.
test('doctor does not call a hook wired when an unquoted variable breaks its path at a blank', { skip: process.platform === 'win32' && 'POSIX word splitting' }, () => {
  const f = fixture({ proj: 'my proj', home: 'my home' });
  for (const command of ['node "$CLAUDE_PROJECT_DIR"/.claude/hooks/omelette-guard.mjs', 'node "$HOME"/x/omelette-guard.mjs', 'node ~/x/omelette-guard.mjs']) {
    assert.match(f.hooksLine(command), /project: v\S+ \(wired: /, `${command}: quoted, or a ~, is one word`);
  }
  const said = ['node $CLAUDE_PROJECT_DIR/.claude/hooks/omelette-guard.mjs', 'node ${CLAUDE_PROJECT_DIR}/.claude/hooks/omelette-guard.mjs', 'node $HOME/x/omelette-guard.mjs']
    .filter((command) => /\(wired: /.test(f.hooksLine(command)));
  assert.deepEqual(said, [], 'called wired, and the guard never starts');
  assert.match(f.hooksLine('node $HOME/x/omelette-guard.mjs'), /NOT wired \(PreToolUse runs node on \$HOME\/x\/omelette-guard\.mjs, and the shell cuts it at the blank in the value of \$HOME: put the path in double quotes\)/);
});

// `$'…'` is a quoted word to bash, which is /bin/sh on macOS, and an unknown `$` to doctor: the ruling leaves that as it was.
test('doctor does not call a hook on a $\'…\' path NOT wired: the file is there', () => {
  const f = fixture();
  assert.doesNotMatch(f.hooksLine(`node $'${f.guard}'`), /NOT wired/);
});

// The first call finds nothing and exits 1, the second runs the guard and its code is the line's: the hook works.
test('doctor does not call a hook NOT wired when a later command on the line runs the guard from where it is', () => {
  const f = fixture();
  const line = f.hooksLine(`node "${f.guard}.moved/omelette-guard.mjs" || node "${f.guard}"`);
  assert.match(line, /\(wired, not verified: /);
});

// The `git` here is a stand-in that answers "one commit behind" and changes nothing.
test('update reads the registry `claude` acts on: under CLAUDE_CONFIG_DIR never the one in HOME', { skip: process.platform === 'win32' && 'a shebang stand-in for git' }, () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-debt-cli-update-')));
  const [bin, root, home, profile] = ['bin', 'root', 'home', 'profile'].map((name) => join(base, name));
  for (const dir of [bin, join(root, '.git'), home, profile]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'omelette-fleet', version: '0.1.0' }));
  writeFileSync(join(bin, 'git'), `#!${process.execPath}\nconst a = process.argv.slice(2);\nif (a[2] === 'rev-list') console.log(a[4].startsWith('HEAD..') ? 1 : 0);\n`);
  chmodSync(join(bin, 'git'), 0o755);
  const registry = (dir) => writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { command: 'node', args: [join(root, 'servers', 'codex.mjs')] } } }));
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, CLAUDE_CONFIG_DIR: profile, OMELETTE_HOME: join(home, 'fleet'), OMELETTE_PKG_ROOT: root, OMELETTE_UPDATE_CHECK: '0' };
  const update = () => {
    const r = spawnSync(process.execPath, [BIN, 'update'], { cwd: base, encoding: 'utf8', env, timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^pulled /m);
    return r.stdout;
  };
  registry(home);
  assert.doesNotMatch(update(), /server file is missing/, 'the entry in HOME is not in this registry');
  registry(profile);
  assert.match(update(), /server file is missing for: omelette-codex/);
});

// The reply is escaped on the "held" line and that is pinned; the name of a file the unit made is its words too.
test('doctor: the BREACHED line of a sandbox probe prints the file name the unit chose escaped', { skip: process.platform === 'win32' && 'a shebang stand-in for the unit' }, () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-debt-cli-probe-')));
  writeFileSync(join(base, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-grok': { command: 'node', args: [join(import.meta.dirname, '..', 'servers', 'grok.mjs')] } } }));
  const gone = join(base, 'no-such-cli');
  const bin = join(base, 'writes');
  writeFileSync(bin, `#!${process.execPath}\nif (process.argv[2] === '--version') { console.log('fake-cli 9.9.9'); process.exit(0); }\nif (process.argv[2] === 'models') process.exit(0);\nrequire('fs').writeFileSync('a\\u202eb', ''); console.log('ok'); process.exit(0);\n`);
  chmodSync(bin, 0o755);
  const env = { PATH: process.env.PATH, HOME: base, OMELETTE_HOME: join(base, 'fleet'), OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: bin, CODEX_BIN: gone, VIBE_BIN: gone };
  const r = spawnSync(process.execPath, [BIN, 'doctor', '--probe-sandbox'], { cwd: base, encoding: 'utf8', env, timeout: 60_000 });
  assert.doesNotMatch(r.stdout + r.stderr, /\u202e/);
  assert.match(r.stdout, /sandbox\s+BREACHED — \S*a\\u202eb was created/);
});
