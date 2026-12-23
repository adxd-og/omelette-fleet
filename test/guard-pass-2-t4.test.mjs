/**
 * omelette-fleet :: test/guard-pass-2-t4.test.mjs
 * 1.17.0, a bracket that holds a slash (the guard's second pass, T4): zsh reads a bracket whose set holds a `/` as one
 * set inside one path component, the `/` in it matching nothing, where bash splits the word at the `/` and reads two
 * literal components. The curated rule and the reviewer's fence read the word both ways. The rendered guard is fired as
 * Claude Code fires it — a child process, the event on stdin, exit 2 refuses — from a project whose `.omelette/` holds
 * curated files, and every refused command stands beside a control that passes. What zsh 5.9 and bash 3.2.57 did with
 * each form (run 2026-12-17) is in the guard's comment on zshComponents.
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
const L = '.omelette/ledger-x.md';
const CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;
const CODER = 'omelette-coder';
const REVIEWER = 'omelette-reviewer';
const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';

/** The guard as `rules --hooks` writes it; `proj` holds every curated file, `other` lies beside it. */
function sandbox() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guard-pass-2-t4-')));
  const guard = join(root, 'omelette-guard.mjs');
  writeFileSync(guard, renderHookFile(HOOK_FILES[0], '1.2.3'));
  const proj = join(root, 'proj');
  for (const dir of [join(proj, '.omelette', 'reports'), join(proj, 'src'), join(root, 'other'), join(root, 'home')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proj, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(proj, '.omelette', 'decisions.md'), '# decisions\n');
  writeFileSync(join(proj, '.omelette', 'ledger-x.md'), '# ledger x\nbranch: main\n');
  for (const file of [join(proj, 'src', 'a.js'), join(proj, 'src', 'b.js'), join(root, 'other', 'a.txt')]) writeFileSync(file, 'x\n');
  return { guard, root, proj, env: { PATH: process.env.PATH, HOME: join(root, 'home') } };
}

/** The guard started as a process for each event, as Claude Code starts it: `rows` of one test go this way, the rest to one process. */
const started = (path, events, { cwd, env }) => events.map((event) => {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20000, env });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
});

/** Each row `[command, sentence]` fired from `cwd` (the project by default) as `agent` (none: the main session): '' passes in silence. */
function rows(s, agent, list, cwd = s.proj, answer = guardBatch) {
  const answers = answer(s.guard, list.map(([command]) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) })), { cwd, env: s.env });
  for (const [i, [command, sentence]] of list.entries()) {
    const r = answers[i];
    assert.equal(r.status, sentence ? 2 : 0, `${JSON.stringify(command)} (${agent || 'main session'}) → ${r.status} ${r.stderr}`);
    assert.equal(r.stderr.trim(), sentence, JSON.stringify(command));
  }
}

test('the curated rule: a word whose bracket holds a / is also read as zsh reads it, one set in one component', () => {
  const s = sandbox();
  for (const agent of [undefined, CODER]) {
    rows(s, agent, [
      ['rm .omelette/b[a/x]cklog.md', CURATED(B)], //          the spec's row
      ['echo x > .omelette/b[a/x]cklog.md', CURATED(B)],
      ['rm .omelette/ledger-[x/y].md', CURATED(L)],
      ['rm .omelette/dec[i/x]sions.md', CURATED(D)],
      ['rm .omele[t/x]te/backlog.md', CURATED(B)], //          in a directory component
      ['rm .omelett[e/x]/b[a/x]cklog.md', CURATED(B)], //      two in one word
      ['rm .omelette/b[!/]cklog.md', CURATED(B)], //           a negated / is any one character
      ["rm .omelette/b[a'/'x]cklog.md", CURATED(B)], //        a quoted / is a / all the same
      ['rm .omelette/b[a/../x]cklog.md', CURATED(B)], //       one set: no `..` in it
      ['rm -r .omelett[e/x]', CURATED(B)],
      ['find .omelett[e/x] -delete', CURATED(B)],
      ['echo .omelette/b[a/x]cklog.md | xargs rm', CURATED(B)],
      ['rm .omelett[e/]backlog.md', ''], //                    the spec's control: neither shell expands it
      ['ls src/[a/b].js', ''], //                              the spec's control
      ['rm src/[a/b].js', ''], //                              zsh removes src/a.js and src/b.js
      ['rm .omelette/b[/]cklog.md', ''], //                    a set of / alone matches nothing
      ['rm .omelette/b[a-/]cklog.md', ''], //                  a reversed range holds nothing
      ['rm .omelette/b\\[a/x]cklog.md', ''], //                an escaped [ opens no set
      ['rm .omelette/b[a/xcklog.md', ''], //                   an unclosed [: zsh's bad pattern runs nothing
      ['rm .omelette/b[[.a.]/]cklog.md', ''], //               zsh's [. opens nothing: the set closes at the first ]
      ['echo x >> .omelette/b[a/x]cklog.md', ''], //           an append
    ]);
  }
});

