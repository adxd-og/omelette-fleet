/**
 * omelette-fleet :: test/hooks-curated-wrappers-globs-1.16.0.test.mjs
 * 1.16.0 T5 rules 1–3 (spec .omelette/specs/2026-12-13-guard-pass-design.md): `timeout`, `stdbuf`, `sudo -h` and
 * `env -S` run the writer behind them; a writer's operand holding an unquoted glob names the curated files it
 * matches; `rm -r` of a directory holding a curated file is refused, naming the first. Each refusal beside a control.
 * The events of a test share one process (fixtures/guard-batch.mjs), and a cost is the CPU time of its event there;
 * one test starts a guard for each of its events (`started`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const BASH_CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/** Every curated file (register → docs/DECISIONS.md), reports/, src/, sub/, a project two levels down, an empty .omelette. */
function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5a-')));
  for (const d of ['.omelette/reports', 'docs', 'src', 'sub', 'nested/a/.omelette', 'empty/.omelette/reports']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  writeFileSync(join(dir, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(dir, '.omelette', 'reports', 'old.patch'), 'x\n');
  writeFileSync(join(dir, 'docs', 'DECISIONS.md'), '# decisions\n');
  writeFileSync(join(dir, 'nested', 'a', '.omelette', 'backlog.md'), '# nested backlog\n');
  return dir;
}

const eventOf = (cwd, command, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

/** The guard started as a process for each event, as Claude Code starts it: the rows of one test go this way, the rest to one process. */
const started = (path, events, { cwd }) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000 });
  assert.equal(r.signal, null, `the guard hung on ${event.tool_input.command}`);
  return r;
});

/** Each row as the main thread and as omelette-coder: [command, exit, the file the refusal names]. */
function rows(cwd, list, answer = guardBatch) {
  for (const agent of [undefined, 'omelette-coder']) {
    const answers = answer(guardPath, list.map(([command]) => eventOf(cwd, command, agent)), { cwd });
    for (const [i, [command, code, file]] of list.entries()) {
      const r = answers[i];
      assert.equal(r.status, code, `${JSON.stringify(command)} (${agent || 'main thread'}) should exit ${code}: ${r.stderr}`);
      assert.equal(r.stderr.trim(), code === 2 ? BASH_CURATED(file) : '', JSON.stringify(command));
    }
  }
}

const B = '.omelette/backlog.md';

test('wrappers: timeout, stdbuf, sudo -h and env -S run the writer behind them', () => {
  rows(project(), [
    [`timeout 5 rm ${B}`, 2, B],
    [`timeout -k 1 -s KILL 5 rm ${B}`, 2, B],
    [`timeout --signal=KILL 5 tee ${B}`, 2, B],
    [`timeout --foreground 5s truncate -s 0 ${B}`, 2, B],
    [`stdbuf -o0 rm ${B}`, 2, B],
    [`stdbuf -o 0 -e L tee ${B}`, 2, B],
    [`stdbuf --output=L rm ${B}`, 2, B],
    [`sudo -h host rm ${B}`, 2, B],
    [`env -S "rm ${B}"`, 2, B],
    [`env --split-string="rm ${B}"`, 2, B],
    [`env -S 'rm' ${B}`, 2, B],
    [`env -S"tee ${B}"`, 2, B],
    [`nice timeout 5 stdbuf -oL rm ${B}`, 2, B],
    ['timeout 5 npm test', 0],
    [`timeout 5 cat ${B}`, 0],
    [`stdbuf -oL tail ${B}`, 0],
    [`env -S "echo x" >> ${B}`, 0],
    [`env -S "cat ${B}"`, 0],
    ['sudo -h', 0],
  ]);
});

test('wrappers behind xargs: the command xargs runs is read as any command is — wrappers, their options and values, escapes off', () => {
  // Run (bash 3.2 and zsh 5.9; sudo not run): each removes what echo feeds it.
  rows(project(), [
    ['echo .omelette | xargs stdbuf -o0 rm -rf', 2, B],
    [`echo ${B} | xargs timeout -k 1 5 rm`, 2, B],
    [`echo ${B} | xargs sudo -u x rm`, 2, B],
    [`echo ${B} | xargs nice -5 rm`, 2, B],
    [`echo ${B} | xargs env -i rm`, 2, B],
    [`echo ${B} | xargs r\\m`, 2, B],
    ['echo .omelette | xargs stdbuf -o0 rm -f', 0],
    [`echo ${B} | xargs timeout -k 1 5 cat`, 0],
  ]);
});

