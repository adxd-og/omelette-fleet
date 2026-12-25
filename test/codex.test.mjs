import { test } from 'node:test';
import assert from 'node:assert/strict';
import unit, { buildArgs, extractResult, catalog, CODEX_OUTPUT_CAP } from '../units/codex/adapter.mjs';
import { ALLOWLIST, CODEX_MODELS, DEFAULT_MODEL } from '../units/codex/models.js';
import { createUnitRuntime } from '../core/unit.mjs';
import { parseResult } from '../core/results.mjs';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Event shapes captured live from codex-cli 0.146.0 (2026-09-02).
const OK_RUN = [
  '{"type":"thread.started","thread_id":"t1"}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"I’ll check the release page."}}',
  '{"type":"item.started","item":{"id":"e1","type":"web_search","query":"","action":{"type":"other"}}}',
  '{"type":"item.completed","item":{"id":"e1","type":"web_search","query":"node current","action":{"type":"search","query":"node current"}}}',
  '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"v26.8.1"}}',
  '{"type":"turn.completed","usage":{"input_tokens":60835,"cached_input_tokens":45312,"cache_write_input_tokens":0,"output_tokens":236,"reasoning_output_tokens":103}}',
].join('\n') + '\n';

const FAILED_RUN = [
  '{"type":"thread.started","thread_id":"t2"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Model metadata for `no-such` not found."}}',
  '{"type":"turn.started"}',
  '{"type":"error","message":"{\\"type\\":\\"error\\",\\"status\\":400,\\"error\\":{\\"type\\":\\"invalid_request_error\\",\\"message\\":\\"The \'no-such\' model is not supported when using Codex with a ChatGPT account.\\"}}"}',
  '{"type":"turn.failed","error":{"message":"{\\"type\\":\\"error\\",\\"status\\":400,\\"error\\":{\\"type\\":\\"invalid_request_error\\",\\"message\\":\\"The \'no-such\' model is not supported when using Codex with a ChatGPT account.\\"}}"}}',
].join('\n') + '\n';

test('argv: isolation flags, read-only sandbox, json, web search toggle, effort as TOML string, prompt on stdin', () => {
  const a = buildArgs({ model: 'gpt-5.6-terra', effort: 'high', cwd: '/tmp/x', mode: 'read-only', webSearch: true });
  assert.deepEqual(a, [
    'exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ignore-rules',
    '-s', 'read-only', '-c', 'notify=[]',
    '-c', 'tools.web_search=true', '-C', '/tmp/x', '-m', 'gpt-5.6-terra', '-c', 'model_reasoning_effort="high"', '-',
  ]);
  const b = buildArgs({ mode: 'workspace-write', webSearch: false });
  assert.ok(b.includes('workspace-write'));
  assert.ok(b.includes('tools.web_search=false') && b.includes('web_search="disabled"'));
  assert.ok(!b.includes('-m'));
  assert.ok(!b.some((x) => /dangerously/.test(x)));
  // The operator's ~/.codex/config.toml (MCP servers, plugins, hooks) and the
  // execpolicy .rules files are ignored on EVERY spawn, both modes.
  for (const argv of [a, b]) assert.ok(argv.includes('--ignore-user-config') && argv.includes('--ignore-rules'));
});

test('extractResult: the LAST agent_message is the answer, usage and search count are reported', () => {
  const r = extractResult({ stdout: OK_RUN, stderr: '', code: 0, killed: false });
  assert.equal(r.text, 'v26.8.1');
  assert.deepEqual(r.usage, { input: 60835, cachedInput: 45312, output: 236, reasoning: 103 });
  assert.equal(r.searches, 1);
});

test('extractResult: turn.failed becomes a clear error with the unwrapped API message', () => {
  assert.throws(
    () => extractResult({ stdout: FAILED_RUN, stderr: '', code: 1, killed: false }),
    /codex turn failed: The 'no-such' model is not supported/,
  );
});

test('extractResult: hard-kill, silent exit, and missing turn.completed are all loud', () => {
  assert.throws(() => extractResult({ stdout: '', stderr: '', code: null, killed: true }, { timeoutS: 5 }), /hard-killed after 5s/);
  assert.throws(() => extractResult({ stdout: '', stderr: 'boom', code: 2, killed: false }), /codex exited 2: boom/);
  assert.throws(() => extractResult({ stdout: '', stderr: '', code: 0, killed: false }), /produced no answer/);
  const partial = extractResult({ stdout: OK_RUN.split('\n').slice(0, 6).join('\n'), stderr: '', code: 0, killed: false });
  assert.match(partial.text, /treat as partial/);
});

test('extractResult: a hard kill with a captured answer returns it under a partial marker', () => {
  const r = extractResult({ stdout: OK_RUN, stderr: '', code: null, killed: true }, { timeoutS: 600 });
  assert.equal(r.partial, true);
  assert.match(r.text, /^v26\.8\.1/);
  assert.match(r.text, /\[codex: hard-killed after 600s — treat the answer as partial; raise codex\.timeoutS in the fleet config\]/);
  // The usage the run did report is still reported.
  assert.deepEqual(r.usage, { input: 60835, cachedInput: 45312, output: 236, reasoning: 103 });
  // A kill with no agent_message at all stays an error.
  assert.throws(
    () => extractResult({ stdout: '{"type":"turn.started"}\n', stderr: '', code: null, killed: true }, { timeoutS: 600 }),
    /hard-killed after 600s/,
  );
});

test('extractResult: a non-zero exit WITH an answer keeps the answer under a partial marker', () => {
  const r = extractResult({ stdout: OK_RUN, stderr: 'something went sideways', code: 1, killed: false });
  assert.match(r.text, /^v26\.8\.1/);
  assert.match(r.text, /\[codex: CLI exited 1 — treat the answer as partial\]/);
  assert.deepEqual(r.usage, { input: 60835, cachedInput: 45312, output: 236, reasoning: 103 });
});

// --- output cap ---------------------------------------------------------------

