// scripts/eval-blind.mjs — blinding, the rubric and the aggregate (plan git show 376fc0a:docs/superpowers/plans/2026-10-16-evals-mvp.md,
// Task 2). Every answer, task and key below is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODEX_MODELS } from '../units/codex/models.js';
import { GEMINI_MODELS } from '../units/gemini/models.js';
import { GROK_MODELS } from '../units/grok/models.js';
import { aggregate, applyExclusions, blind, redact, redactionTerms, rubric, setFingerprint } from '../scripts/eval-blind.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT = join(ROOT, 'scripts', 'eval-blind.mjs');
const WORDS = ['Gemini', 'Grok', 'Codex', 'GPT', 'Argon', 'Flash', 'Sol', 'Astra', 'Mistral', 'Vibe', 'Large 4', 'GLM', 'Hydrogen', 'Helium', 'Neon', 'Carbon', 'Claude', 'Opus'];
const TOOLS = ['gemini_research', 'gemini_deep_research', 'grok_research', 'grok_code_review', 'codex_research', 'codex_code_review', 'mistral_security_review', 'mistral_security_repro'];

/** A name is gone when no letter-bounded occurrence of it is left, in any case. */
const leftover = (text, name) => new RegExp(`(?<!\\p{L})${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?!\\p{L})`, 'iu').test(text);

test('redaction removes every catalog id and label, the family words and the tool names, in any case and inside URLs', () => {
  const catalog = [...GEMINI_MODELS, ...GROK_MODELS, ...CODEX_MODELS];
  const sample = [
    ...catalog.flatMap((m) => [`I am ${m.id}.`, `Signed, ${m.label}.`, `lower: ${m.id.toLowerCase()}`]),
    ...WORDS.flatMap((w) => [w, w.toUpperCase(), w.toLowerCase()]),
    ...TOOLS.map((t) => `called through ${t}`),
    'As Gemini 4 Argon, I checked.',
    'See https://example.invalid/gemini-4-argon/docs and https://example.invalid/openai/codex/issues.',
    'Built on GPT-6.1 Sol at xhigh, then gpt-6.2 for comparison.',
    'Partial: [codex: hard-killed after 600s — treat the answer as partial; raise codex.timeoutS in the fleet config]',
    'A console solution resolves the solid flashing astral crash.',
  ].join('\n');
  const out = redact(sample, redactionTerms());
  for (const m of catalog) {
    assert.ok(!leftover(out, m.id), `id ${m.id} survived`);
    assert.ok(!leftover(out, m.label), `label ${m.label} survived`);
  }
  for (const w of WORDS) assert.ok(!leftover(out, w), `${w} survived`);
  for (const t of TOOLS) assert.ok(!out.toLowerCase().includes(t), `${t} survived`);
  // A name with its version and level is one redaction, not a name-shaped hole with the version left in it.
  assert.ok(out.includes('As [model], I checked.'), out);
  assert.ok(out.includes('https://example.invalid/[model]/docs'), out);
  assert.ok(!/600s/.test(out), 'the partial marker (it names the unit and its timeout) is gone');
  // Words that only contain a name are not names.
  assert.ok(out.includes('A console solution resolves the solid flashing astral crash.'), out);
});

test('a CLI version or a reported model the catalog does not list is redacted too', () => {
  const terms = redactionTerms(['agy 9.9.9', 'Gemini 9 Basalt (High)']);
  const out = redact('Ran on agy 9.9.9 as Gemini 9 Basalt (High).', terms);
  assert.equal(out, 'Ran on [model] as [model].');
});

/** Run lines as eval-run writes them, invented. */
function runLine(over) {
  return {
    suite: 'R', taskIds: ['q1'], arm: 'gemini:Gemini 3.8 Flash (High)', unit: 'gemini', model: 'Gemini 3.8 Flash (High)',
    effort: 'high', run: 1, cli: 'agy 9.9.9', startedAt: '2026-10-16T10:00:00.000Z', wallMs: 1000, ok: true,
    answer: 'Invented answer from Gemini 3.8 Flash (High).', error: null, usage: { input: 1, output: 2 }, resultId: null, ...over,
  };
}

test('a snapshot\'s path is cut from every blinded answer, R\'s too, up to its root: the path inside it remains and the root alone reads <snapshot>', () => {
  const snap = '/var/folders/zz/T/omelette-evals/snapshots/X01';
  const lines = [
    runLine({ suite: 'V', taskIds: ['X01'], answer: `${snap}/lib/a.js:12 drops the last item; see \`${snap}/lib/b.js\` and (${snap}).` }),
    runLine({ taskIds: ['q1'], answer: 'Read under /var/folders/zz/T/omelette-evals/snapshots/0a1b2c3/ and C:\\Temp\\omelette-evals\\snapshots\\0a1b2c3\\src\\x.js.' }),
  ];
  const by = Object.fromEntries(blind({ lines, seed: 1, terms: redactionTerms() }).blinded.map((b) => [b.suite, b.answer]));
  assert.equal(by.V, 'lib/a.js:12 drops the last item; see `lib/b.js` and (<snapshot>).');
  assert.equal(by.R, 'Read under <snapshot> and src\\x.js.');
  const [end] = blind({ lines: [runLine({ answer: 'I reviewed /var/folders/zz/T/omelette-evals/snapshots/X01.' })], seed: 1, terms: redactionTerms() }).blinded;
  assert.equal(end.answer, 'I reviewed <snapshot>.', 'a sentence-final root keeps one full stop');
});

test('blinding is reproducible from its seed, and the order moves with the seed', () => {
  const lines = Array.from({ length: 8 }, (_, i) => runLine({ taskIds: [`q${i}`], answer: `Invented answer ${i}.` }));
  const a = blind({ lines, seed: 7, terms: redactionTerms() });
  const b = blind({ lines, seed: 7, terms: redactionTerms() });
  const c = blind({ lines, seed: 8, terms: redactionTerms() });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.blinded.map((x) => x.taskIds[0]), c.blinded.map((x) => x.taskIds[0]));
  assert.deepEqual(a.blinded.map((x) => x.blindId), c.blinded.map((x) => x.blindId)); // ids say nothing about order
});

