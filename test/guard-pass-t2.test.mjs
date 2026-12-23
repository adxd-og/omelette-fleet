/**
 * omelette-fleet :: test/guard-pass-t2.test.mjs
 * 1.16.0, where a text ends (the guard pass, T2). The rendered guard is fired as
 * Claude Code fires it — a child process, the event on stdin, exit 2 refuses —
 * and every refused command stands beside a control that passes. A refused
 * command ran its `echo RAN` analog in bash 3.2 or in zsh 5.9 on 2026-12-13
 * (the backquote rows and the five strings in both, on 2026-12-14), unless its
 * comment says it is the rule's accepted cost; the depth row was given to no
 * shell.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

/** The guard exactly as `rules --hooks` writes it, in a throwaway directory. */
function guard() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t2-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const WRITE = 'git commit -m x';

/** Each row `[command, code]`: 2 is refused with the role's sentence, 0 passes in silence. */
function rows(list) {
  const path = guard();
  for (const [command, code] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? REFUSAL : '', JSON.stringify(command));
  }
}

test('the controls the spec names pass: an apostrophe beside a substitution, `\\"` inside one, a comment inside one, a quoted format', () => {
  rows([
    [`echo "it's $(date)"`, 0],
    [`echo "$(echo "a\\"b")"`, 0],
    [`echo "$(echo "a\\"b" # ${WRITE}\n)"`, 0],
    ['git log --format="%h %s" | head', 0],
  ]);
});

