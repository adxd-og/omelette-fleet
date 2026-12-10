// Tester rows for the repro read denials, Task 2 (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-repro-read-denials-design.md):
// gemini_test's test command runs under units/mistral/repro.sb with nothing appended and still denies what the per-run
// appendix denied. The in-suite gemini_test kernel rows put TMPDIR at their own base, so none of them runs profile B over
// macOS's per-user temp layout (TMPREAD = the temp root's PARENT, which also holds the cache dirs). This row does: the real
// profileBArgs over a hand-made run under the real OS temp root, repro.sb's text as -p, a probe under sandbox-exec.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { nodeEnv } from '../core/seatbelt.mjs';
import { profileBArgs } from '../units/gemini/test-run.mjs';
import { REPRO_PROFILE } from '../units/mistral/profile.mjs';

const DARWIN = process.platform === 'darwin';
// sandbox-exec cannot nest: inside a sandbox even an allow-everything profile fails, and the kernel row skips.
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;

const PROBE = [
  'import fs from "node:fs";',
  'const ops = { read: (p) => fs.readFileSync(p), list: (p) => fs.readdirSync(p), stat: (p) => fs.statSync(p), write: (p) => fs.writeFileSync(p, "x") };',
  'const out = [];',
  'for (const [op, p] of JSON.parse(process.argv[2])) { try { ops[op](p); out.push("ok"); } catch (e) { out.push(e.code || String(e.message)); } }',
  'console.log(JSON.stringify(out));',
].join('\n');

test('gemini_test\'s profile B over the real OS temp root: other programs\' temp files, the temp root and its parent (cache dirs included) are neither read nor listed, a sibling run is not stat-able, the run\'s own dir is, its clone and tmp are read and written', { skip: !KERNEL, timeout: 20_000 }, () => {
  const T = realpathSync(tmpdir());
  const perUser = /^\/private\/var\/folders\/[^/]+\/[^/]+\/T$/.test(T);
  const made = [];
  const mk = (parent, prefix) => { const d = realpathSync(mkdtempSync(join(parent, prefix))); made.push(d); return d; };
  try {
    // A run the way prepareTestRun lays it out: <temp root>/omelette-*/run-*/{clone,tmp,out}, and a sibling run beside it.
    const runsRoot = mk(T, 'omelette-t2-tester-');
    const runDir = join(runsRoot, 'run-mine');
    const sibling = join(runsRoot, 'run-sibling');
    for (const d of [runDir, sibling]) for (const s of ['clone', 'tmp', 'out']) mkdirSync(join(d, s), { recursive: true });
    const run = { runDir, clone: join(runDir, 'clone'), tmp: join(runDir, 'tmp'), out: join(runDir, 'out'), top: mk(T, 'omelette-t2-top-') };
    writeFileSync(join(run.clone, 'probe.mjs'), PROBE);
    writeFileSync(join(run.clone, 'README.md'), 'one\n');
    writeFileSync(join(run.tmp, 'mine'), 'mine\n');
    writeFileSync(join(sibling, 'clone', 'f'), 'sibling\n');
    const home = mk('/private/tmp', 'omelette-t2-home-');
    mkdirSync(join(home, '.omelette'));
    // Another program's temp entry in the OS temp root (no omelette- name: the TMPROOT rule does not cover it) and one in /private/tmp.
    const other = mk(T, 'another-program-');
    writeFileSync(join(other, 'f'), 'not the test\'s\n');
    const ptmp = mk('/private/tmp', 'another-program-');
    writeFileSync(join(ptmp, 'f'), 'not the test\'s\n');
    const cache = perUser ? join(dirname(T), 'C') : null;

    const ops = [
      ['read', join(other, 'f')], ['stat', other], ['list', T],
      ...(perUser ? [['list', dirname(T)], ['list', cache]] : []),
      ['read', join(ptmp, 'f')], ['list', '/private/tmp'], ['list', '/private/var/tmp'], ['list', '/Volumes'], ['list', '/Users/Shared'],
      ['stat', sibling], ['list', runsRoot], ['list', runDir], ['read', join(sibling, 'clone', 'f')],
      ['stat', runsRoot], ['stat', runDir], ['stat', T],
      ['read', join(run.clone, 'README.md')], ['write', join(run.clone, 'w')], ['read', join(run.tmp, 'mine')], ['write', join(run.tmp, 'w')],
    ];
    const expected = [
      'EPERM', 'EPERM', 'EPERM',
      ...(perUser ? ['EPERM', 'EPERM'] : []),
      'EPERM', 'EPERM', 'EPERM', 'EPERM', 'EPERM',
      'EPERM', 'EPERM', 'EPERM', 'EPERM',
      'ok', 'ok', 'ok',
      'ok', 'ok', 'ok', 'ok',
    ];
    assert.equal(ops.length, expected.length);

    const nodeBin = realpathSync(process.execPath);
    const e = nodeEnv({ home });
    const reach = { node: e.OMELETTE_REPRO_NODE, up: e.OMELETTE_REPRO_NODEUP };
    const savedTmpdir = process.env.TMPDIR;
    const args = profileBArgs(run, { home, fleet: join(home, '.omelette'), reach });
    assert.equal(process.env.TMPDIR, savedTmpdir);
    assert.equal(args.at(-1), REPRO_PROFILE);
    assert.equal(existsSync(join(run.out, 'b.sb')), false);
    const r = spawnSync('/usr/bin/sandbox-exec', [...args, nodeBin, '--preserve-symlinks-main', join(run.clone, 'probe.mjs'), JSON.stringify(ops)], {
      cwd: run.clone, env: { PATH: '/usr/bin:/bin', HOME: run.tmp, TMPDIR: run.tmp }, encoding: 'utf8', timeout: 5_000,
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const got = JSON.parse(r.stdout.trim().split('\n').pop());
    assert.deepEqual(got.map((v, i) => `${ops[i][0]} ${v}`), expected.map((v, i) => `${ops[i][0]} ${v}`), ops.map(([o, p], i) => `${o} ${p}`).join('\n'));
  } finally {
    for (const d of made.reverse()) rmSync(d, { recursive: true, force: true });
  }
});
