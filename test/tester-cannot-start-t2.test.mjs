// cannot-start, Task 2 (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, B): what the implementer's rows
// leave open — the check's reading of the result, the real kernel's exit 65 through the piped stderr, a kept run, a
// throwing check, a hostile line.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { profileNotLoaded } from '../core/seatbelt.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'neon-test-')));
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;
const HOMES = DARWIN ? '/private/tmp' : BASE;
const homesMade = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of homesMade) rmSync(d, { recursive: true, force: true });
  rmSync(BASE, { recursive: true, force: true });
});
const STUB_ROW = { timeout: 6_000, skip: !DARWIN };
const KROW = { timeout: 15_000, skip: !KERNEL };

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', timeout: 5_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID } }).toString();

const RUNS = join(BASE, 'omelette-gemini-test');
const runs = () => (existsSync(RUNS) ? readdirSync(RUNS).filter((d) => d.startsWith('run-')) : []);
const isCheck = (args) => args.at(-1) === '/usr/bin/true';
const isAgy = (o) => o.args.includes('--output-format');
const agyOk = () => ({ stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote one test\nDONE', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false });
const testOk = { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };

let tw = 0;
/** A world for gemini_test with ctx.spawn stubbed (agy answers, the test command answers) and ctx.spawnSync = syncStub. */
function world({ syncStub, config = {} }) {
  const home = realpathSync(mkdtempSync(join(HOMES, 'neon-test-home-')));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: config } }));
  const work = join(BASE, `tw${++tw}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  mkdirSync(dirname(join(work, 'README.md')), { recursive: true });
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `tp${tw}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const spawns = [];
  const unit = {
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? {
      ...t,
      run: (a, ctx) => t.run(a, {
        ...ctx,
        spawnSync: syncStub,
        spawn: async (o) => { spawns.push(o); return isAgy(o) ? agyOk() : testOk; },
      }),
    } : t)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: process.execPath }, onResult: () => {} });
  const saved = { OMELETTE_ALLOW_REPRO: process.env.OMELETTE_ALLOW_REPRO, HOME: process.env.HOME };
  const call = async () => {
    process.env.OMELETTE_ALLOW_REPRO = '1';
    process.env.HOME = home;
    try { return await rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'] }); } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  };
  return { call, spawns };
}

test('profileNotLoaded: exit 65 and the first line opening sandbox-exec: — nothing else; the line comes back as written', () => {
  const L = 'sandbox-exec: syntax error: unexpected token';
  assert.equal(profileNotLoaded({ status: 65, stderr: `${L}\nmore\n` }), L);
  assert.equal(profileNotLoaded({ status: 65, stderr: Buffer.from(`${L}\n`) }), L);
  assert.equal(profileNotLoaded({ status: 65, stderr: L }), L);
  for (const r of [
    null, undefined, {},
    { status: 0, stderr: `${L}\n` }, { status: 71, stderr: `${L}\n` }, { status: 64, stderr: `${L}\n` }, { status: null, signal: 'SIGTERM', stderr: `${L}\n` },
    { status: 65, stderr: null }, { status: 65, stderr: '' }, { status: 65 },
    { status: 65, stderr: `warning\n${L}\n` }, // only the FIRST line counts
    { status: 65, stderr: ` ${L}\n` }, { status: 65, stderr: `\n${L}\n` }, { status: 65, stderr: `xsandbox-exec: nope\n` },
  ]) assert.equal(profileNotLoaded(r), null, JSON.stringify(r));
});

test('the real kernel\'s exit 65 reaches the refusal: the check pipes stderr (a parameter the profile reads is not passed)', KROW, async () => {
  const checks = [];
  const w = world({
    syncStub: (bin, args, opts) => {
      if (!isCheck(args)) return spawnSync(bin, args, opts);
      // Drop the first -D pair (CLONE): the real sandbox-exec now refuses the real profile, with its real line.
      const i = args.indexOf('-D');
      const cut = [...args.slice(0, i), ...args.slice(i + 2)];
      const r = spawnSync(bin, cut, opts);
      checks.push({ status: r.status, stderr: String(r.stderr ?? '') });
      return r;
    },
  });
  const r = await w.call();
  assert.equal(checks.length, 1);
  assert.equal(checks[0].status, 65, JSON.stringify(checks));
  assert.ok(checks[0].stderr.startsWith('sandbox-exec:'), checks[0].stderr);
  assert.equal(r.isError, true, r.text);
  const line = checks[0].stderr.split('\n')[0];
  assert.equal(r.text, `Error: gemini_test: the sandbox profile did not load — ${line}; nothing was run. If omelette-fleet was updated while this session was open, restart the session.`);
  assert.equal(w.spawns.length, 0);
  assert.deepEqual(runs(), []);
});

test('a check that throws is not a refusal: the call goes on to agy and the test command', STUB_ROW, async () => {
  const w = world({ syncStub: (bin, args, opts) => { if (isCheck(args)) throw new Error('spawnSync exploded'); return spawnSync(bin, args, opts); } });
  const r = await w.call();
  assert.equal(r.isError, undefined, r.text);
  assert.equal(w.spawns.filter(isAgy).length, 1);
  assert.ok(w.spawns.some((o) => !isAgy(o)), 'the test command ran');
});

test('a refusal under testKeep says where the run was kept and keeps it', STUB_ROW, async () => {
  const w = world({
    config: { testKeep: true },
    syncStub: (bin, args, opts) => (isCheck(args) ? { status: 65, signal: null, stderr: Buffer.from('sandbox-exec: syntax error\n') } : spawnSync(bin, args, opts)),
  });
  const r = await w.call();
  assert.equal(r.isError, true, r.text);
  assert.equal(w.spawns.length, 0);
  const kept = runs();
  assert.equal(kept.length, 1, r.text);
  const dir = join(RUNS, kept[0]);
  assert.ok(r.text.endsWith(`; nothing was run. If omelette-fleet was updated while this session was open, restart the session. — run kept: ${dir}`), r.text);
  execFileSync('/bin/chmod', ['-R', 'u+rwX', dir], { timeout: 5_000 });
  rmSync(dir, { recursive: true, force: true });
});

test('sandbox-exec\'s line is made safe in the refusal: one line, no escape sequences, cut at 200', STUB_ROW, async () => {
  const hostile = `sandbox-exec: \u001b[31mred\u001b[0m ‮${'x'.repeat(400)}`;
  const w = world({ syncStub: (bin, args, opts) => (isCheck(args) ? { status: 65, signal: null, stderr: Buffer.from(`${hostile}\n`) } : spawnSync(bin, args, opts)) });
  const r = await w.call();
  assert.equal(r.isError, true, r.text);
  assert.ok(!/[\u001b‮\n\r]/.test(r.text), JSON.stringify(r.text));
  const m = /did not load — (.*); nothing was run\./.exec(r.text);
  assert.ok(m, r.text);
  assert.ok([...m[1]].length <= 200, `${[...m[1]].length}`);
  assert.ok(m[1].startsWith('sandbox-exec:'), m[1]);
});
