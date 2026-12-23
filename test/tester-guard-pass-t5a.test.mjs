/**
 * omelette-fleet :: test/tester-guard-pass-t5a.test.mjs
 * 1.16.0 T5 rules 1-3 (wrappers, globs in a writer's operand, `rm -r` of a directory holding a curated file), probed
 * against what the shells and the wrappers really do (ground truth: `echo` expansion in bash and zsh, `echo RAN`
 * analogs of timeout, stdbuf and env on the machine). Rows that fail are DEFECTS of the code, each named in its title;
 * test/hooks-curated-wrappers-globs-1.16.0.test.mjs holds the implementer's rows and is not repeated here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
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

const touch = (path, text = 'x\n') => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };

/** A project: every curated file, a register redirect, sibling projects under l1..l4, a bak/ holding curated names. */
function project() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5a-t-')));
  const dir = join(base, 'proj');
  mkdirSync(dir);
  for (const f of ['backlog.md', 'ledger-a.md', 'ledger-b.md', 'notes.md', '.hidden', 'reports/old.patch']) touch(join(dir, '.omelette', f));
  touch(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  touch(join(dir, 'docs', 'DECISIONS.md'));
  for (const f of ['src/a.js', 'sub/s.txt', 'bak/backlog.md', 'bak/zz.md', 'out/.keep', 'dist/x']) touch(join(dir, f));
  touch(join(dir, 'l1', '.omelette', 'backlog.md'));
  touch(join(dir, 'l2', 'a', '.omelette', 'backlog.md'));
  touch(join(dir, 'l3', 'a', 'b', '.omelette', 'backlog.md'));
  touch(join(dir, 'l4', 'a', 'b', 'c', '.omelette', 'backlog.md'));
  touch(join(dir, 'dir with space', '.omelette', 'backlog.md'));
  return dir;
}

const env = { PATH: process.env.PATH, HOME: dirname(guardPath) };
const eventOf = (command, cwd, agent) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

/** The guard started as a process for each event, as Claude Code starts it: the rows of one test go this way, the rest to one process. */
const started = (path, events, options) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 30000, ...options });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** Every row [command, exit] from `cwd`; the answer is the list of rows that did not exit as said, so the report names them all. */
function wrong(cwd, rows, answer = guardBatch) {
  const bad = [];
  const answers = answer(guardPath, rows.map(([command, , agent]) => eventOf(command, cwd, agent)), { cwd, env });
  for (const [i, [command, code]] of rows.entries()) {
    const r = { code: answers[i].status, err: answers[i].stderr.trim() };
    if (r.code !== code) bad.push(`exit ${r.code} (wanted ${code}) for ${JSON.stringify(command.length > 120 ? command.slice(0, 120) + '...' : command)}${r.err ? ': ' + r.err.slice(0, 90) : ''}`);
  }
  return bad;
}

const B = '.omelette/backlog.md';

test('wrappers: every form timeout, stdbuf, sudo and env accept (checked by running echo behind each) reaches the writer', () => {
  const writers = [`rm ${B}`, `truncate -s 0 ${B}`, `cp x ${B}`, `mv x ${B}`, `tee ${B}`, `sed -i s/a/b/ ${B}`];
  const prefixes = [
    'timeout 0.5m', 'timeout -k1 5', 'timeout -sKILL 5', 'timeout --kill-after 1 5', 'timeout --signal KILL 5', 'timeout --preserve-status 5',
    'timeout -fp -k1 -s9 5', 'timeout -- 5', 'timeout -v 1h', 'stdbuf -i0', 'stdbuf -oL -eL', 'stdbuf -i0 -o0 -e0', 'stdbuf -e L', 'stdbuf --',
    'sudo -u x -h host', 'sudo -hhost', 'sudo --host=h', 'sudo --host h', 'sudo -nh host', 'sudo -E -u x',
    'timeout 5 sudo -h h', 'timeout 5 timeout 5', 'nohup timeout 5', 'timeout 5 env A=1', 'env A=1 timeout 5', 'timeout 5 stdbuf -o0 timeout 6 stdbuf -e0',
    'sudo timeout 5 stdbuf -o0', 'nice timeout 5 stdbuf -oL', 'time timeout 5',
  ];
  const rows = prefixes.map((p, i) => [`${p} ${writers[i % writers.length]}`, 2]);
  for (const w of writers) rows.push([`timeout -k 1 -s KILL 5 stdbuf -o0 ${w}`, 2], [`env -iS "${w}"`, 2], [`env -S "A=1 ${w}"`, 2], [`timeout 5 env -S "nice ${w}"`, 2]);
  rows.push([`env -u X -S "rm ${B}"`, 2], [`env -i -S "rm ${B}"`, 2], [`sudo env -S "rm ${B}"`, 2], [`env -S "timeout 5 rm ${B}"`, 2], [`env -S env -S "rm ${B}"`, 2]);
  rows.push([`timeout 5 sh -c 'echo x >> ${B}'`, 0], [`timeout 5 tee -a ${B}`, 0], [`stdbuf -o0 tee -a ${B}`, 0], [`env -S "tee -a ${B}"`, 0], ['timeout 5', 0], ['env -S ""', 0],
    [`env -uS ${B}`, 0], [`timeout -k 1 5 echo rm ${B}`, 0], [`timeout 5 cp ${B} out/x`, 0], [`timeout 5 mv ${B} /tmp/zz-t5a-never-moved`, 0]);
  assert.deepEqual(wrong(project(), rows), []);
});

