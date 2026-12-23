/**
 * omelette-fleet :: test/guard-pass-2-t3.test.mjs
 * 1.17.0, xargs and find (the guard's second pass, T3): the names a here-string or a heredoc hands xargs, the names a
 * find prints into `xargs <writer>`, a find xargs runs, and a shell's `-c` script an `-exec` of find runs. The rendered
 * guard is fired as Claude Code fires it — a child process, the event on stdin, exit 2 refuses — from a project whose
 * `.omelette/` holds curated files, as the main session and as the guarded roles, and every refused command stands
 * beside a control that passes. Each spec row removed .omelette/backlog.md when run on 2026-12-16 (the spec's probes);
 * the other forms are named in the guard's comments with what was run for them.
 * The events of a table share one process (fixtures/guard-batch.mjs); every other row starts a guard of its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const B = '.omelette/backlog.md';
const D = '.omelette/decisions.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';
const HISTORY = `${CODER} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;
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

/** The guard started as a process for each event, as Claude Code starts it: the rows of one test go this way, the rest to one process. */
const started = (path, events, options) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', timeout: 30000, ...options });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** Each row `[command, sentence]` fired from the project as `agent` (none: the main session): '' passes in silence. */
function rows(s, agent, list, answer = guardBatch) {
  const events = list.map(([command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) }));
  const answers = answer(s.guard, events, { cwd: s.proj, env: s.env });
  for (const [i, [command, sentence]] of list.entries()) {
    const r = answers[i];
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal(r.stderr.trim(), sentence, JSON.stringify(command));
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

// The release's fix dispatch (C), each row run on 2026-12-17 with real find, xargs and rm under bash 3.2 and zsh 5.9
// (fix-c-result.txt, fix-c2-result.txt, fix-c-reviewer-row.txt): each refused row removed or changed the backlog, each
// control left it, save the rows whose comment says otherwise.
test('release fix C1: a writer that writes the name found behind any prefix, or under it, writes what the find reaches', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['find .omelette | xargs -I{} rm -f {}/backlog.md', CURATED(B)],
    ['find . -name .omelette | xargs -I{} rm -f {}/backlog.md', CURATED(B)],
    ['find .omelette -name backlog.md | xargs -I{} rm .omelette/../{}', CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec rm ./{} \;`, CURATED(B)],
    [String.raw`find . -name .omelette -exec rm -f {}/backlog.md \;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}x}$1"' _ {} \\;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'f={}; rm "$f"' \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'rm -f "$1"/backlog.md' _ {} \;`, CURATED(B)], // the find hands `.omelette` itself
    [String.raw`find . -name .omelette -exec sh -c 'rm -f "$1"/backlog.md' _ {} \;`, CURATED(B)],
    ['find src | xargs -I{} rm -f {}/x.tmp', ''],
    [String.raw`find src -name '*.js' -exec rm ./{} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'f={}; echo "$f"' \;`, ''],
    ["find src -name '*.js' | xargs -I{} cp {} {}.orig", ''],
  ]);
});

test('release fix C2–C3: a find xargs runs keeps its entry beside another xargs of the group, and a heredoc the guard cannot end hands xargs every line after it', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['{ echo .omelette | xargs -I{} find {} -delete; echo ok | xargs rm; }', CURATED(B)],
    ['{ echo src | xargs -I{} find {} -delete; echo ok | xargs rm; }', ''],
    [`xargs rm <<EOF$$\n${B}\nEOF$$`, CURATED(B)],
    ['xargs rm <<EOF$$\nsrc/a.js\nEOF$$', ''],
    ['xargs rm < list.txt', ''], //                          names in a file: the residual (spec, ruling 4)
  ]);
});

