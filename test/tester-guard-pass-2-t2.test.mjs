/**
 * omelette-fleet :: test/tester-guard-pass-2-t2.test.mjs
 * 1.17.0 T2 (spec .omelette/specs/2026-12-16-guard-pass-2-design.md), what test/guard-pass-2-t2.test.mjs leaves
 * unpinned: a `git clean` pathspec the guard cannot place (a glob, a magic one) read as `.` (the amendment of
 * 2026-12-16, both gits removed `.omelette/` on 2026-12-16); the git rule's own sentence for a guarded role on every
 * `git clean` it refused before; the spellings of each rule (a `cd` before, `-C`, `-c`, `env`, `command`, a group, an
 * option cluster, a path that lands on a curated file from another directory); and what must not change — the
 * reviewer's fence verdicts and the touched record. The rendered guard is fired as the main session and as a guarded
 * role, from a project whose `.omelette/` holds curated files; exit 2 refuses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const B = '.omelette/backlog.md';
const L = '.omelette/ledger-x.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';
const TESTER = 'omelette-tester';
const REVIEWER = 'omelette-reviewer';
const TREE = (role) => `${role} never discards work in the tree (a checkout of paths, a forced checkout or switch, a restore of the work tree, a clean); report instead`;
const ID = 'abcdef0123456789';

function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t2-tester-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  const home = join(root, 'home');
  const subagents = join(home, '.claude', 'projects', '-proj', 's-1', 'subagents');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), subagents]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'decisions.md'), '# decisions\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  writeFileSync(join(proj, 'src', 'a.js'), 'x\n');
  const where = { proj, src: join(proj, 'src'), om: join(proj, '.omelette'), rep: join(proj, '.omelette', 'reports') };
  return { root, guard, where, subagents, env: { PATH: process.env.PATH, HOME: home } };
}

function fire(s, event, cwd) {
  const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20000, env: s.env });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}

/** Each row `[command, sentence]` from `where[at]` as `agent` (none: the main session): '' passes in silence, a RegExp refuses and matches. */
function rows(s, at, agent, list) {
  const cwd = s.where[at];
  const wrong = [];
  const events = list.map(([command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) }));
  const answers = guardBatch(s.guard, events, { cwd, env: s.env });
  for (const [i, [command, sentence]] of list.entries()) {
    const r = answers[i];
    const said = r.stderr.trim();
    const want = sentence instanceof RegExp || sentence ? 2 : 0;
    const ok = r.status === want && (sentence instanceof RegExp ? sentence.test(said) : said === sentence);
    if (!ok) wrong.push(`${JSON.stringify(command)} (${agent || 'main session'} in ${at}) → ${r.status} ${said || '(silent)'}`);
  }
  assert.deepEqual(wrong, [], 'rows the guard answered otherwise than the spec');
}

/** After a `cd` the sentence names the file as written there, not from the root. */
const AFTER_CD = /backlog\.md is appended to, never rewritten; to replace it on purpose, move it first$/;

test('rule 1, amendment of 2026-12-16: a pathspec the guard cannot place, a glob or a magic one, is read as `.`', () => {
  const s = sandbox();
  rows(s, 'proj', undefined, [
    ["git clean -fdx '*.md'", CURATED(B)], //                   run, git 2.38.1 and 2.54: .omelette/backlog.md gone
    ["git clean -xf '*backlog.md'", CURATED(B)], //             run: gone
    ["git clean -xf '.omel*'", CURATED(B)], //                  run: .omelette/ gone
    ["git clean -xf '.omelette*'", CURATED(B)], //              run: .omelette/ gone
    ["git clean -xf ':/'", CURATED(B)], //                      run: .omelette/ gone
    ["git clean -xf ':/.omelette'", CURATED(B)], //             run: .omelette/ gone
    ["git clean -n -xf '*.md'", ''], //                         a dry run
    ["git clean -fd '*.md'", ''], //                            no x: the ignored directory stays
  ]);
});

test('rule 1, amendment of 2026-12-16: the same from src, where `:/` and `../*` reach the root\'s .omelette/', () => {
  const s = sandbox();
  rows(s, 'src', undefined, [
    ["git clean -fdx ':/'", CURATED(B)], //                     run: .omelette/ gone, from src
    ["git clean -xf ':(top).omelette'", CURATED(B)], //         run: gone
    ["git clean -xf '../*'", CURATED(B)], //                    run: gone
    ["git clean -fdx '*.md'", CURATED(B)],
    ['git clean -fdx', ''], //                                  from src, no pathspec: the root's .omelette/ stays
  ]);
});

