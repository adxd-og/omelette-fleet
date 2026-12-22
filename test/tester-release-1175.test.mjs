/**
 * omelette-fleet :: test/tester-release-1175.test.mjs
 * 1.17.5's fix round, what its own tests leave open: the printed restore command
 * over a fleet home that needs quoting, the values taken out of `claude`'s own
 * message, a `claude` that outlives a signal, and a killed Grok run that had
 * already said end_turn.
 *
 * HOME, OMELETTE_HOME and the `claude` on PATH are the test's own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { interpretGrok } from '../units/grok/adapter.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const serverOf = (unit) => join(ROOT, 'servers', `${unit}.mjs`);
const POSIX = { skip: process.platform === 'win32' && 'a shebang and a POSIX shell' };

/**
 * A home with `entry` registered as omelette-codex and a fake `claude` that edits
 * that registry. CLAUDE_FAILS names a verb it refuses; with CLAUDE_ECHOES the
 * refusal repeats every value of `env` it was given. CLAUDE_HOLDS names a verb it
 * sits on for 4.8 s, then does, and says so in `finished`. CLAUDE_FAILS_LATE
 * names a verb it does and then exits 1 over.
 */
function sandbox(entry, fleet = 'fleet') {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-1175-'));
  const s = { dir, home: join(dir, fleet), registry: join(dir, '.claude.json'), held: join(dir, 'held'), finished: join(dir, 'finished') };
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'claude'), [
    `#!${process.execPath}`,
    "const fs = require('fs');",
    `const file = ${JSON.stringify(s.registry)};`,
    "const [, verb, , , name, json] = process.argv.slice(2);",
    'const holds = process.env.CLAUDE_HOLDS === verb;',
    `if (holds) { fs.writeFileSync(${JSON.stringify(s.held)}, ''); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4800); fs.writeFileSync(${JSON.stringify(s.finished)}, ''); }`,
    "if (process.env.CLAUDE_FAILS === verb) { console.error('claude refused' + (process.env.CLAUDE_ECHOES ? ': ' + Object.values(JSON.parse(json).env).join(' / ') : '')); process.exit(1); }",
    "const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));",
    "if (verb === 'remove') { if (!cfg.mcpServers[name]) process.exit(1); delete cfg.mcpServers[name]; }",
    "else cfg.mcpServers[name] = verb === 'add-json' ? JSON.parse(json) : { type: 'stdio' };",
    'fs.writeFileSync(file, JSON.stringify(cfg));',
    'if (process.env.CLAUDE_FAILS_LATE === verb) process.exit(1);',
  ].join('\n'));
  chmodSync(join(dir, 'bin', 'claude'), 0o755);
  writeFileSync(s.registry, JSON.stringify({ mcpServers: { 'omelette-codex': entry } }));
  return s;
}

const envOf = (s, more = {}) => ({ HOME: s.dir, OMELETTE_HOME: s.home, PATH: join(s.dir, 'bin'), ...more });
const cli = (s, env = {}) => spawnSync(process.execPath, [BIN, 'install', '--units', 'codex', '--force'], { cwd: s.dir, encoding: 'utf8', timeout: 20_000, env: envOf(s, env) });
const sh = (s, line) => spawnSync('/bin/sh', ['-c', line], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s, { PATH: `${join(s.dir, 'bin')}:/bin` }) });
const registered = (s) => JSON.parse(readFileSync(s.registry, 'utf8')).mcpServers['omelette-codex'];
const entry = (more) => ({ type: 'stdio', command: 'node', args: [serverOf('codex')], ...more });