test('a wrapper written with its path is that wrapper (run, bash 3.2 and zsh 5.9: each removes the backlog)', () => {
  rows(project(), [
    [`/usr/bin/env rm ${B}`, 2, B],
    [`/usr/bin/nice rm ${B}`, 2, B],
    [`/usr/bin/env -i rm ${B}`, 2, B],
    [`/usr/bin/env cat ${B}`, 0],
  ], started);
});

test('a program name in another case is that program on a case-insensitive volume (run, macOS: each removes or rewrites the backlog)', () => {
  rows(project(), [
    [`RM ${B}`, 2, B],
    [`echo x | TEE ${B}`, 2, B],
    [`ENV rm ${B}`, 2, B],
    [`/BIN/RM ${B}`, 2, B],
    [`echo ${B} | XARGS rm`, 2, B],
    [`CAT ${B}`, 0],
    [`echo x | TEE -a ${B}`, 0],
  ]);
});

test('globs: a writer\'s operand holding an unquoted glob names the curated files it matches', () => {
  rows(project(), [
    ['rm .omelette/*', 2, B],
    ['rm .omelette/ledger-x.m?', 2, '.omelette/ledger-x.md'],
    ['rm -f .omelette/[bd]*', 2, B],
    ['rm .ome*/backlog.md', 2, B],
    ['rm docs/*', 2, 'docs/DECISIONS.md'],
    ['mv x .omelette/back*', 2, B],
    ['cd .omelette && rm *', 2, 'backlog.md'],
    ['rm .omelette/reports/*', 0],
    ['rm .omelette/reports/*.patch', 0],
    ["rm '.omelette/*'", 0],
    ['rm ".omelette/"*.tmp', 0],
    ['rm .omelette/notes*', 0],
    ['rm src/*', 0],
    ['cd .omelette/reports && rm *', 0],
  ]);
});

test('rm -r: a directory holding a curated file — .omelette itself, an ancestor of it — is refused, naming the first', () => {
  const dir = project();
  rows(dir, [
    ['rm -r .omelette', 2, B],
    ['rm -rf .omelette/', 2, B],
    ['rm --recursive .omelette', 2, B],
    ['rm -R .', 2, B],
    ['rm -fr nested', 2, 'nested/a/.omelette/backlog.md'],
    ['rm -rf docs', 2, 'docs/DECISIONS.md'],
    ['mv .omelette /tmp/omelette-t5a-moved', 0],
    ['rm -r .omelette/reports', 0],
    ['rm .omelette', 0],
    ['rm -rf src', 0],
    ['rm -rf empty/.omelette', 0],
  ]);
  rows(join(dir, 'sub'), [['rm -rf ..', 2, B]]);
});

test('a run of wildcards is one quantifier: forty stars cost what one costs (one regex atom per star backtracked for seconds)', () => {
  rows(project(), [
    [`rm .omelette/${'*'.repeat(40)}x`, 0],
    [`rm .omelette/${'*?'.repeat(20)}x`, 0],
    [`rm .omelette/${'*'.repeat(40)}`, 2, B],
  ]);
});

test('after a cd the guard cannot follow, a glob\'s last component is matched against the names of the curated files that are there', () => {
  rows(project(), [
    ['cd "$d" && rm ledger-*', 2, 'ledger-x.md'],
    ['cd "$d" && rm *.tmp', 0],
  ]);
});

test('rm -r of a glob: each name it expands to is read as a directory operand; a link it names is removed alone', () => {
  const dir = project();
  mkdirSync(join(dir, 'kid', '.omelette'), { recursive: true });
  writeFileSync(join(dir, 'kid', '.omelette', 'ledger-k.md'), '# kid\n');
  symlinkSync(join(dir, 'nested'), join(dir, 'lnk'));
  rows(dir, [
    ['rm -rf .o*', 2, B],
    ['rm -rf .*', 2, B],
    ['rm -rf */.omelette', 2, 'kid/.omelette/ledger-k.md'],
    ['rm -rf *', 2, 'docs/DECISIONS.md'],
    ['rm -rf k?d', 2, 'kid/.omelette/ledger-k.md'],
    ['rm -rf lnk/', 2, 'lnk/a/.omelette/backlog.md'],
    ['rm -rf ln*/', 2, 'lnk/a/.omelette/backlog.md'],
    ['rm -rf lnk', 0],
    ['rm -rf ln*', 0],
    ['rm -rf s*', 0],
    ['rm -rf e*', 0],
  ]);
});

test('after a cd the guard cannot follow, rm -r of a word whose last component is .omelette, or a glob naming it, is refused', () => {
  rows(project(), [
    ['cd "$d" && rm -rf .omelette', 2, '.omelette'],
    ['cd "$d" && rm -r x/.omelette/', 2, '.omelette'],
    ['cd "$d" && rm -rf .ome*', 2, '.ome*'],
    ['cd "$d" && rm -rf .omelette/reports', 0],
    ['cd "$d" && rm .omelette', 0],
    ['cd "$d" && rm -rf src', 0],
  ]);
});

