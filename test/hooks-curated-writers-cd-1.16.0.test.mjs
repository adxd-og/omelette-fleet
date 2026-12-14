/**
 * omelette-fleet :: test/hooks-curated-writers-cd-1.16.0.test.mjs
 * 1.16.0 T5 rules 4–6 (spec .omelette/specs/2026-12-13-guard-pass-design.md): dd, ln -f, rsync, install and find
 * write; xargs running a writer is refused when its pipeline names a curated file; after a `cd` the shell may be in
 * the new directory or the old one — at most sixteen kept — and `cd x &&` leaves only the new one for its and-list.
 * Where the directory is unknown, a write, a glob or a find that may reach a curated file is refused whatever is there;
 * a walk is read once per event, and a command of many distinct walks is refused unread (the session's rulings on T5b).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const BASH_CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

function project(dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-')))) {
  for (const d of ['.omelette/reports', 'docs', 'src', 'sub']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, '.omelette', 'decisions.md'), 'register: docs/DECISIONS.md\n');
  writeFileSync(join(dir, '.omelette', 'ledger-x.md'), '# ledger x\n');
  writeFileSync(join(dir, 'docs', 'DECISIONS.md'), '# decisions\n');
  return dir;
}

function rows(cwd, list) {
  for (const agent of [undefined, 'omelette-coder']) {
    for (const [command, code, file] of list) {
      const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
      const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 30000 });
      assert.equal(r.signal, null, `the guard hung on ${command}`);
      assert.equal(r.status, code, `${JSON.stringify(command)} (${agent || 'main thread'}) should exit ${code}: ${r.stderr}`);
      assert.equal((r.stderr || '').trim(), code === 2 ? BASH_CURATED(file) : '', JSON.stringify(command));
    }
  }
}

const B = '.omelette/backlog.md';
const L = '.omelette/ledger-x.md';
const away = (n) => Array.from({ length: n }, (_, k) => `cd /nonexistent-omelette-t5b-${k}; `).join('');

test('new writers: dd of=, ln -f, rsync and install write their destination', () => {
  rows(project(), [
    [`dd if=/dev/null of=${B}`, 2, B],
    [`ln -sf /dev/null ${B}`, 2, B],
    [`ln -sF /dev/null ${B}`, 2, B], // macOS ln: -F implies -f (run)
    ['ln -fs /x/backlog.md .omelette', 2, B],
    ['ln -f -t .omelette /x/ledger-x.md', 2, L],
    [`rsync /dev/null ${B}`, 2, B],
    ['rsync -a /tmp/backlog.md .omelette/', 2, B],
    [`install /dev/null ${B}`, 2, B],
    [`install -m 644 notes.md ${B}`, 2, B],
    [`dd if=${B} of=/tmp/omelette-t5b-copy`, 0],
    ['dd if=/dev/zero of=src/x bs=1 count=1', 0],
    [`ln -s /dev/null ${B}`, 0],
    ['ln -sf /dev/null .omelette', 0],
    [`ln -sf ${B} src/link`, 0],
    ['rsync -a .omelette/ /tmp/omelette-t5b-backup/', 0],
    ['install -d .omelette/x', 0],
    [`install ${B} /tmp/omelette-t5b-b`, 0],
    // git's --output (run on 2.38.1: each writes its file, relative to -C's directory).
    [`git log --output=${B}`, 2, B],
    ['git -C .omelette log --output=backlog.md', 2, B],
    [`git diff --output ${L} HEAD`, 2, L],
    ['git log --oneline > out.txt', 0],
    [`git log -- ${B}`, 0],
  ]);
});

test('rsync: a delete option removes under its destination as rm -r does; --remove-source-files removes its sources', () => {
  // The session's ruling on T5b, round 1. A prefix is the option rsync reads it as (run: --delete-a deletes, --rem
  // removes the sources; --dele is ambiguous and rsync refuses it).
  rows(project(), [
    ['rsync -a --delete out/ .omelette/', 2, B],
    ['rsync -r --delete src/ .', 2, B],
    ['rsync -a --del src/ .omelette', 2, B],
    ['rsync -a --delete-a src/ .omelette', 2, B],
    [`rsync -a --remove-source-files ${B} out/`, 2, B],
    [`rsync -a --rem ${L} out/`, 2, L],
    ['rsync -a --delete src/ out/', 0],
    ['rsync -a src/ .', 0],
    ['rsync -a --dele src/ .omelette', 0],
    ['rsync -a --remove-source-files src/x out/', 0],
    // An option that takes a value takes it after the operands too (run, macOS rsync: each writes the backlog).
    ['rsync -a sub/backlog.md .omelette/ -e ssh', 2, B],
    [`rsync sub/backlog.md ${B} --log-file l`, 2, B],
    [`rsync sub/backlog.md ${B} --exclude x`, 2, B],
    ['rsync -a sub/ out/ -e ssh', 0],
  ]);
});

test('find: -delete, or -exec running a writer, from a .omelette/ or with a pattern that names a curated file', () => {
  rows(project(), [
    ["find .omelette -name 'backlog.md' -delete", 2, B],
    ['find .omelette -delete', 2, B],
    ['find . -name backlog.md -delete', 2, B],
    ["find . -name 'ledger-*.md' -exec rm {} +", 2, L],
    ['find . -iname BACKLOG.MD -delete', 2, B],
    ["find . -path '*/.omelette/*' -delete", 2, B],
    ["find .omelette -name '*.md' -exec rm -f {} \\;", 2, B],
    ["find . -name '*.tmp' -delete", 0],
    ['find .omelette -name backlog.md', 0],
    ['find .omelette -name backlog.md -exec cat {} \\;', 0],
    ['find .omelette/reports -delete', 0],
    ['find . -type d -empty -delete', 0],
    ["find .omelette -name '*.tmp' -delete", 0],
    // The command -exec runs decides by its own rule what it writes of the names found: mv away and cp out write none,
    // sed writes them under -i alone, cp writes the one it is handed as its destination (run, bash 3.2 and zsh 5.9).
    ["find .omelette -name 'ledger-*' -exec mv {} .omelette/archive/ \\;", 0],
    ['find .omelette -name backlog.md -exec cp {} /tmp/ \\;', 0],
    ["find . -name '*.mjs' -exec sed -n 1p {} \\;", 0],
    ['find .omelette -name backlog.md -exec sed -i.bak s/a/b/ {} \\;', 2, B],
    ['find .omelette -name backlog.md -exec cp src/x {} \\;', 2, B],
  ]);
});

test('find: an expression that is no plain conjunction of name patterns is rm -r of its start points; a recursive writer, a wrapper, its own operands', () => {
  // Run (bash 3.2 and zsh 5.9, macOS find): each refused row removes the backlog; the controls remove nothing curated.
  rows(project(), [
    ['find . -delete', 2, B],
    ['find . -type f -delete', 2, B],
    ['find . ! -name x -delete', 2, B],
    ["find . -name '*.tmp' -o -name x -delete", 2, B],
    ["find . -regex '.*backlog.*' -delete", 2, B],
    ['find . -name .omelette -exec rm -rf {} +', 2, B],
    ['find . -name backlog.md -exec env rm {} +', 2, B],
    [`find /dev/null -exec rm ${B} \\;`, 2, B],
    // A test after the action narrows nothing (run, macOS find: both delete every file under the start point).
    ["find . -delete -name '*.tmp'", 2, B],
    ['find . -delete -type d', 2, B],
    ["find . -name '*.tmp' -delete -print", 0],
    ['find . -type d -delete', 0],
    ['find . -type d -empty -delete', 0],
    ['find . -name __pycache__ -exec rm -rf {} +', 0],
    ['find src -type f -delete', 0],
    ['find . -name .omelette -exec ls {} +', 0],
  ]);
});

test('xargs: a writer fed by a pipeline that names a curated file is refused; a list from a file or from find is not read', () => {
  rows(project(), [
    [`echo ${B} | xargs rm`, 2, B],
    [`echo ${L} | xargs -n1 rm -f`, 2, L],
    [`xargs rm ${B} < list.txt`, 2, B],
    ['ls .omelette/* | xargs rm', 2, B],
    [`echo ${B} |& xargs rm`, 2, B], // zsh's pipe of both streams (run)
    [`(echo ${B} | xargs rm)`, 2, B], // a subshell's `)` glued to the writer
    [`echo ${B} | (xargs rm)`, 2, B],
    // A recursive rm reads each candidate as rm -r does: what lies under it goes too.
    ['echo .omelette | xargs rm -rf', 2, B],
    ['echo .omelette/ | xargs -n1 rm -r', 2, B],
    ['echo .omelette | xargs rm -f', 0],
    ['echo out | xargs rm -rf', 0],
    ['(ls *.tmp | xargs rm)', 0],
    // A find's words are no candidates (the session's ruling on T5b, round 1): the list it prints is not read.
    ['find . -name __pycache__ | xargs rm -rf', 0],
    ['find . -name __pycache__ -print0 | xargs -0 rm -rf', 0],
    ['find . -type d -name node_modules -prune | xargs rm -rf', 0],
    // Another command's words are, in its pipeline or in a group the pipeline reads: `{ a; b; } | xargs` gets both.
    ["printf '%s\\n' .omelette | xargs rm -rf", 2, B],
    ['find . -name x; echo .omelette | xargs rm -rf', 2, B],
    ['{ find . -name x; echo .omelette; } | xargs rm -rf', 2, B],
    ['(find . -name x; echo .omelette) | xargs rm -rf', 2, B],
    ['(echo .omelette); ls | xargs rm -rf', 0],
    ['ls | xargs rm', 0],
    ['cat list.txt | xargs rm', 0],
    [`echo ${B} | xargs cat`, 0],
    ['echo .omelette/notes.md | xargs rm', 0],
    [`echo ${B}; ls | xargs rm`, 0],
    ['find .omelette -name x | xargs rm', 0],
    // The writer's own rule decides what it writes of the names xargs hands it (run, bash 3.2 and zsh 5.9).
    ['ls .omelette/ledger-*.md | xargs -I{} mv {} .omelette/archive/', 0],
    ['ls src | xargs sed -n 1p', 0],
    [`echo ${B} | xargs sed -i.bak s/a/b/`, 2, B],
    [`echo src/x ${B} | xargs mv`, 2, B], // the last name is mv's destination
    ['echo /tmp/backlog.md | xargs -I{} mv {} .omelette/', 2, B],
  ]);
});

test('cd: the shell may still be where it was — both are kept, at most sixteen — and `cd x &&` keeps the new one for its and-list', () => {
  const dir = project();
  rows(dir, [
    ['cd .omelette; cd /nonexistent; echo x > backlog.md', 2, 'backlog.md'],
    ['cd .omelette; cd /nonexistent && echo x > backlog.md', 0],
    [`${away(15)}echo x > backlog.md`, 0],
    [`${away(16)}echo x > backlog.md`, 2, 'backlog.md'],
    ['cd sub && echo x > backlog.md', 0],
    ['cd docs && cat > DECISIONS.md', 2, 'DECISIONS.md'],
    // A subshell's `)` on a redirection's word, a target or not, ends it (run, bash 3.2 and zsh 5.9: both write the backlog).
    [`(cd sub 2>&1) && echo x > ${B}`, 2, 'backlog.md'],
    [`(cd sub </dev/null) && echo x > ${B}`, 2, 'backlog.md'],
    ['(cd sub 2>&1 && echo x > backlog.md)', 0],
    // An option cdTarget does not know leaves the shell where it may be (run: bash's `pushd -n` and zsh's `pushd -q`
    // swap the stack and stay; each writes the backlog).
    [`pushd . && pushd -n && echo x > ${B}`, 2, 'backlog.md'],
    [`pushd . && pushd -q && echo x > ${B}`, 2, 'backlog.md'],
    [`cd -P sub && echo x > ${B}`, 0],
    // After a cd a relative destination may be a directory where the shell is (run: each replaces the backlog).
    ['cd . && cp /tmp/backlog.md .omelette', 2, 'backlog.md'],
    ['cd . && mv /tmp/backlog.md .omelette', 2, 'backlog.md'],
    ['cd . && ln -sf /tmp/backlog.md .omelette', 2, 'backlog.md'],
    ['cd . && install /tmp/backlog.md .omelette', 2, 'backlog.md'],
    ['cd . && rsync /tmp/backlog.md .omelette', 2, 'backlog.md'],
    ['cd . && cp /tmp/backlog.md src', 0],
    ['cd sub && cp /tmp/backlog.md .', 0],
  ]);
  rows(join(dir, '.omelette'), [
    ['cd reports && echo x > backlog.md', 0],
    ['cd reports; echo x > backlog.md', 2, 'backlog.md'],
    ['(cd reports && true) && echo x > backlog.md', 2, 'backlog.md'],
    ['! cd reports && echo x > backlog.md', 2, 'backlog.md'],
    ['cd /nonexistent || cd reports && echo x > backlog.md', 2, 'backlog.md'],
    ['pushd /tmp && popd && echo x > backlog.md', 2, 'backlog.md'],
    ['cd reports && echo x > backlog.md; echo y > ledger-x.md', 2, 'ledger-x.md'],
  ]);
});

test('a cd a wrapper may run as /usr/bin/cd may leave the shell where it was: its and-list keeps the old directory', () => {
  // Run in bash 3.2 and zsh 5.9: `command cd sub` moves bash, and zsh runs /usr/bin/cd, which succeeds where it was;
  // `env`, `nohup`, `nice`, `timeout`, `stdbuf` leave both where they were; `builtin cd` and `time cd` move both.
  // `time` is /usr/bin/time, which runs /usr/bin/cd, written quoted (both shells) and after `if` (bash); after `{` and
  // `then` it is the keyword in both.
  rows(project(), [
    [`command cd sub && echo x > ${B}`, 2, 'backlog.md'],
    [`env cd sub && rm ${B}`, 2, 'backlog.md'],
    [`nohup cd sub && echo x > ${B}`, 2, 'backlog.md'],
    ['builtin command cd sub && find . -name backlog.md -delete', 2, 'backlog.md'],
    [`builtin cd sub && echo x > ${B}`, 0],
    [`time cd sub && echo x > ${B}`, 0],
    ['command cd /tmp && ls', 0],
    [`"time" cd sub && echo x > ${B}`, 2, 'backlog.md'],
    [`if time cd sub && echo x > ${B}; then :; fi`, 2, 'backlog.md'],
    [`{ time cd sub && echo x > ${B}; }`, 0],
    [`if true; then time cd sub && echo x > ${B}; fi`, 0],
  ]);
});

test('a cd that is a member of a pipeline runs in a subshell: its and-list keeps the old directory', () => {
  // Run in bash 3.2 and zsh 5.9: `true | cd sub` leaves bash where it was (every member is a subshell) and moves zsh
  // (the last member runs in the shell); `cd sub | true` leaves both. `|&` is zsh's pipe, read as `|` (the ruling).
  rows(project(), [
    [`true | cd sub && echo x > ${B}`, 2, 'backlog.md'],
    [`true |& cd sub && echo x > ${B}`, 2, 'backlog.md'],
    [`cd sub | true && echo x > ${B}`, 2, 'backlog.md'],
    ['true | cd sub && echo x > backlog.md', 0],
  ]);
});

test('cd from a directory that lies in no project is followed into one', () => {
  const outer = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-outer-')));
  project(join(outer, 'proj'));
  rows(outer, [
    [`cd proj && echo x > ${B}`, 2, 'backlog.md'],
    ['cd proj/.omelette; cd /nonexistent; echo x > ledger-x.md', 2, 'ledger-x.md'],
    [`cd proj && echo x >> ${B}`, 0],
    ['cd proj/sub && echo x > backlog.md', 0],
  ]);
});

test('after a cd the guard cannot follow, a glob that could name a curated file is refused whatever is there', () => {
  // The working directory is unknown: a ledger, a backlog or a decisions file may lie there under any name the glob
  // spells. A last component that could be backlog.md, decisions.md or some ledger-<x>.md, in a directory that is or
  // may be a .omelette, refuses; the curated file that is there in the event's project is named first.
  rows(project(), [
    ['cd "$d" && rm .omelette/ledger-z*', 2, 'ledger-z*'],
    ['cd "$d" && rm .omelette/b*', 2, 'backlog.md'],
    ['cd "$d" && echo x > .omelette/dec*', 2, 'decisions.md'],
    ['cd "$d" && rm *.tmp', 0],
    ['cd "$d" && rm .omelette/reports/*', 0],
  ]);
  rows(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-bare-'))), [
    ['cd "$d" && rm .omelette/b*', 2, 'b*'],
    ['cd "$d" && echo x > .omelette/dec*', 2, 'dec*'],
    ['cd "$d" && rm l*', 2, 'l*'],
    ['cd "$d" && rm *.tmp', 0],
    ['cd "$d" && rm .omelette/reports/*', 0],
    ['cd "$d" && rm src/*.md', 0],
  ]);
});

test('after a cd the guard cannot follow, a write whose last component is a curated name, where a .omelette may be, is refused whatever is there', () => {
  // Spec T5.6, "a relative write whose last component is a curated name is refused", without asking what is there.
  rows(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-bare-'))), [
    [`cd "$d" && echo x > ${B}`, 2, 'backlog.md'],
    ['cd "$d" && echo x > ledger-q.md', 2, 'ledger-q.md'],
    ['cd "$d" && cat > ../.omelette/decisions.md', 2, 'decisions.md'],
    ['cd "$d" && echo x > notes.md', 0],
    ['cd "$d" && echo x > src/backlog.md', 0],
    [`cd "$d" && echo x >> ${B}`, 0],
  ]);
  rows(project(), [
    [`${away(16)}echo x > .omelette/ledger-new.md`, 2, 'ledger-new.md'],
    ['cd "$d" && echo x > docs/DECISIONS.md', 2, 'DECISIONS.md'], // the register redirect, by its name and its directory
    ['cd "$d" && echo x > src/DECISIONS.md', 0],
    ['cd sub && echo x > backlog.md', 0],
  ]);
});

test('`~+` is the directory the shell is in; after any other `~word` the directory is one the guard cannot name', () => {
  // Run, bash 3.2 and zsh 5.9: `~+` expands to $PWD, `~-` to $OLDPWD; each refused row rewrites the backlog.
  rows(project(), [
    [`echo x > ~+/${B}`, 2, B],
    [`rm ~+/${B}`, 2, B],
    [`cd .omelette && echo x > ~-/${B}`, 2, 'backlog.md'],
    [`echo x > ~someone/${B}`, 2, 'backlog.md'],
    ['echo x > ~+/notes.md', 0],
    ['cd sub && echo x > ~+/backlog.md', 0],
    ['echo x > ~someone/notes.md', 0],
    [`echo x >> ~+/${B}`, 0],
  ]);
});

test('after a cd the guard cannot follow, a find that deletes is refused when it may reach a curated file', () => {
  rows(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-bare-'))), [
    ['cd "$d" && find .omelette -delete', 2, '.omelette'],
    ["cd \"$d\" && find .omelette -name '*.tmp' -delete", 2, '.omelette'], // the ruling: a start point named .omelette
    ['cd "$d" && find .o* -delete', 2, '.o*'],
    ['cd "$d" && find . -name backlog.md -delete', 2, 'backlog.md'],
    ["cd \"$d\" && find . -name 'ledger-*' -exec rm {} +", 2, 'ledger-*'],
    ["cd \"$d\" && find . -iname 'DECISIONS.MD' -delete", 2, 'DECISIONS.MD'],
    ["cd \"$d\" && find . -path '*/.omelette/l*' -delete", 2, '*/.omelette/l*'],
    ["cd \"$d\" && find . -name '*.tmp' -delete", 0],
    ["cd \"$d\" && find . -path '*.tmp' -delete", 0],
    ['cd "$d" && find . -type d -empty -delete', 0],
    ['cd "$d" && find .omelette -name backlog.md', 0],
  ]);
});

