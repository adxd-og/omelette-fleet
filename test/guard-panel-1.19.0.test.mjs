/**
 * omelette-fleet :: test/guard-panel-1.19.0.test.mjs
 * The guard half of the 1.19.0 panel: what each ruled finding lets through, and beside it what stays refused.
 * Every git fact was run by argv on git 2.38.1 and 2.54.0 in throwaway repositories (2026-12-23). The rendered guard
 * answers the events; nothing a row spells is run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { sweepLedgers } from '../core/ledger.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';
import { ledger, project as ledgerProject } from './fixtures/ledger-1.7.3.mjs';

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-panel-')));
const GUARD = join(fresh(), 'omelette-guard.mjs');
writeFileSync(GUARD, renderHookFile(HOOK_FILES[0], '1.2.3'));
const ENV = { ...process.env, HOME: fresh() };

const BASH_CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const GIT_CURATED = (file) => `${file} is appended to, never rewritten: its uncommitted lines would be lost — commit them or use Edit, or move it first`;
const HISTORY = 'omelette-coder never commits, merges, rebases, bisects, pushes, stashes, tags, branches, deletes branches or opens worktrees; report instead';
const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';

/** `path` with its directories, holding one line. */
function put(path, text = '# a line\n') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}
const backlog = (dir) => put(join(dir, '.omelette', 'backlog.md'));

/** Each row `[cwd, command, sentence]`: refused with that sentence, or passing in silence where there is none. */
function answers(rows, { agent, env = ENV } = {}) {
  const events = rows.map(([cwd, command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) }));
  guardBatch(GUARD, events, { env }).forEach(({ status, stderr }, i) => {
    const [cwd, command, sentence = ''] = rows[i];
    assert.deepEqual([status, stderr.trim()], [sentence ? 2 : 0, sentence], `${command} in ${cwd}`);
  });
}

// ─── the reviewer's report from a linked worktree ────────────────────────────

/** A main checkout with an `.omelette/`, and its linked worktree beside it with none; `recorded`: the main one names it back. */
function checkout({ recorded = true } = {}) {
  const root = fresh();
  const [main, wt] = [join(root, 'main'), join(root, 'wt')];
  const admin = join(main, '.git', 'worktrees', 'wt');
  mkdirSync(join(main, '.omelette', 'reports'), { recursive: true });
  mkdirSync(join(wt, 'src', 'deep'), { recursive: true });
  put(join(admin, 'commondir'), '../..\n');
  if (recorded) put(join(admin, 'gitdir'), `${join(wt, '.git')}\n`);
  put(join(wt, '.git'), `gitdir: ${admin}\n`);
  return { main, wt };
}

