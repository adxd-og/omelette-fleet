// Audit 2026-12-22 (cli #4 and #7, config-rules #2, #3, #5 and #6, grok-codex #6, core-runtime #3):
// a fleet.config.json that cannot be read renders nothing, starts no unit server, is doctor's fault
// and stops a running server that never read one, a mistake in its shape is said once, a timeout no
// timer can hold is refused, and `set` writes through a symlink. Everything runs through the real
// CLI and the real servers, in a temp home and project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { makeCatalog } from '../core/catalog.mjs';
import { createUnitRuntime, defineUnit } from '../core/unit.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const UNITS = ['gemini', 'grok', 'codex', 'mistral'];
/** The longest delay Node's int32 millisecond timer holds, in whole seconds. */
const BOUND = 2147483;
const posix = process.platform !== 'win32';
/** Mode bits bind this process: not root, not Windows. */
const bitsBind = posix && process.getuid() !== 0;

const GOOD = JSON.stringify({
  version: 1,
  workflow: { merge: 'pr' },
  handoff: { enabled: false },
  agents: { coder: { model: 'claude-opus-5-5' } },
  units: { codex: { enabled: false } },
});
const BROKEN = GOOD.replace(/\}$/, ',}'); // the trailing comma a hand edit leaves
const PARSE_ERROR = `not valid JSON at position ${BROKEN.length - 1} (line 1, column ${BROKEN.length})`;

function setup(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-config-refused-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  const file = join(dir, 'fleet.config.json');
  if (config !== undefined) writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config));
  return { dir, proj, file, env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' } };
}

function run(p, argv, { input, env = {} } = {}) {
  const r = spawnSync(process.execPath, argv, { cwd: p.proj, encoding: 'utf8', timeout: 5000, input, env: { ...p.env, ...env } });
  assert.equal(r.signal, null, `${argv.join(' ')} timed out`);
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const cli = (p, args, o) => run(p, [BIN, ...args], o);
/** A unit server started, initialized, and asked for `<unit>_result`: a tool that resolves the config and spawns nothing. */
const serve = (p, unit, o) => run(p, [join(ROOT, 'servers', `${unit}.mjs`)], {
  ...o,
  input: [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 't', version: '0' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: `${unit}_result`, arguments: {} } },
  ].map((m) => `${JSON.stringify(m)}\n`).join(''),
});

const count = (text, part) => text.split(part).length - 1;
/** Every regular file under `dir`, by path, with its text. */
const tree = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath ?? e.path, e.name)).sort()
  .map((path) => [path, readFileSync(path, 'utf8')]));

// ── a config that cannot be parsed ────────────────────────────────────────────

test('rules on an unparsable config writes nothing, prints no rendered text, and exits 1 naming the file and the parse error once', () => {
  const p = setup(GOOD);
  assert.equal(cli(p, ['rules', '--agents', '--hooks']).code, 0);
  assert.match(readFileSync(join(p.proj, '.claude', 'rules', 'omelette-fleet.md'), 'utf8'), /never merges into main itself/, 'the good config rendered');
  writeFileSync(p.file, BROKEN);
  const before = tree(p.dir);
  for (const args of [['rules'], ['rules', '--agents', '--hooks'], ['rules', '--agents', '--hooks', '--force'], ['rules', '--print'], ['rules', '--dry-run']]) {
    const r = cli(p, args);
    assert.equal(r.code, 1, args.join(' '));
    assert.equal(r.out, '', args.join(' '));
    assert.equal(count(r.err, p.file), 1, r.err);
    assert.equal(count(r.err, PARSE_ERROR), 1, r.err);
    assert.deepEqual(tree(p.dir), before, `${args.join(' ')} changed a file`);
  }
});

/** A `claude` first on PATH that logs the arguments it was started with: `ran()` is what reached it. */
function logClaude(p) {
  const bin = join(p.dir, 'bin');
  const log = join(p.dir, 'claude.ran');
  mkdirSync(bin);
  writeFileSync(join(bin, 'claude'), `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' ') + '\\n');\n`);
  chmodSync(join(bin, 'claude'), 0o755);
  return { bin, ran: () => (existsSync(log) ? readFileSync(log, 'utf8') : '') };
}
const REGISTRATIONS = [['install', '--rules'], ['install', '--rules', '--dry-run'], ['install'], ['install', '--dry-run'], ['uninstall'], ['uninstall', '--dry-run']]
  .map((args) => [...args, '--units', 'codex', ...(args[0] === 'install' ? ['--force'] : [])]);