test('rule 1 for a guarded role: the git rule\'s own sentence answers every git clean it refused before (spec T2.1)', () => {
  const s = sandbox();
  for (const role of [CODER, TESTER, REVIEWER]) {
    rows(s, 'proj', role, [
      ['git clean -fdx', TREE(role)],
      ['git clean -fdX', TREE(role)],
      ['git clean -dx', TREE(role)],
      ['git clean -xf .omelette', TREE(role)],
      ['git clean -fdX -e .omelette', TREE(role)],
      ['git -c clean.requireForce=false clean -dx', TREE(role)],
      ['git clean -fdx -e .omelette', TREE(role)],
      ['git clean -fdx src', TREE(role)],
      ['git clean -n -fdx', ''],
    ]);
  }
});

test('rule 1: the spellings of a git clean that reaches .omelette/, and the ones that do not', () => {
  const s = sandbox();
  rows(s, 'proj', undefined, [
    ['cd .omelette && git clean -fdx', AFTER_CD],
    ['git -C .omelette clean -fdx', CURATED(B)],
    ['git -C src -C .. clean -fdx', CURATED(B)],
    ['git -C src clean -fdx .. ', CURATED(B)],
    ['env git clean -fdx', CURATED(B)],
    ['command git clean -fdx', CURATED(B)],
    ['git -c core.x=y clean -fdx', CURATED(B)],
    ['git --no-pager clean -fdx', CURATED(B)],
    ['git -C . --no-pager -c a=b clean -fdx', CURATED(B)],
    ['true && git clean -fdx', CURATED(B)],
    ['(git clean -fdx)', CURATED(B)],
    ['git clean -fdx | cat', CURATED(B)],
    ['git clean -xdf', CURATED(B)],
    ['git clean -fxd', CURATED(B)],
    ['git clean -fdxq', CURATED(B)],
    ['git clean -fdx --force', CURATED(B)],
    ['git clean --force -d -x', CURATED(B)],
    ['git clean -fdx --quiet', CURATED(B)],
    ['git clean -fdx -- .', CURATED(B)],
    ['git clean -fdx --end-of-options .', CURATED(B)],
    ['git clean -fdXe .omelette', CURATED(B)], //                -X: the exclude makes it ignored, git removes it
    ['git clean -fdx -e src', CURATED(B)], //                    an exclude that names something else protects nothing
    ['git clean -fdx --exclude=src', CURATED(B)],
    ['git clean -xf ./.omelette', CURATED(B)],
    ['git clean -xf src/../.omelette', CURATED(B)],
    ['git clean -xf .omelette/reports/..', CURATED(B)],
    ['git clean -xf ./', CURATED(B)],
    ['git clean -xf src/..', CURATED(B)],
    ['git clean -xf src .omelette', CURATED(B)], //              a second pathspec
    ['git clean -xf .omelette/ledger-x.md', CURATED(L)], //      the sentence names the file it is about
    ['git clean -xf .omelette/decisions.md', CURATED('.omelette/decisions.md')],
    ['git clean --dry-run --no-dry-run -fdx', CURATED(B)], //    fail-closed, as `-n --no-dry-run`
    ['git clean -fdxn', ''],
    ['git clean -nfdx', ''],
    ['git clean -fdx -n', ''],
    ['git clean -fdx -- src', ''],
    ['git clean -fd -- -x', ''], //                              past `--` a word is a pathspec, not an option
    ['git clean -fd --end-of-options -x', ''], //                run, both gits: backlog intact, `-x` is a pathspec past it
    ['git clean -fdx -e ./.omelette', CURATED(B)], //            run, both gits: .omelette/ gone, the pattern protects nothing
    ['git clean -fdX src', ''],
    ['git clean -xf .omelette/reports src', ''],
    ['git clean -fdx -e src -e .omelette', ''],
    ['git clean -fdx --exclude src --exclude=.omelette', ''],
    ['git clean -fdxe .omelette', ''], //                        `e` takes `.omelette`, as in `-fdx -e .omelette`
    ['cd src && git clean -fdx', ''],
    ['git -C src clean -fdx', ''],
    ['git clean -fdx src/a.js', ''],
    ['git clean -fd -e .omelette', ''],
    ['git clean -q', ''],
    ["git commit -m 'git clean -fdx'", ''], //                   a word of text is no command
    ['echo git clean -fdx', ''],
  ]);
  rows(s, 'src', undefined, [
    ['cd .. && git clean -fdx', AFTER_CD],
    ['git -C .. clean -fdx', CURATED(B)],
    ['git clean -fdx ../.omelette', CURATED(B)],
    ['git clean -fdx ../src', ''],
    ['git clean -xf .', ''],
  ]);
  rows(s, 'om', undefined, [
    ['git clean -fdx', CURATED(B)], //                            from inside .omelette/ the `.` is .omelette/
    ['git clean -fdx ..', CURATED(B)],
    ['git clean -fdx reports', ''],
  ]);
  rows(s, 'rep', undefined, [
    ['git clean -fdx', ''], //                                    it removes the reports alone
    ['git clean -fdx ..', CURATED(B)],
    ['git clean -fdx ../..', CURATED(B)],
  ]);
});

