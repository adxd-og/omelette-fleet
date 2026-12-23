// scripts/eval-blind.mjs — what round five changed: precision over ruled findings, the controls' divisor and their
// ungraded answers, the masking of a unit's footer and of a hand-filed arm's name, the run-day key and the fingerprint
// that covers it. Every answer, task, key and arm below is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { partialMark } from '../core/partial.mjs';
import { extractResult } from '../units/mistral/adapter.mjs';
import { aggregate, blind, redact, redactionTerms, rubric, setFingerprint } from '../scripts/eval-blind.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT = join(ROOT, 'scripts', 'eval-blind.mjs');
const DATE = '2026-12-22';
const jsonl = (xs) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';
const cli = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, '--date', DATE, '--dir', dir, ...args], { encoding: 'utf8', timeout: 5000 });

const ARM = 'native:r56x';
const entry = (suite, run, task, extra = {}) => ({
  suite, arm: ARM, run, taskIds: [task], unit: 'native', model: 'claude-opus-5-6', effort: 'xhigh', cli: 'fake 1.0', wallMs: 1000, usage: null, ...extra,
});
const failedOn = (run, task) => ({ ...entry('V', run, task), error: 'invented failure', empty: false });
const keyOn = (blindId, taskId, keyId, grade) => ({ blindId, taskId, item: 'key', keyId, grade });
const findingOn = (blindId, taskId, grade, extra = {}) => ({ blindId, taskId, item: 'finding', finding: 'invented location', grade, ...extra });
const noneOn = (blindId, taskId) => ({ blindId, taskId, item: 'none', grade: 'no-finding' });
const TASKS_V = [
  { id: 'V01', kind: 'keyed' }, { id: 'V02', kind: 'keyed' }, { id: 'X01', kind: 'recall' },
  { id: 'C01', kind: 'control', of: 'X01' }, { id: 'C02', kind: 'control', of: 'X01' },
];
const KEY_V = [{ id: 'V1K1', task: 'V01' }, { id: 'V1K2', task: 'V01' }, { id: 'V2K1', task: 'V02' }, { id: 'XK1', task: 'X01' }];
const armOf = ({ blinds, failed = [], grades = [], key = KEY_V }) => aggregate({
  grades, mapping: { date: DATE, seed: 1, blinds, failed }, keys: { R: [], V: key }, tasks: { V: TASKS_V },
}).arms[0];

// ─── (a) precision over ruled findings ───────────────────────────────────────

test('precision reads the ruled findings only: one left plausible counts neither for the arm nor against it, and is counted beside it', () => {
  const ruled = [
    keyOn('b1', 'V01', 'V1K1', 'found'), keyOn('b1', 'V01', 'V1K2', 'not'),
    findingOn('b1', 'V01', 'plausible', { verified: true }),
    // Ruled false by the session, and false as the grader left it.
    findingOn('b1', 'V01', 'plausible', { overturned: { from: 'plausible', to: 'fabricated' } }), findingOn('b1', 'V01', 'fabricated'),
  ];
  const left = [1, 2, 3].map(() => findingOn('b1', 'V01', 'plausible'));
  const blinds = { b1: entry('V', 1, 'V01') };
  const arm = armOf({ blinds, grades: [...ruled, ...left] });
  assert.deepEqual([arm.total.precision, arm.total.plausible, arm.total.findings], [2 / 4, 3, 7]);
  assert.deepEqual([arm.runs[0].precision, arm.mean.precision], [2 / 4, 2 / 4]);
  assert.equal(armOf({ blinds, grades: ruled }).total.precision, arm.total.precision, 'the unruled ones move nothing');
  // Nothing ruled: no precision, neither 0 nor 1.
  assert.equal(armOf({ blinds, grades: left }).total.precision, null);
});

