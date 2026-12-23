/**
 * omelette-fleet :: test/tester-guard-pass-t5a-r1.test.mjs
 * 1.16.0 T5 rules 1-3, second tester, after fix round 1 (the rewritten glob matcher and directory walk). Ground truth
 * for every glob row: `printf '%s\n' <pattern>` in /bin/bash 3.2.57 and zsh 5.9 (en_US.UTF-8) on a fixture holding the
 * same names, run when the row was written — the shells are not run by this file. Rows that fail are DEFECTS of the
 * code, named in their titles. test/tester-guard-pass-t5a.test.mjs and test/hooks-curated-wrappers-globs-1.16.0.test.mjs
 * hold the rows already pinned and are not repeated here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

const GIT_WRITE = ['git', 'commit'].join(' ');
const touch = (path, text = 'x\n') => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };

const env = { PATH: process.env.PATH, HOME: dirname(guardPath) };
const eventOf = (command, cwd, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

/** The guard started as a process for each event, as Claude Code starts it: the rows of one test go this way, the rest to one process. */
const started = (path, events, options) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 10000, ...options });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** The rows that did not exit as said, each named, so one run reports them all. */
function wrong(cwd, rows, answer = guardBatch) {
  const bad = [];
  const answers = answer(guardPath, rows.map(([command, , agent]) => eventOf(command, cwd, agent)), { env });
  for (const [i, [command, code]] of rows.entries()) {
    const r = answers[i];
    if (r.status !== code) bad.push(`exit ${r.status} (wanted ${code}) for ${JSON.stringify(command.length > 100 ? command.slice(0, 100) + '...' : command)}`);
  }
  return bad;
}

function project() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5a-r1-')));
  const dir = join(base, 'proj');
  mkdirSync(dir);
  for (const f of ['backlog.md', 'ledger-a.md', 'ledger-B.md', 'ledger-1.md', 'ledger-x.m', 'notes.md', 'reports/old.patch']) touch(join(dir, '.omelette', f));
  touch(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  touch(join(dir, 'docs', 'DECISIONS.md'));
  for (const f of ['src/a.js', 'sub/s.txt', 'bak/zz.md', 'x.tmp']) touch(join(dir, f));
  touch(join(dir, 'a', '.omelette', 'backlog.md'));
  return dir;
}

test('DEFECT env -S: a string of 130 000 words does not blind the guard (the splice spreads every word onto the stack and throws)', () => {
  // `[].splice(0, 0, ...130000 words)` is a RangeError in V8; the guard's catch-all then exits 0 on the whole command,
  // the git write of an omelette-coder included. Before the task `git commit -m x; env -S "..."` was refused (exit 2).
  const words = 'a '.repeat(130000);
  assert.deepEqual(wrong(project(), [
    [`${GIT_WRITE} -m x; env -S "${words}"`, 2, 'omelette-coder'],
    [`${GIT_WRITE} -m x; env --split-string="${words}"`, 2, 'omelette-coder'],
    [`env -S "rm .omelette/backlog.md ${words}"`, 2, undefined],
    [`env -S "rm .omelette/backlog.md ${words}"`, 2, 'omelette-coder'],
  ]), []);
});

test('DEFECT bracket: a bracket opening on "]" is zsh\'s "]", "-" and the next characters, not a range from "]" (rm .omelette/backlog[]-.]md)', () => {
  // zsh expands `.omelette/backlog[]-.]md` to `.omelette/backlog.md` (the `]` first is a member, `-` and `.` follow);
  // bash 3.2 reads `]-.` as a reversed range and leaves the word. Either shell's expansion is a refusal (ruling F7).
  const dir = project();
  assert.deepEqual(wrong(dir, [
    ['rm .omelette/backlog[]-.]md', 2],
    ['rm .omelette/backlog[]-.]md', 2, 'omelette-coder'],
    ['echo x > .omelette/backlog[]-.]md', 2],
    ['rm .omelette/backlog[]-.]mx', 0],
    ['rm .omelette/backlog[]-,]md', 0],
  ]), []);
});