test('rule 1 through xargs and find -exec: a pathspec that reaches .omelette/ is refused where the static words are read', () => {
  const s = sandbox();
  rows(s, 'proj', undefined, [
    ['xargs git clean -xf .omelette', CURATED(B)],
    ['echo . | xargs git clean -xf', CURATED(B)],
    ['echo .omelette | xargs -n1 git clean -xf', CURATED(B)],
    ['find src -exec git clean -xf .omelette \\;', CURATED(B)],
    ['find . -maxdepth 0 -exec git clean -fdx \\;', CURATED(B)],
    ['echo src | xargs git clean -xf', ''],
    ['find src -name a.js -exec git clean -fdx src \\;', ''],
  ]);
});

test('rule 2: --output and git archive -o, the spellings that land on a curated file, and the ones that do not', () => {
  const s = sandbox();
  rows(s, 'proj', undefined, [
    [`git rev-list HEAD --output=./${B}`, CURATED(B)],
    [`git rev-list HEAD --output=src/../${B}`, CURATED(B)],
    ['git rev-list HEAD --output=.omelette//backlog.md', CURATED(B)],
    ['git rev-list HEAD --output=.omelette/reports/../backlog.md', CURATED(B)],
    [`git rev-list --output=${B} HEAD`, CURATED(B)],
    [`git rev-list --output ${B} HEAD`, CURATED(B)],
    [`git rev-list --end-of-options --output=${B}`, CURATED(B)],
    [`git rev-list HEAD --output=out.txt --output=${B}`, CURATED(B)], // every one of them is read
    [`git rev-list HEAD --output=${B} --output=out.txt`, CURATED(B)],
    [`git rev-list HEAD --output=${L}`, CURATED(L)],
    ['git -C src rev-list HEAD --output=../.omelette/backlog.md', CURATED(B)],
    ['git -C .omelette rev-list HEAD --output=backlog.md', CURATED(B)],
    ['git -C src -C ../.omelette rev-list HEAD --output=backlog.md', CURATED(B)], // -C is cumulative: src, then ../.omelette
    ['git -C .omelette -C reports rev-list HEAD --output=../backlog.md', CURATED(B)],
    ['git -C .omelette -C reports rev-list HEAD --output=backlog.md', ''], //          .omelette/reports/backlog.md
    [`git -c a=b rev-list HEAD --output=${B}`, CURATED(B)],
    [`git --no-pager rev-list HEAD --output=${B}`, CURATED(B)],
    [`git --git-dir=.git rev-list HEAD --output=${B}`, CURATED(B)],
    [`env git rev-list HEAD --output=${B}`, CURATED(B)],
    [`command git rev-list HEAD --output=${B}`, CURATED(B)],
    ['cd .omelette && git rev-list HEAD --output=backlog.md', AFTER_CD],
    ['cd src && git rev-list HEAD --output=../.omelette/backlog.md', AFTER_CD],
    [`git stash show -p --output=${B}`, CURATED(B)],
    [`git stash list --stat --output=${B}`, CURATED(B)],
    [`git stash --output=${B}`, CURATED(B)],
    [`git archive --format=tar -o ${B} HEAD`, CURATED(B)],
    [`git archive --prefix=x/ -o ${B} HEAD`, CURATED(B)],
    [`git archive -v -o ${B} HEAD`, CURATED(B)],
    [`git archive HEAD src -o ${B}`, CURATED(B)],
    [`git archive HEAD -o ./${B}`, CURATED(B)],
    [`git archive --list --output=${B}`, CURATED(B)],
    ['git -C .omelette archive HEAD -o backlog.md', CURATED(B)],
    [`git archive -o ${L} HEAD`, CURATED(L)],
    ['git rev-list HEAD --output=.omelette/reports/new.md', ''],
    ['git rev-list HEAD --output=.omelette/new.md', ''],
    [`git rev-list HEAD -- --output=${B}`, ''], //                past `--` a word is a revision or a path
    [`git stash show -- --output=${B}`, ''], //                   run, both gits: backlog intact, stash show reads it as a path
    ['git rev-list HEAD --output', ''],
    ['git rev-list HEAD --output=', ''],
    ['git archive -o', ''],
    ['git archive -ob HEAD', ''],
    ['git -C src rev-list HEAD --output=backlog.md', ''], //      src/backlog.md
    ['git -c a=b archive -o /tmp/a.tar HEAD', ''],
    ['cd src && git rev-list HEAD --output=backlog.md', ''],
  ]);
  rows(s, 'src', undefined, [
    [`git rev-list HEAD --output=../${B}`, CURATED(B)],
    [`git archive HEAD -o ../${B}`, CURATED(B)],
    ['git rev-list HEAD --output=backlog.md', ''],
  ]);
  rows(s, 'om', undefined, [
    ['git rev-list HEAD --output=backlog.md', CURATED(B)],
    ['git archive HEAD -o backlog.md', CURATED(B)],
  ]);
});

