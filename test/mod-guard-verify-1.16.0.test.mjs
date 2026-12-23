/**
 * omelette-fleet :: test/mod-guard-verify-1.16.0.test.mjs
 * Spec T7 (the guard pass, 2026-12-13): the mod runs a guard copy only when its
 * bytes hash to the value guards.json records for its path, the project copy
 * first, then the home copy; an unrecorded project copy is never run and is
 * said once. Here against a `$` over the real filesystem and real child
 * processes, with two rendered guards; and the loader itself, which runs only a
 * regular file of at most 4 MiB.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { HANDOFF_MARKER } from '../mods/omelette-fleet/hooks/handoff.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GUARD_MODULE = pathToFileURL(join(ROOT, 'mods', 'omelette-fleet', 'hooks', 'guard.mjs')).href;
const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

let loads = 0;
/** The mod's guard module, loaded afresh: a notice is said once per module load, and each test counts its own. */
const fresh = () => import(`${GUARD_MODULE}?load=${++loads}`);
const { NO_SCRIPT, VERIFY_SOURCE, unrecordedAt } = await fresh();

/** `$` over the real filesystem: `env.get` from `env`, real files, real children; `logs` the notices, `runs` each argv. */
function engine(env) {
  const logs = [];
  const runs = [];
  const $ = {
    env: { get: async (name) => env[name] },
    fs: { exists: async (path) => existsSync(path), read: async (path) => readFileSync(path, 'utf8') },
    ui: { log: (text) => logs.push(text) },
    process: {
      run: async (argv, init) => {
        runs.push(argv);
        const r = spawnSync(argv[0], argv.slice(1), { input: init.stdin, encoding: 'utf8', timeout: init.timeoutMs, env: init.env });
        return { exitCode: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
      },
    },
  };
  return { $, logs, runs };
}

/** A project and a home, each with the guard rendered in it, and a fleet home whose guards.json records both. */
function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-verify-')));
  const proj = join(dir, 'proj');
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
  record({ [P]: { sha256: sha(P), version: '1.16.0-test' }, [H]: { sha256: sha(H), version: '1.16.0-test' } });
  return { dir, proj, home, fleet, P, H, G, record, env: { HOME: home, OMELETTE_HOME: fleet, PATH: process.env.PATH } };
}

const eventIn = (proj, command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', cwd: proj, tool_input: { command } });

test('both copies recorded: the project copy first, then the home one; the project copy answers, through the loader, by its recorded hash', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  const { $, logs, runs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  assert.deepEqual(copies, [{ path: f.P, sha256: sha(f.P), project: true }, { path: f.H, sha256: sha(f.H), project: false }]);
  assert.deepEqual(logs, []);

  assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git commit -m x')), { deny: REFUSAL });
  assert.deepEqual(runs, [['node', '-e', VERIFY_SOURCE, f.P, sha(f.P)]]);
  assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git status')), {});
});

test('a project copy changed after recording: the home copy answers every call, and the mod says so once', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  const { $, logs, runs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  appendFileSync(f.P, ' ');
  for (let i = 0; i < 2; i++) assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git commit -m x')), { deny: REFUSAL });
  assert.deepEqual(runs.map((argv) => argv[3]), [f.P, f.H, f.P, f.H]);
  assert.deepEqual(logs.filter((line) => line === unrecordedAt(f.P)), [unrecordedAt(f.P)]);
});

test('a project copy guards.json does not name is passed over unread: only the home copy, said once, never a run naming it', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  f.record({ [f.H]: { sha256: sha(f.H), version: '1.16.0-test' } });
  const { $, logs, runs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  assert.deepEqual(copies, [{ path: f.H, sha256: sha(f.H), project: false }]);
  assert.deepEqual(logs, [unrecordedAt(f.P)]);
  assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git commit -m x')), { deny: REFUSAL });
  assert.equal(runs.some((argv) => argv.includes(f.P)), false);
});

test('no record to run: guards.json absent, its hashes malformed, or the fleet home relative — no copy, NO_SCRIPT', async () => {
  for (const [name, change, env] of [
    ['absent', (f) => unlinkSync(f.G)],
    ['malformed hashes', (f) => f.record({ [f.P]: { sha256: 'abc', version: '1' }, [f.H]: { sha256: 'abc', version: '1' } })],
    ['OMELETTE_HOME relative', () => undefined, { OMELETTE_HOME: 'fleet' }],
  ]) {
    const { findGuardScript } = await fresh();
    const f = fixture();
    change(f);
    const { $, logs, runs } = engine({ ...f.env, ...env });
    assert.equal(await findGuardScript($, f.proj), undefined, name);
    assert.ok(logs.includes(NO_SCRIPT), `${name}: ${logs}`);
    if (name === 'absent') assert.ok(logs.includes(unrecordedAt(f.P)), `${name}: ${logs}`);
    assert.deepEqual(runs, [], name);
  }
});

test('both copies changed after recording: nothing runs the call down, {} and NO_SCRIPT', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  const { $, logs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  appendFileSync(f.P, ' ');
  appendFileSync(f.H, ' ');
  assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git commit -m x')), {});
  assert.ok(logs.includes(NO_SCRIPT), String(logs));
});

test('printHandoff runs the recorded copy as SessionStart: the print leads with the marker', async () => {
  const { findGuardScript, printHandoff } = await fresh();
  const f = fixture();
  mkdirSync(join(f.proj, '.omelette'));
  writeFileSync(join(f.proj, '.omelette', 'ledger-x.md'), '# x\n## Handoff (2026-11-03 — x)\nnext: run npm test\n');
  const { $ } = engine(f.env);
  const text = await printHandoff($, await findGuardScript($, f.proj), f.proj);
  assert.equal(text.split('\n')[0], HANDOFF_MARKER);
});

/** The loader on `path` with `hash`, as askGuard runs it, under a 5 s clock. */
const load = (path, hash) => spawnSync(process.execPath, ['-e', VERIFY_SOURCE, path, hash], { encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH } });

