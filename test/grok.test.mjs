import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, {
  buildArgs, interpretGrok, parseStream, catalog, GROK_OUTPUT_CAP,
  RESEARCH_TOOLS, REVIEW_TOOLS, NO_TOOLS, IMAGE_GEN_TOOLS,
} from '../units/grok/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const ok = (over = {}) => ({ stdout: '', stderr: '', code: 0, killed: false, capped: false, ...over });

/**
 * NDJSON fixture builders, shaped on a live probe (grok 1.0.13, 2026-09-06):
 * one `system/init` line, `stream_event` lines (message_start,
 * content_block_start, content_block_delta with text_delta/thinking_delta,
 * content_block_stop, message_delta, message_stop), then the whole `assistant`
 * message and a final `result` line carrying the full text, stop_reason and
 * usage. Every builder emits the keys that probe showed.
 */
const sys = () => JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', model: 'grok-4.6' });
const ev = (event) => JSON.stringify({ type: 'stream_event', event, parent_tool_use_id: null, session_id: 's' });
const textDelta = (text, index = 1) => ev({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } });
const thinkingDelta = (thinking) => ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking } });
const inputJsonDelta = (partial_json, index = 2) => ev({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json } });
const blockStart = (content_block, index = 1) => ev({ type: 'content_block_start', index, content_block });
const messageDelta = (stop_reason, usage) => ev({ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage });
const assistantMsg = (content, stop_reason = 'end_turn', usage) => JSON.stringify({
  type: 'assistant',
  message: { id: 'msg_0', type: 'message', role: 'assistant', model: 'grok-4.6', content, stop_reason, usage },
  session_id: 's',
});
const resultLine = (o) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, ...o });
const stream = (...lines) => lines.join('\n') + '\n';
const USAGE = { input_tokens: 10867, output_tokens: 524, cache_read_input_tokens: 128 };

test('buildArgs: research runs stream NDJSON and carry every layer L1-L5 plus the web allow rules', () => {
  const a = buildArgs({ prompt: 'p', model: 'grok-4.6', effort: 'high', cwd: '/tmp', tools: RESEARCH_TOOLS, maxTurns: 30 });
  assert.deepEqual(a.slice(0, 5), ['-p', 'p', '--output-format', 'streaming-messages-json', '--include-partial-messages']);
  assert.equal(a[a.indexOf('--tools') + 1], 'web_search,web_fetch');
  assert.equal(a[a.indexOf('--disallowed-tools') + 1], 'search_tool,use_tool,Agent');
  assert.ok(a.includes('--no-subagents'));
  assert.equal(a[a.indexOf('--max-turns') + 1], '30');
  assert.equal(a.filter((x) => x === '--deny').length, 5);
  assert.equal(a.filter((x) => x === '--allow').length, 2);
  assert.equal(a[a.indexOf('--model') + 1], 'grok-4.6');
  assert.equal(a[a.indexOf('--reasoning-effort') + 1], 'high');
  assert.equal(a[a.indexOf('--cwd') + 1], '/tmp');
});

test('buildArgs: review runs are local-only with no allow rule; image runs stay plain with an image-only toolset', () => {
  const review = buildArgs({ prompt: 'p', tools: REVIEW_TOOLS, maxTurns: 30 });
  assert.equal(review[review.indexOf('--tools') + 1], 'read_file,grep,list_dir');
  assert.equal(review[review.indexOf('--output-format') + 1], 'streaming-messages-json');
  assert.equal(review.filter((x) => x === '--allow').length, 0);
  const img = buildArgs({ prompt: 'p', tools: IMAGE_GEN_TOOLS, maxTurns: 8 });
  assert.equal(img[img.indexOf('--output-format') + 1], 'plain');
  assert.ok(!img.includes('--include-partial-messages'));
  assert.equal(img[img.indexOf('--tools') + 1], 'image_gen');
  assert.equal(img.filter((x) => x === '--allow').length, 0);
  assert.ok(!img.includes('--always-approve'));
});

test('parseStream: text deltas assemble, thinking is ignored, the final message wins, usage and stop_reason are read', () => {
  const s = parseStream(stream(
    sys(),
    blockStart({ type: 'thinking', thinking: '' }, 0),
    thinkingDelta('the user wants a count'),
    blockStart({ type: 'text', text: '' }),
    textDelta('1\n'),
    textDelta('2\n'),
    textDelta('3'),
    messageDelta('end_turn', USAGE),
    assistantMsg([{ type: 'thinking', thinking: 'the user wants a count' }, { type: 'text', text: '1\n2\n3 (final)' }], 'end_turn', USAGE),
    resultLine({ result: '1\n2\n3 (final)', stop_reason: 'end_turn', usage: USAGE }),
  ));
  assert.equal(s.text, '1\n2\n3'); // deltas only — no thinking
  assert.equal(s.finalText, '1\n2\n3 (final)'); // authoritative full text
  assert.equal(s.stopReason, 'end_turn');
  assert.deepEqual(s.usage, { input: 10867, output: 524 });
  // The answer is the final text when it differs from the deltas.
  assert.equal(interpretGrok(ok({ stdout: stream(sys(), textDelta('drift'), resultLine({ result: 'the answer', stop_reason: 'end_turn' })) }), { jsonMode: true, timeoutS: 300 }), 'the answer');
  // No final message at all (a stream that ended after the deltas): the deltas are the answer.
  assert.equal(interpretGrok(ok({ stdout: stream(sys(), textDelta('deltas only'), messageDelta('end_turn', null)) }), { jsonMode: true, timeoutS: 300 }), 'deltas only');
});

