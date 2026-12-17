/**
 * omelette-fleet :: test/guard-pass-2-t3.test.mjs
 * 1.17.0, xargs and find (the guard's second pass, T3): the names a here-string or a heredoc hands xargs, the names a
 * find prints into `xargs <writer>`, a find xargs runs, and a shell's `-c` script an `-exec` of find runs. The rendered
 * guard is fired as Claude Code fires it — a child process, the event on stdin, exit 2 refuses — from a project whose
 * `.omelette/` holds curated files, as the main session and as the guarded roles, and every refused command stands
 * beside a control that passes. Each spec row removed .omelette/backlog.md when run on 2026-12-16 (the spec's probes);
 * the other forms are named in the guard's comments with what was run for them.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const B = '.omelette/backlog.md';
const D = '.omelette/decisions.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';
const HISTORY = `${CODER} never commits, merges, rebases, pushes, stashes, tags, branches or opens worktrees; report instead`;
const TREE = `${CODER} never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead`;
const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';

/** The guard as `rules --hooks` writes it; `proj` holds every curated file. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t3-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'decisions.md'), '# decisions\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  writeFileSync(join(proj, 'src', 'a.js'), 'x\n');
  return { guard, proj, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

/** Each row `[command, sentence]` fired from the project as `agent` (none: the main session): '' passes in silence. */
function rows(s, agent, list) {
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: s.proj, timeout: 20000, env: s.env });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), sentence, JSON.stringify(command));
  }
}

test('rule 1: the names a here-string or a heredoc hands xargs are read as the pipeline\'s words are', () => {
  const s = sandbox();
  rows(s, undefined, [
    [`xargs rm <<< ${B}`, CURATED(B)],
    [`xargs rm <<EOF\n${B}\nEOF`, CURATED(B)],
    [`xargs -I{} rm {} <<< ${B}`, CURATED(B)],
    [`xargs rm <<< "src/a.js ${B}"`, CURATED(B)], //            xargs splits the line at blanks
    [`xargs rm <<< "'${B}'"`, CURATED(B)], //                   …and takes its quotes off
    [`xargs rm <<-EOF\n\t${B}\n\tEOF`, CURATED(B)],
    [`xargs rm <<'EOF'\n  ${D}\nEOF`, CURATED(D)], //          leading blanks off
    ['xargs rm <<< src/a.js', ''],
    ['xargs rm <<EOF\nsrc/a.js\nEOF', ''],
    [`xargs cat <<< ${B}`, ''], //                              no writer
    ['xargs rm < list.txt', ''], //                             names in a file: the residual (spec, ruling 4)
  ]);
});

test('rule 2: the names a find prints into xargs <writer> are read as find … -delete reads them', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['find .omelette -name backlog.md | xargs rm', CURATED(B)],
    ['find .omelette -name backlog.md -print0 | xargs -0 rm', CURATED(B)],
    ["find . -name '*.md' | xargs rm", CURATED(B)],
    ["find .omelette -name backlog.md | xargs sed -i '' s/a/b/", CURATED(B)],
    ['find . -name .omelette | xargs rm -rf', CURATED(B)], //    a recursive writer takes what lies under the name
    ['find . -type d -name .omelette | xargs rm -rf', CURATED(B)],
    ["find . -print -name '*.js' | xargs rm", CURATED(B)], //   a test after -print narrows nothing it printed
    ["find src -name '*.js' | xargs rm", ''],
    ["find . -name '*.js' | xargs rm", ''],
    ["find . -name '*.js' -print | xargs rm", ''],
    ['find . -name __pycache__ | xargs rm -rf', ''],
    ['find . -name .omelette | xargs rm', ''], //                rm refuses a directory without -r
    ['find .omelette -name backlog.md | xargs cat', ''],
    ["find .omelette -name 'ledger-*.md' | xargs -I{} mv {} .omelette/archive/", ''], // the way out
  ]);
});

