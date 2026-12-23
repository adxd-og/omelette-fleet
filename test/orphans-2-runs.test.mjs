/**
 * omelette-fleet :: test/orphans-2-runs.test.mjs
 * orphans-2 T4 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T4. Runs that go"): the owner record written
 * before the clone and ended through a rename; each row of the sweep table (a clock and an isAlive seam); three per
 * pass, oldest first, a failed one skipped; core/remove.sb's refusals as probed (macOS, skipped elsewhere); `out`
 * removed last by the call's own removal; `review-*` by age; the pass's single flight and its two starts; doctor's
 * `runs` row; two servers on one root. Every root is this file's own; no run-* is made under the real runs roots.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../core/clone.mjs';
import { REMOVE_PROFILE, createSweeper, endRun, pidAlive, runsRow, sweepRun } from '../core/runs.mjs';
import { SANDBOX_EXEC } from '../core/seatbelt.mjs';
import { buildChildEnv } from '../core/spawn.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import gemini from '../units/gemini/adapter.mjs';
import { TEST_CLOSED } from '../units/gemini/test.mjs';
import mistral from '../units/mistral/adapter.mjs';

const DARWIN = process.platform === 'darwin';
// sandbox-exec cannot nest: inside a sandbox even an allow-everything profile fails, and the kernel rows skip.
const KERNEL = DARWIN && spawnSync(SANDBOX_EXEC, ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;
const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const HOUR = 3_600_000;

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'o2-runs-')));
after(() => {
  if (DARWIN) spawnSync('/bin/chmod', ['-RN', BASE], { timeout: 5_000 });
  spawnSync('/bin/chmod', ['-R', 'u+rwX', BASE], { timeout: 5_000 });
  rmSync(BASE, { recursive: true, force: true });
});

let seq = 0;
const freshRoot = () => realpathSync(mkdtempSync(join(BASE, 'root-')));
/** A record as prepareClone writes it, `over` laid on top; a string is written as it is. */
const recordText = (over) => (typeof over === 'string' ? over : JSON.stringify({ v: 1, pid: 1001, tool: 't', made: new Date().toISOString(), kept: false, ended: false, ...over }));
/** `dir` and each direct child (links themselves) dated `at` ms, the directory last. */
function age(dir, at) {
  const t = at / 1000;
  for (const name of readdirSync(dir)) lutimesSync(join(dir, name), t, t);
  utimesSync(dir, t, t);
}
/** A run under `root`: clone/, tmp/, home/ and out/ each holding a file, `record` (null: none) as owner.json, `at` its mtimes. */
function makeRun(root, { record = {}, name = `run-${++seq}`, at = null, dirs = ['clone', 'tmp', 'home', 'out'] } = {}) {
  const dir = join(root, name);
  mkdirSync(dir);
  for (const d of dirs) {
    mkdirSync(join(dir, d));
    writeFileSync(join(dir, d, 'f'), 'x\n');
  }
  if (record !== null) writeFileSync(join(dir, 'owner.json'), recordText(record));
  if (at !== null) age(dir, at);
  return dir;
}
/** runProcess's stand-in: records each call; `/bin/rm -rf` empties the directories it names, chmod does nothing. */
function fakeSpawn(calls = []) {
  const spawn = async (o) => {
    calls.push(o);
    const at = o.args.indexOf('/bin/rm');
    if (at >= 0) for (const d of o.args.slice(at + 2)) for (const name of readdirSync(d)) rmSync(join(d, name), { recursive: true, force: true });
    return { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
  };
  return Object.assign(spawn, { calls });
}

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID }, timeout: 5_000 }).toString();
/** A committed work tree holding README.md. */
function committed() {
  const dir = join(BASE, `repo-${++seq}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  writeFileSync(join(dir, 'README.md'), 'one\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}

test('prepareClone writes owner.json right after the mkdtemp, before the dirs and the clone: v 1, this pid, the tool, the time, kept, not ended, 0600', () => {
  const root = freshRoot();
  const src = committed();
  const before = Date.now();
  const run = core.prepareClone({ cwd: src, unit: 'gemini', tool: 'gemini_test', root, dirs: ['tmp', 'home', 'out'], kept: true });
  const at = join(run.runDir, 'owner.json');
  const text = readFileSync(at, 'utf8');
  const made = JSON.parse(text).made;
  assert.equal(text, `{"v":1,"pid":${process.pid},"tool":"gemini_test","made":"${made}","kept":true,"ended":false}`);
  assert.ok(Date.parse(made) >= before - 1000 && Date.parse(made) <= Date.now(), made);
  assert.equal(statSync(at).mode & 0o777, 0o600);
  // Before anything else: its birth is no later than each directory's (APFS keeps birth times; elsewhere 0, unchecked).
  const born = (p) => statSync(p, { bigint: true }).birthtimeNs;
  if (born(at) > 0n) for (const p of [run.tmp, run.home, run.out, run.clone]) assert.ok(born(at) <= born(p), p);
  const plain = core.prepareClone({ cwd: src, unit: 'mistral', tool: 'mistral_security_repro', root });
  assert.equal(JSON.parse(readFileSync(join(plain.runDir, 'owner.json'), 'utf8')).kept, false, 'kept is false unless the tool says so');
});

test('endRun rewrites the record with ended true through a temp file and a rename, the rest as it was; no record, nothing written', () => {
  const root = freshRoot();
  const dir = makeRun(root, { record: { pid: 4242, tool: 'mistral_security_repro', made: '2026-12-13T10:00:00.000Z', kept: true } });
  const at = join(dir, 'owner.json');
  const ino = lstatSync(at).ino;
  assert.equal(endRun(dir), true);
  assert.equal(readFileSync(at, 'utf8'), '{"v":1,"pid":4242,"tool":"mistral_security_repro","made":"2026-12-13T10:00:00.000Z","kept":true,"ended":true}');
  assert.notEqual(lstatSync(at).ino, ino, 'renamed over, not written in place');
  assert.equal(statSync(at).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir).sort(), ['clone', 'home', 'out', 'owner.json', 'tmp'], 'no temp file left');
  const bare = makeRun(root, { record: null });
  assert.equal(endRun(bare), false);
  assert.equal(existsSync(join(bare, 'owner.json')), false);
});

test('the sweep table, row by row, on a clock and an isAlive seam: kept never, ended at once, a live owner never, a gone one at once, no record or a bad one only past 24 h', async () => {
  const root = freshRoot();
  // The pass's clock is 100 days ahead: a pass that read the wall clock instead would find no run old.
  const now = Date.now() + 100 * 24 * HOUR;
  const alive = new Set([1001]);
  const runs = {
    keptEnded: makeRun(root, { record: { pid: 2002, kept: true, ended: true } }),
    keptGone: makeRun(root, { record: { pid: 2002, kept: true } }),
    ended: makeRun(root, { record: { pid: 1001, ended: true } }),
    live: makeRun(root, { record: { pid: 1001, made: new Date(now - 48 * HOUR).toISOString() } }),
    gone: makeRun(root, { record: { pid: 2002 } }),
    noneOld: makeRun(root, { record: null, at: now - 25 * HOUR }),
    noneYoung: makeRun(root, { record: null, at: now - 23 * HOUR }),
    badOld: makeRun(root, { record: 'not json', at: now - 25 * HOUR }),
    // An ended record whose closing brace lies past 4 KiB: read 4 KiB at most, it does not parse — a young run, kept.
    long: makeRun(root, { record: recordText({ tool: 'x'.repeat(5000), ended: true }), at: now - 23 * HOUR }),
  };
  const logs = [];
  const sweeper = createSweeper();
  const o = { root, tool: 't', log: (l) => logs.push(l), now: () => now, isAlive: (pid) => alive.has(pid), spawn: fakeSpawn() };
  const first = await sweeper.sweepRuns(o);
  const second = await sweeper.sweepRuns(o);
  assert.deepEqual([...first.removed, ...second.removed].sort(), [runs.ended, runs.gone, runs.noneOld, runs.badOld].sort());
  assert.deepEqual([...first.failed, ...second.failed], []);
  for (const k of ['keptEnded', 'keptGone', 'live', 'noneYoung', 'long']) assert.ok(existsSync(join(runs[k], 'clone', 'f')), k);
  assert.deepEqual(logs.sort(), [
    `t sweep: removed ${runs.badOld} (no record, or one that does not parse)`,
    `t sweep: removed ${runs.ended} (ended: true, not kept)`,
    `t sweep: removed ${runs.gone} (not ended, its pid gone)`,
    `t sweep: removed ${runs.noneOld} (no record, or one that does not parse)`,
  ].sort());
});

test('pidAlive: this process and an EPERM answer are alive, a pid that exited is not', () => {
  assert.equal(pidAlive(process.pid), true);
  // pid 1 is root's: kill(1, 0) says EPERM to a user, succeeds for root — alive both ways.
  assert.equal(pidAlive(1), true);
  const child = spawnSync('/usr/bin/true', [], { timeout: 5_000 });
  assert.equal(pidAlive(child.pid), false);
});

test('three runs a pass at most, oldest first (made, else the newest mtime); a run that will not go is one log line and skipped for the server\'s life', async () => {
  const root = freshRoot();
  const t = Date.now();
  const made = (h) => new Date(t - h * HOUR).toISOString();
  const r = {
    h1: makeRun(root, { name: 'run-a', record: { ended: true, made: made(1) } }),
    h4: makeRun(root, { name: 'run-b', record: { ended: true, made: made(4) } }),
    h2: makeRun(root, { name: 'run-c', record: { ended: true, made: made(2) } }),
    stuck: makeRun(root, { name: 'run-d', record: { ended: true, made: made(5) } }),
    h3: makeRun(root, { name: 'run-e', record: { ended: true, made: made(3) } }),
    // No record: ordered by its newest mtime, 30 hours ago — the oldest of all.
    norec: makeRun(root, { name: 'run-f', record: null, at: t - 30 * HOUR }),
  };
  writeFileSync(join(r.stuck, 'stray'), 'not the unit\'s\n');
  const logs = [];
  const spawn = fakeSpawn();
  const sweeper = createSweeper();
  const o = { root, tool: 't', log: (l) => logs.push(l), spawn };
  const first = await sweeper.sweepRuns(o);
  assert.deepEqual(first.removed, [r.norec, r.h4]);
  assert.deepEqual(first.failed, [r.stuck]);
  assert.equal(logs.filter((l) => l.includes(r.stuck)).length, 1, logs.join('\n'));
  assert.ok(logs.find((l) => l.includes(r.stuck)).startsWith(`t sweep: not removed: ${r.stuck} — `), logs.join('\n'));
  const second = await sweeper.sweepRuns(o);
  assert.deepEqual(second.removed, [r.h3, r.h2, r.h1]);
  assert.deepEqual(second.failed, [], 'the run that failed is not tried again');
  const third = await sweeper.sweepRuns(o);
  assert.deepEqual(third, { removed: [], failed: [] });
  assert.equal(logs.filter((l) => l.includes(r.stuck)).length, 1);
  assert.deepEqual(readdirSync(root), ['run-d']);
  assert.deepEqual(readdirSync(r.stuck), ['stray'], 'its contents and its record went, the stray file stays');
});

test('sweepRun: a link or a file standing where clone or tmp should be is unlinked, never walked; chmod then rm under core/remove.sb with the three parameters, cwd /, PATH its only variable, 30 s each', async () => {
  const root = freshRoot();
  const outside = join(BASE, `outside-${++seq}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'victim'), 'operator file\n');
  const dir = makeRun(root, { record: { ended: true }, dirs: ['home', 'out'] });
  symlinkSync(outside, join(dir, 'clone'));
  writeFileSync(join(dir, 'tmp'), 'a file where a directory should be\n');
  const spawn = fakeSpawn();
  const saved = process.env.OMELETTE_ENV_PASSTHROUGH;
  process.env.OMELETTE_ENV_PASSTHROUGH = '*';
  try {
    assert.equal(await sweepRun(dir, { tool: 't', row: 'ended: true, not kept', spawn }), true);
  } finally {
    if (saved === undefined) delete process.env.OMELETTE_ENV_PASSTHROUGH; else process.env.OMELETTE_ENV_PASSTHROUGH = saved;
  }
  assert.equal(existsSync(dir), false);
  assert.equal(readFileSync(join(outside, 'victim'), 'utf8'), 'operator file\n');
  const params = ['-f', REMOVE_PROFILE, '-D', `CLONE=${dir}/clone`, '-D', `TMP=${dir}/tmp`, '-D', `HOME=${dir}/home`];
  assert.deepEqual(spawn.calls.map((c) => c.args), [
    [...params, '/bin/chmod', '-R', 'u+rwX', `${dir}/home`],
    [...params, '/bin/rm', '-rf', `${dir}/home`],
  ]);
  for (const c of spawn.calls) {
    assert.equal(c.bin, '/usr/bin/sandbox-exec');
    assert.equal(c.cwd, '/');
    assert.equal(c.hardKillMs, 30_000);
    assert.notEqual(c.inheritEnv, true);
    // What runProcess hands the child, built the way it builds it — the server's passthrough set to `*` meanwhile.
    assert.deepEqual(buildChildEnv({ env: c.env, passthrough: c.envPassthrough || [], scrub: c.scrubEnv || [], extra: c.extraEnv }), { PATH: '/usr/bin:/bin' });
  }
});