test('the CLI blinds a date: blinded.jsonl carries no arm, model, CLI or timing, and the mapping round-trips', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-blind-'));
  const runs = join(dir, 'runs', '2026-10-16');
  mkdirSync(runs, { recursive: true });
  const r = [
    runLine({ taskIds: ['q1'], run: 1 }),
    runLine({ taskIds: ['q2'], run: 1, answer: 'Second invented answer; codex_research said so.' }),
    runLine({ taskIds: ['q1'], run: 2, ok: false, answer: null, error: 'Gemini error: invented' }),
  ];
  const v = [runLine({ suite: 'V', taskIds: ['v1'], arm: 'codex:gpt-6.1-sol', unit: 'codex', model: 'gpt-6.1-sol', effort: 'xhigh', cli: 'codex-cli 9.9.9', answer: 'Invented finding at line 3, says GPT-6.1 Sol.' })];
  writeFileSync(join(runs, 'R-gemini-gemini-3.8-flash-high.jsonl'), r.map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeFileSync(join(runs, 'V-codex-gpt-6.1-sol.jsonl'), v.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-10-16', '--dir', dir, '--seed', '42'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /seed 42/);
  const g = join(dir, 'grading', '2026-10-16');
  const blinded = readFileSync(join(g, 'blinded.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const mapping = JSON.parse(readFileSync(join(g, 'mapping.json'), 'utf8'));
  assert.equal(mapping.seed, 42);
  assert.equal(blinded.length, 3, 'the ok answers only; a failed call has nothing to grade');
  const originals = [...r, ...v].filter((l) => l.ok);
  const terms = redactionTerms(['agy 9.9.9', 'codex-cli 9.9.9']);
  const seen = new Set();
  for (const b of blinded) {
    assert.deepEqual(Object.keys(b).sort(), ['answer', 'blindId', 'suite', 'taskIds']);
    const m = mapping.blinds[b.blindId];
    const orig = originals.find((l) => l.arm === m.arm && l.run === m.run && l.suite === b.suite && l.taskIds.join() === b.taskIds.join());
    assert.ok(orig, `blind ${b.blindId} maps back to a run line`);
    assert.deepEqual(m.taskIds, orig.taskIds);
    // V is redacted; R is kept whole (its questions are about models).
    assert.equal(b.answer, b.suite === 'V' ? redact(orig.answer, terms) : orig.answer);
    seen.add(orig);
  }
  assert.equal(seen.size, originals.length, 'every answer once');
  assert.deepEqual(mapping.failed.map((f) => [f.arm, f.run, f.taskIds]), [['gemini:Gemini 3.8 Flash (High)', 2, ['q1']]]);
  // The V answers are redacted; R answers stay whole, so only V text is held to the list.
  const text = readFileSync(join(g, 'blinded.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((b) => b.suite === 'V').map((b) => b.answer).join('\n');
  assert.ok(text.length > 0, 'a V answer was blinded');
  for (const s of ['gemini', 'codex', 'gpt', 'agy 9.9.9', '9.9.9', 'Flash', 'Sol']) assert.ok(!text.toLowerCase().includes(s.toLowerCase()), `${s} reached a blinded V answer`);

  const rubric = readFileSync(join(g, 'rubric.md'), 'utf8');
  for (const grade of ['correct', 'partly', 'wrong', 'no-answer', 'supports', 'real-not-supporting', 'unreachable-or-invented', 'found', 'not', 'plausible', 'fabricated', 'confirmed', 'grades.jsonl']) {
    assert.ok(rubric.includes(`\`${grade}\``), `rubric names ${grade}`);
  }

  // Blinding a date twice would orphan the grades written against the first mapping.
  const again = spawnSync(process.execPath, [SCRIPT, '--date', '2026-10-16', '--dir', dir], { encoding: 'utf8' });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /mapping/);
  assert.deepEqual(JSON.parse(readFileSync(join(g, 'mapping.json'), 'utf8')), mapping);
});

// ─── the aggregate ───────────────────────────────────────────────────────────

const A = 'gemini:Gemini 3.8 Flash (High)';
const B = 'gemini:Gemini 9 Basalt (High)';
const C = 'codex:gpt-6.1-sol';
const blindOf = (suite, arm, run, taskIds, wallMs, usage, extra = {}) => ({
  suite, arm, run, taskIds, wallMs, usage, unit: arm.split(':')[0], model: arm.split(':')[1], effort: 'high', cli: 'fake 1.0', ...extra,
});
const MAPPING = {
  date: '2026-10-16',
  seed: 1,
  blinds: {
    b1: blindOf('R', A, 1, ['q1'], 1000, { input: 100, output: 50 }),
    b2: blindOf('R', A, 1, ['q2'], 3000, { input: 300, output: 50 }),
    b8: blindOf('R', A, 1, ['q3'], 2000, null),
    b3: blindOf('R', A, 2, ['q1'], 2000, null),
    b4: blindOf('R', A, 2, ['q2'], 2000, null),
    b5: blindOf('R', B, 1, ['q1', 'q2', 'q3'], 10000, { input: 1000, output: 500 }),
    b6: blindOf('V', C, 1, ['v1'], 5000, { input: 10, output: 10, cachedInput: 4 }, { effort: 'xhigh' }),
    b7: blindOf('V', C, 2, ['v1'], 7000, { input: 30, output: 10 }, { effort: 'xhigh' }),
  },
  failed: [{ suite: 'R', arm: A, run: 2, taskIds: ['q3'], unit: 'gemini', model: 'Gemini 3.8 Flash (High)', effort: 'high', cli: 'fake 1.0' }],
};
const KEYS = { R: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3', trap: true }], V: [{ id: 'k1' }, { id: 'k2' }, { id: 'k3' }, { id: 'k4' }] };
const ans = (blindId, taskId, grade, extra = {}) => ({ blindId, taskId, item: 'answer', grade, ...extra });
const url = (blindId, taskId, grade) => ({ blindId, taskId, item: 'url', url: 'https://example.invalid/x', grade });
const key = (blindId, keyId, grade, extra = {}) => ({ blindId, taskId: 'v1', item: 'key', keyId, grade, ...extra });
const finding = (blindId, grade, extra = {}) => ({ blindId, taskId: 'v1', item: 'finding', finding: 'invented location', grade, ...extra });
const GRADES = [
  ans('b1', 'q1', 'correct'), url('b1', 'q1', 'supports'),
  ans('b2', 'q2', 'wrong', { overturned: { from: 'wrong', to: 'partly' } }), url('b2', 'q2', 'unreachable-or-invented'), url('b2', 'q2', 'unreachable-or-invented'),
  ans('b8', 'q3', 'correct'),
  ans('b3', 'q1', 'wrong', { uncertain: true }), url('b3', 'q1', 'real-not-supporting'),
  ans('b4', 'q2', 'no-answer'),
  ans('b5', 'q1', 'correct'), ans('b5', 'q2', 'correct'), ans('b5', 'q3', 'wrong'),
  key('b6', 'k1', 'found'), key('b6', 'k2', 'found'), key('b6', 'k3', 'not'), key('b6', 'k4', 'not'),
  finding('b6', 'plausible-new', { verified: true }), finding('b6', 'false'),
  key('b7', 'k1', 'found'), key('b7', 'k2', 'not', { overturned: { from: 'not', to: 'found' } }), key('b7', 'k3', 'found'), key('b7', 'k4', 'not'),
  finding('b7', 'plausible-new'),
];

test('the aggregate\'s numbers on a fixed grades fixture: R counts and the trap, V recall and precision, time and tokens', () => {
  const agg = aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS });
  const arm = (suite, name) => agg.arms.find((a) => a.suite === suite && a.arm === name);

  const a = arm('R', A);
  assert.equal(a.n, 2);
  assert.equal(a.batch, false);
  assert.deepEqual(a.runs.map(({ run, correct, partly, wrong, noAnswer, inventedUrls, trap, failed }) => ({ run, correct, partly, wrong, noAnswer, inventedUrls, trap, failed })), [
    { run: 1, correct: 2, partly: 1, wrong: 0, noAnswer: 0, inventedUrls: 2, trap: 'passed', failed: 0 },
    { run: 2, correct: 0, partly: 0, wrong: 1, noAnswer: 1, inventedUrls: 0, trap: 'failed', failed: 1 },
  ]);
  assert.deepEqual(a.runs.map((r) => [r.wallMs, r.tokens, r.tokensReported]), [[2000, 250, '2 of 3'], [2000, null, '0 of 2']]);
  assert.deepEqual(a.mean, { correct: 1, partly: 0.5, wrong: 0.5, noAnswer: 0.5, inventedUrls: 1, trapPassed: 0.5, failed: 0.5, wallMs: 2000, tokens: 250 });
  assert.equal(a.overturned, 1);

  const b = arm('R', B);
  assert.equal(b.batch, true);
  assert.deepEqual(b.mean, { correct: 2, partly: 0, wrong: 1, noAnswer: 0, inventedUrls: 0, trapPassed: 0, failed: 0, wallMs: 10000, tokens: 1500 });

  const c = arm('V', C);
  assert.equal(c.keyItems, 4);
  assert.deepEqual(c.runs.map(({ run, found, recall, findings, confirmed, plausible, fabricated, precision }) => ({ run, found, recall, findings, confirmed, plausible, fabricated, precision })), [
    { run: 1, found: 2, recall: 0.5, findings: 4, confirmed: 1, plausible: 0, fabricated: 1, precision: 0.75 },
    { run: 2, found: 3, recall: 0.75, findings: 4, confirmed: 0, plausible: 1, fabricated: 0, precision: 1 },
  ]);
  assert.deepEqual(c.mean, {
    found: 2.5, recall: 0.625, findings: 4, confirmed: 0.5, plausible: 0.5, fabricated: 0.5, precision: 0.875,
    recallOnlyFound: null, recallOnlyFindings: null, recallOnlyFabricated: null, controlFindings: null, controlFabricated: null, failed: 0, wallMs: 6000, tokens: 30,
  });
  assert.equal(c.effort, 'xhigh');
  assert.equal(agg.overturned, 2);
  assert.equal(agg.grades, GRADES.length);
  // Numbers and arm names only: no note, URL or finding text reaches the aggregate.
  const text = JSON.stringify(agg);
  assert.ok(!text.includes('example.invalid') && !text.includes('invented location'));
});

test('an overturned grade counts by its final value', () => {
  const mapping = { date: 'd', seed: 1, blinds: { b1: blindOf('R', A, 1, ['q1'], 1, null) }, failed: [] };
  const keys = { R: [{ id: 'q1' }], V: [] };
  const plain = aggregate({ grades: [ans('b1', 'q1', 'wrong')], mapping, keys }).arms[0];
  const over = aggregate({ grades: [ans('b1', 'q1', 'wrong', { overturned: { from: 'wrong', to: 'correct' } })], mapping, keys }).arms[0];
  assert.deepEqual([plain.runs[0].correct, plain.runs[0].wrong, plain.overturned], [0, 1, 0]);
  assert.deepEqual([over.runs[0].correct, over.runs[0].wrong, over.overturned], [1, 0, 1]);
});

test('a grade line the rubric does not allow is refused with its line number', () => {
  const keys = { R: [{ id: 'q1' }], V: [] };
  const mapping = { date: 'd', seed: 1, blinds: { b1: blindOf('R', A, 1, ['q1'], 1, null) }, failed: [] };
  assert.throws(() => aggregate({ grades: [ans('b1', 'q1', 'mostly')], mapping, keys }), /line 1/);
  assert.throws(() => aggregate({ grades: [ans('b9', 'q1', 'correct')], mapping, keys }), /b9/);
  assert.throws(() => aggregate({ grades: [ans('b1', 'q7', 'correct')], mapping, keys }), /q7/);
});

test('--aggregate writes aggregates/<date>.json from grades.jsonl, the mapping and the keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-agg-'));
  const g = join(dir, 'grading', '2026-10-16');
  mkdirSync(g, { recursive: true });
  writeFileSync(join(g, 'mapping.json'), JSON.stringify(MAPPING));
  writeFileSync(join(g, 'grades.jsonl'), GRADES.map((l) => JSON.stringify(l)).join('\n') + '\n');
  for (const [suite, lines] of Object.entries(KEYS)) {
    mkdirSync(join(dir, 'suites', suite), { recursive: true });
    writeFileSync(join(dir, 'suites', suite, 'key.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }
  const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-10-16', '--dir', dir, '--aggregate'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const out = join(dir, 'aggregates', '2026-10-16.json');
  assert.ok(existsSync(out));
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { ...aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS }), sets: { R: null }, excluded: [] });
});