test('the printed restore command pastes over a fleet home with a space, a single quote and a $ in its path', POSIX, () => {
  const was = entry({ env: { TOKEN: 's3cret-value' }, timeout: 5000 });
  const s = sandbox(was, "o'neil fleet $(x) `y`");
  const r = cli(s, { CLAUDE_FAILS: 'add-json' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const lines = r.stdout.split('\n');
  const at = lines.findIndex((l) => /the old entry is gone — restore it with:$/.test(l));
  assert.ok(at > 0, r.stdout);
  const paste = sh(s, lines[at + 1]);
  assert.equal(paste.status, 0, paste.stderr);
  assert.deepEqual(registered(s), was);

  // By hand, with no `claude` on PATH: the two printed lines, pasted once it is there.
  const byHand = cli(s, { PATH: join(s.dir, 'nothing-here') });
  const commands = byHand.stdout.split('\n').filter((l) => /^ {2}claude mcp /.test(l));
  assert.equal(commands.length, 2, byHand.stdout);
  for (const line of commands) assert.equal(sh(s, line).status, 0, line);
  assert.deepEqual(registered(s), was);
});

test('an entry with a `timeout` and no variable of its own is copied too: a failed `add` keeps the copy and restores from it', POSIX, () => {
  const was = entry({ env: {}, timeout: 5000 });
  const s = sandbox(was);
  const r = cli(s, { CLAUDE_FAILS: 'add-json' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const copy = join(s.home, 'install-restore', 'omelette-codex.json');
  assert.ok(r.stdout.includes(`claude mcp add-json -s user omelette-codex "$(cat '${copy}')"`), r.stdout);
  assert.deepEqual(JSON.parse(readFileSync(copy, 'utf8')), was);
});

test('a `remove` that took the entry away and still exited 1 is a remove: the failed `add` after it keeps the copy and prints the restore', POSIX, () => {
  const was = entry({ env: { TOKEN: 's3cret-value' } });
  const s = sandbox(was);
  const r = cli(s, { CLAUDE_FAILS_LATE: 'remove', CLAUDE_FAILS: 'add-json' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /the old entry is gone — restore it with:\n/);
  assert.deepEqual(JSON.parse(readFileSync(join(s.home, 'install-restore', 'omelette-codex.json'), 'utf8')), was);
});

test('no value `claude` repeats survives in the shown message: one with regex characters, one that begins another, one of several lines', POSIX, () => {
  const env = {
    ODD: 'tok.en+(x[', // unescaped in a pattern, this one is no pattern at all
    HALF: 'abcdefgh',
    WHOLE: 'abcdefgh-TAIL-of-the-longer-one',
    PEM: 'BEGINKEY\nMIIsecretbody\nENDKEY',
  };
  const s = sandbox(entry({ env }));
  const r = cli(s, { CLAUDE_FAILS: 'add-json', CLAUDE_ECHOES: '1' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /FAILED \(exit 1\): claude refused: … \/ … \/ … \/ …\n/);
  assert.match(r.stdout, /restore it with:/);
  assert.doesNotMatch(r.stdout + r.stderr, /tok\.en|abcdefgh|TAIL|BEGINKEY|MIIsecret/);
});

test('a `claude` still running 3 s after a signal is killed: the command that restores the entry is printed, the exit code is the signal\'s', POSIX, async () => {
  const s = sandbox(entry({ env: { TOKEN: 's3cret-value' } }));
  const child = spawn(process.execPath, [BIN, 'install', '--units', 'codex', '--force'], { cwd: s.dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, env: envOf(s, { CLAUDE_HOLDS: 'add-json' }) });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (c) => { out += c; });
  child.stderr.resume();
  const poll = setInterval(() => {
    if (!existsSync(s.held)) return;
    clearInterval(poll);
    child.kill('SIGTERM');
  }, 10);
  const code = await new Promise((resolve) => { child.on('close', (c) => { clearInterval(poll); resolve(c); }); });
  assert.equal(code, 143, out);
  assert.equal(existsSync(s.finished), false, '`claude` was left to run its 4.8 s out');
  assert.match(out, /restore it with:\n +claude mcp add-json -s user omelette-codex "\$\(cat /);
  assert.equal(registered(s), undefined);
});

test('a Grok run that was killed keeps every turn and is marked, though its last turn had said end_turn and it exited 0', () => {
  const whole = (text, stop_reason) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }], stop_reason } });
  const stdout = `${whole('narration', 'tool_use')}\n${whole('THE REPORT', 'end_turn')}\n`;
  // What core/spawn.mjs gives when the CLI left at 0 and a process kept its pipes until the bound.
  const out = interpretGrok({ stdout, stderr: '', code: 0, signal: null, killed: true, capped: false }, { jsonMode: true, timeoutS: 5 });
  assert.match(out.text, /^narration\n\nTHE REPORT\n\n\[grok: hard-killed after 5s/);
  assert.equal(out.partial, true);
});