/** The exact marker every capped answer carries, for the cap the run was spawned under. */
const CAP_MARK = (n) => new RegExp(`\\[codex: output capped at ${n} chars — the beginning of the stream was dropped; treat the answer as partial\\]`);

test('extractResult: a front-truncated stream is a marked partial answer, or a loud error — never a silent "no answer"', () => {
  const opts = { timeoutS: 300, outputCap: 2000 };
  // Whole lines survived in the tail: the final agent_message IS the answer and
  // the narration ahead of it is what the cap took.
  const marked = extractResult({ stdout: OK_RUN, stderr: '', code: 0, killed: false, capped: true }, opts);
  assert.match(marked.text, /^v26\.8\.1/);
  assert.match(marked.text, CAP_MARK(2000));
  assert.equal(marked.partial, true);
  assert.deepEqual(marked.usage, { input: 60835, cachedInput: 45312, output: 236, reasoning: 103 });
  // The cap cut into the answer's OWN line: parseJsonl drops the fragment, and
  // "produced no answer" would name a cause that is not the cause.
  assert.throws(
    () => extractResult({ stdout: '_message","text":"the tail of a long answer"}}\n', stderr: '', code: 0, killed: false, capped: true }, opts),
    /^Error: codex output exceeded the 2000 char cap and the final message was lost — raise codex\.outputCap or narrow the task$/,
  );
  // `capped` is read off the run when the option is omitted, and `outputCap`
  // then falls back to THIS UNIT's built-in rather than printing "undefined".
  assert.throws(
    () => extractResult({ stdout: '', stderr: '', code: 0, killed: false, capped: true }, { timeoutS: 300 }),
    new RegExp(`^Error: codex output exceeded the ${CODEX_OUTPUT_CAP} char cap and the final message was lost — raise codex\\.outputCap or narrow the task$`),
  );
  // An explicit `capped: false` wins over the run's own flag.
  assert.throws(
    () => extractResult({ stdout: '', stderr: '', code: 0, killed: false, capped: true }, { timeoutS: 300, capped: false }),
    /produced no answer/,
  );
  // A turn the CLI itself reported as failed is answered by THAT failure: the
  // cap is not why there is no answer, and raising it would not help.
  assert.throws(
    () => extractResult({ stdout: FAILED_RUN, stderr: '', code: 1, killed: false, capped: true }, opts),
    /codex turn failed: The 'no-such' model is not supported/,
  );
});

test('extractResult: a run that was hard-killed AND capped answers the kill first', () => {
  const opts = { timeoutS: 600, outputCap: 2000 };
  const both = extractResult({ stdout: OK_RUN, stderr: '', code: null, killed: true, capped: true }, opts);
  assert.match(both.text, /^v26\.8\.1/);
  assert.match(both.text, /\[codex: hard-killed after 600s — treat the answer as partial; raise codex\.timeoutS in the fleet config\]/);
  assert.match(both.text, CAP_MARK(2000));
  assert.equal(both.partial, true);
  // Killed, capped, and nothing salvaged: the error names both bounds instead of
  // sending the operator at one of them.
  assert.throws(
    () => extractResult({ stdout: '_message","text":"fragment"}}\n', stderr: '', code: null, killed: true, capped: true }, opts),
    /^Error: codex hard-killed after 600s and output exceeded the 2000 char cap — raise codex\.timeoutS or codex\.outputCap in the fleet config$/,
  );
  // An uncapped kill with nothing captured keeps naming only timeoutS.
  assert.throws(
    () => extractResult({ stdout: '', stderr: '', code: null, killed: true }, opts),
    /^Error: codex hard-killed after 600s \(raise codex\.timeoutS in the fleet config\)$/,
  );
});

test('extractResult: a run the CLIENT cancelled says so — neither timeoutS nor outputCap is the fix', () => {
  const opts = { timeoutS: 600, outputCap: 2000 };
  // core/spawn.mjs flags the same SIGKILL `cancelled` when it answered an
  // abort rather than the hard-kill timer: the salvage is unchanged, but
  // "raise codex.timeoutS" would send the operator after a bound that held.
  const salvaged = extractResult({ stdout: OK_RUN, stderr: '', code: null, killed: true, cancelled: true }, opts);
  assert.match(salvaged.text, /^v26\.8\.1/);
  assert.match(salvaged.text, /\[codex: cancelled by the client — treat the answer as partial\]/);
  assert.doesNotMatch(salvaged.text, /hard-killed/);
  assert.equal(salvaged.partial, true);
  // Nothing salvaged, and the cap does not get the blame either.
  assert.throws(
    () => extractResult({ stdout: '', stderr: '', code: null, killed: true, cancelled: true, capped: true }, opts),
    /^Error: codex cancelled by the client$/,
  );
});

test('extractResult: a killed run with no answer still carries the error the CLI had reported (U7)', () => {
  const LIMIT = '{"type":"error","message":"{\\"error\\":{\\"message\\":\\"You have hit your usage limit\\"}}"}\n';
  const FAILED = '{"type":"turn.failed","error":{"message":"You have hit your usage limit"}}\n';
  const opts = { timeoutS: 300, outputCap: 2000 };
  const said = ' — the CLI had reported: You have hit your usage limit';
  for (const stdout of [LIMIT, FAILED]) {
    for (const [flags, message] of [
      [{}, `codex hard-killed after 300s (raise codex.timeoutS in the fleet config)${said}`],
      [{ capped: true }, `codex hard-killed after 300s and output exceeded the 2000 char cap — raise codex.timeoutS or codex.outputCap in the fleet config${said}`],
      [{ cancelled: true }, `codex cancelled by the client${said}`],
    ]) assert.throws(() => extractResult({ stdout, stderr: '', code: null, killed: true, ...flags }, opts), { message });
  }
});

