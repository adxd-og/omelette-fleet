/**
 * omelette-fleet :: test/install-registrations.test.mjs
 * What the CLI does with the registrations Claude Code already holds (audit
 * 2026-12-22, cli #3, #5, #6 and the nit about a closed stdout): a re-run of
 * `install` keeps an entry's `env` and `timeout`, and takes them from the copy an
 * interrupted run left when the entry is gone, a `.claude.json` nobody can
 * read is an error and never "not registered", `call` waits as long as the tool
 * may take, and a reader that goes away ends a command between two steps.
 *
 * HOME, OMELETTE_HOME and the `claude` on PATH are the test's own. The fake
 * keeps a real registry: `mcp remove`, `mcp add` and `mcp add-json` edit the
 * `.claude.json` the real one would.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const serverOf = (unit) => join(ROOT, 'servers', `${unit}.mjs`);

const script = (path, lines) => {
  writeFileSync(path, [`#!${process.execPath}`, ...lines].join('\n'));
  chmodSync(path, 0o755);
  return path;
};

/** A home with a fake `claude` on PATH, vendor CLIs that answer a run after `vendorMs`, and `.claude.json` when `registry` is given. */
function sandbox(registry, { vendorMs = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-registrations-'));
  const s = { dir, registry: join(dir, '.claude.json'), log: join(dir, 'claude.log'), probed: join(dir, 'vendor.log'), copies: join(dir, 'copies.log'), held: join(dir, 'held'), go: join(dir, 'go') };
  mkdirSync(join(dir, 'bin'));
  script(join(dir, 'bin', 'claude'), [
    "const fs = require('fs'), path = require('path');",
    'const argv = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(s.log)}, JSON.stringify(argv) + '\\n');`,
    "const file = path.join(process.env.CLAUDE_CONFIG_DIR || process.env.HOME, '.claude.json');",
    "const cfg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};",
    'const servers = (cfg.mcpServers = cfg.mcpServers || {});',
    'const [, verb, , , name, ...rest] = argv;', // mcp <verb> -s user <name> …
    // The copy `install` keeps of the entry, as it is while this command runs; what is no such copy is not opened, or not logged.
    "const copy = path.join(process.env.OMELETTE_HOME, 'install-restore', name + '.json');",
    `try { if (fs.lstatSync(copy).isFile()) fs.appendFileSync(${JSON.stringify(s.copies)}, JSON.stringify([verb, (fs.lstatSync(copy).mode & 0o777).toString(8), (fs.lstatSync(path.dirname(copy)).mode & 0o777).toString(8), JSON.parse(fs.readFileSync(copy, 'utf8'))]) + '\\n'); } catch {}`,
    // Held until the test lets it go (3 s at most), then it does its work.
    `if (process.env.CLAUDE_HOLDS === verb) { fs.writeFileSync(${JSON.stringify(s.held)}, ''); for (let i = 0; i < 300 && !fs.existsSync(${JSON.stringify(s.go)}); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); }`,
    "const fail = (why) => { console.error(why); process.exit(1); };",
    "if ((process.env.CLAUDE_FAILS || '').split(',').includes(verb)) fail('claude cannot ' + verb + (process.env.CLAUDE_ECHOES ? ': ' + rest.join(' ') : ''));",
    "if (verb === 'remove') { if (!servers[name] && !process.env.CLAUDE_REMOVES_ANY) fail('No user-scoped MCP server found'); delete servers[name]; }",
    "else if (servers[name]) fail('already exists');",
    "else if (verb === 'add') servers[name] = { type: 'stdio', command: rest[1], args: rest.slice(2), env: {} };",
    "else if (verb === 'add-json') {",
    '  const entry = JSON.parse(rest[0]);',
    "  if (Object.values(entry.env || {}).some((v) => typeof v !== 'string')) fail('Invalid configuration: env');",
    "  if (entry.timeout !== undefined && typeof entry.timeout !== 'number') fail('Invalid configuration: timeout');",
    '  servers[name] = entry;',
    "} else fail('unexpected argv');",
    'fs.writeFileSync(file, JSON.stringify(cfg));',
  ]);
  s.vendor = script(join(dir, 'bin', 'vendor'), [
    'const a = process.argv.slice(2);',
    `require('fs').appendFileSync(${JSON.stringify(s.probed)}, a.join(' ') + '\\n');`,
    "if (a[0] === '--version') { console.log('codex-cli 99.0.0'); process.exit(0); }",
    "if (a[0] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }",
    "if (a[0] === 'debug') { console.log('{\"models\":[]}'); process.exit(0); }",
    "if (a[0] === 'models') { console.log('model-a'); process.exit(0); }",
    'setTimeout(() => {',
    "  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'the late answer' } }));",
    "  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }));",
    `}, ${vendorMs});`,
  ]);
  if (registry !== undefined) writeFileSync(s.registry, typeof registry === 'string' ? registry : JSON.stringify(registry));
  return s;
}

const envOf = (s, env) => ({
  PATH: `${join(s.dir, 'bin')}:/usr/bin:/bin`, HOME: s.dir, OMELETTE_HOME: join(s.dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0',
  AGY_BIN: s.vendor, GROK_BIN: s.vendor, CODEX_BIN: s.vendor, VIBE_BIN: s.vendor, ...env,
});

function cli(s, args, env = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: s.dir, encoding: 'utf8', timeout: 60_000, env: envOf(s, env) });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** The CLI with nobody reading its stdout — nor its stderr, with `deaf`. */
function unread(s, args, { env = {}, deaf = false } = {}) {
  const child = spawn(process.execPath, [BIN, ...args], { cwd: s.dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, env: envOf(s, env) });
  child.stdout.destroy();
  let err = '';
  if (deaf) child.stderr.destroy();
  else child.stderr.setEncoding('utf8').on('data', (c) => { err += c; });
  return new Promise((resolve) => { child.on('close', (code, signal) => resolve({ code, signal, err })); });
}

const claudeRan = (s) => (existsSync(s.log) ? readFileSync(s.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const serversOf = (s) => JSON.parse(readFileSync(s.registry, 'utf8')).mcpServers;
const entry = (unit, more = {}) => ({ type: 'stdio', command: 'node', args: [serverOf(unit)], ...more });
/** What is in the directory of the copies `install` keeps while it replaces an entry. */
const copiesIn = (s) => { const d = join(s.dir, 'fleet', 'install-restore'); return existsSync(d) ? readdirSync(d) : []; };
const copyOf = (s, unit) => join(s.dir, 'fleet', 'install-restore', `omelette-${unit}.json`);

// ─── install over an entry that is already there ─────────────────────────────

test('install over an entry with env and timeout keeps both and says so; a bare entry is registered as before', () => {
  const env = { OMELETTE_ALLOW_REPRO: '1', OMELETTE_HOME: "/srv/it's the fleet" };
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env, timeout: 1800000 }), 'omelette-grok': entry('grok', { env: {} }) } });
  const r = cli(s, ['install', '--units', 'codex,grok']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(serversOf(s), { 'omelette-grok': entry('grok', { env: {} }), 'omelette-codex': entry('codex', { env, timeout: 1800000 }) });
  assert.match(r.out, /registered omelette-codex .*\n +kept from the old entry: env OMELETTE_ALLOW_REPRO, OMELETTE_HOME · timeout$/m);
  assert.equal(r.out.match(/kept/g).length, 1, r.out);
  assert.doesNotMatch(r.out, /srv/, 'a value may be a secret: the line names the variable');
  assert.deepEqual(claudeRan(s).filter((a) => a.includes('omelette-grok')).map((a) => a[1]), ['remove', 'add']);
});

test('install over an entry of another checkout repoints it and keeps its env', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': { command: 'node', args: ['/elsewhere/servers/codex.mjs'], env: { OMELETTE_UPDATE_CHECK: '0' } } } });
  assert.equal(cli(s, ['install', '--units', 'codex']).code, 0);
  assert.deepEqual(serversOf(s)['omelette-codex'], entry('codex', { env: { OMELETTE_UPDATE_CHECK: '0' } }));
});

