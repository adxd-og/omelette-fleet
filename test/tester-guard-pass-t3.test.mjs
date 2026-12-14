/**
 * omelette-fleet :: test/tester-guard-pass-t3.test.mjs
 * 1.16.0, T3 (names, blanks, globs) and the forms routed beside it, the tester's rows: what test/guard-pass-t3.test.mjs
 * leaves unpinned. The rendered guard is fired as Claude Code fires it — a child process, the event on stdin; exit 2
 * refuses. Every refused row ran its write on 2026-12-14 in bash 3.2.57 or zsh 5.9 (as noted) with a fake `git` first
 * on PATH that only logs its argv; each control ran nothing. Rows titled DEFECT are forms that run a git write and
 * pass today: they stay failing until the guard reads them. All of them passed at 68a9425 too (pre-existing).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t3-tester-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const WRITE = 'git commit -m x';
/** eval of escaped backquotes: only eval's joined words hold the substitution that commits. */
const EVAL = 'eval \\`git commit -m x\\`';

/** Each row `[command, code]`: 2 is a refusal of omelette-coder, 0 a pass in silence; the sentence is not pinned. */
function rows(list) {
  const path = guard();
  for (const [command, code] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 5000 });
    assert.equal(r.signal, null, `the guard hung: ${JSON.stringify(command)}`);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    if (code === 2) assert.ok((r.stderr || '').trim().length > 0, `${JSON.stringify(command)}: a refusal says why`);
    else assert.equal((r.stderr || '').trim(), '', JSON.stringify(command));
  }
}

test('rule 2: past the depth the guard reads, a span that names git once its quotes are off is refused in any case (both shells run the commit)', () => {
  rows([
    // five substitutions down: the span's `G"I"T` and `"G"IT` read as GIT only after the quotes come off
    [`echo $(echo $(echo $(echo $(echo $(G"I"T commit -m x)))))`, 2],
    [`echo $(echo $(echo $(echo $(echo $("G"IT commit -m x)))))`, 2],
    [`echo $(echo $(echo $(echo $(echo $(G\\IT commit -m x)))))`, 2],
    // controls: the same depth around text that names no git
    ['echo $(echo $(echo $(echo $(echo $(echo "a b" c)))))', 0],
    ['echo $(echo $(echo $(echo $(echo $(echo "GITHUB" c)))))', 0],
  ]);
});

test('DEFECT: a subscripted array assignment handed to declare, local, export, readonly or typeset is read as `name=(…)` is (bash 3.2 runs the commit)', () => {
  rows([
    // bash 3.2: `declare a[1]=(x)#x` is one word, a compound assignment, and the second command runs; zsh reads another line
    [`declare a[1]=(x)#x; ${WRITE}`, 2],
    [`declare a[1]+=(x)#x; ${WRITE}`, 2],
    [`typeset a[1]=(x)#x; ${WRITE}`, 2],
    [`export a[$(echo 1)]=(x)#x; ${WRITE}`, 2],
    [`readonly a[b[1]]=(x)#; ${WRITE}`, 2],
    [`f() { local a[1]=(x)#x; ${WRITE}; }; f`, 2],
    // the unsubscripted spelling is refused today, the subscripted one is the same word to bash
    [`declare a=(x)#x; ${WRITE}`, 2],
    // controls: a `#` behind a blank is a comment to both, and no command follows
    ['declare a[1]=(x) #x; echo hi', 0],
    ['declare -a arr=(a b c); echo ${arr[1]}', 0],
    ['declare a[1]=y; echo hi', 0],
  ]);
});

test('DEFECT: eval joins its words behind the options of zsh\'s `exec` (zsh 5.9 runs the commit: exec -a x, -c, -l and -cl)', () => {
  rows([
    [`exec -a x ${EVAL}`, 2],
    [`exec -c ${EVAL}`, 2],
    [`exec -l ${EVAL}`, 2],
    [`exec -cl ${EVAL}`, 2],
    [`exec -a x -- ${EVAL}`, 2],
    [`(exec -c ${EVAL})`, 2],
    // the same words around an eval that runs nothing, and an exec that runs a program
    ['exec -a x eval \\`echo hi\\`', 0],
    ['exec -c ls', 0],
    [`exec -- ${EVAL}`, 2],
  ]);
});

test('DEFECT: an escaped piece inside the option that decides a verdict is read as written — `git reset -\\-hard` runs `reset --hard` in both shells', () => {
  rows([
    ['git reset -\\-hard', 2],
    ['git reset --\\hard HEAD', 2],
    ['git reset --\\merge', 2],
    ['git reset --k\\eep', 2],
    ['git -C . reset -\\-hard', 2],
    ['git checkout --\\orphan x', 2],
    ['git switch --\\orphan x', 2],
    ['git switch \\-c x', 2],
    ['git switch --\\create x', 2],
    ['git config \\-e', 2],
    ['git config --\\edit', 2],
    ['git config --\\unset a', 2],
    ['git symbolic-ref --\\delete HEAD', 2],
    // control: a reset that only touches the index
    ['git reset HEAD f', 0],
  ]);
});