test('runtime with a fake codex: a killed run that had reported an error names it, and is not retried (U7)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-kill-said-'));
  const runs = join(dir, 'runs');
  const fake = join(dir, 'fake-codex-kill-said.mjs');
  writeFileSync(fake, [
    'import { appendFileSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(runs)}, "x");`,
    'process.stdout.write(JSON.stringify({type:"error",message:"You have hit your usage limit"})+"\\n");',
    'setTimeout(() => {}, 30000);',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 1 } } }));
  const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake).callTool('codex_research', { prompt: 'q' });
  assert.equal(r.isError, true);
  assert.match(r.text, /codex hard-killed after 1s \(raise codex\.timeoutS in the fleet config\) — the CLI had reported: You have hit your usage limit/);
  assert.equal(readFileSync(runs, 'utf8').length, 1, 'the run was not retried');
});

test('unit contract: four tools, catalog non-empty, efforts fixed, tools/list is clean', () => {
  assert.equal(unit.name, 'codex');
  assert.deepEqual(unit.tools.map((t) => t.name), ['codex_research', 'codex_code_review', 'codex_image', 'codex_models']);
  // Image runs must never be retried (quota) and never carry the git intent gate.
  const image = unit.tools.find((t) => t.name === 'codex_image');
  assert.equal(image.kind, 'image');
  assert.ok(!image.mutateGate);
  assert.deepEqual(Object.keys(image.inputSchema.properties), ['prompt', 'model']);
  assert.ok(catalog.models.length >= 1);
  // `codex debug models`' own list since 1.6.1 (2026-09-30): 'ultra' in (probed
  // on gpt-6.1-sol), 'none' out (no model in the catalog offers it);
  // 'minimal' was dropped 2026-09-03.
  assert.deepEqual(catalog.effortEnum(), ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
  assert.ok(!catalog.isAllowedEffort('minimal'));
  assert.ok(!catalog.isAllowedEffort('none'));
  assert.deepEqual(unit.riskEnv, ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_EXEC_SERVER_URL']);
  assert.deepEqual(unit.supportedModes, { 'read-only': true, 'workspace-write': true });
  // Codex's JSONL prints a line per item — every reasoning step, every
  // sandboxed command, every file read — and the answer is the LAST
  // agent_message, so a long agentic review outgrows the fleet default long
  // before its answer does. THE number lives in one place; this is the pin on
  // it, and every other test derives its expectation from the constant.
  assert.equal(CODEX_OUTPUT_CAP, 4000000);
  assert.equal(unit.builtin.outputCap, CODEX_OUTPUT_CAP);
});

test('runtime with a fake codex: research goes read-only even when the ceiling is open', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-'));
  // A fake `codex` that echoes its argv as JSONL so we can see the sandbox flag it received.
  const fake = join(dir, 'fake-codex.mjs');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(fake, [
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const args=process.argv.slice(2);',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  line({type:"thread.started"});line({type:"turn.started"});',
    '  line({type:"item.completed",item:{type:"agent_message",text:"sandbox="+args[args.indexOf("-s")+1]+";stdin="+s.trim().slice(-11)}});',
    '  line({type:"turn.completed",usage:{input_tokens:1,output_tokens:1}});',
    '});',
  ].join('\n'));
  const { writeFileSync: w2 } = await import('node:fs');
  w2(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { mode: 'workspace-write', timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, OMELETTE_ALLOW_WRITE: 'codex', CODEX_BIN: process.execPath };
  // CODEX_BIN=node, and we smuggle the script path in via a wrapper unit copy: simplest is to prepend it to args.
  const rt = createUnitRuntime({ ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) }, { env });
  const research = await rt.callTool('codex_research', { prompt: 'hello there' });
  assert.match(research.text, /sandbox=read-only;stdin=hello there/);
  const review = await rt.callTool('codex_code_review', { prompt: 'look', cwd: dir });
  assert.match(review.text, /sandbox=workspace-write/);
  const reviewNoCwd = await rt.callTool('codex_code_review', { prompt: 'look' });
  assert.match(reviewNoCwd.text, /sandbox=read-only/);
  const badCwd = await rt.callTool('codex_code_review', { prompt: 'look', cwd: 'relative/path' });
  assert.match(badCwd.text, /must be an absolute path/);
  assert.equal(badCwd.isError, true); // a refusal must never be reported to MCP as a success
  const noPrompt = await rt.callTool('codex_research', { prompt: '   ' });
  assert.equal(noPrompt.isError, true);
});

test('runtime: the child env is an allowlist — a secret in the parent env never reaches the CLI', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-env-'));
  const { writeFileSync } = await import('node:fs');
  // A "codex" that reports the secrets it can see, in codex's own JSONL shape.
  const fake = join(dir, 'fake-codex-env.mjs');
  writeFileSync(fake, [
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  const a=process.argv.slice(2);',
    '  const seen="GH_TOKEN="+process.env.GH_TOKEN+";OPENAI_API_KEY="+process.env.OPENAI_API_KEY+";CODEX_HOME="+process.env.CODEX_HOME+";PATH="+(process.env.PATH?"set":"missing")+";model="+a[a.indexOf("-m")+1];',
    '  line({type:"item.completed",item:{type:"agent_message",text:seen}});',
    '  line({type:"turn.completed",usage:{input_tokens:1,output_tokens:1}});',
    '});',
  ].join('\n'));
  const env = {
    ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath,
    GH_TOKEN: 'leak', OPENAI_API_KEY: 'sk-leak', CODEX_HOME: join(dir, 'codex-home'),
  };
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env },
  );
  const r = await rt.callTool('codex_research', { prompt: 'who am i' });
  assert.match(r.text, /GH_TOKEN=undefined/);        // not on the allowlist
  assert.match(r.text, /OPENAI_API_KEY=undefined/);  // never allowlisted, and on the billing scrub list
  assert.match(r.text, new RegExp(`CODEX_HOME=${join(dir, 'codex-home')}`)); // envPassthrough: CODEX_HOME by name
  assert.match(r.text, /PATH=set/);
  // --ignore-user-config killed the operator's configured default, so an
  // unconfigured run pins the catalog head explicitly instead of drifting.
  assert.match(r.text, new RegExp(`model=${catalog.ids[0]}$`));
});