test('what `claude` would refuse in the entry is left out by name instead of failing the registration', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'a', N: 1, BAD: { x: 1 } }, timeout: '30m' }) } });
  const r = cli(s, ['install', '--units', 'codex']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(serversOf(s)['omelette-codex'], entry('codex', { env: { A: 'a', N: '1' } }));
  assert.match(r.out, /kept from the old entry: env A, N$/m);
  assert.match(r.out, /NOT kept, not valid in an entry: env BAD · timeout$/m);
  // Digits in quotes are no number to the client: what it ignored so far does not start to count.
  const quoted = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { timeout: '5000' }) } });
  assert.match(cli(quoted, ['install', '--units', 'codex']).out, /NOT kept, not valid in an entry: timeout$/m);
  assert.equal(serversOf(quoted)['omelette-codex'].timeout, undefined);
});

test('a `command` that is not node is named as not kept, and only the copy holds it: the restore puts it back', () => {
  const was = { ...entry('codex', { env: {} }), command: '/opt/s3cret/bin/node' };
  const s = sandbox({ mcpServers: { 'omelette-codex': was } });
  const dry = cli(s, ['install', '--units', 'codex', '--dry-run']);
  const failed = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add' });
  assert.equal(failed.code, 1);
  assert.deepEqual(JSON.parse(readFileSync(copyOf(s, 'codex'), 'utf8')), was);
  const lines = failed.out.split('\n');
  const paste = spawnSync('/bin/sh', ['-c', lines[lines.findIndex((l) => l.endsWith('restore it with:')) + 1]], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s) });
  assert.equal(paste.status, 0, paste.stderr);
  assert.deepEqual(serversOf(s)['omelette-codex'], was);
  const done = cli(s, ['install', '--units', 'codex']);
  for (const { out } of [dry, done]) assert.match(out, /NOT kept, install does not carry over: command$/m);
  assert.doesNotMatch(dry.out + failed.out + failed.err + done.out, /s3cret/);
  assert.equal(serversOf(s)['omelette-codex'].command, 'node');
});

test('install keeps what the registry `claude` acts on holds: under CLAUDE_CONFIG_DIR never the one in HOME', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'home' } }) } });
  const other = join(s.dir, 'other');
  mkdirSync(other);
  const r = cli(s, ['install', '--units', 'codex'], { CLAUDE_CONFIG_DIR: other });
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out, /kept/);
  assert.deepEqual(JSON.parse(readFileSync(join(other, '.claude.json'), 'utf8')).mcpServers['omelette-codex'].env, {});
});

/** The JSON word of the first `add-json` line, read back through a shell. */
function addedByPrinted(out) {
  const printed = /claude mcp add-json .*$/m.exec(out);
  assert.ok(printed, out);
  return JSON.parse(spawnSync('/bin/sh', ['-c', `printf '%s' ${printed[0].split(' omelette-codex ')[1]}`], { encoding: 'utf8', timeout: 5000 }).stdout);
}

test('install --dry-run names each field it would keep, prints no value of one and no command that holds one, and runs nothing', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { TOKEN: 's3cret one', N: 4711 }, timeout: 5000 }), 'omelette-grok': entry('grok', { timeout: 6000 }) } });
  const before = readFileSync(s.registry, 'utf8');
  const r = cli(s, ['install', '--units', 'codex', '--dry-run']);
  assert.equal(r.code, 0, r.err);
  assert.doesNotMatch(r.out + r.err, /s3cret|4711|5000/);
  assert.match(r.out, /would run: claude mcp add-json -s user omelette-codex <entry>$/m);
  assert.ok(r.out.includes(`\n        <entry> is node ${serverOf('codex')} and what is kept`), r.out);
  assert.match(r.out, /would keep from the old entry: env TOKEN, N · timeout$/m);
  assert.doesNotMatch(cli(s, ['install', '--units', 'grok', '--dry-run']).out, /6000/, 'one rule: a timeout is a value too');
  assert.deepEqual(claudeRan(s), []);
  assert.equal(readFileSync(s.registry, 'utf8'), before);
});

test('install with no claude prints the command that keeps the env and timeout, to run by hand, and runs nothing', () => {
  const kept = { env: { A: 'a b' }, timeout: 5000 };
  // Another checkout's entry: what is registered by hand is this one, with what the old entry held.
  const s = sandbox({ mcpServers: { 'omelette-codex': { ...entry('codex', kept), args: ['/elsewhere/servers/codex.mjs'] } } });
  const { out, err } = cli(s, ['install', '--units', 'codex'], { PATH: join(s.dir, 'nothing-here') });
  assert.doesNotMatch(out + err, /a b/, 'no value of a variable is printed');
  assert.match(out, new RegExp(`^ +claude mcp add-json -s user omelette-codex "\\$\\(cat '${copyOf(s, 'codex')}'\\)"$`, 'm'));
  assert.match(out, new RegExp(`^ +# codex: .*${copyOf(s, 'codex')}.*the next install that registers the unit removes the file$`, 'm'));
  assert.deepEqual(addedByPrinted(out), entry('codex', kept));
  assert.equal(statSync(copyOf(s, 'codex')).mode & 0o777, 0o600);
  assert.deepEqual(claudeRan(s), []);
});

test('an `add` that fails after the `remove` says the old entry is gone and prints the command that restores it whole', () => {
  const old = { ...entry('codex', { env: { TOKEN: "it's a \u009b secret" }, timeout: 5000 }), alwaysLoad: true };
  for (const [name, was, verb] of [['with something to keep', old, 'add-json'], ['bare', entry('codex', { env: {} }), 'add']]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    const r = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: verb });
    assert.equal(r.code, 1, name);
    assert.match(r.out, verb === 'add' ? /FAILED \(exit 1\): claude cannot add\n/ : /FAILED \(exit 1\): claude's message is not shown/);
    assert.deepEqual(serversOf(s), {});
    assert.doesNotMatch(r.out + r.err, /secret/, 'no value of a variable is printed');
    assert.deepEqual(copiesIn(s), verb === 'add' ? [] : ['omelette-codex.json']);
    if (verb === 'add-json') {
      assert.deepEqual(JSON.parse(readFileSync(copyOf(s, 'codex'), 'utf8')), was);
      assert.equal(r.out.split(copyOf(s, 'codex')).length - 1, 2, 'the command, and a line that names the file');
    }
    const lines = r.out.split('\n');
    const at = lines.findIndex((l) => /the old entry is gone — restore it with:$/.test(l));
    assert.ok(at > 0, r.out);
    assert.doesNotMatch(r.out, /\u009b/);
    assert.doesNotMatch(r.out, /kept from/);
    const paste = spawnSync('/bin/sh', ['-c', lines[at + 1]], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s) });
    assert.equal(paste.status, 0, paste.stderr);
    assert.deepEqual(serversOf(s)['omelette-codex'], was, name);
  }
  // Removed, and the file never said what it was: no restore is claimed.
  const s = sandbox({ mcpServers: { 'omelette-codex': 'not an entry' } });
  const { out } = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add' });
  assert.match(out, /the old entry is gone, and \S+ does not say what it held — register again with:\n +claude mcp add -s user omelette-codex -- node /);
  assert.doesNotMatch(out, /restore/);
});

test('an `add` that fails after a `remove` that failed too does not say the entry is gone', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'a' } }) } });
  const r = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'remove' });
  assert.equal(r.code, 1);
  assert.match(r.out, /FAILED \(exit 1\): [^]*the old entry is still registered/);
  assert.doesNotMatch(r.out, /gone|restore it|once the entry is back/);
  assert.equal(serversOf(s)['omelette-codex'].env.A, 'a');
});

test('with the old entry still registered the printed command is the add that failed, and a copy is left only for the values it holds', () => {
  for (const [what, was, kept] of [
    ['a variable to keep', { ...entry('codex', { env: { A: 's3cret' } }), args: ['/elsewhere/servers/codex.mjs'] }, true],
    ['a field alone that is not kept', { ...entry('codex', { env: {} }), alwaysLoad: true }, false],
  ]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    const r = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'remove' });
    assert.equal(r.code, 1, what);
    assert.doesNotMatch(r.out + r.err, /s3cret|once the entry is back/, what);
    assert.deepEqual(serversOf(s)['omelette-codex'], was, what);
    assert.deepEqual(copiesIn(s), kept ? ['omelette-codex.json'] : [], what);
    const lines = r.out.split('\n');
    const failed = claudeRan(s).at(-1);
    const paste = spawnSync('/bin/sh', ['-c', lines[lines.findIndex((l) => l.endsWith('to see what claude says, run:')) + 1]], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s) });
    assert.match(paste.stderr, /already exists/, what);
    const again = claudeRan(s).at(-1);
    assert.deepEqual(kept ? [...again.slice(0, -1), JSON.parse(again.at(-1))] : again, kept ? [...failed.slice(0, -1), JSON.parse(failed.at(-1))] : failed, what);
  }
});