test('ruled-false findings per pass are over the keyed calls that were graded: a failed call and an ungraded answer are not quiet ones', () => {
  const v01 = (b) => [keyOn(b, 'V01', 'V1K1', 'found'), keyOn(b, 'V01', 'V1K2', 'not'), findingOn(b, 'V01', 'fabricated'), findingOn(b, 'V01', 'fabricated'), findingOn(b, 'V01', 'plausible')];
  const v02 = (b) => [keyOn(b, 'V02', 'V2K1', 'not'), findingOn(b, 'V02', 'fabricated')];
  const whole = armOf({ blinds: { b1: entry('V', 1, 'V01'), b2: entry('V', 1, 'V02') }, grades: [...v01('b1'), ...v02('b2')] });
  assert.equal(whole.perPass.fabricated, 3, 'one pass: its own sum');
  const twice = armOf({
    blinds: { b1: entry('V', 1, 'V01'), b2: entry('V', 1, 'V02'), b3: entry('V', 2, 'V01'), b4: entry('V', 2, 'V02') },
    grades: [...v01('b1'), ...v02('b2'), ...v01('b3'), ...v02('b4')],
  });
  assert.equal(twice.perPass.fabricated, 3, 'two passes read as one');
  // Of four calls one failed and one was never graded: 3 over the two graded, times the two tasks. Key defects keep every call: a failed one finds nothing.
  const holes = armOf({
    blinds: { b1: entry('V', 1, 'V01'), b2: entry('V', 1, 'V02'), b3: entry('V', 2, 'V01') }, failed: [failedOn(2, 'V02')], grades: [...v01('b1'), ...v02('b2')],
  });
  assert.deepEqual([holes.perPass.fabricated, holes.perPass.found], [3, 0.5]);
  // No keyed call graded, or none made: no figure, never 0.
  assert.equal(armOf({ blinds: { b1: entry('V', 1, 'V01') } }).perPass.fabricated, null);
  assert.equal(armOf({ blinds: { b1: entry('V', 1, 'C01') }, grades: [findingOn('b1', 'C01', 'fabricated')] }).perPass.fabricated, null);
});

test('byTask holds what precision needs, so it can be read over any of the tasks and over all of them is the arm\'s own', () => {
  const arm = armOf({
    blinds: { b1: entry('V', 1, 'V01'), b2: entry('V', 2, 'V01'), b3: entry('V', 1, 'V02'), b4: entry('V', 1, 'C01') },
    grades: [
      keyOn('b1', 'V01', 'V1K1', 'found'), keyOn('b1', 'V01', 'V1K2', 'not'), findingOn('b1', 'V01', 'plausible', { verified: true }), findingOn('b1', 'V01', 'fabricated'), findingOn('b1', 'V01', 'plausible'),
      keyOn('b2', 'V01', 'V1K1', 'found'), keyOn('b2', 'V01', 'V1K2', 'found'),
      keyOn('b3', 'V02', 'V2K1', 'not'), findingOn('b3', 'V02', 'plausible'), findingOn('b3', 'V02', 'fabricated'),
      findingOn('b4', 'C01', 'plausible'), findingOn('b4', 'C01', 'fabricated'),
    ],
  });
  const counts = (t) => { const { confirmed, ruled, plausible } = arm.byTask[t]; return { confirmed, ruled, plausible }; };
  assert.deepEqual(['V01', 'V02', 'C01'].map(counts), [{ confirmed: 1, ruled: 5, plausible: 1 }, { confirmed: 0, ruled: 1, plausible: 1 }, { confirmed: 0, ruled: 1, plausible: 1 }]);
  const precisionOver = (...ts) => {
    const add = (f) => ts.reduce((n, t) => n + arm.byTask[t][f], 0);
    return (add('found') + add('confirmed')) / add('ruled');
  };
  assert.deepEqual([precisionOver('V01'), precisionOver('V02')], [4 / 5, 0]);
  assert.equal(precisionOver('V01', 'V02'), arm.total.precision);
});

