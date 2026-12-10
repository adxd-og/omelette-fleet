// honest-runs A (the first two bullets) and B (the clone's messages), tested through gemini_test's real runtime with no
// seam (ctx.minRoundMs is a test world's, never set by a call). Spec: git show 376fc0a:docs/superpowers/specs/2026-12-09-honest-runs-design.md.
// The clock is frozen for the rows that name the boundary, so `left` is exactly the budget less what a stub round "took".
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'neon-test-')));
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const DARWIN = process.platform === 'darwin';
const HOMES = DARWIN ? '/private/tmp' : BASE;
const homesMade = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of homesMade) rmSync(d, { recursive: true, force: true });
  rmSync(BASE, { recursive: true, force: true });
});
const ROW = { timeout: 20_000, skip: !DARWIN };

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID }, timeout: 5_000 }).toString();

const RUNS = join(BASE, 'omelette-gemini-test');
const runs = () => (existsSync(RUNS) ? readdirSync(RUNS).filter((d) => d.startsWith('run-')) : []);
const NO_DONE = { stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote a test', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
const isAgy = (o) => o.args.includes('--output-format');
const headerOf = (text) => text.split('\n')[0];

/** Runs `fn(clock)` with Date.now frozen at one instant plus `clock.ms`, which `fn` raises; put back after. */
async function frozen(fn) {
  const realNow = Date.now;
  const at = realNow();
  const clock = { ms: 0 };
  Date.now = () => at + clock.ms;
  try { return await fn(clock); } finally { Date.now = realNow; }
}

let tw = 0;
/**
 * A world over the real gemini unit: no seam in ctx. `stub` replaces ctx.spawn only (agy and the test command);
 * `agy(k, o, clock)` is round k's body, `argsExtra` and `env` reach the call itself.
 */
function world({ config = {}, agy = () => {}, env = {}, logs = [] } = {}) {
  const home = realpathSync(mkdtempSync(join(HOMES, 'neon-test-home-')));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: config } }));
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
  const syncs = [];
  let agyRounds = 0;
  const unit = {
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? {
      ...t,
      run: (a, ctx) => t.run(a, {
        ...ctx,
        log: (l) => { logs.push(l); ctx.log(l); },
        spawnSync: (...x) => { syncs.push(x); return spawnSync(...x); },
        spawn: async (o) => {
          spawns.push(o);
          if (isAgy(o)) {
            const k = ++agyRounds;
            mkdirSync(join(o.cwd, 'test'), { recursive: true });
            writeFileSync(join(o.cwd, 'test', `r${k}.test.mjs`), `round ${k}\n`);
            agy(k, o);
            return NO_DONE;
          }
          return { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
        },
      }),
    } : t)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: '/usr/bin/true', ...env }, onResult: () => {} });
  const call = (args = {}, vars = {}) => {
    const put = { OMELETTE_ALLOW_REPRO: '1', HOME: home, ...vars };
    const saved = Object.fromEntries(Object.keys(put).map((k) => [k, process.env[k]]));
    const set = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
    set(put);
    return rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'], ...args })
      .finally(() => set(saved));
  };
  return { home, work, call, spawns, syncs };
}

const REFUSAL = (n) => `Error: gemini.testTimeoutS must be at least 90 — a round needs agy's kill grace and 30 s more (configured: ${n})`;
const printS = (o) => o.args[o.args.indexOf('--print-timeout') + 1];

// spec A bullet 2: the floor is 90, in the budget's own unit; 89 is refused before anything is made, 90 and 91 are not.
test('a budget of 89 is refused before the copy or the profile check; 90 and 91 are not refused and give round 1 agy\'s 30 s and 31 s', ROW, async () => {
  const before = runs();
  const w89 = world({ config: { testTimeoutS: 89 } });
  const r = await w89.call();
  assert.equal(r.isError, true, r.text);
  assert.equal(r.text, REFUSAL(89));
  assert.equal(w89.spawns.length, 0);
  assert.equal(w89.syncs.length, 0, 'no profile check ran');
  assert.deepEqual(runs(), before, 'no run dir was made');

  for (const [budget, print, hardKill] of [[90, '30s', 90_000], [91, '31s', 91_000]]) {
    await frozen(async (clock) => {
      const w = world({ config: { testTimeoutS: budget }, agy: (k) => { if (k === 1) clock.ms += 1_000_000; } });
      const a = await w.call();
      assert.equal(a.isError, undefined, a.text);
      const agy = w.spawns.filter(isAgy);
      assert.equal(agy.length, 1, `budget ${budget}: round 1 started`);
      assert.equal(printS(agy[0]), print, `budget ${budget}`);
      assert.equal(agy[0].hardKillMs, hardKill, `budget ${budget}`);
    });
  }
});

