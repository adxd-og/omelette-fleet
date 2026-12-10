// cannot-start, Task 3 (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, B): what the implementer's rows
// for mistral_security_repro leave open — the real kernel's exit 65 through the piped stderr, a kept run, a throwing
// check, a hostile line, and the order (the run's directories exist when the check runs).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-cs-t3-')));
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const HOMES = DARWIN ? '/private/tmp' : BASE;
const homesMade = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of homesMade) rmSync(d, { recursive: true, force: true });
  rmSync(BASE, { recursive: true, force: true });
});
const ROW = { timeout: 20_000, skip: !DARWIN };
const KROW = { timeout: 20_000, skip: !KERNEL };

// A fake vibe that only records that it started (the refusal rows expect it never does).
const FAKE = join(BASE, 'fake-vibe.mjs');
const RECORD = join(BASE, 'vibe-started.txt');
writeFileSync(FAKE, `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(RECORD)}, 'x'); process.exitCode = 1;\n`);
const vibeStarts = () => (existsSync(RECORD) ? readFileSync(RECORD, 'utf8').length : 0);
const RUNS = join(BASE, 'omelette-mistral-repro');
const runs = () => (existsSync(RUNS) ? readdirSync(RUNS) : []);

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
let n = 0;
function world({ config, syncStub }) {
  const root = join(BASE, `w${++n}`);
  mkdirSync(root);
  const home = mkdtempSync(join(HOMES, 'omelette-tester-cs-t3-home-'));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  if (config) writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { mistral: config } }));
  const work = join(root, 'repo');
  mkdirSync(work);
  const git = (...a) => execFileSync('git', ['-C', work, ...a], { stdio: 'pipe', timeout: 5_000, env: { ...process.env, ...ID, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
  git('init', '-q');
  writeFileSync(join(work, 'README.md'), 'demo\n');
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
  const env = { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath };
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, spawnSync: (bin, args, opts) => syncStub(bin, args, opts, { home, fleet }), spawn: (o) => ctx.spawn({ ...o, args: [FAKE, ...o.args] }) }),
    } : t)),
  }, { env });
  const prev = { ...process.env };
  const repro = async () => {
    process.env.OMELETTE_ALLOW_REPRO = '1';
    process.env.HOME = home;
    try { return await rt.callTool('mistral_security_repro', { prompt: 'reproduce', cwd: work }); } finally {
      for (const k of ['OMELETTE_ALLOW_REPRO', 'HOME']) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
    }
  };
  return { home, fleet, work, repro };
}

test('the real kernel exit 65 reaches the refusal through the piped stderr: a profile that does not parse, zero Vibe spawns, the run removed', KROW, async () => {
  const before = vibeStarts();
  const w = world({
    syncStub: (bin, args, opts, { fleet }) => {
      writeFileSync(join(fleet, 'vibe', 'repro', 'repro.sb'), '(version 1)(this is not a profile\n');
      return spawnSync(bin, args, { ...opts, timeout: 5_000 });
    },
  });
  const r = await w.repro();
  assert.equal(r.isError, true, r.text);
  assert.match(r.text, /^Error: mistral_security_repro: the sandbox profile did not load — sandbox-exec: [^\n]+; nothing was run\. If omelette-fleet was updated while this session was open, restart the session\.$/);
  assert.equal(vibeStarts(), before, 'Vibe never started');
  assert.deepEqual(runs(), [], 'the run is removed');
});

test('a hostile first line is made safe: one line, no control or bidi characters, cut; the check runs after the run\'s directories exist', ROW, async () => {
  let existed = null;
  const hostile = `sandbox-exec: bad\u001b[31m‮${'x'.repeat(500)}`;
  const w = world({
    syncStub: (bin, args, opts) => {
      existed = ['OMELETTE_REPRO_CLONE', 'OMELETTE_REPRO_TMP', 'OMELETTE_REPRO_OUT', 'OMELETTE_REPRO_RUN'].map((k) => existsSync(opts.env[k]));
      return { status: 65, signal: null, stderr: Buffer.from(`${hostile}\nsecond line\n`) };
    },
  });
  const before = vibeStarts();
  const r = await w.repro();
  assert.equal(r.isError, true, r.text);
  assert.deepEqual(existed, [true, true, true, true]);
  assert.equal(r.text.split('\n').length, 1, 'one line');
  assert.doesNotMatch(r.text, /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/u);
  assert.ok(!r.text.includes('second line'));
  assert.ok(r.text.length < 700, `the line is cut: ${r.text.length}`);
  assert.equal(vibeStarts(), before);
});

test('reproKeep: the refusal keeps the run and names the clone', ROW, async () => {
  const w = world({
    config: { reproKeep: true },
    syncStub: () => ({ status: 65, signal: null, stderr: Buffer.from('sandbox-exec: syntax error\n') }),
  });
  const before = vibeStarts();
  const had = runs();
  const r = await w.repro();
  assert.equal(r.isError, true, r.text);
  const kept = runs().filter((d) => !had.includes(d));
  assert.equal(kept.length, 1, 'the run directory is kept');
  const m = /\n\n_\(clone kept: ([^)]+)\)_$/.exec(r.text);
  assert.ok(m, r.text);
  assert.ok(existsSync(m[1]), 'the named clone exists');
  assert.equal(vibeStarts(), before);
});

// The spec says "any other result of the check" is not a refusal; a check that throws is read the way gemini_test reads it.
test('a profile check that throws is not a refusal: Vibe starts (the call goes on, as in gemini_test)', ROW, async () => {
  const w = world({ syncStub: () => { throw new TypeError('boom'); } });
  const before = vibeStarts();
  const r = await w.repro();
  assert.equal(vibeStarts(), before + 1, `Vibe started; the call answered: ${JSON.stringify(r)}`);
});
