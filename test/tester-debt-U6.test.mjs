/**
 * omelette-fleet :: test/tester-debt-U6.test.mjs
 * Debt U6, the tester's rows: a named pipe in a run that the removal of 1.18.0 took (chmod -RN blocks opening it);
 * the review tool's pass after a call that threw; a run with no readable export.json never naming its spool; and a
 * signal other than SIGKILL, in the refusal and on the line over repro's diff.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepRun } from '../core/runs.mjs';
import { SANDBOX_EXEC } from '../core/seatbelt.mjs';
import { runProcess } from '../core/spawn.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import mistral, { extractResult } from '../units/mistral/adapter.mjs';

const DARWIN = process.platform === 'darwin';
// sandbox-exec cannot nest: inside a sandbox the kernel rows skip.
const KERNEL = DARWIN && spawnSync(SANDBOX_EXEC, ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status === 0;

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'debt-u6-')));
const pipes = [];
const sh = (bin, ...args) => spawnSync(bin, args, { timeout: 5_000, encoding: 'utf8' });
after(() => {
  // A pipe first, on its own: `chmod -R` with `-N` blocks on one.
  for (const p of pipes) {
    if (!existsSync(p)) continue;
    sh('/bin/chmod', '-N', p);
    rmSync(p, { force: true });
  }
  if (DARWIN) sh('/bin/chmod', '-RN', BASE);
  sh('/bin/chmod', '-R', 'u+rwX', BASE);
  rmSync(BASE, { recursive: true, force: true });
});

let seq = 0;
function makeRun() {
  const dir = join(BASE, `run-${++seq}`);
  for (const d of ['clone', 'tmp', 'home', 'out']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'owner.json'), JSON.stringify({ v: 1, pid: 1, tool: 't', made: new Date().toISOString(), kept: false, ended: true }));
  return dir;
}
const pipe = (path) => {
  assert.equal(sh('/usr/bin/mkfifo', path).status, 0);
  pipes.push(path);
  return path;
};
/** sweepRun under the real profile; `atBound` names each command the bound had to kill. */
async function sweep(dir) {
  const atBound = [];
  const logs = [];
  const spawn = async (o) => {
    const res = await runProcess(o);
    if (res.killed) atBound.push(o.args.join(' ').replace(/^.*?(\/bin\/\w+ \S+).*$/, '$1'));
    return res;
  };
  const gone = await sweepRun(dir, { tool: 't', row: 'r', log: (l) => logs.push(l), spawn, boundMs: 4_000 });
  return { gone, atBound, logs };
}

test('a named pipe in a run stops no ACL from falling: the pinned file after it goes in the same removal, no command held to the bound', { skip: !KERNEL }, async () => {
  const dir = makeRun();
  pipe(join(dir, 'clone', 'pipe'));
  writeFileSync(join(dir, 'tmp', 'pinned'), 'x\n');
  assert.equal(sh('/bin/chmod', '+a', 'everyone deny delete', join(dir, 'tmp', 'pinned')).status, 0);
  const r = await sweep(dir);
  assert.deepEqual(r.atBound, []);
  assert.equal(r.gone, true, r.logs.join('\n'));
});

test('a named pipe that itself carries a deny-delete ACL is removed with its run', { skip: !KERNEL }, async () => {
  const dir = makeRun();
  const p = pipe(join(dir, 'clone', 'pipe'));
  assert.equal(sh('/bin/chmod', '+a', 'everyone deny delete', p).status, 0);
  const r = await sweep(dir);
  assert.equal(r.gone, true, r.logs.join('\n'));
  assert.deepEqual(r.atBound, []);
});

/** A review through the runtime, `spawn` standing where Vibe would and every pass start recorded. */
async function review(spawn) {
  const home = realpathSync(mkdtempSync(join(BASE, 'home-')));
  mkdirSync(join(home, '.omelette'));
  const work = join(home, 'work');
  mkdirSync(work);
  const starts = [];
  const rt = createUnitRuntime({
    ...mistral,
    tools: mistral.tools.map((x) => (x.run ? { ...x, run: (a, ctx) => x.run(a, { ...ctx, sweepRuns: (o) => { starts.push(o); return new Promise(() => {}); }, spawn }) } : x)),
  }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: join(home, '.omelette') }, onResult: () => {} });
  const r = await rt.callTool('mistral_security_review', { prompt: 'look', cwd: work });
  return { r, starts };
}
const ran = (over) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });

// This process's first review call in this file: a pass before it and one after it, the throw notwithstanding.
test('a review whose spawn throws still starts the pass after it', async () => {
  const { r, starts } = await review(async () => { throw new Error('vibe not found in PATH'); });
  assert.equal(r.isError, true);
  assert.match(r.text, /not found in PATH/);
  assert.equal(starts.length, 2);
});

test('an export.json that is a directory, or may not be read, is named without the spool', { skip: process.getuid?.() === 0 }, async () => {
  for (const [plant, what] of [
    [(path) => mkdirSync(path), 'export.json is not a regular file'],
    [(path) => { writeFileSync(path, '{}'); chmodSync(path, 0); }, 'export.json could not be read (EACCES)'],
  ]) {
    let outDir = '';
    const { r } = await review(async (o) => {
      outDir = o.args[o.args.indexOf('--output-dir') + 1];
      plant(join(outDir, 'export.json'));
      return ran({});
    });
    assert.ok(r.text.includes(`mistral: ${what} (exit 0)`), r.text);
    assert.ok(outDir && !r.text.includes(outDir), r.text);
  }
});

test('a run that died on a signal other than the kill prints that signal, in the refusal and on the line over repro\'s diff', async () => {
  const signalled = ran({ code: null, signal: 'SIGSEGV' });
  const { r } = await review(async () => signalled);
  assert.ok(r.text.includes('mistral: Vibe wrote no export.json (exit signal SIGSEGV)'), r.text);
  const wrapper = '/w/shell.sh';
  const exp = {
    outcome: 'finished', error: null,
    config: {
      active_model: 'omelette-mistral-large-4-0-3', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false,
      enabled_tools: ['bash'], tools: { bash: { shell: wrapper } },
    },
  };
  // What reproOnce puts over the clone's diff when the run left no final text: the refusal's `ended` line.
  assert.throws(() => extractResult(signalled, exp, { requested: 'mistral-large-4-0-3', profile: 'repro', timeoutS: 2400, wrapper }), (e) => {
    assert.match(e.unfinished.ended, /the run ended with no final text — outcome=finished, exit=signal SIGSEGV;/);
    return true;
  });
});
