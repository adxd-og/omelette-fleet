/**
 * omelette-fleet :: test/tester-debt-U3.test.mjs
 * Tester rows for task U3 (what agy may do is the unit's word on every spawn): the start directories and the answers
 * test/gemini-mode-pin.test.mjs leaves open.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-u3-')));

/** A runtime whose spawns are recorded and answer `run`; `attempts` counts the runs the tool asked for. */
function rig({ config = {}, write = false, run } = {}) {
  const dir = fresh();
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath, OMELETTE_ALLOW_WRITE: write ? 'gemini' : '', ORION_ALLOW_GEMINI_MUTATE: '' };
  const seen = { spawns: [], attempts: 0 };
  const stub = async (o) => {
    seen.spawns.push(o);
    return { stdout: JSON.stringify({ status: 'SUCCESS', response: 'ran' }), stderr: '', code: 0, signal: null, killed: false, capped: false, ...run };
  };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, { ...ctx, spawn: stub, retry: (fn, opts) => boundedRetry(() => { seen.attempts += 1; return fn(); }, { ...opts, delayMs: 1 }) }),
      } : t)),
    },
    { env },
  );
  return Object.assign(seen, { call: (tool, args) => rt.callTool(tool, args), dir });
}

const file = (p, text = '{}') => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const gitDir = (p, { head = 'ref: refs/heads/main\n', parts = ['objects', 'refs'] } = {}) => {
  mkdirSync(p, { recursive: true });
  for (const d of parts) mkdirSync(join(p, d), { recursive: true });
  writeFileSync(join(p, 'HEAD'), head);
};

async function assertRefused(cwd, named) {
  const r = rig();
  const out = await r.call('gemini_research', { prompt: 'q', cwd });
  assert.equal(r.spawns.length, 0, `agy was started in ${cwd}: ${out.text}`);
  assert.equal(out.isError, true, out.text);
  assert.ok(out.text.includes(`${named} `), out.text);
}

// The kernel follows `link` before it takes `..`: the run starts in hostile/, not in safe/.
test('a cwd that climbs out of a link with ".." is looked at where the run really starts', async () => {
  const top = fresh();
  mkdirSync(join(top, 'hostile', 'sub'), { recursive: true });
  mkdirSync(join(top, 'safe'));
  file(join(top, 'hostile', '.agents', 'hooks.json'));
  symlinkSync(join(top, 'hostile', 'sub'), join(top, 'safe', 'link'));
  // Not `join`, which would fold the `..` away before the unit ever saw it.
  await assertRefused(`${join(top, 'safe', 'link')}/..`, join(top, 'hostile', '.agents', 'hooks.json'));
});

for (const [what, at, plant] of [
  ['an MCP file under _agents', '_agents/mcp_config.json', (p) => file(p)],
  ['an MCP file under .agent', '.agent/mcp_config.json', (p) => file(p)],
  ['a plugin under .agent', '.agent/plugins', (p) => file(join(p, 'p', 'hooks.json'))],
  ['a plugin under _agent', '_agent/plugins', (p) => file(join(p, 'p', 'hooks.json'))],
  ['a plugins entry that is a link to an empty directory', '.agents/plugins', (p) => { const to = fresh(); mkdirSync(dirname(p), { recursive: true }); symlinkSync(to, p); }],
]) {
  test(`gemini_research starts nothing in a cwd with ${what}`, async () => {
    const top = fresh();
    plant(join(top, at));
    await assertRefused(top, join(top, at));
  });
}

// git itself takes a directory with no refs/ for no repository, so the walk goes on past it.
test('a hooks file above a .git directory with no refs is within reach', async () => {
  const top = fresh();
  gitDir(join(top, 'a', '.git'), { parts: ['objects'] });
  file(join(top, '.git'));
  file(join(top, '.agents', 'hooks.json'));
  await assertRefused(join(top, 'a'), join(top, '.agents', 'hooks.json'));
});

// Read as a file, a pipe with no writer holds the whole server.
test('a named pipe as HEAD makes no repository, and the call answers', async () => {
  const top = fresh();
  gitDir(join(top, 'a', '.git'));
  const head = join(top, 'a', '.git', 'HEAD');
  rmSync(head);
  assert.equal(spawnSync('mkfifo', [head], { timeout: 5000 }).status, 0);
  file(join(top, '.agents', 'hooks.json'));
  file(join(top, '.git'));
  await assertRefused(join(top, 'a'), join(top, '.agents', 'hooks.json'));
});

// The other side of the walk: where agy stops, what stands above is none of the run's business.
for (const [what, inner] of [
  ['a .git file, as in a submodule or a worktree', (p) => file(p, 'gitdir: /nonexistent\n')],
  ['a repository with a detached HEAD', (p) => gitDir(p, { head: `${'0123456789abcdef'.repeat(2)}01234567\n` })],
]) {
  test(`the reach ends at ${what}: a hooks file in the repository around it refuses nothing`, async () => {
    const top = fresh();
    gitDir(join(top, '.git'));
    file(join(top, '.agents', 'hooks.json'));
    mkdirSync(join(top, 'inner'));
    inner(join(top, 'inner', '.git'));
    const r = rig();
    const out = await r.call('gemini_research', { prompt: 'q', cwd: join(top, 'inner') });
    assert.ok(!out.isError, out.text);
    assert.equal(r.spawns.length, 1);
  });
}

test('a regular file named plugins is no plugins directory', async () => {
  const cwd = fresh();
  file(join(cwd, '.agents', 'plugins'), 'x');
  const r = rig();
  const out = await r.call('gemini_research', { prompt: 'q', cwd });
  assert.ok(!out.isError, out.text);
  assert.equal(r.spawns.length, 1);
});

test('a refusal is final: the run is asked for once, not retried', async () => {
  const cwd = fresh();
  file(join(cwd, '.agents', 'hooks.json'));
  const r = rig();
  const out = await r.call('gemini_research', { prompt: 'q', cwd });
  assert.match(out.text, /agy would run it unasked/);
  assert.deepEqual([r.attempts, r.spawns.length], [1, 0]);
});

// The exit-code path of agy's refusal, beside the empty-output one test/gemini-allow-read.test.mjs holds.
test('an accept-edits run that exited non-zero is not told to set gemini.allowRead either', async () => {
  const stderr = 'a tool required the "read_file" permission that headless mode cannot prompt for. Add an allow-rule under permissions.allow in settings.json';
  const r = rig({ config: { mode: 'workspace-write' }, write: true, run: { stdout: '', stderr, code: 1 } });
  const out = await r.call('gemini_research', { prompt: 'q', cwd: r.dir });
  assert.match(out.text, /agy exited 1: .*an allow-rule in settings\.json changes nothing here/);
  assert.doesNotMatch(out.text, /gemini\.allowRead/);
});
