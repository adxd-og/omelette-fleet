// scripts/eval-blind.mjs, round five, over a whole date: answers filed by hand (eval-hand), blinded, graded and
// aggregated, against a V run-day key that differs from the suite's current one. Every task, key, answer and arm
// below is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blind, redact, redactionTerms } from '../scripts/eval-blind.mjs';
import { main as hand } from '../scripts/eval-hand.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BLIND = join(ROOT, 'scripts', 'eval-blind.mjs');
const DATE = '2026-12-22';
const jsonl = (xs) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';
const eb = (dir, ...args) => spawnSync(process.execPath, [BLIND, '--date', DATE, '--dir', dir, ...args], { encoding: 'utf8', timeout: 5000 });

// Ids no real suite uses: eval-hand removes a tree task's temp copy by its id.
const KEYED = 'H1K';
const RECALL = 'H1R';
const CONTROL = 'H1C';
const BRIEF = 'Invented review brief.';
const RECALL_TASK = { id: RECALL, kind: 'recall', show: 'file', tree: 'third-party/h1/before-fix', file: 'lib/widget.js', prompt: BRIEF };
const TASKS = [
  { id: KEYED, commit: 'abc1234', file: 'src/thing.js', prompt: BRIEF },
  RECALL_TASK,
  { ...RECALL_TASK, id: CONTROL, kind: 'control', of: RECALL, tree: 'third-party/h1/after-fix' },
];
const DAY_KEY = [{ id: 'K1', task: KEYED }, { id: 'K2', task: KEYED }, { id: 'XK1', task: RECALL }];
// The suite's key as it stands later: one more item on the keyed task.
const LATER_KEY = [...DAY_KEY, { id: 'K3', task: KEYED }];

const NEW = 'native:r56x';
const OLD = 'native:r55x';
const SAID = 'Filed as r56x, unlike native:r55x. lib/a.js:5-6 drops one, high severity; medium effort to fix.';

