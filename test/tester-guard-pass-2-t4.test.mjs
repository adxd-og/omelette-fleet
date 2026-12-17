/**
 * omelette-fleet :: test/tester-guard-pass-2-t4.test.mjs
 * 1.17.0 T4 (spec 2026-12-16, "A bracket that holds a slash"), the tester's rows. zsh reads a bracket whose set holds a
 * `/` as one set in one path component; the guard reads the word that way beside bash's. Each row below was run for
 * real on 2026-12-17 in a throwaway directory, zsh 5.9 (`-f`) and bash 3.2.57, before it was written: the commands
 * and what each shell did are in the row's comment. The rendered guard is fired as Claude Code fires it (a child
 * process, the event on stdin, exit 2 refuses).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';

const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';

/** The guard as `rules --hooks` writes it, and a project `proj` beside a directory `other`, each in a root of its own. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-tester-t4-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src', 'sub'), join(root, 'other'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  for (const file of ['.omelette/backlog.md', '.omelette/decisions.md', '.omelette/ledger-x.md', 'src/a.js']) writeFileSync(join(proj, file), 'x\n');
  writeFileSync(join(root, 'other', 'a.txt'), 'x\n');
  return { guard, root, proj, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

/** Each row `[command, sentence]` fired from `cwd` as `agent` (none: the main session): '' passes in silence. */
function rows(s, agent, list, cwd = s.proj) {
  for (const [command, sentence] of list) {
    const event = { hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) };
    const r = spawnSync(process.execPath, [s.guard], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20000, env: s.env });
    assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal((r.stderr || '').trim(), sentence, JSON.stringify(command));
  }
}

test('a set that opens on `]` holds a `/` for zsh all the same: the curated rule reads it', () => {
  const s = sandbox();
  for (const agent of [undefined, 'omelette-coder']) {
    rows(s, agent, [
      // zsh 5.9 removes backlog.md for each (`]` is the set's first member, the `/` a member after it); bash 3.2: no such file
      ['rm .omelette/b[]/a]cklog.md', CURATED('.omelette/backlog.md')],
      ['rm .omelette/b[!]/x]cklog.md', CURATED('.omelette/backlog.md')], //  any character but `]`, `/` and `x`
      ['rm .omelette/b[^]/x]cklog.md', CURATED('.omelette/backlog.md')],
    ]);
  }
});

test('after a cd the guard cannot follow, zsh\'s reading keeps the directory it names: a bracket word in another directory passes', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['cd "$D" && rm out/b[a/x]cklog.md', ''], //                 out/backlog.md is not a curated file
    ['cd "$D" && rm out/ledger-[x/y].md', ''],
    ['cd "$D" && rm out/s[r/x]c/../backlog.md', ''], //          zsh folds `s[r/x]c/..` away: out/backlog.md
    ['cd "$D" && rm .omelett[e/x]', ''], //                      rm without -r names the directory only: it refuses it itself
    ['cd "$D" && rm -r .omelett[e/x]', CURATED('.omelett[e/x]')],
    ['cd "$D" && rm ./b[a/x]cklog.md', CURATED('backlog.md')], // the directory may be a `.omelette`
  ]);
});

test('a `..` that folds the bracket component away leaves zsh\'s reading standing: the curated file it reaches is refused', () => {
  const s = sandbox();
  for (const agent of [undefined, 'omelette-coder']) {
    rows(s, agent, [
      // zsh: `.omelett[e/x]` is `.omelette`, `..` is the project, and `.omelette/backlog.md` goes; bash 3.2: no such file
      ['rm .omelett[e/x]/../.omelette/backlog.md', CURATED('.omelette/backlog.md')],
      // zsh: `s[r/x]c` is `src`, `..` the project: backlog.md goes
      ['rm s[r/x]c/../.omelette/backlog.md', CURATED('.omelette/backlog.md')],
      ['echo x > .omelett[e/x]/../.omelette/decisions.md', CURATED('.omelette/decisions.md')],
      ['rm .omelett[e/x]/../.omelette/ledger-x.md', CURATED('.omelette/ledger-x.md')],
      // controls: the same fold reaching a file that is not curated, and the same word with no `/` in its set after the `..`
      ['rm s[r/x]c/../src/a.js', ''],
      ['rm s[r/x]c/../.omelette/reports/x.md', ''],
    ]);
  }
});

