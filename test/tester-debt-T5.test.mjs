// The tester's rows for the debt plan's T5.4: a throwaway project's curated file may be deleted — and a delete that
// is spelled at it and lands on the session's own file is not that delete. Every row drives the rendered guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5-tester-')));

function guard() {
  const path = join(scratch(), 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

function project(...parts) {
  const dir = join(...parts);
  mkdirSync(join(dir, '.omelette'), { recursive: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  return dir;
}

/** The session's project, and a fixture under the temp directory the guard is told of, with a link into the project. */
function world() {
  const root = scratch();
  const own = project(root, 'own');
  const fixture = project(root, 'temp', 'fixture');
  symlinkSync(join(own, 'src'), join(fixture, 'lnk'));
  return { root, own, fixture, env: { ...process.env, TMPDIR: join(root, 'temp') } };
}

function fire(path, cwd, command, env) {
  const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } };
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, env, timeout: 30000 });
  assert.equal(r.signal, null, `the guard did not answer: ${command.slice(0, 100)}`);
  return r.status;
}

/** Every command must be refused; one assertion, so that the failure lists all that passed. */
function refused(w, commands) {
  const g = guard();
  assert.deepEqual(commands.filter((command) => fire(g, w.own, command, w.env) !== 2), [], 'these passed');
}

// Each of the rows below removes <own>/.omelette/backlog.md in a real bash or zsh (run by the tester on fixtures of
// this shape); the guard of f45828a refused every one.
test("T5.4: a git clean whose -C goes up from a link lands in the session's project and is refused", () => {
  const w = world();
  refused(w, [`git -C ${w.fixture}/lnk/.. clean -fdx`, `git -C ${w.fixture}/lnk -C .. clean -fdx`, `git -C ${w.fixture}/lnk -C '.'. clean -fdx`]);
});

test("T5.4: a git clean that names the session's project as its work tree is refused, whatever -C says", () => {
  const w = world();
  refused(w, [`git -C ${w.fixture} --work-tree=${w.own} --git-dir=${w.own}/.git clean -fdx`, `GIT_WORK_TREE=${w.own} git -C ${w.fixture} clean -fdx`]);
});

test("T5.4: a cd the shell follows physically into the session's project spares nothing", () => {
  const w = world();
  refused(w, [`cd -P ${w.fixture}/lnk/.. && rm -rf .omelette`, `cd ${w.fixture}/lnk && cd -P .. && rm -rf .omelette`]);
});

test("T5.4: a brace word whose .. goes up from a link into the session's project is refused", () => {
  const w = world();
  refused(w, [`rm -rf ${w.fixture}/{x,lnk}/../.omelette`, `rm ${w.fixture}/{lnk,x}/../.omelette/backlog.md`]);
});

test("T5.4, ruling 3: a project inside the session's own is not elsewhere, though the temp directory is inside it too", () => {
  const w = world();
  const inside = project(w.own, 'tmp', 'fixture');
  refused({ ...w, env: { ...w.env, TMPDIR: join(w.own, 'tmp') } }, [`rm ${inside}/.omelette/backlog.md`, `rm -rf ${w.own}/tmp`]);
});

test('T5.4: a delete spares no other write of the same file, in the same command', () => {
  const w = world();
  const dir = join(w.fixture, '.omelette');
  const file = join(dir, 'backlog.md');
  const g = guard();
  assert.equal(fire(g, w.own, `rm ${file}`, w.env), 0); // the delete alone passes
  refused(w, [
    `rm ${file}; echo > ${file}`,
    `find ${w.fixture} -delete -exec sh -c 'echo > "$0"' {} ';'`,
    `find ${dir} -name '*.md' | xargs rm | xargs truncate -s 0`,
  ]);
});

// Each arm of the "may land elsewhere" reading, alone: the rows above name two of them at once or neither.
test('T5.4: a work tree named by one option or config key, and a `..` the shell spells with escapes, spare nothing', () => {
  const w = world();
  refused(w, [
    `git -C ${w.fixture} --work-tree=${w.own} clean -fdx`,
    `git -C ${w.fixture} config core.workTree ${w.own}\ngit -C ${w.fixture} clean -fdx`, // git reads the key in any case
    `rm ${w.fixture}/lnk/$'\\x2e\\x2e'/.omelette/backlog.md`,
  ]);
  // …and `..` with a name glued on is a range of commits, no directory.
  assert.equal(fire(guard(), w.own, `git log ..main; rm -rf ${w.fixture}`, w.env), 0);
});

// Each of these names only the fixture, and the names that reach rm are relative: it runs in the session's project.
test("T5.4: names printed in the fixture and removed by an xargs run in the session's project are refused", () => {
  const w = world();
  refused(w, [
    `(cd ${w.fixture} && find . -name '*.md') | xargs rm`,
    `(cd ${w.fixture} && ls -A) | xargs rm -rf`,
    `ls -A ${w.fixture} | xargs rm -rf`,
  ]);
});
