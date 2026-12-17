/**
 * omelette-fleet :: test/tester-guard-pass-2-t3.test.mjs
 * 1.17.0 T3 (spec .omelette/specs/2026-12-16-guard-pass-2-design.md, "T3. xargs and find"), what
 * test/guard-pass-2-t3.test.mjs leaves unpinned: a name composed around a placeholder from a here-string or a heredoc
 * (`-I{} rm .omelette/{}`), a `git clean` and a find that xargs hands such a name, a heredoc line the shell joins, and
 * the positional of an `-exec sh -c` script spelled with braces (`${1}`, `${@}`), which the shell expands as `$1` and
 * `$@` and which removed .omelette/backlog.md when run (bash 3.2 and zsh 5.9, 2026-12-17). The rendered guard is fired
 * as Claude Code fires it: a child process, the event on stdin, exit 2 refuses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const B = '.omelette/backlog.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';
const TREE = `${CODER} never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead`;
const BRACE = '${'; // a template literal below must not read `${1}` as its own

function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t3-tester-')));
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
  const wrong = [];
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: s.proj, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd: s.proj, timeout: 20000, env: s.env });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    const said = (r.stderr || '').trim();
    if (r.status !== (sentence ? 2 : 0) || said !== sentence) wrong.push(`${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${said || '(silent)'}`);
  }
  assert.deepEqual(wrong, [], 'rows the guard answered otherwise than the spec');
}

test('rule 1: a name composed around a placeholder, and a git clean or a find handed a name, from a here-string or a heredoc', () => {
  const s = sandbox();
  rows(s, undefined, [
    [`xargs -I{} rm .omelette/{} <<< backlog.md`, CURATED(B)],
    [`xargs -I{} rm {}/backlog.md <<< .omelette`, CURATED(B)],
    [`xargs -I{} rm .omelette/{} <<EOF\nbacklog.md\nEOF`, CURATED(B)],
    [`xargs -I{} find {} -delete <<< .omelette`, CURATED(B)],
    [`xargs -I{} git -C {} clean -fdx <<< .omelette`, CURATED(B)],
    [`xargs git clean -fdx <<< '*.md'`, CURATED(B)], //                       a pathspec the guard cannot place: read as `.`
    [`xargs git clean -fdx <<EOF\n:/\nEOF`, CURATED(B)],
    [`xargs rm <<EOF\n.omelette/\\\nbacklog.md\nEOF`, CURATED(B)], //          an unquoted heredoc joins `\`+newline
    [`xargs -I{} rm .omelette/{} <<< src/a.js`, ''],
    [`xargs -I{} find {} -delete <<< src`, ''],
    [`xargs -I{} git -C {} clean -fdx <<< src`, ''],
    [`xargs git clean -fdx <<< src`, ''],
    [`xargs git clean -n -fdx <<< '*.md'`, ''],
  ]);
  rows(s, CODER, [
    [`xargs git clean -fdx <<< '*.md'`, TREE], //                              the git rule's sentence answers a clean first
    [`xargs -I{} git -C {} clean -fdx <<< .omelette`, TREE],
    [`xargs -I{} rm .omelette/{} <<< backlog.md`, CURATED(B)],
  ]);
});

test('rule 4: a positional spelled with braces is the positional, as the shell expands it', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm "$1"' _ {} \;`, CURATED(B)], // the spelling the spec lists
    [`find .omelette -name backlog.md -exec sh -c 'rm "${BRACE}1}"' _ {} \\;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c 'rm ${BRACE}1}' _ {} \\;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec bash -c 'rm "${BRACE}0}"' {} \\;`, CURATED(B)],
    [`find .omelette -exec sh -c 'rm "${BRACE}@}"' _ {} +`, CURATED(B)],
    [`find .omelette -exec sh -c 'rm "${BRACE}*}"' _ {} +`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c ': > "${BRACE}1}"' _ {} \\;`, CURATED(B)],
    [`find .omelette -name backlog.md -exec sh -c 'echo "${BRACE}1}"' _ {} \\;`, ''],
    [`find src -name '*.js' -exec sh -c 'rm "${BRACE}1}"' _ {} \\;`, ''],
  ]);
});

test('rule 2: every primary that prints is an action, a recursive writer takes the directories alone, a dry control passes', () => {
  const s = sandbox();
  rows(s, undefined, [
    ["find . -ls -name '*.js' | xargs rm", CURATED(B)], //            a test after -ls narrows nothing it listed
    ["find . -print0 -name '*.js' | xargs -0 rm", CURATED(B)],
    ['find . -type d | xargs rm -rf', CURATED(B)], //                  every directory, `.omelette` and what lies in it
    ['find .omelette -type d | xargs -n1 rm -r', CURATED(B)],
    ['find src -type d | xargs rm -rf', ''],
    ["find src -ls -name '*.js' | xargs rm", ''],
  ]);
});

test('rule 4: the options before -c, and a find that already writes as much; a literal path is no positional', () => {
  const s = sandbox();
  rows(s, undefined, [
    [String.raw`find .omelette -name backlog.md -exec bash -o pipefail -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash -O extglob -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash +o errexit -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec bash --norc -c 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -c -- 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find .omelette -name backlog.md -exec sh -xc 'rm "$1"' _ {} \;`, CURATED(B)],
    [String.raw`find . -name .omelette -exec tee {} \; -exec sh -c 'rm -rf "$1"' _ {} \;`, CURATED(B)], // the script's rm -r takes the directory, the first -exec's tee does not
    [String.raw`find .omelette ! -name x.md -exec sh -c 'rm "$1"' _ {} \;`, CURATED(B)], //      a negated name test selects what the script removes
    [String.raw`find .omelette -exec sh -c 'rm "$1"' _ {} \; -name x.md`, CURATED(B)], //          a test after the action narrows nothing
    [String.raw`find .omelette -name x.md -o -exec sh -c 'rm "$1"' _ {} \;`, CURATED(B)], //      an -o: the name test is not the whole selection
    ['echo . | xargs -I{} find {} -type d -delete', ''], //                                        directories alone: no file goes
    [String.raw`find .omelette -name x.md -exec sh -c 'rm /tmp/x' _ {} \;`, ''],
    [String.raw`find .omelette -name backlog.md -exec sh -c 'rm /tmp/x' _ {} \;`, ''], //        a literal operand writes nothing found
    ["echo src | xargs git clean -fdx -e '*.md'", ''], //                                        an exclude is no pathspec xargs hands on
  ]);
});

test('fix round 1: the operated positional, a run of ./ with many slashes, a restart at a cluster, the script an xargs runs', () => {
  const s = sandbox();
  const script = (text, tail = String.raw`_ {} \;`) => `find .omelette -name backlog.md -exec sh -c '${text}' ${tail}`;
  rows(s, undefined, [
    [script(`rm "${BRACE}@%x}"`, "_ {} +"), CURATED(B)], //                            an operator on `$@` / `$*` is still the names (run: removes)
    [script(`rm "${BRACE}*/x/y}"`, "_ {} +"), CURATED(B)],
    [script(`rm "${BRACE}@:1}"`, "_ {} +"), CURATED(B)],
    [String.raw`find .omelette -name backlog.md | xargs -I{} rm .//{}`, CURATED(B)], //  a run of `./` whose slashes are doubled
    [String.raw`find .omelette -name backlog.md -exec bash --rcfile /dev/null -xc 'rm "$1"' _ {} \;`, CURATED(B)], // the restart takes a cluster ending in c, not `-c` alone
    [script('echo "$1" | xargs -I{} rm ./{}'), CURATED(B)], //                          the xargs inside the script: a placeholder behind `./`
    [script('x=$1; rm ./$x'), CURATED(B)], //                                          an expansion behind `./`
    [script('rm "./$(echo $1)"'), CURATED(B)],
    [script('echo src/a.js | xargs rm'), ''], //                                        an xargs in a script that reads no name of the find
    [script('echo hi | xargs -I{} rm {}'), ''],
  ]);
});