test('parseStream: a whole assistant message assembles only its text blocks, tool_use in between and all', () => {
  const s = parseStream(stream(
    sys(),
    textDelta('let me look. '),
    inputJsonDelta('{"path":"/a/b.js"}'), // tool arguments stream as deltas too — never part of the answer
    textDelta('found it'),
    assistantMsg([
      { type: 'text', text: 'let me look.' },
      { type: 'tool_use', id: 'tu_1', name: 'read_file', input: { path: '/a/b.js' } },
      { type: 'text', text: 'found it' },
    ], 'end_turn', USAGE),
  ));
  assert.equal(s.text, 'let me look. found it'); // input_json_delta contributed nothing
  assert.equal(s.finalText, 'let me look.\nfound it');
  assert.ok(!s.finalText.includes('tool_use') && !s.finalText.includes('/a/b.js'));
  // A top-level `{"type":"message"}` line is accepted too — the whole-message
  // spelling is the one part of the shape the 2026-09-06 probe left uncertain.
  const bare = parseStream(stream(sys(), textDelta('x'), JSON.stringify({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'bare final' }], stop_reason: 'end_turn' })));
  assert.equal(bare.finalText, 'bare final');
  assert.equal(bare.stopReason, 'end_turn');
});

test('parseStream: malformed, foreign and unknown lines are skipped, never fatal', () => {
  const s = parseStream(stream(
    sys(),
    '{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_de', // truncated by the kill
    'Some banner the CLI printed',
    JSON.stringify({ type: 'from_a_future_cli', payload: 1 }),
    textDelta('kept'),
  ));
  assert.equal(s.text, 'kept');
  assert.equal(s.error, null);
});

test('interpretGrok: a hard kill mid-delta returns the assembled deltas under the partial marker', () => {
  const killed = interpretGrok(ok({
    stdout: stream(sys(), blockStart({ type: 'text', text: '' }), textDelta('1\n'), textDelta('2\n'), textDelta('3')),
    code: null,
    killed: true,
  }), { jsonMode: true, timeoutS: 900 });
  assert.equal(killed.partial, true);
  assert.match(killed.text, /^1\n2\n3/);
  assert.match(killed.text, /\[grok: hard-killed after 900s — treat the answer as partial; raise grok\.timeoutS in the fleet config\]/);
  // Usage seen before the kill still travels to the status feed.
  const withUsage = interpretGrok(ok({
    stdout: stream(sys(), textDelta('half'), messageDelta(null, USAGE)),
    code: null,
    killed: true,
  }), { jsonMode: true, timeoutS: 900 });
  assert.deepEqual(withUsage.usage, { input: 10867, output: 524 });
  assert.equal(withUsage.partial, true);
  // Nothing captured at all: the kill is still an error, not an empty success.
  assert.throws(() => interpretGrok(ok({ stdout: '', code: null, killed: true }), { jsonMode: true, timeoutS: 900 }), /grok hard-killed after 900s/);
  assert.throws(() => interpretGrok(ok({ stdout: stream(sys()), code: null, killed: true }), { jsonMode: true, timeoutS: 900 }), /grok hard-killed after 900s/);
  const fromPlain = interpretGrok(ok({ stdout: ' half an answer \n', code: null, killed: true }), { jsonMode: false, timeoutS: 900 });
  assert.equal(fromPlain.partial, true);
  assert.match(fromPlain.text, /^half an answer/);
});

test('interpretGrok: a run the CLIENT cancelled says so — neither timeoutS nor outputCap is the fix', () => {
  const opts = { jsonMode: true, timeoutS: 300, outputCap: 2000 };
  // core/spawn.mjs flags the same SIGKILL `cancelled` when it answered an
  // abort rather than the hard-kill timer: the salvage is unchanged, but
  // "raise grok.timeoutS" would send the operator after a bound that held.
  const salvaged = interpretGrok(ok({
    stdout: stream(sys(), textDelta('what it got to')),
    code: null,
    killed: true,
    cancelled: true,
  }), opts);
  assert.match(salvaged.text, /^what it got to/);
  assert.match(salvaged.text, /\[grok: cancelled by the client — treat the answer as partial\]/);
  assert.doesNotMatch(salvaged.text, /hard-killed/);
  assert.equal(salvaged.partial, true);
  // Nothing salvaged, and the cap does not get the blame either.
  assert.throws(
    () => interpretGrok(ok({ stdout: '', code: null, killed: true, cancelled: true, capped: true }), opts),
    /^Error: grok cancelled by the client$/,
  );
  // …but a run the CLI had already reported an error for was not merely
  // stopped early, and the operator who stopped it is the one person who
  // cannot tell the two apart from the outside. The cancel still decides the
  // outcome; it no longer swallows the reason.
  assert.throws(
    () => interpretGrok(ok({
      stdout: stream(sys(), JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['auth expired'] })),
      code: null,
      killed: true,
      cancelled: true,
    }), opts),
    /^Error: grok cancelled by the client — Grok had reported: auth expired$/,
  );
  // On a salvaged answer the same tail rides the marker rather than an error.
  const withError = interpretGrok(ok({
    stdout: stream(sys(), textDelta('what it got to'), JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, result: null })),
    code: null,
    killed: true,
    cancelled: true,
  }), opts);
  assert.match(withError.text, /^what it got to/);
  assert.match(withError.text, /\[grok: cancelled by the client — Grok had reported: error_max_turns\]/);
  assert.doesNotMatch(withError.text, /treat the answer as partial\]/);
  assert.equal(withError.partial, true);
  // A hard kill that is NOT a cancel keeps its own 0.3.4 wording, unchanged.
  assert.throws(
    () => interpretGrok(ok({
      stdout: stream(sys(), JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['auth expired'] })),
      code: null,
      killed: true,
    }), opts),
    /^Error: grok hard-killed after 300s; the CLI had reported: auth expired$/,
  );
});