// --- codex_image ------------------------------------------------------------

/**
 * A fake `codex` for image runs: records the argv it received to `argvLog`,
 * optionally writes `image.png` into the -C directory, and answers with
 * `answer` (which may name a path). Same JSONL shape as the real CLI.
 */
function fakeImageCodex({ dir, name, argvLog, writeImage, answer, alsoWrite = '' }) {
  const fake = join(dir, name);
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const args=process.argv.slice(2);',
    `  writeFileSync(${JSON.stringify(argvLog)}, JSON.stringify(args));`,
    '  const cwd=args[args.indexOf("-C")+1];',
    `  const answer=${JSON.stringify(answer)}.replace("<CWD>", cwd).replace("<STDIN>", s.trim().slice(-24));`,
    `  if (${writeImage ? 'true' : 'false'}) writeFileSync(join(cwd, "image.png"), "\x89PNG fake");`,
    // A file the RUN saves somewhere of its own choosing — dated by the run,
    // the way an artifact this tool may return has to be.
    ...(alsoWrite ? [`  writeFileSync(${JSON.stringify(alsoWrite)}, "\x89PNG fake");`] : []),
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  line({type:"item.completed",item:{type:"agent_message",text:answer}});',
    '  line({type:"turn.completed",usage:{input_tokens:7,output_tokens:2}});',
    '});',
  ].join('\n'));
  return fake;
}

const wrapCodex = (env, fake) => createUnitRuntime(
  { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
  { env },
);

test('codex_image: workspace-write kernel-scoped to a fresh temp dir, web search off, artifact taken from disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-'));
  const argvLog = join(dir, 'argv.json');
  const fake = fakeImageCodex({ dir, name: 'fake-img.mjs', argvLog, writeImage: true, answer: '<CWD>/image.png' });
  // The fleet ceiling is CLOSED and the unit is configured read-only: an image
  // run opens workspace-write anyway, because the only writable path is the
  // throwaway directory the adapter just created (see IMAGE in the adapter header).
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { mode: 'read-only', effort: 'high', webSearch: true, timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath };

  const r = await wrapCodex(env, fake).callTool('codex_image', { prompt: 'a small flat red circle' });
  assert.ok(!r.isError, r.text);

  const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
  assert.equal(argv[argv.indexOf('-s') + 1], 'workspace-write');
  assert.ok(argv.includes('-c') && argv.includes('tools.web_search=false') && argv.includes('web_search="disabled"'));
  assert.ok(!argv.includes('tools.web_search=true') && !argv.includes('web_search="live"'));
  // No effort flag: the reasoning budget does not reach the image model, and a
  // configured `effort: high` must not ride along.
  assert.ok(!argv.some((x) => /model_reasoning_effort/.test(x)));
  assert.ok(argv.includes('--ignore-user-config') && argv.includes('--ignore-rules'));

  const cwd = argv[argv.indexOf('-C') + 1];
  const real = realpathSync(cwd); // macOS: /var/folders/… is a symlink to /private/var/folders/…
  assert.ok(real.startsWith(realpathSync(tmpdir())), `${real} is not under ${realpathSync(tmpdir())}`);
  assert.match(cwd, /omelette-codex-image-/);
  assert.notEqual(cwd, process.cwd());
  // The returned path is the file on disk, not merely what the model claimed.
  assert.equal(r.text, join(cwd, 'image.png'));
  assert.equal(readFileSync(r.text, 'utf8').slice(0, 4), '\x89PNG');
});

test('codex_image: falls back to the last existing path in the final message when image.png is absent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img2-'));
  const elsewhere = join(dir, 'generated.png');
  const fake = fakeImageCodex({
    dir, name: 'fake-img2.mjs', argvLog: join(dir, 'argv.json'), writeImage: false,
    alsoWrite: elsewhere,
    answer: `The tool saved it here instead: ${elsewhere}`,
  });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake).callTool('codex_image', { prompt: 'x' });
  assert.ok(!r.isError, r.text);
  assert.equal(r.text, elsewhere);
});

test('codex_image: every call gets its OWN temp dir — a second run can never return the first run\'s artifact', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img4-'));
  const argvLog = join(dir, 'argv.json');
  const fake = fakeImageCodex({ dir, name: 'fake-img4.mjs', argvLog, writeImage: true, answer: '<CWD>/image.png' });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  const rt = wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake);
  const a = await rt.callTool('codex_image', { prompt: 'one' });
  const b = await rt.callTool('codex_image', { prompt: 'two' });
  assert.ok(!a.isError && !b.isError);
  assert.notEqual(a.text, b.text);
});

