/**
 * omelette-fleet :: test/tester-guard-pass-t5b.test.mjs
 * The tester's pins for guard-pass T5 rules 4–6 (spec .omelette/specs/2026-12-13-guard-pass-design.md, T5), what
 * test/hooks-curated-writers-cd-1.16.0.test.mjs leaves unpinned: the memo keys (one word in two roles, one word from
 * two directories), the event budget at its boundary, the find primaries beside -exec, the closing of a subshell by a
 * redirection, GNU's long --force, and two DEFECT rows run against real bash 3.2 / zsh 5.9 (see each title).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-tester-')));
  for (const d of ['.omelette/reports', 'docs', 'src', 'sub', 'nested/.omelette']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  writeFileSync(join(dir, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(dir, 'docs', 'DECISIONS.md'), '# decisions\n');
  writeFileSync(join(dir, 'nested', '.omelette', 'backlog.md'), '# nested\n');
  return dir;
}

/** The guard started as a process for each event, as Claude Code starts it: `rows` of one test go this way, the rest to one process. */
const started = (path, events, { cwd }) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000 });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** Every row as the main thread and as omelette-coder: the exit, and on 2 the family of the sentence. */
function rows(cwd, list, answer = guardBatch) {
  for (const agent of [undefined, 'omelette-coder']) {
    const answers = answer(guardPath, list.map(([command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) })), { cwd });
    for (const [i, [command, code, sentence = 'never rewritten']] of list.entries()) {
      const r = answers[i];
      assert.equal(r.status, code, `${JSON.stringify(command)} (${agent || 'main thread'}) should exit ${code}: ${r.stderr}`);
      if (code === 2) assert.ok(r.stderr.includes(sentence), `${JSON.stringify(command)}: ${r.stderr}`);
      else assert.equal(r.stderr.trim(), '', JSON.stringify(command));
    }
  }
}

const B = '.omelette/backlog.md';

test('a word read in two roles or from two directories is answered once per role and per directory (the memo keys)', () => {
  const dir = project();
  rows(dir, [
    // The same word, first not recursive (rm of a directory removes nothing), then recursive.
    ['rm .omelette; rm -rf .omelette', 2],
    ['rm -rf .omelette; rm .omelette', 2],
    // A quoted redirection target is a file named b*; the bare word is a glob over the real files.
    ["echo x > '.omelette/b*'; rm .omelette/b*", 2],
    ['rm .omelette/reports/*; rm .omelette/b*', 2],
    // The same relative word from two directories: the first holds no curated file, the second does.
    ['cd sub; cd ../.omelette; echo x > backlog.md', 2],
    ['cd .omelette; cd ../sub; echo x > backlog.md', 2],
    ['cd sub && echo x > backlog.md; cd .omelette && echo y > backlog.md', 2],
    ['rm backlog.md; cd .omelette && rm backlog.md', 2],
    ['cd sub; cd ../.omelette; rm b*', 2],
    // One scan or one find per operand: a scan of one tree, or a find of one pattern, is not the answer for another.
    ['rm -rf sub; rm -rf nested', 2],
    ['rm -rf nested; rm -rf sub', 2],
    ["find . -name '*.tmp' -delete; find . -name backlog.md -delete", 2],
    ["find . -name backlog.md -delete; find . -name '*.tmp' -delete", 2],
    ['rm -rf sub; rm -rf src', 0],
  ]);
  rows(join(dir, '.omelette'), [
    ['cd reports; echo x > backlog.md', 2],
    ['(cd reports && echo x > f) && echo y > backlog.md', 2], // the redirection target `f)` ends the subshell, as a word would
    ['(cd reports && echo x >> f) && echo y > backlog.md', 2],
    ['cd reports && echo x > f && echo y > backlog.md', 0],
  ]);
});

