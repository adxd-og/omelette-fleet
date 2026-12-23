/**
 * omelette-fleet :: test/gemini-run-wrong.test.mjs
 * Debt plan U4: what the Gemini unit says when a run goes wrong. The envelope is
 * found among other lines, a refusal and a failed sign-in are named wherever
 * they stand, stderr reaches an error made safe, an image error says why there
 * is none, and deep research counts its tokens and buys no synthesis over nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy, parseAgyResult } from '../units/gemini/adapter.mjs';
import { cliSafe, readRound } from '../units/gemini/test.mjs';
import { boundedRetry, createUnitRuntime } from '../core/unit.mjs';
import { parseResult } from '../core/results.mjs';

const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });
const env = (over = {}) => ({ status: 'SUCCESS', response: 'answer', ...over });
const line = (over) => JSON.stringify(env(over));
const said = (response, over = {}, run = {}) => res({ stdout: line({ response, ...over }), ...run });
const tokens = (input_tokens, output_tokens) => ({ usage: { input_tokens, output_tokens } });

/** The unit with every spawn answered in-process by `answer(o)`; no wait before a retry. */
function rig(answer, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-wrong-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const seen = { spawns: [] };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? {
        ...t,
        run: (a, ctx) => t.run(a, {
          ...ctx,
          spawn: async (o) => { seen.spawns.push(o); return answer(o); },
          retry: (fn, opts) => boundedRetry(fn, { ...opts, delayMs: 1 }),
        }),
      } : t)),
    },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath } },
  );
  return Object.assign(seen, {
    call: (tool, args) => rt.callTool(tool, args),
    feed: () => JSON.parse(readFileSync(join(dir, `status-gemini-${process.pid}.json`), 'utf8')).lastEvent,
    spooled: () => {
      const at = join(dir, 'results', 'gemini');
      return parseResult(readFileSync(join(at, readdirSync(at).find((n) => n.endsWith('.md'))), 'utf8'));
    },
  });
}

const stageOf = (o) => {
  const p = o.args[o.args.indexOf('-p') + 1];
  if (/Decompose the following research question/.test(p)) return 'decompose';
  if (/Synthesize the research findings/.test(p)) return 'synth';
  return /Question: (.*)$/.exec(p)[1];
};
/** Deep research over alpha and beta; a stage's answer is a run, or a list of them, one per attempt. */
function deepRig(stages = {}, config) {
  const tries = {};
  return rig((o) => {
    const stage = stageOf(o);
    const k = (tries[stage] = (tries[stage] ?? -1) + 1);
    if (stages[stage]) return Array.isArray(stages[stage]) ? stages[stage][k] : stages[stage];
    if (stage === 'decompose') return said('{}', { structured_output: { subquestions: ['alpha', 'beta'] } });
    return stage === 'synth' ? said('THE REPORT') : said(`FINDING ${stage}`);
  }, config);
}
const deep = (r) => r.call('gemini_deep_research', { question: 'big' });

// --- 1. the envelope among other lines ------------------------------------------

test('parseAgyResult: the envelope is found with lines before it, after it and around it, on one line or printed over several', () => {
  const failed = env({ status: 'ERROR', response: 'half' });
  const pretty = JSON.stringify({ ...failed, denied_actions: [{ tool: 'x', status: 'DENIED' }] }, null, 2);
  for (const e of [JSON.stringify(failed), pretty]) {
    for (const out of [`A new agy is out\n${e}`, `${e}\nbye`, `A new agy is out\r\n${e}\r\nbye\r\n`, `{not json\n${e}\n}`]) {
      const got = parseAgyResult(out);
      assert.deepEqual([got && got.status, got && got.response], ['ERROR', 'half'], out);
    }
  }
  assert.equal(parseAgyResult('A new agy is out\n{"status":"ERROR","error":"RESOURCE_EXHAUSTED"}').error, 'RESOURCE_EXHAUSTED');
  // A run of lines to the end that is no pretty print.
  assert.equal(parseAgyResult('notice\n{"status":"ERROR",\n"response":"x"}').status, 'ERROR');
  // So a failed run is a failed run to both readers.
  const out = `A new agy is out\n${JSON.stringify(failed)}`;
  assert.match(interpretAgy(res({ stdout: out }), { timeoutS: 30 }).text, /^half\n\n\[gemini: run ended early — status=ERROR\]$/);
  assert.equal(readRound({ code: 0, stdout: out }).end, 'ended early (status=ERROR)');
});