test('rule 3: git bundle create and git config -f, the spellings that land on a curated file, and the reads that pass', () => {
  const s = sandbox();
  rows(s, 'proj', undefined, [
    [`git bundle create ./${B} HEAD`, CURATED(B)],
    [`git bundle create --quiet ${B} HEAD`, CURATED(B)],
    [`git bundle create --progress ${B} HEAD`, CURATED(B)],
    [`git bundle create --version=3 ${B} --all`, CURATED(B)],
    [`git bundle create -q -q ${B} HEAD`, CURATED(B)],
    ['git -C .omelette bundle create backlog.md HEAD', CURATED(B)],
    ['cd .omelette && git bundle create backlog.md HEAD', AFTER_CD],
    [`git bundle create ${L} HEAD`, CURATED(L)],
    [`git bundle create /tmp/x.b ${B}`, ''], //                  the file is /tmp/x.b, the backlog a revision argument
    ['git bundle create /tmp/x.b --all', ''],
    [`git bundle unbundle ${B}`, ''],
    [`git bundle list-heads ${B}`, ''],
    ['git bundle create', ''],
    ['git bundle create -- ', ''],
    [`git bundle ${B} create HEAD`, ''],
    [`git -c a=b config -f ${B} a.b c`, CURATED(B)],
    [`git config --file ${B} --unset-all a.b`, CURATED(B)],
    [`git config --file=${B} --add a.b c`, CURATED(B)],
    [`git config --file ${B} --null a.b c`, CURATED(B)],
    [`git config --file ${B} --comment hi a.b c`, CURATED(B)],
    [`git config --file ${B} --bool a.b true`, CURATED(B)],
    [`git config --file ${B} --int a.b 3`, CURATED(B)],
    [`git config -t bool -f ${B} a.b true`, CURATED(B)],
    [`git config -tbool -f ${B} a.b true`, CURATED(B)],
    [`git config -f ${B} -- a.b c`, CURATED(B)],
    [`git config -f ${B} a.b c d`, CURATED(B)],
    [`git config -f ${B} -l --unset a.b`, CURATED(B)], //          a write word beside a read mode writes
    [`git config -f ${B} --unset a.b --get`, CURATED(B)],
    [`git config -f ${B} -f /tmp/x a.b c`, CURATED(B)], //         the last -f wins in git, both are read
    [`git config -f /tmp/x -f ${B} a.b c`, CURATED(B)],
    [`git config -f /tmp/x --file=${B} a.b c`, CURATED(B)],
    [`git config -f ${B} set a.b c`, CURATED(B)],
    [`git config -f ${B} edit`, CURATED(B)],
    [`git config edit -f ${B}`, CURATED(B)],
    [`git config --global -f ${B} a.b c`, CURATED(B)],
    [`git config --local --file ${B} a.b c`, CURATED(B)],
    [`git config --blob HEAD:x -f ${B} a.b c`, CURATED(B)],
    [`git config -f ./${B} a.b c`, CURATED(B)],
    [`git config -f .omelette//backlog.md a.b c`, CURATED(B)],
    ['git -C .omelette config -f backlog.md a.b c', CURATED(B)],
    ['cd .omelette && git config -f backlog.md a.b c', AFTER_CD],
    [`env git config -f ${B} a.b c`, CURATED(B)],
    [`git config -ef ${B}`, CURATED(B)],
    [`git config -f ${B} --unset-all`, CURATED(B)],
    [`git config --file ${B} --remove-section`, CURATED(B)],
    [`git config --file ${B} --replace-all a.b c`, CURATED(B)],
    [`git config --file ${B} --edit`, CURATED(B)],
    [`git config -f ${L} a.b c`, CURATED(L)],
    [`git config --file ${B} --get-all a.b`, ''],
    [`git config --file ${B} --get-regexp a`, ''],
    [`git config --file ${B} --list --show-origin`, ''],
    [`git config --file ${B} --name-only -l`, ''],
    [`git config --file ${B} --null --list`, ''],
    [`git config --file ${B} --default x --get a.b`, ''],
    [`git config -f ${B}`, ''],
    [`git config -f ${B} --`, ''],
    [`git config -f ${B} --get a.b c`, ''], //                       positionals after a read mode are its value pattern
    [`git config -f ${B} --get-all a.b c`, ''],
    [`git config -f ${B} --list a.b c`, ''],
    [`git config --file ${B} get a.b`, ''],
    [`git config --file ${B} list`, ''],
    [`git config set a.b c --file ${B}`, ''], //                     options stop at the first positional, a usage error on 2.54
    [`git config -fe ${B}`, ''], //                                  `f` takes `e` as its file: the backlog is a key
    [`git config -lf ${B}`, ''],
    [`git config -f ${B} -zl`, ''],
    ['git config -f /tmp/x a.b c', ''],
    ['git config --global a.b c', ''],
  ]);
  rows(s, 'src', undefined, [
    [`git bundle create ../${B} HEAD`, CURATED(B)],
    [`git config -f ../${B} a.b c`, CURATED(B)],
    ['git config -f backlog.md a.b c', ''],
    ['git bundle create backlog.md HEAD', ''],
  ]);
});