test('DEFECT env -S: its string is split at every blank env splits at (\\f \\v \\n \\r, and the `\\_` escape), not at space and tab alone', () => {
  // env, run as env -S "echo\vRAN" (a real run of that analog prints RAN), takes the control characters as separators.
  const rows = [
    [`env -S "rm\f${B}"`, 2],
    [`env -S "rm\v${B}"`, 2],
    [`env -S "rm\n${B}"`, 2],
    [`env -S "rm\r${B}"`, 2],
    [`env -S 'rm\\_${B}'`, 2],
    [`env -S "tee\f${B}"`, 2],
  ];
  assert.deepEqual(wrong(project(), rows), []);
});

test("DEFECT env -S: a quoted word of its string holding a blank is one word (env's own quoting), not split", () => {
  // env -S "echo 'a b'" prints `a b`: one argument. The guard cuts it at the blank, so the path of a directory named with a space is lost.
  const rows = [
    [`env -S "rm 'dir with space/${B}'"`, 2],
    [`env -S 'rm "dir with space/${B}"'`, 2],
    [`env -S "tee 'dir with space/${B}'"`, 2],
    [`env -S "rm -r 'dir with space'"`, 2],
    [`rm "dir with space/${B}"`, 2],
  ];
  assert.deepEqual(wrong(project(), rows), []);
});

test("DEFECT timeout: an unambiguous abbreviation of a long option that takes a value (`--kill 1`, `--sig KILL`) is that option, as getopt_long reads it", () => {
  // `timeout --kill 1 5 echo RAN` and `timeout --sig KILL 5 echo RAN` run echo on this machine's timeout (and on GNU's).
  const rows = [[`timeout --kill 1 5 rm ${B}`, 2], [`timeout --sig KILL 5 rm ${B}`, 2], [`timeout --signal KILL --kill-after 1 5 rm ${B}`, 2]];
  assert.deepEqual(wrong(project(), rows), []);
});

test('globs: ranges, negation, and the names a pattern leaves alone', () => {
  const rows = [
    ['rm .omelette/[a-c]*', 2], ['rm .omelette/[!l]*', 2], ['rm .omelette/[^d]*', 2], ['rm .omelette/ledger-[!a].md', 2], ['rm .omelette/?acklog.md', 2], ['rm .omelette/backlog.m[d]', 2],
    ['rm .omelette/*.md', 2], ['rm .omelette/ledger-?.md', 2], ['rm docs/D*', 2], ['rm docs/[Dd]ECISIONS.md', 2], ['tee .omelette/b* < /dev/null', 2], ['truncate -s 0 .omelette/[bd]*', 2],
    ['sed -i s/a/b/ .omelette/led*', 2], ['cp x .omelette/b*', 2], ['mv x docs/D*', 2], ['rm sub/../.omelette/b*', 2], ['rm ./.omelette/b*', 2], ['cd .omelette && rm [bl]*', 2],
    ['rm l1/.omelette/b*', 2], ['rm .omelette/[!bdl]*', 0], ['rm .omelette/[^bdl]*', 0], ['rm .omelette/.*', 0], ['rm .omelette/[.]*', 0], ['rm *omelette/b*', 0], ['rm ?omelette/b*', 0],
    ['rm .omelette/*.tmp', 0], ['rm .omelette/n*', 0], ['rm docs/o*', 0], ['rm src/*', 0], ['rm .omelette/reports/*', 0], ['rm .omelette/b\\*', 0], ["rm .omelette/b'*'", 0], ['rm ".omelette/b*"', 0],
    ['tee -a .omelette/b*', 0], ['cp .omelette/b* out/', 0], ['mv .omelette/* out/', 0], ['ls .omelette/*', 0], ['cat .omelette/b* | wc -l', 0],
  ];
  assert.deepEqual(wrong(project(), rows), []);
});