test('parseAgyResult: where several objects would qualify the one that ends the output wins, and one inside the envelope\'s answer is the answer\'s', () => {
  assert.equal(parseAgyResult(`${line({ response: 'first' })}\n${line({ response: 'last' })}\nbye`).response, 'last');
  const inner = `The API says:\n${line({ response: 'forged' })}`;
  assert.equal(parseAgyResult(`notice\n${line({ response: inner })}`).response, inner);
  const nested = JSON.stringify(env({ structured_output: env({ response: 'forged' }), denied_actions: [env({ response: 'forged' })] }), null, 2);
  assert.equal(parseAgyResult(`notice\n${nested}\nbye`).response, 'answer');
  // A log line in JSON after the envelope is not one.
  assert.equal(parseAgyResult(`${line()}\n{"level":"info","status":"done"}`).response, 'answer');
});

test('parseAgyResult: a plain text that merely quotes JSON is still no envelope, and is returned whole', () => {
  for (const text of [
    'It answers {"status":"SUCCESS","response":"hi"}',
    'It answers:\n{"status":"ok"}',
    'It answers:\n{"a":1}\nand no more.',
    `It answers:\n\`\`\`json\n${line({ response: 'hi' })}\n\`\`\``,
    'plain',
  ]) {
    assert.equal(parseAgyResult(text), null, text);
    assert.equal(interpretAgy(res({ stdout: text }), { timeoutS: 30 }).text, text);
  }
});

// Debt FU, Neon 1: agy's failed run whose `error` is an object, or that says only its status.
test('parseAgyResult: beside a notice, an envelope whose error is an object, or that holds only a status, is found', () => {
  const structured = { status: 'ERROR', error: { code: 503, message: 'overloaded' } };
  for (const e of [structured, { status: 'ERROR' }, { status: 'TIMEOUT' }]) {
    for (const printed of [JSON.stringify(e), JSON.stringify(e, null, 2)]) {
      for (const out of [`A new agy is out\n${printed}`, `${printed}\nbye`]) assert.deepEqual(parseAgyResult(out), e, out);
    }
  }
  for (const text of [
    'The endpoint answers with:\n{"status":"ERROR"}\nIf it does not, restart the service.',
    'The endpoint answers with:\n{"status":"OK"}',
    'The endpoint answers with:\n{"error":{"code":429}}',
    'The endpoint answers with:\n{"status":"ERROR","code":5}',
  ]) assert.equal(parseAgyResult(text), null, text);
});

// Debt FU, the second round, F4.
test('parseAgyResult: an envelope with an answer, an error text or a conversation beats a bare status or an error object, whichever side they stand on', () => {
  for (const full of [{ status: 'SUCCESS', response: 'paid' }, { status: 'ERROR', error: 'overloaded' }, { status: 'TIMEOUT', conversation_id: 'c-1' }]) {
    for (const lesser of [{ status: 'SUCCESS' }, { status: 'ERROR' }, { status: 'ERROR', error: { code: 503 } }]) {
      const [a, b] = [full, lesser].map((o) => JSON.stringify(o));
      for (const out of [`${a}\n${b}`, `${b}\n${a}`, `notice\n${a}\n${b}\nbye`]) assert.deepEqual(parseAgyResult(out), full, out);
    }
  }
});

// The session's ruling: what `--json-schema` asked for is an answer, whatever `error` says beside it.
test('a run with no response and a structured_output that holds something has answered; an empty one has not', async () => {
  const over = { error: 'a warning', structured_output: { subquestions: ['alpha', 'beta'] } };
  const r = deepRig({ decompose: said('', over) });
  assert.equal((await deep(r)).text, 'THE REPORT');
  assert.deepEqual(r.spawns.map(stageOf), ['decompose', 'alpha', 'beta', 'synth']);
  for (const structured_output of [{}, [], null, '']) {
    assert.throws(() => interpretAgy(said('', { ...over, structured_output }), { timeoutS: 30 }), /agy produced no output: a warning$/);
  }
});