// spec A bullet 1, a later round: exactly 90 s left starts it, one millisecond less does not.
test('round 2 starts with exactly 90 s of the budget left and not with 1 ms less', ROW, async () => {
  await frozen(async (clock) => {
    const on = world({ config: { testTimeoutS: 150 }, agy: (k) => { clock.ms += k === 1 ? 60_000 : 1; } });
    const r = await on.call();
    assert.equal(r.isError, undefined, r.text);
    const agy = on.spawns.filter(isAgy);
    assert.equal(agy.length, 2, 'round 2 started at 90 s left');
    assert.equal(printS(agy[1]), '30s');
    assert.equal(agy[1].hardKillMs, 90_000);
  });
  await frozen(async (clock) => {
    const off = world({ config: { testTimeoutS: 150 }, agy: (k) => { if (k === 1) clock.ms += 60_001; } });
    const r = await off.call();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(off.spawns.filter(isAgy).length, 1, 'no round 2 at 89.999 s left');
    assert.ok(headerOf(r.text).includes(' · 1 of at most 3 rounds · ended: the call\'s budget (gemini.testTimeoutS) was spent · '), headerOf(r.text));
  });
});

// spec A bullet 1: «the check stands in both places of the loop … before the chmod -R and the link walk». A link planted in
// round 1 is found by round 2's walk when the budget allows it, and is never looked at when it does not.
test('a round with less than 90 s left ends the call before the link walk of that round', ROW, async () => {
  const plant = (o) => symlinkSync(join(dirname(o.cwd), 'tmp'), join(o.cwd, 'lk'));
  await frozen(async (clock) => {
    const control = world({ config: { testTimeoutS: 150 }, agy: (k, o) => { if (k === 1) plant(o); clock.ms += 0; } });
    const c = await control.call();
    assert.ok(headerOf(c.text).includes('ended: a link in the copy leads into the run\'s directory outside the copy: lk — agy is not run again'), headerOf(c.text));
  });
  await frozen(async (clock) => {
    const w = world({ config: { testTimeoutS: 150 }, agy: (k, o) => { if (k === 1) { plant(o); clock.ms += 60_001; } } });
    const r = await w.call();
    assert.ok(headerOf(r.text).includes('ended: the call\'s budget (gemini.testTimeoutS) was spent'), headerOf(r.text));
    assert.equal(w.spawns.filter(isAgy).length, 1);
  });
});

// the seam is the test world's: no key, argument or variable of a real call reaches it.
test('no config key, argument or environment variable of a call lowers the floor', ROW, async () => {
  const w = world({
    config: { testTimeoutS: 10, minRoundMs: 1, MIN_ROUND_MS: 1 },
    env: { MIN_ROUND_MS: '1', OMELETTE_MIN_ROUND_MS: '1', OMELETTE_MIN_ROUND_MS_GEMINI: '1' },
  });
  const r = await w.call({ minRoundMs: 1, MIN_ROUND_MS: 1 }, { MIN_ROUND_MS: '1', OMELETTE_MIN_ROUND_MS: '1' });
  assert.equal(r.isError, true, r.text);
  assert.equal(r.text, REFUSAL(10));
  assert.equal(w.spawns.length, 0);
});

// spec B row 1, the removal's line: gemini_test's own cleanup of a run it could not remove names gemini_test.
test('a run gemini_test could not remove is one log line opening gemini_test run dir not removed', ROW, async () => {
  const logs = [];
  let locked = null;
  const w = world({
    logs,
    agy: (k, o) => {
      const f = join(o.cwd, 'test', 'pinned.txt');
      writeFileSync(f, 'x');
      spawnSync('/usr/bin/chflags', ['uchg', f]);
      locked = dirname(o.cwd);
    },
  });
  try {
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    const line = logs.find((l) => /run dir not removed/.test(l));
    assert.ok(line, `no removal line in:\n${logs.join('\n')}`);
    assert.ok(line.startsWith(`gemini_test run dir not removed: ${locked} — `), line);
    assert.ok(!/\brepro\b/.test(line), line);
  } finally {
    if (locked) {
      spawnSync('/usr/bin/chflags', ['-R', 'nouchg', locked]);
      chmodSync(locked, 0o700);
      rmSync(locked, { recursive: true, force: true });
    }
  }
});
