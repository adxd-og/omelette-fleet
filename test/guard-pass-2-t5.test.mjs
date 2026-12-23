/**
 * omelette-fleet :: test/guard-pass-2-t5.test.mjs
 * Guard pass 2, T5 (spec 2026-12-16): the match budget answers in time. A step is charged what its token's test costs
 * — a bracket's step its own cost and each member's, in letter steps (the guard's STEP COSTS, measured) — and so is a
 * path a glob reaches: each push of its walk, and each path a reader takes (HIT COSTS, the session's ruling 2). No
 * clock is read. Pinned by step count: words that charge exactly MATCH_STEPS_MAX pass and one step more is refused,
 * where the same words with a letter in place of the bracket, or matching no name, pass. And by one relative bound: the
 * held shapes of 1.16.0 (1 024 words of `[0-9]`, and of `[[:digit:]]`, over 20 000 names) are refused within ten times
 * the CPU time of a letter-only shape that spends the same budget, in one process with it. Driven through the rendered guard as a child
 * process; the sizes are built from the costs pinned below (COSTS), never read from the guard's text: a cost changed
 * there moves the boundary off the rows, and they fail.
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
  const dir = mkdtempSync(join(tmpdir(), 'omelette-guard-t5-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/**
 * The match budget and what each step and each hit is charged, in letter steps, as the spec's T5 and the session's
 * ruling set them for 1.17.0 (the guard's MATCH_STEPS_MAX, the STEP COSTS and the HIT COSTS): pinned here, so that a
 * cost lowered in the guard leaves these rows on the wrong side of the budget.
 */
const COSTS = {
  MATCH_STEPS_MAX: 67_108_864, // 1 << 26
  WALK_PUSH_COST: 225,
  RM_HIT_COST: 315,
  RECURSIVE_HIT_COST: 410,
  COPY_HIT_COST: 575,
  FIND_HIT_COST: 900,
  FENCE_HIT_COST: 1850,
  BRACKET_STEP_COST: 2,
  MEMBER_COST: 1,
  RANGE_COST: 2,
  CLASS_COST: 4,
  COLLATED_RANGE_COST: 16,
};
const pinned = (name) => COSTS[name];

const NAMES = 20000;
/** Directories that too-short words fill the budget with: big/ (f00000.txt … f19999.txt), then 1000 and 100 names. */
const DIRS = [['big', NAMES], ['d1000', 1000], ['d100', 100]];

const project = (parent) => {
  const root = join(parent, 'proj');
  for (const d of ['.omelette/reports', 'src', 'out']) mkdirSync(join(root, d), { recursive: true });
  for (const f of ['.omelette/backlog.md', '.omelette/decisions.md', '.omelette/ledger-x.md', 'src/a.js']) writeFileSync(join(root, f), 'x\n');
  return root;
};
const names = (dir, n) => {
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i++) writeFileSync(join(dir, `f${String(i).padStart(5, '0')}.txt`), '');
};

/** One project for the file, with the DIRS; and a second one beside it, where the reviewer works outside the first. */
const parent = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t5-')));
const dir = (() => {
  const root = project(parent);
  for (const [d, size] of DIRS) names(join(root, d), size);
  return root;
})();
const elsewhere = project(join(parent, 'other'));

const eventOf = (command, { cwd = dir, agent } = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command }, ...(agent ? { agent_type: agent } : {}) });

function fire(command, who = {}) {
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(eventOf(command, who)), encoding: 'utf8', cwd: who.cwd ?? dir, timeout: 30000 });
  return { code: r.status, err: (r.stderr || '').trim() };
}

/** `width` lowercase letters spelling k, so that words built from distinct k are distinct walks. */
const letters = (k, width) => Array.from({ length: width }, (_, i) => String.fromCharCode(97 + (Math.floor(k / 26 ** i) % 26))).join('');

const MAX = pinned('MATCH_STEPS_MAX');
const W = pinned('WALK_PUSH_COST');
const tooMuch = (who) => `${who}: too much to match — the command's patterns would take over ${MAX} steps against its paths; split it`;