// --- 2 and 3. a refusal and stderr in an error ------------------------------------

const REFUSAL = 'a tool required the "read_file" permission that headless mode cannot prompt for.';

test('a refusal far above the end of stderr is named first, then the tail, and is not retried', async () => {
  const noise = Array.from({ length: 40 }, (_, i) => `shutting down worker ${i}`).join('\n');
  for (const [code, lead] of [[0, 'agy produced no output'], [1, 'agy exited 1']]) {
    const r = rig(() => res({ stderr: `start\n${REFUSAL}\n${noise}\n`, code }));
    const out = await r.call('gemini_research', { prompt: 'q' });
    assert.ok(out.text.startsWith(`Gemini error: ${lead}: ${REFUSAL}\n`), out.text);
    assert.match(out.text, /shutting down worker 39 — the unit runs agy under its own allow list.*; set gemini\.allowRead=true/);
    assert.equal(r.spawns.length, 1);
  }
});

test('stderr in an error holds no URL, no home and no control character, and a URL the cut would open is gone too', async () => {
  const stderr = `\u001b[31mfatal\u001b[0m\u0007 see https://host.example/${'k'.repeat(600)} in ${process.env.HOME || homedir()}/x\nlast words`;
  for (const code of [0, 2]) {
    const { text } = await rig(() => res({ stderr, code })).call('gemini_research', { prompt: 'q' });
    assert.match(text, /fatal see <url removed> in ~\/x\nlast words$/);
  }
});

// Debt FU, O1: the reason a run has no answer is in the error, wherever agy put it.
test('a run with no answer names its reason: a refusal, else the envelope\'s error, else stderr; only a refusal stops the retry', async () => {
  const error = (over, run) => said('', { status: 'ERROR', ...over }, run);
  const own = 'the unit runs agy under its own allow list: an allow-rule in settings.json changes nothing here';
  const refused = `${REFUSAL} — ${own}; set gemini.allowRead=true in the fleet config to let it read local files`;
  const lead = 'agy run ended with no answer (status=ERROR)';
  for (const [run, want, spawns] of [
    [error({ error: 'backend overloaded' }), `${lead}: backend overloaded`, 2],
    [error({ error: 'backend overloaded' }, { stderr: 'bye' }), `${lead}: backend overloaded`, 2],
    [error({ error: { code: 503, message: 'overloaded' } }, { code: 1 }), 'agy exited 1: {"code":503,"message":"overloaded"}', 2],
    [error({ error: 'permission service: output exceeded' }), `${lead}: permission service: output exceeded`, 2],
    [error({ finished_reason: 'max_tokens' }, { stderr: 'boom' }), `${lead}: max_tokens\nboom`, 2],
    [error({}, { stderr: 'boom' }), `${lead}: boom`, 2],
    [error({}), `${lead}: (no stderr)`, 2],
    [error({ status: 'SUCCESS', error: 'backend overloaded' }), 'agy produced no output: backend overloaded', 2],
    [error({ error: 'tool failed' }, { stderr: REFUSAL }), `${lead}: ${refused}`, 1],
    [error({ error: 'tool failed' }, { stderr: REFUSAL, code: 1 }), `agy exited 1: ${refused}`, 1],
    [error({ error: REFUSAL }, { stderr: 'bye' }), `${lead}: ${refused}`, 1],
    [error({ error: { message: REFUSAL } }), `${lead}: ${refused.replace(REFUSAL, JSON.stringify({ message: REFUSAL }))}`, 1],
  ]) {
    const r = rig(() => run);
    assert.equal((await r.call('gemini_research', { prompt: 'q' })).text, `Gemini error: ${want}`);
    assert.equal(r.spawns.length, spawns, want);
  }
});