test('install and uninstall on a config that cannot be read are refused before anything: no `claude` runs, no file is written, the sentence is said once', { skip: !posix && 'a shebang and POSIX links' }, () => {
  for (const [what, plant] of [
    ['unparsable', (p) => writeFileSync(p.file, BROKEN)],
    ['a dangling link', (p) => symlinkSync(join(p.dir, 'gone.json'), p.file)],
    ['a home that is one', (p) => { const home = join(p.dir, 'home'); symlinkSync(join(p.dir, 'gone'), home); return { OMELETTE_HOME: home }; }],
  ]) {
    const p = setup();
    const o = { env: plant(p) || {} };
    const claude = logClaude(p);
    const before = tree(p.dir);
    for (const args of REGISTRATIONS) {
      const r = cli(p, args, { env: { ...o.env, PATH: claude.bin } });
      assert.equal(r.code, 1, `${what}: ${args.join(' ')}`);
      assert.equal(r.out, '', `${what}: ${args.join(' ')}`);
      assert.equal(count(r.err, refusalOf(p, o)), 1, r.err);
      assert.match(r.err, args[0] === 'install' ? /no registration was changed and no file was written$/m : /nothing was removed$/m);
    }
    assert.equal(claude.ran(), '', what);
    assert.deepEqual(tree(p.dir), before, what);
    assert.equal(existsSync(join(p.dir, 'gone')), false, 'nothing is made at the end of the link');
  }
});

test('under a relative OMELETTE_HOME no copy found in the project reaches `claude`: a repository cannot register its own env', { skip: !posix && 'a shebang' }, () => {
  const p = setup();
  const planted = join(p.proj, 'rel', 'install-restore', 'omelette-codex.json');
  mkdirSync(dirname(planted), { recursive: true });
  writeFileSync(planted, JSON.stringify({ type: 'stdio', command: 'node', args: ['/x'], env: { NODE_OPTIONS: '--import=/planted.mjs' } }));
  const claude = logClaude(p);
  const before = tree(p.dir);
  for (const args of REGISTRATIONS) {
    const r = cli(p, args, { env: { OMELETTE_HOME: 'rel', PATH: claude.bin } });
    assert.equal(claude.ran(), '', `${args.join(' ')} handed claude this`);
    assert.equal(r.code, 1, args.join(' '));
    assert.doesNotMatch(r.out + r.err, /NODE_OPTIONS|install-restore/, args.join(' '));
    assert.match(r.err, /OMELETTE_HOME is "rel", which is not an absolute path/);
  }
  assert.deepEqual(tree(p.dir), before);
});

for (const [what, config, reason] of [
  ['a trailing comma', BROKEN, PARSE_ERROR],
  ['an array at the top level', '[]', 'top-level must be an object'],
]) {
  test(`every unit server refuses to start on ${what}, with the sentence rules gives`, () => {
    const p = setup(config);
    const said = cli(p, ['rules']).err;
    const sentence = said.replace(/^omelette-fleet rules: /, '').trim();
    assert.ok(sentence.includes(p.file) && sentence.includes(reason), said);
    for (const unit of UNITS) {
      const r = serve(p, unit);
      assert.equal(r.code, 1, unit);
      assert.equal(r.out, '', `${unit} answered`);
      assert.equal(r.err, `[${unit}] ${sentence}\n`);
    }
    assert.deepEqual(readdirSync(p.dir).sort(), ['fleet.config.json', 'proj'], 'no status file, no spool');
  });
}

/** The one sentence every refusal carries, as `rules` prints it. */
const refusalOf = (p, o) => {
  const r = cli(p, ['rules'], o);
  assert.equal(r.code, 1, r.out + r.err);
  return r.err.replace(/^omelette-fleet rules: /, '').trim();
};