test('the pass is single-flight per root: a start while one runs is the same pass, which goes round once more and sees the run left meanwhile', async () => {
  const root = freshRoot();
  const one = makeRun(root, { record: { ended: true } });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const inner = fakeSpawn();
  const spawn = async (o) => { await gate; return inner(o); };
  const sweeper = createSweeper();
  const o = { root, tool: 't', spawn };
  const a = sweeper.sweepRuns(o);
  await new Promise((resolve) => setImmediate(resolve));
  const two = makeRun(root, { record: { ended: true } });
  const b = sweeper.sweepRuns(o);
  assert.equal(b, a, 'no second pass while the first runs');
  release();
  const done = await a;
  assert.deepEqual(done, { removed: [one, two], failed: [] });
  assert.equal(inner.calls.length, 4, 'two runs, a chmod and an rm each, one after the other');
  const c = sweeper.sweepRuns(o);
  assert.notEqual(c, a, 'a start after the pass ended is a new pass');
  assert.deepEqual(await c, { removed: [], failed: [] });
});

test('a pass never rejects: a spawn that throws is the run\'s not-removed line; an absent root is not made', async () => {
  const root = freshRoot();
  const dir = makeRun(root, { record: { ended: true } });
  const logs = [];
  const sweeper = createSweeper();
  const r = await sweeper.sweepRuns({ root, tool: 't', log: (l) => logs.push(l), spawn: async () => { throw new Error('sandbox-exec not found'); } });
  assert.deepEqual(r, { removed: [], failed: [dir] });
  assert.deepEqual(logs, [`t sweep: not removed: ${dir} — sandbox-exec not found`]);
  const absent = join(BASE, `absent-${++seq}`);
  assert.deepEqual(await sweeper.sweepRuns({ root: absent, tool: 't', spawn: fakeSpawn() }), { removed: [], failed: [] });
  assert.equal(existsSync(absent), false);
});