test('interpretGrok: usage is reported, an early stop is annotated, a clean end_turn in any spelling is not', () => {
  const clean = interpretGrok(ok({ stdout: stream(sys(), textDelta('hi'), resultLine({ result: 'hi', stop_reason: 'end_turn', usage: USAGE })) }), { jsonMode: true, timeoutS: 300 });
  assert.equal(clean.text, 'hi');
  assert.deepEqual(clean.usage, { input: 10867, output: 524 });
  // stopReason spelling changed across CLI generations — compared case/underscore-insensitively.
  assert.equal(interpretGrok(ok({ stdout: stream(sys(), textDelta('hi'), resultLine({ result: 'hi', stop_reason: 'EndTurn' })) }), { jsonMode: true, timeoutS: 300 }), 'hi');
  const early = interpretGrok(ok({ stdout: stream(sys(), textDelta('partial'), resultLine({ result: 'partial', stop_reason: 'max_tokens', usage: USAGE })) }), { jsonMode: true, timeoutS: 300 });
  assert.match(early.text, /^partial/);
  assert.match(early.text, /\[grok: run ended early — stopReason=max_tokens\]/);
  assert.deepEqual(early.usage, { input: 10867, output: 524 });
  // A cancelled run with no text at all explains what cancelled it.
  assert.throws(
    () => interpretGrok(ok({ stdout: stream(sys(), messageDelta('cancelled', null), resultLine({ result: '', stop_reason: 'cancelled' })) }), { jsonMode: true, timeoutS: 300 }),
    /needed interactive approval/,
  );
});

test('interpretGrok: CLI-level failures are errors, not answers, in both the result and the legacy shape', () => {
  // v1.0.13: a failure arrives as the final result line with is_error + errors[].
  assert.throws(
    () => interpretGrok(ok({
      stdout: stream(sys(), JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['Couldn\'t set model \'nope\': unknown model id'], usage: { input_tokens: 0, output_tokens: 0 } })),
      code: 1,
      stderr: 'Error: unknown model id',
    }), { jsonMode: true, timeoutS: 300 }),
    /grok CLI error: Couldn't set model 'nope': unknown model id/,
  );
  // Older CLI generations printed a bare error object instead.
  assert.throws(
    () => interpretGrok(ok({ stdout: JSON.stringify({ type: 'error', message: 'unknown model' }) }), { jsonMode: true, timeoutS: 300 }),
    /grok CLI error: unknown model/,
  );
});

test('interpretGrok: a failed result that still carries text is an early stop, not a thrown-away run', () => {
  // grok 1.0.13 ends a maxTurns-capped run with is_error + subtype
  // error_max_turns and the PAID partial answer in `result` — no errors[].
  const capped = interpretGrok(ok({
    stdout: stream(
      sys(),
      textDelta('half the review'),
      JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, result: 'half the review, tidied', stop_reason: null, usage: USAGE }),
    ),
    code: 1,
  }), { jsonMode: true, timeoutS: 300 });
  assert.match(capped.text, /^half the review, tidied/);
  assert.match(capped.text, /\[grok: run ended early — stopReason=error_max_turns\]/);
  assert.match(capped.text, /CLI exited 1/);
  assert.deepEqual(capped.usage, { input: 10867, output: 524 });
  // Deltas alone are enough — a failed result with no `result` text still keeps them.
  const fromDeltas = interpretGrok(ok({
    stdout: stream(sys(), textDelta('what it got to'), JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, result: null })),
  }), { jsonMode: true, timeoutS: 300 });
  assert.match(fromDeltas.text, /^what it got to/);
  assert.match(fromDeltas.text, /\[grok: run ended early — stopReason=error_max_turns\]/);
  // Nothing assembled: the failure is still an error, with the errors[] message.
  assert.throws(
    () => interpretGrok(ok({ stdout: stream(sys(), JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['auth expired'] })), code: 1 }), { jsonMode: true, timeoutS: 300 }),
    /grok CLI error: auth expired/,
  );
});

test('parseStream: usage fields merge — a later line reporting only one count never erases the other', () => {
  const s = parseStream(stream(
    sys(),
    ev({ type: 'message_start', message: { id: 'msg_0', content: [], usage: { input_tokens: 500, output_tokens: 0 } } }),
    textDelta('answer'),
    messageDelta('end_turn', { output_tokens: 9 }), // no input_tokens on this line
  ));
  assert.deepEqual(s.usage, { input: 500, output: 9 });
});

test('parseStream: a successful result closes the run at end_turn even when its stop_reason is null', () => {
  // After a tool-use turn the whole message says stop_reason "tool_use"; the
  // success result line that follows means the run finished, so a complete
  // answer must not be stamped with an early-stop marker.
  const s = parseStream(stream(
    sys(),
    textDelta('looked it up. the answer'),
    assistantMsg([{ type: 'text', text: 'looked it up.' }, { type: 'tool_use', id: 't', name: 'read_file', input: {} }], 'tool_use', USAGE),
    resultLine({ result: 'looked it up. the answer', stop_reason: null, usage: USAGE }),
  ));
  assert.equal(s.stopReason, 'end_turn');
  const r = interpretGrok(ok({ stdout: stream(sys(), textDelta('done'), resultLine({ result: 'done', stop_reason: null, usage: USAGE })) }), { jsonMode: true, timeoutS: 300 });
  assert.equal(r.text, 'done'); // no marker
});