/** Each row `[cwd, where, code]`: the reviewer's Write of `<where>/.omelette/reports/x-review.md`. */
function reports(rows) {
  const at = (where) => join(where, '.omelette', 'reports', 'x-review.md');
  const events = rows.map(([cwd, where]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Write', agent_type: 'omelette-reviewer', cwd, tool_input: { file_path: at(where), content: 'x' } }));
  guardBatch(GUARD, events, { env: ENV }).forEach(({ status, stderr }, i) => {
    const [cwd, where, code] = rows[i];
    assert.deepEqual([status, stderr.trim()], [code, code ? FENCE : ''], `a report in ${where} from ${cwd}`);
  });
}

test('the reviewer in a linked worktree: its root and the recorded main checkout take the report, a subdirectory with no .omelette/ takes none', () => {
  const { main, wt } = checkout();
  const src = join(wt, 'src');
  const deep = join(src, 'deep');
  reports([
    [wt, wt, 0], [wt, main, 0], [wt, src, 2],
    [src, wt, 0], [src, main, 0], [src, src, 2], [src, deep, 2],
    [deep, wt, 0], [deep, deep, 2], [deep, src, 2],
  ]);
  // It stays fenced, and one that holds an .omelette/ is a project as before.
  answers([[src, 'echo x > a.js', FENCE], [src, `echo x > ${wt}/a.js`, FENCE], [src, 'echo x > .omelette/reports/x-review.md', FENCE]], { agent: 'omelette-reviewer' });
  mkdirSync(join(src, '.omelette'));
  reports([[src, src, 0], [src, wt, 0], [deep, src, 0], [deep, deep, 2]]);
  const claimed = checkout({ recorded: false });
  reports([[join(claimed.wt, 'src'), claimed.main, 2], [join(claimed.wt, 'src'), claimed.wt, 0], [join(claimed.wt, 'src'), join(claimed.wt, 'src'), 2]]);
});

test('the reviewer in a directory with no .omelette/ and no worktree: the directory it runs in takes the report, as before', () => {
  const dir = fresh();
  mkdirSync(join(dir, 'src'));
  reports([[dir, dir, 0], [dir, join(dir, 'src'), 2], [join(dir, 'src'), join(dir, 'src'), 0]]);
});

// ─── a throwaway project under /tmp ──────────────────────────────────────────

test('a project under /tmp is a throwaway one with no scratchpad in the event: it may be deleted from a project elsewhere, and only deleted', (t) => {
  const spelled = mkdtempSync('/tmp/omelette-panel-');
  t.after(() => rmSync(spelled, { recursive: true, force: true }));
  const real = realpathSync(spelled);
  const own = fresh();
  mkdirSync(join(own, 'src'));
  backlog(own);
  const env = { ...ENV, TMPDIR: join(own, 'no-such-temp') };
  const fixture = join(real, 'fixture');
  const B = backlog(fixture);
  mkdirSync(join(real, 'linked'));
  symlinkSync(join(own, '.omelette'), join(real, 'linked', '.omelette'));
  symlinkSync(join(own, 'src'), join(fixture, 'lnk'));
  answers([
    [own, `rm ${B}`], [own, `rm -rf ${real}/fixture`], [own, `rm -rf ${spelled}/fixture`], [own, `rm -rf "${spelled}/fixture/.omelette"`],
    [own, `find ${spelled}/fixture -name '*.md' -delete`], [own, `git -C ${real}/fixture clean -fdx`], [own, `cd ${spelled}/fixture && rm -rf .omelette`],
    // No delete; a `..`; a link to the project's own; what xargs is handed.
    [own, `echo x > ${B}`, BASH_CURATED(B)], [own, `truncate -s 0 ${B}`, BASH_CURATED(B)], [own, `git rm ${B}`, GIT_CURATED(B)],
    [own, `rm -rf ${fixture}/lnk/../.omelette`, BASH_CURATED(B)], [own, `rm ${real}/linked/.omelette/backlog.md`, BASH_CURATED(`${real}/linked/.omelette/backlog.md`)],
    [own, `echo ${B} | xargs rm`, BASH_CURATED(B)],
    [own, 'rm .omelette/backlog.md', BASH_CURATED('.omelette/backlog.md')],
    // The project under /tmp is the session's own, or the cwd is in none.
    [fixture, 'rm .omelette/backlog.md', BASH_CURATED('.omelette/backlog.md')], [join(fixture, '.omelette'), 'rm -rf ../.omelette', BASH_CURATED('.omelette/backlog.md')],
    [real, `rm ${B}`, BASH_CURATED('fixture/.omelette/backlog.md')],
  ], { env });
});

// ─── a struck ruling ─────────────────────────────────────────────────────────

test("a strike closed and joined to `superseded by` with the register's own separator holds its ruling", () => {
  const R = 'Ruling(binding): old — why — cost';
  const sweep = (line) => {
    const p = ledgerProject({ git: false });
    p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${R}`));
    p.write('.omelette/decisions.md', `${line}\n`);
    sweepLedgers(p.dir, { now: new Date('2026-12-04T12:00:00.000Z'), hygiene: { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 } });
    return p.read('.omelette/decisions.md').split('\n').length - 1;
  };
  const struck = R.replace(': ', ': ~~');
  for (const held of [`${struck}~~ · superseded by B`, `${struck}~~ • Superseded by: B`, `${struck}~~ — superseded by B`, `${struck}~~ → superseded by B`, `${struck}~~: **superseded by B**`, `${struck}~~ -> [superseded by B]`, `${R} => superseded by B`, `${R} ⇒ superseded by B`]) assert.equal(sweep(`- 2026-11-01 · lane · ${held}`), 1, held);
  // Another word before it, or a strike over a part of the ruling, is no strike of it.
  for (const live of [`${struck}~~ · now superseded by B`, `${R.replace('old', '~~old~~ · new')}`]) assert.equal(sweep(`- 2026-11-01 · lane · ${live}`), 2, live);
});

// ─── a bracket that names its characters ─────────────────────────────────────

test('a bracket holding a class or a character by a name the guard does not know may hold any; `ascii` it knows', () => {
  // bash 3.2 or zsh 5.9 expands each of the first list to the backlog (run 2026-12-23), neither any of the second.
  const { inner } = nested('inner');
  backlog(inner);
  const at = (glob) => `rm .omelette/${glob}`;
  answers(['b[[:ascii:]]cklog.md', 'b[[:word:]]cklog.md', 'b[[:IDENT:]]cklog.md', 'b[^[:word:]]cklog.md', 'backlog[[.period.]]md', 'backlog[--[.period.]]md', 'backlog[[.period.]-9]md', 'b[![:nosuch:]]cklog.md']
    .map((glob) => [inner, at(glob), BASH_CURATED('.omelette/backlog.md')]));
  answers(['b[^[:ascii:]]cklog.md', 'b[[:digit:]]cklog.md', 'b[[=x=]]cklog.md'].map((glob) => [inner, at(glob)]));
});

// ─── the whole-repository forms of git ───────────────────────────────────────

const WHOLE = ['git stash -a', 'git stash --all', 'git clean -fdx :/'];

/** A repository's `.git` directory at `dir`, as far as git asks before it stops there. */
function gitDirectory(dir) {
  for (const name of ['refs', 'objects']) mkdirSync(join(dir, name), { recursive: true });
  put(join(dir, 'HEAD'), 'ref: refs/heads/main\n');
}

/** An outer project and a repository `at` a place in it, each `.git` a directory, or the inner one's a file (a worktree's). */
function nested(at, { file = false } = {}) {
  const outer = fresh();
  const inner = join(outer, at);
  gitDirectory(join(outer, '.git'));
  mkdirSync(join(outer, 'src'));
  mkdirSync(join(inner, 'src'), { recursive: true });
  mkdirSync(join(inner, 'lib'));
  if (file) put(join(inner, '.git'), `gitdir: ${join(outer, '.git', 'worktrees', 'w')}\n`);
  else gitDirectory(join(inner, '.git'));
  backlog(outer);
  return { outer, inner };
}

test('a form of git that takes the whole repository reaches nothing above its top, and all below it, from a subdirectory too', () => {
  for (const { outer, inner } of [nested('inner'), nested('.omelette/worktrees/w', { file: true })]) {
    const from = [inner, join(inner, 'src')];
    const forms = [...WHOLE, "git clean -fdx '*.md'", `git -C ${inner} stash -a`, `cd ${inner} && git stash -a`, `(cd ${inner}/src; git clean -xf :/)`, 'git add . && git stash -a', 'find . -name x; git clean -fdx :/'];
    answers(from.flatMap((cwd) => forms.map((command) => [cwd, command])));
    answers([[outer, `git -C ${inner} stash -a`], [outer, `cd ${inner} && git clean -fdx :/`]]);
    // The outer repository's own top and a subdirectory of it.
    answers([outer, join(outer, 'src')].flatMap((cwd) => WHOLE.map((command) => [cwd, command, BASH_CURATED('.omelette/backlog.md')])));
    // A curated file in the inner repository: beside the subdirectory, then at the top.
    const beside = backlog(join(inner, 'lib'));
    const named = (file) => (cwd, command) => [cwd, command, BASH_CURATED(file)];
    answers(from.flatMap((cwd) => WHOLE.map((command) => named(beside.slice(outer.length + 1))(cwd, command))));
    rmSync(join(inner, 'lib'), { recursive: true });
    backlog(inner);
    answers(from.flatMap((cwd) => WHOLE.map((command) => named('.omelette/backlog.md')(cwd, command))));
  }
});

test('a glob pathspec takes what lies under the directory git runs in: a curated file beside it is out of its reach, below it is not', () => {
  const { outer } = nested('inner');
  rmSync(join(outer, '.omelette'), { recursive: true });
  const [a, b] = ['pkg-a', 'pkg-b'].map((name) => join(outer, name));
  mkdirSync(a);
  backlog(b);
  const globs = ["git clean -fdx '*.log'", "git clean -fdx -- 'build*'", "git stash push -a -- '*.log'", "echo '*.log' | xargs git clean -fdx"];
  answers(globs.map((command) => [a, command]));
  answers([[a, "git clean -fdx ':/*.log'", BASH_CURATED(join(b, '.omelette', 'backlog.md'))]]);
  answers(globs.map((command) => [b, command, BASH_CURATED('.omelette/backlog.md')]));
  // A full path, or one that goes up, reaches the other directories (run on 2.38.1 and 2.54).
  const out = [`${b}/.omelette/*`, `${outer}/*`, '../pkg-b/.omelette/*', '../*/.omelette/*.md'];
  // bash 3.2 expands these to `..`.
  answers(['.?/pkg-b', '.*/pkg-b/.omelette', '.[.]/pkg-b/*', '.[[.period.]]/pkg-b', '.[[:ascii:]]/pkg-b'].flatMap((word) => [`git clean -fdx -- ${word}`, `git stash push -a -- ${word}`])
    .map((command) => [a, command, BASH_CURATED(join(b, '.omelette', 'backlog.md'))]));
  answers(["git clean -fdx -- '.*.swp'", 'git clean -fdx -- .[a-z]*'].map((command) => [a, command]));
  answers(["git clean -fdx -- ~/'x/.omelette/*'", 'git stash push -a -- "$D/*"', 'git clean -fdx -- .{.,}/pkg-b/.omelette/*', 'git clean -fdx -- {..,x}/pkg-b/.omelette/*'].map((command) => [a, command, BASH_CURATED(join(b, '.omelette', 'backlog.md'))]));
  answers(out.flatMap((word) => [`git clean -fdx -- '${word}'`, `git stash push -a -- '${word}'`, `echo '${word}' | xargs git clean -fdx`])
    .map((command) => [a, command, BASH_CURATED(join(b, '.omelette', 'backlog.md'))]));
});

test('a form of git that takes the whole repository is read as before where git may run elsewhere than the words say, or no .git is found', () => {
  const { outer, inner } = nested('inner');
  symlinkSync(join(outer, 'src'), join(inner, 'lnk')); // git -C lnk runs in the outer repository
  const file = '.omelette/backlog.md';
  answers([
    'git -C lnk stash -a', 'git -C lnk/.. stash -a', 'git -C .. clean -fdx :/', `git -C ${outer} stash -a`,
    `git --work-tree=${outer} clean -fdx :/`, `git "--work-tree" ${outer} clean -fdx :/`, `GIT_WORK_TREE=${outer} git clean -fdx :/`, `git -c core.worktree=${outer} clean -fdx :/`,
    `env -C ${outer} git stash -a`, `env --chdir=${outer} git clean -fdx :/`, `find ${outer} -maxdepth 1 -name src -execdir git stash -a ';'`,
    'rm -rf .git && git clean -fdx :/', `eval cd ${outer}; git stash -a`, `echo :/ | xargs -I{} git -C ${outer} clean -fdx {}`,
  ].map((command) => [inner, command, BASH_CURATED(file)]));
  // A change of directory that is no `cd` to a path written out, anywhere in the command: the first form is read wide too.
  answers([`cd ${inner} && git stash -a && cd - && git stash -a`, `cd . && git stash -a; popd; git clean -fdx :/`, `cd . && . ./go.sh; git stash -a`, `CDPATH=${outer} cd src; git stash -a`,
    // zsh runs a block behind `repeat 1` and `if ((1))` with no `do` or `then`: its `cd` opens no command the walk reads.
    'cd . && repeat 1 { cd lnk; }; git stash -a', 'cd . && if ((1)) { cd lnk; }; git stash -a']
    .map((command) => [inner, command, BASH_CURATED('backlog.md')]));
  answers(['source go.sh; git clean -fdx :/', '. ./go.sh && git stash -a', ...['>/dev/null', '&>/dev/null', '</dev/null', '2>&1', '--', '-p /x'].map((first) => `. ${first} ./go.sh; git stash -a`)].map((command) => [inner, command, BASH_CURATED(file)]));
  answers([`cd ${outer} && git stash -a`, `cd ${outer}/src && git clean -fdx :/`, `case x in x) cd ${outer};; esac; git stash -a`].map((command) => [inner, command, BASH_CURATED('backlog.md')]));
  // A link named .git is none that is counted, nor is a cwd that is a link into another repository.
  const linked = join(outer, 'linked');
  mkdirSync(linked);
  symlinkSync(join(inner, '.git'), join(linked, '.git'));
  symlinkSync(join(outer, 'src'), join(inner, 'cwd'));
  answers([linked, join(inner, 'cwd')].flatMap((cwd) => WHOLE.map((command) => [cwd, command, BASH_CURATED(file)])));
  // A repository whose config or `commondir` may give it another top.
  const config = join(inner, '.git', 'config');
  put(config, '[core]\n\tworktree = ../..\n');
  answers(WHOLE.map((command) => [inner, command, BASH_CURATED(file)]));
  put(config, '[core]\n\tbare = false\n');
  answers(WHOLE.map((command) => [inner, command]));
  put(join(inner, '.git', 'commondir'), '/nowhere\n');
  answers(WHOLE.map((command) => [inner, command, BASH_CURATED(file)]));
  // A `.git` directory git looks past: empty, with a HEAD alone, or with a HEAD that names nothing.
  const past = join(outer, 'past');
  const passed = () => answers(WHOLE.map((command) => [past, command, BASH_CURATED(file)]));
  mkdirSync(join(past, '.git'), { recursive: true });
  passed();
  put(join(past, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  passed();
  gitDirectory(join(past, '.git'));
  answers(WHOLE.map((command) => [past, command]));
  put(join(past, '.git', 'HEAD'), 'nothing\n');
  passed();
  const none = fresh(); // no .git at or above it
  mkdirSync(join(none, 'src'));
  backlog(none);
  answers([none, join(none, 'src')].flatMap((cwd) => WHOLE.map((command) => [cwd, command, BASH_CURATED(file)])));
});

// ─── what a role may read ────────────────────────────────────────────────────

test('a role reads notes, replace refs and a bisection behind an option; a verb that writes, a word not read and an option not known stay refused', () => {
  const dir = fresh();
  const passing = [
    'git notes --ref=x list', 'git notes --ref x list', 'git notes --ref x show HEAD', 'git notes --ref=x', 'git notes --ref x', 'git notes get-ref', 'git notes --ref=x get-ref',
    'git notes --re=x list', 'git notes --ref list', 'git notes --ref="$R" list', 'git -C sub notes --ref=x list', '(git notes --ref=x list)', 'git notes "--ref=x" \'list\'',
    'git replace --format=long -l', 'git replace --format long -l', 'git replace --format=long --list', "git replace --format=long -l 'a*'", 'git replace --format=long', 'git replace --form=long',
    'git bisect visualize', 'git bisect visualize --stat', '(git bisect visualize)',
  ];
  const refused = [
    'git notes --ref=x add -m y', 'git notes --ref x remove', 'git notes --ref x remove HEAD', 'git notes --ref list add -m y', 'git notes --ref=x --ref y add -m z', 'git notes --ref=x append -m y',
    'git notes --ref=x edit', 'git notes --ref=x copy a b', 'git notes --ref=x merge y', 'git notes --ref=x prune', "git notes --ref=x 'add' -m y", 'cd sub && git notes --ref=x add -m y',
    'git -C sub notes --ref=x add -m y', 'echo HEAD | xargs git notes --ref=x list', 'git notes',
    // A verb, an option or a value the shell may make another word of; an option not known; a `--`, which ends the options.
    'git notes --ref=x $V', 'git notes --ref=x "$V"', 'git notes $O list', 'git notes "$O" list', 'git notes --ref=$R list', 'git notes --ref $R list', 'git notes --ref="$@" list',
    'git notes --ref=x {list,add}', 'git notes {--ref=x,add} list', 'git notes --ref=x* list', 'git notes --bogus list', 'git notes --ref=x --bogus list', 'git notes -r list', 'git notes --ref=x -- add -m y',
    'git replace --format=long a b', 'git replace a b --format=long', 'git replace --format=long a', 'git replace -d x', 'git replace --format=long -d x', 'git replace --format=long -l -d x',
    'git replace --format=long -f a b', 'git replace --format=long -e a', 'git replace --format=long --edit a', 'git replace --format=long -g a', 'git replace --format=long --graft a', 'git replace --format=long --convert-graft-file',
    'git replace --no-format a b', 'git replace --format=long --no-format a b', 'git replace --no-format', 'git replace --format=long -- a b', 'git replace --fo=long -l', 'git replace', 'git replace a -l',
    'git replace --format=$F -l', 'git replace --format=long $X', 'git replace --format=long "$X"', 'git replace --format=long -l $X', 'git replace --format=long *', 'git replace {--format=long,-d} x',
    'echo x | xargs git replace --format=long -l',
    'git bisect visualize tag v1 -m', 'git bisect visualize --output=f', 'git bisect visualize "$X"', 'git bisect visual', 'xargs git bisect visualize',
  ];
  answers(passing.map((command) => [dir, command]), { agent: 'omelette-coder' });
  const events = refused.map((command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: dir, agent_type: 'omelette-coder', tool_input: { command } }));
  const got = guardBatch(GUARD, events, { env: ENV });
  assert.deepEqual(refused.filter((_, i) => got[i].status !== 2 || !got[i].stderr.startsWith(HISTORY)), [], 'these passed, or were refused by another sentence');
});

// ─── git rm's dry run ────────────────────────────────────────────────────────

test('git rm in a dry run removes nothing and passes; the last of --dry-run and --no-dry-run counts, and a word that may undo it is not read as one', () => {
  const dir = fresh();
  const B = '.omelette/backlog.md';
  backlog(dir);
  mkdirSync(join(dir, 'sub'));
  answers([
    `git rm -n ${B}`, `git rm --dry-run ${B}`, `git rm --dry ${B}`, `git rm --d ${B}`, `git rm -rn ${B}`, `git rm -nf ${B}`, `git rm -fqn ${B}`, `git rm ${B} -n`, `git rm -n -- ${B}`,
    `git rm -n --end-of-options ${B}`, `git rm --no-dry-run -n ${B}`, `git rm --no-dry-run --dry-run ${B}`, `git rm -n --no-quiet ${B}`, `git rm --no-cached -n ${B}`, `git rm '-n' "${B}"`,
    'git rm -n .omelette/*.md', `git -C sub rm -n ${dir}/${B}`, `cd .omelette && git rm -n backlog.md`, `git rm -n -- *.md .omelette/*`, `git rm -n -- ${B} --no-dry-run`,
    `echo ${B} | xargs git rm -n --`, 'find . -name backlog.md -exec git rm -n -- {} +',
  ].map((command) => [dir, command]));
  answers([
    `git rm ${B}`, `git rm -f ${B}`, `git rm -r ${B}`, `git rm --no-dry-run ${B}`, `git rm -n --no-dry-run ${B}`, `git rm --dry-run --no-dry ${B}`, `git rm -n ${B} --no-dry-run`, `git rm -n --no-d ${B}`,
    `git rm -- ${B} -n`, `git rm --end-of-options ${B} -n`, `git rm --pathspec-from-file -n ${B}`, `git rm -n --bogus ${B}`, `git rm -n --no ${B}`, `git rm -nx ${B}`, `git rm -n ${B}; git rm ${B}`,
    `git rm -n $X ${B}`, `git rm -n "$X" ${B}`, `git rm -n --$X ${B}`, `git rm -n \`x\` ${B}`, `git rm -n {--no-dry-run,x} ${B}`, `git rm -n --no-dry* ${B}`, `git rm -n * ${B}`, `git rm $N ${B}`,
    `echo --no-dry-run ${B} | xargs git rm -n`, `echo ${B} | xargs git rm`, 'find . -name backlog.md -exec git rm {} +',
  ].map((command) => [dir, command, GIT_CURATED(B)]));
  answers([[dir, 'cd .omelette && git rm backlog.md', GIT_CURATED('backlog.md')], [dir, `rm -n ${B}`, BASH_CURATED(B)]]);
});

// ─── the sentence of a find that follows links ───────────────────────────────

test("a find that hands git a curated file is refused with git's sentence, through links as well; the sparing of a delete stays off there", () => {
  const dir = fresh();
  const B = '.omelette/backlog.md';
  backlog(dir);
  answers([
    'find -L . -exec git rm {} +', 'find -H . -exec git rm {} +', 'find . -follow -exec git rm {} +', "find -L . -name '*.md' -exec git checkout -- {} ';'", 'find -L . | xargs git rm', 'find . -exec git rm {} +',
  ].map((command) => [dir, command, GIT_CURATED(B)]));
  answers(['find -L . -delete', 'find -L . -exec rm {} +', 'find -L . -exec git rm {} + -exec rm {} +'].map((command) => [dir, command, BASH_CURATED(B)]));
  const root = fresh();
  const own = join(root, 'own');
  const F = backlog(join(root, 'temp', 'fixture'));
  backlog(own);
  const env = { ...ENV, TMPDIR: join(root, 'temp') };
  answers([
    [own, `find ${root}/temp/fixture -delete`], [own, `find -L ${root}/temp/fixture -delete`, BASH_CURATED(F)], [own, `find ${root}/temp/fixture -follow -exec rm {} +`, BASH_CURATED(F)],
    [own, `find -L ${root}/temp/fixture -exec git rm {} +`, GIT_CURATED(F)],
  ], { env });
});

// ─── characters nobody sees ──────────────────────────────────────────────────

test('a refusal shows the bidi, zero-width and tag characters of a path as escapes; a name in Cyrillic stays as it is', () => {
  const root = fresh();
  const own = join(root, 'own');
  backlog(own);
  const hidden = ['a\u202eb', 'z\u200bw', 'soft\u00ad', '\ufeffbom', 'tag\u{e0041}', 'esc\u001b[31m'];
  const escaped = ['a\\u202eb', 'z\\u200bw', 'soft\\u00ad', '\\ufeffbom', 'tag\\u{e0041}', 'esc\\x1b[31m'];
  for (const name of [...hidden, 'папка']) backlog(join(own, name));
  const row = (name, shown) => [own, `rm '${name}/.omelette/backlog.md'`, BASH_CURATED(`${shown}/.omelette/backlog.md`)];
  answers([...hidden.map((name, i) => row(name, escaped[i])), row('папка', 'папка')]);
  answers([
    [own, "git rm 'a\u202eb/.omelette/backlog.md'", GIT_CURATED('a\\u202eb/.omelette/backlog.md')],
    [root, "rm -rf 'own/a\u202eb'", BASH_CURATED('own/a\\u202eb/.omelette/backlog.md')],
    [own, "cd \"$d\" && rm -rf '.omelette/ledger-\u202e.md'", BASH_CURATED('ledger-\\u202e.md')], // the command's word, no file's
  ]);
  // A Write's refusal, and the name of the agent a command too deep to read is refused for: a process of its own.
  const fire = (event) => {
    const r = spawnSync(process.execPath, [GUARD], { input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: own, ...event }), encoding: 'utf8', env: ENV, timeout: 20000 });
    assert.equal(r.status, 2, r.stderr);
    return r.stderr;
  };
  assert.match(fire({ tool_name: 'Write', tool_input: { file_path: join(own, 'a\u202eb', '.omelette', 'backlog.md'), content: 'x' } }), /^a\\u202eb\/\.omelette\/backlog\.md is appended to/);
  assert.match(fire({ tool_name: 'Bash', agent_type: 'x\u202ey', tool_input: { command: '$['.repeat(100000) } }), /^x\\u202ey: command too deep to read/);
});