test('codex_image: an artifact from a run that exited non-zero is flagged partial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-exit-'));
  const argvLog = join(dir, 'argv.json');
  const fake = join(dir, 'fake-img-exit.mjs');
  // The image is saved, the answer names it, and the CLI then exits 1: no
  // bound of ours was reached, so only the exit code says the run did not
  // finish — and an artifact from an unfinished run is a partial answer.
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const args=process.argv.slice(2);',
    `  writeFileSync(${JSON.stringify(argvLog)}, JSON.stringify(args));`,
    '  const cwd=args[args.indexOf("-C")+1];',
    '  writeFileSync(join(cwd, "image.png"), "\x89PNG fake");',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  line({type:"item.completed",item:{type:"agent_message",text:join(cwd,"image.png")}});',
    '  line({type:"turn.completed",usage:{input_tokens:7,output_tokens:2}});',
    '  process.exit(1);',
    '});',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake).callTool('codex_image', { prompt: 'x' });
  assert.equal(r.isError, undefined, r.text);
  const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
  assert.equal(r.text, join(argv[argv.indexOf('-C') + 1], 'image.png'));   // bare path, no exit marker
  const snap = JSON.parse(readFileSync(join(dir, `status-codex-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.partial, true);
});

test('codex_image: prose with no file on disk is an error, not a success', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img3-'));
  const fake = fakeImageCodex({
    dir, name: 'fake-img3.mjs', argvLog: join(dir, 'argv.json'), writeImage: false,
    answer: 'I was unable to generate the image, sorry about that.',
  });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  const rt = wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake);
  const r = await rt.callTool('codex_image', { prompt: 'x' });
  assert.equal(r.isError, true);
  // No directory is named: the call's own is removed when it is empty. The raw tail is kept.
  assert.match(r.text, /codex_image finished without a saved image on disk\. Raw output: I was unable to generate the image/);
  const noPrompt = await rt.callTool('codex_image', { prompt: '  ' });
  assert.equal(noPrompt.isError, true);
});

// --- output cap, through the real spawn --------------------------------------

test('runtime with a fake codex: a capped run whose final message survived comes back marked, and the flag reaches the status feed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-cap-'));
  const fake = join(dir, 'fake-codex-cap.mjs');
  // 2 000 characters of narration ahead of a short answer: the tail cap keeps
  // the agent_message and the turn.completed line and drops the front, exactly
  // as a long real run past the cap arrives.
  writeFileSync(fake, [
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  line({type:"item.completed",item:{type:"reasoning",text:"n".repeat(2000)}});',
    '  line({type:"item.completed",item:{type:"agent_message",text:"the tail answer"}});',
    '  line({type:"turn.completed",usage:{input_tokens:9,output_tokens:2}});',
    '});',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { outputCap: 300, timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath };
  const r = await wrapCodex(env, fake).callTool('codex_research', { prompt: 'q' });
  assert.ok(!r.isError, r.text);
  assert.match(r.text, /^the tail answer/);
  assert.match(r.text, CAP_MARK(300));   // the configured cap, not the fleet default
  const snapshot = JSON.parse(readFileSync(join(dir, `status-codex-${process.pid}.json`), 'utf8'));
  assert.equal(snapshot.lastEvent.status, 'ok');   // there IS an answer
  assert.equal(snapshot.lastEvent.partial, true);  // …just not a whole one
});

test('runtime with a fake codex: a run whose final message the cap ate is refused, and never retried', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-cap2-'));
  const runs = join(dir, 'runs');
  const fake = join(dir, 'fake-codex-cap2.mjs');
  // ONE agent_message line far longer than the cap: the tail keeps a fragment of
  // it and not a single line parses.
  writeFileSync(fake, [
    'import { appendFileSync } from "node:fs";',
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    `  appendFileSync(${JSON.stringify(runs)}, "x");`,
    '  process.stdout.write(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:"z".repeat(400)}})+"\\n");',
    '});',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { outputCap: 100, timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath };
  const r = await wrapCodex(env, fake).callTool('codex_research', { prompt: 'q' });
  assert.equal(r.isError, true);
  assert.match(r.text, /exceeded the 100 char cap and the final message was lost/);
  // The bounded retry exists for an empty run; a second full run here would be
  // paid for and would hit the same cap.
  assert.equal(readFileSync(runs, 'utf8').length, 1, 'the run was not retried');
});

// --- catalog ----------------------------------------------------------------

// Re-pinned in 1.6.1: the operator moved the fleet default from gpt-6-astra
// (high) to gpt-6.1-sol (xhigh) on 2026-09-30. Since 2026-12-25 gpt-6.3-astra is
// second and the only Astra: gpt-6-astra left the catalog (test/codex-catalog-1.6.1.test.mjs pins the rest).
test('catalog: gpt-6.1-sol is the catalog head (= the fleet default) at effort xhigh, gpt-6.3-astra second at xhigh, gpt-6-astra gone', () => {
  const head = CODEX_MODELS.find((m) => m.id === 'gpt-6.1-sol');
  assert.ok(head, 'gpt-6.1-sol missing');
  assert.equal(head.effort, 'xhigh');
  assert.match(head.avoid, /xhigh/);
  assert.ok(!ALLOWLIST.includes('gpt-6-astra'));
  assert.equal(DEFAULT_MODEL, '');
  assert.equal(CODEX_MODELS[0].id, 'gpt-6.1-sol', 'the catalog head is what the adapter pins when no model is configured');
  assert.equal(CODEX_MODELS[1].id, 'gpt-6.3-astra');
  assert.equal(CODEX_MODELS[1].effort, 'xhigh');
});

// --- the model a spooled codex result is filed under (P3 · spec 3a) ----------

/** A fake `codex` that answers with the `-m` value it was handed. */
function fakeModelCodex(dir, name) {
  const fake = join(dir, name);
  writeFileSync(fake, [
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const a=process.argv.slice(2);',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  line({type:"item.completed",item:{type:"agent_message",text:"model="+a[a.indexOf("-m")+1]}});',
    '  line({type:"turn.completed",usage:{input_tokens:1,output_tokens:1}});',
    '});',
  ].join('\n'));
  return fake;
}

/** The one spooled result in a throwaway fleet home, as a header. */
function onlySpooledHeader(dir) {
  const d = join(dir, 'results', 'codex');
  const names = readdirSync(d).filter((n) => n.endsWith('.md'));
  assert.equal(names.length, 1, `expected exactly one spooled result in ${d}`);
  return parseResult(readFileSync(join(d, names[0]), 'utf8')).header;
}

test('a spooled codex result names the model the CLI was told — the pinned catalog head, or the explicit one', async () => {
  const scripts = mkdtempSync(join(tmpdir(), 'omelette-codex-model-'));
  const fake = fakeModelCodex(scripts, 'fake-model-codex.mjs');

  // Nothing configured: --ignore-user-config means the operator's own default
  // never applies, so the adapter pins the catalog head — and the spool has to
  // say which one, because nothing else in the record could.
  const bare = mkdtempSync(join(tmpdir(), 'omelette-codex-home-'));
  const r = await wrapCodex({ ...process.env, OMELETTE_HOME: bare, CODEX_BIN: process.execPath }, fake)
    .callTool('codex_research', { prompt: 'nothing configured' });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, `model=${catalog.ids[0]}`, 'the CLI really was told the catalog head');
  assert.equal(onlySpooledHeader(bare).model, catalog.ids[0]);

  // An explicit model: the runtime already knew it, and the adapter's report
  // cannot displace it.
  const asked = mkdtempSync(join(tmpdir(), 'omelette-codex-home-'));
  const r2 = await wrapCodex({ ...process.env, OMELETTE_HOME: asked, CODEX_BIN: process.execPath }, fake)
    .callTool('codex_research', { prompt: 'asked for one', model: catalog.ids[1] });
  assert.equal(r2.text, `model=${catalog.ids[1]}`);
  assert.equal(onlySpooledHeader(asked).model, catalog.ids[1]);

  // A configured default: same answer, through the config rather than the arg.
  const cfg = mkdtempSync(join(tmpdir(), 'omelette-codex-home-'));
  writeFileSync(join(cfg, 'fleet.config.json'), JSON.stringify({ version: 1, units: { codex: { model: catalog.ids[1] } } }));
  const r3 = await wrapCodex({ ...process.env, OMELETTE_HOME: cfg, CODEX_BIN: process.execPath }, fake)
    .callTool('codex_research', { prompt: 'configured' });
  assert.equal(r3.text, `model=${catalog.ids[1]}`);
  assert.equal(onlySpooledHeader(cfg).model, catalog.ids[1]);
});

test('codex_research: an absolute `cwd` is passed as -C and is where the run happens, and the sandbox stays read-only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-cwd-'));
  const where = mkdtempSync(join(tmpdir(), 'omelette-codex-where-'));
  const fake = join(dir, 'fake-codex-cwd.mjs');
  writeFileSync(fake, [
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const a=process.argv.slice(2);',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  const seen="CWD "+process.cwd()+" C="+(a.includes("-C")?a[a.indexOf("-C")+1]:"none")+" SANDBOX="+a[a.indexOf("-s")+1];',
    '  line({type:"item.completed",item:{type:"agent_message",text:seen}});',
    '  line({type:"turn.completed",usage:{input_tokens:1,output_tokens:1}});',
    '});',
  ].join('\n'));
  // The ceiling is OPEN and the unit asks for workspace-write: research stays
  // read-only anyway. A directory to point at is not a reason to let a
  // research run write into it.
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { mode: 'workspace-write', timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, OMELETTE_ALLOW_WRITE: 'codex', CODEX_BIN: process.execPath };
  const rt = wrapCodex(env, fake);
  assert.equal((await rt.callTool('codex_research', { prompt: 'q', cwd: where })).text, `CWD ${realpathSync(where)} C=${where} SANDBOX=read-only`);
  // Omitted (1.4.0 round E): a fresh empty temp dir, passed as -C — never the server's own cwd.
  assert.match((await rt.callTool('codex_research', { prompt: 'q' })).text, /^CWD \S*omelette-codex-research-\S* C=\S*omelette-codex-research-\S* SANDBOX=read-only$/);
  const rel = await rt.callTool('codex_research', { prompt: 'q', cwd: 'relative/path' });
  assert.equal(rel.isError, true);
  assert.match(rel.text, /"cwd" must be an absolute path \(got "relative\/path"\)/);
  const missing = await rt.callTool('codex_research', { prompt: 'q', cwd: join(dir, 'no-such-dir') });
  assert.equal(missing.isError, true);
  assert.match(missing.text, /"cwd" is not an existing directory/);
  const spool = join(dir, 'results', 'codex');
  const bodies = readdirSync(spool).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(spool, f), 'utf8'));
  assert.ok(bodies.some((b) => b.includes(`\ncwd: ${where}\n`)), bodies.join('\n---\n'));
});

/**
 * A fake `codex` for the image contract: logs its argv, optionally writes
 * `image.png` into the -C directory, prints `narration` characters of
 * reasoning ahead of its answer (so a small `outputCap` bites), answers with
 * `answer` (`<CWD>` substituted), and optionally hangs afterwards so the
 * unit's own timeout hard-kills it. `silent` prints nothing at all — the run
 * that saved a file and was killed before it said anything. `saveAs` names the
 * files it writes, in order, each dated later than the one before it, and
 * `emptied` the one of them left with no byte.
 */
function fakeImageRun({ dir, name, argvLog, writeImage, saveAs = ['image.png'], answer = '', narration = 0, hangMs = 0, silent = false, emptied = '' }) {
  const fake = join(dir, name);
  writeFileSync(fake, [
    'import { utimesSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const args=process.argv.slice(2);',
    `  writeFileSync(${JSON.stringify(argvLog)}, JSON.stringify(args));`,
    '  const cwd=args[args.indexOf("-C")+1];',
    `  ${JSON.stringify(writeImage ? saveAs : [])}.forEach((f, i) => {`,
    `    writeFileSync(join(cwd, f), f === ${JSON.stringify(emptied)} ? "" : "PNG");`,
    '    const at = Date.now() / 1000 + i * 10; utimesSync(join(cwd, f), at, at);',
    '  });',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    `  if (!${silent ? 'true' : 'false'}) {`,
    `    if (${narration}) line({type:"item.completed",item:{type:"reasoning",text:"n".repeat(${narration})}});`,
    `    line({type:"item.completed",item:{type:"agent_message",text:${JSON.stringify(answer)}.replace("<CWD>", cwd)}});`,
    '    line({type:"turn.completed",usage:{input_tokens:7,output_tokens:2}});',
    '  }',
    `  if (${hangMs}) setTimeout(() => {}, ${hangMs});`,
    '});',
  ].join('\n'));
  return fake;
}

test('codex_image: a capped run whose image.png is on disk answers with the BARE path and flags partial', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-cap-'));
  const argvLog = join(dir, 'argv.json');
  const fake = fakeImageRun({ dir, name: 'fake-img-cap.mjs', argvLog, writeImage: true, answer: 'Saved it to <CWD>/image.png', narration: 2000 });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { outputCap: 300, timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath };
  const r = await wrapCodex(env, fake).callTool('codex_image', { prompt: 'a red circle' });
  assert.equal(r.isError, undefined, r.text);
  const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
  assert.equal(r.text, join(argv[argv.indexOf('-C') + 1], 'image.png'));   // bare, no cap marker
  const snap = JSON.parse(readFileSync(join(dir, `status-codex-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok');
  assert.equal(snap.lastEvent.partial, true);
});

test('codex_image: a capped run with no file on disk is an error naming codex.outputCap', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-nofile-'));
  const argvLog = join(dir, 'argv.json');
  const fake = fakeImageRun({ dir, name: 'fake-img-nofile.mjs', argvLog, writeImage: false, answer: 'I could not save it anywhere.', narration: 2000 });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { outputCap: 300, timeoutS: 30 } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath };
  const r = await wrapCodex(env, fake).callTool('codex_image', { prompt: 'a red circle' });
  assert.equal(r.isError, true);
  assert.match(r.text, /codex_image finished without a saved image on disk \(the run's output exceeded the 300 char cap — raise codex\.outputCap or narrow the task\)/);
  assert.match(r.text, /Raw output: /);
});

test('codex_image: a hard-killed run answers with the file it had already saved — with a final message and without one', async () => {
  // (1) The run printed its answer and then hung: extractResult salvages the
  //     message, and the artifact is read off disk exactly as always.
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-kill-'));
  const argvLog = join(dir, 'argv.json');
  const fake = fakeImageRun({ dir, name: 'fake-img-kill.mjs', argvLog, writeImage: true, answer: 'Saved it to <CWD>/image.png', hangMs: 30000 });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 1 } } }));
  const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake)
    .callTool('codex_image', { prompt: 'a red circle' });
  assert.equal(r.isError, undefined, r.text);
  const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
  assert.equal(r.text, join(argv[argv.indexOf('-C') + 1], 'image.png'));
  assert.equal(JSON.parse(readFileSync(join(dir, `status-codex-${process.pid}.json`), 'utf8')).lastEvent.partial, true);

  // (2) The run saved the file and was killed before it said ANYTHING:
  //     extractResult refuses it ("hard-killed after 1s"), and the file on
  //     disk outranks that refusal — the artifact is what this tool promises.
  const mute = mkdtempSync(join(tmpdir(), 'omelette-codex-img-mute-'));
  const muteLog = join(mute, 'argv.json');
  const silent = fakeImageRun({ dir: mute, name: 'fake-img-mute.mjs', argvLog: muteLog, writeImage: true, silent: true, hangMs: 30000 });
  writeFileSync(join(mute, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 1 } } }));
  const r2 = await wrapCodex({ ...process.env, OMELETTE_HOME: mute, CODEX_BIN: process.execPath }, silent)
    .callTool('codex_image', { prompt: 'a red circle' });
  assert.equal(r2.isError, undefined, r2.text);
  const argv2 = JSON.parse(readFileSync(muteLog, 'utf8'));
  assert.equal(r2.text, join(argv2[argv2.indexOf('-C') + 1], 'image.png'));
  const snap2 = JSON.parse(readFileSync(join(mute, `status-codex-${process.pid}.json`), 'utf8'));
  assert.equal(snap2.lastEvent.status, 'ok');
  assert.equal(snap2.lastEvent.partial, true);
});