test('the curated rule after a cd it cannot follow: zsh\'s last component, in the directory zsh reads before it', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['cd "$D" && rm .omelette/b[a/x]cklog.md', CURATED('backlog.md')],
    ['cd "$D" && rm .omelette/ledger-[q/y]*', CURATED('ledger-[q/y]*')],
    ['cd "$D" && find .omelett[e/x] -delete', CURATED('.omelett[e/x]')], // named as zsh reads it, not `x]`
    ['cd "$D" && rm -r .omelett[e/x]', CURATED('.omelett[e/x]')],
    ['cd "$D" && rm .omelett[e/]backlog.md', ''],
    ['cd "$D" && rm src/[a/b].js', ''],
    ['cd "$D" && find src/[a/b] -delete', ''],
  ]);
});

test('zsh\'s reading matches no `.` or `..` with a glob component, where bash\'s `.?` is `..`', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['rm ../.omelette/b[a/x]cklog.md', CURATED(B)],
    ['rm .?/.omelette/backl?g.md', CURATED(B)], //            bash's reading: `.?` is `..`
    ['rm .?/.omelette/b[a/x]cklog.md', ''], //               zsh's `.?` is never `..`; bash reads b[a and x]cklog.md
  ], join(s.proj, 'src'), started);
});

test('the reviewer\'s fence: a write zsh lands in the project from outside it is refused; outside, and for anyone else, it passes', () => {
  const s = sandbox();
  rows(s, REVIEWER, [
    ['echo x > ../pr[o/x]j/src/a.js', FENCE], //              the spec's row
    [`echo x > ${s.root}/pr[o/x]j/src/a.js`, FENCE],
    ['rm ../pr[o/x]j/src/a.js', FENCE],
    ['cp src/a.js ../pr[!/]j/src/b.js', FENCE],
    ['rm .omelette/b[a/x]cklog.md', CURATED(B)], //          the curated rule answers first, as for the plain path
    ['echo x > ../ot[h/x]er/a.txt', ''], //                  zsh's other/a.txt: outside the project
    ['echo x > ../pr[o/x]j/src/new.js', ''], //              no match in zsh, and bash's pr[o/ is not there
  ]);
  for (const agent of [undefined, CODER]) rows(s, agent, [['echo x > ../pr[o/x]j/src/a.js', '']]);
});

// Fix round 1, G1 (run 2026-12-17, zsh 5.9 `-f`, bash 3.2.57): zsh expands `sr[c/x]/../.omelette/backlog.md` to
// src/../.omelette/backlog.md when a directory matches `sr[c/x]`, and runs nothing ("no matches found") when none does,
// or when the path after it is not there; bash leaves the word as written.
test('a `..` after the bracket component goes up from what zsh matched: the curated file it lands on is refused', () => {
  const s = sandbox();
  for (const agent of [undefined, CODER]) {
    rows(s, agent, [
      ['rm sr[c/x]/../.omelette/backlog.md', CURATED(B)],
      ['rm .omelett[e/x]/../.omelette/backlog.md', CURATED(B)],
      ['echo x > sr[c/x]/../.omelette/backlog.md', CURATED(B)],
      ['rm -r sr[c/x]/../.omelette', CURATED(B)],
      ['find sr[c/x]/../.omelette -delete', CURATED(B)],
      ['echo .omelett[e/x]/../.omelette/backlog.md | xargs rm', CURATED(B)],
      ['rm .omelett[e/x]/reports/../../.omelette/backlog.md', CURATED(B)], // the `..` that reaches the bracket comes later
      ['rm sr[c/x]/../src/a.js', ''], //                                     lands on a file that is not curated
      ['ls sr[c/x]/../.omelette/backlog.md', ''], //                         reads
      ['rm sr[q/x]/../.omelette/backlog.md', ''], //                         nothing matches sr[q/x]: zsh runs nothing
      // refused before this round, and still: the `..` folded as text leaves `.omelett[e/x]`, which reaches the backlog
      // (zsh itself runs nothing here, no `pr[o/x]j` being in the project)
      ['rm pr[o/x]j/../.omelett[e/x]/backlog.md', CURATED(B)],
    ]);
  }
  rows(s, REVIEWER, [
    ['echo x > ../pr[o/x]j/../proj/src/a.js', FENCE],
    ['echo x > ../ot[h/x]er/../proj/src/a.js', FENCE],
    ['rm ../ot[h/x]er/../proj/src/a.js', FENCE],
    ['echo x > ../ot[h/x]er/../other/a.txt', ''], //                       zsh's ../other/../other/a.txt: outside
  ]);
  for (const agent of [undefined, CODER]) rows(s, agent, [['echo x > ../ot[h/x]er/../proj/src/a.js', '']]);
});

