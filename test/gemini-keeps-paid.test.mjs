/**
 * omelette-fleet :: test/gemini-keeps-paid.test.mjs
 * 1.17.4: Gemini research keeps what was paid for. A failed or empty synthesis
 * returns the gathers, an empty gather is a failed one, exhaustion is never read
 * out of an answer's own text, refused tool calls are said, and a prompt too
 * long to start a process with is named as that, once.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy } from '../units/gemini/adapter.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';
import { PARTIAL_MARK_RE } from '../core/partial.mjs';

const EXHAUSTED = 'Gemini quota exhausted — the Antigravity bucket is empty; try after the window resets.';

/** A finished run in the form core/spawn.mjs resolves one. */
const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });
/** The same, its stdout an agy envelope. */
const said = (response, over = {}, run = {}) => res({ stdout: JSON.stringify({ status: 'SUCCESS', response, ...over }), ...run });
/** The line under a refusal count that has a file read in it, `gemini.allowRead` off. */
const READ_ADVICE = '\n_(the unit runs agy under its own allow list: an allow-rule in settings.json changes nothing here; set gemini.allowRead=true in the fleet config to let it read local files)_';
const QUOTA_FAILURE = res({ stderr: 'AGY_ERROR: {"status":"RESOURCE_EXHAUSTED"}', code: 3 });

const promptOf = (o) => o.args[o.args.indexOf('-p') + 1];
/** Which stage of the pipeline a spawn is: decompose, synth, or a gather's sub-question. */
const stageOf = (o) => {
  const p = promptOf(o);
  if (/Decompose the following research question/.test(p)) return 'decompose';
  if (/Synthesize the research findings/.test(p)) return 'synth';
  return /Question: (.*)$/.exec(p)[1];
};

/**
 * The unit with its spawns answered in-process by `answer(o, realSpawn)` and no
 * wait before a retry. `spawns` holds every spawn, `attempts` counts the runs asked for
 * (a refusal before the spawn included), `last` is the adapter's own return,
 * `feed()` the call's end event. `config` adds to the unit's fleet config.
 */
function rig(answer, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-paid-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const seen = { spawns: [], attempts: 0, last: undefined };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: async (a, ctx) => (seen.last = await t.run(a, {
          ...ctx,
          spawn: async (o) => { seen.spawns.push(o); return answer(o, ctx.spawn); },
          retry: (fn, opts) => boundedRetry(() => { seen.attempts += 1; return fn(); }, { ...opts, delayMs: 1 }),
        })),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  return Object.assign(seen, {
    call: (tool, args, request) => rt.callTool(tool, args, request),
    feed: () => JSON.parse(readFileSync(join(dir, `status-gemini-${process.pid}.json`), 'utf8')).lastEvent,
  });
}

/** Deep research over sub-questions alpha and beta; `stages` overrides a stage's answer. */
const deepRig = (stages = {}) => rig((o) => {
  const stage = stageOf(o);
  if (stages[stage]) return stages[stage];
  if (stage === 'decompose') return said('{}', { structured_output: { subquestions: ['alpha', 'beta'] } });
  if (stage === 'synth') return said('## Summary\nTHE REPORT');
  return said(`FINDING ${stage}`);
});
const deep = (r) => r.call('gemini_deep_research', { question: 'the big question' });

// --- 1. a synthesis that fails or says nothing ---------------------------------