test('the envelope\'s error is shown safe and bounded: no URL, home, control character or run directory', async () => {
  const error = `\u001b[31mfatal\u0007 see https://host.example/k in ${process.env.HOME || homedir()}/x ${'y'.repeat(600)}`;
  const { text } = await rig(() => said('', { status: 'ERROR', error })).call('gemini_research', { prompt: 'q' });
  const shown = text.replace('Gemini error: agy run ended with no answer (status=ERROR): ', '');
  assert.match(shown, /^fatal see <url removed> in ~\/x y+$/);
  assert.equal(shown.length, 500);
  const failed = await rig((o) => said('', { status: 'ERROR', error: `cannot write ${o.cwd}/a.png` })).call('gemini_image', { prompt: 'a cat' });
  assert.match(failed.text, /\(status=ERROR\): cannot write <run directory>\/a\.png$/);
});

// Debt FU, the second round, F1 and F2.
test('a URL is hidden with a digit, a letter or a long run of letters glued in front of it', () => {
  for (const [text, want] of [
    ['see 1https://host.example/s3cret now', 'see 1<url removed> now'],
    ['see xhttps://host.example/s3cret now', 'see <url removed> now'],
    [`${'x'.repeat(40)}https://host.example/s3cret`, `${'x'.repeat(14)}<url removed>`],
    [`https://host.example/s3cret${'.'.repeat(40)}a b`, '<url removed> b'],
  ]) assert.equal(cliSafe(text), want);
});