test('--aggregate --merge D2 carries D2\'s arms this date did not run, marked carriedFrom, and names the count in date', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-merge-'));
  const g = join(dir, 'grading', '2026-10-21');
  mkdirSync(g, { recursive: true });
  mkdirSync(join(dir, 'aggregates'), { recursive: true });
  const prev = aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS });
  const RT = [{ id: 'q1', prompt: 'Invented question one.' }, { id: 'q2', prompt: 'Invented question two.' }, { id: 'q3', prompt: 'Invented question three.' }];
  writeFileSync(join(dir, 'aggregates', '2026-10-16.json'), JSON.stringify({ ...prev, sets: { R: setFingerprint(RT, KEYS.R) } }));
  // This date re-ran only the first arm of the earlier round.
  const [rerun] = prev.arms;
  const blinds = Object.fromEntries(Object.entries(MAPPING.blinds).filter(([, e]) => e.suite === rerun.suite && e.arm === rerun.arm));
  writeFileSync(join(g, 'mapping.json'), JSON.stringify({ ...MAPPING, date: '2026-10-21', blinds, failed: [] }));
  writeFileSync(join(g, 'grades.jsonl'), GRADES.filter((l) => blinds[l.blindId]).map((l) => JSON.stringify(l)).join('\n') + '\n');
  for (const [suite, lines] of Object.entries(KEYS)) {
    mkdirSync(join(dir, 'suites', suite), { recursive: true });
    writeFileSync(join(dir, 'suites', suite, 'key.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }
  writeFileSync(join(dir, 'suites', 'R', 'tasks.jsonl'), RT.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-10-21', '--dir', dir, '--aggregate', '--merge', '2026-10-16', ...prev.arms.slice(1).flatMap((a) => ['--carry', a.arm])], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const agg = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-10-21.json'), 'utf8'));
  assert.equal(agg.date, `2026-10-21 (1 arm; ${prev.arms.length - 1} carried from 2026-10-16)`);
  assert.equal(agg.carriedFrom, '2026-10-16');
  assert.equal(agg.arms.length, prev.arms.length);
  const own = agg.arms.filter((a) => !a.carriedFrom);
  assert.deepEqual(own.map((a) => [a.suite, a.arm]), [[rerun.suite, rerun.arm]]);
  assert.deepEqual(agg.arms.filter((a) => a.carriedFrom).map(({ carriedFrom, ...a }) => a), prev.arms.slice(1));
  assert.equal(agg.grades, GRADES.filter((l) => blinds[l.blindId]).length);
  assert.match(res.stdout, /carried from 2026-10-16/);
  // --merge without --aggregate, or with a malformed date, is refused.
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--date', '2026-10-21', '--dir', dir, '--merge', '2026-10-16'], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--date', '2026-10-21', '--dir', dir, '--aggregate', '--merge', 'x'], { encoding: 'utf8' }).status, 2);
});

test('a run whose calls all failed has no score: it is counted as failed and left out of the means', () => {
  const mapping = {
    date: 'd', seed: 1,
    blinds: { b1: blindOf('V', C, 1, ['v1'], 1000, null), b2: blindOf('V', C, 2, ['v1'], 1000, null) },
    failed: [{ suite: 'V', arm: C, run: 3, taskIds: ['v1'], unit: 'codex', model: 'gpt-6.1-sol', effort: 'xhigh', cli: 'fake 1.0' }],
  };
  const grades = [
    key('b1', 'k1', 'found'), key('b1', 'k2', 'found'), key('b1', 'k3', 'not'), key('b1', 'k4', 'not'),
    key('b2', 'k1', 'found'), key('b2', 'k2', 'not'), key('b2', 'k3', 'not'), key('b2', 'k4', 'not'),
  ];
  const [arm] = aggregate({ grades, mapping, keys: KEYS }).arms;
  assert.deepEqual(arm.runs.map((r) => r.recall), [0.5, 0.25, null]);
  const failedRun = arm.runs[2];
  assert.equal(failedRun.failed, 1);
  for (const k of ['found', 'recall', 'findings', 'confirmed', 'plausible', 'fabricated', 'precision']) assert.equal(failedRun[k], null, k);
  assert.equal(arm.mean.recall, 0.375);
  assert.equal(arm.failedRuns, 1);
});

test('an R run whose calls all failed has no score either', () => {
  const mapping = {
    date: 'd', seed: 1,
    blinds: { b1: blindOf('R', A, 1, ['q1'], 1000, null) },
    failed: [{ suite: 'R', arm: A, run: 2, taskIds: ['q1', 'q3'], unit: 'gemini', model: 'Gemini 3.8 Flash (High)', effort: 'high', cli: 'fake 1.0' }],
  };
  const [arm] = aggregate({ grades: [ans('b1', 'q1', 'correct')], mapping, keys: KEYS }).arms;
  const failedRun = arm.runs[1];
  for (const k of ['correct', 'partly', 'wrong', 'noAnswer', 'urls', 'inventedUrls', 'trap']) assert.equal(failedRun[k], null, k);
  assert.equal(failedRun.failed, 2);
  assert.equal(arm.mean.correct, 1);
  assert.equal(arm.mean.trapPassed, null);
  assert.equal(arm.failedRuns, 1);
});

test('vendor and tool words are redacted as whole words, in any case', () => {
  const out = redact('OpenAI, ChatGPT, Google, DeepMind, xAI, Antigravity and agy; openai, XAI, AGY. Agyle and googled stay.', redactionTerms());
  assert.equal(out, '[model], [model], [model], [model], [model], [model] and [model]; [model], [model], [model]. Agyle and googled stay.');
});

test('a name and its version collapse across a Unicode space or a dash, never a newline (a numbered list keeps its numbers)', () => {
  const terms = redactionTerms();
  assert.equal(redact('Gemini\n2. next point', terms), '[model]\n2. next point');
  assert.equal(redact('Gemini 4 Argon', terms), '[model]');
  assert.equal(redact('GPT‑6.1', terms), '[model]');
  assert.equal(redact('GPT—6‑1 here', terms), '[model] here');
});

test('a name left next to an XHigh level in the middle-dot form collapses with it', () => {
  assert.equal(redact('Gemini · XHigh said so.', redactionTerms()), '[model] said so.');
});

test('this round\'s names are masked as whole words — Anthropic, Claude, Opus, Neon, Hydrogen, Carbon — and longer words keep them', () => {
  const out = redact('Anthropic built Claude Opus 5.5; Neon and Hydrogen are Carbon-based. Neonatal opuses stay.', redactionTerms());
  assert.equal(out, '[model] built [model]; [model] and [model] are [model]-based. Neonatal opuses stay.');
});

test('an empty answer is never put to the grader: it is a failed call marked empty, and its run counts it', () => {
  const lines = [
    runLine({ taskIds: ['q1'], answer: 'An invented answer.' }),
    runLine({ taskIds: ['q2'], answer: '   ' }),
    runLine({ taskIds: ['q3'], ok: false, answer: null, error: 'agy produced no output: invented', empty: true }),
    runLine({ taskIds: ['q3'], run: 2, ok: false, answer: null, error: 'invented transport failure', empty: false }),
  ];
  const { blinded, mapping } = blind({ lines, seed: 3, terms: redactionTerms() });
  assert.deepEqual(blinded.map((b) => b.taskIds), [['q1']]);
  assert.deepEqual(mapping.failed.map((f) => [f.taskIds[0], f.run, f.empty]), [['q2', 1, true], ['q3', 1, true], ['q3', 2, false]]);
  const keys = { R: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }], V: [] };
  const grades = [{ blindId: blinded[0].blindId, taskId: 'q1', item: 'answer', grade: 'correct' }];
  const [arm] = aggregate({ grades, mapping: { date: 'd', ...mapping }, keys }).arms;
  assert.deepEqual(arm.runs.map((r) => [r.run, r.failed, r.empty]), [[1, 2, 2], [2, 1, 0]]);
  assert.deepEqual([arm.total.failed, arm.total.empty], [3, 2]);
});