test('interpretGrok: plain mode returns raw text; an unrecognized stream fails open; empty exits are loud', () => {
  assert.equal(interpretGrok(ok({ stdout: ' /a/b.jpg \n' }), { jsonMode: false, timeoutS: 300 }), '/a/b.jpg');
  assert.equal(interpretGrok(ok({ stdout: '{not json' }), { jsonMode: true, timeoutS: 300 }), '{not json');
  assert.throws(() => interpretGrok(ok({ code: 1, stderr: 'bad' }), { jsonMode: true, timeoutS: 300 }), /grok exited 1: bad/);
});

test('interpretGrok: a non-zero exit WITH text keeps the text under a partial marker, in both modes', () => {
  const plain = interpretGrok(ok({ stdout: 'half an answer', code: 1, stderr: 'wobble' }), { jsonMode: false, timeoutS: 300 });
  assert.match(plain.text, /^half an answer/);
  assert.match(plain.text, /\[grok: CLI exited 1 — treat the answer as partial\]/);
  const streamed = interpretGrok(ok({ stdout: stream(sys(), textDelta('hi'), resultLine({ result: 'hi', stop_reason: 'end_turn', usage: USAGE })), code: 2 }), { jsonMode: true, timeoutS: 300 });
  assert.match(streamed.text, /^hi/);
  assert.match(streamed.text, /CLI exited 2/);
  assert.deepEqual(streamed.usage, { input: 10867, output: 524 });
  // An early stop AND a non-zero exit: both markers, answer still returned.
  const both = interpretGrok(ok({ stdout: stream(sys(), textDelta('partial'), messageDelta('cancelled', null)), code: 1 }), { jsonMode: true, timeoutS: 300 });
  assert.match(both.text, /run ended early — stopReason=cancelled/);
  assert.match(both.text, /CLI exited 1/);
  // Unparseable output on a failed exit still fails open — with the marker.
  assert.match(answerText(ok({ stdout: '{not json', code: 1 })), /CLI exited 1/);
});

test('interpretGrok: a front-truncated stream is a marked partial answer, or a loud error — never a fragment', () => {
  const opts = { jsonMode: true, timeoutS: 300, outputCap: 2000 };
  const MARKER = /\[grok: output capped at 2000 chars — the beginning of the stream was dropped; treat the answer as partial\]/;
  // Whole lines survived in the tail: the answer is there, its beginning is not.
  const marked = interpretGrok(ok({
    stdout: stream(textDelta('the tail of the answer'), resultLine({ result: 'the tail of the answer', stop_reason: 'end_turn', usage: USAGE })),
    capped: true,
  }), opts);
  assert.match(marked.text, /^the tail of the answer/);
  assert.match(marked.text, MARKER);
  assert.equal(marked.partial, true);
  assert.deepEqual(marked.usage, { input: 10867, output: 524 });
  // The whole answer rode ONE huge `result` line and the cap cut it open: not a
  // single line parses, and the JSON fragment that survived must never be
  // handed back as the answer the way an unrecognized format legitimately is.
  assert.throws(
    () => interpretGrok(ok({ stdout: '_reason":"end_turn","usage":{"input_tokens":10}}\n', capped: true }), opts),
    /^Error: grok output exceeded the 2000 char cap and the final result line was lost — raise grok\.outputCap or narrow the task$/,
  );
  // Plain mode has no lines to parse and never claims to: its text is text,
  // front-truncated, so it comes back marked rather than thrown away. An image
  // run's path is the LAST token of the output, which the cap keeps.
  const plain = interpretGrok(ok({ stdout: '/tmp/img.jpg', capped: true }), { jsonMode: false, timeoutS: 300, outputCap: 2000 });
  assert.match(plain.text, /^\/tmp\/img\.jpg/);
  assert.match(plain.text, MARKER);
  assert.equal(plain.partial, true);
  // A run that was killed AND capped says both things, once each: the salvage is
  // answered first, and the cap note rides along with it.
  const both = interpretGrok(ok({ stdout: stream(sys(), textDelta('what it got to')), capped: true, code: null, killed: true }), opts);
  assert.match(both.text, /hard-killed after 300s/);
  assert.match(both.text, MARKER);
  assert.equal(both.partial, true);
  // Killed, capped, and nothing captured at all: no answer to salvage, and the
  // error names both bounds rather than sending the operator at one of them.
  assert.throws(
    () => interpretGrok(ok({ stdout: '', capped: true, code: null, killed: true }), opts),
    /^Error: grok hard-killed after 300s and output exceeded the 2000 char cap — raise grok\.timeoutS or grok\.outputCap in the fleet config$/,
  );
  // Killed and capped with a JSON FRAGMENT in the tail: the salvage is answered
  // first everywhere else, but here there is nothing to salvage — not one line
  // parsed, so the "text" is the middle of a `result` line, and handing that
  // back under the partial marker would dress a fragment up as an answer.
  assert.throws(
    () => interpretGrok(ok({ stdout: '_reason":"end_turn","usage":{"input_tokens":10}}\n', capped: true, code: null, killed: true }), opts),
    /^Error: grok hard-killed after 300s and output exceeded the 2000 char cap — raise grok\.timeoutS or grok\.outputCap in the fleet config$/,
  );
  // Plain mode parses nothing BY DESIGN, so its capped kill is not that case:
  // the text is text, front-truncated, and it is still salvaged and marked.
  const plainKill = interpretGrok(ok({ stdout: '/tmp/img.jpg', capped: true, code: null, killed: true }), { jsonMode: false, timeoutS: 300, outputCap: 2000 });
  assert.match(plainKill.text, /^\/tmp\/img\.jpg/);
  assert.match(plainKill.text, /hard-killed after 300s/);
  assert.equal(plainKill.partial, true);
  // …and an uncapped kill with nothing captured keeps naming only timeoutS.
  assert.throws(
    () => interpretGrok(ok({ stdout: '', code: null, killed: true }), opts),
    /^Error: grok hard-killed after 300s \(raise grok\.timeoutS in the fleet config\)$/,
  );
  // A kill on a run the CLI had already reported an error for: the error is
  // WHY there is no answer, and dropping it left the operator with a bare
  // timeout to chase — an expired login reads nothing like a slow review.
  assert.throws(
    () => interpretGrok(ok({
      stdout: stream(sys(), JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['auth expired'] })),
      code: null,
      killed: true,
    }), opts),
    /^Error: grok hard-killed after 300s; the CLI had reported: auth expired$/,
  );
  // …and the same run capped as well says all three things: both bounds, and
  // the reason the CLI itself gave, which neither bound explains.
  assert.throws(
    () => interpretGrok(ok({
      stdout: stream(sys(), JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['auth expired'] })),
      capped: true,
      code: null,
      killed: true,
    }), opts),
    /^Error: grok hard-killed after 300s and output exceeded the 2000 char cap; the CLI had reported: auth expired — raise grok\.timeoutS or grok\.outputCap in the fleet config$/,
  );
  // So does an early stop.
  const early = interpretGrok(ok({ stdout: stream(sys(), textDelta('some'), resultLine({ result: 'some', stop_reason: 'max_tokens' })), capped: true }), opts);
  assert.match(early.text, /run ended early — stopReason=max_tokens/);
  assert.match(early.text, MARKER);
  assert.equal(early.partial, true);
  // Nothing dropped: no marker, no flag, and the bare-string shape is kept.
  assert.equal(
    interpretGrok(ok({ stdout: stream(sys(), textDelta('all of it'), resultLine({ result: 'all of it', stop_reason: 'end_turn' })) }), opts),
    'all of it',
  );
});

