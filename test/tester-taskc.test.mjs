/**
 * omelette-fleet :: test/tester-taskc.test.mjs
 * Task C (install and registrations), the rulings test/install-registrations
 * does not pin. HOME, OMELETTE_HOME, `claude`, `git` and every vendor CLI are
 * the test's own fakes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');

const script = (path, lines) => {
  writeFileSync(path, [`#!${process.execPath}`, ...lines].join('\n'));
  chmodSync(path, 0o755);
  return path;
};

/** Code for a fake: it says it is running, then holds until the reader has left (5 s at most). */
const holdUntil = (go) => `const f = require('fs'); f.writeFileSync(${JSON.stringify(`${go}.held`)}, ''); for (let i = 0; i < 500 && !f.existsSync(${JSON.stringify(go)}); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);`;

function sandbox(registry) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-taskc-'));
  const s = { dir, bin: join(dir, 'bin'), registry: join(dir, '.claude.json'), log: join(dir, 'calls.log'), go: join(dir, 'go') };
  mkdirSync(s.bin);
  script(join(s.bin, 'claude'), [
    `require('fs').appendFileSync(${JSON.stringify(s.log)}, 'claude ' + process.argv.slice(2).join(' ') + '\\n');`,
  ]);
  s.vendor = script(join(s.bin, 'vendor'), [
    'const a = process.argv.slice(2);',
    `require('fs').appendFileSync(${JSON.stringify(s.log)}, 'vendor ' + a.join(' ').replace(/\\n/g, ' ') + '\\n');`,
    "if (a[0] === '--version') { console.log('codex-cli 99.0.0'); process.exit(0); }",
    "console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'ok' } }));",
    "console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }));",
  ]);
  if (registry !== undefined) writeFileSync(s.registry, typeof registry === 'string' ? registry : JSON.stringify(registry));
  return s;
}

const envOf = (s, env) => ({
  PATH: `${s.bin}:/usr/bin:/bin`, HOME: s.dir, OMELETTE_HOME: join(s.dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0',
  AGY_BIN: s.vendor, GROK_BIN: s.vendor, CODEX_BIN: s.vendor, VIBE_BIN: s.vendor, ...env,
});

const cli = (s, args, env = {}) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: s.dir, encoding: 'utf8', timeout: 30_000, env: envOf(s, env) });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

/** Run the CLI and leave as its reader: at once, or with `held` once a fake is holding a step; then release it. */
function leave(s, args, { held = false, env = {} } = {}) {
  const child = spawn(process.execPath, [BIN, ...args], { cwd: s.dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000, env: envOf(s, env) });
  let err = '';
  child.stderr.setEncoding('utf8').on('data', (c) => { err += c; });
  if (!held) child.stdout.destroy();
  else {
    child.stdout.on('data', () => {});
    const poll = setInterval(() => {
      if (!existsSync(`${s.go}.held`)) return;
      clearInterval(poll);
      child.stdout.destroy();
      setTimeout(() => writeFileSync(s.go, ''), 50);
    }, 10);
    child.on('close', () => clearInterval(poll));
  }
  return new Promise((resolve) => { child.on('close', (code) => resolve({ code, err })); });
}

const calls = (s) => (existsSync(s.log) ? readFileSync(s.log, 'utf8').trim().split('\n') : []);
const entry = (unit, more = {}) => ({ type: 'stdio', command: 'node', args: [join(ROOT, 'servers', `${unit}.mjs`)], ...more });

test('with no `claude` on PATH an unreadable .claude.json is still exit 1, and no command is printed to run by hand', () => {
  const s = sandbox('{');
  for (const args of [['install', '--units', 'codex'], ['uninstall', '--units', 'codex']]) {
    const r = cli(s, args, { PATH: join(s.dir, 'nothing-here') });
    assert.equal(r.code, 1, args[0]);
    assert.match(r.err, /cannot be read/);
    assert.doesNotMatch(r.out, /claude mcp/, args[0]);
  }
});

test('a reader that leaves during a removal or the last registration: nothing after that step happens', async () => {
  for (const [args, ran] of [
    [['uninstall', '--units', 'grok,codex'], ['claude mcp remove -s user omelette-grok']],
    [['install', '--units', 'grok'], ['claude mcp remove -s user omelette-grok', 'claude mcp add -s user omelette-grok']],
  ]) {
    const s = sandbox();
    script(join(s.bin, 'claude'), [
      `require('fs').appendFileSync(${JSON.stringify(s.log)}, 'claude ' + process.argv.slice(2, 7).join(' ') + '\\n');`,
      holdUntil(s.go),
    ]);
    const r = await leave(s, args, { held: true });
    assert.deepEqual(r, { code: 141, err: '' }, args[0]);
    assert.deepEqual(calls(s), ran, args[0]);
    assert.equal(existsSync(join(s.dir, 'fleet', 'fleet.config.json')), false, args[0]);
  }
});

test('with no `claude` on PATH, a closed stdout ends `install --rules` before the project files', async () => {
  const s = sandbox();
  const r = await leave(s, ['install', '--rules'], { env: { PATH: join(s.dir, 'nothing-here') } });
  assert.deepEqual(r, { code: 141, err: '' });
  assert.equal(existsSync(join(s.dir, '.claude')), false);
});

test('a reader that leaves during `update`\'s fetch: nothing is pulled', async () => {
  const s = sandbox();
  const root = join(s.dir, 'checkout');
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"omelette-fleet","version":"0.1.0"}');
  script(join(s.bin, 'git'), [
    "const verb = process.argv[4];", // git -C <root> <verb> …
    `require('fs').appendFileSync(${JSON.stringify(s.log)}, verb + '\\n');`,
    `if (verb === 'fetch') { ${holdUntil(s.go)} }`,
    "if (verb === 'rev-list') console.log('2');",
  ]);
  const r = await leave(s, ['update'], { held: true, env: { OMELETTE_PKG_ROOT: root } });
  assert.deepEqual(r, { code: 141, err: '' });
  assert.ok(calls(s).includes('fetch'), calls(s).join());
  assert.equal(calls(s).includes('pull'), false, calls(s).join());
});

test('a reader that leaves while doctor asks a vendor CLI its version: no billed probe follows', async () => {
  // gemini is the first block and mistral the last: one holds for each of the two probes.
  for (const [flag, holds] of [['--probe-sandbox', 'AGY_BIN'], ['--probe-models', 'VIBE_BIN']]) {
    const s = sandbox({ mcpServers: Object.fromEntries(['gemini', 'grok', 'codex', 'mistral'].map((u) => [`omelette-${u}`, entry(u)])) });
    const held = script(join(s.bin, 'held'), [
      `require('fs').appendFileSync(${JSON.stringify(s.log)}, 'vendor ' + process.argv.slice(2).join(' ').replace(/\\n/g, ' ') + '\\n');`,
      holdUntil(s.go),
      "console.log('1.0.0');",
    ]);
    const r = await leave(s, ['doctor', flag], { held: true, env: { [holds]: held } });
    assert.equal(r.code, 141, `${flag} ${r.err}`);
    // Version, login and catalog reads are free; anything else is a run.
    const billed = calls(s).filter((l) => !/^vendor (--version|models|login|debug)\b/.test(l));
    assert.deepEqual(billed.filter((l) => flag === '--probe-sandbox' || l.startsWith('vendor exec')), [], flag);
  }
});
