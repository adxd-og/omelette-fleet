/**
 * omelette-fleet :: test/guard-pass-2-t2.test.mjs
 * 1.17.0, git that writes a curated file (the guard's second pass, T2): a `git clean` that reaches an ignored
 * `.omelette/`, `--output` on any subcommand and `git archive -o`, `git bundle create`, and a `git config -f` that
 * writes. The rendered guard is fired as Claude Code fires it — a child process, the event on stdin, exit 2 refuses —
 * from a project whose `.omelette/` holds curated files, as the main session and as omelette-coder, and every refused
 * command stands beside a control that passes. A refused form removed or rewrote the backlog under git 2.38.1 and
 * Apple git 2.54 on 2026-12-16, each in a throwaway repository with `.omelette/` gitignored, unless its comment says
 * otherwise; a control left it as it was.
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
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';
const HISTORY = `${CODER} never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead`;
const CONFIG = `${CODER} never writes git config (a git config write, or an alias or include set with -c or --config-env); report instead`;
const TREE = `${CODER} never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead`;

/** The guard as `rules --hooks` writes it; `proj` holds every curated file, `bare` a `.omelette/` with none. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t2-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  const bare = join(root, 'bare');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), join(bare, '.omelette', 'reports'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'decisions.md'), '# decisions\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  writeFileSync(join(proj, 'src', 'a.js'), 'x\n');
  writeFileSync(join(bare, '.omelette', 'reports', 'r.md'), 'r\n');
  return { guard, proj, src: join(proj, 'src'), bare, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

/** The guard started as a process for each event, as Claude Code starts it: `rows` of one test go this way, the rest to one process. */
const started = (path, events, { cwd, env }) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20000, env });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** Each row `[command, sentence]` fired from `cwd` as `agent` (none: the main session): '' passes in silence. */
function rows(s, cwd, agent, list, answer = guardBatch) {
  const answers = answer(s.guard, list.map(([command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) })), { cwd, env: s.env });
  for (const [i, [command, sentence]] of list.entries()) {
    const r = answers[i];
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal(r.stderr.trim(), sentence, JSON.stringify(command));
  }
}

test('rule 1: a git clean that reaches .omelette/ under -x or -X is refused to the main session, and its controls pass', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    ['git clean -fdx', CURATED(B)],
    ['git clean -fdX', CURATED(B)],
    ['git clean -ffdx', CURATED(B)],
    ['git clean -f -d -x', CURATED(B)],
    ['git clean -xf .omelette', CURATED(B)],
    ['git clean -xf .omelette/', CURATED(B)],
    ['git clean -xf .omelette/backlog.md', CURATED(B)],
    ['git clean -xf .', CURATED(B)], //                         a pathspec: -d changes nothing
    ['git clean .omelette -xf', CURATED(B)], //                 options after the pathspec
    ['git clean -xf -- .omelette', CURATED(B)],
    ['git clean -dx', CURATED(B)], //                           no -f: git refuses unless clean.requireForce=false, which removes it
    ['git -c clean.requireForce=false clean -dx', CURATED(B)],
    ['git clean -n --no-dry-run -fdx', CURATED(B)],
    ['git -C .omelette clean -xf .', CURATED(B)],
    ['git clean -fdX -e .omelette', CURATED(B)], //             under -X the pattern makes it ignored, and -X removes it
    ['git clean -fdX --exclude=.omelette/', CURATED(B)],
    ['git clean -fd', ''], //                                   no x: the ignored directory stays (spec T2, ruling 2)
    ['git clean -fx', ''], //                                   no -d, no pathspec: git does not descend into it
    ['git clean -n -fdx', ''],
    ['git clean --dry-run -fdx', ''],
    ['git clean -fdx src', ''],
    ['git clean -fdx -e .omelette', ''],
    ['git clean -fdx -e.omelette', ''],
    ['git clean -fdx -e .omelette/', ''],
    ['git clean -fdx --exclude=.omelette/', ''],
    ['git clean -fdx --exclude .omelette/', ''],
    ['git clean -fdex', ''], //                                 `e` takes `x` as its pattern: no -x
    ['git clean -xf .omelette/reports', ''], //                 it removes the reports alone
  ]);
  // From a subdirectory `git clean -fdx` leaves the root's .omelette/; a pathspec or a -C above it reaches it.
  rows(s, s.src, undefined, [
    ['git clean -fdx', ''],
    ['git clean -fdx ..', CURATED(B)],
    ['git -C .. clean -fdx', CURATED(B)],
    ['git clean -fdx -e .omelette ..', ''],
  ]);
  rows(s, s.bare, undefined, [['git clean -fdx', '']]); // a .omelette/ that holds no curated file
});

