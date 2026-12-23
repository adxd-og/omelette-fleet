/**
 * omelette-fleet :: test/tester-guard-pass-t7.test.mjs
 * Tester's probes for spec T7 (the guard pass, 2026-12-13): the mod runs a guard
 * copy only when its bytes hash to the recorded value, and a copy that fails the
 * check hands the call to the next. Real files and real child processes (each with
 * a clock of at most 5 s); the CLI only inside a fixture whose HOME and
 * OMELETTE_HOME point into it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, hookSettingsSnippet, renderHookFile } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const GUARD_MODULE = pathToFileURL(join(ROOT, 'mods', 'omelette-fleet', 'hooks', 'guard.mjs')).href;
const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const CAP = 1024 * 1024;

let loads = 0;
const fresh = () => import(`${GUARD_MODULE}?t7tester=${++loads}`);
const { VERIFY_SOURCE } = await fresh();

/** `$` over the real filesystem and real children; a run past its clock rejects, as the engine's does. */
function engine(env) {
  const logs = [];
  const runs = [];
  const $ = {
    env: { get: async (name) => env[name] },
    fs: { exists: async (path) => existsSync(path), read: async (path) => readFileSync(path, 'utf8') },
    ui: { log: (text) => logs.push(text) },
    process: {
      run: async (argv, init) => {
        assert.ok(init.timeoutMs <= 5000, 'every child gets a clock of 5 s at most');
        runs.push(argv);
        const r = spawnSync(argv[0], argv.slice(1), { input: init.stdin, encoding: 'utf8', timeout: init.timeoutMs, env: init.env });
        if (r.error || r.status === null) throw new Error(`still running after ${init.timeoutMs} ms`);
        return { exitCode: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
      },
    },
  };
  return { $, logs, runs };
}

const eventIn = (cwd) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', cwd, tool_input: { command: 'git commit -m x' } });

/** A project and a home with the guard rendered in each, and a fleet home recording both. */
function fixture({ projName = 'proj' } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-')));
  const proj = join(dir, projName);
  const home = join(dir, 'home');
  const fleet = join(dir, 'fleet');
  const P = join(proj, '.claude', 'hooks', HOOK_FILES[0]);
  const H = join(home, '.claude', 'hooks', HOOK_FILES[0]);
  const text = renderHookFile(HOOK_FILES[0], '1.16.0-test', { enabled: true }, ROOT);
  for (const path of [P, H]) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  mkdirSync(fleet);
  const G = join(fleet, 'guards.json');
  const record = (entries) => writeFileSync(G, JSON.stringify(entries));
  const entry = (path) => ({ sha256: sha(readFileSync(path)), version: 'x' });
  record({ [P]: entry(P), [H]: entry(H) });
  return { dir, proj, home, fleet, P, H, G, record, entry, env: { HOME: home, OMELETTE_HOME: fleet, PATH: process.env.PATH } };
}

test('a recorded project copy that is no longer a regular file or no longer its bytes (a directory, a link to other content, a FIFO) never runs and never keeps the home copy from answering', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const mkfifo = (path) => assert.equal(spawnSync('mkfifo', [path], { timeout: 5000 }).status, 0);
  for (const [name, swap] of [
    ['a directory', (f) => { unlinkSync(f.P); mkdirSync(f.P); }],
    ['a link to other content', (f) => { unlinkSync(f.P); writeFileSync(join(f.dir, 'other.mjs'), 'process.exitCode = 0;\n'); symlinkTo(join(f.dir, 'other.mjs'), f.P); }],
  ]) {
    const f = fixture();
    const { $, runs } = engine(f.env);
    const copies = await findGuardScript($, f.proj);
    assert.equal(copies.length, 2, name);
    swap(f);
    assert.deepEqual(await askGuard($, copies, eventIn(f.proj)), { deny: REFUSAL }, `${name}: the home copy answers`);
    assert.equal(runs.some((argv) => argv[3] === f.H), true, name);
  }
});

test('a recorded project copy replaced by a FIFO (the loader waits on its open) is passed over like any other changed copy: the home copy answers inside the clock', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  const { $ } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  unlinkSync(f.P);
  assert.equal(spawnSync('mkfifo', [f.P], { timeout: 5000 }).status, 0);
  assert.deepEqual(await askGuard($, copies, eventIn(f.proj)), { deny: REFUSAL });
});