test('review-* by age, in a pass that asks for them, sandbox-exec there or not: one older than 24 hours goes whole, a younger one and a link stay', async () => {
  const root = freshRoot();
  const now = Date.now() + 100 * 24 * HOUR;
  const review = (name, at) => {
    const dir = join(root, name);
    mkdirSync(dir);
    writeFileSync(join(dir, 'prompt.md'), 'the brief\n');
    age(dir, at);
    return dir;
  };
  const old = review('review-old', now - 25 * HOUR);
  const young = review('review-young', now - 23 * HOUR);
  const outside = join(BASE, `outside-${++seq}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'keep'), 'x\n');
  age(outside, now - 48 * HOUR);
  symlinkSync(outside, join(root, 'review-link'));
  const logs = [];
  const sweeper = createSweeper();
  const o = { root, tool: 'mistral_security_repro', log: (l) => logs.push(l), now: () => now, spawn: fakeSpawn() };
  assert.deepEqual(await sweeper.sweepRuns(o), { removed: [], failed: [] }, 'a pass without reviews leaves them');
  assert.deepEqual(await sweeper.sweepRuns({ ...o, spawn: null, reviews: true }), { removed: [old], failed: [] });
  assert.equal(existsSync(old), false);
  assert.ok(existsSync(join(young, 'prompt.md')));
  assert.ok(lstatSync(join(root, 'review-link')).isSymbolicLink());
  assert.ok(existsSync(join(outside, 'keep')));
  assert.deepEqual(logs, [`mistral_security_repro sweep: removed ${old} (a review spool more than 24 hours old)`]);
});

test('two servers on one root: B never takes A\'s run while A lives, whatever the clock says; once A is gone it does; each skips only what it failed itself', async () => {
  const root = freshRoot();
  const alive = new Set([1001]);
  const a = createSweeper();
  const b = createSweeper();
  // A's call is in flight, its run made 30 hours ago by the wall clock; B's pass runs a day after that (a laptop that slept).
  const inFlight = makeRun(root, { record: { pid: 1001, made: new Date(Date.now() - 30 * HOUR).toISOString() }, at: Date.now() - 30 * HOUR });
  const seams = { root, tool: 't', now: () => Date.now() + 24 * HOUR, isAlive: (pid) => alive.has(pid), spawn: fakeSpawn() };
  assert.deepEqual(await b.sweepRuns(seams), { removed: [], failed: [] });
  assert.ok(existsSync(join(inFlight, 'clone', 'f')));
  alive.delete(1001);
  assert.deepEqual(await b.sweepRuns(seams), { removed: [inFlight], failed: [] });
  // A's removal of an ended run fails at its first step (its chmod could not be spawned): the record stays.
  const stuck = makeRun(root, { record: { ended: true } });
  const broken = async () => { throw new Error('spawn failed'); };
  assert.deepEqual(await a.sweepRuns({ ...seams, spawn: broken }), { removed: [], failed: [stuck] });
  const tried = fakeSpawn();
  assert.deepEqual(await a.sweepRuns({ ...seams, spawn: tried }), { removed: [], failed: [] }, 'A skips what it failed');
  assert.equal(tried.calls.length, 0);
  assert.deepEqual(await b.sweepRuns(seams), { removed: [stuck], failed: [] }, 'B never failed it');
});

test('a sweeper told to stop while its first run\'s chmod is in flight starts no rm, no second run and no review removal, leaves every directory and skips nothing; a pass after the stop starts nothing', async () => {
  const root = freshRoot();
  const t = Date.now();
  const first = makeRun(root, { name: 'run-a', record: { ended: true, made: new Date(t - 2 * HOUR).toISOString() } });
  const second = makeRun(root, { name: 'run-b', record: { ended: true, made: new Date(t - HOUR).toISOString() } });
  const spool = join(root, 'review-old');
  mkdirSync(spool);
  writeFileSync(join(spool, 'prompt.md'), 'the brief\n');
  age(spool, t - 48 * HOUR);
  const logs = [];
  const sweeper = createSweeper();
  const inner = fakeSpawn();
  const spawn = async (o) => {
    if (o.args.includes('/bin/chmod')) sweeper.stop();
    return inner(o);
  };
  const done = await sweeper.sweepRuns({ root, tool: 't', log: (l) => logs.push(l), spawn, reviews: true });
  assert.deepEqual(inner.calls.map((c) => c.args.filter((a) => a === '/bin/chmod' || a === '/bin/rm')), [['/bin/chmod']]);
  assert.deepEqual(done, { removed: [], failed: [first] });
  assert.deepEqual(logs, [`t sweep: not removed: ${first} — the server is stopping`]);
  assert.deepEqual([...sweeper.skipped], []);
  for (const dir of [first, second]) for (const d of ['clone', 'tmp', 'home', 'out']) assert.ok(existsSync(join(dir, d, 'f')), `${dir}/${d}`);
  assert.ok(existsSync(join(spool, 'prompt.md')));

  const later = fakeSpawn();
  let clockReads = 0;
  assert.deepEqual(await sweeper.sweepRuns({ root, tool: 't', now: () => { clockReads++; return t; }, spawn: later, reviews: true }), { removed: [], failed: [] });
  assert.equal(clockReads, 0, 'a pass was started');
  assert.equal(later.calls.length, 0);
});

test('sweepRun removes out after the three directories: an rm that left the clone full fails the removal with out still there, and the line names how rm ended — its code, its signal, or nothing when the seam said nothing', async () => {
  const root = freshRoot();
  const killed = { code: null, signal: 'SIGKILL' };
  for (const [rm, suffix, chmod = { code: 1, signal: null }] of [[{ code: 65 }, ' (/bin/rm: code 65)'], [{ code: null, signal: 'SIGKILL' }, ' (/bin/rm: signal SIGKILL)'], [undefined, ''],
    [{ code: 1, signal: null }, ' (/bin/chmod: signal SIGKILL)', killed]]) {
    const dir = makeRun(root, { record: { ended: true } });
    const logs = [];
    // chmod ends non-zero every time: that alone fails nothing, and it is never the code the line names.
    const spawn = async (o) => (o.args.includes('/bin/rm') ? rm : chmod);
    assert.equal(await sweepRun(dir, { tool: 't', row: 'ended: true, not kept', log: (l) => logs.push(l), spawn }), false);
    assert.equal(logs.length, 1);
    assert.ok(logs[0].startsWith(`t sweep: not removed: ${dir} — ENOTEMPTY`), logs[0]);
    assert.ok(logs[0].endsWith(`'${dir}/clone'${suffix}`), logs[0]);
    assert.ok(existsSync(join(dir, 'out', 'f')), 'out went before the removal failed');
  }
});

test('the call\'s own removal takes out last: a clear that leaves a file keeps out for the second attempt, which then takes the run whole', () => {
  const run = core.prepareClone({ cwd: committed(), unit: 'gemini', tool: 'gemini_test', root: freshRoot(), dirs: ['tmp', 'home', 'out'] });
  let clears = 0;
  let outAtFix = null;
  const clear = () => {
    clears++;
    if (clears === 2) for (const d of [run.clone, run.tmp, run.home]) for (const name of readdirSync(d)) rmSync(join(d, name), { recursive: true, force: true });
  };
  const fix = () => { outAtFix = existsSync(join(run.out, 'git')); };
  assert.equal(core.removeRun(run.runDir, { dirs: ['clone', 'tmp', 'home'], clear, fix }), true);
  assert.equal(outAtFix, true, 'out was still there when the first attempt failed');
  assert.equal(existsSync(run.runDir), false);
});

test('core/remove.sb as probed: writes only under the run\'s clone, tmp and home — not behind a link out, not a sibling run, not the run\'s root — and none of the three itself goes', { skip: !KERNEL }, () => {
  const root = freshRoot();
  const dir = makeRun(root, { record: { ended: true }, dirs: ['clone', 'tmp'] });
  const sibling = makeRun(root, { record: { ended: true } });
  const outside = join(BASE, `outside-${++seq}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'victim'), 'operator file\n');
  symlinkSync(outside, join(dir, 'clone', 'out-link'));
  symlinkSync(join(sibling, 'clone'), join(dir, 'clone', 'sibling-link'));
  mkdirSync(join(dir, 'clone', 'shut'));
  writeFileSync(join(dir, 'clone', 'shut', 'inside'), 'x\n');
  chmodSync(join(dir, 'clone', 'shut'), 0o000);
  // HOME names a path that does not exist (a Mistral run has no home): the profile still loads.
  const under = (...cmd) => spawnSync(SANDBOX_EXEC, ['-f', REMOVE_PROFILE, '-D', `CLONE=${dir}/clone`, '-D', `TMP=${dir}/tmp`, '-D', `HOME=${dir}/home`, ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 5_000 });
  for (const target of [join(dir, 'clone', 'out-link', 'victim'), join(dir, 'clone', 'sibling-link', 'f'), join(sibling, 'tmp', 'f'), join(dir, 'owner.json')]) {
    const r = under('/bin/rm', '-f', target);
    assert.notEqual(r.status, 0, target);
    assert.match(r.stderr, /Operation not permitted/, target);
    assert.ok(existsSync(target), target);
  }
  assert.equal(under('/bin/chmod', '-R', 'u+rwX', `${dir}/clone`, `${dir}/tmp`).status, 0);
  const rm = under('/bin/rm', '-rf', `${dir}/clone`, `${dir}/tmp`);
  assert.equal(rm.status, 1, 'the two directories themselves stay, as the profile says');
  assert.deepEqual([readdirSync(join(dir, 'clone')), readdirSync(join(dir, 'tmp'))], [[], []]);
  assert.equal(readFileSync(join(outside, 'victim'), 'utf8'), 'operator file\n');
  assert.ok(existsSync(join(sibling, 'clone', 'f')));
  assert.ok(existsSync(join(dir, 'owner.json')));
});