test('find: -execdir, -ok and -okdir run a writer too; -wholename, -ipath and a -path as find prints it', () => {
  rows(project(), [
    ['find . -name backlog.md -execdir rm {} \\;', 2],
    ['find . -name backlog.md -ok rm {} \\;', 2],
    ['find . -name backlog.md -okdir rm {} \\;', 2],
    ['find . -name backlog.md -execdir cat {} \\;', 0],
    ['find . -wholename "*/backlog.md" -delete', 2],
    ["find . -ipath '*/.OMELETTE/BACKLOG.MD' -delete", 2],
    ["find . -path './.omelette/*' -delete", 2],
    [`find .omelette -path '${B}' -delete`, 2],
    // find prints ./.omelette/… from the start point `.`: a pattern without the ./ matches nothing.
    ["find . -path '.omelette/*' -delete", 0],
    ["find . -path './src/*' -delete", 0],
  ]);
});

test('GNU ln --force, a prefix of it and apart from -s replace a name like -f; install -t names its directory', () => {
  rows(project(), [
    [`ln --force /dev/null ${B}`, 2],
    [`ln --forc /dev/null ${B}`, 2],
    [`ln -s --force /dev/null ${B}`, 2],
    [`ln --fo /dev/null ${B}`, 2],
    [`ln --symbolic /dev/null ${B}`, 0],
    ['install -t .omelette /tmp/backlog.md', 2],
    ['install -d .omelette/new', 0],
    ['install -d -m 755 .omelette/new .omelette/backlog.md', 0], // -d makes directories, whatever the last operand is
    ['rsync -t /tmp/backlog.md .omelette/backlog.md', 2], // rsync's -t keeps times: it takes no value (cp's -t takes one)
    ['rsync -a /tmp/x.md .omelette/', 0],
    ["find -D tree src -name backlog.md -delete", 0], // GNU's -D takes a value; the start point is src
    ["find -D tree .omelette -name backlog.md -delete", 2],
  ]);
});

test('event budget, at its boundary: 64 distinct walks of 1024 reads pass, the 65th is refused for every agent', () => {
  const dir = project();
  for (let a = 0; a < 11; a++) for (let b = 0; b < 11; b++) for (let c = 0; c < 11; c++) mkdirSync(join(dir, 'big', `a${a}`, `b${b}`, `c${c}`), { recursive: true });
  for (let k = 0; k < 66; k++) symlinkSync(join(dir, 'big'), join(dir, `l${k}`));
  const reads = (n) => `rm ${Array.from({ length: n }, (_, k) => `big/*/*/*/x${k}`).join(' ')}`;
  const scans = (n) => `rm -rf ${Array.from({ length: n }, (_, k) => `l${k}/`).join(' ')}`;
  const TOO_MUCH = 'too much to read';
  rows(dir, [
    [reads(63), 0], [reads(64), 0], [reads(65), 2, TOO_MUCH], [reads(100), 2, TOO_MUCH],
    [scans(64), 0], [scans(65), 2, TOO_MUCH],
    // The same word again reads nothing new.
    [`rm ${Array(40).fill('big/*/*/*/x0').join(' ')}`, 0],
    // A refused budget is no reason to let the rest through: git commit beside it stays refused, as it is without it.
    [`git commit -m x; ${reads(100)}`, 2, ''],
  ]);
});

test('DEFECT command cd: zsh runs the external cd (no move) so `command cd x && w` writes in the old directory too', () => {
  // bash 3.2 moves for `command cd`; zsh 5.9 runs /usr/bin/cd (or finds none), a no-op for the shell: it stays where it
  // was, and `&&` still runs the write. 1.15.1's guard read the old directory as well and refused it; the and-list
  // narrowing to the new one, which this task adds for a cd that may fail, does not hold for `command cd`.
  rows(project(), [
    ['command cd sub && echo x > .omelette/backlog.md', 2],
    ['command cd sub && rm .omelette/b*', 2],
    ['command cd sub && find . -name backlog.md -delete', 2],
    ['cd sub && echo x > .omelette/backlog.md', 0], // a real cd narrows: sub/.omelette/backlog.md is no curated file
  ], started);
});

test('DEFECT xargs in a subshell: `)` after the writer must not hide it', () => {
  rows(project(), [
    [`(echo ${B} | xargs rm)`, 2],
    [`echo ${B} | (xargs rm)`, 2],
    [`( echo ${B} | xargs -n1 rm -f )`, 2],
    [`echo ${B} | { xargs rm; }`, 2],
    ['(ls | xargs rm)', 0],
  ]);
});