/** A dated grading directory: the V suite and the given mapping and grades; R's files when given. Returns the dir. */
function gradedDir({ blinds, failed = [], grades, rTasks = null, rKey = null, runDayKey = null }) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-r5-'));
  const g = join(dir, 'grading', DATE);
  mkdirSync(g, { recursive: true });
  writeFileSync(join(g, 'mapping.json'), JSON.stringify({ date: DATE, seed: 1, blinds, failed }));
  writeFileSync(join(g, 'grades.jsonl'), jsonl(grades));
  for (const s of ['R', 'V']) mkdirSync(join(dir, 'suites', s), { recursive: true });
  writeFileSync(join(dir, 'suites', 'V', 'tasks.jsonl'), jsonl(TASKS_V));
  writeFileSync(join(dir, 'suites', 'V', 'key.jsonl'), jsonl(KEY_V));
  if (rTasks) writeFileSync(join(dir, 'suites', 'R', 'tasks.jsonl'), jsonl(rTasks));
  if (rKey) writeFileSync(join(dir, 'suites', 'R', 'key.jsonl'), jsonl(rKey));
  if (runDayKey) writeFileSync(join(g, 'key-R.runday.jsonl'), jsonl(runDayKey));
  return dir;
}
const aggregateIn = (dir) => JSON.parse(readFileSync(join(dir, 'aggregates', `${DATE}.json`), 'utf8'));

test('--aggregate prints, per arm and task kind, what is ruled and what is not', () => {
  const dir = gradedDir({
    blinds: { b1: entry('V', 1, 'V01'), b2: entry('V', 1, 'X01'), b3: entry('V', 1, 'C01'), b4: entry('V', 2, 'C01') },
    failed: [failedOn(1, 'C02')],
    grades: [
      keyOn('b1', 'V01', 'V1K1', 'found'), keyOn('b1', 'V01', 'V1K2', 'not'), findingOn('b1', 'V01', 'fabricated'), findingOn('b1', 'V01', 'plausible'), findingOn('b1', 'V01', 'plausible'),
      keyOn('b2', 'X01', 'XK1', 'found'), findingOn('b2', 'X01', 'plausible'),
      findingOn('b3', 'C01', 'plausible'), findingOn('b3', 'C01', 'fabricated'),
    ],
  });
  const res = cli(dir, '--aggregate');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /^V native:r56x: 2 run\(s\), 1 item\(s\) ungraded/m);
  assert.match(res.stdout, /^ {2}keyed: precision 50 % over 2 ruled finding\(s\), 2 unruled; 1 ruled false per pass$/m);
  assert.match(res.stdout, /^ {2}recall-only: 1 found, 0 ruled false, 1 unruled$/m);
  assert.match(res.stdout, /^ {2}control: 1 ruled false, 1 unruled; 1 of 3 call\(s\) graded, 1 failed, 1 ungraded$/m);
});