test('codex_image: an empty image.png is no image: another file answers, and with none the error says it is empty', async () => {
  for (const [others, want] of [[['cat.png'], 'cat.png'], [[], null]]) {
    const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-empty-'));
    const argvLog = join(dir, 'argv.json');
    const fake = fakeImageRun({ dir, name: 'fake-img-empty.mjs', argvLog, writeImage: true, saveAs: ['image.png', ...others], emptied: 'image.png', answer: 'Done.' });
    writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
    const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake)
      .callTool('codex_image', { prompt: 'a cat' });
    const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
    if (want) assert.equal(r.text, join(argv[argv.indexOf('-C') + 1], want));
    else assert.match(r.text, /without a saved image on disk \(the image file it saved is empty \(0 bytes\)\)/);
    assert.equal(r.isError, want ? undefined : true);
  }
});

// Debt FU, Neon 5: a link names a file this run did not write, and a file older than the run is not its work.
test('codex_image: a link at image.png, or an image.png older than the run, is not the artifact', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-link-'));
  const elsewhere = join(dir, 'elsewhere.png');
  writeFileSync(elsewhere, 'PNG');
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  for (const plant of [
    (p) => symlinkSync(elsewhere, p),
    (p) => { writeFileSync(p, 'PNG'); utimesSync(p, 1_000_000, 1_000_000); },
  ]) {
    const spawn = async (o) => {
      const image = join(o.args[o.args.indexOf('-C') + 1], 'image.png');
      plant(image);
      // The reply the prompt asks for: the path of the saved file.
      const stdout = [{ type: 'item.completed', item: { type: 'agent_message', text: image } }, { type: 'turn.completed', usage: {} }].map((l) => JSON.stringify(l)).join('\n');
      return { stdout, stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
    };
    const rt = createUnitRuntime(
      { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn }) } : t)) },
      { env: { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath } },
    );
    const r = await rt.callTool('codex_image', { prompt: 'a cat' });
    assert.equal(r.isError, true, r.text);
    assert.match(r.text, /codex_image finished without a saved image on disk/);
  }
});