test('cost: a walk is read once per event, and a command of many distinct walks is refused unread', () => {
  const dir = project();
  for (let a = 0; a < 11; a++) for (let b = 0; b < 11; b++) for (let c = 0; c < 11; c++) mkdirSync(join(dir, 'big', `a${a}`, `b${b}`, `c${c}`), { recursive: true });
  for (let k = 0; k < 15; k++) symlinkSync(join(dir, 'big'), join(dir, `l${k}`));
  for (let p = 0; p < 200; p++) for (let q = 0; q < 10; q++) mkdirSync(join(dir, 'node_modules', `p${p}`, `q${q}`), { recursive: true });
  // Seventeen packages, each a link to one whose node_modules holds 1331 directories: seventeen distinct full walks.
  for (let a = 0; a < 11; a++) for (let b = 0; b < 11; b++) for (let c = 0; c < 11; c++) mkdirSync(join(dir, 'pkg', 'node_modules', `a${a}`, `b${b}`, `c${c}`), { recursive: true });
  for (let k = 0; k < 17; k++) symlinkSync(join(dir, 'pkg'), join(dir, `pkg${k}`));
  const fire = (command, agent) => {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const started = Date.now();
    const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd: dir, timeout: 30000 });
    return { code: r.status, err: (r.stderr || '').trim(), ms: Date.now() - started };
  };
  // Fifteen absolute cds into links to one 1331-directory tree: sixteen directories kept, each walked once.
  // Each took over 5 s when every word was walked from every directory; about 0.2 s and 0.1 s here, once per word.
  const cds = Array.from({ length: 15 }, (_, k) => `cd ${join(dir, `l${k}`)}; `).join('');
  for (const [command, budget] of [[`${cds}rm ${Array(200).fill('a*/*/*/f*').join(' ')}`, 2000], [`${cds}echo ${Array(2000).fill('a*/*/*').join(' ')} | xargs rm`, 1000]]) {
    const r = fire(command);
    assert.equal(r.code, 0, r.err);
    assert.ok(r.ms < budget, `${r.ms} ms for ${command.length} characters`);
  }
  const packages = `rm -rf ${Array.from({ length: 17 }, (_, k) => `pkg${k}/node_modules`).join(' ')}`;
  for (const command of ['rm -rf node_modules', `rm -r ${'node_modules '.repeat(200)}`, packages]) assert.equal(fire(command).code, 0, command);
  // Sixty-four distinct walks of 1024 reads each fill the event's 64 × 1024; the sixty-fifth is refused, never let through.
  const distinct = (n) => `rm ${Array.from({ length: n }, (_, k) => `big/*/*/*/x${k}`).join(' ')}`;
  assert.equal(fire(distinct(64)).code, 0);
  for (const [agent, name] of [[undefined, 'main thread'], ['omelette-coder', 'omelette-coder']]) {
    const r = fire(distinct(65), agent);
    assert.equal(r.code, 2, r.err);
    assert.equal(r.err, `${name}: too much to read — the command's globs, recursive writes and finds would read over 65536 directories; split it`);
  }
});