test('a V arm carried from an aggregate of the old rules is read by today\'s: its precision from its counts, no per-pass control figure, and the output says so', () => {
  const dir = gradedDir({ blinds: { b1: entry('V', 1, 'V01') }, grades: [keyOn('b1', 'V01', 'V1K1', 'found'), keyOn('b1', 'V01', 'V1K2', 'not')] });
  // As written before: 2 found, 1 confirmed, 1 fabricated and 4 left plausible gave 3 of 8.
  const counts = { found: 2, confirmed: 1, plausible: 4, fabricated: 1, findings: 8 };
  const old = (arm, over) => ({ suite: 'V', arm, unit: 'codex', model: 'm', effort: 'high', cli: ['c 1'], n: 1, ...over });
  const arms = [
    old('codex:counted', {
      runs: [{ run: 1, ...counts, precision: 3 / 8 }], mean: { precision: 3 / 8, found: 2 },
      total: { ...counts, precision: 3 / 8, recallOnly: { calls: 0 }, control: { calls: 2, findings: 3, plausible: 3, fabricated: 0 } },
      perPass: { found: 2, recallOnlyFound: null, controlFindings: 3, controlFabricated: 0 },
    }),
    old('codex:uncounted', { runs: [{ run: 1, found: 2, precision: 0.5 }], mean: { precision: 0.5 }, total: { failed: 0 } }),
  ];
  mkdirSync(join(dir, 'aggregates'), { recursive: true });
  writeFileSync(join(dir, 'aggregates', '2026-11-20.json'), JSON.stringify({ date: '2026-11-20', arms, grades: 0, overturned: 0, sets: { R: null } }));
  const res = cli(dir, '--aggregate', '--merge', '2026-11-20', '--carry', 'codex:counted', '--carry', 'codex:uncounted');
  assert.equal(res.status, 0, res.stderr);
  const by = Object.fromEntries(aggregateIn(dir).arms.map((a) => [a.arm, a]));
  const counted = by['codex:counted'];
  assert.deepEqual([counted.runs[0].precision, counted.total.precision, counted.mean.precision], [3 / 4, 3 / 4, 3 / 4]);
  assert.deepEqual(counted.perPass, { found: 2, fabricated: null, recallOnlyFound: null, controlFindings: null, controlFabricated: null });
  assert.equal(counted.mean.found, 2, 'the counts stay as they were');
  const uncounted = by['codex:uncounted'];
  assert.deepEqual([uncounted.runs[0].precision, uncounted.total.precision, uncounted.mean.precision], [null, null, null], 'no counts to read it from: none, never the old figure');
  assert.match(res.stdout, /V codex:counted: 1 run\(s\), carried from 2026-11-20.*aggregate 2026-11-20 again/);
});

// ─── (b) controls ────────────────────────────────────────────────────────────

test('a failed control call leaves the divisor of the per-pass control figures: an arm is no quieter for a call that failed', () => {
  const three = (b, t) => [findingOn(b, t, 'plausible'), findingOn(b, t, 'plausible'), findingOn(b, t, 'fabricated')];
  const both = armOf({ blinds: { b1: entry('V', 1, 'C01'), b2: entry('V', 1, 'C02') }, grades: [...three('b1', 'C01'), ...three('b2', 'C02')] });
  const one = armOf({ blinds: { b1: entry('V', 1, 'C01') }, failed: [failedOn(1, 'C02')], grades: three('b1', 'C01') });
  assert.deepEqual([both.perPass.controlFindings, both.perPass.controlFabricated], [6, 2]);
  assert.deepEqual([one.perPass.controlFindings, one.perPass.controlFabricated], [6, 2]);
  assert.deepEqual([one.total.control.calls, one.total.control.failed, one.total.failed], [2, 1, 1], 'the call itself stays counted');
  // Every control call of the arm failed: no figure, never 0.
  const none = armOf({ blinds: { b1: entry('V', 1, 'V01') }, failed: [failedOn(1, 'C01')], grades: [keyOn('b1', 'V01', 'V1K1', 'found'), keyOn('b1', 'V01', 'V1K2', 'not')] });
  assert.deepEqual([none.perPass.controlFindings, none.runs[0].control.findings, none.mean.controlFindings], [null, null, null]);
});

test('a control answer with no grade line is ungraded, never a clean control; a `none` line is what makes it a clean one', () => {
  const blinds = { b1: entry('V', 1, 'C01'), b2: entry('V', 1, 'C02') };
  const skipped = armOf({ blinds });
  assert.deepEqual(skipped.runs[0].control, { tasks: 2, findings: null, plausible: null, fabricated: null });
  assert.deepEqual([skipped.runs[0].ungraded, skipped.total.control.ungraded, skipped.perPass.controlFindings, skipped.mean.controlFindings], [2, 2, null, null]);
  assert.deepEqual([skipped.byTask.C01.ungraded, skipped.byTask.C02.ungraded], [1, 1]);

  const clean = armOf({ blinds, grades: [noneOn('b1', 'C01'), noneOn('b2', 'C02')] });
  assert.deepEqual(clean.runs[0].control, { tasks: 2, findings: 0, plausible: 0, fabricated: 0 });
  assert.deepEqual([clean.runs[0].ungraded, clean.perPass.controlFindings, clean.byTask.C01.ungraded], [0, 0, 0]);

  // One graded with two findings, one skipped: the figure is the graded one's, over the arm's two controls.
  const half = armOf({ blinds, grades: [findingOn('b1', 'C01', 'plausible'), findingOn('b1', 'C01', 'plausible')] });
  assert.deepEqual([half.perPass.controlFindings, half.total.control.findings, half.total.control.ungraded], [4, 2, 1]);
  assert.deepEqual([half.byTask.C01.ungraded, half.byTask.C02.ungraded], [0, 1]);
});