test('the fleet home a copy makes is its owner\'s alone, and under a home that is not absolute nothing is made and nothing removed', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'a' } }) } });
  assert.equal(cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add-json' }).code, 1);
  assert.deepEqual(copiesIn(s), ['omelette-codex.json']);
  assert.equal(statSync(join(s.dir, 'fleet')).mode & 0o777, 0o700);

  const before = readdirSync(s.dir);
  const r = cli(s, ['install', '--units', 'codex'], { OMELETTE_HOME: 'rel-home' });
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(readdirSync(s.dir), before);
});

test('install keeps a copy of the whole entry, for its owner alone, from before the `remove` to the end of the `add`', () => {
  const was = { ...entry('codex', { env: { TOKEN: 's3cret one' }, timeout: 5000 }), alwaysLoad: true };
  const s = sandbox({ mcpServers: { 'omelette-codex': was, 'omelette-grok': entry('grok', { env: {} }) } });
  mkdirSync(join(s.dir, 'fleet', 'install-restore'), { recursive: true, mode: 0o755 });
  const other = join(s.dir, 'not-ours');
  writeFileSync(other, 'left alone');
  symlinkSync(other, copyOf(s, 'codex')); // a link planted at the copy's name is replaced, never followed
  const r = cli(s, ['install', '--units', 'codex,grok']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out + r.err, /s3cret/);
  assert.deepEqual(readFileSync(s.copies, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), [['remove', '600', '700', was], ['add-json', '600', '700', was]]);
  assert.deepEqual(copiesIn(s), []);
  assert.equal(readFileSync(other, 'utf8'), 'left alone');
});

test('an entry whose copy cannot be written is not removed: install fails for it, names the file, prints no value, and goes on', () => {
  for (const [what, plant] of [
    ['a link at the directory', (s) => { mkdirSync(join(s.dir, 'fleet')); mkdirSync(join(s.dir, 'elsewhere')); symlinkSync(join(s.dir, 'elsewhere'), join(s.dir, 'fleet', 'install-restore')); }],
    ['a file there', (s) => { mkdirSync(join(s.dir, 'fleet')); writeFileSync(join(s.dir, 'fleet', 'install-restore'), ''); }],
  ]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { TOKEN: 's3cret' } }) } });
    plant(s);
    const r = cli(s, ['install', '--units', 'codex,grok']);
    assert.equal(r.code, 1, what);
    assert.doesNotMatch(r.out + r.err, /s3cret/, what);
    assert.match(r.out, new RegExp(`FAILED: .*${join(s.dir, 'fleet', 'install-restore')}.*nothing was removed`), what);
    assert.deepEqual(claudeRan(s).map((a) => a[4]), ['omelette-grok', 'omelette-grok'], what);
    assert.equal(serversOf(s)['omelette-codex'].env.TOKEN, 's3cret', what);
    const byHand = cli(s, ['install', '--units', 'codex'], { PATH: join(s.dir, 'nothing-here') });
    assert.equal(byHand.code, 1, what);
    assert.doesNotMatch(byHand.out + byHand.err, /s3cret|claude mcp/, `${what}: no command that would lose what the entry holds`);
  }
});

test('what `claude` says of a failed `add` is not shown when it was given values: the exit code, and the command that shows it', () => {
  const env = { TOKEN: 's3cret "one"', WIDE: 'caf\u00e9-token', N: '1', EMPTY: '' };
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env }) } });
  const r = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add-json', CLAUDE_ECHOES: '1' });
  assert.match(r.out, /FAILED \(exit 1\): claude's message is not shown, the entry or its copy holds values — the command printed below shows it\n/);
  assert.doesNotMatch(r.out + r.err, /claude cannot|s3cret|caf/);
});

test('an entry whose env is no object: one NOT kept line names env, and its text is on no stream', () => {
  for (const env of ['TOKEN=s3cret', ['s3cret'], null]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env }) } });
    const r = cli(s, ['install', '--units', 'codex']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.deepEqual(r.out.match(/^.*NOT kept.*$/gm), ['        NOT kept, not valid in an entry: env']);
    const failed = cli(sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env }) } }), ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add' });
    assert.match(failed.out, /restore it with:/);
    assert.doesNotMatch(r.out + r.err + failed.out + failed.err, /s3cret/);
  }
});

/** `install` of codex and, after it, mistral, sent `signal` while the fake `claude` holds inside `verb`; `deaf` leaves its stdout first. */
async function interruptedInstall(s, verb, signal, { deaf = false, env = {} } = {}) {
  const child = spawn(process.execPath, [BIN, 'install', '--units', 'codex,mistral'], { cwd: s.dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, env: envOf(s, { CLAUDE_HOLDS: verb, ...env }) });
  const said = { out: '', err: '' };
  child.stdout.setEncoding('utf8').on('data', (c) => { said.out += c; });
  child.stderr.setEncoding('utf8').on('data', (c) => { said.err += c; });
  const poll = setInterval(() => {
    if (!existsSync(s.held)) return;
    clearInterval(poll);
    if (deaf) child.stdout.destroy();
    child.kill(signal);
    setTimeout(() => writeFileSync(s.go, ''), 200);
  }, 10);
  const [code, by] = await new Promise((resolve) => { child.on('close', (...a) => { clearInterval(poll); resolve(a); }); });
  return { code, by, ...said };
}

test('a signal while an entry is being replaced: once it is removed, the command that restores it is printed and the exit code is the signal\'s', async () => {
  const was = entry('codex', { env: { TOKEN: 's3cret' }, timeout: 5000 });
  for (const [signal, code, deaf] of [['SIGINT', 130, false], ['SIGTERM', 143, false], ['SIGINT', 130, true]]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    const r = await interruptedInstall(s, 'remove', signal, { deaf });
    assert.deepEqual([r.code, r.by], [code, null], r.out + r.err);
    assert.deepEqual(claudeRan(s).map((a) => a[1]), ['remove'], 'no add, and no other unit');
    assert.deepEqual(serversOf(s), {});
    const lines = (deaf ? r.err : r.out).split('\n');
    const at = lines.findIndex((l) => /the old entry is gone — restore it with:$/.test(l));
    assert.ok(at > 0, r.out + r.err);
    assert.doesNotMatch(r.out + r.err, /s3cret/);
    const paste = spawnSync('/bin/sh', ['-c', lines[at + 1]], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s) });
    assert.equal(paste.status, 0, paste.stderr);
    assert.deepEqual(serversOf(s)['omelette-codex'], was);
    assert.equal(existsSync(join(s.dir, 'fleet', 'fleet.config.json')), false, 'nothing after the signal');
  }
});

test('a signal during the `add` lets it finish, and one over an entry that is still there restores nothing', async () => {
  const was = entry('codex', { env: { TOKEN: 's3cret' } });
  const s = sandbox({ mcpServers: { 'omelette-codex': was } });
  const added = await interruptedInstall(s, 'add-json', 'SIGINT');
  assert.equal(added.code, 130, added.out + added.err);
  assert.match(added.out, /registered omelette-codex /);
  assert.doesNotMatch(added.out + added.err, /gone|s3cret/);
  assert.deepEqual(serversOf(s), { 'omelette-codex': was });
  assert.deepEqual(copiesIn(s), []);

  const kept = sandbox({ mcpServers: { 'omelette-codex': was } });
  const r = await interruptedInstall(kept, 'remove', 'SIGTERM', { env: { CLAUDE_FAILS: 'remove' } });
  assert.equal(r.code, 143, r.out + r.err);
  assert.doesNotMatch(r.out + r.err, /gone|s3cret/);
  assert.deepEqual(serversOf(kept), { 'omelette-codex': was });
  assert.deepEqual(copiesIn(kept), [], 'the registry still holds the entry: no second copy of its values is left');
});

// ─── install and uninstall beside a copy an earlier install left ─────────────