test('cost: glob matching is bounded per event — a find -path against a start point of 1 MB is refused inside 2 s, never let through', () => {
  // The matcher is O(pattern × path): `find ./×50000.omelette -path '*./×25000X' -delete` took 19 s before the bound.
  const dir = project();
  const shape = (n) => `find ${'./'.repeat(n)}.omelette -path '*${'./'.repeat(n / 2)}X' -delete`;
  for (const [agent, name] of [[undefined, 'main thread'], ['omelette-coder', 'omelette-coder']]) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, tool_input: { command: shape(333_000) }, ...(agent ? { agent_type: agent } : {}) };
    const started = Date.now();
    const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd: dir, timeout: 30000 });
    const ms = Date.now() - started;
    assert.equal(r.status, 2, r.stderr);
    assert.equal(r.stderr.trim(), `${name}: too much to match — the command's patterns would take over 67108864 steps against its paths; split it`);
    assert.ok(ms < 2000, `${ms} ms`);
  }
  rows(dir, [[shape(3000), 0], ["find ./src -path '*.tmp' -delete", 0]]);
});

test('cost: 150 000 operands, each in a .omelette/ of its own, are answered inside the mod\'s 2 s with a fleet home present', () => {
  // isFleetHome realpaths a directory once per event, and one that is not there not at all: 3 s before (past the
  // mod's clock, which lets the call go on), 0.6–1.1 s on 1.15.1. The bound is relative, so that a shared CI runner
  // three times slower measures the same thing: the same operands in directories of another name cost 0.63 s here,
  // these 0.93 s (a ratio of 1.5; 4.2 with a realpath per operand), and ten times the local time bounds it absolutely.
  const dir = project();
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-home-')));
  mkdirSync(join(home, '.omelette'));
  const operands = Array.from({ length: 150_000 }, (_, k) => `d${k}/.omelette/backlog.md`).join(' ');
  const plain = Array.from({ length: 150_000 }, (_, k) => `d${k}/aomelette/backlog.md`).join(' ');
  const timed = (command) => {
    const started = Date.now();
    spawnSync(process.execPath, [guardPath], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, tool_input: { command } }), encoding: 'utf8', cwd: dir, timeout: 30000, env: { PATH: process.env.PATH, HOME: home } });
    return Date.now() - started;
  };
  const baseline = Math.max(timed(`rm ${plain}`), timed(`rm ${plain}`));
  for (const [command, code] of [[`rm ${operands}`, 0], [`rm ${operands} ${B}`, 2]]) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, tool_input: { command } };
    const started = Date.now();
    const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd: dir, timeout: 30000, env: { PATH: process.env.PATH, HOME: home } });
    const ms = Date.now() - started;
    assert.equal(r.status, code, r.stderr);
    assert.equal(r.stderr.trim(), code === 2 ? BASH_CURATED(B) : '');
    assert.ok(ms < 2.5 * baseline && ms < 10_000, `${ms} ms for ${command.length} characters, ${baseline} ms for the same operands in plain directories`);
  }
});