test('fail-open hunt: a git write stays refused beside every hostile shape (unreadable directory, link loops, FIFO, socket, NUL, astral, 255-character names, a cwd that is not there)', async (t) => {
  const dir = project();
  mkdirSync(join(dir, 'locked', '.omelette'), { recursive: true });
  touch(join(dir, 'locked', '.omelette', 'backlog.md'));
  chmodSync(join(dir, 'locked'), 0o000);
  mkdirSync(join(dir, 'locked2', '.omelette'), { recursive: true });
  touch(join(dir, 'locked2', '.omelette', 'backlog.md'));
  chmodSync(join(dir, 'locked2', '.omelette'), 0o000);
  t.after(() => { chmodSync(join(dir, 'locked'), 0o755); chmodSync(join(dir, 'locked2', '.omelette'), 0o755); });
  symlinkSync('.', join(dir, 'loop'));
  symlinkSync('loopb', join(dir, 'loopa'));
  symlinkSync('loopa', join(dir, 'loopb'));
  mkdirSync(join(dir, 'ring', 'in'), { recursive: true });
  symlinkSync('..', join(dir, 'ring', 'in', 'up'));
  mkdirSync(join(dir, 'p2'));
  symlinkSync('.omelette', join(dir, 'p2', '.omelette'));
  mkdirSync(join(dir, 'p3'));
  touch(join(dir, 'p3', '.omelette'));
  const fifo = spawnSync('mkfifo', [join(dir, 'fifo'), join(dir, '.omelette', 'fifo-ledger')]);
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(join(dir, 'sock'), resolve); });
  t.after(() => server.close());
  mkdirSync(join(dir, 'n'.repeat(255)));
  touch(join(dir, 'm'.repeat(255)));
  touch(join(dir, '.omelette', `ledger-${'q'.repeat(240)}.md`));
  touch(join(dir, '😀', '.omelette', 'backlog.md'));

  const shapes = ['[', '[]', '[!]', '[[:', '[[:alpha', '[[:alpha:]', '[a-', '[!a-', '[]-]', '.omelette/[', '.omelette/*[', '.omelette/[[:', '.omelette/\u0000', '\u0000*', '.omelette/b\u0000*',
    '😀*', '.omelette/[😀-😎]*', '[😎-😀]*', '.omelette/[\ud83d]*', '[\ud83d-\ude00]*', '\ude00*', '*/.omelette/*', '**/.omelette/*', '**/**/**/.omelette/*',
    `.omelette/${'*'.repeat(255)}`, `${'n'.repeat(255)}*`, `${'*'.repeat(255)}/${'*'.repeat(255)}`, `.omelette/ledger-${'?'.repeat(240)}*`, '*q*q*q*q*q*q*q*b',
    'locked/*', 'locked/.omelette/*', 'locked2/.omelette/*', 'locked2/*/*', 'loop/*', 'loop/.omelette/*', '**/loop/.omelette/*', 'loopa/x*', 'ring/*/*/*/.omelette/*', '**/up/.omelette/*',
    'fifo/*', '.omelette/fifo*', 'sock*', '**/sock', 'p2/.omelette/*', 'p3/.omelette/*', 'p2/*/*', 'p3/*/*', '/*/*/*', '/**/.omelette/*', '../*/.omelette/*'];
  // Five shapes to a command: an exception in any one of them turns the whole command's exit 0.
  const forms = [(s) => `${GIT_WRITE} -m x; rm ${s}`, (s) => `${GIT_WRITE} -m x; rm -rf ${s}`, (s) => `${GIT_WRITE} -m x; echo x > ${s}`];
  const cwds = [dir, join(dir, 'locked2'), join(dir, 'zz-not-there', 'x'), join(dir, 'p2')];
  if (fifo.status === 0) cwds.push(join(dir, 'fifo'));
  const calls = [];
  for (const cwd of cwds) {
    for (let i = 0; i < shapes.length; i += 5) {
      for (const form of forms) calls.push({ cwd, i, command: form(shapes.slice(i, i + 5).join(' ')) });
    }
  }
  const bad = [];
  const answers = guardBatch(guardPath, calls.map(({ cwd, command }) => eventOf(command, cwd, 'omelette-coder')), { env });
  for (const [k, { cwd, i, command }] of calls.entries()) {
    const r = answers[k];
    if (r.status !== 2) bad.push(`exit ${r.status} in ${cwd.slice(dir.length) || '.'} for shapes ${i}-${i + 4}: ${JSON.stringify(command.slice(0, 90))}`);
  }
  assert.deepEqual(bad, []);
});