/** The copy of omelette-<unit> an earlier run left: `held` as its JSON, or as its bytes when it is a string. */
function plantCopy(s, unit, held) {
  mkdirSync(join(s.dir, 'fleet', 'install-restore'), { recursive: true, mode: 0o700 });
  writeFileSync(copyOf(s, unit), typeof held === 'string' ? held : JSON.stringify(held), { mode: 0o600 });
}
/** What an earlier run copied: another checkout's entry, with a value `claude` refuses and a field `install` never carries. */
const LEFT = { type: 'stdio', command: '/elsewhere/node', args: ['/elsewhere/servers/codex.mjs'], env: { TOKEN: 's3cret one', BAD: { x: 's3cret two' } }, timeout: 5000, alwaysLoad: true };
const lineCount = (text, part) => text.split('\n').filter((l) => l.includes(part)).length;

test('install with the entry gone registers from the copy a failed run left: its env and timeout, never its command, and the copy goes once the add is through', () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': LEFT } });
  assert.equal(cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add-json' }).code, 1);
  assert.deepEqual(serversOf(s), {});
  const r = cli(s, ['install', '--units', 'codex']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(serversOf(s), { 'omelette-codex': entry('codex', { env: { TOKEN: 's3cret one' }, timeout: 5000 }) });
  assert.ok(r.out.includes(`\n        kept from the copy ${copyOf(s, 'codex')}: env TOKEN · timeout\n`), r.out);
  assert.match(r.out, /NOT kept, not valid in an entry: env BAD; install does not carry over: command, alwaysLoad$/m);
  assert.doesNotMatch(r.out + r.err, /s3cret|elsewhere|old entry/);
  assert.deepEqual(copiesIn(s), []);
});

test('the copy install registers from stays as it was when the add fails or a signal comes, is named, and no value of it is printed', async () => {
  const over = { CLAUDE_ECHOES: '1' };
  const cases = [
    ['the add fails', (s) => cli(s, ['install', '--units', 'codex'], { ...over, CLAUDE_FAILS: 'add-json' }), 1],
    // An entry registered after the registry was read: the remove takes it, and nothing says what it held.
    ['the remove took an entry nobody read', (s) => cli(s, ['install', '--units', 'codex'], { ...over, CLAUDE_FAILS: 'add-json', CLAUDE_REMOVES_ANY: '1' }), 1],
    ['a signal', (s) => interruptedInstall(s, 'remove', 'SIGTERM'), 143],
    ['a signal and no reader', (s) => interruptedInstall(s, 'remove', 'SIGINT', { deaf: true }), 130],
  ];
  for (const [what, run, code] of cases) {
    const s = sandbox({ mcpServers: {} });
    plantCopy(s, 'codex', LEFT);
    const before = readFileSync(copyOf(s, 'codex'), 'utf8');
    const r = await run(s);
    const said = r.out + r.err;
    assert.equal(r.code, code, `${what}: ${said}`);
    assert.deepEqual(serversOf(s), {}, what);
    assert.equal(readFileSync(copyOf(s, 'codex'), 'utf8'), before, what);
    assert.ok(said.includes(`        the copy ${copyOf(s, 'codex')} stays as it was — a re-run of install reads it again\n`), `${what}: ${said}`);
    assert.doesNotMatch(said, /s3cret|kept from/, what);
    assert.equal(/the old entry is gone/.test(said), what === 'the remove took an entry nobody read', said);
  }
});

test('install --dry-run and install with no claude take the copy too: its values unprinted and it untouched, or rewritten as this checkout\'s entry for the printed command', () => {
  const s = sandbox({ mcpServers: {} });
  plantCopy(s, 'codex', LEFT);
  const before = readFileSync(copyOf(s, 'codex'), 'utf8');
  const dry = cli(s, ['install', '--units', 'codex', '--dry-run']);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /would run: claude mcp add-json -s user omelette-codex <entry>$/m);
  assert.ok(dry.out.includes(`\n        would keep from the copy ${copyOf(s, 'codex')}: env TOKEN · timeout\n`), dry.out);
  assert.equal(readFileSync(copyOf(s, 'codex'), 'utf8'), before);
  assert.deepEqual(claudeRan(s), []);
  assert.doesNotMatch(dry.out, /written over/, 'with `claude` the add takes its values and the copy goes');
  // With none the real run rewrites the copy, and what the new entry does not take from it is nowhere else.
  const alone = cli(s, ['install', '--units', 'codex', '--dry-run'], { PATH: join(s.dir, 'nothing-here') });
  assert.ok(alone.out.includes(`\n        an older copy is there and would be written over: ${copyOf(s, 'codex')} `), alone.out);
  assert.equal(readFileSync(copyOf(s, 'codex'), 'utf8'), before);

  const byHand = cli(s, ['install', '--units', 'codex'], { PATH: join(s.dir, 'nothing-here') });
  assert.equal(byHand.code, 0, byHand.err);
  assert.ok(byHand.out.includes(`\n  # codex: keeps from the copy ${copyOf(s, 'codex')}: env TOKEN · timeout\n`), byHand.out);
  assert.deepEqual(addedByPrinted(byHand.out), entry('codex', { env: { TOKEN: 's3cret one' }, timeout: 5000 }));
  assert.doesNotMatch(dry.out + dry.err + byHand.out + byHand.err, /s3cret|elsewhere/);
});

test('install over an entry that is there leaves a copy beside it alone and names it in one line, on every path that does not write its own', () => {
  const left = (s) => `left alone: ${copyOf(s, 'codex')}, where install keeps a copy of omelette-codex — it can hold tokens`;
  const bare = entry('codex', { env: {} });
  for (const [what, args, env, was] of [
    ['a run', [], {}, bare],
    ['a dry run', ['--dry-run'], {}, bare],
    ['no claude', [], { PATH: 'nothing-here' }, bare],
    ['a unit that is skipped', [], { CODEX_BIN: '/nothing/here' }, entry('codex', { env: { A: 'a' } })],
    ['an entry that is no object', ['--dry-run'], {}, 'not an entry'],
  ]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    plantCopy(s, 'codex', LEFT);
    const before = readFileSync(copyOf(s, 'codex'), 'utf8');
    const r = cli(s, ['install', '--units', 'codex', ...args], env);
    assert.equal(r.code, 0, `${what}: ${r.out}${r.err}`);
    assert.deepEqual(serversOf(s), { 'omelette-codex': was }, what);
    assert.equal(lineCount(r.out, left(s)), 1, `${what}: ${r.out}`);
    assert.equal(lineCount(r.out, copyOf(s, 'codex')), 1, `${what}: ${r.out}`);
    assert.equal(readFileSync(copyOf(s, 'codex'), 'utf8'), before, what);
    assert.doesNotMatch(r.out + r.err, /s3cret/, what);
  }
  // Its own copy cannot be written: the one that is there is named.
  for (const env of [{}, { PATH: 'nothing-here' }]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'a' } }) } });
    mkdirSync(join(s.dir, 'fleet'));
    mkdirSync(join(s.dir, 'other'));
    writeFileSync(join(s.dir, 'other', 'omelette-codex.json'), JSON.stringify(LEFT));
    symlinkSync(join(s.dir, 'other'), dirname(copyOf(s, 'codex')));
    const r = cli(s, ['install', '--units', 'codex'], env);
    assert.equal(r.code, 1, r.out + r.err);
    assert.equal(lineCount(r.out, `left alone: ${copyOf(s, 'codex')} (${dirname(copyOf(s, 'codex'))} is not a directory), where`), 1, r.out);
  }
  // Its own copy goes over the one that is there, and away with it: nothing is left alone.
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'a' } }) } });
  plantCopy(s, 'codex', LEFT);
  const r = cli(s, ['install', '--units', 'codex']);
  assert.match(r.out, /kept from the old entry: env A$/m);
  assert.doesNotMatch(r.out, /left alone: .*install-restore/);
  assert.deepEqual([copiesIn(s), serversOf(s)['omelette-codex'].env], [[], { A: 'a' }]);
});

/** The mode bits bind this process: not root. */
const bitsBind = process.getuid?.() !== 0;