test('400 000 characters of anything on stderr or in an error are read within 5 s', () => {
  const adapter = new URL('../units/gemini/adapter.mjs', import.meta.url).href;
  for (const text of ["'a'.repeat(400000)", "'https://' + '.'.repeat(400000) + 'a'", "'quota '.repeat(66667)", "'reached '.repeat(50000)"]) {
    const code = `
      import { interpretAgy } from ${JSON.stringify(adapter)};
      const text = ${text};
      const run = (stderr, error) => {
        const stdout = JSON.stringify({ status: 'ERROR', response: '', error });
        try { interpretAgy({ stdout, stderr, code: 1, signal: null, killed: false, capped: false, cancelled: false }, { timeoutS: 30, allow: [] }); } catch { /* an error in time is in time */ }
      };
      run(text, '');
      run('', text);
      process.stdout.write('done');
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 5000, killSignal: 'SIGKILL', encoding: 'utf8' });
    assert.equal(r.stdout, 'done', `${text}: killed by ${r.signal}: ${r.stderr}`);
  }
});

test('of an error past 64 KB its first and last half are read, and no part of a URL or of the home the cut opened is shown', async () => {
  const text = async (error) => (await rig(() => said('', { status: 'ERROR', error })).call('gemini_research', { prompt: 'q' })).text
    .replace('Gemini error: agy run ended with no answer (status=ERROR): ', '');
  const filler = 'the tool call failed. '.repeat(5000);
  assert.match(await text(filler + REFUSAL), /required the "read_file" permission/);
  assert.match(await text(filler + 'RESOURCE_EXHAUSTED'), /quota exhausted/);
  assert.equal(await text(`see https://host.example/${'k'.repeat(100000)} end`), 'see\n[...]\nend');
  assert.equal(await text('k'.repeat(100000)), 'k'.repeat(500));
  const home = process.env.HOME || homedir();
  // The home stands across the end of the first half, and the URL before it leaves room for it in what is shown.
  const url = `https://host.example/${'k'.repeat(32 * 1024 - 24 - Math.ceil(home.length / 2))}`;
  assert.equal(await text(`${url} ${home}/x ${'y '.repeat(40000)}`), `<url removed>\n[...]\n${'y '.repeat(500)}`.slice(0, 500));
});

test('the quota is empty by its word with exceeded, exhausted or reached beside it on a line, or limit after it', () => {
  const end = (stderr) => readRound({ code: 1, stdout: '', stderr }).end;
  for (const line of ['the quota was exceeded', 'you have reached your daily quota', 'quota: over the limit', 'Quota Exhausted']) assert.equal(end(line), 'quota exhausted', line);
  for (const line of ['the limit of your quota', 'quota\nexceeded', 'quota\r\nlimit', 'quotas exceeded']) assert.match(end(line), /^failed/, line);
});

// F3: what is shown of a long line holds the whole refusal, and what follows it as far as it fits.
test('a refusal in a long line is shown whole within 500 characters, 200 in a round line, whatever stands on either side', async () => {
  const [ahead, behind] = ['the tool call failed. '.repeat(60), ' and it went on'.repeat(60)];
  for (const [error, from, to] of [[ahead + REFUSAL, 'failed. ', 'prompt for.'], [ahead + REFUSAL + behind, 'failed. ', 'and it'], [REFUSAL + behind, 'a tool ', 'and it']]) {
    const out = await rig(() => res({ stderr: error, code: 1 })).call('gemini_research', { prompt: 'q' });
    const shown = out.text.replace('Gemini error: agy exited 1: ', '').split(' — the unit runs')[0];
    const round = /^ended early \(status=ERROR\): (.*) — the unit runs/.exec(readRound({ code: 1, stdout: line({ status: 'ERROR', response: '', error }) }).end)[1];
    for (const [s, n] of [[shown, 500], [round, 200]]) {
      assert.ok(s.length <= n, `${s.length}`);
      assert.match(s, /required the "read_file" permission/);
      assert.ok(s.includes(from) && s.includes(to), s);
    }
  }
});

test('a refusal longer than what is shown of it is a refusal still, and is not retried', async () => {
  const r = rig(() => said('', { status: 'ERROR', error: `a tool required the "${'t'.repeat(600)}" permission` }));
  assert.match((await r.call('gemini_research', { prompt: 'q' })).text, /: required the "t+ — the unit runs agy under its own allow list/);
  assert.equal(r.spawns.length, 1);
});

// F7.
test('a status is shown as one safe line of at most 40 characters, in an error, a marker and a round line', async () => {
  const status = `E\u202eR\u0007R\nat https://host.example/k in ${process.env.HOME || homedir()}/x ${'y'.repeat(60)}`;
  const want = `ERR at <url removed> in ~/x ${'y'.repeat(12)}`;
  const text = async (response) => (await rig(() => said(response, { status })).call('gemini_research', { prompt: 'q' })).text;
  assert.equal(await text(''), `Gemini error: agy run ended with no answer (status=${want}): (no stderr)`);
  assert.equal(await text('half'), `half\n\n[gemini: run ended early — status=${want}]`);
  assert.equal(readRound({ code: 0, stdout: line({ status, response: 'half' }) }).end, `ended early (status=${want})`);
});

// F6.
test('no error of a research run names its throwaway directory; a cwd the caller gave is named', async () => {
  const cannot = (o) => said('', { status: 'ERROR', error: `cannot write ${o.cwd}/a` }, { stderr: 'x' });
  const lead = 'agy run ended with no answer (status=ERROR): cannot write';
  assert.equal((await rig(cannot).call('gemini_research', { prompt: 'q' })).text, `Gemini error: ${lead} <run directory>/a`);
  const signIn = await rig((o) => res({ stderr: `Authentication required\nkeyring in ${o.cwd} is locked`, code: 1 })).call('gemini_research', { prompt: 'q' });
  assert.match(signIn.text, /; agy said: keyring in <run directory> is locked$/);
  const cwd = mkdtempSync(join(tmpdir(), 'omelette-gemini-given-'));
  assert.ok((await rig(cannot).call('gemini_research', { prompt: 'q', cwd })).text.includes(`${lead} `));
  assert.doesNotMatch((await rig(cannot).call('gemini_research', { prompt: 'q', cwd })).text, /run directory/);
  for (const failing of ['decompose', 'gather', 'synth']) {
    const r = rig((o) => {
      const stage = ['alpha', 'beta'].includes(stageOf(o)) ? 'gather' : stageOf(o);
      if (stage === failing) return cannot(o);
      return stage === 'decompose' ? said('{}', { structured_output: { subquestions: ['alpha', 'beta'] } }) : said('text');
    });
    assert.ok((await deep(r)).text.includes(`${lead} <run directory>/a`), failing);
  }
});

test('gemini_test: a round that ended early names the refusal, else the envelope\'s error, else stderr\'s last line', () => {
  const end = (over, stderr = '') => readRound({ code: 1, stdout: line({ status: 'ERROR', response: 'half', ...over }), stderr }).end;
  assert.equal(end({ error: 'backend\noverloaded at https://host.example/k' }), 'ended early (status=ERROR): backend overloaded at <url removed>');
  assert.equal(end({ error: { code: 503 } }, 'bye'), 'ended early (status=ERROR): {"code":503}');
  assert.equal(end({ error: 'y'.repeat(300) }), `ended early (status=ERROR): ${'y'.repeat(200)}`);
  assert.equal(end({ finished_reason: 'max_tokens' }, 'start\nboom'), 'ended early (status=ERROR): max_tokens; boom');
  assert.equal(end({ error: 'tool failed' }, `${REFUSAL}\nbye`),
    `ended early (status=ERROR): ${REFUSAL} — the unit runs agy under its own allow list: an allow-rule in settings.json changes nothing here`);
});

// --- 4. an answer whose refused calls include a file read ---------------------------

test('an answer that was refused a file read names gemini.allowRead under the count; other refusals do not', async () => {
  const read = async (tool, config) => (await rig(() => said('text', { denied_actions: [tool] }), config).call('gemini_research', { prompt: 'q' })).text;
  assert.match(await read('read_file(/x.png)'), /refused in this run: read_file\)_\n_\(.*set gemini\.allowRead=true in the fleet config to let it read local files\)_$/);
  assert.match(await read('read_file', { allowRead: true }), /read_file\)_\n_\(.*gemini\.allowRead is on already, and a deny rule in settings\.json still holds\)_$/);
  assert.doesNotMatch(await read('command(cat read_file)'), /allowRead/);
  const r = deepRig({ alpha: said('FINDING', { denied_actions: ['read_file'] }) });
  const out = await deep(r);
  assert.match(out.text, /^_\(1 tool call was refused in this run: read_file\)_\n_\(.*set gemini\.allowRead=true.*\)_\n\nTHE REPORT$/);
  // The advice is the operator's: the synthesis is told of the refusal alone.
  assert.doesNotMatch(r.spawns.find((o) => stageOf(o) === 'synth').args.join(' '), /allowRead/);
});