test('sweepRun under the real profile: a run holding a mode-000 directory, a link out and a link to a sibling goes whole, and nothing outside it does; a stray file in its root keeps it', { skip: !KERNEL }, async () => {
  const root = freshRoot();
  const dir = makeRun(root, { record: { ended: true } });
  const sibling = makeRun(root, { record: { pid: process.pid } });
  const outside = join(BASE, `outside-${++seq}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'victim'), 'operator file\n');
  symlinkSync(outside, join(dir, 'clone', 'out-link'));
  symlinkSync(join(sibling, 'clone'), join(dir, 'tmp', 'sibling-link'));
  mkdirSync(join(dir, 'home', 'shut'));
  writeFileSync(join(dir, 'home', 'shut', 'inside'), 'x\n');
  chmodSync(join(dir, 'home', 'shut'), 0o000);
  const logs = [];
  assert.equal(await sweepRun(dir, { tool: 'gemini_test', row: 'ended: true, not kept', log: (l) => logs.push(l), boundMs: 5_000 }), true, logs.join('\n'));
  assert.deepEqual(logs, [`gemini_test sweep: removed ${dir} (ended: true, not kept)`]);
  assert.equal(existsSync(dir), false);
  assert.equal(readFileSync(join(outside, 'victim'), 'utf8'), 'operator file\n');
  assert.ok(existsSync(join(sibling, 'clone', 'f')));
  const stray = makeRun(root, { record: { ended: true } });
  writeFileSync(join(stray, 'stray'), 'x\n');
  logs.length = 0;
  assert.equal(await sweepRun(stray, { tool: 'gemini_test', row: 'ended: true, not kept', log: (l) => logs.push(l), boundMs: 5_000 }), false);
  assert.equal(logs.length, 1);
  assert.ok(logs[0].startsWith(`gemini_test sweep: not removed: ${stray} — `), logs[0]);
  assert.deepEqual(readdirSync(stray).sort(), ['stray']);
});

// Debt U6.1: what the first `rm` left is tried once more, over the directories that still stand alone, its ACLs cleared first.
test('sweepRun where the first rm leaves a directory standing: the ACLs cleared, then the same two commands, over that directory only', async () => {
  const dir = makeRun(freshRoot(), { record: { ended: true } });
  const emptying = fakeSpawn();
  const calls = [];
  const spawn = async (o) => {
    const rms = calls.filter((c) => c.includes('/bin/rm')).length;
    calls.push(o.args.slice(o.args.findIndex((a) => /^\/(usr\/)?bin\//.test(a))).join(' '));
    // The first rm empties all but the clone.
    return emptying(rms === 0 && o.args.includes('/bin/rm') ? { ...o, args: o.args.filter((a) => a !== `${dir}/clone`) } : o);
  };
  assert.equal(await sweepRun(dir, { tool: 't', row: 'ended: true, not kept', spawn }), true);
  const all = `${dir}/clone ${dir}/tmp ${dir}/home`;
  assert.deepEqual(calls, [
    `/bin/chmod -R u+rwX ${all}`, `/bin/rm -rf ${all}`,
    `/usr/bin/find ${dir}/clone -type p -exec /bin/chmod -N {} + -o -exec /bin/chmod -h -N {} +`,
    `/bin/chmod -R u+rwX ${dir}/clone`, `/bin/rm -rf ${dir}/clone`,
  ]);
});

// `/bin/rm` leaves a file its owner is denied to delete, whatever its mode is; one of mode 000 is opened before its ACL is cleared.
test('sweepRun under the real profile: a run whose directories, file and link carry a deny-delete ACL goes whole; one behind a link out keeps its ACL', { skip: !KERNEL }, async () => {
  const root = freshRoot();
  const dir = makeRun(root, { record: { ended: true } });
  const outside = join(BASE, `outside-${++seq}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'victim'), 'operator file\n');
  mkdirSync(join(dir, 'clone', 'sub'));
  writeFileSync(join(dir, 'clone', 'sub', 'pinned'), 'x\n');
  symlinkSync(outside, join(dir, 'clone', 'out-link'));
  const acl = (...a) => spawnSync('/bin/chmod', a, { timeout: 5_000, encoding: 'utf8' });
  const listed = (p) => spawnSync('/bin/ls', ['-lde', p], { timeout: 5_000, encoding: 'utf8' }).stdout;
  try {
    const shut = [join(dir, 'tmp', 'shut'), join(dir, 'tmp', 'shut-dir')];
    writeFileSync(shut[0], 'x\n');
    mkdirSync(shut[1]);
    writeFileSync(join(shut[1], 'pinned'), 'x\n');
    const pinned = [join(dir, 'clone', 'sub', 'pinned'), join(dir, 'clone', 'sub'), join(dir, 'clone'), join(outside, 'victim'), join(shut[1], 'pinned'), ...shut];
    assert.equal(acl('+a', 'everyone deny delete', ...pinned).status, 0);
    assert.equal(acl('-h', '+a', 'everyone deny delete', join(dir, 'clone', 'out-link')).status, 0);
    for (const p of [...pinned, join(dir, 'clone', 'out-link')]) assert.match(listed(p), /deny delete/, p);
    for (const p of shut) chmodSync(p, 0);
    const logs = [];
    assert.equal(await sweepRun(dir, { tool: 't', row: 'ended: true, not kept', log: (l) => logs.push(l), boundMs: 5_000 }), true, logs.join('\n'));
    assert.equal(existsSync(dir), false);
    assert.match(listed(join(outside, 'victim')), /deny delete/);
  } finally {
    acl('-RN', root, outside);
  }
});

