// Debt U5 and U11, the tester's rows (spec .omelette/specs/2026-12-23-debt-design.md): what gemini-test.test.mjs and
// gemini-test-kernel.test.mjs leave open. The XDG names against OMELETTE_ENV_PASSTHROUGH (a ruling beside U5 point 5),
// what the copy lost never named in round 1 (U11 point 1), the removal with the clone and tmp both gone (U5 point 8),
// the log line of a removal at a refusal before any sandboxed spawn (U5 point 7), a capped short stdout that is no
// quota (U5 point 3), and the 16 KB bound at its edge (U11 point 2).
// agy is a stub; the test command of the first row runs for real under profile B. HOME is a `neon-test-home-` dir.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { CAPPED_FAILED, filesBlock, readRound } from '../units/gemini/test.mjs';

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

async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const put = (o) => { for (const [k, v] of Object.entries(o)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  put(vars);
  try { return await fn(); } finally { put(saved); }
}

const agyOk = () => ({ stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote one test\nDONE', conversation_id: 'c-1' }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false });
const testOk = () => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false });
const isAgy = (o) => o.args.includes('--output-format');

let n = 0;
/**
 * A work tree (`head` files and `links` committed, `change` applied to make the patch) and a gemini_test call on it.
 * agy is `onAgy`'s answer; the test command is `onTest`'s, or really spawned when there is none.
 */
function world({ head = {}, links = {}, change = { 'README.md': 'two\n' }, onAgy = agyOk, onTest, env = {}, onCheck }) {
  const home = realpathSync(mkdtempSync(join(DARWIN ? '/private/tmp' : BASE, 'neon-test-home-')));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: { testRunTimeoutS: 5 } } }));
  const work = join(BASE, `u5w${++n}`);
  mkdirSync(work);
  gitIn(work, 'init', '-q');
  const put = (files) => {
    for (const [p, c] of Object.entries(files)) {
      mkdirSync(dirname(join(work, p)), { recursive: true });
      writeFileSync(join(work, p), c);
    }
  };
  put({ 'README.md': 'one\n', ...head });
  for (const [p, to] of Object.entries(links)) {
    mkdirSync(dirname(join(work, p)), { recursive: true });
    symlinkSync(to, join(work, p));
  }
  gitIn(work, 'add', '-A');
  gitIn(work, 'commit', '-qm', 'one');
  put(change);
  gitIn(work, 'add', '-N', '--', '.');
  const patch = join(BASE, `u5p${n}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const prompts = [];
  const logs = [];
  const unit = {
    ...gemini,
    tools: gemini.tools.map((t) => (t.name === 'gemini_test' ? {
      ...t,
      run: (a, ctx) => t.run(a, {
        ...ctx,
        log: (l) => logs.push(l),
        ...(onCheck ? { spawnSync: onCheck } : {}),
        spawn: async (o) => {
          if (isAgy(o)) {
            prompts.push(o.args[o.args.indexOf('-p') + 1]);
            return onAgy(o);
          }
          return onTest ? onTest(o) : ctx.spawn(o);
        },
      }),
    } : t)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: '/bin/echo', ...env }, onResult: () => {} });
  const call = (args = {}) => withEnv({ OMELETTE_ALLOW_REPRO: '1', HOME: home }, () => rt.callTool('gemini_test', { prompt: 'test the change', cwd: work, patch, testCommand: ['node', 'probe.mjs'], ...args }));
  return { call, prompts, logs };
}

test('the test command gets no XDG directory even when OMELETTE_ENV_PASSTHROUGH names the three', { timeout: 30_000, skip: !DARWIN }, async () => {
  // FLEET_PROBE_PASS is the control: the passthrough does reach the test command.
  const probe = 'console.log(`xdg=[${Object.keys(process.env).filter((k) => k.startsWith("XDG_")).sort()}] pass=${process.env.FLEET_PROBE_PASS}`);\n';
  const w = world({
    head: { 'probe.mjs': probe },
    env: {
      OMELETTE_ENV_PASSTHROUGH: 'XDG_CONFIG_HOME,XDG_DATA_HOME,XDG_CACHE_HOME,FLEET_PROBE_PASS',
      XDG_CONFIG_HOME: '/nonexistent/config', XDG_DATA_HOME: '/nonexistent/data', XDG_CACHE_HOME: '/nonexistent/cache', FLEET_PROBE_PASS: 'yes',
    },
  });
  const r = await w.call();
  assert.equal(r.isError, undefined, r.text);
  assert.ok(r.text.split('\n').includes('xdg=[] pass=yes'), r.text);
});

test('round 1 names no file that was taken out of the copy, and a changed file with a hostile name is one JSON string', STUB_ROW, async () => {
  const w = world({
    head: { 'keep.txt': 'k\n', '.agents/hooks.json': '{}\n', '_agents/plugins/p/plugin.json': '{}\n' },
    links: { '.agents/lnk': '../README.md' },
    change: { 'src/new\nline.mjs': 'n\n', 'docs/na\u00efve.md': 'n\n', '.agents/mcp_config.json': '{}\n' },
    onTest: testOk,
  });
  const r = await w.call();
  assert.equal(r.isError, undefined, r.text);
  assert.deepEqual(w.prompts[0].split('\n').filter((l) => /^[*-] /.test(l)),
    ['* docs/na\u00efve.md', `* "src/new${String.fromCharCode(92)}u000aline.mjs"`, '- README.md', '- keep.txt']);
});

test('with the clone and tmp both gone the removal still clears the run, and builds no profile for them', STUB_ROW, async () => {
  const root = join(BASE, 'omelette-gemini-test');
  const standing = () => { try { return readdirSync(root).filter((d) => d.startsWith('run-')).sort(); } catch { return []; } };
  const before = standing();
  const w = world({
    onTest: (o) => {
      const run = dirname(o.cwd);
      writeFileSync(join(run, 'home', 'left'), 'x\n');
      for (const d of ['clone', 'tmp']) rmSync(join(run, d), { recursive: true });
      return testOk();
    },
  });
  const r = await w.call();
  assert.match(r.text, /was replaced during the run \u2014 the answer is withheld$/);
  assert.deepEqual(w.logs.filter((l) => /not removed|for the cleanup/.test(l)), []);
  assert.deepEqual(standing(), before);
});

test('a refusal before any sandboxed spawn whose removal leaves something writes one log line naming the run', STUB_ROW, async () => {
  let held = null;
  const w = world({
    // The profile check: the clone is made by now, and a flagged file in it is one no removal can take.
    onCheck: (_bin, args) => {
      held = join(args.find((a) => a.startsWith('CLONE=')).slice('CLONE='.length), 'README.md');
      execFileSync('/usr/bin/chflags', ['uchg', held], { timeout: 5_000 });
      return { status: 65, signal: null, stderr: Buffer.from('sandbox-exec: invalid data type of path filter\n') };
    },
  });
  try {
    const r = await w.call();
    assert.equal(r.isError, true, r.text);
    assert.equal(w.prompts.length, 0, 'agy is not run');
    const lines = w.logs.filter((l) => l.includes('not removed'));
    assert.equal(lines.length, 1, w.logs.join('\n'));
    assert.ok(lines[0].startsWith(`gemini_test run dir not removed: ${dirname(dirname(held))} \u2014 `), lines[0]);
  } finally {
    if (held) {
      execFileSync('/usr/bin/chflags', ['nouchg', held], { timeout: 5_000 });
      rmSync(dirname(dirname(held)), { recursive: true, force: true });
    }
  }
});

test('a short stdout the output cap cut is not agy\'s message: its quota words are not read', () => {
  const res = { stdout: 'the test covers a quota that was exceeded', stderr: '', code: 1, killed: false, cancelled: false };
  assert.equal(readRound({ ...res, capped: false }).end, 'quota exhausted');
  assert.equal(readRound({ ...res, capped: true }).end, CAPPED_FAILED);
});

test('a file block of exactly 16 KB names every file; one byte more leaves one out and says so', () => {
  const block = (name) => filesBlock({ changed: [], touched: [], rest: ['a', name] });
  const base = Buffer.byteLength(block('b'));
  const fit = 'b'.repeat(16 * 1024 - base + 1);
  const whole = block(fit);
  assert.equal(Buffer.byteLength(whole), 16 * 1024);
  assert.equal(whole.split('\n').at(-1), `- ${fit}`);
  const past = block(`${fit}b`);
  assert.ok(Buffer.byteLength(past) <= 16 * 1024);
  assert.deepEqual(past.split('\n').slice(1), ['- a', '(1 more is not named)']);
});