test('cost: an input-sized list of words is never spread into a call — 150 000 operands refuse the write behind them inside 2 s', () => {
  // A spread of over about 120 000 arguments throws, and a throw lets the call go on (the guard's catch-all exits 0).
  const dir = project();
  const words = Array.from({ length: 150_000 }, (_, k) => `x${k}`).join(' ');
  const timed = (command, agent) => {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const started = Date.now();
    const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd: dir, timeout: 30000 });
    return { code: r.status, err: (r.stderr || '').trim(), ms: Date.now() - started };
  };
  for (const command of [
    `rm -- ${words} ${B}`,
    `sed -i '' s/a/b/ -- ${words} ${B}`,
    `perl -pi -e s/a/b/ -- ${words} ${B}`,
    `find /dev/null -exec rm ${words} ${B} \\;`,
    `echo ${B} ${'| xargs rm '.repeat(60_000)}`,
  ]) {
    const r = timed(command);
    assert.equal(r.code, 2, `${command.slice(0, 40)}…: ${r.err}`);
    assert.equal(r.err, BASH_CURATED(B));
    assert.ok(r.ms < 2000, `${r.ms} ms for ${command.slice(0, 40)}…`);
  }
  assert.equal(timed(`rm -- ${words}`).code, 0);
  // The git rule's reading of an unread text: 130 000 writes it names behind a quote that never closes (1.04 MB; exit 0
  // before).
  const unread = timed(`echo '${'; git am'.repeat(130_000)}`, 'omelette-coder');
  assert.equal(unread.code, 2, unread.err);
  assert.ok(unread.ms < 2000, `${unread.ms} ms`);
});

