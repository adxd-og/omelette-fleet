/**
 * omelette-fleet :: test/tester-guard-pass-t4.test.mjs
 * 1.16.0 T4's second tester (spec .omelette/specs/2026-12-13-guard-pass-design.md, "T4. Curated files: where they lie"):
 * what the implementer's file leaves unpinned. Driven as Claude Code drives the guard: a child process, the event on stdin.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function fire(event, cwd, env, spawnCwd = cwd) {
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd, ...event }), encoding: 'utf8', cwd: spawnCwd, timeout: 5000, env });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return { code: r.status, err: (r.stderr || '').trim() };
}
const bash = (command, agent) => ({ tool_name: 'Bash', tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });
const write = (file_path, content, agent) => ({ tool_name: 'Write', tool_input: { file_path, content }, ...(agent ? { agent_type: agent } : {}) });
const put = (path, text = 'x\n') => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t4-tester-')));
const EVERY_AGENT = [undefined, 'omelette-coder'];

test('a register redirect the ledger module refuses, in a nearer project, does not hide the redirect of a project around it', () => {
  const root = scratch();
  const home = join(root, 'home');
  const outer = join(root, 'outer');
  const mid = join(outer, 'mid');
  const inner = join(mid, 'inner');
  mkdirSync(home);
  put(join(outer, '.omelette', 'decisions.md'), 'register: docs/REG.md\n');
  put(join(outer, 'docs', 'REG.md'));
  put(join(mid, '.omelette', 'decisions.md'), 'register: ../up.md\n'); // contains ..: refused
  put(join(mid, '..', 'up.md'));
  put(join(inner, '.omelette', 'decisions.md'), 'register: /abs.md\n'); // absolute: refused
  const env = { PATH: process.env.PATH, HOME: home };
  for (const agent of EVERY_AGENT) {
    assert.equal(fire(bash(`cat > ${join(outer, 'docs', 'REG.md')}`, agent), inner, env).code, 2, 'the outer redirect, from two projects down');
    assert.equal(fire(write(join(outer, 'docs', 'REG.md'), 'new', agent), inner, env).code, 2, 'the outer redirect, by the Write tool');
    assert.equal(fire(bash(`cat > ${join(outer, 'up.md')}`, agent), inner, env).code, 0, 'a refused redirect curates nothing');
  }
});

test('the fleet home is no project: the register redirect in its decisions.md curates nothing, with the home as the cwd', () => {
  const root = scratch();
  const home = join(root, 'home');
  const elsewhere = join(root, 'elsewhere');
  for (const base of [home, elsewhere]) {
    put(join(base, '.omelette', 'decisions.md'), 'register: docs/R.md\n');
    put(join(base, 'docs', 'R.md'));
  }
  for (const agent of EVERY_AGENT) {
    const asHome = { PATH: process.env.PATH, HOME: home };
    assert.equal(fire(bash('cat > docs/R.md', agent), home, asHome).code, 0, 'cwd = the fleet home');
    assert.equal(fire(write(join(home, 'docs', 'R.md'), 'new', agent), join(home, 'docs'), asHome).code, 0, 'the Write tool, from below the home');
    // the same layout is a project when the home is somewhere else
    const notHome = { PATH: process.env.PATH, HOME: join(root, 'nobody') };
    assert.equal(fire(bash('cat > docs/R.md', agent), elsewhere, notHome).code, 2, 'a project of the same shape');
  }
});

test('a cd the guard cannot follow, from inside a sub-project: the bare name is compared against every project up', () => {
  const root = scratch();
  const home = join(root, 'home');
  const proj = join(root, 'proj');
  const sub = join(proj, 'sub');
  mkdirSync(home);
  put(join(proj, '.omelette', 'backlog.md'));
  put(join(sub, '.omelette', 'notes.md')); // the sub-project holds no backlog of its own
  put(join(proj, '.omelette', 'decisions.md'), 'register: docs/REG.md\n');
  put(join(proj, 'docs', 'REG.md'));
  const env = { PATH: process.env.PATH, HOME: home };
  for (const agent of EVERY_AGENT) {
    assert.equal(fire(bash('cd ../.omelette && echo x > backlog.md', agent), sub, env).code, 2, 'a cd it can follow');
    assert.equal(fire(bash('cd "$d" && echo x > backlog.md', agent), sub, env).code, 2, 'a cd it cannot');
    assert.equal(fire(bash('cd .. && echo x > backlog.md', agent), sub, env).code, 0, 'a cd to a directory that holds none');
    assert.equal(fire(bash('cd "$d" && echo x >> backlog.md', agent), sub, env).code, 0, 'an append');
    assert.equal(fire(bash('cd "$d" && echo x > notes.md', agent), sub, env).code, 0, 'not a curated name');
    assert.equal(fire(bash('cd "$d" && cat > REG.md', agent), sub, env).code, 2, 'the register redirect of the project around, by its name');
    assert.equal(fire(bash('cd "$d" && cat > OTHER.md', agent), sub, env).code, 0, 'another name');
  }
});

test('cost: a cwd forty directories deep and paths past 4096 characters are answered, never exit 1', () => {
  const root = scratch();
  const home = join(root, 'home');
  const proj = join(root, 'proj');
  mkdirSync(home);
  put(join(proj, '.omelette', 'backlog.md'));
  let deep = proj;
  for (let level = 0; level < 40; level++) deep = join(deep, `n${level}`);
  mkdirSync(deep, { recursive: true });
  const env = { PATH: process.env.PATH, HOME: home };
  const longDir = `${root}/${'q/'.repeat(2100)}`; // 4200+ characters, no such directory
  for (const agent of EVERY_AGENT) {
    const up = '../'.repeat(40);
    assert.equal(fire(bash(`echo x > ${up}.omelette/backlog.md`, agent), deep, env).code, 2, 'forty deep, Bash');
    assert.equal(fire(write(`${up}.omelette/backlog.md`, 'new', agent), deep, env).code, 2, 'forty deep, Write');
    assert.equal(fire(bash('echo hi', agent), deep, env).code, 0, 'forty deep, nothing written');
    for (const [label, event, cwd] of [
      ['a path past 4096, Bash', bash(`echo x > ${longDir}.omelette/backlog.md`, agent), root],
      ['a path past 4096, Write', write(`${longDir}.omelette/backlog.md`, 'new', agent), root],
      ['a cwd past 4096, relative curated name', bash('echo x > .omelette/backlog.md', agent), longDir],
      ['a cwd past 4096, nothing curated', bash('echo x > out.txt', agent), longDir],
      ['a path past 4096, a name not curated', bash(`echo x > ${longDir}.omelette/notes.md`, agent), root],
    ]) {
      const r = fire(event, cwd, env, root);
      assert.ok(r.code === 0 || r.code === 2, `${label}: exit ${r.code} ${r.err}`);
    }
    assert.equal(fire(bash(`echo x > ${longDir}.omelette/notes.md`, agent), root, env).code, 0, 'not curated, so it passes');
  }
});

test('with a fleet home that exists, a curated name in a directory that does not exist is no error and hides no later write', () => {
  const root = scratch();
  const home = join(root, 'home');
  const out = join(root, 'out');
  mkdirSync(join(home, '.omelette'), { recursive: true });
  mkdirSync(out);
  put(join(root, 'proj', '.omelette', 'backlog.md'));
  const env = { PATH: process.env.PATH, HOME: home };
  for (const agent of EVERY_AGENT) {
    // the answer for the first write must not end the reading of the second
    const first = join(root, 'fresh', '.omelette', 'backlog.md');
    assert.equal(fire(bash(`echo x > ${first}; echo y > ${join(root, 'proj', '.omelette', 'backlog.md')}`, agent), out, env).code, 2, 'a write that can not be one, then one that is');
    for (const name of ['backlog.md', 'decisions.md', 'ledger-new.md']) {
      const fresh = join(root, 'fresh', '.omelette', name);
      assert.equal(fire(bash(`echo x > ${fresh}`, agent), out, env).code, 0, `Bash, nothing there to truncate: ${name}`);
      assert.equal(fire(write(fresh, 'first', agent), out, env).code, 0, `Write, a new file: ${name}`);
    }
  }
});

test('a `.omelette` that is a file is no project: a refusal names the path against the project that is one', () => {
  const root = scratch();
  const home = join(root, 'home');
  const proj = join(root, 'proj');
  const sub = join(proj, 'sub');
  mkdirSync(home);
  put(join(proj, '.omelette', 'backlog.md'));
  put(join(sub, '.omelette'), 'a file, not a directory\n');
  const env = { PATH: process.env.PATH, HOME: home };
  for (const agent of EVERY_AGENT) {
    const r = fire(bash('echo x > ../.omelette/backlog.md', agent), sub, env);
    assert.equal(r.code, 2, r.err);
    assert.equal(r.err, '.omelette/backlog.md is appended to, never rewritten; to replace it on purpose, move it first', 'named from proj, the nearest project, not from sub');
  }
});