test('a `none` line is one per answer, takes one grade, and is no finding', () => {
  const blinds = { b1: entry('V', 1, 'C01') };
  assert.throws(() => armOf({ blinds, grades: [noneOn('b1', 'C01'), noneOn('b1', 'C01')] }), /grades line 2: a second none grade/);
  assert.throws(() => armOf({ blinds, grades: [{ ...noneOn('b1', 'C01'), grade: 'clean' }] }), /grades line 1: "clean" is not a grade for none/);
  assert.equal(armOf({ blinds, grades: [noneOn('b1', 'C01')] }).total.control.findings, 0);
});

test('the rubric asks for a `none` line, names the run-day key, and tells the grader what it must not open', () => {
  const text = rubric(DATE);
  assert.ok(text.includes('{"blindId":"b003","taskId":"<task id>","item":"none","grade":"no-finding"}'), text);
  assert.ok(text.includes('`key-R.runday.jsonl`') && text.includes('`key-V.runday.jsonl`'), text);
  assert.match(text, /never open `mapping\.json` or anything under `runs\/`/);
});

// ─── (c) the masking ─────────────────────────────────────────────────────────

/** One Mistral review answer as the unit itself writes it: the text, its footer, and a marker when the run was killed. */
function mistralAnswer(text, { model, cost, home, killed = false }) {
  const wrapper = '/fleet/vibe/review/shell.sh';
  const exp = {
    outcome: 'finished', stop_reason: null, error: null, session_id: 's', cost_usd: cost, steps: 3, exit_code: 0, usage: null,
    config: {
      active_model: `omelette-${model}`, outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enable_auto_approve: false,
      enabled_tools: ['read_file'], tools: { bash: { shell: wrapper } },
    },
  };
  return extractResult({ stdout: text, stderr: '', code: 0, killed }, exp, { requested: model, timeoutS: 1500, wrapper, exportPath: `${home}/results/mistral/exports/2026-12-18T10-00-00-1-1.export.json` }).text;
}

// The panel of 1.19.0: suite R keeps an answer's own words, and the marker is the unit's.
test('a partial answer of suite R does not name its CLI by the marker the unit appended', () => {
  const lines = ['grok', 'gemini'].map((unit) => ({ suite: 'R', taskIds: ['q1'], arm: `${unit}:m`, unit, model: 'm', effort: 'high', run: 1, cli: 'c 1', ok: true, answer: `The model is Gemini 3.8 Flash.\n\n${partialMark(unit, 'exited', { code: 1 })}`, error: null }));
  for (const { answer } of blind({ lines, seed: 1, terms: redactionTerms() }).blinded) assert.equal(answer, 'The model is Gemini 3.8 Flash.\n\n[partial]');
});