// F1 (probed in bash 3.2.57 and zsh 5.9, 2026-12-14): zsh reads `>&|` and `>&!` as clobbering both streams into a file,
// and every `>>…` form as an append; bash 3.2 calls them syntax errors, or reads `>>` / `>&` and a word opening with `!`.
// The first rewrite a curated file, from any descriptor and glued to the word; the others append to it as `>>` does.
test('zsh\'s longer redirections: `>&|` and `>&!` rewrite a curated file, from any fd and glued; the `>>` forms append as `>>` does', () => {
  rows(project(), [
    [`echo x 2>&|${B}`, 2, B], [`echo x 1>&!${B}`, 2, B], [`echo x >&!${L}`, 2, L], ['cd .omelette && echo x >&| backlog.md', 2, 'backlog.md'],
    [`echo x >>& ${B}`, 0], [`echo x >>&|${B}`, 0], [`echo x 2>>&! ${B}`, 0], [`echo x >>| ${B}`, 0], [`echo x >>! ${B}`, 0], [`echo x >>!${B}`, 0],
    [`echo x &>>| ${B}`, 0], [`echo x &>>!${B}`, 0], [`echo x 2>&1 >> ${B}`, 0],
  ]);
});

test('the touched record lists no find start point: it is where find looks, not a file it writes', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5b-touched-')));
  const home = join(root, 'home');
  const subagents = join(home, '.claude', 'projects', '-proj', 's-1', 'subagents');
  mkdirSync(subagents, { recursive: true });
  const proj = project(join(root, 'proj'));
  const id = 'abcdef0123456789';
  const use = (n, command) => JSON.stringify({ type: 'assistant', isSidechain: true, agentId: id, message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${n}`, name: 'Bash', input: { command } }] } });
  const transcript = join(subagents, `agent-${id}.jsonl`);
  // …and no mv source: the reviewer's fence reads one (F3), the record lists the destination alone.
  writeFileSync(transcript, [use(1, "find . -name '*.tmp' -delete"), use(2, 'find src -name x -exec rm {} +'), use(3, 'echo x > a.txt'), use(4, 'mv b.txt c.txt'), ''].join('\n'));
  const event = { hook_event_name: 'SubagentStop', cwd: proj, agent_id: id, agent_transcript_path: transcript, agent_type: 'omelette-coder' };
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(event), encoding: 'utf8', cwd: proj, timeout: 30000, env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  const record = readFileSync(join(proj, '.omelette', 'reports', `touched-omelette-coder-${id.slice(0, 8)}.md`), 'utf8');
  assert.deepEqual(record.split('\n').filter((line) => line.startsWith('- ')), ['- a.txt (bash write)', '- c.txt (bash write)'], record);
});