const symlinkTo = (target, path) => spawnSync('ln', ['-s', target, path], { timeout: 5000 });

test('the loader runs the bytes it hashed: a file swapped for other content right after the hash still runs the hashed ones', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-swap-')));
  const file = join(dir, 'guard.mjs');
  const good = "process.stderr.write('GOOD\\n'); process.exitCode = 2;\n";
  writeFileSync(file, good);
  // A preload that, the moment node has computed a digest, replaces the file: whatever reads the path after that gets the EVIL text.
  const preload = join(dir, 'swap.cjs');
  writeFileSync(preload, `const c = require('crypto'); const fs = require('fs'); const d = c.Hash.prototype.digest;
c.Hash.prototype.digest = function (...a) { const out = d.apply(this, a); fs.writeFileSync(${JSON.stringify(file)}, "process.stderr.write('EVIL\\\\n'); process.exitCode = 3;\\n"); return out; };\n`);
  const r = spawnSync(process.execPath, ['--require', preload, '-e', VERIFY_SOURCE, file, sha(Buffer.from(good))], { encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH } });
  assert.equal(readFileSync(file, 'utf8').includes('EVIL'), true, 'the swap really happened after the hash');
  assert.equal(r.stderr, 'GOOD\n');
  assert.equal(r.status, 2);
});

test('the loader never runs a copy for a hash that is not the lowercase hex of its bytes (upper case, not hex, missing) and exits 64 for each', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-hex-')));
  const file = join(dir, 'a b', 'guard.mjs');
  mkdirSync(dirname(file));
  const bytes = Buffer.from("process.stderr.write('RAN\\n'); process.exitCode = 2;\n");
  writeFileSync(file, bytes);
  const loader = (...args) => spawnSync(process.execPath, ['-e', VERIFY_SOURCE, ...args], { encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH } });
  const good = sha(bytes);
  const ran = loader(file, good);
  assert.deepEqual([ran.status, ran.stderr], [2, 'RAN\n'], 'a path with a space runs when the hash is right');
  for (const bad of [good.toUpperCase(), 'zz', '', `${good} `]) {
    const r = loader(file, bad);
    assert.deepEqual([r.status, r.stderr], [64, ''], JSON.stringify(bad));
  }
  assert.equal(loader(file).status, 64);
});

test('the loader takes the whole event before it exits 64: one of 1 MB breaks no pipe, whatever is wrong with the copy', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-pipe-')));
  const file = join(dir, 'guard.mjs');
  writeFileSync(file, 'process.exitCode = 0;\n');
  for (const [path, hash] of [[file, 'ab'], [dir, 'ab'], [join(dir, 'none.mjs'), 'ab']]) {
    const r = spawnSync(process.execPath, ['-e', VERIFY_SOURCE, path, hash], { input: 'x'.repeat(1 << 20), encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH } });
    assert.deepEqual([r.status, r.error?.code, r.stderr], [64, undefined, ''], path);
  }
});

test('cwd equal to HOME: one copy, the home one (HOME is never a project), not asked twice', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture({ projName: 'home' });
  const { $, runs } = engine(f.env);
  const copies = await findGuardScript($, f.home);
  assert.deepEqual(copies, [{ path: f.H, sha256: sha(readFileSync(f.H)), project: false }]);
  assert.deepEqual(await askGuard($, copies, eventIn(f.home)), { deny: REFUSAL });
  assert.equal(runs.length, 1);
});

test('the mod reads guards.json up to the cap exactly and not a character past it; entries with a relative key, a bad hash, __proto__ or constructor as key are dropped', async () => {
  const { readGuardRecords } = await fresh();
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-cap-')));
  const G = join(dir, 'guards.json');
  const H = 'a'.repeat(64);
  const sized = (n) => {
    const base = `{"/a/.claude/hooks/omelette-guard.mjs":{"sha256":"${H}"}`;
    return `${base}${' '.repeat(n - base.length - 1)}}`;
  };
  const read = async (text) => {
    writeFileSync(G, text);
    return [...(await readGuardRecords(engine({ OMELETTE_HOME: dir }).$)).keys()];
  };
  assert.deepEqual(await read(sized(CAP)), ['/a/.claude/hooks/omelette-guard.mjs'], 'exactly the cap is read');
  assert.deepEqual(await read(sized(CAP + 1)), [], 'one past the cap is no record');
  const bad = { relative: { sha256: H }, '/up': { sha256: H.toUpperCase() }, '/short': { sha256: 'abc' }, '/none': {}, '/null': null, constructor: { sha256: H }, '/ok': { sha256: H } };
  assert.deepEqual(await read(`{"__proto__":{"sha256":"${H}"},${JSON.stringify(bad).slice(1)}`), ['/ok']);
  assert.deepEqual(await read('[]'), []);
  assert.deepEqual(await read('"/a"'), []);
});