/** What a word over one directory charges: its walk's two pushes (its start, the directory), `perName` for each of `count` names, and each hit's push and `reader`'s read of it. */
const wordCost = (count, perName, hits = 0, reader = 0) => 2 * W + count * perName + hits * (W + reader);

/**
 * Words that charge exactly `rest` with the main words before them, and one step more: too-short words (`*` and eleven
 * letters, longer than every name there, so that each name costs its comparison alone) over the DIRS, then one over a
 * directory made for the row holding what is left — and over one holding a name more. `at` prefixes each word.
 */
function fill(rest, row, at = '') {
  const words = [];
  let k = 0;
  for (const [d, size] of DIRS) {
    while (rest - wordCost(size, 1) >= 2 * W) {
      words.push(`${at}${d}/*${letters(k++, 11)}`);
      rest -= wordCost(size, 1);
    }
  }
  const left = rest - 2 * W;
  assert.ok(left >= 0 && left < 1000, `${row}: ${left} steps left for the last word`);
  names(join(dir, `pad-${row}`), left);
  names(join(dir, `pad-${row}-1`), left + 1);
  const last = `*${'z'.repeat(11)}`;
  return { at: [...words, `${at}pad-${row}/${last}`], over: [...words, `${at}pad-${row}-1/${last}`] };
}

test('a bracket step is charged what it costs: words that charge exactly the budget pass, one step more is refused, and a letter in its place passes', () => {
  const BRACKET = pinned('BRACKET_STEP_COST');
  const MEMBER = pinned('MEMBER_COST');
  const RANGE = pinned('RANGE_COST');
  const CLASS = pinned('CLASS_COST');
  const COLLATED = pinned('COLLATED_RANGE_COST');
  // Each bracket fails on every name's first character, `f`: a name charges its comparison and the bracket's step —
  // two steps, as many as the letter `x` in its place takes.
  const KINDS = [
    ['a range, which bash also reads in the locale\'s order', '[0-9]', BRACKET + RANGE + COLLATED],
    ['a class', '[[:digit:]]', BRACKET + CLASS],
    ['a set of three characters', '[abc]', BRACKET + 3 * MEMBER],
    ['two ranges and a character, each tested twice', '[a-e0-9_]', BRACKET + 2 * (RANGE + COLLATED) + 2 * MEMBER],
  ];
  KINDS.forEach(([kind, bracket, charge], row) => {
    const perWord = wordCost(NAMES, 1 + charge);
    const n = Math.floor((MAX - 2 * W) / perWord);
    assert.ok(n >= 1, `${kind}: one word of ${bracket} over ${NAMES} names stays inside the budget`);
    const words = Array.from({ length: n }, (_, k) => `big/${bracket}*${letters(k, 3)}`);
    const { at, over } = fill(MAX - n * perWord, `b${row}`);
    const r0 = fire(`rm ${[...words, ...at].join(' ')}`);
    assert.equal(r0.code, 0, `${kind}: ${n} words of ${bracket}, charged ${charge} a step, and short words spend exactly ${MAX}: ${r0.err}`);
    const command = `rm ${[...words, ...over].join(' ')}`;
    const r = fire(command);
    assert.equal(r.code, 2, `${kind}: one step past ${MAX} is refused: ${r.err}`);
    assert.equal(r.err, tooMuch('main thread'));
    const letter = fire(command.replaceAll(bracket, 'x'));
    assert.equal(letter.code, 0, `${kind}: the same comparisons with the letter x in place of ${bracket} charge one a step: ${letter.err}`);
  });
});