// --- 5. a failed sign-in -------------------------------------------------------------

const SIGN_IN_URL = 'https://accounts.google.com/o/oauth2/auth?state=s3cret';
const SIGN_IN = `Authentication required. Please visit the URL to log in:\n  ${SIGN_IN_URL}`;

test('a failed sign-in is one spawn and says to run agy and sign in, on every tool, with no URL', async () => {
  const failures = [
    res({ stderr: SIGN_IN, code: 1 }),
    res({ stderr: `open ${SIGN_IN_URL}` }),
    res({ stdout: SIGN_IN, code: 1 }),
    res({ stdout: SIGN_IN }),
    res({ stdout: 'waiting', stderr: SIGN_IN, code: null, killed: true }),
    said('', { status: 'ERROR' }, { stderr: SIGN_IN, code: 1 }),
    said('', { status: 'ERROR', error: 'authentication required' }),
    res({ stdout: `open ${SIGN_IN_URL}`, code: 1 }),
  ];
  for (const failure of failures) {
    for (const [tool, args] of [['gemini_research', { prompt: 'q' }], ['gemini_image', { prompt: 'q' }], ['gemini_deep_research', { question: 'q' }]]) {
      const r = rig(() => failure);
      const out = await r.call(tool, args);
      assert.equal(out.isError, true, out.text);
      assert.match(out.text, /run `agy` once and sign in/, `${tool}: ${out.text}`);
      assert.doesNotMatch(out.text, /google|s3cret/);
      assert.equal(r.spawns.length, 1, tool);
    }
  }
});

test('a sign-in read off a URL alone shows what agy said; a short answer that names an OAuth page is kept', async () => {
  const hinted = await rig(() => res({ stderr: 'fetch failed: https://host.example/oauth2-guide', code: 1 })).call('gemini_research', { prompt: 'q' });
  assert.match(hinted.text, /run `agy` once and sign in, then call again; agy said: fetch failed: <url removed>$/);
  const answer = 'Send the user to https://host.example/login/oauth/authorize first.';
  assert.match((await rig(() => res({ stdout: answer, code: 1 })).call('gemini_research', { prompt: 'q' })).text, new RegExp(`^${answer}\n`));
  const noted = await rig(() => res({ stdout: 'The answer is 4.', stderr: 'mcp server foo: Authentication required' })).call('gemini_research', { prompt: 'q' });
  assert.equal(noted.text, 'The answer is 4.');
});