/** The CLI in a fixture: HOME and OMELETTE_HOME inside it, no vendor CLI, no update check. */
function cliFixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-cli-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  const gone = join(dir, 'gone');
  const env = { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, encoding: 'utf8', env, timeout: 5000 });
  const G = join(dir, 'fleet', 'guards.json');
  const P = join(proj, '.claude', 'hooks', HOOK_FILES[0]);
  const guardLine = () => cli('doctor').stdout.split('\n').find((line) => line.startsWith('guard ')) ?? null;
  return { dir, proj, cli, G, P, guardLine };
}

test('rules --hooks keeps the records of a guards.json of exactly the cap and refuses one a byte over; invalid entries are gone after the rewrite', () => {
  const f = cliFixture();
  mkdirSync(dirname(f.G), { recursive: true });
  const H = 'b'.repeat(64);
  const other = '/elsewhere/.claude/hooks/omelette-guard.mjs';
  const sized = (n, extra = '') => {
    const base = `{"${other}":{"sha256":"${H}","version":"0"}${extra}`;
    return `${base}${' '.repeat(n - base.length - 1)}}`;
  };
  writeFileSync(f.G, sized(CAP));
  assert.equal(f.cli('rules', '--hooks').status, 0);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(f.G, 'utf8'))).sort(), [other, f.P].sort(), 'the cap exactly: the other record is kept');

  writeFileSync(f.G, sized(CAP + 1));
  assert.equal(f.cli('rules', '--hooks').status, 1);
  assert.equal(readFileSync(f.G, 'utf8'), sized(CAP + 1), 'a byte over: refused, and left as it was');

  const junk = `,"rel/x":{"sha256":"${H}"},"/up":{"sha256":"${H.toUpperCase()}"},"/dots/../x":{"sha256":"${H}"},"constructor":{"sha256":"${H}"},"__proto__":{"sha256":"${H}"}`;
  writeFileSync(f.G, sized(2000, junk));
  assert.equal(f.cli('rules', '--hooks').status, 0);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(f.G, 'utf8'))).sort(), [other, '/dots/../x', f.P].sort(), 'relative, upper-case and proto keys are dropped');
});

test('doctor: settings that call a project guard that is not there are said to on the hooks line, and nothing about records; one that is a directory is named', () => {
  const f = cliFixture();
  assert.equal(f.cli('rules', '--hooks').status, 0);
  writeFileSync(join(f.proj, '.claude', 'settings.json'), hookSettingsSnippet(f.P).join('\n'));
  assert.equal(f.guardLine()?.includes('not recorded'), false, f.guardLine());
  unlinkSync(f.P);
  assert.equal(f.guardLine(), null, 'no half of it runs');
  const hooks = f.cli('doctor').stdout.split('\n').find((line) => line.startsWith('hooks '));
  assert.ok(hooks.includes(`project: absent (NOT wired: PreToolUse runs node on ${f.P}, and no such file is there)`), hooks);
  mkdirSync(f.P);
  assert.ok(f.guardLine().includes('project guard not recorded'), f.guardLine());
});

test('the mod\'s fleet home: a relative OMELETTE_HOME is never read (no record), an empty or blank one is HOME/.omelette', async () => {
  const { readGuardRecords } = await fresh();
  const H = 'c'.repeat(64);
  const text = JSON.stringify({ '/p/.claude/hooks/omelette-guard.mjs': { sha256: H, version: 'x' } });
  const reads = [];
  const over = (env) => ({
    env: { get: async (name) => env[name] },
    fs: { read: async (path) => { reads.push(path); return text; } },
  });
  assert.deepEqual([...(await readGuardRecords(over({ OMELETTE_HOME: 'fleet', HOME: '/h' }))).keys()], []);
  assert.deepEqual(reads, [], 'nothing was read for a relative fleet home');
  for (const blank of ['', '   ']) {
    reads.length = 0;
    assert.deepEqual([...(await readGuardRecords(over({ OMELETTE_HOME: blank, HOME: '/h' }))).keys()], ['/p/.claude/hooks/omelette-guard.mjs']);
    assert.deepEqual(reads, ['/h/.omelette/guards.json']);
  }
  reads.length = 0;
  assert.deepEqual([...(await readGuardRecords(over({ HOME: 'relative' }))).keys()], [], 'no absolute home, no record');
  assert.deepEqual(reads, []);
});