test('a copy that cannot be used is named with the reason, never followed, waited on or quoted; the unit is registered as with none, and the copy stays', () => {
  const aside = (s) => { const f = join(s.dir, 'aside.json'); writeFileSync(f, JSON.stringify(LEFT)); return f; };
  const atCopy = (plant) => (s) => { plantCopy(s, 'codex', ''); rmSync(copyOf(s, 'codex')); plant(s, copyOf(s, 'codex')); };
  for (const [what, plant, why] of [
    ['a link', atCopy((s, at) => symlinkSync(aside(s), at)), () => 'a symbolic link'],
    ['a directory', atCopy((s, at) => mkdirSync(at)), () => 'not a regular file'],
    ['a FIFO', atCopy((s, at) => { const r = spawnSync('/usr/bin/mkfifo', [at], { timeout: 5000 }); assert.equal(r.status, 0, String(r.stderr)); }), () => 'not a regular file'],
    ['cut JSON', (s) => plantCopy(s, 'codex', '{"env":{"TOKEN": s3cret'), () => 'not valid JSON'],
    ['an array', (s) => plantCopy(s, 'codex', [LEFT]), () => 'not a JSON object'],
    ['values no entry takes', (s) => plantCopy(s, 'codex', { ...LEFT, env: { TOKEN: { a: 's3cret' } }, timeout: 500 }), () => 'no env and no timeout an entry can take'],
    ['an entry with neither', (s) => plantCopy(s, 'codex', { command: 'node', env: {}, headers: { Authorization: 's3cret' } }), () => 'no env and no timeout an entry can take'],
    ...(bitsBind ? [['a file nobody may read', (s) => { plantCopy(s, 'codex', LEFT); chmodSync(copyOf(s, 'codex'), 0); }, () => 'EACCES']] : []),
    ['a link at the directory', (s) => { mkdirSync(join(s.dir, 'fleet')); mkdirSync(join(s.dir, 'other')); writeFileSync(join(s.dir, 'other', 'omelette-codex.json'), JSON.stringify(LEFT)); symlinkSync(join(s.dir, 'other'), join(s.dir, 'fleet', 'install-restore')); }, (s) => `${join(s.dir, 'fleet', 'install-restore')} is not a directory`],
  ]) {
    for (const args of [['--dry-run'], []]) {
      const s = sandbox({ mcpServers: {} });
      plant(s);
      const was = lstatSync(copyOf(s, 'codex')).ino;
      const r = cli(s, ['install', '--units', 'codex', ...args]);
      assert.equal(r.code, 0, `${what}: ${r.out}${r.err}`);
      assert.equal(lineCount(r.out, `        NOT used, left as it is: the copy ${copyOf(s, 'codex')} (${why(s)})`), 1, `${what}: ${r.out}`);
      assert.deepEqual(serversOf(s), args.length ? {} : { 'omelette-codex': entry('codex', { env: {} }) }, what);
      assert.equal(lstatSync(copyOf(s, 'codex')).ino, was, what);
      assert.doesNotMatch(r.out + r.err, /s3cret|kept|keep/, what);
    }
  }
});

test('uninstall names each copy left for the units it was asked about, on every path, deletes none, and its exit code is the one it had', () => {
  const plant = (registry) => { const s = sandbox(registry); for (const unit of ['codex', 'grok']) plantCopy(s, unit, LEFT); return s; };
  const both = { mcpServers: { 'omelette-codex': entry('codex'), 'omelette-grok': entry('grok') } };
  for (const [what, registry, args, env, code] of [
    ['a run', both, [], {}, 0],
    ['an entry that is not there', { mcpServers: {} }, [], {}, 0],
    ['a remove that fails', both, [], { CLAUDE_FAILS: 'remove' }, 1],
    ['a dry run', both, ['--dry-run'], {}, 0],
    ['no claude', both, [], { PATH: 'nothing-here' }, 0],
    ['a registry nobody can read', '{', [], {}, 1],
  ]) {
    const s = plant(registry);
    const r = cli(s, ['uninstall', '--units', 'codex', ...args], env);
    assert.equal(r.code, code, `${what}: ${r.out}${r.err}`);
    assert.equal(lineCount(r.out, `left alone: ${copyOf(s, 'codex')}, where install keeps a copy of omelette-codex — it can hold tokens`), 1, `${what}: ${r.out}`);
    assert.doesNotMatch(r.out + r.err, /omelette-grok|s3cret/, what);
    assert.deepEqual(copiesIn(s).sort(), ['omelette-codex.json', 'omelette-grok.json'], what);
  }
  assert.doesNotMatch(cli(sandbox(both), ['uninstall']).out, /install-restore/);
});

// ─── a .claude.json nobody can read ──────────────────────────────────────────

const UNREADABLE = {
  'truncated JSON': (s) => writeFileSync(s.registry, '{"mcpServers": {"omelette-codex": {'),
  'no object at the top': (s) => writeFileSync(s.registry, '[]'),
  'a directory': (s) => mkdirSync(s.registry),
  'a link to nothing': (s) => symlinkSync(join(s.dir, 'gone.json'), s.registry),
};

for (const [what, breakIt] of Object.entries(UNREADABLE)) {
  test(`.claude.json is ${what}: uninstall and install change no registration and exit 1`, () => {
    const s = sandbox();
    breakIt(s);
    for (const args of [['uninstall'], ['uninstall', '--dry-run'], ['install'], ['install', '--dry-run']]) {
      const r = cli(s, args);
      assert.equal(r.code, 1, args.join(' '));
      assert.ok(r.err.startsWith(`omelette-fleet ${args[0]}: ${s.registry} cannot be read (`), r.err);
      assert.equal(r.err.trim().split('\n').length, 1, r.err);
      assert.doesNotMatch(r.out, /not registered|would run|Registered/);
    }
    assert.deepEqual(claudeRan(s), []);
  });

  test(`.claude.json is ${what}: doctor has one FAULT for it, exit 1, and calls no unit unregistered`, () => {
    const s = sandbox();
    breakIt(s);
    const r = cli(s, ['doctor', '--probe-sandbox']);
    assert.equal(r.code, 1, r.out);
    const faults = r.out.split('\n').filter((l) => /FAULT  /.test(l));
    assert.equal(faults.length, 1, r.out);
    assert.ok(faults[0].startsWith(`FAULT         ${s.registry} cannot be read (`), faults[0]);
    assert.doesNotMatch(r.out, /not registered|omelette-fleet install|No faults/);
    assert.equal(r.out.match(/^ {2}mcp .*not known/gm).length, 4);
    assert.equal(r.out.match(/^ {2}sandbox .*skipped \(registration not known\)/gm).length, 4);
    assert.ok(r.out.includes(`next          fix ${s.registry}`), r.out);
  });
}

test('an unreadable .claude.json is reported by its fault and the place of it, never with bytes of the file', () => {
  for (const [text, said] of [
    ['{"mcpServers":{"omelette-codex":{"env":{"TOKEN": sk-SECRETvalue}}}}', 'not valid JSON'],
    ['{"env":{"TOKEN":"sk-SECRETvalue",}}', 'not valid JSON at position 33'],
    ['{"env":{"TOKEN":"sk-SECRETvalue', 'not valid JSON at position 31'],
    ['sk-SECRETvalue at position 7', 'not valid JSON'],
  ]) {
    const s = sandbox(text);
    for (const args of [['install'], ['uninstall'], ['doctor']]) {
      const r = cli(s, args);
      assert.equal(r.code, 1, args[0]);
      assert.ok((r.out + r.err).includes(`${s.registry} cannot be read (${said}) — which units are registered is not known`), r.out + r.err);
      assert.doesNotMatch(r.out + r.err, /SECRET|sk-|TOKEN/, args[0]);
    }
  }
  const s = sandbox();
  mkdirSync(s.registry);
  assert.match(cli(s, ['uninstall']).err, /\.claude\.json cannot be read \(EISDIR\) — /);
});

test('under a CLAUDE_CONFIG_DIR with no .claude.json yet, a broken one in HOME is not the registry: install and uninstall go on, doctor has no fault', () => {
  const s = sandbox('{"TOKEN": sk-SECRETvalue}');
  const CLAUDE_CONFIG_DIR = join(s.dir, 'other');
  mkdirSync(CLAUDE_CONFIG_DIR);
  const env = { CLAUDE_CONFIG_DIR };
  const doctor = cli(s, ['doctor'], env);
  assert.equal(doctor.code, 0, doctor.out);
  assert.doesNotMatch(doctor.out, /FAULT|SECRET|not known/);
  assert.match(doctor.out, /omelette-codex not registered/);
  const gone = cli(s, ['uninstall', '--units', 'codex'], env);
  assert.deepEqual([gone.code, gone.err], [0, ''], gone.out);
  assert.match(gone.out, /omelette-codex was not registered/);
  const r = cli(s, ['install', '--units', 'codex'], env);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(JSON.parse(readFileSync(join(CLAUDE_CONFIG_DIR, '.claude.json'), 'utf8')).mcpServers, { 'omelette-codex': entry('codex', { env: {} }) });
  // Its own .claude.json, there and unreadable, is the registry.
  rmSync(join(CLAUDE_CONFIG_DIR, '.claude.json'));
  symlinkSync(join(s.dir, 'gone.json'), join(CLAUDE_CONFIG_DIR, '.claude.json'));
  for (const command of ['install', 'uninstall', 'doctor']) assert.equal(cli(s, [command], env).code, 1, command);
});