test('a backslash inside "…" escapes the next character: `\\"` closes no string in a `$(…)` or a `${…}`, so the `)` or `}` after it closes nothing', () => {
  rows([
    [`echo $(echo "\\")" <<EOF)\n${WRITE}\nEOF`, 2],
    [`echo "$(echo "a\\"b")"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
    [`echo \${x:-"\\"}" <<EOF}\n${WRITE}\nEOF`, 2],
    [`echo \${x:-"\\"}"}; cat <<'EOF'\n${WRITE}\nEOF`, 0],
  ]);
});

test('a substitution inside "…" is a text of its own: a `"` inside it does not close the string, and what it runs is read as a command', () => {
  rows([
    [`echo "$(awk -f - <<'EOF'\nBEGIN{system("${WRITE}")}\nEOF\n)"`, 2],
    [`echo "$(awk -f - <<'EOF'\nBEGIN{system("true")}\nEOF\n)"`, 0],
    [`( echo "$(cat <<'EOF'\nsh -c "${WRITE}"\nEOF\n)"\n) | sh`, 2],
    [`( echo "$(cat <<'EOF'\nsh -c "true"\nEOF\n)"\n) | sh`, 0],
    // a backquoted span in a string, and the `\$` and `\"` inside one, which the string takes the backslash off
    [`echo "\`awk -f - <<'EOF'\nBEGIN{system("${WRITE}")}\nEOF\n\`"`, 2],
    [`echo "\`echo \\$(${WRITE})\`"`, 2],
    [`echo "\`echo \\"a b\\"\`"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
    // each level by its own rules, to its own end
    [`echo "$(echo "$(echo "$(${WRITE})")")"`, 2],
    [`echo "$(echo "$(echo "a b")")"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
  ]);
});

test('a backquoted span is read as the shell hands it to the inner reading, wherever it stands: the backslash before a backquote, `$` or a backslash comes off, at every level', () => {
  rows([
    // outside quotes: an assignment's value, a `\$(`, three levels with `\\\``
    [`x=\`echo \\\`${WRITE}\\\`\``, 2],
    [`x=\`echo \\\`git log -1\\\`\``, 0],
    [`echo \`echo \\$(${WRITE})\``, 2],
    // one pass: `\\\`` is `\``, a backquote the inner shell opens nothing with
    [`echo \`echo \\\\\\\`${WRITE}\\\\\\\`\``, 0],
    [`echo \`echo \\\`echo \\\\\\\`${WRITE}\\\\\\\`\\\`\``, 2],
    [`echo \`echo \\\`echo \\\\\\\`git log -1\\\\\\\`\\\`\``, 0],
    // in a `\${…}` outside quotes
    [`echo \${x:-\`echo \\\`${WRITE}\\\`\`}`, 2],
    [`echo \${x:-\`echo \\\`git log -1\\\`\`}`, 0],
    // in a heredoc body the shell expands; under a quoted delimiter the body is text
    [`cat <<EOF\n\`echo \\\`${WRITE}\\\`\`\nEOF`, 2],
    [`cat <<'EOF'\n\`echo \\\`${WRITE}\\\`\`\nEOF`, 0],
  ]);
});

test('a string that is one substitution costs one level, as a substitution outside a string does: five such levels are read, and a git write at the fifth is refused', () => {
  const nest = (inner) => `echo "$(echo "$(echo "$(echo "$(echo "$(${inner})")")")")"`;
  rows([
    [nest('echo a'), 0],
    [nest(WRITE), 2],
  ]);
});

test('a hundred thousand texts open at once are answered, not recursed into: a guard that dies on its own stack exits 1, and the command passes', () => {
  rows([[`echo ${'"$(echo '.repeat(100000)}${WRITE}${')"'.repeat(100000)}`, 2]]);
});

test('inside `$(…)` a `\\)` closes nothing, and a heredoc body is not searched for the closing `)`', () => {
  rows([
    [`echo $(echo \\) <<X)\ngit commit -m y\nX`, 2],
    [`echo $(echo \\)); cat <<X\n${WRITE}\nX`, 0],
    // zsh ends the substitution after `EOF`, and the line under it is a command
    [`echo $(cat <<'EOF'\n) <<'X'\nEOF\n)\n${WRITE}\nX`, 2],
    [`echo $(cat <<'EOF'\nplain\nEOF\n) <<'X'\n${WRITE}\nX`, 0],
  ]);
});

test('where the shells may end a text elsewhere, the rest is read as commands: a git write it names is refused, a text that names none passes', () => {
  rows([
    // bash 3.2 ends the substitution at the body's `)` and runs the line under it
    [`echo $(cat <<'EOF'\na)\n${WRITE}\nEOF\n)`, 2],
    [`echo $(cat <<'EOF'\nplain\n${WRITE}\nEOF\n)`, 0],
    // bash 3.2 ends `${x:-{}` at its first `}` and runs what stands after it
    [`echo \${x:-{}; ${WRITE}; echo }`, 2],
    [`echo \${x:-{}; echo x; echo }`, 0],
    // zsh runs a `((…))` that holds a quote as a command; without one neither shell runs it
    [`((${WRITE} ")"))`, 2],
    [`((${WRITE}))`, 0],
    // the cost, accepted: quotes in a body the guard cannot pair as bash 3.2 does, then a git write in a later text
    [`echo "$(awk -f - <<'EOF'\nBEGIN{system("true")}\nEOF\n)"; cat <<'X'\n${WRITE}\nX`, 2],
  ]);
});

test('a substitution or a quote that never closes: the rest is read as commands, and one that names no git write passes', () => {
  // The cost, accepted: neither shell runs a command whose substitution or quote stays open.
  rows([
    [`echo $(echo a; cat <<'EOF'\n${WRITE}\nEOF`, 2],
    [`echo $(echo a; cat <<'EOF'\ntrue\nEOF`, 0],
    [`echo "\ncat <<'EOF'\n${WRITE}\nEOF`, 2],
    [`echo "\ncat <<'EOF'\ntrue\nEOF`, 0],
  ]);
});

test('a heredoc delimiter `"\\EOF"` is the word `\\EOF`: its body ends at that line; `"E\\$OF"` stays unread', () => {
  rows([
    [`cat <<"\\EOF"\necho it's\n\\EOF\nbash <<EOF\n${WRITE}\nEOF`, 2],
    [`cat <<"\\EOF"\n${WRITE}\n\\EOF`, 0],
    [`cat <<"E\\$OF"\nit's\nE$OF\nsh -c '${WRITE}'`, 2],
    [`cat <<"E\\$OF"\nit's\nE$OF\nsh -c 'true'`, 0],
  ]);
});

test('after a heredoc delimiter the guard cannot read, nothing is taken for quoted text: an apostrophe in the body hides no later command', () => {
  rows([
    [`cat <<"$(x)"\nit's\n$(x)\nsh -c '${WRITE}'`, 2],
    [`cat <<"$(x)"\nit's\n$(x)\nsh -c 'true'`, 0],
  ]);
});