// Debt FU, O2.
test('a failed sign-in says what else agy said, the phrase matched or not, and never the sign-in line', async () => {
  const lead = 'Gemini error: agy asked for a sign-in — run `agy` once and sign in, then call again';
  for (const [run, more] of [
    [res({ stderr: SIGN_IN, code: 1 }), ''],
    [res({ stderr: `keyring is locked\n${SIGN_IN}\n\nsee https://host.example/help\n`, code: 1 }), '; agy said: keyring is locked\nsee <url removed>'],
    [said('', { status: 'ERROR', error: `Authentication required\nkeyring is locked` }), '; agy said: keyring is locked'],
    [said('', { status: 'ERROR', error: 'keyring is locked' }, { stderr: `${SIGN_IN}\nbye` }), '; agy said: keyring is locked\nbye'],
    [res({ stderr: SIGN_IN_URL, code: 1 }), ''],
  ]) {
    const r = rig(() => run);
    assert.equal((await r.call('gemini_research', { prompt: 'q' })).text, `${lead}${more}`);
    assert.equal(r.spawns.length, 1);
  }
});

test('a token endpoint is no sign-in URL, here and in gemini_test', async () => {
  for (const url of ['https://accounts.google.com/o/oauth2/token', 'https://id.example/oauth/token?x=1']) {
    const stderr = `Post "${url}": dial tcp: i/o timeout`;
    const r = rig(() => res({ stderr, code: 1 }));
    assert.match((await r.call('gemini_research', { prompt: 'q' })).text, /^Gemini error: agy exited 1: Post "<url removed> dial tcp: i\/o timeout$/);
    assert.equal(r.spawns.length, 2);
    assert.match(readRound({ code: 1, stdout: '', stderr }).end, /^failed — agy exited 1: Post /);
  }
});

test('an answer about signing in is an answer, whatever its stderr notes; a refused tool call is not a failed sign-in', async () => {
  const about = `Authentication required means: visit ${SIGN_IN_URL}`;
  const answers = [
    said(about),
    said(about, {}, { stderr: SIGN_IN }),
    res({ stdout: `The flow, step by step: the word is "authentication required", the page ${SIGN_IN_URL}` }),
    res({ stdout: `${SIGN_IN}\n${'long '.repeat(500)}` }),
  ];
  for (const run of answers) {
    const out = await rig(() => run).call('gemini_research', { prompt: 'q' });
    assert.ok(!out.isError, out.text);
    assert.ok(out.text.includes(SIGN_IN_URL));
  }
  // An empty quota beside a note about a refreshed token is an empty quota.
  const empty = await rig(() => said('', { status: 'ERROR' }, { stderr: `RESOURCE_EXHAUSTED\nsee ${SIGN_IN_URL}`, code: 1 })).call('gemini_research', { prompt: 'q' });
  assert.match(empty.text, /quota exhausted/);
  const refused = `a tool required the "read_url" permission that headless mode cannot prompt for (e.g. read_url(${SIGN_IN_URL}))`;
  const out = await rig(() => said('', {}, { stderr: refused })).call('gemini_research', { prompt: 'q' });
  assert.match(out.text, /agy produced no output: a tool required the "read_url" permission/);
});

// --- 7, a, b. an image run with nothing to return ----------------------------------------

const image = (r) => r.call('gemini_image', { prompt: 'a cat' });

test('gemini_image with no file does not name its directory, whoever does', async () => {
  let cwd = '';
  const missed = await image(rig((o) => { cwd = o.cwd; return said(`I meant ${o.cwd}/a.png`); }));
  assert.match(missed.text, /^Error: gemini_image finished without a saved image on disk\. Raw output: I meant /);
  assert.ok(!missed.text.includes(cwd), missed.text);
  const failed = await image(rig((o) => { cwd = o.cwd; return res({ stderr: `cannot write ${o.cwd}/a.png nor file://${o.cwd}/b.png`, code: 1 }); }));
  assert.match(failed.text, /agy exited 1: cannot write <run directory>\/a\.png nor <run directory>\/b\.png/);
  assert.ok(!failed.text.includes(cwd), failed.text);
});

test('gemini_image: an empty file is no image, and the error says it is empty, whether the run ended well or not', async () => {
  for (const end of [(p) => said(`Saved to ${p}`), () => said(''), () => res({ code: 2, stderr: 'boom' })]) {
    const out = await image(rig((o) => { const p = join(o.cwd, 'a.png'); writeFileSync(p, ''); return end(p); }));
    assert.equal(out.isError, true, out.text);
    assert.match(out.text, /the image file it saved is empty \(0 bytes\)/);
  }
});

test('gemini_image: a whole image beside an empty one is answered as partial, since it may be an earlier draft', async () => {
  let draft;
  const r = rig((o) => {
    draft = join(o.cwd, 'draft.png');
    const final = join(o.cwd, 'final.png');
    writeFileSync(draft, 'PNG');
    writeFileSync(final, '');
    return said(`Draft: ${draft}\nFinal: ${final}`);
  });
  assert.equal((await image(r)).text, draft);
  assert.equal(r.feed().partial, true);
});

test('gemini_image: a control character in the image\'s name or in the run\'s words does not reach the answer raw', async () => {
  for (const end of [(p) => said(`Saved to ${p}`), () => said('')]) {
    const out = await image(rig((o) => { const p = join(o.cwd, 'a\u001b[2Jb.png'); writeFileSync(p, 'PNG'); return end(p); }));
    assert.equal(out.isError, true, out.text);
    assert.match(out.text, /control character in its path: <run directory>\/a\\x1b\[2Jb\.png/);
    assert.doesNotMatch(out.text, /\u001b/);
  }
  assert.doesNotMatch((await image(rig(() => said('no \u001b[2J\u0007image')))).text, /[\u0007\u001b]/);
});

test('gemini_image: a saved image with a space in its path is the clean answer', async () => {
  let p;
  const r = rig((o) => { p = join(o.cwd, 'a cat.png'); writeFileSync(p, 'PNG'); return said(p); });
  assert.deepEqual(await image(r), { text: p });
  assert.equal(r.feed().partial, undefined);
});

// --- 8 and 9. deep research --------------------------------------------------------------

test('gemini_deep_research: usage is the sum of every run that reported one, retries and failed gathers included', async () => {
  const r = deepRig({
    decompose: said('{}', { structured_output: { subquestions: ['alpha', 'beta'] }, ...tokens(1, 2) }),
    alpha: [said('', tokens(10, 20)), said('FINDING alpha', tokens(100, 200))],
    beta: said('', { status: 'ERROR', ...tokens(1000, 2000) }),
    synth: said('THE REPORT'),   // reported nothing: adds nothing
  });
  const out = await deep(r);
  assert.match(out.text, /1 of 2 gathers failed: beta/);
  assert.equal(r.spawns.filter((o) => stageOf(o) === 'beta').length, 2);
  const sum = { input: 2111, output: 4222 };
  assert.deepEqual(r.feed().usage, sum);
  assert.deepEqual(r.spooled().header.usage, sum);
});

test('gemini_deep_research: no stage reported a count — no usage; a side nobody reported stays unreported', async () => {
  const none = deepRig();
  await deep(none);
  assert.equal(none.feed().usage, undefined);
  const half = deepRig({ synth: said('THE REPORT', { usage: { output_tokens: 7 } }), alpha: said('A', { usage: {} }) });
  await deep(half);
  assert.deepEqual(half.feed().usage, { input: null, output: 7 });
});

test('gemini_deep_research: every gather failed — no synthesis, and the error names the count, the first reason and what it cost', async () => {
  const r = deepRig({ alpha: res({ code: 2, stderr: 'boom\nat alpha' }), beta: said('', tokens(5, 0)) });
  const out = await deep(r);
  assert.equal(out.isError, true);
  assert.equal(out.text, 'Gemini error: deep research found nothing: 2 of 2 gathers failed, so no synthesis was started — agy exited 2: boom at alpha');
  assert.equal(r.spawns.filter((o) => stageOf(o) === 'synth').length, 0);
  assert.deepEqual([r.feed().status, r.feed().usage], ['error', { input: 10, output: 0 }]);
});
