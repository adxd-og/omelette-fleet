/**
 * omelette-fleet :: test/tester-honest-runs-a3.test.mjs
 * Tester rows for honest-runs A, third bullet, "One deadline after the budget"
 * (git show 376fc0a:docs/superpowers/specs/2026-12-09-honest-runs-design.md): what the implementer's rows leave open.
 *   - core: a git call KILLED at the share's remainder (not merely one never started); a few ms left; no deadline
 *     (Mistral's repro) leaves a slow git alone;
 *   - the tool: a deadline that passes BETWEEN two git groups cuts all four in one line naming the right step; the
 *     lower edge of the shares (170 s into the diff's 180 still diffs; 295 s into the 300 still removes); a git call
 *     killed by the remainder inside the tool; testKeep's diff 170 s past the budget is kept;
 *   - doctor: the line follows the configured budget, not a constant.
 * The clock is moved by a marker file a fake `git` writes, so the deadline can pass between two git calls of ONE
 * synchronous call chain.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as core from '../core/clone.mjs';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { TEST_HEADING } from '../units/gemini/test.mjs';

const DARWIN = process.platform === 'darwin';
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-a3-')));
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const HOMES = DARWIN ? '/private/tmp' : BASE;
const homesMade = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of homesMade) rmSync(d, { recursive: true, force: true });
  // A git the remainder cut may still be dying inside BASE: macOS CI saw ENOTEMPTY here once (main, 1.14.6).
  rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const GENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: GENV, timeout: 5_000 }).toString();
const REAL_GIT = spawnSync('/usr/bin/which', ['git'], { timeout: 5_000 }).stdout.toString().trim();

/**
 * A `git` first on PATH. Per call it names the kind (lsx: ls-files --others --exclude-standard; lsu: ls-files
 * --others; ignored; add; names: diff --name-only; diff; ci: check-ignore), appends it to CTL/calls, then:
 *   CTL/sleep-<kind> present: execs `sleep 8` (the call outlives any bound the test sets, and dies by SIGTERM);
 *   CTL/slow-<kind>  present: sleeps 1.2 s, then runs the real git;
 *   CTL/mark-<kind>-<n> present, n = how many calls of that kind so far: creates CTL/marker, then runs the real git.
 */
function fakeGit() {
  const ctl = mkdtempSync(join(BASE, 'ctl-'));
  const bin = mkdtempSync(join(BASE, 'bin-'));
  writeFileSync(join(bin, 'git'), [
    '#!/bin/sh',
    `CTL='${ctl}'`,
    'case " $* " in',
    '  *" diff "*"--name-only"*) kind=names;;',
    '  *" diff "*) kind=diff;;',
    '  *" ls-files "*"--ignored"*) kind=ignored;;',
    '  *" ls-files "*"--exclude-standard"*) kind=lsx;;',
    '  *" ls-files "*) kind=lsu;;',
    '  *" add "*) kind=add;;',
    '  *" check-ignore "*) kind=ci;;',
    '  *) kind=other;;',
    'esac',
    'echo "$kind" >> "$CTL/calls"',
    'n=$(grep -c "^$kind$" "$CTL/calls")',
    '[ -e "$CTL/sleep-$kind" ] && exec sleep 8',
    '[ -e "$CTL/slow-$kind" ] && sleep 1.2',
    '[ -e "$CTL/mark-$kind-$n" ] && : > "$CTL/marker"',
    `exec '${REAL_GIT}' "$@"`,
  ].join('\n'), { mode: 0o755 });
  const flag = (name) => writeFileSync(join(ctl, name), '');
  const calls = () => (existsSync(join(ctl, 'calls')) ? readFileSync(join(ctl, 'calls'), 'utf8').split('\n').filter(Boolean) : []);
  /** Arms CTL/mark-<kind>-<k-th call of that kind from now on>. */
  const arm = (kind, k) => flag(`mark-${kind}-${calls().filter((c) => c === kind).length + k}`);
  return { bin, ctl, flag, arm, calls, marker: join(ctl, 'marker') };
}

/** `fn` with the fake git first on PATH (set and put back around it, awaited when it is async). */
async function withPath(bin, fn) {
  const saved = process.env.PATH;
  process.env.PATH = `${bin}:${saved}`;
  try { return await fn(); } finally { process.env.PATH = saved; }
}