// Four doctor runs: 250–330 ms here, alone and beside eight other files; the budget is about ten times that.
test('doctor\'s runs row: kept, in use and to sweep summed over both roots, a zero count left out, no row when no root holds a run-*; nothing made', { timeout: 3_000 }, () => {
  const t = freshRoot();
  const doctorRuns = () => {
    const home = realpathSync(mkdtempSync(join(BASE, 'home-')));
    const gone = join(home, 'no-such-cli');
    const r = spawnSync(process.execPath, [join(ROOT_DIR, 'bin', 'omelette-fleet.mjs'), 'doctor'], {
      cwd: home, encoding: 'utf8', timeout: 5_000,
      env: { PATH: join(home, 'no-path'), HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0', TMPDIR: t, AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone },
    });
    assert.equal(r.signal, null, `doctor timed out: ${r.stdout}${r.stderr}`);
    return r.stdout.split('\n').filter((l) => l.startsWith('runs '));
  };
  assert.deepEqual(doctorRuns(), []);
  assert.deepEqual(readdirSync(t), [], 'doctor made no runs root');
  const g = join(t, 'omelette-gemini-test');
  const m = join(t, 'omelette-mistral-repro');
  mkdirSync(g);
  mkdirSync(m);
  mkdirSync(join(m, 'review-x'));
  assert.deepEqual(doctorRuns(), [], 'a review spool is not a run');
  makeRun(g, { record: { kept: true, ended: true } });
  makeRun(m, { record: { pid: process.pid } });
  makeRun(m, { record: { pid: process.pid } });
  assert.deepEqual(doctorRuns(), ['runs          1 kept, 2 in use']);
  makeRun(g, { record: { ended: true } });
  assert.deepEqual(doctorRuns(), ['runs          1 kept, 2 in use, 1 to sweep at the next call']);
  assert.equal(runsRow([g, join(t, 'absent')]), 'runs          1 kept, 1 to sweep at the next call');
  assert.equal(existsSync(join(t, 'absent')), false);
});

/** Run `fn` with `vars` set in process.env (undefined deletes), then restore them. */
async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

// Six refused calls: 6–10 ms here, alone and beside eight other files; ten times that, so a call that awaited its pass
// (which never ends) fails instead of hanging the file.
test('each tool starts its pass at its first call in the server\'s life and after every call, never awaiting it; a closed tool starts none', { skip: !DARWIN, timeout: 100 }, async () => {
  const closed = { gemini_test: TEST_CLOSED, mistral_security_repro: 'Error: mistral_security_repro is closed — set OMELETTE_ALLOW_REPRO=1 on the unit\'s registration to let the model execute code in a disposable clone (OMELETTE_ALLOW_WRITE does not open it)' };
  for (const [unit, tool, root, extra] of [[gemini, 'gemini_test', 'omelette-gemini-test', {}], [mistral, 'mistral_security_repro', 'omelette-mistral-repro', { reviews: true }]]) {
    const home = realpathSync(mkdtempSync(join(BASE, 'home-')));
    mkdirSync(join(home, '.omelette'));
    const starts = [];
    // A pass that never ends: a call that awaited it would never answer.
    const sweep = (o) => { starts.push(o); return new Promise(() => {}); };
    const rt = createUnitRuntime({
      ...unit,
      tools: unit.tools.map((x) => (x.name === tool ? { ...x, run: (a, ctx) => x.run(a, { ...ctx, sweepRuns: sweep }) } : x)),
    }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(home, '.omelette') }, onResult: () => {} });
    const call = (vars) => withEnv({ TMPDIR: BASE, HOME: home, ...vars }, () => rt.callTool(tool, { prompt: ' ', cwd: home }));
    assert.deepEqual(await call({ OMELETTE_ALLOW_REPRO: undefined }), { text: closed[tool], isError: true });
    assert.equal(starts.length, 0, tool);
    assert.deepEqual(await call({ OMELETTE_ALLOW_REPRO: '1' }), { text: 'Error: "prompt" is required.', isError: true });
    assert.equal(starts.length, 2, `${tool}: one at the first call, one after it`);
    assert.deepEqual(await call({ OMELETTE_ALLOW_REPRO: '1' }), { text: 'Error: "prompt" is required.', isError: true });
    assert.equal(starts.length, 3, `${tool}: one after every later call`);
    for (const o of starts) {
      assert.deepEqual(Object.keys(o).sort(), ['log', 'root', 'tool', ...Object.keys(extra)].sort());
      assert.deepEqual({ root: o.root, tool: o.tool, ...(o.reviews !== undefined ? { reviews: o.reviews } : {}) }, { root: join(BASE, root), tool, ...extra });
    }
    assert.equal(existsSync(join(BASE, root)), false, 'the root is named, never made');
  }
});