test('runtime with a fake grok: `outputCap` bounds the real spawn, and a capped-out run is not retried', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-cap-'));
  const runs = join(dir, 'runs');
  const fake = join(dir, 'fake-grok.mjs');
  // One `result` line far longer than the cap: the tail keeps a fragment of it
  // and nothing parses — the shape a real answer past the cap arrives in.
  writeFileSync(fake, [
    'import { appendFileSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(runs)}, "x");`,
    'process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "a".repeat(400) }) + "\\n");',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { outputCap: 100 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env },
  );
  const r = await rt.callTool('grok_research', { prompt: 'q' });
  assert.equal(r.isError, true);
  assert.match(r.text, /exceeded the 100 char cap and the final result line was lost/);
  // The bounded retry exists for an empty run; a second full run here would be
  // paid for and would hit the same cap.
  assert.equal(readFileSync(runs, 'utf8').length, 1, 'the run was not retried');
});

test('unit contract: five tools, efforts from the catalog, workspace-write declared unsupported', () => {
  assert.deepEqual(unit.tools.map((t) => t.name), ['grok_research', 'grok_code_review', 'grok_image', 'grok_image_edit', 'grok_models']);
  assert.deepEqual(unit.supportedModes, { 'read-only': true, 'workspace-write': null });
  assert.ok(catalog.effortEnum().includes('high'));
  // What the caller is told: the effort as the catalog has it, and what a research prompt's `@` becomes.
  const research = unit.tools.find((t) => t.name === 'grok_research');
  assert.match(research.inputSchema.properties.effort.description, /medium=everyday analysis/);
  assert.match(research.description, /`@` .*reaches the model as `＠`/);
  assert.deepEqual(unit.riskEnv, [
    'XAI_API_KEY', 'GROK_CODE_XAI_API_KEY', 'GROK_WEB_FETCH_ALLOW_LOCAL', 'GROK_MEMORY', 'GROK_FOLDER_TRUST',
    'GROK_AUTH_PROVIDER_COMMAND', 'GROK_WEB_FETCH_PROXY', 'GROK_TRACE_UPLOAD_URL',
    'GROK_TRACE_UPLOAD_BUCKET', 'GROK_TRACE_UPLOAD_ENDPOINT_URL', 'GROK_TRACE_UPLOAD_CREDENTIALS_FILE',
    'GROK_CLAUDE_HOOKS_ENABLED', 'GROK_CURSOR_HOOKS_ENABLED',
  ]);
  assert.equal(unit.extraSchema.imageMaxTurns.default, 8);
  // Thinking deltas ride the same stream as the answer, so Grok's tail cap is
  // twenty-five times the fleet default — a long review must not lose its
  // result line (0.3.4 release review: an 869 s grok_code_review reached the
  // old 2 000 000). THE number lives in one place; this is the pin on it, and
  // every other test derives its expectations from the constant.
  assert.equal(GROK_OUTPUT_CAP, 10000000);
  assert.equal(unit.builtin.outputCap, GROK_OUTPUT_CAP);
});