test('codex_image: an image saved under another name is the artifact, and image.png wins over a newer one (U7)', async () => {
  const rows = [
    { saveAs: ['red-circle.png'], silent: true, hangMs: 30000, timeoutS: 1, want: 'red-circle.png', partial: true },
    { saveAs: ['red-circle.png'], answer: 'Done, the picture is ready.', timeoutS: 30, want: 'red-circle.png' },
    { saveAs: ['image.png', 'draft.png'], answer: 'Done, the picture is ready.', timeoutS: 30, want: 'image.png' },
  ];
  for (const { timeoutS, want, partial, ...run } of rows) {
    const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-name-'));
    const argvLog = join(dir, 'argv.json');
    const fake = fakeImageRun({ dir, name: 'fake-img-name.mjs', argvLog, writeImage: true, ...run });
    writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS } } }));
    const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake)
      .callTool('codex_image', { prompt: 'a red circle' });
    assert.equal(r.isError, undefined, r.text);
    const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
    assert.equal(r.text, join(argv[argv.indexOf('-C') + 1], want));
    const snap = JSON.parse(readFileSync(join(dir, `status-codex-${process.pid}.json`), 'utf8'));
    assert.equal(snap.lastEvent.partial, partial);
  }
});

test('codex_image: its sandbox is the run\'s own directory — /tmp and $TMPDIR are excluded from the writable roots (S2)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-img-tmp-'));
  const argvLog = join(dir, 'argv.json');
  const fake = fakeImageCodex({ dir, name: 'fake-img.mjs', argvLog, writeImage: true, answer: '<CWD>/image.png' });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  const r = await wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake)
    .callTool('codex_image', { prompt: 'a small flat red circle' });
  assert.ok(!r.isError, r.text);

  const argv = JSON.parse(readFileSync(argvLog, 'utf8'));
  const overrides = argv.filter((x, i) => argv[i - 1] === '-c');
  assert.ok(overrides.includes('sandbox_workspace_write.exclude_slash_tmp=true'), argv.join(' '));
  assert.ok(overrides.includes('sandbox_workspace_write.exclude_tmpdir_env_var=true'), argv.join(' '));
  // The -C directory stays the workspace root: the one place the run may write.
  assert.equal(argv[argv.indexOf('-s') + 1], 'workspace-write');
  assert.match(argv[argv.indexOf('-C') + 1], /omelette-codex-image-/);
  // …and buildArgs adds them only when it is asked to.
  assert.ok(!buildArgs({ mode: 'workspace-write', cwd: '/x', webSearch: false }).some((x) => /sandbox_workspace_write/.test(x)));
  assert.ok(!buildArgs({ mode: 'read-only', webSearch: true }).some((x) => /sandbox_workspace_write/.test(x)));
});