test('rule 1: an exclude pattern that opens with `!` voids the pass of -e .omelette, in either order', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    ["git clean -fdx -e .omelette -e '!.omelette'", CURATED(B)], //   the later pattern re-includes it
    ["git clean -fdx -e .omelette/ -e '!.omelette/'", CURATED(B)],
    ["git clean -fdx --exclude=.omelette --exclude='!.omelette'", CURATED(B)],
    ["git clean -fdx -e '!.omelette' -e .omelette", CURATED(B)], //   git keeps it; refused all the same (fail-closed, ruled)
    ['git clean -fdx -e .omelette', ''],
    ["git clean -fdx -e .omelette -e '\\!.omelette'", ''], //          `\!` opens a pattern with a literal `!`: no negation
    ['git clean -fdx -e .omelette -e src', ''],
  ]);
});

test('rule 1 for a guarded role: a git clean the git rule refuses keeps that rule\'s sentence, as before 1.17.0', () => {
  const s = sandbox();
  rows(s, s.proj, CODER, [
    ['git clean -fdx', TREE],
    ['git clean -fdX -e .omelette', TREE],
    ['git clean -fd', TREE],
    ['git clean -fx', TREE],
    ['git clean -fdx -e .omelette', TREE],
    ['git clean -n -fdx', ''],
  ]);
});

test('rule 2: --output on any subcommand, and git archive -o, write a curated file and are refused to the main session', () => {
  const s = sandbox();
  const subcommands = [
    'rev-list HEAD', 'shortlog HEAD', 'blame src/a.js', 'reflog', 'diff-index -p HEAD', 'diff-files -p',
    'range-diff HEAD~1..HEAD HEAD~1..HEAD', 'format-patch -1', 'stash list', 'stash show',
    'log', 'show', 'diff', 'whatchanged', 'diff-tree -p HEAD',
    'rev-parse HEAD', 'status', //                             they print or reject the option: refused all the same (spec T2.2)
  ];
  // …and so is `git stash show --output <file>`, which takes the file for the stash and writes nothing.
  rows(s, s.proj, undefined, [
    ...subcommands.flatMap((sub) => [[`git ${sub} --output=${B}`, CURATED(B)], [`git ${sub} --output ${B}`, CURATED(B)]]),
    ['git rev-list HEAD --output .omelette/ledger-x.md', CURATED('.omelette/ledger-x.md')],
    [`git stash list -- --output=${B}`, CURATED(B)], //        list drops its own first `--`
    ['git -C .omelette rev-list HEAD --output=backlog.md', CURATED(B)],
    [`git archive -o ${B} HEAD`, CURATED(B)],
    [`git archive -o${B} HEAD`, CURATED(B)],
    [`git archive --output=${B} HEAD`, CURATED(B)],
    [`git archive --output ${B} HEAD`, CURATED(B)],
    [`git archive HEAD -o ${B}`, CURATED(B)],
    ['git log --output=/tmp/x', ''],
    ['git rev-list HEAD --output=out.txt', ''],
    ['git format-patch -o .omelette/reports', ''], //          a directory: new files beside, none rewritten
    ['git archive -o /tmp/a.tar HEAD', ''],
    [`git archive HEAD -- -o ${B}`, ''], //                    past `--`: an error that writes nothing
    [`git log -- f --output=${B}`, ''],
    [`git stash list -- -- --output=${B}`, ''],
  ]);
});

test('rule 2 for a guarded role: the curated sentence where the git rule passes, the git rule\'s where it refuses', () => {
  const s = sandbox();
  rows(s, s.proj, CODER, [
    [`git rev-list HEAD --output=${B}`, CURATED(B)],
    [`git archive -o ${B} HEAD`, CURATED(B)],
    [`git stash list --output=${B}`, HISTORY],
    [`git stash show --output=${B}`, HISTORY],
    ['git rev-list HEAD --output=out.txt', ''],
    ['git archive -o /tmp/a.tar HEAD', ''],
    ['git log --output=/tmp/x', HISTORY],
    ['git stash list --output=/tmp/x', HISTORY],
  ]);
});