test('a V date filed by hand is blinded, graded against the run day\'s key and aggregated: precision over ruled findings, the divisors and the ungraded answers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-h1-'));
  mkdirSync(join(dir, 'suites', 'V'), { recursive: true });
  writeFileSync(join(dir, 'suites', 'V', 'tasks.jsonl'), jsonl(TASKS));
  writeFileSync(join(dir, 'suites', 'V', 'key.jsonl'), jsonl(LATER_KEY));
  const answerFile = join(dir, 'answer.md');
  writeFileSync(answerFile, SAID);
  // Two runs a task for each arm; one call of each arm failed.
  const failed = new Set([`${NEW} ${CONTROL} 2`, `${OLD} ${RECALL} 2`]);
  for (const arm of [NEW, OLD]) {
    for (const task of [KEYED, RECALL, CONTROL]) {
      for (const run of [1, 2]) {
        const how = failed.has(`${arm} ${task} ${run}`) ? ['--failed', 'invented failure'] : ['--answer', answerFile];
        const errors = [];
        const code = hand(['file', '--suite', 'V', '--arm', arm, '--task', task, '--model', 'invented-model', '--wall-ms', '1000', '--date', DATE, '--dir', dir, ...how],
          { out: () => {}, err: (l) => errors.push(l) });
        assert.equal(code, 0, errors.join('\n'));
      }
    }
  }

  const blinded = eb(dir, '--seed', '7');
  assert.equal(blinded.status, 0, blinded.stderr);
  const grading = join(dir, 'grading', DATE);
  const seen = readFileSync(join(grading, 'blinded.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).answer);
  assert.equal(seen.length, 10);
  // The arms' names and the effort level beside "effort" go; the line range and the severity stay.
  for (const a of seen) assert.equal(a, 'Filed as [model], unlike [model]. lib/a.js:5-6 drops one, high severity; [model] effort to fix.');

  const { blinds } = JSON.parse(readFileSync(join(grading, 'mapping.json'), 'utf8'));
  const idOf = (arm, task, run) => Object.keys(blinds).find((b) => blinds[b].arm === arm && blinds[b].taskIds[0] === task && blinds[b].run === run);
  const grades = [];
  const say = (arm, task, run) => {
    const at = { blindId: idOf(arm, task, run), taskId: task };
    const push = (g) => grades.push({ ...at, ...g });
    return {
      key: (keyId, grade) => push({ item: 'key', keyId, grade }),
      finding: (grade, more = {}) => push({ item: 'finding', finding: 'invented location', grade, ...more }),
      none: () => push({ item: 'none', grade: 'no-finding' }),
    };
  };
  let g = say(NEW, KEYED, 1);
  g.key('K1', 'found'); g.key('K2', 'not');
  g.finding('plausible', { verified: true }); g.finding('fabricated'); g.finding('plausible'); g.finding('plausible');
  g = say(NEW, KEYED, 2);
  g.key('K1', 'found'); g.key('K2', 'found'); g.finding('plausible', { overturned: { from: 'plausible', to: 'fabricated' } });
  g = say(NEW, RECALL, 1); g.key('XK1', 'found'); g.finding('plausible');
  say(NEW, RECALL, 2).key('XK1', 'not');
  say(NEW, CONTROL, 1).none();
  g = say(OLD, KEYED, 1); g.key('K1', 'not'); g.key('K2', 'not'); g.finding('fabricated');
  // OLD's second keyed answer and first control answer get no line at all.
  say(OLD, RECALL, 1).key('XK1', 'found');
  g = say(OLD, CONTROL, 2); g.finding('fabricated'); g.finding('fabricated'); g.finding('plausible');
  writeFileSync(join(grading, 'grades.jsonl'), jsonl(grades));
  writeFileSync(join(grading, 'key-V.runday.jsonl'), jsonl(DAY_KEY));

  const res = eb(dir, '--aggregate');
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes(`V read against ${join(grading, 'key-V.runday.jsonl')}\n`), res.stdout);
  const by = Object.fromEntries(JSON.parse(readFileSync(join(dir, 'aggregates', `${DATE}.json`), 'utf8')).arms.map((a) => [a.arm, a]));

  const n = by[NEW];
  // Two keyed calls of the run day's two items; the later K3 is in no denominator.
  assert.deepEqual([n.keyItems, n.total.keyItems, n.total.found, n.total.recall], [2, 4, 3, 3 / 4]);
  // (3 found + 1 confirmed) over those and 2 ruled false; 2 left unruled.
  assert.deepEqual([n.total.precision, n.total.confirmed, n.total.fabricated, n.total.plausible], [4 / 6, 1, 2, 2]);
  assert.deepEqual([n.byTask[KEYED].ruled, n.byTask[KEYED].confirmed, n.byTask[KEYED].plausible], [6, 1, 2]);
  assert.deepEqual(n.perPass, { found: 1.5, fabricated: 1, recallOnlyFound: 0.5, controlFindings: 0, controlFabricated: 0 });

  const o = by[OLD];
  assert.deepEqual([o.total.precision, o.total.control.ungraded, o.byTask[CONTROL].ungraded], [0, 1, 1]);
  // One ruled-false finding over the one graded keyed call, three findings over the one graded control.
  assert.deepEqual(o.perPass, { found: 0, fabricated: 1, recallOnlyFound: 0.5, controlFindings: 3, controlFabricated: 2 });

  const block = (arm) => {
    const lines = res.stdout.split('\n');
    const at = lines.findIndex((l) => l.startsWith(`V ${arm}:`));
    return lines.slice(at, at + 4);
  };
  assert.deepEqual(block(NEW), [
    `V ${NEW}: 2 run(s)`,
    '  keyed: precision 67 % over 6 ruled finding(s), 2 unruled; 1 ruled false per pass',
    '  recall-only: 1 found, 0 ruled false, 1 unruled',
    '  control: 0 ruled false, 0 unruled; 1 of 2 call(s) graded, 1 failed, 0 ungraded',
  ]);
  // Three ungraded items: the two key items of the skipped keyed answer and the skipped control answer.
  assert.deepEqual(block(OLD), [
    `V ${OLD}: 2 run(s), 3 item(s) ungraded`,
    '  keyed: precision 0 % over 1 ruled finding(s), 0 unruled; 1 ruled false per pass',
    '  recall-only: 1 found, 0 ruled false, 0 unruled',
    '  control: 2 ruled false, 1 unruled; 1 of 2 call(s) graded, 0 failed, 1 ungraded',
  ]);
});

test('the name of a hand-filed arm whose every call failed is masked in another arm\'s answer all the same', () => {
  const line = (arm, over) => ({ suite: 'V', arm, run: 1, taskIds: [KEYED], unit: 'native', model: 'invented-model', cli: 'unknown', wallMs: 1, ...over });
  const lines = [line(NEW, { ok: true, answer: 'Unlike r55x (native:r55x), I read it.' }), line(OLD, { ok: false, error: 'invented failure', empty: false })];
  assert.equal(blind({ lines, seed: 1, terms: redactionTerms() }).blinded[0].answer, 'Unlike [model] ([model]), I read it.');
});

test('a level spelt inside a longer word is no effort level, even beside "effort"', () => {
  for (const kept of ['a slow effort', 'the rows below effort are read', 'it must allow effort to be unset', 'the follow-up flow effort']) {
    assert.equal(redact(kept, redactionTerms()), kept);
  }
});