// A FIFO is not a regular file: the loader's open does not wait on it, and it is
// refused whatever it would read. Recorded with the sha256 of the empty buffer —
// what a FIFO with no writer reads — so a loader that took it for a copy would
// hash a match and run an empty module: exit 0, and askGuard would answer {}.
const HAS_MKFIFO = spawnSync('mkfifo', ['--version'], { timeout: 5000 }).error === undefined;
const EMPTY_SHA = createHash('sha256').update(Buffer.alloc(0)).digest('hex');

test('a recorded project copy that is a FIFO with no writer, recorded with the sha256 of the empty buffer: the loader exits 64 at once and the home copy answers', { skip: !HAS_MKFIFO && 'mkfifo is not on PATH' }, async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  unlinkSync(f.P);
  assert.equal(spawnSync('mkfifo', [f.P], { timeout: 5000 }).status, 0);
  f.record({ [f.P]: { sha256: EMPTY_SHA, version: '1.16.0-test' }, [f.H]: { sha256: sha(f.H), version: '1.16.0-test' } });
  const loaded = load(f.P, EMPTY_SHA);
  assert.deepEqual([loaded.status, loaded.stderr], [64, '']);

  const { $, runs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git commit -m x')), { deny: REFUSAL });
  assert.deepEqual(runs.map((argv) => argv[3]), [f.P, f.H]);
});

test('a recorded project copy of 4 MiB + 1 byte, recorded with its true sha256, is never run: the loader exits 64 and the home copy answers; exactly 4 MiB runs', async () => {
  const { findGuardScript, askGuard } = await fresh();
  const f = fixture();
  // A module that lets every call go: run, it would answer {} in place of the home copy's deny.
  const sized = (n) => {
    const head = 'process.exitCode = 0;\n//';
    return `${head}${'x'.repeat(n - head.length - 1)}\n`;
  };
  writeFileSync(f.P, sized(4 * 1024 * 1024));
  assert.equal(load(f.P, sha(f.P)).status, 0, 'exactly 4 MiB runs');
  writeFileSync(f.P, sized(4 * 1024 * 1024 + 1));
  assert.equal(load(f.P, sha(f.P)).status, 64);

  f.record({ [f.P]: { sha256: sha(f.P), version: '1.16.0-test' }, [f.H]: { sha256: sha(f.H), version: '1.16.0-test' } });
  const { $, runs } = engine(f.env);
  const copies = await findGuardScript($, f.proj);
  assert.deepEqual(await askGuard($, copies, eventIn(f.proj, 'git commit -m x')), { deny: REFUSAL });
  assert.deepEqual(runs.map((argv) => argv[3]), [f.P, f.H]);
});
