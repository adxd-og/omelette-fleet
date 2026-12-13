/**
 * omelette-fleet :: test/tester-orphans-2-runs.test.mjs
 * Tester's rows for orphans-2 T4 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T4. Runs that go"), beside
 * test/orphans-2-runs.test.mjs: the pass and the tools end to end on the real kernel profile with the temp root spelled
 * through a link; a `run-*` or a root that is a link; a FIFO or a hostile record in the owner slot; the 24 h edge and
 * the "direct children" of the newest mtime; a removal that fails keeps the record. Every root is this file's own.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../core/clone.mjs';
import { REMOVE_PROFILE, createSweeper, countRuns, endRun, runState, sweepRun, sweepRuns as serverSweepRuns, writeOwner } from '../core/runs.mjs';
import { SANDBOX_EXEC } from '../core/seatbelt.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import gemini from '../units/gemini/adapter.mjs';
import mistral from '../units/mistral/adapter.mjs';

const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync(SANDBOX_EXEC, ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;
const RUNS_MODULE = fileURLToPath(new URL('../core/runs.mjs', import.meta.url));
const HOUR = 3_600_000;

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 't-o2-runs-')));
after(() => {
  spawnSync('/bin/chmod', ['-R', 'u+rwX', BASE], { timeout: 5_000 });
  rmSync(BASE, { recursive: true, force: true });
});

let seq = 0;
const freshRoot = () => realpathSync(mkdtempSync(join(BASE, 'root-')));
const record = (over) => (typeof over === 'string' ? over : JSON.stringify({ v: 1, pid: 1001, tool: 't', made: new Date().toISOString(), kept: false, ended: false, ...over }));
/** `dir` and each direct child (links themselves) dated `at` ms. */
function age(dir, at, { children = true } = {}) {
  const t = at / 1000;
  if (children) for (const name of readdirSync(dir)) lutimesSync(join(dir, name), t, t);
  utimesSync(dir, t, t);
}
/** A run under `root` with clone/, tmp/, home/, out/ each holding a file; `rec` null: no record. */
function makeRun(root, { rec = {}, name = `run-${++seq}`, at = null } = {}) {
  const dir = join(root, name);
  mkdirSync(dir);
  for (const d of ['clone', 'tmp', 'home', 'out']) {
    mkdirSync(join(dir, d));
    writeFileSync(join(dir, d, 'f'), 'x\n');
  }
  if (rec !== null) writeFileSync(join(dir, 'owner.json'), record(rec));
  if (at !== null) age(dir, at);
  return dir;
}
/** runProcess's stand-in that empties nothing: the sandboxed rm "fails". */
const inertSpawn = async () => ({ stdout: '', stderr: '', code: 1, signal: null, killed: false, capped: false, cancelled: false });
/** A stand-in whose `/bin/rm` empties what it is given. */
const emptyingSpawn = async (o) => {
  const at = o.args.indexOf('/bin/rm');
  if (at >= 0) for (const d of o.args.slice(at + 2)) for (const name of readdirSync(d)) rmSync(join(d, name), { recursive: true, force: true });
  return { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
};

async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

/**
 * Watches the run's two ends of a call: the unit's rmdir of `<run>/clone` (the removal) and the rename that ends the
 * record (endRun). Each event notes what owner.json said at that moment. `fs` is patched for the length of `fn` and put back.
 */
async function watchRemoval(fn) {
  const { rmdirSync, renameSync, readFileSync: read } = fs;
  const events = [];
  const endedNow = (dir) => { try { return JSON.parse(read(join(dir, 'owner.json'), 'utf8')).ended; } catch { return null; } };
  fs.rmdirSync = function (p, ...a) {
    if (String(p).endsWith('/clone')) events.push({ ev: 'removal', ended: endedNow(join(String(p), '..')) });
    return rmdirSync.call(this, p, ...a);
  };
  fs.renameSync = function (from, to, ...a) {
    if (String(to).endsWith('/owner.json')) events.push({ ev: 'end', ended: endedNow(join(String(to), '..')) });
    return renameSync.call(this, from, to, ...a);
  };
  syncBuiltinESMExports();
  try { return { result: await fn(), events }; } finally {
    fs.rmdirSync = rmdirSync;
    fs.renameSync = renameSync;
    syncBuiltinESMExports();
  }
}

// One call of each tool, a real pass on the real profile: 64 ms here for both, alone and beside the file's others; the budget is ten times that.
test('through each tool, with the temp root spelled through a link: the pass takes a dead server\'s run, an ended one, and (Mistral) a review spool older than a day; a live owner, a kept run, a young run and a young spool stay', { skip: !KERNEL, timeout: 640 }, async () => {
  const dead = spawnSync('/usr/bin/true', [], { timeout: 5_000 }).pid;
  for (const [unit, tool, rootName, mistralRoot] of [[gemini, 'gemini_test', 'omelette-gemini-test', false], [mistral, 'mistral_security_repro', 'omelette-mistral-repro', true]]) {
    const real = realpathSync(mkdtempSync(join(BASE, 'tmp-')));
    const spelled = join(BASE, `link-${++seq}`);
    symlinkSync(real, spelled);
    const root = join(real, rootName);
    mkdirSync(root, { mode: 0o700 });
    const r = {
      gone: makeRun(root, { rec: { pid: dead } }),
      ended: makeRun(root, { rec: { pid: process.pid, ended: true } }),
      keptEnded: makeRun(root, { rec: { pid: dead, kept: true, ended: true } }),
      live: makeRun(root, { rec: { pid: process.pid } }),
      young: makeRun(root, { rec: null }),
    };
    const review = (name, at) => {
      const d = join(root, name);
      mkdirSync(d);
      writeFileSync(join(d, 'prompt.md'), 'the brief\n');
      age(d, at);
      return d;
    };
    const reviewOld = review('review-old', Date.now() - 25 * HOUR);
    const reviewYoung = review('review-young', Date.now() - 23 * HOUR);

    const home = realpathSync(mkdtempSync(join(BASE, 'home-')));
    mkdirSync(join(home, '.omelette'));
    const passes = [];
    const seen = [];
    const lines = [];
    const sweep = (o) => {
      seen.push(o);
      const p = serverSweepRuns({ ...o, log: (l) => { lines.push(l); o.log(l); } });
      passes.push(p);
      return p;
    };
    const rt = createUnitRuntime({
      ...unit,
      tools: unit.tools.map((x) => (x.name === tool ? { ...x, run: (a, ctx) => x.run(a, { ...ctx, sweepRuns: sweep }) } : x)),
    }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(home, '.omelette') }, onResult: () => {} });
    const res = await withEnv({ TMPDIR: spelled, HOME: home, OMELETTE_ALLOW_REPRO: '1' }, () => rt.callTool(tool, { prompt: ' ', cwd: home }));
    assert.deepEqual(res, { text: 'Error: "prompt" is required.', isError: true });
    assert.equal(seen.length, 2, `${tool}: the first call's start and the one after it`);
    assert.equal(seen[0].root, join(spelled, rootName), 'the root as the server spells it, never made or resolved here');
    await Promise.all(passes);

    for (const k of ['gone', 'ended']) assert.equal(existsSync(r[k]), false, `${tool}: ${k} goes`);
    for (const k of ['keptEnded', 'live', 'young']) assert.ok(existsSync(join(r[k], 'clone', 'f')), `${tool}: ${k} stays`);
    assert.ok(existsSync(join(r.keptEnded, 'owner.json')));
    assert.equal(existsSync(reviewOld), !mistralRoot, `${tool}: an old review spool goes under Mistral's root only`);
    assert.ok(existsSync(reviewYoung));
    assert.ok(lines.some((l) => l.startsWith(`${tool} sweep: removed ${r.gone} (not ended, its pid gone)`)), lines.join('\n'));
    assert.ok(lines.some((l) => l.startsWith(`${tool} sweep: removed ${r.ended} (ended: true, not kept)`)), lines.join('\n'));
  }
});

