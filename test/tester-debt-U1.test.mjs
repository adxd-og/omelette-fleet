// Debt U1, tested from the spec (.omelette/specs/2026-12-23-debt-design.md, "U1").
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import mistral from '../units/mistral/adapter.mjs';
import { pathEnv } from '../units/mistral/repro.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const DARWIN = process.platform === 'darwin';
const SAVED_TMPDIR = process.env.TMPDIR;
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'u1t-')));
// A server started with a TMPDIR that is not the per-user one: the user's cache directory is then a per-user temp area the temp root does not cover.
process.env.TMPDIR = BASE;
const outside = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of outside) rmSync(d, { recursive: true, force: true });
  rmSync(BASE, { recursive: true, force: true });
});
const CACHE = DARWIN ? realpathSync(execFileSync('/usr/bin/getconf', ['DARWIN_USER_CACHE_DIR'], { timeout: 5_000 }).toString().trim()) : null;

const NO_DONE = { stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote a test\nDONE', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
const gitIn = (cwd, ...args) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...args], { cwd, timeout: 5_000, encoding: 'utf8' });

// Spec point 6: "gemini_test refuses a testCommand program, or an interpreter it needs, whose real path is in another
// per-user temp area, naming the path, before agy runs." The implementer's row names the interpreter by its path in the
// `#!` line; here the line is `#!/usr/bin/env <name>`, and the name is only in such an area, on the server's PATH.
test('through gemini_test: an interpreter a `#!/usr/bin/env` line needs, found only in another per-user temp area, is refused with its path before agy', { skip: !DARWIN, timeout: 30_000 }, async () => {
  const home = realpathSync(mkdtempSync('/private/tmp/u1t-home-'));
  const bin = realpathSync(mkdtempSync(join(CACHE, 'u1t-interp-')));
  outside.push(home, bin);
  const interp = join(bin, 'u1interp');
  writeFileSync(interp, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const fleet = join(home, '.omelette');
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  mkdirSync(fleet);
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const work = join(BASE, 'work');
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  writeFileSync(join(work, '.gitignore'), '/.venv/\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  mkdirSync(join(work, '.venv', 'bin'), { recursive: true });
  writeFileSync(join(work, '.venv', 'bin', 'runner'), '#!/usr/bin/env u1interp\n', { mode: 0o755 });
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, 'patch');
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));

  const spawns = [];
  const isAgy = (o) => o.args.includes('--output-format');
  const wrapped = { ...gemini, tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: async (o) => { spawns.push(o); return isAgy(o) ? NO_DONE : { ...NO_DONE, stdout: '' }; } }) } : t)) };
  const rt = createUnitRuntime(wrapped, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: '/usr/bin/true' }, onResult: () => {} });
  const put = { OMELETTE_ALLOW_REPRO: '1', HOME: home, PATH: `${bin}:${process.env.PATH}` };
  const saved = Object.fromEntries(Object.keys(put).map((k) => [k, process.env[k]]));
  Object.assign(process.env, put);
  let r;
  try {
    r = await rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, deps: ['.venv'], testCommand: ['.venv/bin/runner'] });
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.equal(r.isError, true, `not refused; ${spawns.length} process(es) spawned, agy among them: ${spawns.some(isAgy)}\n${r.text}`);
  assert.ok(r.text.includes(JSON.stringify(interp)) && r.text.includes(dirname(CACHE)), r.text);
  assert.equal(spawns.length, 0, 'nothing spawned');
});

// Spec point 3: the inherited entries that are absolute. `sbin` from /usr resolves to a place the profile reads, so only
// the rule for relative and empty entries leaves it out (in a temp directory the denied-place rule would, on macOS).
test('OMELETTE_REPRO_PATH holds no relative and no empty entry, also one that resolves from the current directory to a readable place', () => {
  const saved = process.cwd();
  process.chdir('/usr');
  try {
    assert.deepEqual(pathEnv({ home: '/nonexistent-home', tmproot: '/nonexistent-temp-root', inherited: 'sbin:./sbin::.:/usr/sbin', binary: '/opt/n/bin/node' }),
      { OMELETTE_REPRO_PATH: '/opt/n/bin:/usr/sbin:/usr/bin:/bin' });
  } finally { process.chdir(saved); }
});

// Spec point 3: nor under the home. Every home a test can make lies in a denied temp place, which drops its entries
// whatever the home rule does; a system directory stands in for a real home, which lies in no denied place. No vendor
// CLI and no command runs: the spawn is stopped once its environment is seen.
test('mistral_security_repro leaves the entries under the operator\'s home, spelled or through a link, out of the commands\' PATH, when the home is in no denied place', { skip: !DARWIN, timeout: 30_000 }, async () => {
  const fleet = join(BASE, 'fleet');
  mkdirSync(fleet);
  const work = join(BASE, 'repro-work');
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  const seen = [];
  const wrapped = {
    ...mistral,
    tools: mistral.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawnSync: () => ({ status: 0, stderr: '' }), spawn: async (o) => { seen.push(o); throw new Error('stopped here'); } }) } : t)),
  };
  const home = '/private/etc'; // /etc is a link to it
  const PATH = ['/private/etc/ssl', '/etc/ssl', '/usr/sbin', '/usr/bin', '/bin'].join(':');
  const put = { OMELETTE_ALLOW_REPRO: '1', HOME: home, PATH };
  const saved = Object.fromEntries(Object.keys(put).map((k) => [k, process.env[k]]));
  const rt = createUnitRuntime(wrapped, { env: { PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: '/usr/bin/true' }, onResult: () => {} });
  Object.assign(process.env, put);
  let r;
  try {
    r = await rt.callTool('mistral_security_repro', { prompt: 'reproduce', cwd: work });
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.equal(seen.length, 1, r.text);
  assert.equal(seen[0].extraEnv.OMELETTE_REPRO_PATH, [dirname(realpathSync(process.execPath)), '/usr/sbin', '/usr/bin', '/bin'].join(':'));
});