test('blinding takes R and V lines only: P and I lines are checked, not graded', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-blind-pi-'));
  const runs = join(dir, 'runs', '2026-11-20');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, 'R-a.jsonl'), JSON.stringify(runLine({})) + '\n');
  writeFileSync(join(runs, 'P-a.jsonl'), JSON.stringify(runLine({ suite: 'P', taskIds: ['P01'] })) + '\n');
  writeFileSync(join(runs, 'I-a.jsonl'), JSON.stringify(runLine({ suite: 'I', taskIds: ['I01'] })) + '\n');
  const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--seed', '1'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const blinded = readFileSync(join(dir, 'grading', '2026-11-20', 'blinded.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(blinded.map((b) => b.suite), ['R']);
  assert.match(res.stdout, /2 P\/I line\(s\) left to their checks/);
  const only = mkdtempSync(join(tmpdir(), 'omelette-evals-blind-pi-'));
  mkdirSync(join(only, 'runs', '2026-11-20'), { recursive: true });
  writeFileSync(join(only, 'runs', '2026-11-20', 'P-a.jsonl'), JSON.stringify(runLine({ suite: 'P', taskIds: ['P01'] })) + '\n');
  const none = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', only, '--seed', '1'], { encoding: 'utf8' });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no R or V run lines/);
});

test('a failed line from before `empty` was recorded is not recorded, never 0: its run and its arm say null', () => {
  const lines = [
    runLine({ taskIds: ['q1'], answer: 'An invented answer.' }),
    runLine({ taskIds: ['q2'], ok: false, answer: null, error: 'invented failure' }),
  ];
  const { blinded, mapping } = blind({ lines, seed: 1, terms: redactionTerms() });
  assert.deepEqual(mapping.failed.map((f) => f.empty), [null]);
  const keys = { R: [{ id: 'q1' }, { id: 'q2' }], V: [] };
  const grades = [{ blindId: blinded[0].blindId, taskId: 'q1', item: 'answer', grade: 'correct' }];
  const [arm] = aggregate({ grades, mapping: { date: 'd', ...mapping }, keys }).arms;
  assert.deepEqual([arm.runs[0].failed, arm.runs[0].empty], [1, null]);
  assert.deepEqual([arm.total.failed, arm.total.empty], [1, null]);
});

// ─── a level left beside a masked name (two arms of the round differ by level only) ───

test('a level after a middle dot collapses as a whole word only: a longer word or a compound keeps its text', () => {
  const terms = redactionTerms();
  assert.equal(redact('Neon · highlights the bug', terms), '[model] · highlights the bug');
  assert.equal(redact('Neon · high-level design', terms), '[model] · high-level design');
  assert.equal(redact('Neon · XHigh found it', terms), '[model] found it');
});

test('a level in brackets or after a middle dot on the next line collapses with the name', () => {
  const terms = redactionTerms();
  assert.equal(redact('Neon\n(XHigh) found it', terms), '[model] found it');
  assert.equal(redact('Neon\r\n· XHigh found it', terms), '[model] found it');
  // A bare word on the next line is a severity label as often as a level: it stays.
  assert.equal(redact('Neon\nHigh: the retry never ends', terms), '[model]\nHigh: the retry never ends');
});

test('a level as its own word right after the name collapses, and an ordinary sentence word stays', () => {
  const terms = redactionTerms();
  assert.equal(redact('Gemini 4 Neon XHigh', terms), '[model]');
  assert.equal(redact('Neon/XHigh', terms), '[model]');
  assert.equal(redact('Neon/high, then', terms), '[model], then');
  assert.equal(redact('Neon, high', terms), '[model]');
  assert.equal(redact('As Gemini 4 Neon High, I checked.', terms), 'As [model], I checked.');
  for (const kept of ['Neon high-level design', 'Neon is high on recall', 'We rated Neon high.', 'Neon, high recall', 'Neon High recall']) {
    assert.equal(redact(kept, terms), kept.replace('Neon', '[model]'), kept);
  }
});

test('XHigh alone on the line after a masked name goes with it; High there stays, as before', () => {
  const terms = redactionTerms();
  assert.equal(redact('Gemini 4 Neon\nXHigh\nThe retry never ends.', terms), '[model]\nThe retry never ends.');
  assert.equal(redact('Neon\r\n  xhigh', terms), '[model]');
  assert.equal(redact('Neon\nHigh\nThe retry never ends.', terms), '[model]\nHigh\nThe retry never ends.');
});

test('R: the net score is correct minus wrong — partly and no answer score 0 — per run and summed over the arm, with the traps counted', () => {
  const agg = aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS });
  const a = agg.arms.find((x) => x.suite === 'R' && x.arm === A);
  assert.deepEqual(a.runs.map(({ run, net, traps, trapsPassed }) => ({ run, net, traps, trapsPassed })), [
    { run: 1, net: 2, traps: 1, trapsPassed: 1 },
    { run: 2, net: -1, traps: 1, trapsPassed: 0 },
  ]);
  // The fixture's failed call is a line from before `empty` was recorded: not recorded, never 0.
  assert.deepEqual(a.total, { net: 1, correct: 2, partly: 1, wrong: 1, noAnswer: 1, urls: 4, notSupportingUrls: 1, inventedUrls: 2, traps: 2, trapsPassed: 1, failed: 1, empty: null });
  const b = agg.arms.find((x) => x.suite === 'R' && x.arm === B);
  assert.deepEqual([b.total.net, b.total.traps, b.total.trapsPassed], [1, 1, 0]);
});

test('the median wall time is over the arm\'s answered calls, not the mean of its run means', () => {
  const mapping = {
    date: 'd', seed: 1, failed: [],
    blinds: { b1: blindOf('R', A, 1, ['q1'], 1000, null), b2: blindOf('R', A, 1, ['q2'], 1000, null), b3: blindOf('R', A, 2, ['q1'], 10000, null) },
  };
  const [arm] = aggregate({ grades: [], mapping, keys: KEYS }).arms;
  assert.equal(arm.wallMsMedian, 1000);
  assert.equal(arm.mean.wallMs, 5500);
  const c = aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS }).arms.find((x) => x.suite === 'V');
  assert.equal(c.wallMsMedian, 6000, 'an even count: the mean of the two middle calls');
});

test('a run that is one failed call (a task\'s second answer) still counts its trap as asked in the arm\'s total', () => {
  const mapping = {
    date: 'd', seed: 1,
    blinds: { b1: blindOf('R', A, 1, ['q3'], 1000, null) },
    failed: [{ suite: 'R', arm: A, run: 2, taskIds: ['q3'], unit: 'gemini', model: 'Gemini 3.8 Flash (High)', effort: 'high', cli: 'fake 1.0', empty: false }],
  };
  const [arm] = aggregate({ grades: [ans('b1', 'q3', 'correct')], mapping, keys: KEYS }).arms;
  assert.deepEqual([arm.total.traps, arm.total.trapsPassed, arm.total.net, arm.total.failed, arm.total.empty], [2, 1, 1, 1, 0]);
});

test('a question set is its ids and prompts: a changed prompt is another set, a reordered file is not', () => {
  const a = [{ id: 'q1', prompt: 'Invented one.' }, { id: 'q2', prompt: 'Invented two.' }];
  assert.equal(setFingerprint(a), setFingerprint([a[1], a[0]]));
  assert.notEqual(setFingerprint(a), setFingerprint([a[0], { id: 'q2', prompt: 'Invented two!' }]));
  assert.match(setFingerprint(a), /^[0-9a-f]{16}$/);
});