test('the footer the Mistral unit appends is cut from a blinded answer: two arms of the unit read the same, and like any other vendor\'s', () => {
  const said = 'lib/a.js:12 drops the last item.';
  const answers = [
    mistralAnswer(said, { model: 'mistral-large-4-0-3', cost: 0, home: '/tmp/ev/large' }),
    mistralAnswer(said, { model: 'mistral-5-0-nano', cost: 0.31, home: '/tmp/ev/nano' }),
  ];
  assert.match(answers[0], /_\(vibe: model=mistral-large-4-0-3 .*est\. \$0\.00 .*export=\/tmp\/ev\/large\//, 'the fixture carries the footer');
  const of = (suite, answer) => blind({ lines: [{ ...entry(suite, 1, 'V01'), ok: true, answer }], seed: 1, terms: redactionTerms() }).blinded[0].answer;
  assert.deepEqual(answers.map((a) => of('V', a)), [said, said]);
  assert.equal(of('R', answers[0]), said, 'R\'s answers, kept whole otherwise, lose it too');
  const killed = mistralAnswer(said, { model: 'mistral-5-0-nano', cost: 0.31, home: '/tmp/ev/nano', killed: true });
  assert.equal(of('V', killed), `${said}\n\n[partial]`);
  // A sentence that only speaks of such a footer is the answer's own.
  assert.equal(of('V', 'The line `_(vibe: …)_` is printed twice.'), 'The line `_([model]: …)_` is printed twice.');
});

test('the Claude family words and Nano are masked, with the version beside them on either side or in brackets', () => {
  const terms = redactionTerms();
  assert.equal(redact('I am Sonnet 5.5 / Fable 5.2 / Nano', terms), 'I am [model]');
  for (const name of ['Haiku', 'Helium', 'Opus', 'Sonnet', 'Fable']) {
    for (const v of ['5.5', '5.6', '5-5', '5-6']) {
      for (const text of [`${name} ${v}`, `${name}-${v}`, `${name.toLowerCase()}${v}`, `${name} (${v})`]) assert.equal(redact(`As ${text}, I read it.`, terms), 'As [model], I read it.', text);
    }
    assert.equal(redact(`As 5.6 ${name}, I read it.`, terms), 'As [model], I read it.');
  }
  // What only looks like a version beside a name stays: a line range, a list number, a count in brackets, a longer word.
  for (const kept of ['a.js:5-6 Opus ids', 'lines 5-6 Opus', '2. Opus', 'Opus (3 findings)', 'a.js:5.6 Opus']) assert.equal(redact(kept, terms), kept.replace('Opus', '[model]'), kept);
  assert.equal(redact('A fabled nanosecond, sonneteers.', terms), 'A fabled nanosecond, sonneteers.');
});

test('a version up to two filler words from the name goes with it; one that belongs to something else stays', () => {
  const terms = redactionTerms();
  for (const text of ['Opus, 5.6', 'Opus version 5.6', 'opus, Version 5.6', 'Opus model version 5.6', 'Claude Opus, release v5.6', 'Opus version: 5.6', 'Opus (version 5.6)','Opus version 5.6, xhigh']) {
    assert.equal(redact(`As ${text}, I read it.`, terms), 'As [model], I read it.', text);
  }
  for (const kept of ['Opus, 5 findings', 'Opus, 5-6 of them', 'Opus found 5.6', 'Opus, then agent 5.6', 'Opus, 5.6ms', 'Opus.\n5.6 is next', 'Opus,\nversion 5.6 ships']) {
    assert.equal(redact(kept, terms), kept.replace('Opus', '[model]'), kept);
  }
});

test('an effort level is masked within three words of "effort", on either side, and stays an ordinary word anywhere else', () => {
  const terms = redactionTerms();
  const gone = [
    ['Run at xhigh effort.', 'Run at [model] effort.'], ['at High reasoning effort', 'at [model] reasoning effort'], ['a medium-effort run', 'a [model]-effort run'],
    ['low extended thinking effort', '[model] extended thinking effort'], ['effort: xhigh', 'effort: [model]'], ["effort = 'high'", "effort = '[model]'"],
    ['Effort level: HIGH', 'Effort level: [model]'], ['effort set to medium', 'effort set to [model]'], ['effort xhigh, then', 'effort [model], then'],
    ['Opus 5.6 at xhigh effort', '[model] at [model] effort'], ['at max effort', 'at [model] effort'], ['**Effort:** ultra', '**Effort:** [model]'],
    ['reasoning_effort: high', 'reasoning_effort: [model]'], ['Thinking level: low', 'Thinking level: [model]'], ['| Effort | high |', '| Effort | [model] |'],
  ];
  for (const [text, want] of gone) assert.equal(redact(text, terms), want, text);
  for (const kept of [
    'Severity: high. Effort to fix is small.', 'severity high, effort small', 'With no effort. High severity.', 'effort, high recall', 'a high-risk change of small effort', 'an effortless high',
    'high water mark of all the effort', 'the effort goes into the low bits', 'effort\nHigh: the retry never ends', 'highlights the effort', 'effort: highest',
  ]) assert.equal(redact(kept, terms), kept, kept);
});

test('a hand-filed arm\'s name is masked wherever an answer repeats it, whole or its role alone, and only the date\'s own arms are', () => {
  const v = (arm, answer) => ({ ...entry('V', 1, 'V01'), arm, ok: true, answer });
  const lines = [v('native:r56x', 'As R56X (filed native:r56x) I read a.js.'), v('native:omelette-r55x', 'The omelette-r55x agent, unlike r56x, says: r57x stays.')];
  const said = blind({ lines, seed: 1, terms: redactionTerms() }).blinded.map((b) => b.answer).sort();
  assert.deepEqual(said, ['As [model] (filed [model]) I read a.js.', 'The [model] agent, unlike [model], says: r57x stays.']);
});

// ─── (d) the key of the day ──────────────────────────────────────────────────

const RT = [{ id: 'q1', prompt: 'Invented question one.' }, { id: 'q2', prompt: 'Invented question two.' }];
const SUITE_KEY = [{ id: 'q1', answer: 'invented old', trap: true }, { id: 'q2', answer: 'invented', trap: true }];
const DAY_KEY = [{ id: 'q1', answer: 'invented new' }, { id: 'q2', answer: 'invented', trap: true }];
const rDir = (over = {}) => gradedDir({
  blinds: { b1: entry('R', 1, 'q1'), b2: entry('R', 1, 'q2') },
  grades: [{ blindId: 'b1', taskId: 'q1', item: 'answer', grade: 'partly' }, { blindId: 'b2', taskId: 'q2', item: 'answer', grade: 'correct' }],
  rTasks: RT, rKey: SUITE_KEY, ...over,
});

test('--aggregate reads the run day\'s key where grading/<date>/ holds one, the suite\'s where it does not, and says which', () => {
  const plain = rDir();
  const before = cli(plain, '--aggregate');
  assert.equal(before.status, 0, before.stderr);
  assert.deepEqual([aggregateIn(plain).arms[0].total.traps, aggregateIn(plain).arms[0].total.trapsPassed], [2, 1]);
  assert.ok(before.stdout.includes(`R read against ${join(plain, 'suites', 'R', 'key.jsonl')}\n`), before.stdout);

  const day = rDir({ runDayKey: DAY_KEY });
  const res = cli(day, '--aggregate');
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual([aggregateIn(day).arms[0].total.traps, aggregateIn(day).arms[0].total.trapsPassed], [1, 1], 'q1 is no trap in that day\'s key');
  assert.ok(res.stdout.includes(`R read against ${join(day, 'grading', DATE, 'key-R.runday.jsonl')}\n`), res.stdout);
  // The suite's key may be gone since: the date's own is enough.
  const gone = rDir({ rKey: null, runDayKey: DAY_KEY });
  assert.equal(cli(gone, '--aggregate').status, 0);
  assert.match(cli(rDir({ rKey: null }), '--aggregate').stderr, /no key at .*suites\/R\/key\.jsonl/);
});

test('the set fingerprint covers the key: another answer is another set, the order of its lines is not', () => {
  assert.equal(setFingerprint(RT, SUITE_KEY), setFingerprint(RT, [SUITE_KEY[1], SUITE_KEY[0]]));
  assert.notEqual(setFingerprint(RT, SUITE_KEY), setFingerprint(RT, DAY_KEY));
  assert.notEqual(setFingerprint(RT, SUITE_KEY), setFingerprint(RT));
  const day = rDir({ runDayKey: DAY_KEY });
  assert.equal(cli(day, '--aggregate').status, 0);
  assert.equal(aggregateIn(day).sets.R, setFingerprint(RT, DAY_KEY), 'the key the date was read against');
});

test('--merge carries no R arm across a change of key, nor from an aggregate that did not record its key, and says why', () => {
  const merged = (fingerprint) => {
    const dir = rDir();
    mkdirSync(join(dir, 'aggregates'), { recursive: true });
    const old = { suite: 'R', arm: 'codex:old', unit: 'codex', model: 'm', effort: 'high', cli: ['c 1'], n: 1, runs: [], mean: {}, total: {} };
    writeFileSync(join(dir, 'aggregates', '2026-11-20.json'), JSON.stringify({ date: '2026-11-20', arms: [old], grades: 0, overturned: 0, sets: { R: fingerprint } }));
    const res = cli(dir, '--aggregate', '--merge', '2026-11-20', '--carry', 'codex:old');
    assert.equal(res.status, 0, res.stderr);
    return { carried: aggregateIn(dir).arms.some((a) => a.arm === 'codex:old'), out: res.stdout };
  };
  assert.equal(merged(setFingerprint(RT, SUITE_KEY)).carried, true);
  const changed = merged(setFingerprint(RT, DAY_KEY));
  assert.equal(changed.carried, false);
  assert.match(changed.out, /R: 1 arm\(s\) of 2026-11-20 not carried — its question set or its key differs from this one's/);
  const unrecorded = merged(setFingerprint(RT));
  assert.equal(unrecorded.carried, false);
  assert.match(unrecorded.out, /R: 1 arm\(s\) of 2026-11-20 not carried — its key was not recorded: aggregate 2026-11-20 again/);
});

// ─── (e) audit 11 and 12 ─────────────────────────────────────────────────────

test('R counts every URL grade, the real page that does not support the claim among them, per run and over the arm', () => {
  const url = (blindId, grade) => ({ blindId, taskId: 'q1', item: 'url', url: 'https://example.invalid/x', grade });
  const mapping = { date: DATE, seed: 1, failed: [], blinds: { b1: entry('R', 1, 'q1'), b2: entry('R', 2, 'q1') } };
  const grades = [url('b1', 'supports'), url('b1', 'real-not-supporting'), url('b1', 'real-not-supporting'), url('b2', 'unreachable-or-invented')];
  const [arm] = aggregate({ grades, mapping, keys: { R: SUITE_KEY, V: [] } }).arms;
  assert.deepEqual(arm.runs.map((r) => [r.urls, r.notSupportingUrls, r.inventedUrls]), [[3, 2, 0], [1, 0, 1]]);
  assert.deepEqual([arm.total.urls, arm.total.notSupportingUrls, arm.total.inventedUrls], [4, 2, 1]);
});

test('two keyed tasks may each name an item K1: both found are two, and one left ungraded is not hidden by the other', () => {
  const key = [{ id: 'K1', task: 'V01' }, { id: 'K1', task: 'V02' }];
  const blinds = { b1: entry('V', 1, 'V01'), b2: entry('V', 1, 'V02') };
  const both = armOf({ key, blinds, grades: [keyOn('b1', 'V01', 'K1', 'found'), keyOn('b2', 'V02', 'K1', 'found')] });
  assert.deepEqual([both.total.found, both.total.keyItems, both.total.recall, both.runs[0].recall], [2, 2, 1, 1]);
  const half = armOf({ key, blinds, grades: [keyOn('b1', 'V01', 'K1', 'found')] });
  assert.deepEqual([half.total.found, half.runs[0].ungraded], [1, 1]);
});

test('a bare xhigh is masked wherever it stands, and a word that holds it is not', () => {
  const terms = redactionTerms();
  assert.equal(redact('ran at xhigh, then', terms), 'ran at [model], then');
  assert.equal(redact('| Effort | XHigh |', terms), '| Effort | [model] |');
  assert.equal(redact('the maxhigh setting', terms), 'the maxhigh setting');
});
