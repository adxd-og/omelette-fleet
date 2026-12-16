/**
 * omelette-fleet :: test/guard-pass-2-t2.test.mjs
 * 1.17.0, git that writes a curated file (the guard's second pass, T2): a `git clean` that reaches an ignored
 * `.omelette/`, `--output` on any subcommand and `git archive -o`, `git bundle create`, and a `git config -f` that
 * writes. The rendered guard is fired as Claude Code fires it — a child process, the event on stdin, exit 2 refuses —
 * from a project whose `.omelette/` holds curated files, as the main session and as omelette-coder, and every refused
 * command stands beside a control that passes. A refused form removed or rewrote the backlog under git 2.38.1 and
 * Apple git 2.54 on 2026-12-16, each in a throwaway repository with `.omelette/` gitignored, unless its comment says
 * otherwise; a control left it as it was.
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
const HISTORY = `${CODER} never commits, merges, rebases, pushes, stashes, tags, branches or opens worktrees; report instead`;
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

/** Each row `[command, sentence]` fired from `cwd` as `agent` (none: the main session): '' passes in silence. */
function rows(s, cwd, agent, list) {
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20000, env: s.env });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), sentence, JSON.stringify(command));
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