test('what must not change: the reviewer\'s fence and the guarded roles\' sentences for the writers the git rule did not refuse', () => {
  const s = sandbox();
  const fence = new RegExp(`^${REVIEWER} writes nothing but`);
  rows(s, 'proj', REVIEWER, [
    ['git log --output=src/a.js', fence], //                  a log-family --output is a fenced write, as before
    ['git rev-list HEAD --output=src/a.js', ''], //           the fence reads no more than it did (curatedOnly)
    ['git archive -o src/a.js HEAD', ''],
    ['git bundle create src/a.js HEAD', ''],
    ['git rev-list HEAD --output=/tmp/zz', ''],
    ['git archive -o ../x.tar HEAD', ''],
    ['find src -exec git rev-list HEAD --output=/tmp/zz \\;', ''],
    ['find src -exec git bundle create /tmp/x.b HEAD \\;', ''],
    ['find src -delete', fence], //                           a find that deletes is fenced, as before
    ['echo src/a.js | xargs git archive HEAD -o', ''], //     a name xargs hands a curated-rule writer is no fenced write
    ['echo src/a.js | xargs git rev-list HEAD --output', ''],
    ['echo src/a.js | xargs rm', fence], //                   …while one it hands rm is
    ['git clean -fdx src', TREE(REVIEWER)],
    ['git config -f src/a.js a.b c', /^omelette-reviewer never writes git config/],
    [`git rev-list HEAD --output=${B}`, CURATED(B)],
  ]);
  rows(s, 'proj', CODER, [
    ['git rev-list HEAD --output=src/a.js', ''],
    ['git archive -o src/a.js HEAD', ''],
    ['git bundle create src/a.js HEAD', ''],
    ['git clean -n -x', ''],
    ['git clean -nx -d', ''],
    ['git clean -fdx src', TREE(CODER)],
  ]);
  rows(s, 'proj', undefined, [['git clean -fdx src', '']]);
});