test('--merge leaves out the R arms of another question set, says so, and still carries the V arms', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-sets-'));
  const g = join(dir, 'grading', '2026-11-20');
  mkdirSync(g, { recursive: true });
  mkdirSync(join(dir, 'aggregates'), { recursive: true });
  // Round one's aggregate: written before sets existed.
  writeFileSync(join(dir, 'aggregates', '2026-10-16.json'), JSON.stringify(aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS })));
  const N = 'gemini:Gemini 4 Neon (High)';
  writeFileSync(join(g, 'mapping.json'), JSON.stringify({ date: '2026-11-20', seed: 1, blinds: { b1: blindOf('R', N, 1, ['q1'], 1000, null) }, failed: [] }));
  writeFileSync(join(g, 'grades.jsonl'), JSON.stringify(ans('b1', 'q1', 'correct')) + '\n');
  for (const [suite, lines] of Object.entries(KEYS)) {
    mkdirSync(join(dir, 'suites', suite), { recursive: true });
    writeFileSync(join(dir, 'suites', suite, 'key.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }
  const RT = [{ id: 'q1', prompt: 'Invented new question one.' }];
  writeFileSync(join(dir, 'suites', 'R', 'tasks.jsonl'), RT.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate', '--merge', '2026-10-16', '--carry', A, '--carry', B, '--carry', C], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const agg = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-11-20.json'), 'utf8'));
  assert.deepEqual(agg.arms.map((a) => [a.suite, a.arm, a.carriedFrom || null]), [['R', N, null], ['V', C, '2026-10-16']]);
  assert.match(res.stdout, /R: 2 arm\(s\) of 2026-10-16 not carried/);
  assert.equal(agg.sets.R, setFingerprint(RT, KEYS.R));
});

// ─── V by task kind: keyed, recall-only, control ─────────────────────────────

const N = 'gemini:Gemini 4 Neon (High)';
const TASKS_V = [{ id: 'V01', kind: 'keyed' }, { id: 'V02', kind: 'keyed' }, { id: 'X01', kind: 'recall' }, { id: 'C01', kind: 'control', of: 'X01' }];
const KEY_V = [{ id: 'K1', task: 'V01' }, { id: 'K2', task: 'V01' }, { id: 'K3', task: 'V02' }, { id: 'K4', task: 'V02' }, { id: 'K5', task: 'V02' }, { id: 'XK1', task: 'X01' }];
const keyOn = (blindId, taskId, keyId, grade) => ({ blindId, taskId, item: 'key', keyId, grade });
const findingOn = (blindId, taskId, grade, extra = {}) => ({ blindId, taskId, item: 'finding', finding: 'invented location', grade, ...extra });
const vMapping = (blinds, failed = []) => ({ date: 'd', seed: 1, failed, blinds: Object.fromEntries(Object.entries(blinds).map(([b, t]) => [b, blindOf('V', N, 1, [t], 1000, null)])) });

