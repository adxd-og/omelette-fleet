// Tester's rows for the joined tree of audit wave 3 (tasks I, G, J, L, M), 986b9c9..6ab3b70.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const posix = process.platform !== 'win32';

/** `install --units codex` over an entry whose env holds TOKEN, or a bare one for null, with a `claude` whose add fails saying `stderr(json)`. */
function failedAdd(token, stderrOf) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-a3j-')));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'claude'), [
    `#!${process.execPath}`,
    'if (process.argv[3] === "remove") process.exit(0);',
    `process.stderr.write((${stderrOf})(process.argv[7]));`,
    'process.exitCode = 1;',
  ].join('\n'));
  chmodSync(join(dir, 'bin', 'claude'), 0o755);
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { type: 'stdio', command: 'node', args: ['/elsewhere/codex.mjs'], env: token === null ? {} : { TOKEN: token } } } }));
  const r = spawnSync(process.execPath, [BIN, 'install', '--units', 'codex', '--force'], {
    cwd: dir, encoding: 'utf8', timeout: 5000, maxBuffer: 16 * 1024 * 1024,
    env: { PATH: join(dir, 'bin'), HOME: dir, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0' },
  });
  assert.equal(r.status, 1, r.stdout.slice(0, 600));
  return r.stdout + r.stderr;
}

// The CLI keeps the last 8192 characters of a child's stderr: a message longer than that starts wherever the cut fell.
// A value the cut goes through is no longer the whole value, and is printed (spec, task L: no variable's value is
// printed on any path).
const TOKEN = Array.from({ length: 16 }, (_, i) => `k${i}Zq9x`).join('');

test('a claude message longer than the stderr tail does not print the rest of a value the cut went through', { skip: !posix && 'a shebang' }, () => {
  // Twenty characters of the value fall off the front; the lines after the echo are what pushes them off.
  const out = failedAdd(TOKEN, `(json) => {
    const after = json.length - json.indexOf(${JSON.stringify(TOKEN)}) - 20;
    return 'Invalid configuration: ' + json + '\\n' + '    at claude\\n'.repeat(1000).slice(0, 8192 - after - 1);
  }`);
  assert.equal(out.includes(TOKEN.slice(-32)), false, out.split('\n').find((l) => l.includes('FAILED'))?.slice(0, 300));
});

test('a value longer than the stderr tail, repeated by claude, is not printed in part', { skip: !posix && 'a shebang' }, () => {
  const long = TOKEN.repeat(200);
  const out = failedAdd(long, `(json) => 'Invalid configuration: ' + json + '\\n'`);
  assert.equal(out.includes(TOKEN), false, out.split('\n').find((l) => l.includes('FAILED'))?.slice(0, 300));
});

test('a claude that fails on stdout alone, past the output cap, does not print the rest of a value the cut went through', { skip: !posix && 'a shebang' }, () => {
  // Of stdout the CLI keeps the last 400000 characters: twenty of the value's fall off the front.
  const out = failedAdd(TOKEN, `() => { process.stdout.write(${JSON.stringify(TOKEN)}.padEnd(400020, '.')); return ''; }`);
  assert.match(out, /FAILED/);
  assert.equal(out.includes(TOKEN.slice(-32)), false, out.split('\n').find((l) => l.includes('FAILED'))?.slice(0, 300));
});

test('over a bare entry a claude message past either cap is shown, from its first whole word or line on', { skip: !posix && 'a shebang' }, () => {
  // Past the stderr cap, then past the output cap on stdout alone.
  assert.match(failedAdd(null, `() => 'E'.repeat(9000) + ' the end'`), /FAILED \(exit 1\): the end$/m);
  assert.match(failedAdd(null, `() => { process.stdout.write('z\\n'.repeat(210000)); return ''; }`), /FAILED \(exit 1\): z$/m);
});

// ─── what `claude` says over an entry with values ────────────────────────────

test('a re-serialised echo of values with regex characters, one inside another, and non-ASCII with quotes is not shown', { skip: !posix && 'a shebang' }, () => {
  const env = {
    SHORT: 'p+w$(', // short, and no regular expression as it stands
    INNER: 'hunter2secret', // listed before the longer value that holds it
    OUTER: 'hunter2secret-and-more',
    UNI: 'ключ "от" дома', // claude's own JSON keeps the letters and escapes the quotes: not what it was handed
  };
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-a3j-')));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'claude'), [
    `#!${process.execPath}`,
    'if (process.argv[3] !== "add-json") process.exit(0);',
    'const env = JSON.parse(process.argv[7]).env;',
    'process.stderr.write(`refused ${JSON.stringify(env)} plain ${Object.values(env).join(" , ")} end of message\\n`);',
    'process.exitCode = 1;',
  ].join('\n'));
  chmodSync(join(dir, 'bin', 'claude'), 0o755);
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { type: 'stdio', command: 'node', args: ['/elsewhere/codex.mjs'], env } } }));
  const r = spawnSync(process.execPath, [BIN, 'install', '--units', 'codex', '--force'], {
    cwd: dir, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(dir, 'bin'), HOME: dir, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0' },
  });
  const line = (r.stdout + r.stderr).split('\n').find((l) => l.includes('FAILED'));
  assert.match(line ?? '', /FAILED \(exit 1\): claude's message is not shown/, r.stdout + r.stderr);
  for (const part of ['refused', 'end of message', 'p+w$(', 'hunter2secret', 'and-more', 'ключ', 'дома']) assert.equal((r.stdout + r.stderr).includes(part), false, `${part}: ${line}`);
});

// ─── the fleet home's spelling ───────────────────────────────────────────────

const fleetCli = (cwd, args, home) => spawnSync(process.execPath, [BIN, ...args], {
  cwd, encoding: 'utf8', timeout: 5000,
  env: { PATH: join(cwd, 'bin'), HOME: cwd, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0' },
});

test('a fleet home of slashes only is the root, never the directory the command runs in', { skip: !posix && 'POSIX paths' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-a3j-')));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 4321 } } }));
  for (const home of ['/', '//', '/.']) {
    const r = fleetCli(dir, ['show', 'codex'], home);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^fleet config\s+\/fleet\.config\.json/m, home);
    assert.doesNotMatch(r.stdout, /4321/, `${home}: the project's file was read as the fleet config`);
  }
});

test('a dangling fleet home written with //. is refused, and nothing is made at its end', { skip: !posix && 'POSIX links' }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-a3j-')));
  symlinkSync(join(dir, 'gone'), join(dir, 'home'));
  const r = fleetCli(dir, ['doctor'], `${join(dir, 'home')}//.`);
  assert.equal(existsSync(join(dir, 'gone')), false, 'doctor made the directory the link points at');
  assert.equal(r.status, 1, r.stdout.slice(0, 2000));
});
