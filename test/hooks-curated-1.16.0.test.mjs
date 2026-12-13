/**
 * omelette-fleet :: test/hooks-curated-1.16.0.test.mjs
 * 1.16.0 T4 (spec .omelette/specs/2026-12-13-guard-pass-design.md): a curated file is curated where it lies — any
 * `.omelette/` but the fleet home's, from any cwd — the register redirect is read for every project from the cwd
 * upward (at most eight), and the fleet home is passed over by its realpath too. Driven as Claude Code drives the
 * guard: a child process, the event on stdin.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const BASH_CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const WRITE_CURATED = (file) => `${file} is appended to, never rewritten: Edit for an in-place change (the harness checks it has not moved since your read), append otherwise; to replace it on purpose, move it first`;
const EVERY_AGENT = [undefined, 'omelette-coder', 'general-purpose'];

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function fire(event, cwd, env) {
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd, ...event }), encoding: 'utf8', cwd, timeout: 30000, env });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return { code: r.status, err: (r.stderr || '').trim() };
}
const bash = (command, agent) => ({ tool_name: 'Bash', tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });
const write = (file_path, content, agent) => ({ tool_name: 'Write', tool_input: { file_path, content }, ...(agent ? { agent_type: agent } : {}) });

/** A home with no fleet home in it; `proj` holding every curated file (register → docs/DECISIONS.md); `proj/sub` a project of its own; `other` in no project. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-curated116-')));
  const home = join(root, 'home');
  const proj = join(root, 'proj');
  const sub = join(proj, 'sub');
  const other = join(root, 'other');
  for (const dir of [home, join(proj, '.omelette', 'reports'), join(proj, 'docs'), join(sub, '.omelette'), other]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(proj, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  writeFileSync(join(proj, '.omelette', 'reports', 'backlog.md'), 'a report that shares the name\n');
  writeFileSync(join(proj, 'docs', 'DECISIONS.md'), '# decisions\n');
  writeFileSync(join(sub, '.omelette', 'decisions.md'), '# the sub-project keeps its own register\n');
  return { root, home, proj, sub, other, env: { PATH: process.env.PATH, HOME: home } };
}

test('curated by location: a sub-project of its own no longer hides the project around it, and any cwd sees it', () => {
  const s = sandbox();
  const backlog = join(s.proj, '.omelette', 'backlog.md');
  for (const agent of EVERY_AGENT) {
    for (const [command, code, file] of [
      ['echo x > ../.omelette/backlog.md', 2, backlog],
      ['rm ../.omelette/ledger-x.md', 2, join(s.proj, '.omelette', 'ledger-x.md')],
      ['echo x >> ../.omelette/backlog.md', 0],
      ['echo x > ../.omelette/notes.md', 0],
      ['cat ../.omelette/backlog.md', 0],
    ]) {
      const r = fire(bash(command, agent), s.sub, s.env);
      assert.equal(r.code, code, `${command} from sub/ (${agent || 'main thread'}): ${r.err}`);
      assert.equal(r.err, code === 2 ? BASH_CURATED(file) : '', command);
    }
    const w = fire(write('../.omelette/backlog.md', 'x', agent), s.sub, s.env);
    assert.equal(w.code, 2, w.err);
    assert.equal(w.err, WRITE_CURATED(backlog));
    const far = fire(bash(`echo x > ${backlog}`, agent), s.other, s.env);
    assert.equal(far.code, 2, `from a cwd in no project: ${far.err}`);
    assert.equal(far.err, BASH_CURATED(backlog));
    assert.equal(fire(write(backlog, 'x', agent), s.other, s.env).code, 2, 'the Write tool, from a cwd in no project');
    assert.equal(fire(bash(`echo x > ${join(s.proj, '.omelette', 'reports', 'backlog.md')}`, agent), s.other, s.env).code, 0, 'reports/ is no .omelette');
  }
});

test('the register redirect of every project from the cwd upward is curated — eight projects up, not nine', () => {
  const s = sandbox();
  const target = join(s.proj, 'docs', 'DECISIONS.md');
  for (const agent of EVERY_AGENT) {
    for (const [command, code] of [['cat > ../docs/DECISIONS.md', 2], ['cat > ../docs/OTHER.md', 0], ['echo x >> ../docs/DECISIONS.md', 0]]) {
      const r = fire(bash(command, agent), s.sub, s.env);
      assert.equal(r.code, code, `${command} from sub/ (${agent || 'main thread'}): ${r.err}`);
      assert.equal(r.err, code === 2 ? BASH_CURATED(target) : '', command);
    }
    assert.equal(fire(write('../docs/DECISIONS.md', 'new', agent), s.sub, s.env).code, 2, 'the Write tool');
  }
  // proj is the outermost project; l1 … l8 are eight more nested under it.
  let inner = s.proj;
  for (let level = 1; level <= 8; level++) {
    inner = join(inner, `l${level}`);
    mkdirSync(join(inner, '.omelette'), { recursive: true });
  }
  assert.equal(fire(bash(`cat > ${target}`), inner, s.env).code, 0, 'from l8 the redirect is the ninth project up: not read');
  assert.equal(fire(bash(`cat > ${target}`), dirname(inner), s.env).code, 2, 'from l7 it is the eighth: read');
});

test('the fleet home is passed over by its realpath too: OMELETTE_HOME or ~/.omelette a link to it is no project', () => {
  const s = sandbox();
  const base = join(s.root, 'base');
  const work = join(base, 'work');
  mkdirSync(join(base, '.omelette'), { recursive: true });
  mkdirSync(work);
  const fleetFile = join(base, '.omelette', 'backlog.md');
  writeFileSync(fleetFile, '# the fleet home holds state, not a backlog\n');
  const link = join(s.root, 'fleet-link');
  symlinkSync(join(base, '.omelette'), link);
  const linkedHome = join(s.root, 'home2');
  mkdirSync(linkedHome);
  symlinkSync(join(base, '.omelette'), join(linkedHome, '.omelette'));
  for (const agent of EVERY_AGENT) {
    for (const [label, env, code] of [
      ['OMELETTE_HOME a link to it', { ...s.env, OMELETTE_HOME: link }, 0],
      ['~/.omelette a link to it', { ...s.env, HOME: linkedHome }, 0],
      ['OMELETTE_HOME its own path', { ...s.env, OMELETTE_HOME: join(base, '.omelette') }, 0],
      ['no fleet home there: a project', s.env, 2],
    ]) {
      for (const [cwd, event] of [
        [work, bash('echo y > ../.omelette/backlog.md', agent)],
        [s.other, bash(`echo y > ${fleetFile}`, agent)],
        [s.other, write(fleetFile, 'x', agent)],
      ]) {
        const r = fire(event, cwd, env);
        assert.equal(r.code, code, `${label}: ${JSON.stringify(event.tool_input)} from ${cwd} (${agent || 'main thread'}): ${r.err}`);
      }
    }
  }
});