for (const [name, synth, reason, spawns] of [
  ['the quota runs out', QUOTA_FAILURE, EXHAUSTED, 4],
  ['a hard kill with no text', res({ code: null, killed: true }), 'agy hard-killed after 90s', 4],
  ['a failure that is retried', res({ stderr: 'boom\nat line 2', code: 2 }), 'agy exited 2: boom at line 2', 5],
  ['no text, twice', said(''), 'agy returned no text, after one retry', 5],
]) {
  test(`deep research: the synthesis fails (${name}) — the gathers come back under the reason, partial`, async () => {
    const r = deepRig({ synth });
    const out = await deep(r);
    assert.ok(!out.isError, out.text);
    assert.match(out.text, /^> \*\*The synthesis stage failed\.\*\*/);
    assert.ok(out.text.split('\n\n')[0].includes(reason), out.text);
    assert.match(out.text, /### Sub-question 1: alpha\n\nFINDING alpha/);
    assert.match(out.text, /### Sub-question 2: beta\n\nFINDING beta/);
    assert.doesNotMatch(out.text, /empty deep-research report|Cancelled/);
    assert.equal(r.last.partial, true);
    assert.match(out.text, PARTIAL_MARK_RE);   // the flag and a marker, together (core/partial.mjs)
    assert.deepEqual([r.feed().status, r.feed().partial], ['ok', true]);
    assert.equal(r.spawns.length, spawns);
  });
}

test('deep research: the findings of a failed synthesis keep the headers a report would carry', async () => {
  const failed = (await deep(deepRig({ beta: res({ code: 2 }), synth: QUOTA_FAILURE }))).text.split('\n\n');
  assert.equal(failed[0], '[gemini: 1 of 2 gathers failed: beta]');
  assert.match(failed[1], /^> \*\*The synthesis stage failed\.\*\*/);
  const degraded = (await deep(deepRig({ decompose: said('no list here'), synth: QUOTA_FAILURE }))).text.split('\n\n');
  assert.match(degraded[0], /^> \*\*Degraded run — decomposition failed\.\*\*/);
  assert.match(degraded[1], /^> \*\*The synthesis stage failed\.\*\*/);
});

test('deep research: no gather answered and the synthesis failed too — an error, there is nothing to keep', async () => {
  for (const [synth, reason] of [[QUOTA_FAILURE, EXHAUSTED], [said(''), 'agy returned no text, after one retry']]) {
    const r = deepRig({ alpha: QUOTA_FAILURE, beta: said(''), synth });
    const out = await deep(r);
    assert.equal(out.isError, true, out.text);
    assert.equal(out.text, `Gemini error: deep research found nothing: 2 of 2 gathers failed, and the synthesis too — ${reason}`);
    assert.equal(r.feed().status, 'error');
  }
});

// --- 2. a gather that is empty after its retry ----------------------------------

test('deep research: a gather empty after its retry is listed with the failed gathers and makes the report partial', async () => {
  const r = deepRig({ beta: said('') });
  const out = await deep(r);
  assert.match(out.text, /^\[gemini: 1 of 2 gathers failed: beta\]\n\n## Summary\nTHE REPORT$/);
  assert.equal(r.last.partial, true);
  assert.equal(r.spawns.filter((o) => stageOf(o) === 'beta').length, 2, 'asked twice, as every empty answer is');
  const synthPrompt = promptOf(r.spawns.find((o) => stageOf(o) === 'synth'));
  assert.match(synthPrompt, /### Sub-question 2: beta\n\n_\(gather failed: agy returned no text, after one retry\)_/);
});

// --- 3. exhaustion is read from stderr and agy's error fields, never the answer --

test('interpretAgy: a cut-short answer ABOUT quotas is a partial answer, not an empty bucket', () => {
  const answer = 'The Gemini API quota limit is 60 rpm; RESOURCE_EXHAUSTED is what a caller past it reads.';
  const long = `${answer} ${'And so on. '.repeat(200)}`;
  for (const [name, run, marker, plain] of [
    ['hard-killed', { killed: true, code: null }, /hard-killed after 360s/, answer],
    ['exit 3', { code: 3 }, /CLI exited 3/, long],   // a short one is an error message: the next test
    ['cancelled', { killed: true, cancelled: true, code: null }, /cancelled by the client/, answer],
  ]) {
    for (const stdout of [said(answer).stdout, plain]) {
      const r = interpretAgy(res({ stdout, ...run }), { timeoutS: 300 });
      assert.ok(r.text.startsWith(answer), `${name}: ${r.text}`);
      assert.match(r.text, marker);
      assert.equal(r.partial, true);
      assert.doesNotMatch(r.text, /bucket is empty/, name);
    }
  }
  const early = interpretAgy(said(answer, { status: 'TIMEOUT' }), { timeoutS: 300 });
  assert.match(early.text, /^The Gemini API quota limit[\s\S]*stopped at the 300s time limit/);
  // A cap that cut the envelope open leaves a fragment of the answer: the cap is the cause, not the quota.
  assert.throws(() => interpretAgy(res({ stdout: `${answer}"}`, capped: true }), { timeoutS: 300, outputCap: 90 }), /exceeded the 90 char cap/);
});

test('interpretAgy: a short plain text on the stdout of a run that exited non-zero is its error message, read for the empty quota', () => {
  const run = (stdout, over = {}) => interpretAgy(res({ stdout, code: 1, ...over }), { timeoutS: 300, outputCap: 90 });
  const isQuota = (e) => e.message === EXHAUSTED;
  const message = 'Error: RESOURCE_EXHAUSTED: Individual quota reached.';
  assert.throws(() => run(`${message}\n`), isQuota);
  assert.throws(() => run('{"error": "RESOURCE_EXHAUSTED"'), isQuota, 'a broken envelope is plain text');

  // 2048 bytes, not characters, is the longest message; past it the text is an answer, kept.
  const padded = (bytes) => `${message}é${'x'.repeat(bytes - message.length - 2)}`;
  assert.throws(() => run(padded(2048)), isQuota);
  const kept = run(padded(2049));
  assert.deepEqual([kept.text, kept.partial, kept.exhausted], [`${padded(2049)}\n\n[gemini: CLI exited 1 — treat the answer as partial]`, true, undefined]);

  // Never of a run that ended well, nor of the piece of an answer a cap left, nor a message about something else.
  assert.equal(run(message, { code: 0 }).text, message);
  assert.throws(() => run(`${message}"}`, { capped: true }), /exceeded the 90 char cap/);
  assert.match(run('could not reach the server').text, /^could not reach the server\n\n\[gemini: CLI exited 1/);
});

test('interpretAgy: an error field that names the empty quota makes an answer partial whatever the status says, exit 0 and SUCCESS included', () => {
  for (const fields of [{ error: 'RESOURCE_EXHAUSTED' }, { error: { code: 429, message: 'You have exhausted your quota' } }, { finished_reason: 'RESOURCE_EXHAUSTED' }, { status: undefined, error: 'RESOURCE_EXHAUSTED' }]) {
    const r = interpretAgy(said('half an answer', fields), { timeoutS: 300 });
    assert.ok(r.text.startsWith(`half an answer\n\n_(${EXHAUSTED})_\n\n[gemini: `), `${JSON.stringify(fields)}: ${r.text}`);
    assert.match(r.text, PARTIAL_MARK_RE);
    assert.deepEqual([r.partial, r.exhausted], [true, EXHAUSTED]);
    assert.throws(() => interpretAgy(said('', fields), { timeoutS: 300 }), (e) => e.message === EXHAUSTED, JSON.stringify(fields));
  }
  const whole = interpretAgy(said('about RESOURCE_EXHAUSTED', { error: null, finished_reason: 'STOP' }), { timeoutS: 300 });
  assert.deepEqual([whole.text, whole.partial, whole.exhausted], ['about RESOURCE_EXHAUSTED', undefined, undefined]);
});

test('interpretAgy: a run with no text whose envelope names the empty quota in an error field is exhausted', () => {
  for (const fields of [
    { status: 'ERROR', error: 'RESOURCE_EXHAUSTED: Individual quota reached' },
    { status: 'ERROR', error: { code: 429, message: 'You have exhausted your current quota' } },
    { status: 'RESOURCE_EXHAUSTED' },
  ]) {
    assert.throws(() => interpretAgy(said('', fields, { code: 3 }), { timeoutS: 300 }), (e) => e.message === EXHAUSTED, JSON.stringify(fields));
  }
});

test('interpretAgy: text produced before the quota ran out comes back partial, and the empty bucket is named', () => {
  for (const run of [
    said('half an answer', {}, { code: null, killed: true, stderr: 'RESOURCE_EXHAUSTED' }),
    said('half an answer', { status: 'ERROR', error: 'RESOURCE_EXHAUSTED' }, { code: 3 }),
  ]) {
    const r = interpretAgy(run, { timeoutS: 300 });
    assert.ok(r.text.startsWith(`half an answer\n\n_(${EXHAUSTED})_\n\n[gemini: `), r.text);
    assert.equal(r.partial, true);
  }
});

// --- 4. refused tool calls --------------------------------------------------------

test('gemini_research: an answer written after refused tool calls says how many and of which kind, and stays an answer', async () => {
  const denied_actions = [{ tool: 'read_file', path: '/invented/secret.png' }, 'command(ls /invented)', { name: 'read_file' }, { other: 1 }];
  const many = rig(() => said('A description.', { denied_actions }));
  const out = await many.call('gemini_research', { prompt: 'q' });
  assert.ok(!out.isError, out.text);
  assert.equal(out.text, `A description.\n\n_(4 tool calls were refused in this run: read_file ×2, command, unnamed)_${READ_ADVICE}`);
  assert.equal(many.last.partial, undefined);
  assert.doesNotMatch(out.text, PARTIAL_MARK_RE);

  const one = rig(() => said('A description.', { denied_actions: ['read_url'] }));
  assert.equal((await one.call('gemini_research', { prompt: 'q' })).text, 'A description.\n\n_(1 tool call was refused in this run: read_url)_');
  const none = rig(() => said('A description.', { denied_actions: [] }));
  assert.equal((await none.call('gemini_research', { prompt: 'q' })).text, 'A description.');
});

test('deep research: the calls refused in any stage are one line above the report, and a gather\'s own reach the synthesis', async () => {
  const r = deepRig({
    alpha: said('FINDING alpha', { denied_actions: ['read_url'] }),
    synth: said('## Summary\nTHE REPORT', { denied_actions: ['read_url', 'command'] }),
  });
  const out = await deep(r);
  assert.equal(out.text, '_(3 tool calls were refused in this run: read_url ×2, command)_\n\n## Summary\nTHE REPORT');
  assert.equal(r.last.partial, undefined);
  // A gather that threw reported no refusals: it adds none.
  const holed = await deep(deepRig({ alpha: res({ code: 2 }), beta: said('FINDING beta', { denied_actions: ['command'] }) }));
  assert.equal(holed.text, '[gemini: 1 of 2 gathers failed: alpha]\n\n_(1 tool call was refused in this run: command)_\n\n## Summary\nTHE REPORT');
  const synthPrompt = promptOf(r.spawns.find((o) => stageOf(o) === 'synth'));
  assert.match(synthPrompt, /FINDING alpha\n\n_\(1 tool call was refused in this run: read_url\)_/);
});

// --- 5. a prompt too long to start a process with ----------------------------------

const LINUX_ONE_ARGUMENT = 131072;   // MAX_ARG_STRLEN: 32 pages of 4 KiB, the terminating NUL included

/** Run `fn` as if this machine were `platform`: the bound must not depend on where the tests run. */
async function onPlatform(platform, fn) {
  const own = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...own, value: platform });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', own); }
}

test('on Linux a prompt too long for one argument is refused before the spawn, naming its size and the bound', () => onPlatform('linux', async () => {
  const r = rig(() => said('ok'));
  assert.equal((await r.call('gemini_research', { prompt: 'q' })).text, 'ok');
  const preamble = Buffer.byteLength(promptOf(r.spawns[0])) - 1;
  const longest = LINUX_ONE_ARGUMENT - 1 - preamble;

  assert.equal((await r.call('gemini_research', { prompt: 'q'.repeat(longest) })).text, 'ok');
  assert.equal(r.spawns.length, 2);

  // Bytes, not characters: the same count of characters, one of them two bytes long.
  const refused = await r.call('gemini_research', { prompt: `${'q'.repeat(longest - 1)}é` });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /the prompt is too long: 131072 bytes/);
  assert.match(refused.text, /131071/);
  assert.deepEqual([r.spawns.length, r.attempts], [2, 3], 'refused before the spawn, and not tried again');
  assert.equal((await r.call('gemini_image', { prompt: 'q'.repeat(LINUX_ONE_ARGUMENT) })).isError, true);
  assert.equal(r.spawns.length, 2);
}));

test('off Linux a prompt past the Linux bound reaches the spawn', () => onPlatform('darwin', async () => {
  const r = rig(() => said('ok'));
  assert.equal((await r.call('gemini_research', { prompt: 'q'.repeat(2 * LINUX_ONE_ARGUMENT) })).text, 'ok');
  assert.equal(r.spawns.length, 1);
}));

test('a spawn the operating system refuses with E2BIG names the prompt\'s size, once', () => onPlatform('darwin', async () => {
  // The real spawn and the system's own refusal: 3 MB is past macOS's whole command line and Linux's one argument.
  const r = rig((o, realSpawn) => realSpawn(o));
  const out = await r.call('gemini_research', { prompt: 'q'.repeat(3 * 1024 * 1024) });
  assert.equal(out.isError, true);
  assert.match(out.text, /^Gemini error: the prompt is too long: 314\d{4} bytes .*the operating system refused the argument list \(E2BIG\)/);
  assert.deepEqual([r.spawns.length, r.attempts], [1, 1]);
  // Any other spawn failure keeps its own words, and its retry.
  const other = rig(() => { throw new Error('agy spawn failed: spawn EPERM'); });
  assert.equal((await other.call('gemini_research', { prompt: 'q' })).text, 'Gemini error: agy spawn failed: spawn EPERM');
  assert.equal(other.spawns.length, 2);
}));

test('deep research: gathers too long to hand to one synthesis come back, with the size as the reason', () => onPlatform('linux', async () => {
  const r = deepRig({ alpha: said('a'.repeat(100000)), beta: said('b'.repeat(100000)) });
  const out = await deep(r);
  assert.ok(!out.isError, out.text.slice(0, 300));
  assert.match(out.text.split('\n\n')[0], /The synthesis stage failed[\s\S]*20\d{4} bytes/);
  assert.ok(out.text.includes('a'.repeat(100000)) && out.text.includes('b'.repeat(100000)));
  assert.deepEqual([r.spawns.length, r.attempts], [3, 4], 'the synthesis was refused once, before its spawn');
  assert.equal(r.last.partial, true);
}));

// --- 6. what a run cut short still holds -------------------------------------------

for (const [name, synth, why] of [
  ['hard-killed', said('HALF A REPORT', {}, { code: null, killed: true }), '[gemini: hard-killed after 90s'],
  ['out of quota', said('HALF A REPORT', { status: 'ERROR', error: 'RESOURCE_EXHAUSTED' }, { code: 3 }), `_(${EXHAUSTED})_`],
  ['stopped by agy', said('HALF A REPORT', { status: 'TIMEOUT' }), '[gemini: stopped at the 30s time limit'],
  ['a non-zero exit', said('HALF A REPORT', {}, { code: 1 }), '[gemini: CLI exited 1'],
]) {
  test(`deep research: a synthesis cut short with text in hand (${name}) — the fragment, why it ended, and the gathers under it`, async () => {
    const r = deepRig({ synth });
    const out = await deep(r);
    assert.ok(!out.isError, out.text);
    const parts = out.text.split('\n\n');
    assert.equal(parts[0], '[gemini: 1 of 4 stages returned partial answers]');
    assert.match(parts[1], /^> \*\*The synthesis stage came back partial\.\*\*/);
    assert.equal(parts[2], 'HALF A REPORT');
    assert.ok(parts[3].startsWith(why), out.text);
    assert.ok(out.text.endsWith('\n\n---\n\n### Sub-question 1: alpha\n\nFINDING alpha\n\n---\n\n### Sub-question 2: beta\n\nFINDING beta'), out.text);
    assert.equal(r.last.partial, true);
    assert.deepEqual([r.feed().status, r.feed().partial], ['ok', true]);
    assert.equal(r.spawns.length, 4);
  });
}

test('deep research: a synthesis that completed stands alone, whatever another stage did', async () => {
  const out = await deep(deepRig({ alpha: said('HALF OF alpha', {}, { code: 1 }) }));
  assert.equal(out.text, '[gemini: 1 of 4 stages returned partial answers]\n\n## Summary\nTHE REPORT');
});

/** The forms an empty quota takes beside `text`: a failed run, one agy calls a success, and an error message with no envelope. */
const outOfQuota = (text, over = {}) => [
  said(text, { status: 'ERROR', error: 'RESOURCE_EXHAUSTED', ...over }, { code: 3 }),
  said(text, { error: 'RESOURCE_EXHAUSTED', ...over }),
  res({ stdout: 'Error: RESOURCE_EXHAUSTED: Individual quota reached.\n', code: 1 }),
];

test('deep research: a decomposition that ran out of quota ends the call with the quota error, text or no text', async () => {
  const structured = { structured_output: { subquestions: ['alpha', 'beta'] } };
  for (const decompose of [...outOfQuota('{"subquestions":["alpha","beta"]}', structured), ...outOfQuota('', structured)]) {
    const r = deepRig({ decompose });
    const out = await deep(r);
    assert.deepEqual([out.isError, out.text], [true, `Gemini error: ${EXHAUSTED}`]);
    assert.deepEqual([r.spawns.length, r.attempts], [1, 1], 'nothing is spawned against the empty bucket');
  }
});

test('gemini_image: out of quota with no image saved is the quota error, whatever text came with it; a saved image is still the answer', async () => {
  for (const answer of [...outOfQuota('I am about to draw'), ...outOfQuota('')]) {
    const r = rig(() => answer);
    const out = await r.call('gemini_image', { prompt: 'a cat' });
    assert.deepEqual([out.isError, out.text], [true, `Gemini error: ${EXHAUSTED}`]);
    assert.equal(r.spawns.length, 1);
  }
  let file;
  const saved = rig((o) => {
    file = join(o.cwd, 'cat.png');
    writeFileSync(file, 'PNG');
    return said('I am about to draw', { status: 'ERROR', error: 'RESOURCE_EXHAUSTED' }, { code: 3 });
  });
  const kept = await saved.call('gemini_image', { prompt: 'a cat' });
  assert.deepEqual([kept.isError, kept.text, saved.last.partial], [undefined, file, true]);
});

// --- 7. refused tool calls, where there is no report or no answer -------------------

/** Every refusal line in a text. */
const refusals = (text) => text.match(/_\(\d+ tool calls? w[^)]*\)_/g);
const DENYING = {
  decompose: said('{}', { structured_output: { subquestions: ['alpha', 'beta'] }, denied_actions: ['read_file'] }),
  alpha: said('FINDING alpha', { denied_actions: ['read_url'] }),
};

test('deep research: the findings of a failed synthesis carry one refusal line, counting every stage', async () => {
  const LINE = '_(4 tool calls were refused in this run: read_file, read_url, grep, command)_';
  // A stage that fails with no text still reports, in its envelope, what it was refused.
  const beta = said('', { status: 'ERROR', denied_actions: ['grep'] }, { code: 2 });
  for (const synth of [said('', { denied_actions: ['command'] }), said('', { status: 'ERROR', denied_actions: ['command'] }, { code: 2 })]) {
    const out = await deep(deepRig({ ...DENYING, beta, synth }));
    assert.deepEqual(refusals(out.text), [LINE], out.text);
    const parts = out.text.split('\n\n');
    assert.deepEqual(parts.slice(0, 2), ['[gemini: 1 of 2 gathers failed: beta]', LINE + READ_ADVICE]);
    assert.match(parts[2], /^> \*\*The synthesis stage failed\.\*\*/);
  }
});

test('deep research: the findings of a cancelled synthesis carry one refusal line, counting every stage', async () => {
  const denied = { denied_actions: ['command'] };
  const killed = { code: null, killed: true, cancelled: true };
  for (const [name, at, synth, line] of [
    ['before the synthesis', 'beta', null, '_(2 tool calls were refused in this run: read_file, read_url)_'],
    ['the synthesis left no text', 'synth', said('', denied, killed), '_(3 tool calls were refused in this run: read_file, read_url, command)_'],
    ['the synthesis left a fragment', 'synth', said('HALF A REPORT', denied, killed), '_(3 tool calls were refused in this run: read_file, read_url, command)_'],
  ]) {
    const controller = new AbortController();
    const r = rig((o) => {
      const stage = stageOf(o);
      if (stage === at) controller.abort();
      return stage === 'synth' ? synth : DENYING[stage] || said(`FINDING ${stage}`);
    }, { cancel: 'kill' });
    const out = await r.call('gemini_deep_research', { question: 'the big question' }, { id: 1, signal: controller.signal });
    assert.deepEqual(refusals(out.text), [line], `${name}: ${out.text}`);
    assert.ok(out.text.startsWith(`${line}${READ_ADVICE}\n\n> **Cancelled — `), `${name}: ${out.text}`);
    assert.match(out.text, /FINDING alpha[\s\S]*FINDING beta[\s\S]*\[gemini: cancelled by the client[^\]]*\]$/, name);
  }
});

test('gemini_research: an empty answer after refused tool calls says so under the empty-response text', async () => {
  const denied = rig(() => said('', { denied_actions: ['command(ls)'] }));
  const out = await denied.call('gemini_research', { prompt: 'q' });
  assert.deepEqual([out.isError, out.text], [undefined, '(empty response from Gemini)\n\n_(1 tool call was refused in this run: command)_']);
  assert.equal(denied.spawns.length, 2, 'asked twice, as every empty answer is');
  assert.equal((await rig(() => said('')).call('gemini_research', { prompt: 'q' })).text, '(empty response from Gemini)');
});

test('gemini_research: an empty `tool` does not name a refused call — the next field that holds text does', async () => {
  const denied_actions = [{ tool: '', name: 'read_file' }, { tool: '   ', action: 'command(ls)' }, { tool: '', name: ' ' }];
  const out = await rig(() => said('A description.', { denied_actions })).call('gemini_research', { prompt: 'q' });
  assert.equal(out.text, `A description.\n\n_(3 tool calls were refused in this run: read_file, command, unnamed)_${READ_ADVICE}`);
});