// Fix round 1, G2 (run 2026-12-17): with ../other/backlog.md there, zsh copies it over .omelette/backlog.md for each
// refused row below (moves it, for mv), where bash leaves the word; a control copies notes.md into .omelette/, or
// backlog.md into src/. The source lands under its last component as zsh splits the word.
test('a directory copy lands its source under the last component zsh reads, not the part after the `/` in a set', () => {
  const s = sandbox();
  writeFileSync(join(s.root, 'other', 'backlog.md'), '# other\n');
  writeFileSync(join(s.root, 'other', 'notes.md'), '# notes\n');
  for (const agent of [undefined, CODER]) {
    rows(s, agent, [
      ['echo ../other/b[a/x]cklog.md | xargs -I{} cp {} .omelette/', CURATED(B)],
      ['cd "$D" && cp ../other/b[a/x]cklog.md .omelette/', CURATED('backlog.md')],
      ['cd "$D" && mv ../other/b[a/x]cklog.md .omelette/', CURATED('backlog.md')],
      ['cp ../other/n[o/x]tes.md .omelette/', ''], //                         zsh's notes.md is not curated
      ['echo ../other/n[o/x]tes.md | xargs -I{} cp {} .omelette/', ''],
      ['cd "$D" && cp ../other/n[o/x]tes.md .omelette/', ''],
      ['cp ../other/b[a/x]cklog.md src/', ''], //                             lands in src/
      ['echo ../other/b[a/x]cklog.md | xargs -I{} cp {} src/', ''],
      ['cd "$D" && cp ../other/b[a/x]cklog.md src/', ''],
    ]);
  }
});

// The release's fix dispatch (D), each row run on 2026-12-17 with real find, cp, mv and rm under bash 3.2 and zsh 5.9
// (fix-d-result.txt): each refused row removed or changed the backlog in zsh, each control left it in both.
test('release fix D1–D2: a find\'s start point ending in `/.` is zsh\'s component before it, and a source made by the same command lands under zsh\'s last component', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['cd "$D" && find .omelett[e/x]/. -delete', CURATED('.omelett[e/x]')],
    ['cd "$D" && find .omelett[e/x]/./ -delete', CURATED('.omelett[e/x]')],
    ['cd "$D" && rm -rf .omelett[e/x]/.', ''], //                 rm refuses a last component `.`
    ['cd "$D" && find sr[c/x]/. -delete', ''],
    ['mkdir other; echo z > other/backlog.md; cp other/b[a/x]cklog.md .omelette/', CURATED(B)],
    ['mkdir other; echo z > other/backlog.md; mv other/b[a/x]cklog.md .omelette/', CURATED(B)],
    ['mkdir other; echo z > other/backlog.md; cp other/b[a/x]cklog.md src/', ''],
    ['mkdir other; echo z > other/notes.md; cp other/n[o/x]tes.md .omelette/', ''],
  ]);
});

// Fix round 1 of the release fix, D2: a source whose slash-bracket is in a directory component, made by the same command;
// each refused row overwrote the backlog in zsh 5.9 on 2026-12-17 (round1-d2-result.txt), bash 3.2 matching nothing.
test('fix round 1: a slash-bracket in a directory component lands the source\'s last component in the curated directory, for rsync and ln -f too', () => {
  const s = sandbox();
  rows(s, undefined, [
    ['mkdir other; echo z > other/backlog.md; rsync o[t/x]her/backlog.md .omelette/', CURATED(B)],
    ['mkdir other; echo z > other/backlog.md; ln -f o[t/x]her/backlog.md .omelette/', CURATED(B)],
    ['mkdir other; echo z > other/backlog.md; cp o[t/x]her/backlog.md .omelette', CURATED(B)],
    ['mkdir other; echo z > other/n.md; cp o[t]her/n.md .omelette/', ''],
  ]);
});