test('a hit is charged what it costs, per walk push and per path each reader takes: words that charge exactly the budget pass, one step more is refused, and the same words matching nothing pass', () => {
  // Sixteen words that match every name in big/ in eleven steps (the comparison, then ten tokens); each with its last
  // character `x`, the same steps and no hit.
  const hits = Array.from({ length: 16 }, (_, m) => `${m & 1 ? '?' : 'f'}?????${m & 2 ? '?' : '.'}${m & 4 ? '?' : 't'}${m & 8 ? '?' : 'x'}t`);
  const READERS = [
    ['rm', pinned('RM_HIT_COST'), (words) => `rm ${words.join(' ')}`],
    ['rm -r', pinned('RECURSIVE_HIT_COST'), (words) => `rm -r ${words.join(' ')}`],
    ['cp into a directory', pinned('COPY_HIT_COST'), (words) => `cp ${words.join(' ')} out/`],
    ['a find\'s start points', pinned('FIND_HIT_COST'), (words) => `find ${words.join(' ')} -delete`],
    // The reviewer outside its project: rm's read of each path for the curated rule, then the fence's.
    ['the reviewer\'s fence', pinned('RM_HIT_COST') + pinned('FENCE_HIT_COST'), (words) => `rm ${words.join(' ')}`, { cwd: elsewhere, agent: 'omelette-reviewer' }, `${dir}/`],
  ];
  READERS.forEach(([reader, cost, make, who = {}, at = ''], row) => {
    const perWord = wordCost(NAMES, 11, NAMES, cost);
    const n = Math.floor((MAX - 2 * W) / perWord);
    assert.ok(n >= 1 && n <= hits.length, `${reader}: ${n} words of ${NAMES} hits fit the budget`);
    const words = hits.slice(0, n).map((h) => `${at}big/${h}`);
    const fills = fill(MAX - n * perWord, `h${row}`, at);
    const r0 = fire(make([...words, ...fills.at]), who);
    assert.equal(r0.code, 0, `${reader}: ${n} words of ${NAMES} hits, each charged ${W} and ${cost}, and short words spend exactly ${MAX}: ${r0.err}`);
    const r = fire(make([...words, ...fills.over]), who);
    assert.equal(r.code, 2, `${reader}: one step past ${MAX} is refused: ${r.err}`);
    assert.equal(r.err, tooMuch(who.agent ?? 'main thread'));
    const none = fire(make([...words.map((w) => `${w.slice(0, -1)}x`), ...fills.over]), who);
    assert.equal(none.code, 0, `${reader}: the same steps matching no name charge no hit: ${none.err}`);
  });
});

test('the held shapes, 1 024 words of [0-9] and of [[:digit:]] over 20 000 names, are refused within ten times the CPU time of a letter-only shape that spends the same budget', () => {
  const tails = ['.txt', '.tx?', '.t?t', '.?xt', '[.]txt', '.txt*', '*.txt', '.t[t]t'];
  const shape = (set, other) => (m) => 'big/f' + Array.from({ length: 5 }, (_, i) => ((m >> i) & 1 ? set : other)).join('') + tails[(m >> 5) & 7] + '?'.repeat((m >> 8) & 3);
  // `*` and four letters: each name a restart per character, about twelve steps, and no hit; some 280 words spend the budget.
  const plain = Array.from({ length: 1024 }, (_, k) => `big/*${letters(k, 4)}`);
  const sets = [['[0-9]', '[0-8]'], ['[[:digit:]]', '[[:digit:]8]']];
  const held = sets.map(([set, other]) => [...new Set(Array.from({ length: 1024 }, (_, m) => shape(set, other)(m)))]);
  const [control, ...answers] = guardBatch(guardPath, [plain, ...held].map((words) => eventOf(`rm ${words.join(' ')}`)), { cwd: dir });
  assert.equal(control.status, 2, `the letter-only shape spends the budget: ${control.stderr}`);
  assert.equal(control.stderr.trim(), tooMuch('main thread'));
  for (const [i, [set]] of sets.entries()) {
    const r = answers[i];
    assert.equal(r.status, 2, `the held shape of ${set} is refused: ${r.stderr}`);
    assert.equal(r.stderr.trim(), tooMuch('main thread'));
    assert.ok(r.cpuMs <= 10 * control.cpuMs, `${held[i].length} words of ${set} refused after ${r.cpuMs} ms of CPU, the letter-only shape after ${control.cpuMs} ms: past ten times`);
  }
});