test('a .claude.json that is not there is still an empty one: doctor says not registered and has no fault, install registers', () => {
  const s = sandbox();
  const r = cli(s, ['doctor']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /omelette-codex not registered/);
  assert.equal(cli(s, ['install', '--units', 'codex']).code, 0);
  assert.deepEqual(serversOf(s)['omelette-codex'], entry('codex', { env: {} }));
});

test('install --rules over an unreadable .claude.json still writes the fleet config and the project files', () => {
  const s = sandbox('{');
  const r = cli(s, ['install', '--rules']);
  assert.equal(r.code, 1);
  assert.match(r.err, /; no registration was removed or added, install goes on to the fleet config and the project files$/m);
  assert.match(cli(s, ['install', '--dry-run']).err, /; no registration would be removed or added, install goes on to the fleet config$/m);
  assert.ok(existsSync(join(s.dir, 'fleet', 'fleet.config.json')));
  assert.ok(existsSync(join(s.dir, '.claude', 'rules', 'omelette-fleet.md')));
});

// ─── how long `call` waits ───────────────────────────────────────────────────

/** Loaded into the CLI and its server: every timer of a minute or more that the CLI itself sets goes to TIMERS. */
const TIMER_SPY = `data:text/javascript,${encodeURIComponent(`
  import { appendFileSync } from 'node:fs';
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => {
    if (ms >= 60000 && process.argv[1].endsWith('omelette-fleet.mjs')) appendFileSync(process.env.TIMERS, ms / 1000 + '\\n');
    return real(fn, ms, ...a);
  };`)}`;

test('`call` with no --timeout waits for the bound the tool has in the fleet config, plus 60 s', () => {
  const s = sandbox();
  mkdirSync(join(s.dir, 'fleet'));
  writeFileSync(join(s.dir, 'fleet', 'fleet.config.json'), JSON.stringify({ units: {
    gemini: { timeoutS: 200, testTimeoutS: 2000 }, grok: { timeoutS: 1800 }, mistral: { reproTimeoutS: 3000 },
  } }));
  const waits = (unit, tool, extra = [], env = {}) => {
    const file = join(s.dir, `timers-${unit}-${tool}-${extra.length}-${Object.keys(env).length}`);
    cli(s, ['call', unit, tool, ...extra], { NODE_OPTIONS: `--import ${TIMER_SPY}`, TIMERS: file, ...env });
    return readFileSync(file, 'utf8').trim().split('\n').map(Number);
  };
  assert.deepEqual(waits('grok', 'grok_models'), [1860]);
  assert.deepEqual(waits('codex', 'codex_models'), [660], 'a built-in bound');
  assert.deepEqual(waits('codex', 'codex_models', [], { CODEX_TIMEOUT_S: '1200' }), [1260], 'the environment the server reads');
  assert.deepEqual(waits('mistral', 'mistral_models'), [1560]);
  assert.deepEqual(waits('gemini', 'gemini_models'), [320], 'agy is killed 60 s past timeoutS');
  // Refused by the server, each with no run: the wait is set before it answers.
  assert.deepEqual(waits('gemini', 'gemini_deep_research'), [1620], '3 stages, 2 attempts each');
  assert.deepEqual(waits('gemini', 'gemini_test'), [2360], 'its own budget and 300 s for the diff and the cleanup');
  assert.deepEqual(waits('mistral', 'mistral_security_repro'), [3060]);
  assert.deepEqual(waits('grok', 'grok_models', ['--timeout', '70']), [70]);
  // A tool the unit does not have is refused by the server: another unit's name brings no bound with it.
  for (const tool of ['mistral_security_repro', 'gemini_test', 'gemini_deep_research', 'grok_nothing']) assert.deepEqual(waits('grok', tool), [1860], tool);
  assert.match(cli(s, ['call', '--help']).out, /--timeout[^]*plus 60 s/);
});

test('a `call` that ran out of time names --timeout', () => {
  const s = sandbox(undefined, { vendorMs: 20_000 });
  const r = cli(s, ['call', 'codex', 'codex_research', '{"prompt":"x"}', '--timeout', '2']);
  assert.equal(r.code, 1);
  assert.match(r.err, /omelette-fleet call: no answer after 2s — server cancelled and killed; --timeout <seconds>/);
});

// ─── nobody reads stdout ─────────────────────────────────────────────────────

test('a closed stdout ends a command that prints with no word about it', async () => {
  const s = sandbox();
  for (const args of [['--help'], ['show'], ['results']]) {
    assert.deepEqual(await unread(s, args), { code: 0, signal: null, err: '' }, args.join(' '));
  }
});

test('a stdout that is closed before the first step: install, uninstall and update change nothing', async () => {
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex') } });
  const root = join(s.dir, 'checkout');
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"omelette-fleet","version":"0.1.0"}');
  const gitLog = join(s.dir, 'git.log');
  script(join(s.dir, 'bin', 'git'), [`require('fs').appendFileSync(${JSON.stringify(gitLog)}, process.argv[4] + '\\n');`]);
  for (const args of [['install', '--rules'], ['uninstall'], ['update']]) {
    assert.deepEqual(await unread(s, args, { env: { OMELETTE_PKG_ROOT: root } }), { code: 141, signal: null, err: '' }, args[0]);
  }
  assert.deepEqual(claudeRan(s), []);
  assert.equal(existsSync(join(s.dir, 'fleet', 'fleet.config.json')), false);
  assert.equal(existsSync(join(s.dir, '.claude')), false);
  assert.equal(readFileSync(gitLog, 'utf8'), 'status\n', 'nothing is fetched or pulled');
});

test('a reader that leaves while a unit is being replaced: its `add` still runs and the next unit is left alone; an `add` that fails says so on stderr', async () => {
  for (const fails of ['', 'add-json']) {
    const s = sandbox({ mcpServers: { 'omelette-grok': entry('grok', { env: { A: 'a' } }), 'omelette-codex': entry('codex', { env: { A: 'a' } }) } });
    const child = spawn(process.execPath, [BIN, 'install', '--units', 'grok,codex'], { cwd: s.dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, env: envOf(s, { CLAUDE_FAILS: fails }) });
    let err = '';
    child.stderr.setEncoding('utf8').on('data', (c) => { err += c; });
    // The unit's own line is printed right before its `remove`.
    child.stdout.setEncoding('utf8').on('data', (c) => { if (/^grok /m.test(c)) child.stdout.destroy(); });
    const code = await new Promise((resolve) => { child.on('close', resolve); });
    assert.equal(code, 141, err);
    assert.deepEqual(claudeRan(s).map((a) => `${a[1]} ${a[4]}`), ['remove omelette-grok', 'add-json omelette-grok']);
    if (fails) assert.match(err, /FAILED[^\n]*\n +the old entry is gone — restore it with:\n +claude mcp add-json -s user omelette-grok /);
    else assert.equal(err, '');
  }
});

test('a closed stdout ends doctor before it asks a vendor CLI anything', async () => {
  const s = sandbox();
  assert.deepEqual(await unread(s, ['doctor', '--probe-sandbox', '--probe-models']), { code: 141, signal: null, err: '' });
  assert.equal(existsSync(s.probed), false);
});

test('a closed stdout lets the call in flight finish: the answer is spooled and the exit code is the call\'s', async () => {
  for (const deaf of [false, true]) {
    const s = sandbox(undefined, { vendorMs: 500 });
    const r = await unread(s, ['call', 'codex', 'codex_research', '{"prompt":"x"}'], { deaf });
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(r.err, /EPIPE|^ {4}at /m);
    const spool = join(s.dir, 'fleet', 'results', 'codex');
    assert.match(readFileSync(join(spool, readdirSync(spool)[0]), 'utf8'), /status: ok[^]*the late answer/);
  }
});

