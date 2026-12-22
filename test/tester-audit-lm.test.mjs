// Tester's rows for audit 2026-12-22, tasks L and M: no variable's value is printed on any path of
// `install`, and a fleet home that is a dangling link is broken however OMELETTE_HOME is spelled.
// Everything runs through the real CLI, in a temp home, with a fake `claude`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const posix = process.platform !== 'win32';

const setup = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-lm-')));

function cli(dir, args, env) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: dir, encoding: 'utf8', timeout: 5000, maxBuffer: 16 * 1024 * 1024,
    env: { PATH: join(dir, 'bin'), HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...env },
  });
  return { code: r.status, text: r.stdout + r.stderr };
}

for (const registered of [true, false]) test(`install with no claude names the copy of a unit it skips, its entry ${registered ? 'there' : 'gone'}, and leaves it as it is`, () => {
  const dir = setup();
  const home = join(dir, 'fleet');
  const copy = join(home, 'install-restore', 'omelette-codex.json');
  mkdirSync(dirname(copy), { recursive: true });
  const held = JSON.stringify({ env: { TOKEN: 's3cret' } });
  writeFileSync(copy, held, { mode: 0o600 });
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: registered ? { 'omelette-codex': { command: 'node', args: ['/x.mjs'] } } : {} }));
  const r = cli(dir, ['install', '--units', 'codex'], { OMELETTE_HOME: home, CODEX_BIN: join(dir, 'no-codex') });
  assert.equal(r.code, 0, r.text);
  assert.equal(r.text.split('\n').filter((l) => l.includes(`left alone: ${copy}`)).length, 1, r.text);
  assert.doesNotMatch(r.text, /s3cret/);
  assert.equal(readFileSync(copy, 'utf8'), held);
});

for (const [command, args] of [['doctor', ['doctor']],['set', ['set', 'codex.enabled=false']]]) {
  test(`${command} on a fleet home that is a dangling link written with a trailing slash refuses it and makes nothing at its end`, { skip: !posix && 'POSIX links' }, () => {
    const dir = setup();
    symlinkSync(join(dir, 'gone'), join(dir, 'home'));
    const r = cli(dir, args, { OMELETTE_HOME: `${join(dir, 'home')}/` });
    assert.equal(existsSync(join(dir, 'gone')), false, `${command} made the directory the link points at`);
    assert.equal(r.code, 1, r.text.slice(0, 2000));
  });
}