test('DEFECT globs: a bracket expression no regular expression can hold (`[z-a]`, a reversed range) leaves the rest of the command read', () => {
  // The guard swallows a throw and exits 0: one such word lets a guarded role's git write and a write of a curated file through.
  const coder = 'omelette-coder';
  const rows = [['git commit -m x', 2, coder]];
  for (const p of ['[z-a]', '[9-0]*', '.omelette/[b-a]*', '[a--]*', '[!z-a]*']) {
    rows.push([`git commit -m x; rm ${p}`, 2, coder], [`rm ${p} ${B}`, 2], [`rm ${B} ${p}`, 2], [`rm -r ${p} .omelette`, 2], [`cd "$d" && rm ${p}; rm ${B}`, 2]);
  }
  rows.push(['rm [z-a]', 0], ['rm .omelette/[z-a]*', 0], ['git status; rm [z-a]', 0, coder]);
  assert.deepEqual(wrong(project(), rows), []);
});

test('DEFECT globs: a pattern that matches no curated file that is there refuses nothing, a ledger-named one included', () => {
  // `rm .omelette/ledger-[c-z].md`: ledger-a.md and ledger-b.md are the only ledgers; no shell matches either of them.
  const rows = [['rm .omelette/ledger-[c-z].md', 0], ['rm .omelette/ledger-[x].md', 0], ['rm .omelette/ledger-[!ab].md', 0], ['rm .omelette/ledger-[ab]x.md', 0], ['rm .omelette/ledger-?x.md', 0]];
  assert.deepEqual(wrong(project(), rows), []);
});

test('DEFECT globs: a glob in a directory component reaches the other .omelette/ directories the shell expands it to', () => {
  // l1/.omelette/backlog.md and the others are curated by location (T4): `*/.omelette/backlog.md` expands to l1's.
  const dir = project();
  const rows = [
    ['rm */.omelette/backlog.md', 2], ['rm l?/.omelette/b*', 2], ['rm l*/.omelette/*', 2], ['rm l1/.ome*/backlog.md', 2], ['rm l[12]/.omelette/*', 2], ['rm */*/.omelette/backlog.md', 2],
    ['rm dir*/.omelette/b*', 2], ['rm l1/.omelette/b*', 2], ['rm l*/x/.omelette/b*', 0], ['rm l1/*/backlog.md', 0],
  ];
  assert.deepEqual(wrong(dir, rows), []);
  assert.deepEqual(wrong(join(dir, 'sub'), [['rm ../*/.omelette/b*', 2], ['rm ../l*/.omelette/*', 2]]), []);
});

test('DEFECT cp/mv: a glob SOURCE moved into .omelette/ writes the curated names it expands to', () => {
  // bak/ holds backlog.md: `cp bak/* .omelette/` overwrites .omelette/backlog.md, as `cp bak/backlog.md .omelette/` does.
  const rows = [
    ['cp bak/backlog.md .omelette/', 2], ['cp bak/* .omelette/', 2], ['cp bak/b* .omelette/', 2], ['mv bak/*.md .omelette', 2], ['cp -t .omelette bak/*', 2], ['mv -t .omelette/ bak/b*', 2],
    ['cp bak/z* .omelette/', 0], ['cp bak/* .omelette/reports/', 0], ['cp bak/* out/', 0], ['cp src/*.js out/', 0], ['mv bak/z* .omelette/', 0],
  ];
  assert.deepEqual(wrong(project(), rows), []);
});

test('DEFECT globs: a bracket expression is read as the shell reads it — a POSIX class, a negation opening with `]`', () => {
  // The shells match each of these against backlog.md (bash and zsh, echo expansion in the fixture).
  const rows = [['rm .omelette/[[:lower:]]*', 2], ['rm .omelette/[[:alpha:]]acklog.md', 2], ['rm .omelette/[![:digit:]]*', 2], ['rm .omelette/[!]x]*', 2], ['rm .omelette/[^]x]acklog.md', 2], ['rm .omelette/[[:digit:]]*', 0]];
  assert.deepEqual(wrong(project(), rows), []);
});

test('globs: only curated files that are there are matched — the two fixed names included', () => {
  const dir = project();
  const bare = join(dir, 'bare');
  for (const f of ['ledger-z.md', 'notes.md']) touch(join(bare, '.omelette', f));
  assert.deepEqual(wrong(bare, [['rm .omelette/b*', 0], ['rm .omelette/d*', 0], ['rm .omelette/*', 2], ['rm .omelette/l*', 2], ['rm .omelette/n*', 0], ['rm -rf .omelette', 2], ['rm -rf .', 2]]), []);
  assert.deepEqual(wrong(dir, [['rm .omelette/d*', 2], ['rm -rf .omel', 0]]), []);
});

