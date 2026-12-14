/**
 * omelette-fleet :: test/tester-guard-pass-t3-r1.test.mjs
 * 1.16.0, T3 fix round 1 (F1 a subscripted array assignment in any word, F2 exec's options, F3 escapes off at the
 * refusal-path sites), the tester's rows: what test/guard-pass-t3.test.mjs and test/tester-guard-pass-t3.test.mjs leave
 * unpinned, found by mutating the guard one site at a time. The rendered guard is fired as Claude Code fires it — a
 * child process, the event on stdin; exit 2 refuses. Every refused row ran its write on 2026-12-14 with a fake `git`
 * first on PATH that only logs its argv: in bash 3.2.57 (B), zsh 5.9 (Z) or both, as noted; each control ran nothing
 * a git write names.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t3-r1-tester-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const WRITE = 'git commit -m x';

/** Each row `[command, code]`: 2 is a refusal of omelette-coder, 0 a pass in silence. */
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

test('F1: a subscript that holds an expansion, an escape or a quote of its own is still the word that assigns (bash 3.2 commits behind `#`)', () => {
  rows([
    // every row: B (bash 3.2 runs the commit after the glued `#x`); zsh reads another line
    [`declare a[\${y}]=(x)#x; ${WRITE}`, 2],
    [`declare a[\${y:-1}]=(x)#x; ${WRITE}`, 2],
    [`export a[$[1]]=(x)#x; ${WRITE}`, 2],
    [`local a[\${y}]+=(x)#x; ${WRITE}`, 2],
    [`declare a[$$]=(x)#x; ${WRITE}`, 2],
    [`declare a[$'1']=(x)#x; ${WRITE}`, 2],
    [`declare a[$"1"]=(x)#x; ${WRITE}`, 2],
    [`declare a["1"]=(x)#x; ${WRITE}`, 2],
    [`declare a['1']=(x)#x; ${WRITE}`, 2],
    [`declare a[\\1]=(x)#x; ${WRITE}`, 2],
    [`declare a[$(echo 1)]=(x)#x; ${WRITE}`, 2],
    [`declare a[\`echo 1\`]=(x)#x; ${WRITE}`, 2],
    // controls: the same words behind a blank are a comment in both shells, and nothing here writes
    ['declare a[${y}]=(x) # git commit -m x', 0],
    ['declare a[$[1]]=(x) # git commit -m x', 0],
    ['declare a[$$]=(x) # git commit -m x', 0],
    ['echo a[${y}]=1; git status', 0],
    ['declare a[${y}]=(x)', 0],
  ]);
});

test('F3: the value of an xargs replace option comes off its escapes — `-I \\%` replaces `%`, as `-I %` does (both shells run `git commit`)', () => {
  rows([
    ['echo commit | xargs -I \\% git %', 2],
    ['echo commit | xargs -J \\% git %', 2],
    ['echo commit | xargs -I \\{\\} git {}', 2],
    // controls: the placeholder never reaches git's subcommand
    ['echo status | xargs -I \\% git log', 0],
    ['echo status | xargs -J \\% git log', 0],
    ['echo status | xargs -I \\{\\} git log', 0],
  ]);
});
