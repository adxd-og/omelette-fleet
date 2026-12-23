/**
 * omelette-fleet :: test/tester-guard-pass-2-t5.test.mjs
 * Guard pass 2, T5 (spec 2026-12-16, "The match budget answers in time"; the session's ruling after it: a hit is a step
 * too), the tester's rows: what test/guard-pass-2-t5.test.mjs leaves open (run 2026-12-17, a plain copy of the repository,
 * one mutant at a time). That file pins every cost it sums (until the release's fix dispatch it read them from the
 * guard's text, so a constant edited to nothing moved the expected sums with it and passed); and its boundary rows end on a
 * comparison, so `>` against `>=` in a bracket's step, in the loop's step, and a bracket token with no cost (zsh's
 * empty set) are seen by none. Rows here:
 *   - the boundary at the step that lands on it: a letter, a [0-9], zsh's empty set [!] (a cost-less token would poison
 *     the budget with NaN, and every later comparison is false);
 *   - a bracket of eight ranges, 1 024 words that reach no hit, refused within ten times a letter-only control — the held
 *     shapes of the other file are spent by their hits' charge as much as by the bracket's;
 *   - a floor, in counts that do not come from the guard's source and sit at about a third of what was measured: twelve
 *     words that each match every one of 20 000 names are refused for every reader; a reviewer outside its project
 *     refuses three of them where the main thread passes the same three (the fence on top of rm); forty words that walk
 *     20 000 directories and name nothing are refused (the push of a walk);
 *   - a ceiling, the brief of this task: a single plain word over 50 000 names passes, for the main session and a
 *     coder (rm, rm -r, cp, mv, find, a bracket range). The reviewer outside its project is a row of its own: its fence
 *     charges 2 390 steps a hit, so a word of 20 000 paths passes and one of 50 000 is refused (ruled 2026-12-17).
 * Driven through the rendered guard as a child process; the one time bound is CPU time against a control of the same
 * process (fixtures/guard-batch.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-t5t-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

const project = (parent) => {
  const root = join(parent, 'proj');
  for (const d of ['.omelette/reports', 'src', 'out']) mkdirSync(join(root, d), { recursive: true });
  for (const f of ['.omelette/backlog.md', '.omelette/decisions.md', '.omelette/ledger-x.md', 'src/a.js']) writeFileSync(join(root, f), 'x\n');
  return root;
};
const names = (dir, n, subdirs = false) => {
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i++) {
    const name = `${subdirs ? 'd' : 'f'}${String(i).padStart(5, '0')}`;
    if (subdirs) mkdirSync(join(dir, name));
    else writeFileSync(join(dir, `${name}.txt`), '');
  }
};

// big/: 20 000 names; huge/: 50 000; dirs/: 20 000 subdirectories. One project for the file, and a second beside it
// where the reviewer works outside the first.
const parent = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5t-')));
const dir = project(parent);
names(join(dir, 'big'), 20000);
names(join(dir, 'huge'), 50000);
names(join(dir, 'dirs'), 20000, true);
const elsewhere = project(join(parent, 'other'));

const eventOf = (command, { cwd = dir, agent } = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

function fire(command, who = {}) {
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(eventOf(command, who)), encoding: 'utf8', cwd: who.cwd ?? dir, timeout: 30000 });
  return { code: r.status, err: (r.stderr || '').trim() };
}
const MAX = 1 << 26;
const tooMuch = (who) => `${who}: too much to match — the command's patterns would take over ${MAX} steps against its paths; split it`;

// Sixteen distinct words that each match every name of big/ (`f00000.txt`) in eleven steps: the first character, the
// dot, the t and the x each a letter or a `?`.
const hits = Array.from({ length: 16 }, (_, m) => `${m & 1 ? '?' : 'f'}?????${m & 2 ? '?' : '.'}${m & 4 ? '?' : 't'}${m & 8 ? '?' : 'x'}t`);

const READERS = [
  ['rm', (words) => `rm ${words.join(' ')}`],
  ['rm -r', (words) => `rm -r ${words.join(' ')}`],
  ['cp into a directory', (words) => `cp ${words.join(' ')} out/`],
  ['a find\'s start points', (words) => `find ${words.join(' ')} -delete`],
];

// The boundary at the step that lands on it (the rows of guard-pass-2-t5.test.mjs end their sum on a comparison, a letter's
// step: `>` against `>=` in the step that tests a bracket, and in the loop's step, is the one change none of them sees).
// Too-short words fill the budget to the last 2 W + (a few) steps; the last word then takes its names two steps each (a
// letter that fails on the first character) or 21 (`[0-9]`: the step, the range read by code point and by collation).
// The costs these rows land on, pinned (spec T5; the guard's WALK_PUSH_COST and STEP COSTS for 1.17.0), never read from
// the guard's text: a cost changed there moves the boundary off the rows.
const W = 225; //        a walk's push
const BRACKET = 2; //    a bracket's own step
const RANGE = 2; //      a range read by code point…
const COLLATED = 16; //  …and by collation
const letters = (k) => Array.from({ length: 11 }, (_, i) => String.fromCharCode(97 + (Math.floor(k / 26 ** i) % 26))).join('');
names(join(dir, 'd1000'), 1000);
names(join(dir, 'd100'), 100);

test('boundary: a budget met exactly by the last step, a bracket\'s or a letter\'s, passes, and one step more is refused', () => {
  const bracket = BRACKET + RANGE + COLLATED;
  const KINDS = [
    ['a letter that fails on the first character', (d) => `${d}/zzz*`, 2],
    ['a [0-9] that fails on the first character', (d) => `${d}/[0-9]*zzz`, 1 + bracket],
    // `[!]` with no `]` after it is a literal run in bash and zsh's empty set, any one character, in zsh (globReading): bash's
    // reading fails at the second character (3 steps); zsh's takes the set's step (the bracket's own cost) and fails at the third.
    ['zsh\'s empty set [!], read by both shells', (d) => `${d}/f[!]x*`, 6 + BRACKET],
  ];
  KINDS.forEach(([kind, last, perName], row) => {
    names(join(dir, `fin-${row}`), 1000);
    let rest = MAX - (2 * W + 1000 * perName);
    const words = [];
    let k = 0;
    for (const [d, size] of [['big', 20000], ['d1000', 1000], ['d100', 100]]) {
      while (rest - (2 * W + size) >= 2 * W) { words.push(`${d}/*${letters(k++)}`); rest -= 2 * W + size; }
    }
    const left = rest - 2 * W;
    assert.ok(left >= 0 && left < 1000, `${kind}: ${left} steps left for the pad word`);
    names(join(dir, `pad-${row}`), left);
    names(join(dir, `pad-${row}-1`), left + 1);
    const pad = (d) => `${d}/*${'z'.repeat(11)}`;
    const at = fire(`rm ${[...words, pad(`pad-${row}`), last(`fin-${row}`)].join(' ')}`);
    assert.equal(at.code, 0, `${kind}: exactly ${MAX} steps, the last of them the last word's: ${at.err}`);
    const over = fire(`rm ${[...words, pad(`pad-${row}-1`), last(`fin-${row}`)].join(' ')}`);
    assert.equal(over.code, 2, `${kind}: one step more: ${over.err}`);
    assert.equal(over.err, tooMuch('main thread'));
  });
});

// The held shapes of guard-pass-2-t5.test.mjs (1 024 words of `[0-9]` over names they mostly match) are spent by the hits'
// charge as much as by the bracket's: with the bracket charged one step again they are refused in 0.2 s all the same
// (run 2026-12-17, the catalogue's guard-match-bracket-step-one). A word that fails on its second character reaches no
// hit, and eight ranges in its bracket cost, tested twice, ~140 letter steps: charged as one, 1 024 of them are not refused at
// all and pass after 15 to 25 times the letter-only control (1.16.0: 2.6 s), charged what they cost they are refused in less.
test('a bracket of eight ranges, read in two orders, is charged what it costs: 1 024 words that reach no hit are refused within ten times a letter-only control', () => {
  const plain = Array.from({ length: 1024 }, (_, k) => `big/*${letters(k).slice(0, 4)}`);
  const eight = 'a-bc-de-fg-hi-jk-lm-no-p';
  const words = Array.from({ length: 1024 }, (_, k) => `big/f[${eight}]${letters(k).slice(0, 4)}`);
  const [control, r] = guardBatch(guardPath, [plain, words].map((w) => eventOf(`rm ${w.join(' ')}`)), { cwd: dir });
  assert.equal(control.status, 2, `the letter-only control spends the budget: ${control.stderr}`);
  assert.equal(r.status, 2, `1 024 words of eight ranges spend the budget: ${r.stderr}`);
  assert.equal(r.stderr.trim(), tooMuch('main thread'));
  assert.ok(r.cpuMs <= 10 * control.cpuMs, `refused after ${r.cpuMs} ms of CPU, the letter-only control after ${control.cpuMs} ms: past ten times`);
});

test('floor: twelve words that each match all of 20 000 names are refused as too much to match, for every reader', () => {
  for (const [reader, make] of READERS) {
    const words = hits.slice(0, 12).map((h) => `big/${h}`);
    const r = fire(make(words));
    assert.equal(r.code, 2, `${reader}: twelve words of 20 000 hits each: ${r.err}`);
    assert.equal(r.err, tooMuch('main thread'), `${reader}: the refusal names the budget`);
    // The same words matching nothing take the same comparisons and charge no hit: they pass.
    const none = fire(make(words.map((w) => `${w.slice(0, -1)}x`)));
    assert.equal(none.code, 0, `${reader}: the same twelve words matching no name: ${none.err}`);
  }
});

test('floor: a reviewer outside its project pays the fence on top of rm: three words of 20 000 hits are refused where the main thread passes them', () => {
  const words = hits.slice(0, 3).map((h) => `${dir}/big/${h}`);
  const main = fire(`rm ${words.join(' ')}`, { cwd: elsewhere });
  assert.equal(main.code, 0, `three words of 20 000 hits are within the budget for rm: ${main.err}`);
  const reviewer = fire(`rm ${words.join(' ')}`, { cwd: elsewhere, agent: 'omelette-reviewer' });
  assert.equal(reviewer.code, 2, `the fence reads each of the 60 000 paths again: ${reviewer.err}`);
  assert.equal(reviewer.err, tooMuch('omelette-reviewer'));
});

test('floor: the push of a walk is charged: forty words that walk 20 000 directories and name nothing are refused, eight pass', () => {
  const words = (n) => Array.from({ length: n }, (_, k) => `dirs/*/z${String(k).padStart(3, '0')}`);
  const few = fire(`rm ${words(8).join(' ')}`);
  assert.equal(few.code, 0, `eight such words are within the budget: ${few.err}`);
  const many = fire(`rm ${words(40).join(' ')}`);
  assert.equal(many.code, 2, `forty such words: ${many.err}`);
  assert.equal(many.err, tooMuch('main thread'));
});

test('ceiling: a single plain word over 50 000 names passes, for the main session and a coder', () => {
  const commands = [
    'rm huge/*.txt', 'rm huge/*', 'rm -r huge/*', 'rm -rf huge/*.txt', 'cp huge/*.txt out/', 'cp huge/* out/', 'mv huge/* out/',
    'find huge/* -delete', "find huge/* -name '*.tmp' -delete", 'rm huge/f[0-4]*.txt', 'rm huge/*[0-9].txt', 'rm huge/*.tmp',
  ];
  for (const agent of [undefined, 'omelette-coder']) {
    for (const command of commands) {
      const r = fire(command, { agent });
      assert.equal(r.code, 0, `${agent ?? 'main thread'}: ${command}: ${r.err}`);
    }
  }
});

// A reviewer whose project is elsewhere pays rm's read of each path and then the fence's (about 2 390 steps a hit with the
// constants of 1.17.0): a word of about 28 100 paths is the last that passes (the orchestrator's ruling, 2026-12-17: the
// fence's reader costs what it costs; 1.16.0 passed 50 000). The rows sit a clear margin either side: 20 000 pass, 50 000
// are refused with the budget's own sentence.
test('ceiling: a reviewer outside the project it names passes a single plain word of 20 000 paths and is refused one of 50 000', () => {
  for (const [command, want] of [[`rm ${dir}/big/*.txt`, 0], [`rm -r ${dir}/big/*`, 0], [`rm ${dir}/huge/*.txt`, 2], [`rm -r ${dir}/huge/*`, 2]]) {
    const r = fire(command, { cwd: elsewhere, agent: 'omelette-reviewer' });
    assert.equal(r.code, want, `${command}: ${r.err}`);
    if (want === 2) assert.equal(r.err, tooMuch('omelette-reviewer'), command);
  }
});