// Debt U6.2: a dead server's review leaves its prompt.md; an install that never opens repro had no pass to take it.
test('mistral_security_review starts repro\'s own pass at its first call and after every call, the repro gate closed or open, never awaiting it', { timeout: 5_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(BASE, 'home-')));
  mkdirSync(join(home, '.omelette'));
  const starts = [];
  const sweep = (o) => { starts.push(o); return new Promise(() => {}); };
  const rt = createUnitRuntime({
    ...mistral,
    tools: mistral.tools.map((x) => (x.run ? { ...x, run: (a, ctx) => x.run(a, { ...ctx, sweepRuns: sweep }) } : x)),
  }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(home, '.omelette') }, onResult: () => {} });
  const call = (gate) => withEnv({ TMPDIR: BASE, HOME: home, OMELETTE_ALLOW_REPRO: gate }, () => rt.callTool('mistral_security_review', { prompt: ' ', cwd: home }));
  for (const [gate, count] of [[undefined, 2], [undefined, 3], ['1', 4]]) {
    assert.deepEqual(await call(gate), { text: 'Error: "prompt" is required.', isError: true });
    assert.equal(starts.length, count);
  }
  for (const { log, ...o } of starts) {
    assert.equal(typeof log, 'function');
    assert.deepEqual(o, { root: join(BASE, 'omelette-mistral-repro'), tool: 'mistral_security_repro', reviews: true });
  }
});