test('a negated range matches where either shell\'s order does: zsh by code point, bash 3.2 by collation', () => {
  // `.omelette/[!A-C]acklog.md`: zsh (code points) expands it to backlog.md, bash (en_US collation, b between A and C) leaves it.
  // `.omelette/[!B-b]acklog.md` and `[^B-b]`: bash (B-b reversed in collation, so the negation holds every name) expands it, zsh does not.
  // The guard refuses what either shell expands; a name both shells put in the range stays out of the negation.
  const dir = project();
  assert.deepEqual(wrong(dir, [
    ['rm .omelette/[!A-C]acklog.md', 2],
    ['rm .omelette/[!B-b]acklog.md', 2],
    ['rm .omelette/[^B-b]acklog.md', 2],
    ['rm .omelette/[!a-c]acklog.md', 0],
    ['rm .omelette/[^a-c]acklog.md', 0],
    ['rm .omelette/[!b]acklog.md', 0],
  ]), []);
});

/** Four trees for `**` and the dot components: a .omelette/ 3 and 4 directories down, one under a dot directory, one a sibling. */
function trees() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5a-r1-trees-')));
  touch(join(base, 'd3', 'x', 'y', 'z', '.omelette', 'backlog.md'));
  touch(join(base, 'd4', 'x', 'y', 'z', 'w', '.omelette', 'backlog.md'));
  touch(join(base, 'hid', '.h', '.omelette', 'backlog.md'));
  touch(join(base, 'p', 'a', '.omelette', 'backlog.md'));
  mkdirSync(join(base, 'p', 'b'));
  return base;
}

test('zsh\'s ** spans 0 to 3 directories and none a dot directory; bash\'s `.*` and `.?` reach ..', () => {
  // Ground truth (zsh 5.9, bash 3.2.57), from each directory: d3 `**/.omelette/backlog.md` zsh expands it, bash does not; d4 the same
  // one directory deeper (zsh expands it, the guard reads 3 directories: the ruled bound); hid `**/.omelette/backlog.md` neither shell
  // expands (a dot directory is never spanned), `.*/.omelette/backlog.md` and zsh's `**/.h/.omelette/b*` both do; from p/b `.*/a/...`
  // and `.?/a/...` reach ../a in bash only.
  const base = trees();
  assert.deepEqual(wrong(join(base, 'd3'), [['rm **/.omelette/backlog.md', 2], ['rm */*/*/.omelette/b*', 2]]), []);
  assert.deepEqual(wrong(join(base, 'd4'), [['rm */*/*/*/.omelette/b*', 2], ['rm **/.omelette/backlog.md', 0]]), []);
  assert.deepEqual(wrong(join(base, 'hid'), [['rm **/.omelette/backlog.md', 0], ['rm .*/.omelette/backlog.md', 2], ['rm **/.h/.omelette/b*', 2]]), []);
  assert.deepEqual(wrong(join(base, 'p', 'b'), [['rm .*/a/.omelette/backlog.md', 2], ['rm .?/a/.omelette/backlog.md', 2], ['rm ../a/.omelette/b*', 2], ['rm ./a/.omelette/b*', 0], ['rm a/.omelette/b*', 0]]), []);
});

test('RULED: a glob component that matches a link goes on through literal steps alone, never through a glob (a linked project is the known residual)', () => {
  // Ruling (i): "never through a link". `ln*/.omelette/b*` expands, in both shells, through the link `lnk` to target/.omelette/backlog.md;
  // the guard reads no directory through a link a glob matched, so it passes; `lnk/.omelette/b*` (the link a literal component) is read.
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5a-r1-link-')));
  touch(join(base, 'target', '.omelette', 'backlog.md'));
  mkdirSync(join(base, 'lk'));
  symlinkSync(join(base, 'target'), join(base, 'lk', 'lnk'));
  assert.deepEqual(wrong(join(base, 'lk'), [['rm lnk/.omelette/b*', 2], ['rm ln*/.omelette/backlog.md', 2], ['rm ln*/.omelette/b*', 0], ['rm l*/*/b*', 0]], started), []);
});