test('the reviewer\'s fence: a `..` that folds the bracket component away still lands in the project in zsh', () => {
  const s = sandbox();
  rows(s, 'omelette-reviewer', [
    // zsh: `pr[o/x]j` is `proj`; `../proj` from `proj/..` is the project: src/a.js is written; bash 3.2: no such directory
    ['echo x > ../pr[o/x]j/../proj/src/a.js', FENCE],
    ['rm ../pr[o/x]j/../proj/src/a.js', FENCE],
    // controls: the fold lands outside the project (zsh writes other/a.txt), as the plain path does
    ['echo x > ../ot[h/x]er/../other/a.txt', ''],
  ]);
  for (const agent of [undefined, 'omelette-coder']) rows(s, agent, [['echo x > ../pr[o/x]j/../proj/src/a.js', '']]);
});

// Fix round 1, re-test (2026-12-17): each row below was run for real in a throwaway directory, zsh 5.9 (`-f`) and bash 3.2.57;
// the mutants each one kills survived the implementer's file and the first four tests above.
test('a second `..` after the bracket component goes up again, from the directory the first went up to', () => {
  const s = sandbox();
  const outside = basename(s.root);
  for (const agent of [undefined, 'omelette-coder']) {
    rows(s, agent, [
      // zsh: `sr[c/x]/..` is the project, `..` the directory above it, `proj/.omelette/backlog.md` the file; bash 3.2: no such file
      ['rm sr[c/x]/../../proj/.omelette/backlog.md', CURATED('.omelette/backlog.md')],
      // two bracket components, two `..`: src/sub, src, the project
      ['rm sr[c/x]/s[u/x]b/../../.omelette/backlog.md', CURATED('.omelette/backlog.md')],
      ['rm sr[c/x]/s[u/x]b/../../src/a.js', ''], //          the same climb, to a file that is not curated
      ['rm sr[c/x]/../../other/a.txt', ''], //               and out of the project
    ]);
  }
  rows(s, 'omelette-reviewer', [
    // zsh: other, root, the directory above root, and back down: proj/src/a.js is written
    [`echo x > ../ot[h/x]er/../../${outside}/proj/src/a.js`, FENCE],
    [`echo x > ../ot[h/x]er/../../${outside}/other/a.txt`, ''],
  ]);
});

test('a word that opens on an absolute `/..` reads as zsh reads it: `/..` is `/`', () => {
  const s = sandbox();
  // zsh removes proj/.omelette/backlog.md, and writes proj/src/a.js for the reviewer; bash 3.2: no such file
  for (const agent of [undefined, 'omelette-coder']) rows(s, agent, [[`rm /..${s.proj}/.omelette/b[a/x]cklog.md`, CURATED('.omelette/backlog.md')]]);
  rows(s, 'omelette-reviewer', [[`echo x > /..${s.root}/pr[o/x]j/src/a.js`, FENCE]]);
});

test('two words that compile alike in the two shells\' readings are each read as their own: bash\'s `.?` is `..`, zsh\'s never', () => {
  const s = sandbox();
  // bash 3.2 removes backlog.md (its `.?` is `..`, its first word stays as written); zsh: no matches found, nothing runs
  rows(s, undefined, [
    ['rm .?/x[a/y]/../.omelette/backl?g.md .?/.omelette/backl?g.md', CURATED('.omelette/backlog.md')],
    ['rm .?/x[a/y]/../.omelette/backl?g.md', ''],
  ], join(s.proj, 'src'));
});

test('a source copied into a directory named without its slash lands under the name zsh reads', () => {
  const s = sandbox();
  writeFileSync(join(s.root, 'other', 'backlog.md'), '# other\n');
  // zsh copies other/backlog.md over .omelette/backlog.md; bash 3.2: no such file
  for (const agent of [undefined, 'omelette-coder']) {
    rows(s, agent, [
      ['echo ../other/b[a/x]cklog.md | xargs -I{} cp {} .omelette', CURATED('.omelette/backlog.md')],
      ['echo ../other/b[a/x]cklog.md | xargs -I{} cp {} src', ''],
    ]);
  }
});

test('after a cd the guard cannot follow, a `.` component does not name the directory before it, and a `**` may be the `.omelette` itself', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['cd "$D" && rm out/./b[a/x]cklog.md', ''],
    ['cd "$D" && rm ./out/b[a/x]cklog.md', ''],
    // zsh's `**/` is zero directories or more: it removes the `.omelette` it stands in (bash 3.2's `**` is one level: no such file)
    ['cd "$D" && rm **/b[a/x]cklog.md', CURATED('backlog.md')],
  ]);
});