test('rule 3: git bundle create and a git config -f that writes are refused to the main session; config reads pass', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    [`git bundle create ${B} HEAD`, CURATED(B)],
    [`git bundle create -q ${B} HEAD`, CURATED(B)],
    [`git bundle create --version=2 ${B} HEAD`, CURATED(B)],
    [`git bundle create --version 2 ${B} HEAD`, CURATED(B)],
    [`git bundle create -- ${B} HEAD`, CURATED(B)],
    [`git config -f ${B} a.b c`, CURATED(B)],
    [`git config --file ${B} a.b c`, CURATED(B)],
    [`git config --file=${B} a.b c`, CURATED(B)],
    [`git config -f${B} a.b c`, CURATED(B)],
    [`git config -zf ${B} a.b c`, CURATED(B)],
    [`git config --type bool -f ${B} a.b true`, CURATED(B)],
    [`git config -f ${B} --unset a.b`, CURATED(B)],
    [`git config -f ${B} --add a.b c`, CURATED(B)],
    [`git config -f ${B} --replace-all a.b c`, CURATED(B)],
    [`git config -f ${B} --rename-section a z`, CURATED(B)],
    [`git config -f ${B} --remove-section s`, CURATED(B)],
    [`git config -f ${B} -e`, CURATED(B)], //                  an editor on the file (not run)
    [`git config -f ${B} --edit`, CURATED(B)], //              the same
    [`git config set --file ${B} a.b c`, CURATED(B)], //       git 2.54; a usage error on 2.38.1
    [`git config unset --file ${B} a.b`, CURATED(B)], //       git 2.54
    [`git config rename-section --file ${B} a z`, CURATED(B)], // git 2.54
    [`git config remove-section --file ${B} s`, CURATED(B)], // git 2.54
    ['git config -f .omelette/decisions.md a.b c', CURATED('.omelette/decisions.md')],
    ['git bundle create /tmp/x.bundle HEAD', ''],
    [`git bundle verify ${B}`, ''],
    [`git config -f ${B} --get a.b`, ''],
    [`git config -f ${B} --list`, ''],
    [`git config -f ${B} -l`, ''],
    [`git config -f ${B} a.b`, ''],
    [`git config get --file ${B} a.b`, ''],
    [`git config list --file ${B}`, ''],
    [`git config a.b c -f ${B}`, ''], //                       options stop at the first positional: a usage error
    ['git config -f .omelette/notes.cfg a.b c', ''],
    ['git config user.name x', ''],
  ]);
});

test('rule 3 for a guarded role: the curated sentence where the git rule passes, the git rule\'s where it refuses', () => {
  const s = sandbox();
  rows(s, s.proj, CODER, [
    [`git bundle create ${B} HEAD`, CURATED(B)],
    [`git config -f ${B} a.b c`, CONFIG],
    ['git bundle create /tmp/x.bundle HEAD', ''],
    [`git config -f ${B} --get a.b`, ''],
    ['git config user.name x', CONFIG],
  ]);
});

// The release's fix dispatch (B), each row run on 2026-12-17 under git 2.38.1 and 2.54, bash and zsh
// (fix-b-result.txt, fix-b2-result.txt); a row whose comment says git refuses it wrote nothing there.
test('release fix B1: a `--` that is the value of -o or --output ends no option, and the next -o or --output is read', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    [`git archive -o -- -o ${B} HEAD`, CURATED(B)],
    [`git archive --output -- --output ${B} HEAD`, CURATED(B)],
    [`git log --output -- --output=${B}`, CURATED(B)], //  git refuses it: read as archive's is, nothing lost
    [`git archive -o out.tar HEAD -- -o ${B}`, ''], //     behind a bare `--`, a path: git refuses it
    ['git archive -o out.tar HEAD', ''],
  ]);
});

test('release fix B2: a file under -C . keeps its spelling, so a glob in it is matched as the shell matches it', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    ['git -C . diff --output ./.omelette/backlog.*', CURATED(B)],
    ['git -C src -C .. diff --output ./.omelette/backlog.*', CURATED(B)],
    ['git -C . diff --output ./src/a.*', ''],
  ], started);
});

test('release fix B3: clean, config and bundle read a long option git abbreviates, and fail closed on one they cannot read', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    ['git clean -n --no-dry -fdx', CURATED(B)], //                    `--no-dry-run`, which voids -n
    ['git clean -n --no-dry-r -fdx', CURATED(B)],
    ["git clean -fdx -e .omelette --exc='!.omelette'", CURATED(B)], // an abbreviated --exclude voids every -e
    ['git clean -n --bogus -fdx', CURATED(B)], //                     git refuses it: an option the guard cannot read voids -n
    ['git clean --dry -fdx', CURATED(B)], //                          git reads --dry-run; only the whole name passes, as before
    ['git clean -n --quie -fdx', ''], //                              `--quiet`
    ['git clean -fdx -e .omelette --forc', ''], //                    `--force`
    [`git config --fil ${B} a.b c`, CURATED(B)],
    [`git config --global -f ${B} a.b c`, CURATED(B)], //            git refuses it, as before
    [`git config --fil ${B} --get a.b`, ''], //                       a read
    ['git config --type bool -f src/x.cfg a.b true', ''],
    [`git bundle create --versio 2 ${B} HEAD`, CURATED(B)],
    [`git bundle create --vers ${B} HEAD`, CURATED(B)], //           git refuses it (an invalid version), as before
    ['git bundle create --prog out.bundle HEAD', ''], //              `--progress`
    ['git bundle create --no-quiet out.bundle HEAD', ''],
  ]);
});