test('runtime with a fake grok: the streamed answer is assembled, usage reaches the status feed, image edit validates its source', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-'));
  const fake = join(dir, 'fake-grok.mjs');
  // The fake speaks the two output formats the adapter asks for: streaming
  // NDJSON for research/review, plain stdout for the image tools.
  writeFileSync(fake, [
    'const argv = process.argv.slice(2);',
    'const text = "ARGS " + argv.join(" ") + " WEBFETCH=" + process.env.GROK_WEB_FETCH;',
    // A prompt asking for it gets a run that reports only output tokens — the
    // shape the "tokens in=? out=N" log line exists for.
    'const usage = argv.join(" ").includes("OUTPUT_ONLY") ? { output_tokens: 7 } : { input_tokens: 11, output_tokens: 7 };',
    'if (argv.includes("streaming-messages-json")) {',
    '  const ev = (event) => JSON.stringify({ type: "stream_event", event });',
    '  process.stdout.write([',
    '    JSON.stringify({ type: "system", subtype: "init", session_id: "s" }),',
    '    ...text.split(" ").map((w, i) => ev({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: i ? " " + w : w } })),',
    '    ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage }),',
    '    JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text, stop_reason: "end_turn", usage }),',
    '  ].join("\\n") + "\\n");',
    '} else process.stdout.write(text);',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { mode: 'workspace-write', webSearch: false, maxTurns: 12 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, OMELETTE_ALLOW_WRITE: 'grok', GROK_BIN: process.execPath };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env },
  );
  assert.equal(rt.cfgFor().values.mode, 'read-only'); // refused: unsupported by the unit
  const r = await rt.callTool('grok_research', { prompt: 'q' });
  // webSearch:false → research refuses before any spawn: the CLI has no
  // empty-allowlist form (`--tools ''` is read as no allowlist at all), and a
  // read tool is never passed to fill the flag.
  assert.match(r.text, /^Error: grok_research is web-only/);
  assert.equal(r.isError, true);
  // Review under the same config keeps its local tools and gains no web ones;
  // it is the spawned run the rest of this test reads.
  const rv = await rt.callTool('grok_code_review', { prompt: 'q' });
  assert.match(rv.text, /--tools read_file,grep,list_dir --/);
  assert.doesNotMatch(rv.text, /--allow|web_search|web_fetch/);
  assert.match(rv.text, /^ARGS /); // the deltas / result line assembled back into one answer
  assert.match(rv.text, /--output-format streaming-messages-json --include-partial-messages/);
  assert.match(rv.text, /--max-turns 12/);
  assert.match(rv.text, /WEBFETCH=undefined/);
  const snapshot = JSON.parse(readFileSync(join(dir, `status-grok-${process.pid}.json`), 'utf8'));
  assert.deepEqual(snapshot.lastEvent.usage, { input: 11, output: 7 }); // Grok reported no usage before 0.3.1
  // A count the run never reported reads as "?" in the log, never "null".
  const stderrWrite = process.stderr.write.bind(process.stderr);
  let logged = '';
  process.stderr.write = (chunk, ...rest) => { logged += chunk; return stderrWrite(chunk, ...rest); };
  try { await rt.callTool('grok_code_review', { prompt: 'OUTPUT_ONLY' }); } finally { process.stderr.write = stderrWrite; }
  assert.match(logged, /grok done · tokens in=\? out=7/);
  const bad = await rt.callTool('grok_image_edit', { prompt: 'x', imagePath: 'nope.jpg' });
  assert.match(bad.text, /must be an absolute path/);
  assert.equal(bad.isError, true); // a refusal must never be reported to MCP as a success
  const gone = await rt.callTool('grok_image_edit', { prompt: 'x', imagePath: join(dir, 'missing.jpg') });
  assert.match(gone.text, /not an existing file/);
  assert.equal(gone.isError, true);
  const noPrompt = await rt.callTool('grok_research', { prompt: '' });
  assert.equal(noPrompt.isError, true);
});

/** interpretGrok returns a bare string when nothing travels with the text, and `{ text, … }` when something does. */
const answerText = (res, opts = { jsonMode: true, timeoutS: 300 }) => {
  const a = interpretGrok(res, opts);
  return typeof a === 'string' ? a : a.text;
};

test('parseStream: a token count of 0 is a count — the merge keeps it instead of reading it as "absent"', () => {
  // A cache-served or tool-only turn really does report output_tokens 0, and
  // `a || b` turns that number into "no count reported" (a `?` in the log line).
  const zeroOut = parseStream(stream(sys(), textDelta('x'), resultLine({ result: 'x', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 0 } })));
  assert.deepEqual(zeroOut.usage, { input: 10, output: 0 });
  const zeroIn = parseStream(stream(sys(), textDelta('x'), resultLine({ result: 'x', stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 7 } })));
  assert.deepEqual(zeroIn.usage, { input: 0, output: 7 });
  // …and a later 0 does not hand an earlier line's count back in its place.
  const merged = parseStream(stream(
    sys(),
    ev({ type: 'message_start', message: { usage: { input_tokens: 512, output_tokens: 0 } } }),
    textDelta('x'),
    messageDelta('end_turn', { output_tokens: 0 }),
  ));
  assert.deepEqual(merged.usage, { input: 512, output: 0 });
  // The MERGE itself is unchanged: a line that reports only one side keeps the other.
  const kept = parseStream(stream(
    sys(),
    ev({ type: 'message_start', message: { usage: { input_tokens: 512, output_tokens: 0 } } }),
    messageDelta('end_turn', { output_tokens: 40 }),
  ));
  assert.deepEqual(kept.usage, { input: 512, output: 40 });
  // message_start's all-zero placeholder is still not a report of anything.
  const placeholder = parseStream(stream(sys(), ev({ type: 'message_start', message: { usage: { input_tokens: 0, output_tokens: 0 } } }), textDelta('x')));
  assert.equal(placeholder.usage, null);
});