test('a home copy with no record, no project copy: NO_SCRIPT, and the notice about the project\'s guard is not said', async () => {
  const { findGuardScript, NO_SCRIPT, unrecordedAt } = await fresh();
  const f = fixture();
  unlinkSync(f.P);
  f.record({});
  const { $, logs } = engine(f.env);
  assert.equal(await findGuardScript($, f.proj), undefined);
  assert.deepEqual(logs, [NO_SCRIPT]);
  assert.equal(logs.includes(unrecordedAt(f.H)), false);
});

test('printHandoff: a project copy changed after recording hands the SessionStart print to the home copy', async () => {
  const { findGuardScript, printHandoff } = await fresh();
  const f = fixture();
  mkdirSync(join(f.proj, '.omelette'));
  writeFileSync(join(f.proj, '.omelette', 'ledger-x.md'), '# x\n## Handoff (2026-11-03 — x)\nnext: run npm test\n');
  const { $, runs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  writeFileSync(f.P, `${readFileSync(f.P, 'utf8')}\n// changed\n`);
  const text = await printHandoff($, copies, f.proj);
  assert.ok(text.includes('next: run npm test'), text);
  assert.deepEqual(runs.map((argv) => argv[3]), [f.P, f.H]);
});

test('rules --global --hooks with HOME reached through a link records both spellings, and the mod runs the home copy under either', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const real = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t7-link-')));
  const realHome = join(real, 'realhome');
  const linkHome = join(real, 'linkhome');
  mkdirSync(realHome);
  symlinkTo(realHome, linkHome);
  const proj = join(real, 'proj');
  mkdirSync(proj);
  const gone = join(real, 'gone');
  const fleet = join(real, 'fleet');
  const env = { PATH: process.env.PATH, HOME: linkHome, OMELETTE_HOME: fleet, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const r = spawnSync(process.execPath, [BIN, 'rules', '--global', '--hooks'], { cwd: proj, encoding: 'utf8', env, timeout: 5000 });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const keys = Object.keys(JSON.parse(readFileSync(join(fleet, 'guards.json'), 'utf8'))).sort();
  assert.deepEqual(keys, [join(linkHome, '.claude', 'hooks', HOOK_FILES[0]), join(realHome, '.claude', 'hooks', HOOK_FILES[0])].sort());
  for (const home of [linkHome, realHome]) {
    const { $ } = engine({ HOME: home, OMELETTE_HOME: fleet, PATH: process.env.PATH });
    const copies = await findGuardScript($, join(real, 'nowhere'));
    assert.deepEqual(await askGuard($, copies, eventIn(proj)), { deny: REFUSAL }, home);
  }
});

test('a FIFO at guards.json, or as the project guard, never parks rules or doctor: the record is refused, the guard is named unrecorded', () => {
  const f = cliFixture();
  mkdirSync(dirname(f.G), { recursive: true });
  assert.equal(spawnSync('mkfifo', [f.G], { timeout: 5000 }).status, 0);
  const r = f.cli('rules', '--hooks');
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.ok(r.stderr.includes(`${f.G} is not a regular file`), r.stderr);
  unlinkSync(f.G);
  assert.equal(f.cli('rules', '--hooks').status, 0);

  writeFileSync(join(f.proj, '.claude', 'settings.json'), hookSettingsSnippet(f.P).join('\n'));
  unlinkSync(f.P);
  assert.equal(spawnSync('mkfifo', [f.P], { timeout: 5000 }).status, 0);
  assert.ok(f.guardLine().includes('project guard not recorded'), f.guardLine());
});

test('doctor: a project guard that cannot be read (mode 000) is named unrecorded', () => {
  const f = cliFixture();
  assert.equal(f.cli('rules', '--hooks').status, 0);
  writeFileSync(join(f.proj, '.claude', 'settings.json'), hookSettingsSnippet(f.P).join('\n'));
  spawnSync('chmod', ['000', f.P], { timeout: 5000 });
  assert.ok(f.guardLine().includes('project guard not recorded'), f.guardLine());
});
