// Tester, audit task A (a broken config never renders defaults): what test/config-refused*.test.mjs
// leave open. Real server processes and the real CLI, temp homes, a fake vendor CLI that records
// that it ran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BROKEN = '{"version":1,"units":{},}';

const count = (text, part) => text.split(part).length - 1;

function setup() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-taska-')));
  return {
    dir,
    file: join(dir, 'fleet.config.json'),
    env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  };
}

/** The tools that run no vendor CLI: the catalog and the spool reader. Everything else spawns. */
const answersAnyway = (unit, name) => name === `${unit}_models` || name === `${unit}_result`;

for (const unit of ['gemini', 'grok', 'codex', 'mistral']) {
  test(`${unit}: a running server that never read a config refuses every tool that runs the vendor CLI, not the first kind only`, { skip: process.platform === 'win32' && 'a shebang' }, async () => {
    const p = setup();
    const ran = join(p.dir, 'vendor.ran');
    const fake = join(p.dir, 'fake-vendor');
    writeFileSync(fake, `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(ran)}, process.argv.slice(2).join(' ') + '\\n');\n`);
    chmodSync(fake, 0o755);
    const server = spawn(process.execPath, [join(ROOT, 'servers', `${unit}.mjs`)], {
      cwd: p.dir,
      timeout: 5000,
      env: { ...p.env, OMELETTE_ALLOW_REPRO: '1', AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake, VIBE_BIN: fake },
    });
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
    try {
      await ask('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 't', version: '0' } });
      const names = (await ask('tools/list', {})).tools.map((t) => t.name);
      const spawning = names.filter((n) => !answersAnyway(unit, n));
      assert.ok(spawning.length > 0, names.join(' '));
      writeFileSync(p.file, BROKEN);
      for (const name of spawning) {
        const r = await ask('tools/call', { name, arguments: { prompt: 'x', cwd: p.dir } });
        assert.equal(r.isError, true, name);
        const text = r.content[0].text;
        assert.ok(text.startsWith(`Error: fleet config: ${p.file}: `) && text.includes('no unit server will start'), `${name}: ${text}`);
      }
      assert.equal(existsSync(ran), false, 'the vendor CLI ran');
      assert.equal(existsSync(join(p.dir, 'results')), false, 'a refused call was spooled');
    } finally {
      server.stdin.end();
      await closed;
    }
  });
}

test('doctor on an unparsable config states no model the config would give: no pinned codex model, no gemini_test model', { skip: process.platform === 'win32' && 'a shebang' }, () => {
  const p = setup();
  const codex = join(p.dir, 'fake-codex');
  writeFileSync(codex, `#!${process.execPath}
const a = process.argv.slice(2).join(' ');
if (a === '--version') console.log('codex-cli 99.0.0');
else if (a === 'login status') console.log('Logged in using ChatGPT');
else if (a === 'debug models --bundled') console.log('{"models":[{"slug":"gpt-6.1-sol","visibility":"list","priority":1}]}');
`);
  chmodSync(codex, 0o755);
  writeFileSync(p.file, BROKEN);
  const r = spawnSync(process.execPath, [join(ROOT, 'bin', 'omelette-fleet.mjs'), 'doctor'], { cwd: p.dir, encoding: 'utf8', timeout: 5000, env: { ...p.env, CODEX_BIN: codex } });
  assert.equal(r.signal, null, 'doctor timed out');
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /CLI default gpt-6\.1-sol — in the catalog/, 'what the CLI says is still reported');
  assert.doesNotMatch(r.stdout, /the fleet pins/);
  assert.doesNotMatch(r.stdout, /gemini_test (open|closed)/);
});