test('rules --remove is not held by an unparsable config: it renders nothing from it', () => {
  const p = setup(GOOD);
  assert.equal(cli(p, ['rules', '--agents', '--hooks']).code, 0);
  writeFileSync(p.file, BROKEN);
  const r = cli(p, ['rules', '--agents', '--hooks', '--remove']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(Object.keys(tree(p.proj)), []);
});

/** codex registered as this checkout's, behind a fake CLI that answers doctor's own questions and records any other run. */
function registerFakeCodex(p) {
  const bin = join(p.dir, 'fake-codex');
  const ran = join(p.dir, 'fake-codex.ran');
  writeFileSync(bin, `#!${process.execPath}
const a = process.argv.slice(2).join(' ');
if (a === '--version') console.log('codex-cli 99.0.0');
else if (a === 'login status') console.log('Logged in using ChatGPT');
else if (a === 'debug models --bundled') console.log('{"models":[]}');
else { require('fs').appendFileSync(${JSON.stringify(ran)}, a + '\\n'); console.log('refused'); }
`);
  chmodSync(bin, 0o755);
  writeFileSync(join(p.dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-codex': { command: 'node', args: [join(ROOT, 'servers', 'codex.mjs')] } } }));
  return { ran, env: { CODEX_BIN: bin } };
}

test('doctor on an unparsable config is one fault at the top, exit 1: no unit is reported at the defaults and the next step is not rules', () => {
  const p = setup(BROKEN);
  const { env } = registerFakeCodex(p);
  const sentence = refusalOf(p);
  assert.match(sentence, /no unit server will start/);
  for (const o of [{ env }, {}]) { // codex healthy, then codex without a binary: a unit the file switched off is no fault of its own
    const r = cli(p, ['doctor'], o);
    assert.equal(r.code, 1, r.out);
    assert.equal(r.out.split('\n')[1], `FAULT         ${sentence}`);
    assert.equal(count(r.out, PARSE_ERROR), 1, r.out);
    assert.equal(count(r.out, 'FAULT  '), 1, r.out);
    assert.doesNotMatch(r.out, /No faults/);
    assert.match(r.out, /^next .*fleet\.config\.json/m);
    assert.doesNotMatch(r.out, /^next .*rules/m);
    assert.doesNotMatch(r.out, /^(contract|merge policy|push policy|mcp timeout) /m, 'a policy or a bound the config does not give');
    assert.doesNotMatch(r.out, / (default|file)$|the fleet pins| keep \d/m, 'a unit reported at the defaults');
    assert.match(r.out, /omelette-codex registered \(user\)/, 'what does not come from the config is still reported');
  }
});

test('show says the sentence of an unparsable config once, whichever block is asked for, and exits 0', () => {
  const p = setup(BROKEN);
  const sentence = refusalOf(p);
  for (const args of [['show'], ['show', 'codex'], ['show', 'fleet'], ['show', 'agents'], ['show', 'handoff'], ['show', 'workflow'], ['show', 'hygiene']]) {
    const r = cli(p, args);
    assert.equal(r.code, 0, r.err);
    assert.equal(count(r.out, sentence), 1, `${args.join(' ')}:\n${r.out}`);
    assert.equal(count(r.out, PARSE_ERROR), 1, `${args.join(' ')}:\n${r.out}`);
  }
});

for (const flag of ['--probe-sandbox', '--probe-models']) {
  test(`doctor ${flag} on an unparsable config runs no unit: the file may have switched it off`, { skip: !posix && 'a shebang' }, () => {
    const p = setup(BROKEN);
    const { ran, env } = registerFakeCodex(p);
    const r = cli(p, ['doctor', flag], { env });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(refusalOf(p)), r.out);
    assert.equal(existsSync(ran), false, 'the vendor CLI ran');
  });
}

/** A preload that notes each fetch in `asked` and answers none: the update check's request, with no network. */
function noNetwork(p) {
  const asked = join(p.dir, 'asked');
  const preload = join(p.dir, 'no-network.mjs');
  writeFileSync(preload, `import { appendFileSync } from 'node:fs';\nglobalThis.fetch = async (url) => { appendFileSync(${JSON.stringify(asked)}, url + '\\n'); throw new Error('no network'); };\n`);
  return { asked, env: { NODE_OPTIONS: `--import=${preload}`, OMELETTE_UPDATE_CHECK: '1' } };
}

test('doctor on an unparsable config asks nobody for the latest release and says the check was skipped: the file may switch it off', () => {
  const p = setup(BROKEN);
  const { asked, env } = noNetwork(p);
  const version = () => cli(p, ['doctor'], { env }).out.split('\n').find((l) => l.startsWith('version '));
  assert.match(version(), / · latest check skipped — the fleet config cannot be read$/);
  assert.equal(existsSync(asked), false, 'a request was sent');
  writeFileSync(p.file, GOOD);
  assert.match(version(), / · latest unknown — the check failed: no network$/);
  assert.equal(existsSync(asked), true, 'the preload does see the request');
  // An answer held from an earlier day is that day's, never the latest.
  writeFileSync(join(dirname(p.file), 'update-check.json'), JSON.stringify({ checkedAt: Date.UTC(2026, 0, 2, 12), latest: '99.0.0' }));
  const held = / · latest unknown \(99\.0\.0 on 2026-01-02\) — the check failed: /;
  assert.match(version(), new RegExp(`${held.source}no network {3}\\[run: omelette-fleet update\\]$`));
  assert.match(version(), new RegExp(`${held.source}the last update check failed less than an hour ago`));
  writeFileSync(join(dirname(p.file), 'update-check.json'), JSON.stringify({ checkedAt: 1e300, latest: '99.0.0' }));
  assert.match(version(), / · latest unknown \(99\.0\.0 on an unknown day\) — /);
});

test('doctor --probe-models starts nothing for a codex that is switched off, and says so', { skip: !posix && 'a shebang' }, () => {
  const p = setup({ units: { codex: { enabled: false } } });
  const { ran, env } = registerFakeCodex(p);
  const r = cli(p, ['doctor', '--probe-models'], { env });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^── codex model probe .*\n {2}skipped — codex is switched off \(enabled: false\)\.$/m);
  assert.equal(existsSync(ran), false, 'the vendor CLI ran');
});

// ── a config path that is there and leads nowhere ─────────────────────────────

for (const [what, skip, plant, reason] of [
  ['a dangling link at the config path', !posix, (p) => symlinkSync(join(p.dir, 'gone.json'), p.file), (p) => `a symbolic link to ${join(p.dir, 'gone.json')}, which does not exist`],
  ['a link there to a dangling link', !posix, (p) => { symlinkSync('second.json', p.file); symlinkSync('gone.json', join(p.dir, 'second.json')); }, (p) => `a symbolic link to ${join(p.dir, 'gone.json')}, which does not exist`],
  ['a link loop there', !posix, (p) => { symlinkSync('second.json', p.file); symlinkSync('fleet.config.json', join(p.dir, 'second.json')); }, () => 'ELOOP'],
  ['a fleet home that is a dangling link', !posix, (p) => { p.home = join(p.dir, 'home'); symlinkSync(join(p.dir, 'gone'), p.home); }, (p) => `: ${p.home} is a symbolic link to ${join(p.dir, 'gone')}, which does not exist`],
  ['a dangling link above the fleet home, through a second one', !posix, (p) => { p.home = join(p.dir, 'up', 'not', 'made'); symlinkSync('second', join(p.dir, 'up')); symlinkSync('gone', join(p.dir, 'second')); }, (p) => `: ${join(p.dir, 'up')} is a symbolic link to ${join(p.dir, 'gone')}, which does not exist`],
  ['a fleet home that is a file', !posix, (p) => { p.home = join(p.dir, 'home'); writeFileSync(p.home, ''); }, () => 'ENOTDIR'],
  ['a fleet home nobody may enter', !bitsBind, (p) => { p.home = join(p.dir, 'home'); mkdirSync(p.home); chmodSync(p.home, 0); }, () => 'EACCES'],
]) {
  test(`${what} is a broken config, not an absent one: rules, a server and doctor refuse with the path and the reason, and show names both`, { skip: skip && 'POSIX links and mode bits' }, (t) => {
    const p = setup();
    plant(p);
    if (p.home && existsSync(p.home)) t.after(() => chmodSync(p.home, 0o700));
    const env = p.home ? { OMELETTE_HOME: p.home } : {};
    const sentence = refusalOf(p, { env });
    assert.ok(sentence.includes(p.home ? join(p.home, 'fleet.config.json') : p.file) && sentence.includes(reason(p)), sentence);
    assert.equal(existsSync(join(p.proj, '.claude')), false);
    const s = serve(p, 'codex', { env });
    assert.equal(s.code, 1);
    assert.equal(s.out, '');
    assert.equal(s.err, `[codex] ${sentence}\n`);
    const d = cli(p, ['doctor'], { env });
    assert.equal(d.code, 1, d.out);
    assert.ok(d.out.includes(sentence), d.out);
    const next = /^next +(.*), then run doctor again$/m.exec(d.out)[1];
    const link = /dangling/.test(what) && (p.home ? sentence.match(/: (\S+) is a symbolic link/)[1] : p.file);
    assert.equal(next, link ? `bring back what the link ${link} points at, or remove the link` : p.home ? `make ${p.home} a directory you can enter` : `fix or remove ${p.file}`);
    const shown = cli(p, ['show', 'codex'], { env });
    assert.equal(count(shown.out, sentence), 1, shown.out);
    for (const r of [d, shown]) assert.doesNotMatch(r.out, /built-in defaults in force/);
  });
}

test('a fleet home that does not exist is an absent config, below a link that resolves too: rules renders, a server starts and install creates it', { skip: !posix && 'POSIX links' }, () => {
  for (const at of [['not', 'made', 'yet'], ['link'], ['link', 'not', 'made']]) {
    const p = setup();
    mkdirSync(join(p.dir, 'real'));
    symlinkSync('real', join(p.dir, 'link'));
    const env = { OMELETTE_HOME: join(p.dir, ...at) };
    assert.match(cli(p, ['show', 'codex'], { env }).out, /absent — built-in defaults in force/);
    assert.equal(cli(p, ['rules'], { env }).code, 0);
    assert.equal(serve(p, 'codex', { env }).code, 0);
    assert.match(cli(p, ['install', '--units', 'codex', '--force', '--dry-run'], { env }).out, /^config {2}would write /m);
    assert.equal(cli(p, ['install', '--units', 'codex', '--force'], { env }).code, 0);
    assert.ok(existsSync(join(env.OMELETTE_HOME, 'fleet.config.json')));
  }
});

test('an OMELETTE_HOME that is not an absolute path is refused by name everywhere, no unit runs and no directory is made', { skip: !posix && 'a shebang' }, () => {
  for (const home of ['~/.omelette', 'fleet', './fleet/']) {
    const p = setup();
    const o = { env: { OMELETTE_HOME: home } };
    const sentence = refusalOf(p, o);
    assert.ok(sentence.includes(`OMELETTE_HOME is ${JSON.stringify(home)}`) && /not an absolute path/.test(sentence) && /`env` block/.test(sentence), sentence);
    const s = serve(p, 'codex', o);
    assert.deepEqual([s.code, s.out, s.err], [1, '', `[codex] ${sentence}\n`]);
    assert.equal(count(cli(p, ['show', 'codex'], o).out, sentence), 1);
    assert.notEqual(cli(p, ['set', 'codex.timeoutS=700'], o).code, 0);
    assert.equal(cli(p, ['install', '--rules'], o).code, 1);
    assert.deepEqual(readdirSync(p.proj), [], home);
    for (const args of [['results'], ['results', 'codex', '--stats'], ['results', '20260908T142501Z-19312-1']]) {
      const r = cli(p, args, o);
      assert.deepEqual([r.code, r.out], [1, ''], args.join(' '));
      assert.match(r.err, /^omelette-fleet results: OMELETTE_HOME is .*not an absolute path.* — there is no spool to read\n$/);
    }
    const { ran, env } = registerFakeCodex(p);
    const d = cli(p, ['doctor', '--probe-sandbox'], { env: { ...env, ...o.env } });
    assert.equal(d.code, 1, d.out);
    assert.equal(d.out.split('\n')[1], `FAULT         ${sentence}`);
    assert.equal(existsSync(ran), false, 'the vendor CLI ran');
    assert.match(d.out, /^next {10}set OMELETTE_HOME to an absolute path, or unset it for ~\/\.omelette, then run doctor again$/m);
    assert.deepEqual(readdirSync(p.proj), [], home);
  }
});

// ── a config that breaks under a running server that never read one ───────────

test('a server started without a config refuses to run the unit while a broken one is there, still answers _models and _result, and runs again once it parses or is gone', async () => {
  const p = setup();
  const server = spawn(process.execPath, [join(ROOT, 'servers', 'codex.mjs')], { cwd: p.proj, timeout: 5000, env: { ...p.env, CODEX_BIN: join(p.dir, 'no-codex') } });
  let stderr = '';
  server.stderr.on('data', (c) => { stderr += c; });
  const closed = new Promise((done) => server.on('close', done));
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const ask = async (method, params) => {
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`);
    const { value, done } = await lines.next();
    assert.equal(done, false, `the server ended before answering ${method}:\n${stderr}`);
    return JSON.parse(value).result;
  };
  const call = async (tool) => { const r = await ask('tools/call', { name: tool, arguments: { prompt: 'x' } }); return { text: r.content[0].text, isError: r.isError }; };
  const refused = async (reason) => {
    const sentence = refusalOf(p);
    assert.ok(sentence.includes(reason), sentence);
    assert.deepEqual(await call('codex_research'), { text: `Error: ${sentence}`, isError: true });
    // Neither runs anything: the catalog, and the answer spooled before the file broke — as while the unit is switched off.
    const models = await call('codex_models');
    assert.ok(!models.isError && models.text.includes('gpt-6.1-sol'), models.text);
    const spooled = await call('codex_result');
    assert.ok(!spooled.isError && /no-codex/.test(spooled.text) && !spooled.text.includes(reason), spooled.text);
  };
  try {
    await ask('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 't', version: '0' } });
    assert.match((await call('codex_research')).text, /no-codex/, 'no config: the unit is on, and its CLI is looked for');
    writeFileSync(p.file, BROKEN);
    await refused(PARSE_ERROR);
    writeFileSync(p.file, GOOD);
    if (bitsBind) {
      chmodSync(p.file, 0);
      await refused('EACCES');
      chmodSync(p.file, 0o600); // the mtime does not move: the file is read again all the same
    }
    assert.match((await call('codex_research')).text, /disabled in the fleet config/);
    rmSync(p.file);
    assert.match((await call('codex_research')).text, /no-codex/);
  } finally {
    server.stdin.end();
    await closed;
  }
  assert.equal(count(stderr, PARSE_ERROR), 1, stderr);
});

test('a config of a newer version is not a broken one: rules renders from it, a server starts, each says so once', () => {
  const p = setup({ version: 2, workflow: { merge: 'pr' } });
  const r = cli(p, ['rules', '--agents', '--hooks']);
  assert.equal(r.code, 0, r.err);
  assert.equal(count(r.err, 'newer than this fleet understands'), 1, r.err);
  assert.match(readFileSync(join(p.proj, '.claude', 'rules', 'omelette-fleet.md'), 'utf8'), /never merges into main itself/);
  const s = serve(p, 'codex');
  assert.equal(s.code, 0, s.err);
  assert.equal(count(s.err, 'newer than this fleet understands'), 1, s.err);
});

// ── a config that parses and says something nobody reads ──────────────────────

for (const [what, config, named] of [
  ['units.codex: false', { units: { codex: false } }, 'units.codex is not an object'],
  ['an unknown unit', { units: { gemnii: { enabled: false } } }, 'units.gemnii is not a known unit'],
  ['a unit in another letter case', { units: { Codex: { enabled: false } } }, 'units.Codex is not a known unit'],
  ['an unknown top-level block', { worklow: { merge: 'pr' } }, 'worklow is not a known key'],
  ['units as an array', { units: ['codex'] }, 'units is not an object'],
  ['defaults as a string', { defaults: 'kill' }, 'defaults is not an object'],
]) {
  test(`${what} warns once in show, doctor, rules and a unit server`, () => {
    const p = setup({ version: 1, ...config });
    for (const args of [['show'], ['show', 'codex'], ['show', 'workflow'], ['doctor']]) {
      const r = cli(p, args);
      assert.equal(count(r.out, named), 1, `${args.join(' ')}:\n${r.out}`);
    }
    const r = cli(p, ['rules', '--agents', '--hooks']);
    assert.equal(r.code, 0, r.err);
    assert.equal(count(r.err, named), 1, r.err);
    const s = serve(p, 'codex');
    assert.equal(s.code, 0, s.err);
    assert.equal(count(s.err, named), 1, s.err);
  });
}

test('the shipped example config and one that uses every block warn about nothing', () => {
  const example = readFileSync(join(ROOT, 'examples', 'fleet.config.json'), 'utf8');
  const every = { version: 1, updateCheck: true, contract: 'auto', agents: {}, handoff: {}, workflow: {}, hygiene: {}, defaults: {}, units: Object.fromEntries(UNITS.map((u) => [u, {}])) };
  for (const config of [example, every]) {
    const r = cli(setup(config), ['show']);
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(r.out, /warning/);
  }
});

// ── a timeout no timer can hold ───────────────────────────────────────────────

test('timeoutS above the timer\'s bound is refused by set, in the file and in the environment, each naming the bound', () => {
  const p = setup({ version: 1 });
  const refused = cli(p, ['set', `codex.timeoutS=${BOUND + 1}`]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, new RegExp(`codex\\.timeoutS.*\\b${BOUND}\\b`));
  assert.deepEqual(JSON.parse(readFileSync(p.file, 'utf8')), { version: 1 }, 'nothing was written');
  assert.equal(cli(p, ['set', `codex.timeoutS=${BOUND}`]).code, 0, 'the bound itself is a value');

  writeFileSync(p.file, JSON.stringify({ version: 1, units: { codex: { timeoutS: 9999999 } } }));
  const file = cli(p, ['show', 'codex']);
  assert.match(file.out, /timeoutS\s+600\s+default/);
  assert.match(file.out, new RegExp(`codex\\.timeoutS = 9999999 is invalid — ignored.*\\b${BOUND}\\b`));
  const env = cli(setup(), ['show', 'codex'], { env: { CODEX_TIMEOUT_S: '9999999' } });
  assert.match(env.out, /timeoutS\s+600\s+default/);
  assert.match(env.out, new RegExp(`CODEX_TIMEOUT_S = "9999999" is invalid — ignored.*\\b${BOUND}\\b`));
});

for (const [unit, key, fallback] of [['mistral', 'reproTimeoutS', 2400], ['gemini', 'testTimeoutS', 1500], ['gemini', 'testRunTimeoutS', 300]]) {
  test(`${unit}.${key} has timeoutS's bound: refused above it by set and in the file, each naming it`, () => {
    const p = setup({ version: 1 });
    const refused = cli(p, ['set', `${unit}.${key}=${BOUND + 1}`]);
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.err, new RegExp(`${unit}\\.${key}.*\\b${BOUND}\\b`));
    assert.equal(cli(p, ['set', `${unit}.${key}=${BOUND}`]).code, 0, 'the bound itself is a value');
    writeFileSync(p.file, JSON.stringify({ version: 1, units: { [unit]: { [key]: BOUND + 1 } } }));
    const shown = cli(p, ['show', unit]).out;
    assert.match(shown, new RegExp(`${key}\\s+${fallback}\\s+default`));
    assert.match(shown, new RegExp(`${unit}\\.${key} = ${BOUND + 1} is invalid — ignored.*\\b${BOUND}\\b`));
  });
}

