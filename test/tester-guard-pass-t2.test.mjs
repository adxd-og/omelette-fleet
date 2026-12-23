/**
 * omelette-fleet :: test/tester-guard-pass-t2.test.mjs
 * 1.16.0, T2 (where a text ends), the tester's rows. The rendered guard is fired as
 * Claude Code fires it — a child process, the event on stdin, exit 2 refuses — and
 * every refused command stands beside a control that passes. Each refused row was
 * run in /bin/bash 3.2 and zsh 5.9 on 2026-12-14 with a fake `git` first on PATH
 * that only logs its arguments: both shells ran it. Nothing here runs a shell.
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-pass-t2-tester-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
}

const REFUSAL = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const WRITE = 'git commit -m x';

/** Each row `[command, code]`: 2 is refused with the role's sentence, 0 passes in silence. */
function rows(list) {
  const path = guard();
  for (const [command, code, suffix = ''] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_type: 'omelette-coder', tool_input: { command } };
    const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 20000 });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, code, `${JSON.stringify(command)} → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), code === 2 ? REFUSAL + suffix : '', JSON.stringify(command));
  }
}

test('a backslash outside quotes inside `$(…)` closes nothing and a doubled one escapes itself: `\\\\"` is a backslash and a quote that closes the string', () => {
  rows([
    // `\\` + `"`: the string ends there, so the write after it runs; `\\\"` keeps the string open to its last quote
    [`echo "a\\\\"; ${WRITE}`, 2],
    [`echo "a\\\\\\" b"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
    // a `\"` or `\'` inside `$(…)`, outside quotes, is a literal character, not an opener
    [`echo "$(echo \\")"; ${WRITE}`, 2],
    [`echo $(echo \\'); ${WRITE}`, 2],
    [`echo "$(echo \\")"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
  ]);
});

test('a `"…"` whose substitutions hold strings of their own: four levels, `\\"` and a single-quoted `"` inside, then the write after them', () => {
  rows([
    [`echo "$(echo "$(echo "$(echo "$(echo "a\\"b")")")")"; ${WRITE}`, 2],
    [`echo "$(echo "$(echo "$(echo "$(echo "a\\"b")")")")"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
    [`echo "$(echo '"')"; ${WRITE}`, 2],
    [`echo "\\\\$(${WRITE})"`, 2],
    [`echo "\\$(echo a)"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
  ]);
});

test('a heredoc delimiter in double quotes with a backslash the shells keep: `"E\\OF"`, `"a\\b"`, `"\\n"`, and `<<-"\\EOF"` with its tabs', () => {
  rows([
    [`cat <<"E\\OF"\nit's\nE\\OF\nsh -c '${WRITE}'`, 2],
    [`cat <<"E\\OF"\nit's\nE\\OF\nsh -c 'true'`, 0],
    [`cat <<"a\\b\\c"\nit's\na\\b\\c\nsh -c '${WRITE}'`, 2],
    [`cat <<"\\n"\nit's\n\\n\nsh -c '${WRITE}'`, 2],
    [`cat <<-"\\EOF"\n\tit's\n\t\\EOF\nsh -c '${WRITE}'`, 2],
    [`cat <<-"\\EOF"\n\tit's\n\t\\EOF\nsh -c 'true'`, 0],
  ]);
});

test('a heredoc inside a substitution inside a string: its quoted body holds an apostrophe or a quote, and the write after the string still runs', () => {
  rows([
    [`echo "$(cat <<'EOF'\nit's \\"\nEOF\n)"; ${WRITE}`, 2],
    [`echo "$(cat <<"\\EOF"\nit's\n\\EOF\n)"; sh -c '${WRITE}'`, 2],
    [`echo "$(cat <<'EOF'\nit's\nEOF\n)"; sh -c 'true'`, 0],
  ]);
});

test('names no git write, nothing is refused by rule 4 or 6: a quote, a substitution or a delimiter the guard cannot read, beside reads', () => {
  rows([
    ['git log "', 0],
    ['git status; echo "unclosed', 0],
    ['echo "$(echo a', 0],
    [`cat <<"$(x)"\nit's\n$(x)\ngit log --oneline`, 0],
    [`cat <<"\\EOF"\nit's\n\\EOF\ngit log --oneline`, 0],
    [`echo "$(echo "a\\"b" # it's\n)"; git log`, 0],
    ['git diff "$(echo "a b" | sed "s/\\"//")"', 0],
    ['echo "$(git diff --stat "$(git rev-parse "HEAD")")" && git diff', 0],
    ['git log --format="%an \\"%s\\""', 0],
    ['echo "${x:-"}"}" ; git status', 0],
  ]);
});

test('what a `$(…)` holds that only a command reads is read as one: `$\'\\\'\'` is one ANSI-C string, `((1<<2))` is no heredoc, so the quoted body after the substitution stays data', () => {
  rows([
    [`echo $(echo $'\\''); cat <<'EOF'\n${WRITE}\nEOF`, 0],
    [`echo "$(echo $'\\'')"; cat <<'EOF'\n${WRITE}\nEOF`, 0],
    [`echo $(echo $'\\''); ${WRITE}`, 2],
    [`echo $( ((1<<2))\n true )\ncat <<'EOF'\n${WRITE}\nEOF`, 0],
    [`echo $( ((1<<2))\n true )\n${WRITE}`, 2],
  ]);
});

test('a backquoted span that holds an escaped backquote is read as the shells read it: its content is `echo \\`W\\`` → `echo `W``, a write one level down (inside `$(…)` in a string it was refused by 1.15.1)', () => {
  rows([
    [`echo "$(echo \`echo \\\`${WRITE}\\\`\`)"`, 2],
    [`echo "$(\`echo \\\`${WRITE}\\\`\`)"`, 2],
    [`echo "$(echo \`echo \\\`git log -1\\\`\`)"`, 0],
    [`echo "$(\`echo \\\`git log -1\\\`\`)"`, 0],
  ]);
});

test('PRE-EXISTING at 1.15.1, outside T2: a top-level backquoted span that holds an escaped backquote runs the write one level down', () => {
  rows([
    [`echo \`echo \\\`${WRITE}\\\`\``, 2],
    [`echo $(echo \`echo \\\`${WRITE}\\\`\`)`, 2],
    [`echo \`echo \\\`git log -1\\\`\``, 0],
  ]);
});

test('a word that is only a substitution costs one level past the depth limit, a word with text around it does not: five `eval "$(echo …)"` levels around `$(echo gi)t commit` are refused, five strings that are only a backquote or a `$(…)` pass', () => {
  let nest = 'eval "$(echo gi)t commit -m x"'; // both shells run git: `$(echo gi)t` is the word `git`
  for (let level = 1; level < 5; level++) nest = `eval "$(echo ${nest})"`;
  rows([
    [nest, 2, ' — a command substitution where git, its subcommand or a deciding argument goes is not read'],
    [`echo "$(echo "$(echo "$(echo "$(echo "\`echo a\`")")")")"`, 0],
    [`echo "$(echo "$(echo "$(echo "$(echo "$(echo a)")")")")"`, 0],
  ]);
});