// ─── a copy with nothing, or with one thing, to take ─────────────────────────

test('a copy whose only field to take is a timeout is registered from and removed', () => {
  const s = sandbox({ mcpServers: {} });
  plantCopy(s, 'codex', { command: '/elsewhere/node', timeout: 5000 });
  const r = cli(s, ['install', '--units', 'codex']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(serversOf(s), { 'omelette-codex': entry('codex', { timeout: 5000 }) });
  assert.deepEqual(copiesIn(s), []);
});

test('a copy with neither an env value nor a timeout is named and left on a skipped unit, with no claude on PATH, and when the add fails', () => {
  for (const [what, env, code] of [
    ['a unit that is skipped', { CODEX_BIN: '/nothing/here' }, 0],
    ['no claude', { PATH: 'nothing-here' }, 0],
    ['an add that fails', { CLAUDE_FAILS: 'add' }, 1],
  ]) {
    const s = sandbox({ mcpServers: {} });
    plantCopy(s, 'codex', { command: 'node', env: {} });
    const before = readFileSync(copyOf(s, 'codex'), 'utf8');
    const r = cli(s, ['install', '--units', 'codex'], env);
    assert.equal(r.code, code, `${what}: ${r.out}${r.err}`);
    assert.equal(lineCount(r.out, `NOT used, left as it is: the copy ${copyOf(s, 'codex')} (no env and no timeout an entry can take)`), 1, `${what}: ${r.out}`);
    assert.equal(readFileSync(copyOf(s, 'codex'), 'utf8'), before, what);
  }
});

// ─── debt C1: one rule for values, a copy per registry ───────────────────────

/** What an operator can put on an entry beside `env` and `timeout`, each with a value of its own. */
const HOLDS = {
  headers: { ...entry('codex'), headers: { Authorization: 'Bearer s3cret' } },
  args: { ...entry('codex'), args: [serverOf('codex'), '--token', 's3cret'] },
  'an args word that is no path': { ...entry('codex'), args: ['--token=s3cret'] },
  type: { ...entry('codex'), type: 's3cret' },
  alwaysLoad: { ...entry('codex', { env: {} }), alwaysLoad: 's3cret' },
};
const NOT_SHOWN = /claude's message is not shown, the entry or its copy holds values/;

test('a copy made under one CLAUDE_CONFIG_DIR is neither used, named nor deleted by install and uninstall under another, or under none', () => {
  const was = entry('codex', { env: { TOKEN: 's3cret of A' }, timeout: 5000 });
  const s = sandbox({ mcpServers: {} });
  const profile = (name, registry) => { const d = join(s.dir, name); mkdirSync(d); writeFileSync(join(d, '.claude.json'), JSON.stringify(registry)); return { CLAUDE_CONFIG_DIR: d }; };
  const a = profile('a', { mcpServers: { 'omelette-codex': was } });
  const b = profile('b', { mcpServers: {} });
  const inA = () => JSON.parse(readFileSync(join(s.dir, 'a', '.claude.json'), 'utf8')).mcpServers;
  const failed = cli(s, ['install', '--units', 'codex'], { ...a, CLAUDE_FAILS: 'add-json' });
  assert.equal(failed.code, 1, failed.err);
  assert.deepEqual(inA(), {});
  const [copy] = copiesIn(s);
  assert.match(copy, /^omelette-codex\.[0-9a-f]{12}\.json$/);
  const held = () => JSON.parse(readFileSync(join(s.dir, 'fleet', 'install-restore', copy), 'utf8'));
  assert.deepEqual(held(), was, 'the bare entry: the printed command hands the file to `claude mcp add-json`');

  for (const env of [b, {}]) for (const args of [['install', '--dry-run'], ['install'], ['uninstall']]) {
    const r = cli(s, [...args, '--units', 'codex'], env);
    assert.equal(r.code, 0, r.out + r.err);
    assert.doesNotMatch(r.out + r.err, /install-restore|TOKEN|s3cret/, args.join(' '));
    assert.deepEqual([copiesIn(s), held()], [[copy], was], args.join(' '));
  }

  // The registry it was made for, reached through a link: the same copy.
  symlinkSync(join(s.dir, 'a'), join(s.dir, 'link-to-a'));
  const again = cli(s, ['install', '--units', 'codex'], { CLAUDE_CONFIG_DIR: join(s.dir, 'link-to-a') });
  assert.equal(again.code, 0, again.out + again.err);
  assert.deepEqual(inA(), { 'omelette-codex': was });
  assert.deepEqual(copiesIn(s), []);
});

test('under CLAUDE_CONFIG_DIR the printed restore command names it: pasted without the variable it writes to that registry, and a `.claude.json` that is a link keys the copy by its target', () => {
  const was = entry('codex', { env: { TOKEN: 's3cret of A' }, timeout: 5000 });
  const s = sandbox({ mcpServers: {} });
  const file = (name, registry) => { const f = join(s.dir, name); writeFileSync(f, JSON.stringify(registry)); return f; };
  const a = file('registry-a.json', { mcpServers: { 'omelette-codex': was } });
  const b = file('registry-b.json', { mcpServers: {} });
  const dir = join(s.dir, 'a profile');
  mkdirSync(dir);
  const point = (to) => { rmSync(join(dir, '.claude.json'), { force: true }); symlinkSync(to, join(dir, '.claude.json')); };

  point(a);
  const failed = cli(s, ['install', '--units', 'codex'], { CLAUDE_CONFIG_DIR: dir, CLAUDE_FAILS: 'add-json' });
  assert.equal(failed.code, 1, failed.err);
  const copies = copiesIn(s);
  assert.equal(copies.length, 1);
  point(b);
  const other = cli(s, ['install', '--units', 'codex'], { CLAUDE_CONFIG_DIR: dir });
  assert.equal(other.code, 0, other.out + other.err);
  assert.doesNotMatch(other.out + other.err + readFileSync(b, 'utf8'), /TOKEN|s3cret|install-restore/);
  assert.deepEqual(copiesIn(s), copies);

  point(a);
  const command = failed.out.split('\n').find((l) => l.includes('claude mcp add-json'));
  const paste = spawnSync('/bin/sh', ['-c', command], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s) });
  assert.equal(paste.status, 0, command + paste.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8')).mcpServers, { 'omelette-codex': was });
  assert.deepEqual(serversOf(s), {}, 'the default registry is not touched');
});

test('an entry that holds more than its server\'s path is copied, and a failed add restores it whole from the copy with no value of it printed', () => {
  for (const [what, was] of Object.entries(HOLDS)) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    const r = cli(s, ['install', '--units', 'codex'], { CLAUDE_FAILS: 'add' });
    assert.equal(r.code, 1, what);
    assert.doesNotMatch(r.out + r.err, /s3cret|claude cannot/, what);
    assert.match(r.out, new RegExp(`FAILED \\(exit 1\\): ${NOT_SHOWN.source}`), what);
    const lines = r.out.split('\n');
    const at = lines.findIndex((l) => /the old entry is gone — restore it with:$/.test(l));
    const paste = spawnSync('/bin/sh', ['-c', lines[at + 1]], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s) });
    assert.equal(paste.status, 0, `${what}: ${r.out}${paste.stderr}`);
    assert.deepEqual(serversOf(s)['omelette-codex'], was, what);
  }
});

test('where the message of `claude` is not shown, a command that shows it is printed and takes nothing away, whatever the entry\'s state', () => {
  const token = entry('codex', { env: { TOKEN: 's3cret' }, timeout: 5000 });
  for (const [what, registry, copy, env, message] of [
    ['the old entry is still there', { 'omelette-codex': token }, null, { CLAUDE_FAILS: 'remove' }, /already exists/],
    ['registered from a copy', {}, token, { CLAUDE_FAILS: 'add-json' }, /claude cannot add-json/],
    ['beside a copy with nothing to take', {}, HOLDS.headers, { CLAUDE_FAILS: 'add' }, /claude cannot add/],
    ['a bare entry beside a copy that is not', { 'omelette-codex': entry('codex') }, token, { CLAUDE_FAILS: 'remove' }, /already exists/],
    ['an entry that is no object', { 'omelette-codex': 's3cret' }, null, { CLAUDE_FAILS: 'remove' }, /already exists/],
  ]) {
    const s = sandbox({ mcpServers: registry });
    if (copy) plantCopy(s, 'codex', copy);
    const r = cli(s, ['install', '--units', 'codex'], { ...env, CLAUDE_ECHOES: '1' });
    assert.equal(r.code, 1, what);
    assert.match(r.out, NOT_SHOWN, what);
    assert.doesNotMatch(r.out + r.err, /s3cret|already exists|claude cannot/, what);
    const command = r.out.split('\n').filter((l) => /^ {10}claude mcp add/.test(l));
    assert.equal(command.length, 1, `${what}: ${r.out}`);
    const paste = spawnSync('/bin/sh', ['-c', command[0]], { cwd: s.dir, encoding: 'utf8', timeout: 5000, env: envOf(s, env) });
    assert.match(paste.stderr, message, what);
    assert.deepEqual(serversOf(s), registry, what);
  }
});