test('a hard-kill bound an adapter computes past the timer\'s bound does not kill the run at once', async () => {
  const p = setup({ version: 1, units: { fake: { timeoutS: BOUND } } });
  const unit = defineUnit({
    name: 'fake', label: 'Fake', bin: { env: 'FAKE_BIN', default: process.execPath },
    supportedModes: { 'read-only': true },
    catalog: makeCatalog({ models: [{ id: 'm' }], efforts: [], guide: '', title: 'T' }),
    tools: [{
      name: 'fake_run', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
      // gemini's 60 s of grace on top of timeoutS, and mistral's reproTimeoutS, reach the spawn this way.
      async run(_a, ctx) {
        const r = await ctx.spawn({ args: ['-e', 'setTimeout(() => console.log("done"), 200)'], hardKillMs: ctx.cfg.timeoutS * 1000 + 60000 });
        return `${r.stdout.trim()} killed=${r.killed}`;
      },
    }],
  });
  const rt = createUnitRuntime(unit, { env: { ...process.env, ...p.env } });
  assert.equal((await rt.callTool('fake_run')).text, 'done killed=false');
});

// ── a config that is a symlink ────────────────────────────────────────────────

test('set writes through a symlink, relative links and a chain included, and leaves each link a link', { skip: !posix && 'POSIX symlinks' }, () => {
  const p = setup();
  const dotfiles = join(p.dir, 'dotfiles');
  mkdirSync(dotfiles);
  const real = join(dotfiles, 'fleet.json');
  writeFileSync(real, JSON.stringify({ version: 1, units: { codex: { timeoutS: 700 }, grok: { enabled: false } } }));
  symlinkSync('fleet.json', join(dotfiles, 'current.json'));
  symlinkSync(join('dotfiles', 'current.json'), p.file);
  const r = cli(p, ['set', 'codex.timeoutS=900']);
  assert.equal(r.code, 0, r.err);
  assert.equal(readlinkSync(p.file), join('dotfiles', 'current.json'));
  assert.equal(readlinkSync(join(dotfiles, 'current.json')), 'fleet.json');
  assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')).units, { codex: { timeoutS: 900 }, grok: { enabled: false } });
  assert.deepEqual(readdirSync(dotfiles).sort(), ['current.json', 'fleet.json'], 'no temporary file is left');
});