test('what must not change: the touched record names the git writes it named before, and none of the curated rule\'s', () => {
  const s = sandbox();
  const commands = [
    'git log --output=out.txt',
    'git rev-list HEAD --output=rev.txt',
    'git archive -o arch.tar HEAD',
    'git bundle create b.bundle HEAD',
    'git config -f cfg.ini a.b c',
    'git clean -xf .omelette',
    'git clean -fdx',
    'find src -exec git clean -xf .omelette \\;',
    'echo x > plain.txt',
  ];
  const transcript = join(s.subagents, `agent-${ID}.jsonl`);
  const line = (k, command) => JSON.stringify({ type: 'assistant', isSidechain: true, agentId: ID, message: { role: 'assistant', content: [{ type: 'tool_use', id: `b${k}`, name: 'Bash', input: { command } }] } });
  writeFileSync(transcript, `${commands.map((command, k) => line(k, command)).join('\n')}\n`);
  const cwd = s.where.proj;
  const r = fire(s, { hook_event_name: 'SubagentStop', cwd, agent_id: ID, agent_type: CODER, agent_transcript_path: transcript }, cwd);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
  const text = readFileSync(join(cwd, '.omelette', 'reports', `touched-${CODER}-${ID.slice(0, 8)}.md`), 'utf8');
  assert.deepEqual(text.split('\n').filter((l) => l.startsWith('- ')), ['- out.txt (bash write)', '- plain.txt (bash write)'], text);
});

test('rule 1, amendment of 2026-12-16: `?`, `[` and `\\` are glob characters to git too, and a pathspec that holds one removes what it matches', () => {
  const s = sandbox();
  rows(s, 'proj', undefined, [
    ["git clean -xf '.omelett?/backlog.md'", CURATED(B)], //   run, git 2.38.1 and 2.54, 2026-12-16: .omelette/backlog.md gone
    ["git clean -xf '.omelette/backlog.m?'", CURATED(B)], //   run: gone
    ["git clean -xf '.omelett[e]/backlog.md'", CURATED(B)], // run: gone
    ["git clean -xf '.omelett\\e/backlog.md'", CURATED(B)], // run: gone
    ["git clean -n -xf '.omelett?/backlog.md'", ''], //        a dry run
    ["git clean -fd '.omelett?/backlog.md'", ''], //           no x: the ignored directory stays
  ]);
  // The answer for one directory is not the answer for the other reading of it: a recursive removal of src does not
  // stand in for a pathspec the guard reads at the top of the repository, from the same directory.
  rows(s, 'proj', undefined, [
    ["rm -rf src; git -C src clean -fdx '*.md'", CURATED(B)],
    ["rm -rf src; git -C src clean -fdx", ''],
  ]);
});

test('what must not change, held refusal: a plain curated write beside a curatedOnly git write answers a guarded role as before, and a find that only a curatedOnly write feeds is no fenced write', () => {
  const s = sandbox();
  for (const role of [CODER, TESTER, REVIEWER]) {
    rows(s, 'proj', role, [
      [`rm ${B}; git archive -o /tmp/x.tar HEAD`, CURATED(B)], //          the plain write answers first, whatever follows it
      [`echo x > ${B}; git bundle create /tmp/x.b HEAD`, CURATED(B)],
      [`git rev-list HEAD --output=/tmp/zz; rm ${B}`, CURATED(B)],
      [`rm ${B}; git clean -fdx src`, CURATED(B)], //                      …and before the git rule's own sentence
      [`git clean -fdx src; rm ${B}`, CURATED(B)],
      [`rm ${B}; git config -f /tmp/zz a.b c`, CURATED(B)],
      [`git checkout .; echo x > ${B}`, CURATED(B)],
    ]);
  }
  rows(s, 'proj', REVIEWER, [
    ['find src -exec rm {} \\;', new RegExp(`^${REVIEWER} writes nothing but`)], //   a find that runs a writer is fenced, as before
    ['find src -exec git archive -o {} HEAD \\;', ''], //                        …one that runs only a curatedOnly writer is not
    ['find src -exec git bundle create {} HEAD \\;', ''],
  ]);
});

test('rule 1, amendment of 2026-12-16, through xargs: a pathspec fed to git clean that the guard cannot place is read as `.`', () => {
  const s = sandbox();
  // Run with the real xargs by argv, git 2.38.1 and 2.54, 2026-12-16: `*.md` and `:/` fed to `git clean -fdx` / `-xf`
  // each remove .omelette/backlog.md, as the same words typed on the command line do.
  rows(s, 'proj', undefined, [
    ["xargs git clean -fdx '*.md'", CURATED(B)], //                 typed: refused today
    ["echo '*.md' | xargs git clean -fdx", CURATED(B)],
    ["echo ':/' | xargs git clean -xf", CURATED(B)],
    ["printf '%s\\n' '*.md' | xargs -n1 git clean -fdx", CURATED(B)],
    ["echo '*.md' | xargs git clean -n -fdx", ''], //                a dry run
    ["echo '*.md' | xargs git clean -fd", ''], //                    no x
    ['echo src | xargs git clean -fdx', ''],
  ]);
});