// --- web search per tool: review never, research by config ---------------------

test('codex_code_review argv always holds web_search="disabled" and tools.web_search=false; codex_research follows webSearch (default: the CLI default mode)', async () => {
  const DISABLED = ['tools.web_search=false', 'web_search="disabled"'];
  const LIVE = ['tools.web_search=true'];
  for (const [cfg, researchPair] of [[{}, LIVE], [{ webSearch: true }, LIVE], [{ webSearch: false }, DISABLED]]) {
    const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-web-'));
    const argvLog = join(dir, 'argv.json');
    const fake = fakeImageCodex({ dir, name: 'fake-web.mjs', argvLog, writeImage: false, answer: 'ok' });
    writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30, ...cfg } } }));
    const rt = wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake);

    const review = await rt.callTool('codex_code_review', { prompt: 'look', cwd: dir });
    assert.ok(!review.isError, review.text);
    const reviewArgv = JSON.parse(readFileSync(argvLog, 'utf8'));
    for (const x of DISABLED) assert.ok(reviewArgv.includes(x), `review under ${JSON.stringify(cfg)}: ${reviewArgv.join(' ')}`);
    assert.ok(!reviewArgv.some((x) => /^web_search=/.test(x) && x !== 'web_search="disabled"'), `review never sets a web mode: ${reviewArgv.join(' ')}`);
    for (const x of LIVE) assert.ok(!reviewArgv.includes(x), `review under ${JSON.stringify(cfg)}: ${reviewArgv.join(' ')}`);

    const research = await rt.callTool('codex_research', { prompt: 'what is new' });
    assert.ok(!research.isError, research.text);
    const researchArgv = JSON.parse(readFileSync(argvLog, 'utf8'));
    for (const x of researchPair) assert.ok(researchArgv.includes(x), `research under ${JSON.stringify(cfg)}: ${researchArgv.join(' ')}`);
    if (researchPair.length === 2) {
      // Web off: the legacy key comes first, the setting codex-cli 0.156.1 honours second.
      assert.ok(researchArgv.indexOf(researchPair[0]) < researchArgv.indexOf(researchPair[1]));
    } else {
      // Web on: no `web_search=` setting at all — the CLI's own default mode, as 1.3.0 ran.
      assert.ok(!researchArgv.some((x) => /^web_search=/.test(x)), `research under ${JSON.stringify(cfg)} sets no web mode: ${researchArgv.join(' ')}`);
    }
  }
});

test('the review prompt says it has no web search; the research prompt says it has web search', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-codex-prefix-'));
  const fake = join(dir, 'fake-codex-prefix.mjs');
  writeFileSync(fake, [
    'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{',
    '  const line=(o)=>process.stdout.write(JSON.stringify(o)+"\\n");',
    '  line({type:"item.completed",item:{type:"agent_message",text:s}});',
    '  line({type:"turn.completed",usage:{input_tokens:1,output_tokens:1}});',
    '});',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 30 } } }));
  const rt = wrapCodex({ ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake);
  const review = await rt.callTool('codex_code_review', { prompt: 'look', cwd: dir });
  assert.ok(!review.isError, review.text);
  assert.match(review.text, /you have no web search/);
  assert.doesNotMatch(review.text, /use web search/);
  const research = await rt.callTool('codex_research', { prompt: 'what is new' });
  assert.ok(!research.isError, research.text);
  assert.match(research.text, /use web search/);
  assert.doesNotMatch(research.text, /no web search/);
});

test('codex_code_review description says it has no web search', () => {
  const d = unit.tools.find((t) => t.name === 'codex_code_review').description;
  assert.match(d, /runs read-only shell commands; no web search\. The sandbox bounds writes, not reads/);
  assert.doesNotMatch(d, /and web search/);
});
