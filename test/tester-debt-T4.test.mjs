/**
 * omelette-fleet :: test/tester-debt-T4.test.mjs
 * T4 of the debt plan: shapes the loosened git rule lets through and 13a1299
 * refused, against the spec and the session's ruling on point 3. The rendered
 * guard is fired as Claude Code fires it: a child process, the event on stdin.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const GUARD = join(mkdtempSync(join(tmpdir(), 'omelette-guard-t4-')), 'omelette-guard.mjs');
writeFileSync(GUARD, renderHookFile(HOOK_FILES[0], '1.2.3'));

/** The exit code of a coder's Bash call: 2 is refused, 0 passes. */
function code(command) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } });
  const r = spawnSync(process.execPath, [GUARD], { input, encoding: 'utf8', timeout: 5000 });
  assert.equal(r.signal, null, `the guard hung on ${JSON.stringify(command)}`);
  return r.status;
}

const refused = (commands) => assert.deepEqual(commands.filter((c) => code(c) !== 2), [], 'these pass, and a shell runs a git write from them');

// Spec T4.5 lets an unread subcommand by in text handed to an interpreter. A variable another command of the line
// assigns is handed to none: the next line's shell runs it.
test('an interpreter on the line does not excuse an unread word that a later line runs from a variable', () => {
  refused([
    'c="git $sub -m x"; python3 -V\n$c',
    'c="git $sub -m x"; node -v\neval "$c"',
  ]);
});

// The session's ruling on T4.3: a quoted word behind `exec`, `alias` or `hash` is read. A quote or a backslash on the
// builtin's name changes nothing for the shell (run in zsh 5.9 and bash 3.2: the next line's output is redirected).
test('a quoted or escaped exec, alias or hash still has the next line\'s quoted word read', () => {
  refused([
    '\\exec > >(sh)\necho "git commit"',
    '"exec" > >(sh)\necho "git commit"',
    "'alias' ls=eval\nls \"git commit\"",
    '\\hash -p /bin/sh cat\necho "git commit" | cat',
  ]);
});

// T4.5's last sentence: a shell that can get the interpreter's output keeps today's rule. `exec` two lines up hands it
// one, as the ruling on point 3 reads it for a quoted word.
test('an interpreter behind exec is handed no excuse for an unread word', () => {
  refused(['exec > >(sh)\npython3 -c \'print("git $x")\'']);
});

// …and so does a substitution at the program's place: the shell runs what the interpreter prints.
test('an interpreter whose output is run as a command is handed no excuse for an unread word', () => {
  refused(['"$(python3 -c \'print("git $x")\')"']);
});

// T4.1: `subtree` passes only as a split without -b. An unquoted value may split into one (`note='n --rejoin'`).
test('a subtree split with an option value that may split into more words is refused', () => {
  refused(['git subtree split -P lib --annotate $note', 'git subtree split --prefix $dir']);
});

// The same ruling, zsh's tables written by append: `functions+=(…)` defines the function and `commands+=(…)` renames
// the program, as `functions[…]=` does (both run in zsh 5.9).
test('a function or a command added to zsh\'s tables by append has the next line\'s quoted word read', () => {
  refused([
    'functions+=(ls \'eval "$1"\')\nls "git commit"',
    'commands+=(cat /bin/sh)\necho "git commit" | cat',
  ]);
});