test('release fix C4–C6: a shell whose words the walk cannot place writes every name it is handed; a script\'s xargs is handed them all; a length names nothing', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec zsh -0c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash --rcfile -c --init-file true -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec zsh -c -onoglob 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh +c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec zsh -0c 'echo "$1"' _ {} \;`, CURATED(B)], // the cost: the backlog stays
    [String.raw`find . -name '*.js' -exec sh -c 'wc -l "$1"' _ {} \;`, ''],
    [String.raw`find src -exec zsh -0c 'rm "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh +c 'echo "$1"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'printf "%s\n" /dev/null "$1" | xargs cp' _ {} \;`, CURATED(B)],
    [String.raw`find src -name a.js -exec sh -c 'printf "%s\n" /dev/null "$1" | xargs cp' _ {} \;`, ''],
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}#1}"' _ {} \;`, ''], //           rm the length: the release's one loosening
    [`find .omelette -name backlog.md -exec sh -c 'n=${BRACE}#1}; rm "$n"' _ {} \;`, ''],
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}1%.bak}"' _ {} \;`, CURATED(B)],
  ]);
});

// Fix round 1 of the release fix, R1: a reader handed 200 000 words. Spread into one call, they threw a RangeError on
// Node 20, the guard answered 0, and the command behind them ran (round1-r1-result.txt). Each refusal is the command
// behind the words; the words alone pass to the main session.
const MANY = 200000;
const many = (word) => Array(MANY).fill(word).join(' ');

test('fix round 1, R1: the names a here-string hands xargs, 200 000 of them, and the command behind them is still read', () => {
  const s = sandbox();
  rows(s, undefined, [[`xargs rm <<< '${many('a')}'; rm ${B}`, CURATED(B)], [`xargs rm <<< '${many('a')}'`, '']]);
  rows(s, CODER, [[`xargs rm <<< '${many('a')}'; git commit -m x`, HISTORY]]);
});

test('fix round 1, R1: a heredoc the guard cannot end hands xargs 200 000 words, and the command behind them is still read', () => {
  const s = sandbox();
  rows(s, undefined, [[`xargs rm <<EOF$$\n${many('a')}\nEOF$$\nrm ${B}`, CURATED(B)], [`xargs rm <<EOF$$\n${many('a')}\nEOF$$`, '']]);
  rows(s, CODER, [[`xargs rm <<EOF$$\n${many('a')}\nEOF$$\ngit commit -m x`, HISTORY]]);
});

test('fix round 1, R1: a -c script whose writer is handed 200 000 positionals, and the command behind it is still read', () => {
  const s = sandbox();
  rows(s, undefined, [[`find src -exec sh -c 'rm ${many('"$1"')}' _ {} \; ; rm ${B}`, CURATED(B)], [`find src -exec sh -c 'rm ${many('"$1"')}' _ {} \;`, '']]);
  rows(s, CODER, [[`find src -exec sh -c 'rm ${many('"$1"')}' _ {} \; ; git commit -m x`, HISTORY]]);
});

test('fix round 1, R1: a -c script whose xargs hands its writer 200 000 placeholders, and the command behind it is still read', () => {
  const s = sandbox();
  rows(s, undefined, [[`find src -exec sh -c 'echo "$1" | xargs -I% rm ${many('%')}' _ {} \; ; rm ${B}`, CURATED(B)], [`find src -exec sh -c 'echo "$1" | xargs -I% rm ${many('%')}' _ {} \;`, '']]);
  rows(s, CODER, [[`find src -exec sh -c 'echo "$1" | xargs -I% rm ${many('%')}' _ {} \; ; git commit -m x`, HISTORY]]);
});

// Fix round 1 of the release fix, C1 and C3: each refused row removed or emptied the backlog in bash 3.2 and zsh 5.9
// with real find, xargs, rm, cp and sh on 2026-12-17 (round1-c1-result.txt, round1-p12-result.txt); each control left it.
test('fix round 1: what holds the name in a script — a variable set from it, a for over the names, a substitution — is the name', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -exec sh -c 'for f in "$@"; do rm "$f/backlog.md"; done' _ {} +`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'f=$1; g=$f; rm "$g/backlog.md"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'f=$(dirname "$1"); rm "$f/backlog.md"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec rm -f {}$x/backlog.md \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec rm -f {}$x.bak \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'f=$1; rm -f "$f.bak"' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'f=$1; rm -f "$TMPDIR/x"' _ {} \;`, ''],
    [String.raw`find .omelette -exec sh -c 'f=$1; rm -f '\''$f'\''/backlog.md' _ {} \;`, ''], // `$f` inside '…' is literal
  ]);
});