// Fix round 1 of the release fix: each refused row rewrote the backlog under git 2.38.1 and 2.54, in bash 3.2 and zsh
// 5.9, on 2026-12-17 (round1-r3-result.txt); each control left it as it was.
test('fix round 1, R3: past a long option the config reader does not list, a later word may be the file, and so may what it names glued as an option', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    [`git config --bool -f${B} a.b true`, CURATED(B)],
    [`git config --bool --file=${B} a.b true`, CURATED(B)],
    [`git config --int -f${B} a.b 1`, CURATED(B)],
    [`git config --no-type --file=${B} a.b c`, CURATED(B)],
    [`git config --bool -zf${B} a.b true`, CURATED(B)],
    [`git config --bool --fil=${B} a.b true`, CURATED(B)],
    ['git config --bool -fsrc/x.cfg a.b true', ''],
    [`git config --bool -f${B} --get a.b`, ''], //   a read
    [`git config --bool --get -f${B} a.b`, ''],
  ]);
});

// Fix round 1, D-B1 and P5: git archive's first option pass, the one that opens the file, read as one walk; each row ran
// in a repository with one committed file under git 2.38.1 and 2.54, bash 3.2 and zsh 5.9 (round1-archive-result.txt).
test('fix round 1: git archive reads -o and --output in one walk, where --remote and --exec take the next word and no other option does', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    [`git archive --remote -- -o ${B} HEAD`, CURATED(B)], //      the file is opened before git fails
    [`git archive --exec -- -o ${B} HEAD`, CURATED(B)],
    [`git archive -o --end-of-options -o ${B} HEAD`, CURATED(B)],
    [`git archive --prefix -- -o ${B} HEAD`, ''], //              `fatal: Unexpected option --output`: nothing written
    [`git archive --out ${B} HEAD`, ''], //                       the same: no abbreviation in the first pass
    [`git archive -vo ${B} HEAD`, ''], //                         the same
    [`git archive --remote -o -- --output ${B} HEAD`, ''], //      `--remote` takes `-o`, and the `--` ends the options
    [`git archive --end-of-options -o ${B} HEAD`, ''], //          `-o` is the tree-ish: `fatal: not a valid object name: -o`
  ]);
});

// Fix round 1, P1: an abbreviated --exclude takes the next word as its pattern; each refused row removed an ignored
// `.omelette/` under git 2.38.1 and 2.54, bash 3.2 and zsh 5.9 (round1-p12-result.txt).
test('fix round 1: an abbreviated --exclude of git clean takes the next word, so a `-n` or `--` behind it is its pattern', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    ['git clean --exc -n -fdx', CURATED(B)],
    ['git clean --exc -- -fdx', CURATED(B)],
    ['git clean -n --exc x -fdx', ''], //    a dry run
    ['git clean --exc=x -n -fdx', ''],
  ]);
});

// Fix round 1, R1: a reader handed 200 000 words. Spread into one call, they threw a RangeError on Node 20, the guard
// answered 0, and the command behind them ran (round1-r1-result.txt). Each refusal is the command behind the words;
// the words alone pass to the main session.
const MANY = 200000;
const many = (word) => Array(MANY).fill(word).join(' ');

test('fix round 1, R1: git config past a long option it does not list, with 200 000 words, still reads the command behind them', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [[`git config --bogus ${many('a')}; rm ${B}`, CURATED(B)], [`git config --bogus ${many('a')}`, '']]);
  rows(s, s.proj, CODER, [[`git config --bogus ${many('a')}; git commit -m x`, HISTORY]]);
});

test('fix round 1, R1: git bundle create past a long option it does not know, with 200 000 words, still reads the command behind them', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [[`git bundle create --x ${many('a')}; rm ${B}`, CURATED(B)], [`git bundle create --x ${many('a')}`, '']]);
  rows(s, s.proj, CODER, [[`git bundle create --x ${many('a')}; git commit -m x`, HISTORY]]);
});