test('a failed remove of an entry that holds values, or whose copy does: uninstall gives the exit code and the command, never the message', () => {
  const bare = entry('codex', { env: {} });
  for (const [what, was, copy, shown] of [
    ['a token', entry('codex', { env: { TOKEN: 's3cret' } }), null, false],
    ...Object.entries(HOLDS).map(([field, e]) => [field, e, null, false]),
    ['a bare entry beside a copy that is not', bare, HOLDS.headers, false],
    ['a bare entry', bare, null, true],
    ['a bare entry beside a bare copy', bare, bare, true],
  ]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    if (copy) plantCopy(s, 'codex', copy);
    const r = cli(s, ['uninstall', '--units', 'codex'], { CLAUDE_FAILS: 'remove' });
    assert.equal(r.code, 1, what);
    assert.match(r.out, /FAILED to remove omelette-codex \(exit 1\): /, what);
    assert.equal(/claude cannot remove/.test(r.out + r.err), shown, `${what}: ${r.out}`);
    assert.equal(NOT_SHOWN.test(r.out), !shown, `${what}: ${r.out}`);
    assert.equal(/^ +claude mcp remove -s user omelette-codex$/m.test(r.out), !shown, `${what}: ${r.out}`);
    assert.doesNotMatch(r.out + r.err, /s3cret/, what);
  }
});

test('every field install does not carry over is named, without its value, from the entry and from the copy, in the dry run too', () => {
  const was = { ...HOLDS.args, env: { A: 's3cret' }, timeout: 's3cret', headers: { X: 's3cret' }, alwaysLoad: true };
  const line = /NOT kept, not valid in an entry: timeout; install does not carry over: args, headers, alwaysLoad$/m;
  for (const from of ['entry', 'copy']) for (const args of [['--dry-run'], []]) {
    const s = sandbox({ mcpServers: from === 'entry' ? { 'omelette-codex': was } : {} });
    if (from === 'copy') plantCopy(s, 'codex', was);
    const r = cli(s, ['install', '--units', 'codex', ...args]);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, line, `${from} ${args}`);
    assert.doesNotMatch(r.out + r.err, /s3cret/, `${from} ${args}`);
  }
});

test('an older copy this run writes over is named by its path first, in the dry run, the real one and with no claude', () => {
  const was = entry('codex', { env: { A: 'a' } });
  for (const [what, args, env, before] of [
    ['a dry run', ['--dry-run'], {}, /Nothing was changed/],
    ['a run', [], {}, /registered omelette-codex/],
    ['no claude', [], { PATH: 'nothing-here' }, /claude mcp add-json/],
  ]) {
    const s = sandbox({ mcpServers: { 'omelette-codex': was } });
    plantCopy(s, 'codex', LEFT);
    const r = cli(s, ['install', '--units', 'codex', ...args], env);
    assert.equal(r.code, 0, r.err);
    const at = r.out.search(new RegExp(`an older copy is there and ${args.length ? 'would be' : 'is'} written over: ${copyOf(s, 'codex')}`));
    assert.ok(at > 0 && at < r.out.search(before), `${what}: ${r.out}`);
    assert.doesNotMatch(r.out + r.err, /s3cret/, what);
  }
});

test('a directory of copies nobody may enter is said to be that, with the code, and never that a copy is there', { skip: !bitsBind && 'root enters any directory' }, () => {
  const bare = entry('codex', { env: {} });
  for (const [what, args, env, was] of [
    ['install over a bare entry', ['install'], {}, bare],
    ['install with no entry', ['install'], {}, undefined],
    ['a dry run over an entry it copies', ['install', '--dry-run'], {}, entry('codex', { env: { A: 'a' } })],
    ['a unit that is skipped', ['install'], { CODEX_BIN: '/nothing/here' }, bare],
    ['uninstall', ['uninstall'], {}, bare],
  ]) {
    const s = sandbox({ mcpServers: was ? { 'omelette-codex': was } : {} });
    plantCopy(s, 'codex', LEFT);
    const dir = dirname(copyOf(s, 'codex'));
    chmodSync(dir, 0);
    try {
      const r = cli(s, [...args, '--units', 'codex'], env);
      assert.equal(r.code, 0, `${what}: ${r.out}${r.err}`);
      assert.equal(lineCount(r.out, `${dir} cannot be looked at (EACCES)`), 1, `${what}: ${r.out}`);
      assert.equal(lineCount(r.out, copyOf(s, 'codex')), 0, `${what}: ${r.out}`);
    } finally { chmodSync(dir, 0o700); }
  }
  // Its own copy goes there all the same, the directory being the operator's: the one it finds is named before it is written over.
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex', { env: { A: 'a' } }) } });
  plantCopy(s, 'codex', LEFT);
  chmodSync(dirname(copyOf(s, 'codex')), 0);
  const r = cli(s, ['install', '--units', 'codex']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(lineCount(r.out, `an older copy is there and is written over: ${copyOf(s, 'codex')}`), 1, r.out);
});

test('under CLAUDE_CONFIG_DIR every `claude mcp` command the dry runs and the project line print names that registry', () => {
  const s = sandbox();
  const dir = join(s.dir, "it's here");
  mkdirSync(dir);
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': entry('codex', { timeout: 1800000 }) },
    projects: { '/work/one': { mcpServers: { 'omelette-grok': entry('grok') } } },
  }));
  const units = ['--units', 'codex,grok'];
  const printed = [['install', '--dry-run', ...units], ['uninstall', '--dry-run', ...units], ['uninstall', ...units]].map((args) => {
    const r = cli(s, args, { CLAUDE_CONFIG_DIR: dir });
    assert.equal(r.code, 0, r.out + r.err);
    return r.out.split('\n').filter((l) => l.includes('claude mcp '));
  });
  assert.deepEqual(printed.map((lines) => lines.length), [4, 3, 1]);
  for (const l of printed.flat()) assert.ok(l.includes(`CLAUDE_CONFIG_DIR='${dir.replace("'", "'\\''")}' claude mcp `), l);
});

test('uninstall judges by the user scope: an entry in a project\'s scope alone was not registered, exit 0, and the line names the project', () => {
  const projects = { '/work/one': { mcpServers: { 'omelette-codex': entry('codex', { env: { TOKEN: 's3cret' } }) } }, '/work/two': { mcpServers: {} } };
  for (const [what, args, says] of [
    ['a run', [], /omelette-codex was not registered — nothing to remove$/m],
    ['a dry run', ['--dry-run'], /\(not registered — a no-op\)$/m],
  ]) {
    const r = cli(sandbox({ projects }), ['uninstall', '--units', 'codex,grok', ...args]);
    assert.equal(r.code, 0, `${what}: ${r.out}${r.err}`);
    assert.match(r.out, says, what);
    assert.doesNotMatch(r.out, /Still registered|FAILED|s3cret/, what);
    assert.equal(lineCount(r.out, '/work/one'), 1, `${what}: ${r.out}`);
    assert.doesNotMatch(r.out, /work\/two/, what);
  }
  // Under a CLAUDE_CONFIG_DIR with no registry yet, HOME's is not the one `claude` uses: neither its entries nor its projects count.
  const s = sandbox({ mcpServers: { 'omelette-codex': entry('codex') }, projects });
  mkdirSync(join(s.dir, 'other'));
  const r = cli(s, ['uninstall', '--units', 'codex'], { CLAUDE_CONFIG_DIR: join(s.dir, 'other') });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /omelette-codex was not registered/);
  assert.doesNotMatch(r.out, /work\/one/);
});