// ─── core: the diff's git calls ─────────────────────────────────────────────────────────────────────────────────

const ROOT = join(BASE, 'runs');
mkdirSync(ROOT);
let n = 0;
/** A run of a one-commit repository with one untracked file written in its clone. */
function opened() {
  const work = join(BASE, `w${++n}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  const run = core.prepareClone({ cwd: work, unit: 'gemini', tool: 'gemini_test', root: ROOT });
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  return { run, gitDir: join(run.runDir, 'out', 'git'), indexFile: join(BASE, `index-${n}`) };
}
const timedOut = (e) => !!e && e.code === 'ETIMEDOUT';

// Each row: the kind the fake sleeps on, and the call (which must have STARTED that git and been killed by the share's remainder).
const KILLED = [
  ['cloneDiff: ls-files', 'lsx', (r) => core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 700 })],
  ['cloneDiff: add --intent-to-add', 'add', (r) => core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 700 })],
  ['cloneDiff: diff', 'diff', (r) => core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 700 })],
  ['changedPaths: diff --name-only', 'names', (r) => core.changedPaths(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 700 })],
  ['untrackedPast: ls-files --others', 'lsu', (r) => core.untrackedPast(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 700 })],
  ['ignoredPast: ls-files --ignored', 'ignored', (r) => core.ignoredPast(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 700 })],
  ['ignoreRules: check-ignore', 'ci', (r) => core.ignoreRules(r.run.clone, r.gitDir, { indexFile: r.indexFile, paths: ['new.txt'], deadline: Date.now() + 700 })],
];
for (const [name, kind, call] of KILLED) {
  test(`a git call that outlives the share is killed at the remainder, not at 60 s: ${name}`, { timeout: 15_000 }, async () => {
    const r = opened();
    const g = fakeGit();
    g.flag(`sleep-${kind}`);
    await withPath(g.bin, () => {
      const t0 = Date.now();
      assert.throws(() => call(r), timedOut);
      const took = Date.now() - t0;
      assert.ok(took < 5_000, `killed after ${took} ms, the fake sleeps 8 s`);
      assert.ok(g.calls().includes(kind), `the ${kind} call was started: ${g.calls()}`);
    });
  });
}

test('a deadline a few ms ahead: the first git call is cut, one way or the other, with ETIMEDOUT', { timeout: 15_000 }, async () => {
  const r = opened();
  const g = fakeGit();
  g.flag('sleep-lsx');
  await withPath(g.bin, () => {
    const t0 = Date.now();
    assert.throws(() => core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: Date.now() + 5 }), timedOut);
    assert.ok(Date.now() - t0 < 5_000);
  });
});

test('no deadline (Mistral\'s repro): a git call that takes 1.2 s is waited for, deadline undefined or null', { timeout: 15_000 }, async () => {
  const r = opened();
  const g = fakeGit();
  g.flag('slow-diff');
  g.flag('slow-names');
  await withPath(g.bin, () => {
    const plain = core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile });
    assert.ok(plain.includes('new.txt'), plain);
    assert.equal(core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: null }), plain);
    assert.equal(core.cloneDiff(r.run.clone, r.gitDir, { indexFile: r.indexFile, deadline: undefined }), plain);
    assert.deepEqual(core.changedPaths(r.run.clone, r.gitDir, { indexFile: r.indexFile }), ['new.txt']);
  });
});

// ─── the tool ───────────────────────────────────────────────────────────────────────────────────────────────────

const FAKE_AGY = join(BASE, 'fake-agy');
writeFileSync(FAKE_AGY, '#!/bin/sh\nexit 0\n');
chmodSync(FAKE_AGY, 0o755);
const RUNS = join(BASE, 'omelette-gemini-test');
const runs = () => (existsSync(RUNS) ? readdirSync(RUNS).filter((d) => d.startsWith('run-')) : []);
const STUB_ROW = { timeout: 20_000, skip: !DARWIN };

async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const put = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  put(vars);
  try { return await fn(); } finally { put(saved); }
}

let tw = 0;
function toolWorld({ config = {}, stub, syncStub = null } = {}) {
  const home = realpathSync(mkdtempSync(join(HOMES, 'neon-test-home-')));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  mkdirSync(join(home, '.ssh'));
  writeFileSync(join(home, '.ssh', 'id'), 'ssh-secret-bytes\n');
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
  const logs = [];
  const unit = {
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? {
      ...t,
      run: (a, ctx) => t.run(a, {
        ...ctx,
        log: (l) => { logs.push(String(l)); ctx.log(l); },
        ...(syncStub ? { spawnSync: syncStub } : {}),
        spawn: async (o) => stub(o),
      }),
    } : t)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: FAKE_AGY }, onResult: () => {} });
  const call = (args = {}) => withEnv({ OMELETTE_ALLOW_REPRO: '1', HOME: home }, () => rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'], ...args }));
  return { call, logs, work };
}

const agyOk = () => ({ stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote one test\nDONE', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false });
const isAgy = (o) => o.args.includes('--output-format');
/** One agy round that writes an untracked test file, then one test run (its hook may move the clock). */
function rounds(onTest = () => {}) {
  return async (o) => {
    if (isAgy(o)) {
      mkdirSync(join(o.cwd, 'test'), { recursive: true });
      writeFileSync(join(o.cwd, 'test', 'r1.test.mjs'), 'round 1\n');
      return agyOk();
    }
    onTest();
    writeSync(o.outFd, 'ok 1\n');
    return { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
  };
}

/** Date.now moved forward by `skew.ms`, plus `onMarker` ms once the fake git's marker file exists. */
async function withClock(marker, onMarker, fn) {
  const realNow = Date.now;
  const skew = { ms: 0 };
  Date.now = () => realNow() + skew.ms + (marker && existsSync(marker) ? onMarker : 0);
  try { return await fn(skew); } finally { Date.now = realNow; }
}

const unavailable = (step) => `_(diff unavailable: git did not finish ${step} in the time it had (60 s a call, 180 s for the whole diff once the rounds end) — set gemini.testKeep=true and call again to read the run, or ask for fewer and smaller files)_`;
const ALL_FOUR_GONE = ['_(changed outside', '_(no file outside', TEST_HEADING, 'new file mode'];

// The deadline passes after the n-th call of a kind: the next git call of the diff has nothing left. Where the cut falls,
// every step after it is unavailable in ONE line, and the line names the step that was being taken.
const BETWEEN = [
  ['taking the diff', ['lsx', 1], 'cut inside the first group (after its ls-files)'],
  ['listing the changed files', ['diff', 1], 'between the diff and the changed list'],
  ['listing the ignore and attributes files', ['names', 1], 'between the changed list and the guards'],
  ['listing the ignored files', ['names', 2], 'between the guards and the ignored list'],
];
for (const [step, [kind, k], what] of BETWEEN) {
  test(`a deadline that passes ${what}: one line, naming "${step}", all four unavailable, the run still removed`, STUB_ROW, async () => {
    const before = runs();
    const g = fakeGit();
    await withPath(g.bin, () => withClock(g.marker, 181_000, async () => {
      // Armed once the rounds are over: the setup's own git calls are not counted.
      const w = toolWorld({ stub: rounds(() => g.arm(kind, k)) });
      const r = await w.call();
      assert.equal(r.isError, undefined, r.text);
      const lines = r.text.split('\n').filter((l) => l.startsWith('_(diff unavailable: '));
      assert.deepEqual(lines, [unavailable(step)], r.text);
      for (const gone of ALL_FOUR_GONE) assert.equal(r.text.includes(gone), false, `${gone} in\n${r.text}`);
      assert.deepEqual(runs(), before, `removed; log: ${w.logs.join(' | ')}`);
      assert.equal(w.logs.some((l) => l.includes('run dir not removed')), false, w.logs.join(' | '));
    }));
  });
}

test('the diff keeps its whole 180 s: 170 s gone by the chmod\'s end still gives the diff, the lists and a removed run', STUB_ROW, async () => {
  const before = runs();
  await withClock(null, 0, async (skew) => {
    const syncStub = (bin, args, opts) => {
      const r = spawnSync(bin, args, opts);
      if (args.includes('/bin/chmod')) skew.ms += 170_000;
      return r;
    };
    const w = toolWorld({ stub: rounds(), syncStub });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(r.text.includes('diff unavailable'), false, r.text);
    assert.ok(r.text.includes(TEST_HEADING), r.text);
    assert.ok(r.text.includes('test/r1.test.mjs'), r.text);
    assert.deepEqual(runs(), before);
  });
});

test('a git call the remainder cuts is KILLED inside the tool: 300 ms left at the diff, the call does not wait for an 8 s git', STUB_ROW, async () => {
  const before = runs();
  const g = fakeGit();
  await withPath(g.bin, () => withClock(null, 0, async (skew) => {
    const syncStub = (bin, args, opts) => {
      const r = spawnSync(bin, args, opts);
      if (args.includes('/bin/chmod')) { skew.ms += 179_700; g.flag('sleep-diff'); }
      return r;
    };
    const w = toolWorld({ stub: rounds(), syncStub });
    const t0 = Date.now() - skew.ms;
    const r = await w.call();
    const took = Date.now() - skew.ms - t0;
    assert.equal(r.isError, undefined, r.text);
    assert.ok(r.text.split('\n').includes(unavailable('taking the diff')), r.text);
    assert.ok(g.calls().includes('diff'), `the diff call was started: ${g.calls()}`);
    assert.ok(took < 7_000, `${took} ms`);
    assert.deepEqual(runs(), before, 'the removal still had its 120 s');
  }));
});

test('the removal keeps its share to the last second: 295 s past the budget leaves 5 s, enough for the removal, none for the diff', STUB_ROW, async () => {
  const before = runs();
  await withClock(null, 0, async (skew) => {
    const w = toolWorld({ stub: rounds(() => { skew.ms += (1500 + 295) * 1000; }) });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.ok(r.text.includes('diff unavailable'), r.text);
    assert.deepEqual(runs(), before, `removed; log: ${w.logs.join(' | ')}`);
  });
});

test('testKeep: a kept round\'s diff 170 s past the budget is still kept, in the diff\'s 180 s', STUB_ROW, async () => {
  await withClock(null, 0, async (skew) => {
    const w = toolWorld({ config: { testKeep: true }, stub: rounds(() => { skew.ms += (1500 + 170) * 1000; }) });
    const r = await w.call();
    const m = /^_\(run kept: (.+)\)_$/m.exec(r.text);
    try {
      assert.equal(r.isError, undefined, r.text);
      assert.ok(m, r.text);
      assert.equal(existsSync(join(m[1], 'out', 'round-1.diff')), true, w.logs.join('\n'));
      assert.equal(w.logs.some((l) => l.includes('diff not kept')), false, w.logs.join('\n'));
    } finally {
      if (m) {
        execFileSync('/bin/chmod', ['-R', 'u+rwX', m[1]], { timeout: 5_000 });
        rmSync(m[1], { recursive: true, force: true });
      }
    }
  });
});

// ─── doctor ─────────────────────────────────────────────────────────────────────────────────────────────────────

const BIN = join(dirname(dirname(new URL(import.meta.url).pathname)), 'bin', 'omelette-fleet.mjs');
function doctorLine(testTimeoutS, wallMs) {
  const dir = mkdtempSync(join(BASE, 'doc-'));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, units: { gemini: { timeoutS: 300, testTimeoutS }, grok: { enabled: false }, codex: { enabled: false }, mistral: { enabled: false } } }));
  const gone = join(dir, 'no-such-cli');
  const r = spawnSync(process.execPath, [BIN, 'doctor'], {
    cwd: proj, encoding: 'utf8', timeout: 20_000,
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone, MCP_TOOL_TIMEOUT: String(wallMs) },
  });
  return (r.stdout || '').split('\n').map((l) => l.trim()).find((l) => l.startsWith('gemini_test:'));
}

test('doctor: the gemini_test line follows the configured budget (+ 300), within at the wall and ABOVE one ms under it', { timeout: 60_000 }, () => {
  assert.equal(doctorLine(200, 500_000), 'gemini_test: worst case gemini.testTimeoutS = 200 s + 300 s for the diff and the cleanup = 500 s · within the wall-clock limit');
  assert.equal(doctorLine(200, 499_999), 'gemini_test: worst case gemini.testTimeoutS = 200 s + 300 s for the diff and the cleanup = 500 s · ABOVE the wall-clock limit (499999 ms) — lower gemini.testTimeoutS or raise MCP_TOOL_TIMEOUT');
});