test('a `run-*` that is a link, and a runs root that is a link, are never a run: the pass takes nothing behind them and doctor counts none', async () => {
  const root = freshRoot();
  const outside = join(BASE, `outside-${++seq}`);
  mkdirSync(outside);
  for (const d of ['clone', 'out']) {
    mkdirSync(join(outside, d));
    writeFileSync(join(outside, d, 'victim'), 'operator file\n');
  }
  writeFileSync(join(outside, 'owner.json'), record({ ended: true }));
  symlinkSync(outside, join(root, 'run-link'));
  writeFileSync(join(root, 'run-file'), record({ ended: true }));
  const standing = () => ['clone/victim', 'out/victim', 'owner.json'].every((p) => existsSync(join(outside, p)));

  assert.deepEqual(countRuns([root]), { kept: 0, inUse: 0, toSweep: 0, runs: 0 });
  const sweeper = createSweeper();
  assert.deepEqual(await sweeper.sweepRuns({ root, tool: 't', spawn: emptyingSpawn }), { removed: [], failed: [] });
  assert.ok(standing());

  const real = freshRoot();
  const ended = makeRun(real, { rec: { ended: true } });
  const viaLink = join(BASE, `rootlink-${++seq}`);
  symlinkSync(real, viaLink);
  assert.deepEqual(countRuns([viaLink]), { kept: 0, inUse: 0, toSweep: 0, runs: 0 });
  assert.deepEqual(await sweeper.sweepRuns({ root: viaLink, tool: 't', spawn: emptyingSpawn, reviews: true }), { removed: [], failed: [] });
  assert.ok(existsSync(join(ended, 'clone', 'f')));
  assert.deepEqual(countRuns([real]), { kept: 0, inUse: 0, toSweep: 1, runs: 1 }, 'the same root, not through a link, is read');
});

