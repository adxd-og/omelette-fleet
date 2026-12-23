/**
 * omelette-fleet :: test/tester-debt-GRD.test.mjs
 * The tester's rows for the guard round: where a whole-repository form of git must still reach the project above, and one
 * brace the notes reader must not read through. Every git fact was run by argv on git 2.38.1 and 2.54.0 in throwaway
 * repositories (2026-12-23). The rendered guard answers the events; nothing a row spells is run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-grd-')));
const GUARD = join(fresh(), 'omelette-guard.mjs');
writeFileSync(GUARD, renderHookFile(HOOK_FILES[0], '1.2.3'));
const ENV = { ...process.env, HOME: fresh() };

const CURATED = '.omelette/backlog.md is appended to, never rewritten; to replace it on purpose, move it first';
const HISTORY = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';

function put(path, text = '# a line\n') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** A repository's `.git` directory at `dir`, with the parts named. */
function gitDirectory(dir, parts = ['refs', 'objects']) {
  for (const name of parts) mkdirSync(join(dir, name), { recursive: true });
  put(join(dir, 'HEAD'), 'ref: refs/heads/main\n');
}

/** An outer repository that is a project with a backlog, and a directory `inner` in it whose `.git` has `parts`. */
function nested(parts) {
  const outer = fresh();
  const inner = join(outer, 'inner');
  gitDirectory(join(outer, '.git'));
  gitDirectory(join(inner, '.git'), parts);
  put(join(outer, '.omelette', 'backlog.md'));
  return { outer, inner };
}

/** Each row `[cwd, command, sentence]`: refused with that sentence, or passing in silence where there is none. */
function answers(rows, agent) {
  const events = rows.map(([cwd, command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) }));
  guardBatch(GUARD, events, { env: ENV }).forEach(({ status, stderr }, i) => {
    const [cwd, command, sentence = ''] = rows[i];
    assert.deepEqual([status, stderr.trim()], [sentence ? 2 : 0, sentence], `${command} in ${cwd}`);
  });
}

const WHOLE = ['git stash -a', 'git clean -fdx :/'];

test('a .git with a HEAD and only one of refs and objects is gone past, as git goes past it', () => {
  for (const parts of [['refs'], ['objects']]) {
    const { inner } = nested(parts);
    answers(WHOLE.map((command) => [inner, command, CURATED]));
  }
});

test('a .git whose objects or refs cannot be searched is gone past, as git goes past it', { skip: process.getuid?.() === 0 && 'root searches every directory' }, () => {
  for (const [name, mode] of [['objects', 0o000], ['refs', 0o644]]) {
    const { inner } = nested();
    answers(WHOLE.map((command) => [inner, command])); // searchable: the inner repository is the top
    chmodSync(join(inner, '.git', name), mode);
    try {
      answers(WHOLE.map((command) => [inner, command, CURATED])); // git's top is the outer one now
    } finally {
      chmodSync(join(inner, '.git', name), 0o755);
    }
  }
});

test('a directory change the walk did not follow is read wide after a followed cd too', () => {
  const { outer, inner } = nested();
  answers([
    `cd . && eval cd ${outer}; git stash -a`,
    `cd . && f(){ cd ${outer}; }; f; git stash -a`,
    `cd . && function f { cd lnk; }; f; git clean -fdx :/`,
    `cd . && coproc cd ${outer}; git stash -a`,
    ...['noglob cd lnk', 'noglob \\\ncd lnk', 'repeat 1 cd lnk', 'for i (1) cd lnk', 'true | cd lnk', "trap 'cd lnk;' DEBUG"].map((move) => `cd . && ${move}; git stash -a`), // zsh's, by a link
    `cd . ; eval cd ${outer}; git clean -fdx :/`,
  ].map((command) => [inner, command, CURATED.replace('.omelette/', '')])); // after a `cd` the bare name
});

test('a brace in the value of git notes --ref can put a verb that writes before the read verb: refused for a role', () => {
  // bash and zsh make `--ref x add list` of the first: `git notes add` on the object `list`.
  answers([[fresh(), 'git notes --ref {x,add} list', HISTORY], [fresh(), 'git notes --ref {x,remove} list', HISTORY]], 'omelette-coder');
});