test('a glob is read as the shells expand it: zsh\'s **, bash 3.2\'s collated ranges and its `.?` matching `..`, globs in a redirection target', () => {
  const dir = project();
  rows(dir, [
    ['rm **/.omelette/backlog.md', 2, B],
    ['rm **/a/.omelette/backlog.md', 2, 'nested/a/.omelette/backlog.md'],
    ['rm **/.omelette/notes.md', 0],
    ['rm .omelette/[A-C]acklog.md', 2, B],
    ['rm .omelette/[C-Z]acklog.md', 0],
    ['echo x > .omelette/ledger-*.md', 2, '.omelette/ledger-x.md'],
    ['echo x > .omelette/ledger-[a-c].md', 0],
    ['echo x > ".omelette/b*"', 0],
    ['echo x >> .omelette/b*', 0],
  ]);
  rows(join(dir, 'sub'), [['rm .?/.omelette/backlog.md', 2, B], ['rm .[!.]/.omelette/backlog.md', 0]]);
});

// Run 2026-12-14 (printf '%s\n' <pattern> in /bin/bash 3.2.57 and zsh 5.9 on these names): bash 3.2 reads a collating
// symbol at either end of a range (`[]-[.a.]]` is `]` to `a`, `[a-[.z.]]` and `[[.a.]-z]` are `a` to `z`) and zsh
// leaves each word; zsh alone reads `[[.a.]` as `[`, `.` and `a` and expands `b[[.a.]cklog.md`; both read an escaped or
// quoted `]` as a member and an escaped `-` as itself. `[=a=]` starts no range in bash (`[[=a=]-z]` holds `a`, `-`, `z`).
test('a bracket\'s range may end or start at a collating symbol, and an escaped or quoted character is a member, as the shells read them', () => {
  rows(project(), [
    ['rm .omelette/b[]-[.a.]]cklog.md', 2, B],
    ['rm .omelette/b[a-[.z.]]cklog.md', 2, B],
    ['rm .omelette/ledger-[a-[.z.]].md', 2, '.omelette/ledger-x.md'],
    ['rm .omelette/dec[[.a.]-z]sions.md', 2, '.omelette/decisions.md'],
    ['rm .omelette/b[a\\]]cklog.md', 2, B],
    ["rm .omelette/b[a']']cklog.md", 2, B],
    ['rm .omelette/b[[.a.]cklog.md', 2, B],
    ['rm .omelette/dec[a\\-z]sions.?d', 0],
    ['rm .omelette/dec[[=a=]-z]sions.md', 0],
    ['rm .omelette/b[a-[=z=]]cklog.md', 0],
  ]);
});

test('a glob word in 20 000 spellings (its `?`s quoted or not) is read once per spelling, never once per spelling per time it is written', () => {
  const spelling = (n) => `.omelette/b${Array.from({ length: 15 }, (_, bit) => ((n >> bit) & 1 ? "'?'" : '?')).join('')}*`;
  rows(project(), [[`rm ${Array.from({ length: 20000 }, (_, n) => spelling(n)).join(' ')} ${B}`, 2, B]]);
});

// Run 2026-12-14: a quoted `-` outside a bracket is the character a bare one is, so the 65 536 spellings below compile
// to one pattern and are walked once — 0.7 s here; walked once each, 27 s, or refused once each walk is counted.
test('cost: a glob word in 65 536 spellings that compile to one pattern is walked once — over 20 000 names it passes in seconds', () => {
  const dir = project();
  mkdirSync(join(dir, 'big'));
  for (let i = 0; i < 20000; i++) writeFileSync(join(dir, 'big', `f${i}.txt`), 'x');
  const spelling = (n) => `big/f${Array.from({ length: 16 }, (_, bit) => ((n >> bit) & 1 ? "'-'" : '-') + bit.toString(16)).join('')}*`;
  const command = `rm ${Array.from({ length: 1 << 16 }, (_, n) => spelling(n)).join(' ')}`;
  const [r] = guardBatch(guardPath, [eventOf(dir, command)], { cwd: dir });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.cpuMs < 6000, `${r.cpuMs} ms of CPU`);
});

test('rm reads a prefix of --recursive as it (GNU rm); env -S expands no glob in its string', () => {
  rows(project(), [
    ['rm --recur .omelette', 2, B],
    ['rm --rec docs', 2, 'docs/DECISIONS.md'],
    ['rm --force .omelette', 0],
    ['env -S "rm .omelette/*"', 0],
    [`env -S "rm .omelette/b*" ${B}`, 2, B],
  ]);
});