test('what stands in the owner slot: a FIFO is never waited on, and a record that is not ours, or is a link, is no record — young it is in use, past a day it is swept', { timeout: 480 }, async () => {
  const root = freshRoot();
  const wrong = {
    fifo: null,
    version: record({ v: 2, ended: true }),
    stringPid: record({ pid: '4242', ended: true }),
    zeroPid: record({ pid: 0, ended: true }),
    negativePid: record({ pid: -5, ended: true }),
    fractionalPid: record({ pid: 1.5, ended: true }),
    stringKept: record({ kept: 'true', ended: true }),
    noEnded: '{"v":1,"pid":99999999,"kept":false}',
    array: '[1]',
    link: null,
  };
  const target = join(BASE, `rec-${++seq}.json`);
  writeFileSync(target, record({ ended: true }));
  const dirs = {};
  for (const [name, text] of Object.entries(wrong)) {
    const dir = makeRun(root, { rec: null, name: `run-${name}` });
    const at = join(dir, 'owner.json');
    if (name === 'fifo') assert.equal(spawnSync('/usr/bin/mkfifo', [at], { timeout: 5_000 }).status, 0);
    else if (name === 'link') symlinkSync(target, at);
    else writeFileSync(at, text);
    dirs[name] = dir;
  }
  const names = Object.keys(wrong);
  // Read in a child, as a hang in the owner slot would stop this process with it.
  const count = (shift) => {
    const script = `import { countRuns } from ${JSON.stringify(RUNS_MODULE)}; console.log(JSON.stringify(countRuns([${JSON.stringify(root)}], { now: Date.now() + ${shift}, isAlive: () => true })));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 4_000 });
    assert.equal(r.signal, null, `a record in the owner slot held the reader: ${r.stderr}`);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(count(0), { kept: 0, inUse: names.length, toSweep: 0, runs: names.length });
  assert.deepEqual(count(25 * HOUR), { kept: 0, inUse: 0, toSweep: names.length, runs: names.length });
  // The sweep itself takes the FIFO's run and the link's whole: an unlink of the slot, never a read.
  for (const name of ['fifo', 'link']) {
    assert.equal(await sweepRun(dirs[name], { tool: 't', row: 'no record', spawn: emptyingSpawn }), true, name);
    assert.equal(existsSync(dirs[name]), false, name);
  }
  assert.ok(existsSync(target), 'the record a link named is not touched');
});

test('the 24 h edge is "more than": a run or a spool exactly a day old stays; the newest direct child counts, not only the directory', () => {
  const root = freshRoot();
  const now = Math.floor(Date.now() / 1000) * 1000;
  const edge = makeRun(root, { rec: null, at: now - 24 * HOUR });
  assert.equal(runState(edge, { now }).state, 'in use', 'exactly 24 h is not more than 24 h');
  assert.equal(runState(edge, { now: now + 1000 }).state, 'sweep');
  // The directory is old, a direct child is young: in use.
  const busy = makeRun(root, { rec: null, at: now - 48 * HOUR });
  utimesSync(join(busy, 'clone'), (now - HOUR) / 1000, (now - HOUR) / 1000);
  utimesSync(busy, (now - 48 * HOUR) / 1000, (now - 48 * HOUR) / 1000);
  assert.equal(runState(busy, { now }).state, 'in use');
  // A grandchild does not count: the clone's own file is young, the clone itself old.
  const deep = makeRun(root, { rec: null, at: now - 48 * HOUR });
  utimesSync(join(deep, 'clone', 'f'), now / 1000, now / 1000);
  utimesSync(join(deep, 'clone'), (now - 48 * HOUR) / 1000, (now - 48 * HOUR) / 1000);
  assert.equal(runState(deep, { now }).state, 'sweep');
});

test('the spool\'s edge: exactly a day old stays, one with a young file in it stays, an old one goes', async () => {
  const root = freshRoot();
  const now = Math.floor(Date.now() / 1000) * 1000;
  const spool = (name, dirAt, fileAt) => {
    const d = join(root, name);
    mkdirSync(d);
    writeFileSync(join(d, 'prompt.md'), 'the brief\n');
    utimesSync(join(d, 'prompt.md'), fileAt / 1000, fileAt / 1000);
    utimesSync(d, dirAt / 1000, dirAt / 1000);
    return d;
  };
  const edge = spool('review-edge', now - 24 * HOUR, now - 24 * HOUR);
  const busy = spool('review-busy', now - 48 * HOUR, now - HOUR);
  const old = spool('review-old', now - 48 * HOUR, now - 48 * HOUR);
  const done = await createSweeper().sweepRuns({ root, tool: 'mistral_security_repro', now: () => now, spawn: emptyingSpawn, reviews: true });
  assert.deepEqual(done, { removed: [old], failed: [] });
  assert.ok(existsSync(edge) && existsSync(busy));
});

test('a removal that fails keeps the record: a sweep whose rm left the clone full still has owner.json, ended, and the run is still to sweep; the call\'s own removal likewise', { timeout: 800 }, async () => {
  const root = freshRoot();
  const dir = makeRun(root, { rec: { ended: true } });
  const logs = [];
  assert.equal(await sweepRun(dir, { tool: 't', row: 'ended: true, not kept', log: (l) => logs.push(l), spawn: inertSpawn }), false);
  assert.equal(logs.length, 1);
  assert.ok(logs[0].startsWith(`t sweep: not removed: ${dir} — `), logs[0]);
  assert.equal(existsSync(join(dir, 'out', 'f')), true, 'out goes last: a removal that failed before it leaves it (the 1.15.1 panel)');
  assert.ok(existsSync(join(dir, 'clone', 'f')));
  assert.equal(JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8')).ended, true, 'the record is the last thing a removal takes');
  assert.equal(runState(dir).state, 'sweep', 'a later pass of another server still takes it');

  // The call's own removal: endRun, then a clear that leaves a file in the clone.
  const gitDir = join(BASE, `repo-${++seq}`);
  mkdirSync(gitDir);
  const git = (...a) => spawnSync('git', ['-C', gitDir, ...a], { timeout: 5_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git('init', '-q');
  writeFileSync(join(gitDir, 'README.md'), 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'one');
  const run = core.prepareClone({ cwd: gitDir, unit: 'gemini', tool: 'gemini_test', root: freshRoot(), dirs: ['tmp', 'home', 'out'] });
  assert.equal(endRun(run.runDir), true);
  const clear = () => writeFileSync(join(run.clone, 'stuck'), 'x\n');
  const lines = [];
  assert.equal(core.removeRun(run.runDir, { dirs: ['clone', 'tmp', 'home'], clear, log: (l) => lines.push(l), tool: 'gemini_test' }), false);
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(readFileSync(join(run.runDir, 'owner.json'), 'utf8')).ended, true, 'the run left behind says it ended');
  assert.equal(runState(run.runDir, { isAlive: () => true }).state, 'sweep');
});

test('owner.json.tmp, the file a server killed inside endRun leaves: a sweep and the call\'s own removal take the run whole, and a run holding only it goes once a day old', { timeout: 800 }, async () => {
  const root = freshRoot();
  const dir = makeRun(root, { rec: { ended: true } });
  writeFileSync(join(dir, 'owner.json.tmp'), '{"v":1}');
  const logs = [];
  assert.equal(await sweepRun(dir, { tool: 't', row: 'ended: true, not kept', log: (l) => logs.push(l), spawn: emptyingSpawn }), true, logs.join('\n'));
  assert.equal(existsSync(dir), false);

  const gitDir = join(BASE, `repo-${++seq}`);
  mkdirSync(gitDir);
  const git = (...a) => spawnSync('git', ['-C', gitDir, ...a], { timeout: 5_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git('init', '-q');
  writeFileSync(join(gitDir, 'README.md'), 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'one');
  const run = core.prepareClone({ cwd: gitDir, unit: 'gemini', tool: 'gemini_test', root: freshRoot(), dirs: ['tmp', 'home', 'out'] });
  writeFileSync(join(run.runDir, 'owner.json.tmp'), '{"v":1}');
  assert.equal(core.removeRun(run.runDir, { dirs: ['clone', 'tmp', 'home'], clear: () => { for (const d of [run.clone, run.tmp, run.home]) for (const n of readdirSync(d)) rmSync(join(d, n), { recursive: true, force: true }); }, tool: 'gemini_test' }), true);
  assert.equal(existsSync(run.runDir), false);

  // No record at all, only the temp file: a run of no record, swept once its newest mtime is past a day.
  const now = Math.floor(Date.now() / 1000) * 1000;
  const only = makeRun(root, { rec: null, at: now - 25 * HOUR });
  writeFileSync(join(only, 'owner.json.tmp'), '{"v":1}');
  age(only, now - 25 * HOUR);
  const young = makeRun(root, { rec: null, at: now - HOUR });
  writeFileSync(join(young, 'owner.json.tmp'), '{"v":1}');
  assert.deepEqual(await createSweeper().sweepRuns({ root, tool: 't', now: () => now, spawn: emptyingSpawn }), { removed: [only], failed: [] });
  assert.ok(existsSync(young), 'a young one stays');
});

// A call whose own removal fails leaves its run behind saying it ended (not only a kept run's record is ended). Through mistral_security_repro on the real kernel profile, a fake vibe, a file the removal cannot take
// (a deny-delete ACL a command sets): the run stays, in this file's own temp root.
const FAKE_VIBE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE_VIBE, [
  'import { readFileSync, writeFileSync } from "node:fs";',
  'import { spawnSync } from "node:child_process";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'const shell = JSON.parse(/^shell = (".*")$/m.exec(readFileSync(join(process.env.VIBE_HOME, "config.toml"), "utf8"))[1]);',
  'spawnSync(shell, ["-c", sc.shell], { cwd: opt("--workdir"), env: process.env, encoding: "utf8" });',
  'const esc = (s) => JSON.stringify(s).slice(1, -1);',
  'writeFileSync(join(opt("--output-dir"), "export.json"), JSON.stringify(JSON.parse(JSON.stringify(sc.export).replaceAll("$MODEL", esc(opt("--model"))).replaceAll("$SHELL", esc(shell))), null, 2));',
  'process.stdout.write("finding: README.md:1");',
].join('\n'));

// A call with one failed removal: 0.4 s here (a clone, the profile check, a real sandboxed rm); ten times that.
test('a call whose own removal fails leaves its run behind with ended true and not kept: the next pass takes it', { skip: !KERNEL, timeout: 4_100 }, async () => {
  const tmp = realpathSync(mkdtempSync(join(BASE, 'tmp-')));
  const home = realpathSync(mkdtempSync('/private/tmp/o2t-home-'));
  const work = join(BASE, `repo-${++seq}`);
  mkdirSync(work);
  const gitIn = (...a) => spawnSync('git', ['-C', work, ...a], { timeout: 5_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  gitIn('init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn('add', '-A');
  gitIn('commit', '-qm', 'one');
  mkdirSync(join(home, '.omelette'));
  const scenario = join(BASE, `scenario-${seq}.json`);
  writeFileSync(scenario, JSON.stringify({
    shell: 'echo x > pinned.txt && /bin/chmod +a "user:$(/usr/bin/id -un) deny delete" pinned.txt',
    export: {
      outcome: 'finished', stop_reason: null, error: null, session_id: 'b7c1e2d0-0000-4000-8000-000000000003',
      usage: { input_tokens: 1200, output_tokens: 300, cached_input_tokens: 800, total_tokens: 1500 }, cost_usd: 0, steps: 7, exit_code: 0,
      config: { active_model: '$MODEL', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enabled_tools: ['bash'], tools: { bash: { shell: '$SHELL' } } },
    },
  }));
  const logs = [];
  const rt = createUnitRuntime({
    ...mistral,
    tools: mistral.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, sweepRuns: () => new Promise(() => {}), log: (l) => { logs.push(l); ctx.log(l); }, spawn: (o) => ctx.spawn({ ...o, args: [FAKE_VIBE, scenario, ...o.args] }) }),
    } : t)),
  }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(home, '.omelette'), VIBE_BIN: process.execPath }, onResult: () => {} });
  const watched = await watchRemoval(() => withEnv({ TMPDIR: tmp, HOME: home, OMELETTE_ALLOW_REPRO: '1' }, () => rt.callTool('mistral_security_repro', { prompt: 'reproduce the bug', cwd: work })));
  const res = watched.result;
  const root = join(tmp, 'omelette-mistral-repro');
  const left = existsSync(root) ? readdirSync(root).filter((n) => n.startsWith('run-')) : [];
  try {
    assert.equal(res.isError, undefined, res.text);
    assert.equal(left.length, 1, `the run stays: ${logs.join('\n')}`);
    assert.ok(logs.some((l) => l.startsWith('mistral_security_repro run dir not removed: ')), logs.join('\n'));
    const rec = JSON.parse(readFileSync(join(root, left[0], 'owner.json'), 'utf8'));
    assert.equal(rec.ended, true, 'the run a failed removal left is the next pass\'s');
    assert.equal(rec.kept, false);
    assert.equal(runState(join(root, left[0]), { isAlive: () => true }).state, 'sweep');
    // The order: while the unit removes the run its record still says not ended (a live pid: no pass takes it); the record is ended once the removal is over.
    const at = watched.events.map((e) => e.ev);
    assert.ok(at.includes('removal') && at.includes('end'), JSON.stringify(watched.events));
    assert.ok(at.indexOf('removal') < at.indexOf('end'), JSON.stringify(watched.events));
    assert.ok(watched.events.filter((e) => e.ev === 'removal').every((e) => e.ended === false), JSON.stringify(watched.events));
  } finally {
    for (const n of left) {
      spawnSync('/bin/chmod', ['-N', join(root, n, 'clone', 'pinned.txt')], { timeout: 5_000 });
      spawnSync('/bin/chmod', ['-R', 'u+rwX', join(root, n)], { timeout: 5_000 });
      rmSync(join(root, n), { recursive: true, force: true });
    }
    rmSync(home, { recursive: true, force: true });
  }
});

// The same for gemini_test, on a stub of its spawns (no model process): agy's round leaves a file with a deny-delete ACL
// in the copy, so the unit's own removal cannot take the run. 0.23 s here; ten times that.
test('gemini_test: a call whose own removal fails leaves its run behind with ended true and not kept', { skip: !KERNEL, timeout: 2_300 }, async () => {
  const tmp = realpathSync(mkdtempSync(join(BASE, 'tmp-')));
  const home = realpathSync(mkdtempSync('/private/tmp/o2t-home-'));
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  mkdirSync(join(home, '.omelette'));
  writeFileSync(join(home, '.omelette', 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const work = join(BASE, `repo-${++seq}`);
  mkdirSync(work);
  const gitIn = (...a) => spawnSync('git', ['-C', work, ...a], { encoding: 'utf8', timeout: 5_000, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  gitIn('init', '-q');
  writeFileSync(join(work, 'README.md'), 'one\n');
  gitIn('add', '-A');
  gitIn('commit', '-qm', 'one');
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(BASE, `p-${seq}.patch`);
  writeFileSync(patch, gitIn('diff', 'HEAD').stdout);
  const done = { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
  const stub = async (o) => {
    if (!o.args.includes('--output-format')) return done;
    mkdirSync(join(o.cwd, 'test'), { recursive: true });
    writeFileSync(join(o.cwd, 'test', 'added.test.mjs'), 'x\n');
    writeFileSync(join(o.cwd, 'pinned.txt'), 'x\n');
    spawnSync('/bin/chmod', ['+a', `user:${spawnSync('/usr/bin/id', ['-un'], { encoding: 'utf8', timeout: 5_000 }).stdout.trim()} deny delete`, join(o.cwd, 'pinned.txt')], { timeout: 5_000 });
    return { ...done, stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote one test\nDONE', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }) };
  };
  const logs = [];
  const rt = createUnitRuntime({
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, sweepRuns: () => new Promise(() => {}), log: (l) => { logs.push(String(l)); ctx.log(l); }, spawn: stub }),
    } : t)),
  }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(home, '.omelette'), AGY_BIN: process.execPath }, onResult: () => {} });
  const watched = await watchRemoval(() => withEnv({ TMPDIR: tmp, HOME: home, OMELETTE_ALLOW_REPRO: '1' }, () => rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'] })));
  const res = watched.result;
  const root = join(tmp, 'omelette-gemini-test');
  const left = existsSync(root) ? readdirSync(root).filter((n) => n.startsWith('run-')) : [];
  try {
    assert.equal(res.isError, undefined, res.text);
    assert.equal(left.length, 1, `the run stays: ${logs.join('\n')}`);
    const rec = JSON.parse(readFileSync(join(root, left[0], 'owner.json'), 'utf8'));
    assert.deepEqual({ ended: rec.ended, kept: rec.kept, tool: rec.tool, pid: rec.pid }, { ended: true, kept: false, tool: 'gemini_test', pid: process.pid });
    // The order: while the unit removes the run its record still says not ended (a live pid: no pass takes it); the record is ended once the removal is over.
    const at = watched.events.map((e) => e.ev);
    assert.ok(at.includes('removal') && at.includes('end'), JSON.stringify(watched.events));
    assert.ok(at.indexOf('removal') < at.indexOf('end'), JSON.stringify(watched.events));
    assert.ok(watched.events.filter((e) => e.ev === 'removal').every((e) => e.ended === false), JSON.stringify(watched.events));
  } finally {
    for (const n of left) {
      spawnSync('/bin/chmod', ['-N', join(root, n, 'clone', 'pinned.txt')], { timeout: 5_000 });
      spawnSync('/bin/chmod', ['-R', 'u+rwX', join(root, n)], { timeout: 5_000 });
      rmSync(join(root, n), { recursive: true, force: true });
    }
    rmSync(home, { recursive: true, force: true });
  }
});

test('writeOwner never overwrites: a record or a link already standing at owner.json is an error and stays as it was (flag wx)', () => {
  const dir = join(BASE, `wx-${++seq}`);
  mkdirSync(dir);
  writeOwner(dir, { tool: 't' });
  const first = readFileSync(join(dir, 'owner.json'), 'utf8');
  assert.throws(() => writeOwner(dir, { tool: 'other', kept: true }), { code: 'EEXIST' });
  assert.equal(readFileSync(join(dir, 'owner.json'), 'utf8'), first);
  const outside = join(BASE, `wx-out-${++seq}`);
  writeFileSync(outside, 'operator file\n');
  const linked = join(BASE, `wx-${++seq}`);
  mkdirSync(linked);
  symlinkSync(outside, join(linked, 'owner.json'));
  assert.throws(() => writeOwner(linked, { tool: 't' }), { code: 'EEXIST' });
  assert.equal(readFileSync(outside, 'utf8'), 'operator file\n');
});

// Local only: a listener on 127.0.0.1 of this process, nothing beyond this machine. 46 ms here; ten times that.
test('core/remove.sb denies the network, leaves /dev/null writable and none of its three directories removable: a connect to a local listener fails under it and succeeds without', { skip: !KERNEL, timeout: 460 }, async () => {
  const { createServer } = await import('node:net');
  const server = createServer((c) => c.destroy());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = String(server.address().port);
    const run = (...cmd) => spawnSync(SANDBOX_EXEC, ['-f', REMOVE_PROFILE, '-D', `CLONE=${BASE}/a`, '-D', `TMP=${BASE}/b`, '-D', `HOME=${BASE}/c`, ...cmd], { cwd: '/', env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 4_000 });
    const connect = ['/usr/bin/nc', '-z', '-w', '2', '127.0.0.1', port];
    assert.equal(spawnSync(connect[0], connect.slice(1), { encoding: 'utf8', timeout: 4_000 }).status, 0, 'control: the listener answers');
    assert.notEqual(run(...connect).status, 0, 'no connection under the profile');
    assert.equal(run('/bin/sh', '-c', 'echo x > /dev/null').status, 0, '/dev/null is the one literal writable outside the three');
    // Each of the three parameters is protected itself: an empty directory of each stays under a rmdir.
    for (const name of ['a', 'b', 'c']) mkdirSync(join(BASE, name), { recursive: true });
    for (const name of ['a', 'b', 'c']) {
      assert.notEqual(run('/bin/rmdir', join(BASE, name)).status, 0, name);
      assert.ok(existsSync(join(BASE, name)), name);
    }
  } finally { server.close(); }
});