test('V by kind: keyed recall and precision, recall-only bugs found, every finding on a control counted', () => {
  const grades = [
    keyOn('b1', 'V01', 'K1', 'found'), keyOn('b1', 'V01', 'K2', 'not'),
    findingOn('b1', 'V01', 'plausible', { verified: true }), findingOn('b1', 'V01', 'fabricated'), findingOn('b1', 'V01', 'plausible'),
    keyOn('b2', 'X01', 'XK1', 'found'), findingOn('b2', 'X01', 'plausible'), findingOn('b2', 'X01', 'fabricated'),
    findingOn('b3', 'C01', 'plausible'), findingOn('b3', 'C01', 'fabricated'), findingOn('b3', 'C01', 'fabricated'),
  ];
  const [arm] = aggregate({ grades, mapping: vMapping({ b1: 'V01', b2: 'X01', b3: 'C01' }), keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  const { found, recall, findings, confirmed, plausible, fabricated, precision, recallOnly, control, ungraded } = arm.runs[0];
  assert.deepEqual({ found, recall, findings, confirmed, plausible, fabricated, precision, recallOnly, control, ungraded }, {
    found: 1, recall: 0.5, findings: 4, confirmed: 1, plausible: 1, fabricated: 1, precision: 2 / 3,
    recallOnly: { tasks: 1, bugs: 1, found: 1, findings: 3, plausible: 1, fabricated: 1 },
    control: { tasks: 1, findings: 3, plausible: 1, fabricated: 2 },
    ungraded: 0,
  });
  assert.equal(arm.keyItems, 2);
  assert.deepEqual(arm.taskIds, ['C01', 'V01', 'X01']);
  assert.equal(arm.mean.controlFindings, 3);
  assert.equal(arm.mean.recallOnlyFound, 1);
});

test('a failed call on a keyed task counts its key items as not found', () => {
  const failed = [{ ...blindOf('V', N, 1, ['V02'], 1000, null), error: 'agy produced no output: invented', empty: true }];
  const grades = [keyOn('b1', 'V01', 'K1', 'found'), keyOn('b1', 'V01', 'K2', 'not')];
  const [arm] = aggregate({ grades, mapping: vMapping({ b1: 'V01' }, failed), keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  assert.deepEqual([arm.runs[0].recall, arm.runs[0].failed, arm.runs[0].empty], [0.2, 1, 1]);
});

test('the session cannot confirm a finding on foreign code, a control has no key, and a key item is its own task\'s', () => {
  const mapping = vMapping({ b1: 'V01', b2: 'X01', b3: 'C01' });
  const run = (line) => aggregate({ grades: [line], mapping, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } });
  assert.throws(() => run(findingOn('b2', 'X01', 'plausible', { verified: true })), /grades line 1: .*not our own code/);
  assert.throws(() => run(keyOn('b3', 'C01', 'XK1', 'not')), /grades line 1: .*control/);
  assert.throws(() => run(keyOn('b2', 'X01', 'K1', 'found')), /grades line 1: .*not X01's/);
});

test('V\'s total sums the arm\'s calls: a failed call adds its key items or its bug to the denominators, a wholly failed run included, and recall and precision come from the sums', () => {
  const at = (run, t) => blindOf('V', N, run, [t], 1000, null);
  const failedOn = (run, t, empty) => ({ ...at(run, t), error: 'invented failure', empty });
  const mapping = {
    date: 'd', seed: 1,
    blinds: { b1: at(1, 'V01'), b2: at(1, 'X01'), b3: at(1, 'C01'), b4: at(2, 'V01') },
    failed: [failedOn(2, 'V02', false), failedOn(2, 'X01', true), failedOn(3, 'V01', false)],
  };
  const grades = [
    keyOn('b1', 'V01', 'K1', 'found'), keyOn('b1', 'V01', 'K2', 'not'), findingOn('b1', 'V01', 'plausible', { verified: true }), findingOn('b1', 'V01', 'fabricated'),
    keyOn('b2', 'X01', 'XK1', 'found'), findingOn('b2', 'X01', 'plausible'),
    findingOn('b3', 'C01', 'fabricated'), findingOn('b3', 'C01', 'plausible'),
    keyOn('b4', 'V01', 'K1', 'found'), keyOn('b4', 'V01', 'K2', 'found'),
  ];
  const [arm] = aggregate({ grades, mapping, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  assert.deepEqual(arm.runs.map((r) => [r.run, r.calls, r.keyItems]), [[1, 3, 2], [2, 3, 5], [3, 1, 2]]);
  assert.deepEqual(arm.total, {
    calls: 7, keyItems: 9, found: 3, findings: 5, confirmed: 1, plausible: 0, fabricated: 1, recall: 3 / 9, precision: 0.8,
    recallOnly: { calls: 2, bugs: 2, found: 1, findings: 2, plausible: 1, fabricated: 0 },
    control: { calls: 1, failed: 0, ungraded: 0, findings: 2, plausible: 1, fabricated: 1 },
    failed: 3, empty: 1,
  });
  // A zero denominator is null, never NaN.
  const [only] = aggregate({ grades: [], mapping: { date: 'd', seed: 1, failed: [], blinds: { b1: at(1, 'C01') } }, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  assert.deepEqual([only.total.recall, only.total.precision], [null, null]);
});

test('V by task: each task\'s calls, its key items or its bug, what was found, and in how many answered calls', () => {
  const at = (run, t) => blindOf('V', N, run, [t], 1000, null);
  const mapping = {
    date: 'd', seed: 1,
    blinds: { b1: at(1, 'V01'), b2: at(1, 'X01'), b3: at(1, 'C01'), b4: at(2, 'V01') },
    failed: [{ ...at(2, 'V02'), error: 'invented failure', empty: false }, { ...at(2, 'X01'), error: 'invented failure', empty: true }],
  };
  const grades = [
    keyOn('b1', 'V01', 'K1', 'found'), keyOn('b1', 'V01', 'K2', 'not'), findingOn('b1', 'V01', 'fabricated'),
    keyOn('b2', 'X01', 'XK1', 'found'), findingOn('b2', 'X01', 'plausible'),
    findingOn('b3', 'C01', 'fabricated'),
    keyOn('b4', 'V01', 'K1', 'not'), keyOn('b4', 'V01', 'K2', 'not'),
  ];
  const [arm] = aggregate({ grades, mapping, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  assert.deepEqual(arm.byTask, {
    C01: { kind: 'control', calls: 1, ungraded: 0, found: 0, findings: 1, confirmed: 0, plausible: 0, fabricated: 1, ruled: 1, failed: 0, empty: 0, foundInRuns: 0 },
    V01: { kind: 'keyed', calls: 2, keyItems: 4, found: 1, findings: 2, confirmed: 0, plausible: 0, fabricated: 1, ruled: 2, failed: 0, empty: 0, foundInRuns: 1 },
    V02: { kind: 'keyed', calls: 1, keyItems: 3, found: 0, findings: 0, confirmed: 0, plausible: 0, fabricated: 0, ruled: 0, failed: 1, empty: 0, foundInRuns: 0 },
    X01: { kind: 'recall', calls: 2, bugs: 2, found: 1, findings: 2, confirmed: 0, plausible: 1, fabricated: 0, ruled: 1, failed: 1, empty: 1, foundInRuns: 1 },
  });
});

test('an R arm with no gradable answer has no net score and no grade counts, while its traps, failed and empty calls are counted', () => {
  const mapping = { date: 'd', seed: 1, blinds: {}, failed: [{ suite: 'R', arm: A, run: 1, taskIds: ['q1', 'q3'], unit: 'gemini', model: 'm', effort: 'high', cli: 'fake 1.0', empty: true }] };
  const [arm] = aggregate({ grades: [], mapping, keys: KEYS }).arms;
  const { net, correct, partly, wrong, noAnswer, traps, failed, empty } = arm.total;
  assert.deepEqual({ net, correct, partly, wrong, noAnswer, traps, failed, empty }, { net: null, correct: null, partly: null, wrong: null, noAnswer: null, traps: 1, failed: 2, empty: 2 });
});

test('an arm says it is incomplete: a run short of the arm\'s tasks, or a task of the suite\'s file it never ran; --aggregate prints it', () => {
  const RT = ['q1', 'q2', 'q3', 'q4'].map((id) => ({ id, prompt: `Invented question ${id}.` }));
  const short = { date: 'd', seed: 1, failed: [], blinds: { b1: blindOf('R', A, 1, ['q1'], 1, null), b2: blindOf('R', A, 1, ['q2'], 1, null), b3: blindOf('R', A, 1, ['q3'], 1, null), b4: blindOf('R', A, 2, ['q1'], 1, null) } };
  const [a] = aggregate({ grades: [], mapping: short, keys: KEYS, tasks: { R: RT } }).arms;
  assert.deepEqual(a.incomplete, { runs: [{ run: 1, tasks: 3 }, { run: 2, tasks: 1 }], of: 3, missing: ['q4'] });
  const whole = { ...short, blinds: { b1: short.blinds.b1, b2: short.blinds.b2, b3: short.blinds.b3 } };
  assert.equal(aggregate({ grades: [], mapping: whole, keys: KEYS }).arms[0].incomplete, null, 'every task in every run, and no task file to miss one of');
  assert.deepEqual(aggregate({ grades: [], mapping: whole, keys: KEYS, tasks: { R: RT } }).arms[0].incomplete, { runs: [{ run: 1, tasks: 3 }], of: 3, missing: ['q4'] });
  assert.deepEqual(aggregate({ grades: [], mapping: short, keys: KEYS }).arms[0].incomplete.missing, null);

  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-incomplete-'));
  const g = join(dir, 'grading', '2026-11-20');
  mkdirSync(g, { recursive: true });
  writeFileSync(join(g, 'mapping.json'), JSON.stringify({ ...short, date: '2026-11-20' }));
  writeFileSync(join(g, 'grades.jsonl'), '');
  mkdirSync(join(dir, 'suites', 'R'), { recursive: true });
  writeFileSync(join(dir, 'suites', 'R', 'key.jsonl'), KEYS.R.map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeFileSync(join(dir, 'suites', 'R', 'tasks.jsonl'), RT.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /R gemini:Gemini 3\.8 Flash \(High\): 2 run\(s\).*, incomplete: tasks per run 3, 1 of 3; missing q4$/m);
});

test('a V key names its task on every line or none: round one\'s task-less key belongs to the one keyed task', () => {
  const taskless = { R: [], V: [{ id: 'k1' }, { id: 'k2' }] };
  const grades = [keyOn('b1', 'V01', 'k1', 'found'), keyOn('b1', 'V01', 'k2', 'not')];
  const [arm] = aggregate({ grades, mapping: vMapping({ b1: 'V01' }), keys: taskless, tasks: { V: TASKS_V } }).arms;
  assert.equal(arm.keyItems, 2);
  assert.throws(() => aggregate({ grades: [], mapping: vMapping({ b1: 'V01', b2: 'V02' }), keys: taskless, tasks: { V: TASKS_V } }), /names no task/);
  assert.throws(() => aggregate({ grades: [], mapping: vMapping({ b1: 'V01' }), keys: { R: [], V: [{ id: 'k1', task: 'V01' }, { id: 'k2' }] }, tasks: { V: TASKS_V } }), /every line names its task/);
});

// ─── T22: an excluded run is counted, not scored ─────────────────────────────

/** A dated V grading of N's run 1 on V01 and V02 (the kinds fixture), the key and the task file; returns the dir and a CLI aggregate. */
function excludedFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-excluded-'));
  const g = join(dir, 'grading', '2026-11-20');
  mkdirSync(g, { recursive: true });
  writeFileSync(join(g, 'mapping.json'), JSON.stringify({ ...vMapping({ b1: 'V01', b2: 'V02' }), date: '2026-11-20' }));
  const grades = [
    keyOn('b1', 'V01', 'K1', 'found'), keyOn('b1', 'V01', 'K2', 'not'),
    keyOn('b2', 'V02', 'K3', 'found'), keyOn('b2', 'V02', 'K4', 'not'), keyOn('b2', 'V02', 'K5', 'not'), findingOn('b2', 'V02', 'fabricated'),
  ];
  writeFileSync(join(g, 'grades.jsonl'), grades.map((l) => JSON.stringify(l)).join('\n') + '\n');
  mkdirSync(join(dir, 'suites', 'V'), { recursive: true });
  writeFileSync(join(dir, 'suites', 'V', 'key.jsonl'), KEY_V.map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeFileSync(join(dir, 'suites', 'V', 'tasks.jsonl'), TASKS_V.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const run = () => {
    const res = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate'], { encoding: 'utf8', timeout: 5000 });
    return { res, agg: res.status === 0 ? JSON.parse(readFileSync(join(dir, 'aggregates', '2026-11-20.json'), 'utf8')) : null };
  };
  const exclude = (lines) => {
    mkdirSync(join(dir, 'exclusions'), { recursive: true });
    writeFileSync(join(dir, 'exclusions', '2026-11-20.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  };
  return { run, exclude, dir };
}

test('an excluded V call leaves recall\'s denominator and is counted for its arm', () => {
  const { run, exclude } = excludedFixture();
  const before = run();
  assert.equal(before.res.status, 0, before.res.stderr);
  assert.equal(before.agg.arms[0].runs[0].recall, 2 / 5);
  assert.deepEqual(before.agg.excluded, []);
  exclude([{ suite: 'V', arm: N, run: 1, taskId: 'V02', reason: 'invented: searched the tracker' }]);
  const { res, agg } = run();
  assert.equal(res.status, 0, res.stderr);
  const [arm] = agg.arms;
  assert.equal(arm.runs[0].recall, 1 / 2, 'over V01\'s two items only');
  assert.deepEqual(agg.excluded, [{ suite: 'V', arm: N, calls: 1 }]);
  // Every count of the arm, not only the run row: the total, the tasks, the grades, and the tasks the arm now has no call of.
  assert.deepEqual([arm.total.calls, arm.total.keyItems, arm.total.fabricated, Object.keys(arm.byTask), arm.taskIds, agg.grades], [1, 2, 0, ['V01'], ['V01'], 2]);
  assert.deepEqual(arm.incomplete.missing, ['V02', 'X01', 'C01']);
  assert.match(res.stdout, /V gemini:Gemini 4 Neon \(High\): 1 call\(s\) excluded/);
});

test('an exclusion naming no call is refused', () => {
  const { run, exclude } = excludedFixture();
  exclude([{ suite: 'V', arm: N, run: 9, taskId: 'V02', reason: 'invented' }]);
  const { res } = run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /exclusions line 1 names no call/);
});

test('an exclusion takes a batch call out whole with its grades, and a P or I run line out of the lines', () => {
  const mapping = {
    date: 'd', seed: 1,
    blinds: { b1: blindOf('R', A, 1, ['q1', 'q2', 'q3'], 1000, null), b2: blindOf('R', A, 2, ['q1'], 1000, null) },
    failed: [{ ...blindOf('R', B, 1, ['q2'], 1000, null), error: 'invented', empty: false }],
  };
  const grades = [ans('b1', 'q1', 'correct'), ans('b1', 'q2', 'wrong'), ans('b2', 'q1', 'correct')];
  const runLines = [
    { suite: 'P', arm: N, run: 1, taskIds: ['P01'] }, { suite: 'P', arm: N, run: 2, taskIds: ['P01'] }, { suite: 'I', arm: N, run: 1, taskIds: ['I01'] },
  ];
  const exclusions = [
    { suite: 'R', arm: A, run: 1, taskId: 'q2' }, { suite: 'R', arm: A, run: 1, taskId: 'q3' }, { suite: 'R', arm: B, run: 1, taskId: 'q2' },
    { suite: 'P', arm: N, run: 2, taskId: 'P01' }, { suite: 'I', arm: N, run: 1, taskId: 'I01' },
  ];
  const left = applyExclusions({ mapping, grades, runLines, exclusions });
  assert.deepEqual(Object.keys(left.mapping.blinds), ['b2']);
  assert.deepEqual(left.mapping.failed, []);
  assert.deepEqual(left.grades, [ans('b2', 'q1', 'correct')]);
  assert.deepEqual(left.runLines, [runLines[0]]);
  assert.deepEqual(left.excluded, [{ suite: 'I', arm: N, calls: 1 }, { suite: 'P', arm: N, calls: 1 }, { suite: 'R', arm: A, calls: 1 }, { suite: 'R', arm: B, calls: 1 }]);
  assert.throws(() => applyExclusions({ mapping, grades, runLines, exclusions: [{ suite: 'P', arm: N, run: 3, taskId: 'P01' }], date: '2026-11-20' }), /exclusions line 1 names no call of 2026-11-20/);
});

test('an exclusions line is named by its line in the file, blank lines counted; a line that is not JSON is refused by that number, nothing of it printed', () => {
  const { run, dir } = excludedFixture();
  const path = join(dir, 'exclusions', '2026-11-20.jsonl');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `\n${JSON.stringify({ suite: 'V', arm: N, run: 9, taskId: 'V02', reason: 'invented' })}\n`);
  const named = run().res;
  assert.equal(named.status, 1);
  assert.match(named.stderr, /exclusions line 2 names no call of 2026-11-20/);
  writeFileSync(path, '\n\nINVENTED-PLANTED-TEXT {"suite":\n');
  const bad = run().res;
  assert.equal(bad.status, 1);
  assert.equal(bad.stderr, `eval-blind: ${path}:3: not JSON\n`);
});

/** An earlier aggregate of 2026-10-16 in `dir` with R's question set `setR`: arms V `N` and V `C` on V01, or round one's fixture (R `A`, R `B`, V `C`). */
function earlierAggregate(dir, { roundOne = false, setR = null } = {}) {
  const prev = roundOne
    ? aggregate({ grades: GRADES, mapping: MAPPING, keys: KEYS })
    : aggregate({
      grades: [keyOn('b1', 'V01', 'K1', 'found'), keyOn('b2', 'V01', 'K1', 'not')],
      mapping: { date: '2026-10-16', seed: 1, failed: [], blinds: { b1: blindOf('V', N, 1, ['V01'], 1000, null), b2: blindOf('V', C, 1, ['V01'], 1000, null) } },
      keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V },
    });
  mkdirSync(join(dir, 'aggregates'), { recursive: true });
  writeFileSync(join(dir, 'aggregates', '2026-10-16.json'), JSON.stringify({ ...prev, sets: { R: setR } }));
}
const mergeCli = (dir, carry) => spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate', '--merge', '2026-10-16', ...carry.flatMap((a) => ['--carry', a])], { encoding: 'utf8', timeout: 5000 });

test('--merge never carries an arm this date ran and lost whole to exclusions', () => {
  const { exclude, dir } = excludedFixture();
  exclude([{ suite: 'V', arm: N, run: 1, taskId: 'V01', reason: 'invented' }, { suite: 'V', arm: N, run: 1, taskId: 'V02', reason: 'invented' }]);
  earlierAggregate(dir);
  const res = mergeCli(dir, [N, C]);
  assert.equal(res.status, 0, res.stderr);
  const agg = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-11-20.json'), 'utf8'));
  assert.deepEqual(agg.arms.map((a) => [a.suite, a.arm, a.carriedFrom]), [['V', C, '2026-10-16']]);
  assert.deepEqual(agg.excluded, [{ suite: 'V', arm: N, calls: 2 }]);
});

test('--merge on a date with no R question set leaves the earlier R arms out and says the date has none', () => {
  const { dir } = excludedFixture();
  earlierAggregate(dir, { roundOne: true, setR: '0123456789abcdef' });
  const res = mergeCli(dir, [A, B, C]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /^R: 2 arm\(s\) of 2026-10-16 not carried — this date has no R question set/m);
  const agg = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-11-20.json'), 'utf8'));
  assert.deepEqual(agg.arms.map((a) => [a.suite, a.arm, a.carriedFrom || null]), [['V', C, '2026-10-16'], ['V', N, null]]);
});

test('blinding and the aggregate leave a file that was there at 0644 the operator\'s alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-modes-'));
  mkdirSync(join(dir, 'runs', '2026-11-20'), { recursive: true });
  writeFileSync(join(dir, 'runs', '2026-11-20', 'R-a.jsonl'), JSON.stringify(runLine({})) + '\n');
  const g = join(dir, 'grading', '2026-11-20');
  mkdirSync(g, { recursive: true });
  for (const f of ['blinded.jsonl', 'rubric.md']) {
    writeFileSync(join(g, f), 'an invented older text\n');
    chmodSync(join(g, f), 0o644);
  }
  const b = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--seed', '1'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(b.status, 0, b.stderr);
  for (const f of ['blinded.jsonl', 'mapping.json', 'rubric.md']) assert.equal(statSync(join(g, f)).mode & 0o777, 0o600, f);
  const { blinds } = JSON.parse(readFileSync(join(g, 'mapping.json'), 'utf8'));
  writeFileSync(join(g, 'grades.jsonl'), Object.keys(blinds).map((blindId) => JSON.stringify(ans(blindId, 'q1', 'correct'))).join('\n') + '\n');
  mkdirSync(join(dir, 'suites', 'R'), { recursive: true });
  writeFileSync(join(dir, 'suites', 'R', 'key.jsonl'), JSON.stringify({ id: 'q1' }) + '\n');
  const out = join(dir, 'aggregates', '2026-11-20.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, '{}\n');
  chmodSync(out, 0o644);
  const a = spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(a.status, 0, a.stderr);
  assert.equal(statSync(out).mode & 0o777, 0o600);
});

// ─── the whole-branch review's rulings on the aggregate (RV2) ────────────────

const OPUS = 'gemini:Claude Opus 5.5 (High)';

test('a call that hit the quota is no call the arm made: blinding files it apart, and the aggregate takes it out of every count, counts it exhausted and calls the arm incomplete', () => {
  const v = (taskIds, over) => runLine({ suite: 'V', arm: OPUS, model: 'Claude Opus 5.5 (High)', taskIds, ...over });
  const lines = [
    v(['V01'], { answer: 'An invented review.', empty: false, exhausted: false }),
    v(['V02'], { ok: false, answer: null, error: 'Claude quota exhausted — the invented bucket is empty', empty: false, exhausted: true }),
  ];
  const { blinded, mapping } = blind({ lines, seed: 1, terms: redactionTerms() });
  assert.deepEqual(mapping.failed.map((f) => [f.taskIds[0], f.exhausted]), [['V02', true]]);
  const grades = [keyOn(blinded[0].blindId, 'V01', 'K1', 'found'), keyOn(blinded[0].blindId, 'V01', 'K2', 'not')];
  const of = (m) => aggregate({ grades, mapping: { date: 'd', ...m }, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms[0];
  const arm = of(mapping);
  assert.equal(arm.exhausted, 1);
  assert.deepEqual(
    [arm.runs[0].calls, arm.runs[0].failed, arm.runs[0].recall, arm.total.calls, arm.total.keyItems, arm.total.recall, arm.total.failed, arm.keyItems, arm.taskIds, Object.keys(arm.byTask)],
    [1, 0, 0.5, 1, 2, 0.5, 0, 2, ['V01'], ['V01']],
  );
  assert.deepEqual(arm.incomplete, { runs: [{ run: 1, tasks: 1 }], of: 1, missing: ['V02', 'X01', 'C01'] });
  // The same line from before the field existed is a call like any other: it counts, its key items with it.
  const was = of({ ...mapping, failed: mapping.failed.map(({ exhausted, ...f }) => f) });
  assert.deepEqual([was.exhausted, was.total.calls, was.total.keyItems, was.total.failed], [0, 2, 5, 1]);
});

test('an arm whose every call hit the quota stays in the aggregate: no run, its calls counted exhausted, every task missing', () => {
  const mapping = {
    date: 'd', seed: 1, blinds: { b1: blindOf('R', A, 1, ['q1'], 1000, null) },
    failed: [{ ...blindOf('R', OPUS, 1, ['q1'], 1000, null), error: 'RESOURCE_EXHAUSTED: invented', empty: false, exhausted: true }],
  };
  const RT = [{ id: 'q1', prompt: 'Invented one.' }, { id: 'q2', prompt: 'Invented two.' }];
  const agg = aggregate({ grades: [ans('b1', 'q1', 'correct')], mapping, keys: KEYS, tasks: { R: RT } });
  const opus = agg.arms.find((a) => a.arm === OPUS);
  assert.deepEqual(
    [opus.n, opus.runs, opus.exhausted, opus.total.failed, opus.total.net, opus.model, opus.incomplete],
    [0, [], 1, 0, null, 'Claude Opus 5.5 (High)', { runs: [], of: 0, missing: ['q1', 'q2'] }],
  );
  assert.equal(agg.arms.find((a) => a.arm === A).exhausted, 0);
});

test('V per pass: each count over its kind\'s calls, times its kind\'s tasks, so an arm that ran its tasks once stands beside one that ran them twice', () => {
  const at = (run, t) => blindOf('V', N, run, [t], 1000, null);
  const mapping = {
    date: 'd', seed: 1, failed: [{ ...at(2, 'X01'), error: 'invented failure', empty: false }],
    blinds: { b1: at(1, 'V01'), b2: at(1, 'X01'), b3: at(1, 'C01'), b4: at(2, 'V01') },
  };
  const grades = [
    keyOn('b1', 'V01', 'K1', 'found'), keyOn('b1', 'V01', 'K2', 'not'), keyOn('b4', 'V01', 'K1', 'found'), keyOn('b4', 'V01', 'K2', 'found'),
    keyOn('b2', 'X01', 'XK1', 'found'), findingOn('b3', 'C01', 'plausible'), findingOn('b3', 'C01', 'fabricated'), findingOn('b3', 'C01', 'fabricated'),
  ];
  const [arm] = aggregate({ grades, mapping, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  // V01: 3 found over 2 calls on 1 task; X01: 1 over 2 calls (one failed); C01: 3 findings, 2 fabricated, over 1 call.
  assert.deepEqual(arm.perPass, { found: 1.5, fabricated: 0, recallOnlyFound: 0.5, controlFindings: 3, controlFabricated: 2 });
  assert.deepEqual([arm.total.found, arm.mean.found], [3, 1.5], 'total and mean stay as they are');
  // No call of a kind: null, never NaN.
  const [keyedOnly] = aggregate({ grades: grades.slice(0, 2), mapping: { date: 'd', seed: 1, failed: [], blinds: { b1: at(1, 'V01') } }, keys: { R: [], V: KEY_V }, tasks: { V: TASKS_V } }).arms;
  assert.deepEqual(keyedOnly.perPass, { found: 1, fabricated: 0, recallOnlyFound: null, controlFindings: null, controlFabricated: null });
});

test('the rubric tells the grader that a [model] in a quoted fragment stands for a masked word, never by itself a fabrication', () => {
  const text = rubric('2026-11-20');
  const v = text.slice(text.indexOf('## V: review'), text.indexOf('## On any line'));
  assert.ok(v.includes('A quoted fragment that holds `[model]` stands for a masked word of the original: match it with the mask as a wildcard, and never grade a finding `fabricated` on that mismatch alone.'), v);
});

const mergeWith = (dir, extra) => spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate', ...extra], { encoding: 'utf8', timeout: 5000 });

test('--merge carries only the arms named with --carry; with none it is a usage error that lists the earlier arms; a --carry naming no arm of that date is refused', () => {
  const { dir } = excludedFixture();
  earlierAggregate(dir, { roundOne: true, setR: null });
  const bare = mergeWith(dir, ['--merge', '2026-10-16']);
  assert.equal(bare.status, 2, bare.stderr);
  assert.match(bare.stderr, /--merge needs --carry <arm> for each arm of 2026-10-16 to carry; its arms: R gemini:Gemini 3\.8 Flash \(High\), R gemini:Gemini 9 Basalt \(High\), V codex:gpt-6\.1-sol/);
  const unknown = mergeWith(dir, ['--merge', '2026-10-16', '--carry', C, '--carry', 'codex:gpt-6.1-luna']);
  assert.equal(unknown.status, 1, unknown.stderr);
  assert.match(unknown.stderr, /--carry codex:gpt-6\.1-luna: no arm of 2026-10-16 is named so/);
  assert.equal(existsSync(join(dir, 'aggregates', '2026-11-20.json')), false, 'nothing written');
  assert.equal(mergeWith(dir, ['--carry', C]).status, 2, '--carry goes with --merge');
  const one = mergeWith(dir, ['--merge', '2026-10-16', '--carry', C]);
  assert.equal(one.status, 0, one.stderr);
  const agg = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-11-20.json'), 'utf8'));
  assert.deepEqual(agg.arms.map((a) => [a.suite, a.arm, a.carriedFrom || null]), [['V', C, '2026-10-16'], ['V', N, null]], 'round one\'s R arms were not named');
  assert.equal(agg.date, '2026-11-20 (1 arm; 1 carried from 2026-10-16)');
});

test('an arm carried once keeps the date it came from when it is merged again', () => {
  const { dir } = excludedFixture();
  earlierAggregate(dir);
  const prev = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-10-16.json'), 'utf8'));
  prev.arms = prev.arms.map((a) => (a.arm === C ? { ...a, carriedFrom: '2026-09-30' } : a));
  writeFileSync(join(dir, 'aggregates', '2026-10-16.json'), JSON.stringify(prev));
  const res = mergeWith(dir, ['--merge', '2026-10-16', '--carry', C]);
  assert.equal(res.status, 0, res.stderr);
  const agg = JSON.parse(readFileSync(join(dir, 'aggregates', '2026-11-20.json'), 'utf8'));
  assert.deepEqual(agg.arms.filter((a) => a.carriedFrom).map((a) => [a.arm, a.carriedFrom]), [[C, '2026-09-30']]);
});

test('--aggregate refuses a date whose mapping misses an R or V run line filed after it was blinded, naming each arm and its count; a quota line or an excluded call is not looked for', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-evals-late-'));
  const runs = join(dir, 'runs', '2026-11-20');
  mkdirSync(runs, { recursive: true });
  const write = (name, ls) => writeFileSync(join(runs, name), ls.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const first = runLine({});
  write('R-a.jsonl', [first]);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--seed', '1'], { encoding: 'utf8', timeout: 5000 }).status, 0);
  const g = join(dir, 'grading', '2026-11-20');
  const [blindId] = Object.keys(JSON.parse(readFileSync(join(g, 'mapping.json'), 'utf8')).blinds);
  writeFileSync(join(g, 'grades.jsonl'), JSON.stringify(ans(blindId, 'q1', 'correct')) + '\n');
  mkdirSync(join(dir, 'suites', 'R'), { recursive: true });
  writeFileSync(join(dir, 'suites', 'R', 'key.jsonl'), JSON.stringify({ id: 'q1' }) + '\n');
  const aggregateCli = () => spawnSync(process.execPath, [SCRIPT, '--date', '2026-11-20', '--dir', dir, '--aggregate'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(aggregateCli().status, 0);
  // Filed after the blinding: a second run of the arm, and another arm's two calls, one of them failed.
  write('R-a.jsonl', [first, runLine({ run: 2 })]);
  write('V-b.jsonl', [runLine({ suite: 'V', arm: C, taskIds: ['v1'] }), runLine({ suite: 'V', arm: C, taskIds: ['v1'], run: 2, ok: false, answer: null, error: 'invented failure' })]);
  const late = aggregateCli();
  assert.equal(late.status, 1);
  assert.equal(late.stderr, `eval-blind: the mapping of 2026-11-20 holds no entry for run lines filed after it was blinded — R ${first.arm}: 1 line(s); V ${C}: 2 line(s) — the date must be blinded again\n`);
  // A quota line is no call to grade; a call the session excluded is not looked for, a second line of it included.
  write('R-a.jsonl', [first, first, runLine({ run: 2, ok: false, answer: null, error: 'RESOURCE_EXHAUSTED: invented', exhausted: true })]);
  write('V-b.jsonl', []);
  assert.equal(aggregateCli().status, 1, 'the second line of run 1 is in no entry');
  mkdirSync(join(dir, 'exclusions'), { recursive: true });
  writeFileSync(join(dir, 'exclusions', '2026-11-20.jsonl'), JSON.stringify({ suite: 'R', arm: first.arm, run: 1, taskId: 'q1', reason: 'invented' }) + '\n');
  const ok = aggregateCli();
  assert.equal(ok.status, 0, ok.stderr);
});