test('parseStream: a SUCCESSFUL result line that stops on "tool_use" is a finished answer, not an early stop', () => {
  // The last turn of a completed run can carry the tool call's own stop_reason.
  // Stamping "ended early" on that turns every clean answer into a suspect one.
  const s = parseStream(stream(sys(), textDelta('done'), resultLine({ result: 'done', stop_reason: 'tool_use', usage: USAGE })));
  assert.equal(s.stopReason, 'end_turn');
  assert.equal(answerText(ok({ stdout: stream(sys(), textDelta('done'), resultLine({ result: 'done', stop_reason: 'tool_use' })) })), 'done');
  // The stop_reasons that DO mean "cut short" still say so, in their own
  // spelling — `cancelled` among them: a headless run that reached a tool call
  // needing approval ends at exit 0 with empty final text, and reading that as
  // a clean end_turn is the very thing the streaming output exists to prevent.
  for (const stop of ['max_tokens', 'max_turns', 'length', 'cancelled']) {
    const early = parseStream(stream(sys(), textDelta('half'), resultLine({ result: 'half', stop_reason: stop })));
    assert.equal(early.stopReason, stop, stop);
    const marked = answerText(ok({ stdout: stream(sys(), textDelta('half'), resultLine({ result: 'half', stop_reason: stop })) }));
    assert.match(marked, new RegExp(`\\[grok: run ended early — stopReason=${stop}\\]`));
  }
});

test('parseStream: an error line whose `message` is not a string still yields TEXT, never "[object Object]"', () => {
  const obj = parseStream(stream(sys(), JSON.stringify({ type: 'error', message: { code: 'rate_limit', detail: 'slow down' } })));
  assert.equal(typeof obj.error, 'string');
  assert.doesNotMatch(obj.error, /\[object Object\]/);
  assert.match(obj.error, /rate_limit/);
  assert.throws(
    () => interpretGrok(ok({ stdout: stream(sys(), JSON.stringify({ type: 'error', message: { code: 'rate_limit' } })) }), { jsonMode: true, timeoutS: 300 }),
    /grok CLI error: .*rate_limit/,
  );
  // A string message is passed through, and one that is neither still says something.
  assert.equal(parseStream(stream(sys(), JSON.stringify({ type: 'error', message: 'plain words' }))).error, 'plain words');
  for (const message of [null, 42, ['a', 'b']]) {
    const e = parseStream(stream(sys(), JSON.stringify({ type: 'error', message }))).error;
    assert.equal(typeof e, 'string', JSON.stringify(message));
    assert.ok(e.length > 0 && !e.includes('[object Object]'), e);
  }
});

test('grok_research: an absolute `cwd` is passed as --cwd and is where the run happens; a bad one is refused before any spawn', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-cwd-'));
  const where = mkdtempSync(join(tmpdir(), 'omelette-grok-where-'));
  const fake = join(dir, 'fake-grok-cwd.mjs');
  // Streaming NDJSON, like every research run: the "answer" is the directory
  // the CLI ran in, followed by the argv it was handed.
  writeFileSync(fake, [
    'const argv = process.argv.slice(2);',
    'const text = "CWD " + process.cwd() + " ARGS " + argv.join(" ");',
    'process.stdout.write([',
    '  JSON.stringify({ type: "system", subtype: "init", session_id: "s" }),',
    '  JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text, stop_reason: "end_turn" }),',
    '].join("\\n") + "\\n");',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env },
  );
  // macOS resolves /var → /private/var for a child's own cwd, so the run's
  // report of where it stood is compared against the resolved path.
  const there = await rt.callTool('grok_research', { prompt: 'q', cwd: where });
  assert.ok(there.text.startsWith(`CWD ${realpathSync(where)} `), there.text);
  assert.ok(there.text.includes(`--cwd ${where}`), there.text);
  // Omitted (1.4.0 round E): a fresh empty temp dir, passed as --cwd — never
  // the server's own cwd.
  const here = await rt.callTool('grok_research', { prompt: 'q' });
  assert.ok(!here.text.startsWith(`CWD ${realpathSync(process.cwd())} `), here.text);
  assert.match(here.text, /--cwd \S*omelette-grok-research-/);
  // The review tool's validation, word for word, and before any spawn.
  const rel = await rt.callTool('grok_research', { prompt: 'q', cwd: 'relative/path' });
  assert.equal(rel.isError, true);
  assert.match(rel.text, /"cwd" must be an absolute path \(got "relative\/path"\)/);
  const missing = await rt.callTool('grok_research', { prompt: 'q', cwd: join(dir, 'no-such-dir') });
  assert.equal(missing.isError, true);
  assert.match(missing.text, /"cwd" is not an existing directory/);
  const notDir = await rt.callTool('grok_research', { prompt: 'q', cwd: fake });
  assert.equal(notDir.isError, true);
  assert.match(notDir.text, /"cwd" is not an existing directory/);
  // …and the spooled record names the directory the run happened in.
  const spool = join(dir, 'results', 'grok');
  const bodies = readdirSync(spool).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(spool, f), 'utf8'));
  assert.ok(bodies.some((b) => b.includes(`\ncwd: ${where}\n`)), bodies.join('\n---\n'));
});