test('fix round 1, R1: git clean with 200 000 pathspecs behind `--` still reads the command behind them', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [[`git clean -- ${many('a')}; rm ${B}`, CURATED(B)], [`git clean -n -- ${many('a')}`, '']]);
  rows(s, s.proj, CODER, [[`git clean -n -- ${many('a')}; git commit -m x`, HISTORY]]);
});

test('fix round 1, R1: git archive with 200 000 `-o` files still reads the command behind them', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [[`git archive ${many('-oa')}; rm ${B}`, CURATED(B)], [`git archive ${many('-oa')}`, '']]);
  rows(s, s.proj, CODER, [[`git archive ${many('-oa')}; git commit -m x`, HISTORY]]);
});

// Fix round 2 of the release fix, A: the token list says once, for every reader, that a word behind a subshell's `)`
// starts after the command ended and that a spaced `)` closes the word before it — a `fi` or a `}` is no pathspec of git
// clean and no destination of a copy, and a lone `)` no operand. Each refused row removed or changed the backlog in bash
// 3.2 and zsh 5.9 on 2026-12-17 (git rows: guard-pass-2-round2-findings.md, A; the others: round2-curated-result.txt),
// the `(x)` pattern row in bash alone; each control left it.
test('fix round 2: a word behind a subshell\'s `)` is no operand of the command it closed, nor is a spaced `)`, for git clean and the copies alike', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    ['if true; then (git clean -fdx)fi', CURATED(B)],
    ['{ (git clean -fdX)}', CURATED(B)],
    ['if true; then (env git clean -fdx)fi', CURATED(B)],
    ['( git clean -fdx )', CURATED(B)],
    [`{ ((cp /dev/null ${B})>/dev/null)}`, CURATED(B)],
    ['mkdir other; echo z > other/backlog.md; { ((cp other/backlog.md .omelette/)>/dev/null)}', CURATED(B)],
    ['mkdir other; echo z > other/backlog.md; { ((install other/backlog.md .omelette/)>/dev/null)}', CURATED(B)],
    [`mkdir other; echo z > other/backlog.md; { ((ln -f other/backlog.md ${B})>/dev/null)}`, CURATED(B)],
    [`( cp /dev/null ${B} )`, CURATED(B)],
    [`if true; then ( cp /dev/null ${B} )fi`, CURATED(B)],
    [`case x in (x)rm ${B};; esac`, CURATED(B)], //                     bash: the pattern `(x)`, then the rm
    [`case x in x)rm ${B};; esac`, CURATED(B)],
    [`{ (echo ${B})} | xargs rm`, CURATED(B)],
    [`if true; then (echo ${B})fi; echo x | xargs rm`, ''], //           xargs is handed `x`
    [`( echo ${B} "(" ); echo x | xargs rm`, ''], //                     the same: the `)` closes the subshell
    ['( cp /dev/null src/a.js )', ''],
    ['{ ((cp /dev/null src/a.js)>/dev/null)}', ''],
  ]);
});

// Fix round 3 of the release fix, 1: a word that holds a `(` loses the `)` that close the subshell by tokenize's count of
// them — an operand, a glob's pattern, a word xargs runs and one a `-c` script's xargs or `for … do` runs. Each refused row
// removed the backlog in bash 3.2 and zsh 5.9 on 2026-12-17 (round3-d1-result.txt, round3-d1d-result.txt); each control
// left it.
test('fix round 3: a word that holds a `(` loses the `)` that close the subshell, by tokenize\'s count of them', () => {
  const s = sandbox();
  rows(s, s.proj, undefined, [
    [`mkdir -p "a(b)"; ( rm 'a(b)/../${B}' )`, CURATED(B)],
    [`mkdir -p "a(b)"; (rm 'a(b)/../${B}')`, CURATED(B)],
    [`mkdir -p "a(b)"; ( rm 'a(b)'/../.omelette/back*.md )`, CURATED(B)],
    [`mkdir -p "a(b)"; (echo x | xargs -I{} rm 'a(b)/../${B}')`, CURATED(B)],
    [String.raw`mkdir -p "a(b)"; find .omelette -name backlog.md -exec sh -c '(echo "$1" | xargs -I% rm "a(b)/../%")' _ {} \;`, CURATED(B)],
    [String.raw`mkdir -p "a(b)"; find .omelette -name backlog.md -exec sh -c 'for f do (rm "a(b)/../$f"); done' _ {} +`, CURATED(B)],
    [`mkdir -p "a(b)"; ( rm -f 'a(b)/../src/n.md' )`, ''],
    [`mkdir -p "a(b)"; (echo x | xargs -I{} rm -f 'a(b)/../src/n.md')`, ''],
  ]);
});