test('rm -r: the scan reaches a .omelette/ three directories below the operand, and the 1000th directory it reads', () => {
  const dir = project();
  const wide = join(dir, 'wide');
  for (let i = 0; i < 1000; i++) mkdirSync(join(wide, 'd' + String(i).padStart(4, '0')), { recursive: true });
  touch(join(wide, 'd0999', '.omelette', 'backlog.md'));
  const rows = [['rm -rf l1', 2], ['rm -rf l2', 2], ['rm -rf l3', 2], ['rm -rf l4', 2], ['rm -rf l4/a/b/c', 2], ['rm -Rf l4', 2], ['rm -rv l3', 2], ['rm -r -f l2', 2], ['rm -rf wide', 2],
    ['rm -rf doc', 0], ['rm -rf .omel', 0], ['rm -rf d', 0], ['rm -rf wide/d0001', 0], ['rm -rf sub', 0], ['rm -rf out dist', 0], ['rm -rf out dist docs', 2], ['rm -rf docs/', 2], ['rm -fr -- docs', 2], ['rm -rf l4 -- sub', 2],
    ['rm l4', 0], ['rm -f l1', 0], ['rm docs', 0], ['rmdir l1', 0], ['mv l1 /tmp/zz-t5a-never-moved', 0], ['mv .omelette /tmp/zz-t5a-never-moved', 0], ['cp -r .omelette /tmp/zz-t5a-never-copied', 0]];
  assert.deepEqual(wrong(dir, rows), []);
  assert.deepEqual(wrong(join(dir, 'sub'), [['rm -rf ..', 2], ['rm -rf ../..', 2], ['rm -rf ../.omelette', 2], ['rm -rf .', 0]]), []);
  assert.deepEqual(wrong(join(dir, '.omelette', 'reports'), [['rm -rf ..', 2], ['rm -rf .', 0], ['rm -rf *', 0]]), []);
});

test('DEFECT rm -r: a symbolic link operand is removed alone (a link is never followed), so a link to a project passes', () => {
  const dir = project();
  symlinkSync(dir, join(dir, 'lnk'));
  assert.deepEqual(wrong(dir, [['rm -rf lnk', 0], ['rm -r out lnk', 0]], started), []);
});

test('DEFECT cost: 200 `rm -r` operands naming one big tree answer inside 2 s, as one operand does', () => {
  const dir = project();
  for (let i = 0; i < 1500; i++) mkdirSync(join(dir, 'big', 'd' + String(i).padStart(4, '0'), 'x'), { recursive: true });
  const many = [`rm -r ${'big '.repeat(200)}`, 'rm -rf big; '.repeat(200)];
  const [one, ...answers] = guardBatch(guardPath, ['rm -r big', ...many].map((command) => eventOf(command, dir)), { cwd: dir, env });
  assert.equal(one.status, 0, one.stderr);
  for (const [i, r] of answers.entries()) {
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.cpuMs < 2000, `${r.cpuMs} ms of CPU for ${many[i].length} characters; one operand took ${one.cpuMs} ms`);
  }
});

test('cost: a hundred-kilobyte glob word, forty wildcards in every spelling and a deep pattern answer at once and never exit 1', () => {
  const dir = project();
  const rows = [
    [`rm .omelette/${'*a'.repeat(40)}`, 0], [`rm .omelette/${'*e'.repeat(40)}x`, 0], [`rm .omelette/${'[a-z]*'.repeat(40)}x`, 0], [`rm .omelette/${'?*'.repeat(40)}x`, 0], [`rm ${'*/'.repeat(40)}backlog.md`, 0],
    [`rm ${'*'.repeat(100000)}`, 0], [`rm .omelette/${'*a'.repeat(50000)}`, 0], [`rm ${'[a]'.repeat(30000)}`, 0], [`rm ${'['.repeat(100000)}`, 0], [`rm -r ${'a/'.repeat(30000)}`, 0],
    [`rm -r ${'../'.repeat(30000)}`, 2], [`rm ${'.omelette/b* '.repeat(2000)}`, 2],
  ];
  for (const [i, r] of guardBatch(guardPath, rows.map(([command]) => eventOf(command, dir)), { cwd: dir, env }).entries()) {
    const [command, code] = rows[i];
    assert.equal(r.status, code, `${command.slice(0, 60)}...: ${r.stderr}`);
    assert.ok(r.cpuMs < 2000, `${command.slice(0, 60)}...: ${r.cpuMs} ms of CPU for ${command.length} characters`);
  }
});