test('rule 3: a find xargs runs takes a word of the pipeline as its start point; a placeholder is one name', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['echo .omelette | xargs -I{} find {} -delete', CURATED(B)],
    ['echo .omelette | xargs -I{} find {} -exec rm {} +', CURATED(B)],
    ["echo . | xargs -I{} find {} -name '*.md' -delete", CURATED(B)],
    ['echo .omelette | xargs -I{} git -C {} clean -fdx', CURATED(B)], // the directory through the placeholder into -C
    ['echo .omelette | xargs -J% git -C % clean -fdx', CURATED(B)],
    ['echo src | xargs -I{} find {} -delete', ''],
    ["echo . | xargs -I{} find {} -name '*.js' -delete", ''],
    ["echo '.omelette -delete' | xargs find", ''], //         the action on xargs' input: the residual (spec, ruling 4)
    ['echo src | xargs -I{} git -C {} clean -fdx', ''],
    ['echo .omelette | xargs -I{} git -C {} clean -fd', ''], // no x
  ]);
});

test('rule 4: a writer of a positional in a shell\'s -c script run by -exec writes what the find reaches', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash -c 'rm "$0"' {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec zsh -c 'rm $1' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec dash -c 'rm $*' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'rm "$@"' _ {} +`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -execdir sh -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -ok sh -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -ec 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c ': > "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find . -name .omelette -exec sh -c 'rm -rf "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'echo "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'echo x >> "$1"' _ {} \;`, ''], // an append
    [String.raw`find .omelette -name backlog.md -exec sh -c 'cp "$1" /tmp/x' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'mv "$1" .omelette/archive/' _ {} \;`, ''],
    [String.raw`find src -name '*.js' -exec sh -c 'rm "$1"' _ {} \;`, ''],
    [String.raw`find . -name .omelette -exec sh -c 'rm "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh script.sh {} \;`, ''], // a script file: not read
  ]);
});

test('a guarded role: the curated sentence where the git rule passes, the git rule\'s where it refuses, and the fence as before', () => {
  const s = sandbox();
  rows(s, CODER, [
    [`xargs rm <<< ${B}`, CURATED(B)],
    ['find .omelette -name backlog.md | xargs rm', CURATED(B)],
    ['echo .omelette | xargs -I{} find {} -delete', CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [`xargs rm <<< ${B}; git commit -m x`, HISTORY],
    ['find .omelette -name backlog.md | xargs rm; git commit -m x', HISTORY],
    [String.raw`find . -type d -delete -exec sh -c 'rm -r "$1"' _ {} \; ; git commit -m x`, HISTORY],
    ['echo .omelette | xargs -I{} git -C {} clean -fdx', TREE],
    ["echo '*.md' | xargs git clean -fdx", TREE],
  ]);
  rows(s, 'omelette-reviewer', [
    ['find .omelette -name backlog.md | xargs rm', FENCE],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find src -exec sh -c 'rm "$1"' _ {} \;`, ''], //  the fence reads no script, as before
  ]);
});

// Fix round 1 (the session's findings R1–R7, run 2026-12-17 with real find, xargs and rm under bash 3.2 and zsh 5.9:
// each refused row removed or emptied the backlog).
const BRACE = '${'; // a template literal below must not read `${1}` as its own

test('R1: a here-string or a heredoc on any member of the pipeline, or on the group that holds the xargs', () => {
  const s = sandbox();
  rows(s, undefined, [
    [`cat <<< ${B} | xargs rm`, CURATED(B)],
    [`cat <<EOF | xargs rm\n${B}\nEOF`, CURATED(B)],
    [`{ xargs rm; } <<< ${B}`, CURATED(B)],
    ['cat <<< src/a.js | xargs rm', ''],
    ['{ xargs rm; } <<< src/a.js', ''],
  ]);
});

test('R2: a placeholder or a positional behind a run of ./ is the name', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['find .omelette -name backlog.md | xargs -I{} rm ./{}', CURATED(B)],
    ['find .omelette -name backlog.md | xargs -I{} rm ././{}', CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "./$1"' _ {} \;`, CURATED(B)],
    ['find .omelette -name backlog.md | xargs -I{} rm {}.bak', ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1.bak"' _ {} \;`, ''],
  ]);
});

test('R3: a find that xargs or a -c script runs on the name writes beneath it', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['find . -name .omelette | xargs -I% find % -delete', CURATED(B)],
    ['find . -name .omelette | xargs -I% find % -exec rm {} +', CURATED(B)],
    [String.raw`find . -name .omelette -exec sh -c 'find "$1" -delete' _ {} \;`, CURATED(B)],
    ["find . -name .omelette | xargs -I% find % -name '*.md'", ''], //     no action
    ['find . -name src | xargs -I% find % -delete', ''],
    [String.raw`find . -name src -exec sh -c 'find "$1" -delete' _ {} \;`, ''],
  ]);
});