test('fix round 1: a heredoc the guard cannot end hands xargs every line after it, a later heredoc\'s included, and with its line continuations joined', () => {
  const s = sandbox();
  rows(s, undefined, [
    [`cat <<EOF$$ >/dev/null\nhi\nEOF$$\nxargs rm <<END\n${B}\nEND`, CURATED(B)],
    ['xargs rm <<EOF$$\n.omelette/back\\\nlog.md\nEOF$$', CURATED(B)],
    ['cat <<EOF$$ >/dev/null\nhi\nEOF$$\nxargs rm <<END\nsrc/a.js\nEND', ''],
    ['xargs rm <<EOF$$\nsrc/a\\\n.js\nEOF$$', ''],
  ]);
});

test('fix round 1, its accepted cost: a path behind the name is written under every directory the find can print, whatever it ends in', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find . -type d -exec rm -f {}/.DS_Store \;`, CURATED(B)], // both shells leave the backlog
    ['find . -type d | xargs -I{} rm -f {}/.DS_Store', CURATED(B)],
    [String.raw`find src -type d -exec rm -f {}/.DS_Store \;`, ''],
  ], started);
});

// Fix round 2 of the release fix, B: inputs whose cost grew faster than the command (round2-clock-base.txt,
// round2-clock-new.txt; run 2026-12-17). A guard past its clock or its heap lets the command run, so the CPU time of each
// row is held against a control of plain words as long as it, or against the row itself at half the size, in one process.
/** The guard's answers to `commands` from the project as the main session, with the CPU time each took. */
const timed = (s, commands) => guardBatch(s.guard, commands.map((command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command } })), { cwd: s.proj, env: s.env })
  .map((r) => ({ status: r.status, err: r.stderr.trim(), ms: r.cpuMs }));
/** Plain words as long as `command`, then the same write: what reading that much text costs here. */
const control = (command) => `echo ${'a '.repeat(command.length >> 1)}; rm ${B}`;
const seq = (n, f, sep = ' ') => Array.from({ length: n }, (_, i) => f(i)).join(sep);
const TOO_DEEP = 'main thread: command too deep to read (over 1 MiB of bracket scanning) — split it, or write the file with Write';

test('fix round 2, B: a heredoc behind one the guard cannot end, a positional braced many times, a line of many blanks and a long option cluster cost what their length does', () => {
  const s = sandbox();
  for (const command of [
    `xargs rm <<E$$ ${'<<a '.repeat(2000)}\nE$$\n${'a\n'.repeat(2000)}; rm ${B}`, //  the tree before: past 30 s at twice this
    `find /dev/null -exec sh -c 'x=${'\\${1'.repeat(40000)}' _ {} \\; ; rm ${B}`, // 2.4 s
    `xargs rm <<< 'a${' '.repeat(80000)}a'; rm ${B}`, //                              2.6 s
    `find /dev/null -exec sh -c${'c'.repeat(60000)}1 \\; ; rm ${B}`, //              0.6 s at 40 000, four times 20 000's
  ]) {
    const [plain, r] = timed(s, [control(command), command]);
    assert.equal(r.status, 2, r.err);
    assert.equal(r.err, CURATED(B));
    assert.ok(r.ms < 10 * plain.ms, `${r.ms.toFixed(0)} ms of CPU against the control's ${plain.ms.toFixed(0)} ms: ${command.slice(0, 50)}…`);
  }
});

test('fix round 2, B: the names a heredoc behind one the guard cannot end hands many commands, and many names or words against many placeholders, are spent from one allowance', () => {
  const s = sandbox();
  const rows = [
    (n) => `cat <<E$$ >/dev/null\nE$$\n${seq(n, (i) => `xargs rm <<a${i}\nn${i}\na${i}`, '\n')}\nrm ${B}`, // the tree before: 8.6 s, then out of heap
    (n) => `xargs -I{} rm ${seq(n, (i) => `{}${i}`)} <<< '${seq(n, (i) => `a${i}`)}'; rm ${B}`, //            out of heap, HEAD's too
    (n) => `echo ${seq(n, (i) => `a${i}`)} | xargs -I{} rm ${seq(n, (i) => `{}${i}`)}; rm ${B}`, //            out of heap, main's too
  ];
  for (const row of rows) {
    const [half, r] = timed(s, [row(750), row(1500)]);
    for (const answer of [half, r]) assert.equal(answer.err, TOO_DEEP);
    assert.ok(r.ms < 3 * half.ms, `${r.ms.toFixed(0)} ms of CPU against ${half.ms.toFixed(0)} ms at half the size: ${row(2).slice(0, 50)}…`);
  }
});