test('runtime with a fake grok: a cancel does not swallow the error Grok had already reported', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-cancel-'));
  const fake = join(dir, 'fake-grok-cancel.mjs');
  const reported = join(dir, 'reported');
  // The CLI reports its own failure and then hangs: the client's cancel is
  // what ends the run, and the reason it was doomed anyway has to survive it.
  // The cancel comes when the error is OBSERVED, never after a delay: the fake
  // writes `reported` from the write's callback, once both lines are in the
  // pipe, and the test aborts on seeing that file.
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    'process.stdout.write(JSON.stringify({ type: "system", subtype: "init", session_id: "s" }) + "\\n");',
    'process.stdout.write(JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["auth expired"] }) + "\\n",',
    `  () => writeFileSync(${JSON.stringify(reported)}, ""));`,
    'setTimeout(() => {}, 30000);',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { cancel: 'kill', timeoutS: 60 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env },
  );
  const c = new AbortController();
  const watch = setInterval(() => { if (existsSync(reported)) { clearInterval(watch); c.abort(); } }, 10);
  let r;
  try {
    r = await rt.callTool('grok_research', { prompt: 'q' }, { id: 1, signal: c.signal });
  } finally {
    clearInterval(watch);
  }
  assert.equal(r.isError, true);
  assert.match(r.text, /grok cancelled by the client — Grok had reported: auth expired/);
  // The cancel still decides the outcome: `cancelled`, not `error`.
  const snap = JSON.parse(readFileSync(join(dir, `status-grok-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'cancelled');
  // And it is still deterministic: an auth failure is not retried.
  assert.doesNotMatch(r.text, /hard-killed/);
});

/** A runtime whose "grok" is `node <fake>`, with `dir` as its own fleet home. */
function wrapGrok(dir, fake, units = {}) {
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: units } }));
  const env = { ...process.env, OMELETTE_HOME: dir, GROK_BIN: process.execPath };
  return createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env },
  );
}

test('grok_image: a capped run whose artifact is on disk answers with the BARE path, and the feed says partial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-img-cap-'));
  const saved = join(dir, 'generated.jpg');
  const fake = join(dir, 'fake-grok-img.mjs');
  // Image runs are plain stdout by design: narration far past the cap, then
  // the path. A tail cap keeps the end, which is where the path is. The RUN
  // writes the file — an image older than the run is not this run's artifact.
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    `writeFileSync(${JSON.stringify(saved)}, "JPEG");`,
    `process.stdout.write("n".repeat(2000) + "\\nSaved to " + ${JSON.stringify(saved)});`,
  ].join('\n'));
  const rt = wrapGrok(dir, fake, { outputCap: 300, timeoutS: 30 });
  const r = await rt.callTool('grok_image', { prompt: 'a cat' });
  assert.equal(r.isError, undefined, r.text);
  // THE CONTRACT: the path, alone. No cap marker, no prose — the caller stats
  // what comes back, and a marker would make it something else.
  assert.equal(r.text, saved);
  const snap = JSON.parse(readFileSync(join(dir, `status-grok-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok');   // there IS an artifact
  assert.equal(snap.lastEvent.partial, true);  // …from a run that did not finish
  const spool = join(dir, 'results', 'grok');
  const body = readFileSync(join(spool, readdirSync(spool).find((f) => f.endsWith('.md'))), 'utf8');
  assert.match(body, /\npartial: true\n/);
  assert.ok(body.trim().endsWith(saved), body);   // the spooled answer is the path too
});

test('grok_image: an artifact from a run that exited non-zero is flagged partial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-img-exit-'));
  const saved = join(dir, 'generated.jpg');
  const fake = join(dir, 'fake-grok-img-exit.mjs');
  // Saved, named, and the CLI then exits 1: neither the cap nor the kill fired,
  // so only the exit code says the run did not finish — and an artifact from an
  // unfinished run is a partial answer.
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    `writeFileSync(${JSON.stringify(saved)}, "JPEG");`,
    `process.stdout.write("Saved to " + ${JSON.stringify(saved)});`,
    'process.exit(1);',
  ].join('\n'));
  const rt = wrapGrok(dir, fake, { timeoutS: 30 });
  const r = await rt.callTool('grok_image', { prompt: 'a cat' });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, saved);   // the bare path, with no "CLI exited 1" marker
  const snap = JSON.parse(readFileSync(join(dir, `status-grok-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.partial, true);
});

test('grok_image: a capped run with no file on disk is an error naming grok.outputCap', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-img-nofile-'));
  const fake = join(dir, 'fake-grok-img2.mjs');
  // Confident prose about a file that was never written: not an artifact, and
  // the cap is what an operator can actually act on.
  writeFileSync(fake, `process.stdout.write("n".repeat(2000) + "\\nSaved to " + ${JSON.stringify(join(dir, 'imagined.jpg'))});`);
  const rt = wrapGrok(dir, fake, { outputCap: 300, timeoutS: 30 });
  const r = await rt.callTool('grok_image', { prompt: 'a cat' });
  assert.equal(r.isError, true);
  assert.match(r.text, /image run finished without a saved image path on disk \(the run's output exceeded the 300 char cap — raise grok\.outputCap or narrow the task\)/);
  // The raw tail is still there to read.
  assert.match(r.text, /Raw output: /);
});

test('grok_image_edit: a hard-killed run whose new file is already on disk answers with the bare path', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-img-kill-'));
  const source = join(dir, 'source.jpg');
  const saved = join(dir, 'edited.jpg');
  writeFileSync(source, 'JPEG');
  const fake = join(dir, 'fake-grok-edit.mjs');
  // The CLI saves the NEW file, prints its path and then hangs: the hard kill
  // at timeoutS is what ends it, and the salvage keeps the text the path is in.
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    `writeFileSync(${JSON.stringify(saved)}, "JPEG");`,
    `process.stdout.write("Saved to " + ${JSON.stringify(saved)});`,
    'setTimeout(() => {}, 30000);',
  ].join('\n'));
  const rt = wrapGrok(dir, fake, { timeoutS: 1 });
  const r = await rt.callTool('grok_image_edit', { prompt: 'make it blue', imagePath: source });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, saved);                 // never the source, never a kill marker
  const snap = JSON.parse(readFileSync(join(dir, `status-grok-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok');
  assert.equal(snap.lastEvent.partial, true);
});