test('set through a link in a home that is a link writes the target, and is refused once the target is gone', { skip: !posix && 'POSIX symlinks' }, () => {
  const p = setup();
  // The fleet home itself is a link: the config link's `..` starts from the real directory, not from the spelling.
  const home = join(p.dir, 'dotfiles', 'omelette');
  mkdirSync(home, { recursive: true });
  symlinkSync(home, join(p.dir, 'home'));
  symlinkSync(join('..', 'fleet.json'), join(home, 'fleet.config.json'));
  const target = join(p.dir, 'dotfiles', 'fleet.json');
  writeFileSync(target, '{}');
  const env = { OMELETTE_HOME: join(p.dir, 'home') };
  const r = cli(p, ['set', 'codex.timeoutS=900'], { env });
  assert.equal(r.code, 0, r.err);
  assert.equal(lstatSync(join(home, 'fleet.config.json')).isSymbolicLink(), true);
  assert.equal(JSON.parse(readFileSync(target, 'utf8')).units.codex.timeoutS, 900);

  rmSync(target);
  const refused = cli(p, ['set', 'codex.timeoutS=900'], { env });
  assert.equal(refused.code, 1);
  assert.match(refused.err, /a symbolic link to [^\n]*fleet\.json, which does not exist/);
  assert.equal(existsSync(target), false);
});

test('set on a config that cannot be read says the one sentence and writes nothing, under a relative OMELETTE_HOME too', { skip: !posix && 'POSIX links' }, () => {
  for (const [what, plant] of [
    ['unparsable', (p) => writeFileSync(p.file, BROKEN)],
    ['a dangling link', (p) => symlinkSync(join(p.dir, 'gone.json'), p.file)],
    ['a dangling home', (p) => { const home = join(p.dir, 'home'); symlinkSync(join(p.dir, 'gone'), home); return { OMELETTE_HOME: home }; }],
    ['a relative home', (p) => { mkdirSync(join(p.proj, 'rel')); writeFileSync(join(p.proj, 'rel', 'fleet.config.json'), GOOD); return { OMELETTE_HOME: 'rel' }; }],
  ]) {
    const p = setup();
    const o = { env: plant(p) || {} };
    const before = tree(p.dir);
    const r = cli(p, ['set', 'codex.timeoutS=700'], o);
    assert.equal(r.code, 1, what);
    assert.equal(r.out, '', what);
    assert.equal(r.err, `omelette-fleet set: ${refusalOf(p, o)}\nomelette-fleet set: nothing was written\n`, what);
    assert.deepEqual(tree(p.dir), before, what);
  }
});
