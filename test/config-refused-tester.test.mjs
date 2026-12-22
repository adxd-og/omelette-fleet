// Tester, task C01 (a unit server never runs on defaults it was not given): the diff's tests cover
// the START of a server on a broken file; this one pins the file breaking UNDER a running server,
// where a switched-off unit must stay off. A real server process, a temp home, no vendor CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

test('a config that breaks under a running server leaves a switched-off unit off, and says why once on stderr', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-c01-')));
  const file = join(dir, 'fleet.config.json');
  writeFileSync(file, JSON.stringify({ version: 1, units: { codex: { enabled: false } } }));
  const server = spawn(process.execPath, [join(ROOT, 'servers', 'codex.mjs')], {
    cwd: dir,
    timeout: 5000,
    // Nothing to run even if the unit were wrongly enabled: no PATH, and a binary that does not exist.
    env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', CODEX_BIN: join(dir, 'no-codex') },
  });
  let stderr = '';
  server.stderr.on('data', (c) => { stderr += c; });
  const closed = new Promise((done) => server.on('close', done));
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const ask = async (method, params) => {
    const want = ++id;
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: want, method, params })}\n`);
    for (;;) {
      const { value, done } = await lines.next();
      assert.equal(done, false, `the server ended before answering ${method}:\n${stderr}`);
      const message = JSON.parse(value);
      if (message.id === want) return message.result;
    }
  };
  const research = async () => (await ask('tools/call', { name: 'codex_research', arguments: { prompt: 'x' } })).content[0].text;
  try {
    await ask('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 't', version: '0' } });
    assert.match(await research(), /disabled in the fleet config/);

    writeFileSync(file, '{ "version": 1, "units": { "codex": { "enabled": false, } } }');
    // A second apart from the good file, so the re-read never depends on the filesystem's mtime grain.
    const later = new Date(Date.now() + 2000);
    utimesSync(file, later, later);
    assert.match(await research(), /disabled in the fleet config/);
    assert.match(await research(), /disabled in the fleet config/);
  } finally {
    server.stdin.end();
    await closed;
  }
  assert.equal(stderr.split(`fleet config: ${file}: `).length - 1, 1, stderr);
});