// Fix round 3 of the release fix, 2–3 (re3-result.txt, round3-clock-result.txt, run 2026-12-17; the times are the tree
// before it): a name built of many placeholders cost its length where one pair was spent, and every `-I` was read
// against every word xargs runs, where xargs replaces the last one.
test('fix round 3: a name built of many placeholders is spent as long as it is, and many -I options cost what their length does', () => {
  const s = sandbox();
  const forms = [
    [(n) => `xargs -I{} rm ${'{}'.repeat(n)} <<< '${seq(n, (i) => `b${i}`)}'; rm ${B}`, TOO_DEEP], //   4.3 s at 6 000, 1.16.0 0.6 s
    [(n) => `echo ${seq(n, (i) => `b${i}`)} | xargs -I{} rm ${'{}'.repeat(n)}; rm ${B}`, TOO_DEEP], //   3.0 s at 6 000, 1.16.0 2.6 s
    [(n) => `echo x | xargs ${seq(n, (i) => `-Ia${i}`)} rm ${seq(n, (i) => `b${i}`)}; rm ${B}`, CURATED(B)], // 9.5 s at 8 000
    [(n) => `find /dev/null -exec sh -c 'echo x | xargs ${seq(n, (i) => `-Ia${i}`)} rm ${seq(n, (i) => `b${i}`)} "$1"' _ {} \\; ; rm ${B}`, CURATED(B)], // 2.4 s at 6 000
  ];
  for (const [form, sentence] of forms) {
    const [half, r] = timed(s, [form(3000), form(6000)]);
    for (const answer of [half, r]) assert.equal(answer.err, sentence);
    assert.ok(r.ms < 3 * half.ms, `${r.ms.toFixed(0)} ms of CPU against ${half.ms.toFixed(0)} ms at half the size: ${form(2).slice(0, 50)}…`);
  }
});

// Fix round 3 of the release fix, 4: each refused row removed the backlog in bash 3.2 and zsh 5.9 on 2026-12-17
// (round3-d1-result.txt); each control left it (round3-ctl-result.txt).
test('fix round 3: a variable set behind a case pattern\'s `)` from a substitution that names the name is the name', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -exec sh -c 'case x in (x) f=$(dirname "$1/x");; esac; rm "$f/backlog.md"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -exec sh -c 'case x in x)f=$(echo "$1");; esac; rm "$f/backlog.md"' _ {} \;`, CURATED(B)],
    [String.raw`find src -exec sh -c 'case x in (x) f=$(dirname "$1/x");; esac; rm "$f/backlog.md"' _ {} \;`, ''],
    [String.raw`find src -exec sh -c 'case x in x)f=$(echo "$1");; esac; rm "$f/backlog.md"' _ {} \;`, ''],
  ]);
});

// Fix round 3 of the release fix, 2, pinned apart from the xargs word's own placeholders: 256 of them against 1 000
// names of 32 characters a here-string hands build 9 MB from the names alone; the word's own pairs spend about 4 000.
test('fix round 3: each name an input hands is spent by what it builds', () => {
  const s = sandbox();
  const names = (n) => seq(n, (i) => `${'n'.repeat(28)}${String(i).padStart(4, '0')}`);
  rows(s, undefined, [
    [`xargs -I{} rm ${'{}'.repeat(256)} <<< '${names(1000)}'; rm ${B}`, TOO_DEEP],
    [`xargs -I{} rm ${'{}'.repeat(256)} <<< '${names(100)}'; rm ${B}`, CURATED(B)],
  ]);
});

