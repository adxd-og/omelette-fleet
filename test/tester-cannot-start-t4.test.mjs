// cannot-start Task 4 second tester (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, design B, last
// paragraph, and the session's call 2): the rows gemini-test.test.mjs and tester-neon-t11-12.test.mjs leave open. A later
// round that ends exit 65 with sandbox-exec's line stops the call there; the line must open the output; a stop is not a
// DONE; the line in `ended` is made safe and bounded.
// Stub ctx.spawn on Darwin; the profile check before round 1 is the real one. HOME is a `neon-test-home-` dir.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const DARWIN = process.platform === 'darwin';
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'neon-test-')));
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const homesMade = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of homesMade) rmSync(d, { recursive: true, force: true });
  rmSync(BASE, { recursive: true, force: true });
});
const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID }, timeout: 5_000 }).toString();
const STUB_ROW = { timeout: 8_000, skip: !DARWIN };
const LOAD_LINE = 'sandbox-exec: invalid data type of path filter; expected pattern, got boolean';

async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const put = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  put(vars);
  try { return await fn(); } finally { put(saved); }
}

let tw = 0;
function world({ stub }) {
  const home = realpathSync(mkdtempSync(join(DARWIN ? '/private/tmp' : BASE, 'neon-test-home-')));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const work = join(BASE, `tw${++tw}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `tp${tw}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const spawns = [];
  // The profile check passes before round 1 and is refused after it, so a round's own sandbox-exec line is the profile's.
  let checks = 0;
  const syncStub = (bin, args, opts) => (args.at(-1) === '/usr/bin/true' && checks++ > 0
    ? { status: 65, signal: null, stderr: Buffer.from(`${LOAD_LINE}\n`) }
    : spawnSync(bin, args, opts));
  const unit = {
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, spawnSync: syncStub, spawn: async (o) => { spawns.push(o); return stub(o, spawns.length); } }),
    } : t)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: '/bin/echo' }, onResult: () => {} });
  const call = (args = {}) => withEnv({ OMELETTE_ALLOW_REPRO: '1', HOME: home }, () => rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'], ...args }));
  return { call, spawns };
}

const agyOk = (o = {}) => ({ stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote one test\nDONE', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 }, ...o }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false });
const testOk = (code = 0) => ({ stdout: '', stderr: '', code, signal: null, killed: false, capped: false, cancelled: false });
const isAgy = (o) => o.args.includes('--output-format');
const NO_DONE = agyOk({ response: 'wrote a test' });
const headerOf = (text) => text.split('\n')[0];
const roundLines = (text) => text.split('\n').filter((l) => /^round \d+ \u{b7} /u.test(l));

function scripted({ agy = [agyOk()], test = [{ out: 'ok 1\n', code: 0 }] }) {
  let a = 0;
  let t = 0;
  return async (o) => {
    if (isAgy(o)) {
      const k = ++a;
      mkdirSync(join(o.cwd, 'test'), { recursive: true });
      writeFileSync(join(o.cwd, 'test', `r${k}.test.mjs`), `round ${k}\n`);
      return agy[Math.min(k, agy.length) - 1];
    }
    const s = test[Math.min(++t, test.length) - 1];
    if (s.out) writeSync(o.outFd, s.out);
    return { ...testOk(s.code ?? 0), ...(s.cancelled ? { cancelled: true, killed: true, code: null, signal: 'SIGKILL' } : {}) };
  };
}

test('a profile that stops loading after round 1 passed ends the call at round 2, not at rounds', STUB_ROW, async () => {
  const w = world({ stub: scripted({ agy: [NO_DONE], test: [{ out: 'not ok 1\n', code: 1 }, { out: `${LOAD_LINE}\n`, code: 65 }] }) });
  const r = await w.call({ rounds: 4 });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(w.spawns.filter(isAgy).length, 2);
  assert.ok(headerOf(r.text).includes(` \u{b7} 2 of at most 4 rounds \u{b7} ended: the sandbox profile did not load \u{2014} ${LOAD_LINE} \u{b7} `), headerOf(r.text));
});

test('a round that answers DONE but whose test run did not start is not a DONE', STUB_ROW, async () => {
  const w = world({ stub: scripted({ agy: [agyOk()], test: [{ out: `${LOAD_LINE}\n`, code: 65 }] }) });
  const r = await w.call({ rounds: 3 });
  assert.ok(headerOf(r.text).includes('ended: the sandbox profile did not load'), headerOf(r.text));
  assert.equal(headerOf(r.text).includes('ended: DONE'), false);
});

test('exit 65 whose first line does not open with sandbox-exec: (it is on the second, or inside the first) does not stop the rounds', STUB_ROW, async () => {
  for (const out of [`a test said so\n${LOAD_LINE}\n`, `a test said ${LOAD_LINE}\n`]) {
    const w = world({ stub: scripted({ agy: [NO_DONE], test: [{ out, code: 65 }] }) });
    const r = await w.call({ rounds: 3 });
    assert.equal(w.spawns.filter(isAgy).length, 3, out);
    assert.ok(headerOf(r.text).includes('ended: rounds reached'), headerOf(r.text));
    assert.match(roundLines(r.text)[0], /test command: exit 65 /);
  }
});

test('exit 71 with sandbox-exec\'s line does not stop the rounds (only exit 65 does)', STUB_ROW, async () => {
  const w = world({ stub: scripted({ agy: [NO_DONE], test: [{ out: 'sandbox-exec: execvp() of \'/x\' failed: Permission denied\n', code: 71 }] }) });
  const r = await w.call({ rounds: 3 });
  assert.equal(w.spawns.filter(isAgy).length, 3);
  assert.ok(headerOf(r.text).includes('ended: rounds reached'), headerOf(r.text));
});

test('the line in `ended` is one bounded line without control characters', STUB_ROW, async () => {
  const hostile = `sandbox-exec: \u{1b}[31mred\u{1b}[0m ${'x'.repeat(400)}`;
  const w = world({ stub: scripted({ agy: [NO_DONE], test: [{ out: `${hostile}\nsecond line\n`, code: 65 }] }) });
  const r = await w.call({ rounds: 3 });
  const h = headerOf(r.text);
  assert.ok(h.includes('ended: the sandbox profile did not load \u{2014} sandbox-exec: '), h);
  assert.equal(/[\u0000-\u0008\u000b-\u001f\u007f]/.test(h), false, JSON.stringify(h));
  assert.equal(h.includes('second line'), false);
  assert.ok(!h.includes('x'.repeat(201)), 'the line is cut at 200');
  assert.equal(w.spawns.filter(isAgy).length, 1);
});

test('a stop in the last allowed round names the profile, not rounds reached', STUB_ROW, async () => {
  const w = world({ stub: scripted({ agy: [NO_DONE], test: [{ out: `${LOAD_LINE}\n`, code: 65 }] }) });
  const r = await w.call({ rounds: 1 });
  assert.ok(headerOf(r.text).includes(`ended: the sandbox profile did not load \u{2014} ${LOAD_LINE}`), headerOf(r.text));
  assert.equal(headerOf(r.text).includes('rounds reached'), false);
});