test('R4: the braced spelling of a positional is the positional', () => {
  const s = sandbox();
  rows(s, undefined, [
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}1}"' _ {} \\;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c 'rm ${BRACE}1}' _ {} \\;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec bash -c 'rm "${BRACE}0}"' {} \\;`, CURATED(B)],
    [`find .omelette -exec sh -c 'rm "${BRACE}@}"' _ {} +`, CURATED(B)],
    [`find .omelette -exec sh -c 'rm "${BRACE}*}"' _ {} +`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c ': > "${BRACE}1}"' _ {} \\;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}1}.bak"' _ {} \\;`, ''],
    [`find .omelette -name backlog.md -exec sh -c 'echo "${BRACE}1}"' _ {} \\;`, ''],
  ]);
});

test('R5: the script past a lone -, past a long option with a value, and read after -c where the options cannot be placed', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec bash -c - 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash --rcfile /dev/null -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash --init-file /dev/null -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash -c - 'echo "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec bash --rcfile /dev/null script.sh {} \;`, ''], // no -c: a script file
  ]);
});

test('R6: ksh runs its -c script as the four shells do', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec ksh -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec ksh -c 'echo "$1"' _ {} \;`, ''],
  ]);
});

test('R7: a script that reads the names found writes what the find reaches through an expansion the guard does not perform', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec sh -c 'for f; do rm "$f"; done' _ {} +`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'for f do rm "$f"; done' _ {} +`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'for f in "$@"; do rm "$f"; done' _ {} +`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'x=$1; rm "$x"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$(echo $1)"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "` + '`echo $1`' + String.raw`"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'x=$1; : > "$x"' _ {} \;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}1%.bak}"' _ {} \\;`, CURATED(B)], // a positional under an operator
    [String.raw`find .omelette -name backlog.md -exec sh -c 'echo "$1" | xargs rm' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'for f; do echo "$f"; done' _ {} +`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm -f "$1.bak"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'mv "$1" "$1.bak"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'echo "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'echo "$1"; rm /tmp/x' _ {} \;`, ''], // a literal operand
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$x"' _ {} \;`, ''], //            reads no name found
    [String.raw`find .omelette -name backlog.md -exec sh -c 'for f in *.tmp; do rm "$f"; done' _ {} \;`, ''],
    [String.raw`find src -exec sh -c 'for f; do rm "$f"; done' _ {} +`, ''],
  ]);
});

test('R1–R7, a guarded role: the curated sentence, the git rule\'s where it refuses, and the fence as before', () => {
  const s = sandbox();
  rows(s, CODER, [
    [`cat <<< ${B} | xargs rm`, CURATED(B)],
    ['find .omelette -name backlog.md | xargs -I{} rm ./{}', CURATED(B)],
    ['find . -name .omelette | xargs -I% find % -delete', CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec ksh -c 'for f; do rm "$f"; done' _ {} +`, CURATED(B)],
    [`cat <<< ${B} | xargs rm; git commit -m x`, HISTORY],
    [String.raw`find .omelette -name backlog.md -exec bash -c - 'rm "./$1"' _ {} \; ; git commit -m x`, HISTORY],
    ['find . -name .omelette | xargs -I% find % -delete; git clean -fdx', TREE],
  ]);
  rows(s, 'omelette-reviewer', [
    [`cat <<< ${B} | xargs rm`, FENCE], //                                  the fence reads every xargs writer, as before
    ['find . -name .omelette | xargs -I% find % -delete', FENCE],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'x=$1; rm "$x"' _ {} \;`, CURATED(B)],
    [String.raw`find src -exec sh -c 'for f; do rm "$f"; done' _ {} +`, ''], // the fence reads no script, as before
  ]);
});