// Fix round 4 of the release fix, 1 (round4-j-result.txt; run 2026-12-17, macOS xargs, the line `hi`: `-J b echo a`
// prints `a hi`, `-J b echo xb` prints `xb hi`, `-Ia -J b echo a` prints `a hi`): a last `-J` that no word of the
// command is appends the names, as an xargs with no placeholder does. Each refused row removed the backlog in bash 3.2
// and zsh 5.9, the `mv` row moved it away, and the other controls left it.
test('fix round 4: a last -J that no word of the command is appends the names', () => {
  const s = sandbox();
  const script = (inner, from = '.omelette -name backlog.md') => `find ${from} -exec sh -c '${inner}' _ {} \\;`;
  rows(s, undefined, [
    [`echo ${B} | xargs -J b rm a`, CURATED(B)], //            1.16.0 passes it too
    [`echo ${B} | xargs -J b -J c rm a b`, CURATED(B)],
    [`echo ${B} | xargs -J b rm xb`, CURATED(B)], //           a word that holds it is not it
    [`xargs -Ia -J b rm a <<< ${B}`, CURATED(B)],
    [script('echo "$1" | xargs -J b rm a'), CURATED(B)],
    [script('echo "$1" | xargs -Ia -J b rm a'), CURATED(B)],
    [`echo ${B} | xargs -J b mv b src/`, ''], //               the word that is it takes the names: moved away
    [`echo src/a.js | xargs -J b rm a`, ''],
    [script('echo "$1" | xargs -J b rm a', 'src'), ''],
  ]);
});

// Fix round 4 of the release fix, 2 (re4-result.txt, round4-cost-result.txt): a name that lands in a directory builds
// the directory and the name — `xargs -I{} cp {} <D>/ <<< 'b0 … b2999'`, D of 35 000 characters, took 8.7 s where a
// pair was spent by the name alone — and a glob word is built once more for each of its spellings: one in 2 048
// spellings against `rm <D>/{}`, D of 50 000, took 6.4 s, 1.16.0 4.9 s; and a name a here-string hands builds a glob
// word of the command with its spellings, in each pipeline that hands it: 2 048 spellings in 1 500 pipelines took
// 5.6 s (run 2026-12-17). Past the allowance the command is refused whole.
test('fix round 4: a pair is spent by all it builds — the directory a name lands in, and each spelling of a glob word', () => {
  const s = sandbox();
  const dir = 'd'.repeat(35000);
  const names = seq(300, (i) => `b${i}`);
  // `[a]` and ten `*`, each quoted or not: one word, a pattern for each spelling
  const spellings = (n, before = '') => seq(n, (m) => `${before}[a]${Array.from({ length: 10 }, (_, k) => ((m >> k) & 1 ? '\\*' : '*')).join('')}`);
  const handing = (n) => Array(n).fill(`xargs -I{} rm P{} <<< '[a]**********'`).join('; ');
  rows(s, undefined, [
    [`xargs -I{} cp {} ${dir}/ <<< '${names}'; rm ${B}`, TOO_DEEP], //                   a directory operand
    [`xargs mv -t ${dir} <<< '${names}'; rm ${B}`, TOO_DEEP], //                         -t
    [`echo ${names} | xargs -I{} cp {} ${dir}/; rm ${B}`, TOO_DEEP], //                  the pipeline's words
    [`echo ${seq(300, (i) => `b[${i}]`)} | xargs -I{} cp {} ${dir}/; rm ${B}`, TOO_DEEP], // zsh's landing of a glob
    [`echo ${spellings(1024)} | xargs -I{} rm ${'d'.repeat(10000)}/{}; rm ${B}`, TOO_DEEP],
    [`echo ${spellings(1024, 'P')}; ${handing(500)}; rm ${B}`, TOO_DEEP], //            the spellings of what a name builds
    [`xargs -I{} cp {} ${'d'.repeat(30)}/ <<< '${names}'; rm ${B}`, CURATED(B)],
    [`echo ${spellings(8)} | xargs -I{} rm ${'d'.repeat(30)}/{}; rm ${B}`, CURATED(B)],
    [`echo ${spellings(8, 'P')}; ${handing(8)}; rm ${B}`, CURATED(B)],
  ]);
});
