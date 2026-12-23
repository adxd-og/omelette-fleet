import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineUnit, createUnitRuntime, boundedRetry, makeResultId, PROGRESS_EVERY_MS, TOOL_KINDS } from '../core/unit.mjs';
import { makeCatalog } from '../core/catalog.mjs';
import { createHandler } from '../core/jsonrpc.mjs';
import { createResultStore, parseResult } from '../core/results.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const node = process.execPath;
const catalog = makeCatalog({
  models: [{ id: 'm-fast', useFor: 'speed', avoid: 'depth' }, { id: 'm-deep' }],
  efforts: ['low', 'high'],
  guide: 'pick by task',
  title: 'TEST CATALOG',
});

/** A unit whose "CLI" is node -e, so the whole runtime runs without any vendor tool. */
function fakeUnit(overrides = {}) {
  return defineUnit({
    name: 'fake',
    label: 'Fake',
    bin: { env: 'FAKE_BIN', default: node },
    riskEnv: ['FAKE_API_KEY'],
    // The child env is an ALLOWLIST (core/spawn.mjs), so a unit that wants to see
    // its own vars must declare them — and the billing scrub still runs after.
    envPassthrough: ['FAKE_API_KEY'], // exact names only (1.5.0); the scrub below still wins
    envMap: { timeoutS: 'FAKE_TIMEOUT_S', model: 'FAKE_DEFAULT_MODEL' },
    supportedModes: { 'read-only': true, 'workspace-write': true },
    auth: { detect: (stderr) => /not signed in/i.test(stderr), help: 'run `fake login`' },
    catalog,
    tools: [
      {
        name: 'fake_research', kind: 'research', mutateGate: true,
        description: 'd', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
        async run(args, ctx) {
          const r = await ctx.spawn({ args: ['-e', `process.stdout.write(${JSON.stringify(`mode=${ctx.mode};model=${ctx.model};effort=${ctx.effort};key=` )} + String(process.env.FAKE_API_KEY) + ';secret=' + String(process.env.GH_TOKEN))`] });
          return { text: r.stdout, usage: { out: 1 } };
        },
      },
      {
        name: 'fake_auth', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(_a, ctx) { const r = await ctx.spawn({ args: ['-e', 'process.stderr.write("Not signed in"); process.exit(1)'] }); return r.stdout; },
      },
      {
        name: 'fake_slow', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(_a, ctx) { const r = await ctx.spawn({ args: ['-e', 'setTimeout(()=>{}, 20000)'] }); return r.killed ? 'killed' : 'finished'; },
      },
      {
        // A CLI that prints more than the cap allows: what the runtime hands
        // back is the TAIL, flagged, so the adapter can say the beginning is gone.
        name: 'fake_flood', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(args, ctx) {
          const r = await ctx.spawn({
            args: ['-e', 'process.stdout.write("x".repeat(5000) + "END")'],
            ...(args.outputCap !== undefined ? { outputCap: args.outputCap } : {}),
          });
          return `len=${r.stdout.length};capped=${r.capped}`;
        },
      },
      {
        // An adapter that refuses the call itself (bad args), the way the real ones do.
        name: 'fake_refuse', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run() { return { text: 'Error: "prompt" is required.', isError: true }; },
      },
      {
        // A run that was hard-killed but had already produced text: an answer,
        // flagged, the way all three real adapters report a salvaged kill.
        name: 'fake_partial', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run() { return { text: 'half an answer\n\n[fake: hard-killed]', usage: { out: 2 }, partial: true }; },
      },
      {
        // A `local` tool: answered in-process, never spawned, never tracked.
        // NOT called `fake_result`: that name belongs to the tool the runtime
        // appends to every unit, and an adapter declaring it keeps its own.
        name: 'fake_local', kind: 'local', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(_a, ctx) { return `local:${ctx.cfg.timeoutS}:${ctx.spawn === undefined ? 'no-spawn' : 'HAS-SPAWN'}`; },
      },
      {
        // An in-process wait: a call long enough to tick, with no child noise.
        name: 'fake_wait', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(args) { await new Promise((r) => setTimeout(r, Number(args.ms) || 50)); return 'waited'; },
      },
      {
        // A real child that outlives a cancel unless the signal reaches it. It
        // writes `started`, then waits for `go`: it never ends on its own before
        // the test says so (the 30 s cap only stops a failed test from leaving
        // it behind), so a cancel always lands mid-run. `signal` is how the
        // child ended — SIGKILL only when the kill reached it.
        name: 'fake_cancel', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(args, ctx) {
          const r = await ctx.spawn({ args: ['-e', [
            'const fs = require("fs");',
            `fs.writeFileSync(${JSON.stringify(args.started)}, "");`,
            'const poll = setInterval(() => {',
            `  if (!fs.existsSync(${JSON.stringify(args.go)})) return;`,
            '  clearInterval(poll);',
            '  process.stdout.write("done", () => process.exit(0));',
            '}, 10);',
            'setTimeout(() => process.exit(0), 30000);',
          ].join(' ')] });
          return `killed=${r.killed};cancelled=${r.cancelled};signal=${r.signal}`;
        },
      },
      {
        name: 'fake_signal', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
        async run(_a, ctx) { return `signal=${ctx.signal ? 'yes' : 'no'}`; },
      },
      { name: 'fake_models', kind: 'catalog', description: 'd', inputSchema: { type: 'object', properties: {} } },
    ],
    ...overrides,
  });
}

function env(config, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-unit-'));
  if (config) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return { dir, env: { ...process.env, OMELETTE_HOME: dir, ...extra } };
}

const spoolDir = (dir) => join(dir, 'results', 'fake');
const spooled = (dir) => { try { return readdirSync(spoolDir(dir)).filter((n) => n.endsWith('.md')).sort(); } catch { return []; } };
const readSpooled = (dir, name) => parseResult(readFileSync(join(spoolDir(dir), name), 'utf8'));

test('defineUnit validates the contract loudly', () => {
  assert.throws(() => defineUnit({ name: 'Bad Name', bin: 'x', tools: [], catalog }), /name must match/);
  assert.throws(() => defineUnit({ name: 'x', bin: 'x', tools: [{ name: 't', description: 'd', inputSchema: {}, kind: 'nope' }], catalog }), /unknown kind/);
  assert.throws(() => defineUnit({ name: 'x', bin: 'x', tools: [{ name: 't', description: 'd', inputSchema: {}, kind: 'research' }], catalog }), /needs run/);
  const u = defineUnit({ name: 'x', bin: 'xbin', tools: [{ name: 't', description: 'd', inputSchema: {}, kind: 'catalog' }], catalog });
  assert.deepEqual(u.bin, { env: null, default: 'xbin' });
  assert.equal(u.serverName, 'omelette-x');
  // serverInfo.version is the PACKAGE version — not a number frozen into core/unit.mjs.
  assert.equal(u.version, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('tools/list shape hides run/kind/mutateGate', () => {
  const rt = createUnitRuntime(fakeUnit(), env(null));
  for (const t of rt.tools) {
    assert.equal(t.run, undefined); assert.equal(t.kind, undefined); assert.equal(t.mutateGate, undefined);
    assert.ok(t.name && t.description && t.inputSchema);
  }
});

test('catalog tool answers locally with the rendered catalog', async () => {
  const rt = createUnitRuntime(fakeUnit(), env(null));
  const r = await rt.callTool('fake_models', {});
  assert.match(r.text, /TEST CATALOG/);
  assert.match(r.text, /m-fast/);
  assert.match(r.text, /EFFORT LEVELS/);
  assert.equal(r.isError, undefined);
});

test('a full research call: config model + effort reach ctx, the child env is an allowlist, usage lands in status', async () => {
  const { dir, env: e } = env({ units: { fake: { model: 'm-fast', effort: 'high' } } }, { FAKE_API_KEY: 'leak', GH_TOKEN: 'ghp_leak' });
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const r = await rt.callTool('fake_research', { prompt: 'what is up' });
  assert.equal(r.isError, undefined);
  // key: passed the unit's envPassthrough, then deleted by the billing scrub.
  // secret: never on the allowlist at all — a read-only run cannot read GH_TOKEN.
  assert.equal(r.text, 'mode=read-only;model=m-fast;effort=high;key=undefined;secret=undefined');
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok');
  assert.deepEqual(snap.lastEvent.usage, { out: 1 });
});

test('explicit model arg is validated hard; an invalid configured default is ignored', async () => {
  const rt = createUnitRuntime(fakeUnit(), env({ units: { fake: { model: 'm-gone' } } }));
  const bad = await rt.callTool('fake_research', { prompt: 'x', model: 'm-nope' });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /unknown model "m-nope"/);
  const ok = await rt.callTool('fake_research', { prompt: 'x' });
  assert.match(ok.text, /model=;/);
  const eff = await rt.callTool('fake_research', { prompt: 'x', effort: 'xhigh' });
  assert.match(eff.text, /unknown effort "xhigh"/);
});

/** One call, with the stderr lines it logged. */
async function callLogged(rt, tool, args) {
  const lines = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk) => { lines.push(String(chunk)); return true; };
  try { return { r: await rt.callTool(tool, args), lines }; } finally { process.stderr.write = write; }
}
const spawned = (lines) => lines.some((l) => l.startsWith('[fake] spawn · '));
const gateLines = (lines) => lines.filter((l) => l.includes('prompt names'));
const gateRefusal = (words) => `Fake cannot run git / deploy / publish work ("${words}") — that goes to Claude.`;

test('mutate gate, read-only: the prompt reaches the spawn and one log line names its words', async () => {
  const write = { units: { fake: { mode: 'workspace-write' } } };
  for (const [label, e] of [
    ['the default', env(null)],
    ['workspace-write under a closed ceiling', env(write, { OMELETTE_ALLOW_WRITE: '' })],
  ]) {
    const { r, lines } = await callLogged(createUnitRuntime(fakeUnit(), e), 'fake_research', { prompt: 'please git \n push this' });
    assert.equal(r.isError, undefined, label);
    assert.equal(r.text, 'mode=read-only;model=;effort=;key=undefined;secret=undefined', label);
    assert.equal(spawned(lines), true, label);
    assert.deepEqual(gateLines(lines), ['[fake] prompt names "git push" — this run is read-only, so it goes on\n'], label);
  }
  const plain = await callLogged(createUnitRuntime(fakeUnit(), env(null)), 'fake_research', { prompt: 'read the git log' });
  assert.equal(plain.r.isError, undefined);
  assert.deepEqual(gateLines(plain.lines), [], 'a prompt without the words logs nothing');
});

test('mutate gate, workspace-write: git/deploy intent is refused before the spawn, on gated tools only', async () => {
  const rt = createUnitRuntime(fakeUnit(), env({ units: { fake: { mode: 'workspace-write' } } }, { OMELETTE_ALLOW_WRITE: 'fake' }));
  for (const [prompt, words] of [
    ['please git push this', 'git push'],
    ['please git  push this', 'git push'],
    ['please git\npush this', 'git push'],
    ['npm\tpublish now', 'npm publish'],
    ['then Deploy it', 'Deploy'],
  ]) {
    const { r, lines } = await callLogged(rt, 'fake_research', { prompt });
    assert.deepEqual(r, { text: gateRefusal(words), isError: true }, JSON.stringify(prompt));
    assert.equal(spawned(lines), false, JSON.stringify(prompt));
  }
  assert.equal((await rt.callTool('fake_wait', { prompt: 'git push', ms: 1 })).text, 'waited', 'an ungated tool is not asked');
});

test('mutate gate fails closed: a resolved mode the code does not know refuses', async () => {
  const unit = fakeUnit({ extraSchema: { mode: { type: 'string', default: 'someday' } }, supportedModes: { 'read-only': true, someday: true } });
  const rt = createUnitRuntime(unit, env(null, { OMELETTE_ALLOW_WRITE: 'fake' }));
  assert.match((await rt.callTool('fake_research', { prompt: 'x' })).text, /^mode=someday;/, 'the mode under test is the resolved one');
  const { r, lines } = await callLogged(rt, 'fake_research', { prompt: 'git push' });
  assert.deepEqual(r, { text: gateRefusal('git push'), isError: true });
  assert.equal(spawned(lines), false);
});

test('disabled unit refuses every spawning call but still serves its catalog', async () => {
  const rt = createUnitRuntime(fakeUnit(), env({ units: { fake: { enabled: false } } }));
  const r = await rt.callTool('fake_research', { prompt: 'x' });
  assert.equal(r.isError, true);
  assert.match(r.text, /disabled in the fleet config/);
  assert.equal((await rt.callTool('fake_models', {})).isError, undefined);
});

test('CEILING end-to-end: workspace-write reaches ctx only with the env key', async () => {
  const cfg = { units: { fake: { mode: 'workspace-write' } } };
  const closed = createUnitRuntime(fakeUnit(), env(cfg));
  assert.match((await closed.callTool('fake_research', { prompt: 'x' })).text, /mode=read-only/);
  const open = createUnitRuntime(fakeUnit(), env(cfg, { OMELETTE_ALLOW_WRITE: 'fake' }));
  assert.match((await open.callTool('fake_research', { prompt: 'x' })).text, /mode=workspace-write/);
});

test('auth failure on an empty run becomes the actionable help text', async () => {
  const rt = createUnitRuntime(fakeUnit(), env(null));
  const r = await rt.callTool('fake_auth', {});
  assert.equal(r.isError, true);
  assert.match(r.text, /run `fake login`/);
});

test('timeout from config hard-kills the child', async () => {
  const rt = createUnitRuntime(fakeUnit(), env({ units: { fake: { timeoutS: 1 } } }));
  const r = await rt.callTool('fake_slow', {});
  assert.equal(r.text, 'killed');
});

test('outputCap comes from the config, and a call may override it', async () => {
  const wide = createUnitRuntime(fakeUnit(), env(null));
  assert.equal((await wide.callTool('fake_flood', {})).text, 'len=5003;capped=false', 'the 400 000 default is nowhere near');
  const narrow = createUnitRuntime(fakeUnit(), env({ units: { fake: { outputCap: 100 } } }));
  assert.equal((await narrow.callTool('fake_flood', {})).text, 'len=100;capped=true');
  // A call that knows better than the config (a pipeline stage, say) wins over it.
  assert.equal((await narrow.callTool('fake_flood', { outputCap: 50 })).text, 'len=50;capped=true');
  // …but it cannot switch the cap OFF: `slice(-0)` keeps the whole string, so a
  // 0 from an adapter would silently uncap stdout. Clamped to one character.
  assert.equal((await narrow.callTool('fake_flood', { outputCap: 0 })).text, 'len=1;capped=true');
  assert.equal((await narrow.callTool('fake_flood', { outputCap: -5 })).text, 'len=1;capped=true');
  // A value that is not a number at all falls back to the unit's config.
  assert.equal((await narrow.callTool('fake_flood', { outputCap: 'lots' })).text, 'len=100;capped=true');
});

test('unknown tool and missing binary are clean errors', async () => {
  const rt = createUnitRuntime(fakeUnit(), env(null, { FAKE_BIN: 'omelette-missing-bin-xyz' }));
  assert.match((await rt.callTool('nope', {})).text, /unknown tool/);
  const r = await rt.callTool('fake_research', { prompt: 'x' });
  assert.equal(r.isError, true);
  assert.match(r.text, /not found in PATH — install the Fake CLI or point FAKE_BIN/);
});

test('boundedRetry retries once on empty output and skips deterministic failures', async () => {
  let n = 0;
  const r = await boundedRetry(async () => { n++; return n === 1 ? '' : 'second'; }, { delayMs: 1 });
  assert.equal(r, 'second');
  assert.equal(n, 2);
  let m = 0;
  await assert.rejects(boundedRetry(async () => { m++; throw new Error('quota exhausted'); }, { skipIf: (e) => /quota/.test(e.message), delayMs: 1 }));
  assert.equal(m, 1);
});

test('an adapter that refuses the call surfaces isError and records "error" in the status feed', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const r = await rt.callTool('fake_refuse', {});
  assert.equal(r.isError, true);
  assert.match(r.text, /"prompt" is required/);
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'error');
  assert.match(snap.lastEvent.error, /"prompt" is required/);
});

test('a partial result is a successful answer that says so: status ok, isError false, partial in the feed', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const r = await rt.callTool('fake_partial', {});
  assert.equal(r.isError, undefined, 'a hard-killed run that produced text is not an MCP error');
  assert.match(r.text, /^half an answer/);
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok');
  assert.equal(snap.lastEvent.partial, true);
  assert.deepEqual(snap.lastEvent.usage, { out: 2 }, 'usage and partial travel together');
  const line = readFileSync(join(dir, 'fleet-log.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse).at(-1);
  assert.equal(line.event, 'end');
  assert.equal(line.partial, true);
  // …and a normal answer carries no `partial` key at all.
  const plain = createUnitRuntime(fakeUnit(), { env: e });
  await plain.callTool('fake_refuse', {});
  assert.equal('partial' in JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8')).lastEvent, false);
});

test('defineUnit keeps an `instructions` line and defaults it to empty', () => {
  assert.equal(fakeUnit().instructions, '');
  assert.equal(fakeUnit({ instructions: 'This unit: Fake.' }).instructions, 'This unit: Fake.');
});

// --- the `local` kind and the result id -------------------------------------

test('defineUnit knows the `local` kind and still demands a run() for it', () => {
  assert.ok(TOOL_KINDS.has('local'));
  assert.throws(
    () => defineUnit({ name: 'x', bin: 'x', catalog, tools: [{ name: 't', description: 'd', inputSchema: {}, kind: 'local' }] }),
    /needs run/,
  );
  const u = defineUnit({ name: 'x', bin: 'x', catalog, tools: [{ name: 't', description: 'd', inputSchema: {}, kind: 'local', run: () => 'x' }] });
  assert.equal(u.tools[0].kind, 'local');
});

test('a `local` tool is answered in-process: no spawn in its ctx, no feed entry, and it answers while the unit is disabled', async () => {
  const { dir, env: e } = env({ units: { fake: { enabled: false, timeoutS: 42 } } });
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const r = await rt.callTool('fake_local', {});
  assert.equal(r.isError, undefined);
  assert.equal(r.text, 'local:42:no-spawn');
  // Never tracked: the feed only ever hears from tools that spawn a CLI.
  assert.equal(existsSync(join(dir, 'fleet-log.ndjson')), false);
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.deepEqual(snap.active, []);
  assert.equal(snap.lastEvent, null);
  // …while the spawning tools of the same disabled unit still refuse.
  assert.match((await rt.callTool('fake_research', { prompt: 'x' })).text, /disabled in the fleet config/);
});

test('makeResultId: a sortable <stamp>-<pid>-<seq>, and the runtime counts its own', async () => {
  assert.equal(makeResultId(1, new Date('2026-09-08T14:25:01.123Z')), `20260908T142501Z-${process.pid}-1`);
  assert.match(makeResultId(7), /^\d{8}T\d{6}Z-\d+-\d+$/); // P2's RESULT_ID_RE
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  await rt.callTool('fake_wait', { ms: 1 });
  await rt.callTool('fake_wait', { ms: 1 });
  const lines = readFileSync(join(dir, 'fleet-log.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const ids = lines.filter((l) => l.event === 'start').map((l) => l.resultId);
  assert.equal(ids.length, 2);
  assert.match(ids[0], /-1$/);
  assert.match(ids[1], /-2$/);
  assert.notEqual(ids[0], ids[1]);
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.resultId, ids[1], 'the same id closes the pair');
});

// --- progress ---------------------------------------------------------------

test('progress: only with a token, every progressEveryMs, elapsed seconds, and nothing after the response', async () => {
  const notes = [];
  const rt = createUnitRuntime(fakeUnit(), { ...env(null), progressEveryMs: 20 });
  const call = {
    id: 1, progressToken: 'tok-1', signal: new AbortController().signal,
    notify: (m, p) => notes.push([m, p]),
  };
  const r = await rt.callTool('fake_wait', { ms: 130 }, call);
  assert.equal(r.text, 'waited');
  assert.ok(notes.length >= 3, `expected several progress notifications, got ${notes.length}`);
  assert.equal(notes[0][0], 'notifications/progress');
  assert.equal(notes[0][1].progressToken, 'tok-1');
  assert.equal(typeof notes[0][1].progress, 'number');
  assert.equal('total' in notes[0][1], false, 'the end of a vendor run is unknown by construction');
  assert.match(notes[0][1].message, /^fake fake_wait running · \d+s$/);
  const seen = notes.length;
  await new Promise((res) => setTimeout(res, 80));
  assert.equal(notes.length, seen, 'the ticker is cleared when the call finishes');
  // No token: nothing is sent at all.
  const quiet = [];
  await rt.callTool('fake_wait', { ms: 80 }, { id: 2, progressToken: null, notify: (m, p) => quiet.push([m, p]) });
  assert.equal(quiet.length, 0);
  // And a call with no context at all is still a normal call.
  assert.equal((await rt.callTool('fake_wait', { ms: 1 })).text, 'waited');
  assert.equal(PROGRESS_EVERY_MS, 30000);
});

// --- cancellation and the result record -------------------------------------

/**
 * fake_cancel's two files, and a cancel that fires once the child has
 * OBSERVABLY started — never on a timer. `release` then lets the child end on
 * its own, which is what a `finish` run waits for. Returns the call's args and
 * the watch's stop.
 */
function cancelOnStart(c, { release = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cancel-'));
  const args = { started: join(dir, 'started'), go: join(dir, 'go') };
  const watch = setInterval(() => {
    if (!existsSync(args.started)) return;
    clearInterval(watch);
    c.abort();
    if (release) writeFileSync(args.go, '');
  }, 10);
  return { args, stop: () => clearInterval(watch) };
}

test('cancel `finish` (the default): the run is left alone, the answer stands, the feed says detached', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const c = new AbortController();
  // Cancelled mid-run, then released: the child ends on its own, after the cancel.
  const gate = cancelOnStart(c, { release: true });
  const r = await rt.callTool('fake_cancel', gate.args, { id: 1, signal: c.signal }).finally(gate.stop);
  assert.equal(r.text, 'killed=false;cancelled=false;signal=null', 'the child ran to the end');
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok', 'the outcome is what the run produced');
  assert.equal(snap.lastEvent.detached, true, '…but nobody is listening any more');
  assert.ok(snap.lastEvent.resultId);
});

test('cancel `kill`: the signal reaches the spawn, the group is reaped, the feed says cancelled', async () => {
  const { dir, env: e } = env({ units: { fake: { cancel: 'kill' } } });
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const c = new AbortController();
  const gate = cancelOnStart(c);
  const r = await rt.callTool('fake_cancel', gate.args, { id: 1, signal: c.signal }).finally(gate.stop);
  // signal=SIGKILL: the child died of the kill instead of running its course.
  assert.equal(r.text, 'killed=true;cancelled=true;signal=SIGKILL');
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'cancelled');
  assert.equal('detached' in snap.lastEvent, false, 'a killed run was not left to finish');
});

test('the progress ticker stops the moment the request is cancelled, even under `cancel: finish`', async () => {
  const notes = [];
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e, progressEveryMs: 20 });
  const c = new AbortController();
  const abort = setTimeout(() => c.abort(), 60);
  if (abort.unref) abort.unref();
  const p = rt.callTool('fake_wait', { ms: 400 }, {
    id: 1, progressToken: 'tok', signal: c.signal, notify: (m, params) => notes.push([m, params]),
  });
  await new Promise((res) => setTimeout(res, 140));
  const atAbort = notes.length;
  assert.ok(atAbort >= 1, 'the ticker did run before the cancel');
  // Under `finish` the run is deliberately left to end — but its client is gone,
  // so it must stop being told about it.
  assert.equal((await p).text, 'waited');
  assert.equal(notes.length, atAbort, 'no progress is sent for a request the client dropped');
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'ok');
  assert.equal(snap.lastEvent.detached, true);
});

test('ctx.signal reaches an adapter only under `cancel: kill`', async () => {
  const c = new AbortController();
  const finishing = createUnitRuntime(fakeUnit(), env(null));
  assert.equal((await finishing.callTool('fake_signal', {}, { signal: c.signal })).text, 'signal=no');
  const killing = createUnitRuntime(fakeUnit(), env({ units: { fake: { cancel: 'kill' } } }));
  assert.equal((await killing.callTool('fake_signal', {}, { signal: c.signal })).text, 'signal=yes');
  // …and a call with no context at all never sees one either.
  assert.equal((await killing.callTool('fake_signal', {})).text, 'signal=no');
});

test('createUnitRuntime({ cancel }) overrides the configured policy for that runtime alone', async () => {
  // doctor's probe owns a deadline of its own, and a deadline that does not
  // reach the child is one the child outlives. It builds its runtime with
  // `kill` whatever the operator configured — and changes nothing for the
  // unit servers, which pass no `cancel` at all.
  const { dir, env: e } = env({ units: { fake: { cancel: 'finish' } } });
  const killing = createUnitRuntime(fakeUnit(), { env: e, cancel: 'kill' });
  const c = new AbortController();
  const gate = cancelOnStart(c);
  const r = await killing.callTool('fake_cancel', gate.args, { id: 1, signal: c.signal }).finally(gate.stop);
  // signal=SIGKILL: the child died of the kill instead of running its course.
  assert.equal(r.text, 'killed=true;cancelled=true;signal=SIGKILL', 'the config said finish; this runtime kills');
  const snap = JSON.parse(readFileSync(join(dir, `status-fake-${process.pid}.json`), 'utf8'));
  assert.equal(snap.lastEvent.status, 'cancelled');
  // The adapter sees the signal it only ever gets under `kill`.
  assert.equal((await killing.callTool('fake_signal', {}, { signal: new AbortController().signal })).text, 'signal=yes');

  // …and the override goes both ways: a unit configured `kill` can be built to finish.
  const { env: e2 } = env({ units: { fake: { cancel: 'kill' } } });
  const finishing = createUnitRuntime(fakeUnit(), { env: e2, cancel: 'finish' });
  const c2 = new AbortController();
  const gate2 = cancelOnStart(c2, { release: true });
  assert.equal((await finishing.callTool('fake_cancel', gate2.args, { id: 2, signal: c2.signal }).finally(gate2.stop)).text, 'killed=false;cancelled=false;signal=null');

  // Anything that is not one of the two values is not an override at all.
  const configured = createUnitRuntime(fakeUnit(), { env: e2, cancel: 'nonsense' });
  const c3 = new AbortController();
  const gate3 = cancelOnStart(c3);
  assert.equal((await configured.callTool('fake_cancel', gate3.args, { id: 3, signal: c3.signal }).finally(gate3.stop)).text, 'killed=true;cancelled=true;signal=SIGKILL');
});

test('boundedRetry: an abort during the delay ends it and stops the retry instead of paying for a second run', async () => {
  const c = new AbortController();
  let n = 0;
  const abort = setTimeout(() => c.abort(), 30);
  if (abort.unref) abort.unref();
  const t0 = Date.now();
  await assert.rejects(boundedRetry(async () => { n++; return ''; }, { delayMs: 5000, signal: c.signal }), /cancelled/);
  assert.equal(n, 1, 'the second attempt never ran');
  assert.ok(Date.now() - t0 < 2000, 'the delay was cut short, not waited out');
  // An untouched signal changes nothing about the existing behaviour.
  let m = 0;
  const r = await boundedRetry(async () => { m++; return m === 1 ? '' : 'second'; }, { delayMs: 1, signal: new AbortController().signal });
  assert.equal(r, 'second');
  assert.equal(m, 2);
});

test('finish hands P2 the whole result record — once per finished spawn call, feed on or off', async () => {
  const records = [];
  const { env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e, onResult: (rec) => records.push(rec) });
  await rt.callTool('fake_research', { prompt: 'what is up', cwd: '/tmp/project' });
  assert.equal(records.length, 1);
  const rec = records[0];
  assert.deepEqual(Object.keys(rec).sort(), [
    'cwd', 'detached', 'durationMs', 'effort', 'endedAt', 'model', 'partial',
    'promptPreview', 'resultId', 'startedAt', 'status', 'text', 'tool', 'usage',
  ]);
  assert.equal(rec.tool, 'fake_research');
  assert.equal(rec.status, 'ok');
  assert.equal(rec.partial, false);
  assert.equal(rec.detached, false);
  assert.equal(rec.cwd, '/tmp/project');
  assert.equal(rec.promptPreview, 'what is up');
  assert.deepEqual(rec.usage, { out: 1 }, "the adapter's object, verbatim — the header decides what is writable");
  assert.match(rec.resultId, /^\d{8}T\d{6}Z-\d+-\d+$/);
  assert.match(rec.startedAt, /^\d{4}-\d\d-\d\dT/);
  assert.match(rec.endedAt, /^\d{4}-\d\d-\d\dT/);
  assert.ok(rec.durationMs >= 0);
  assert.match(rec.text, /^mode=read-only/);
  // Local and catalog tools are never spooled.
  await rt.callTool('fake_local', {});
  await rt.callTool('fake_models', {});
  assert.equal(records.length, 1);
  // A call refused before any spawn is still an answer someone may have lost.
  await rt.callTool('fake_research', { prompt: 'x', model: 'm-nope' });
  assert.equal(records.length, 2);
  assert.equal(records[1].status, 'error');
  assert.match(records[1].text, /unknown model "m-nope"/);
  assert.equal(records[1].cwd, '');
  assert.equal(records[1].usage, null, 'a refusal reported no tokens, and null is how it says so');
  // A partial answer says so, and the feed being OFF changes nothing here.
  const off = createUnitRuntime(fakeUnit(), { env: { ...e, OMELETTE_STATUS: '0' }, onResult: (rec2) => records.push(rec2) });
  await off.callTool('fake_partial', {});
  assert.equal(records.length, 3);
  assert.equal(records[2].partial, true);
  assert.equal(records[2].status, 'ok');
});

test('the reduced ctx of a `local` tool is exactly cfg, mode, log, catalog, home, usedModel — no signal, even under `cancel: kill`', async () => {
  let keys = null;
  const rt = createUnitRuntime(
    fakeUnit({
      tools: [
        {
          name: 'fake_keys', kind: 'local', description: 'd', inputSchema: { type: 'object', properties: {} },
          run: (_a, ctx) => { keys = Object.keys(ctx).sort().join(','); return 'ok'; },
        },
        { name: 'fake_models', kind: 'catalog', description: 'd', inputSchema: { type: 'object', properties: {} } },
      ],
    }),
    env({ units: { fake: { cancel: 'kill' } } }),
  );
  const c = new AbortController();
  c.abort();
  // A tool that never spawns has nothing to cancel, in either cancel mode.
  assert.equal((await rt.callTool('fake_keys', {}, { id: 1, signal: c.signal })).text, 'ok');
  // `usedModel` is present and is a no-op: an adapter helper shared with a
  // spawn tool may call it unconditionally, and a tool that never spawns
  // produces no record for it to reach.
  assert.equal(keys, 'catalog,cfg,home,log,mode,usedModel');
});

// ─── the result spool (P2) ───────────────────────────────────────────────────

test('every spawned answer is spooled BEFORE the response is sent, under the id the feed reports', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const handle = createHandler({ serverInfo: { name: 'omelette-fake', version: '0' }, tools: rt.tools, callTool: rt.callTool });
  // `res` is the object serve() is ABOUT to write to stdout: nothing has been
  // sent yet, and the answer is already on disk.
  const res = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'fake_research', arguments: { prompt: 'what is up' } } });
  const names = spooled(dir);
  assert.equal(names.length, 1);
  const { header, text } = readSpooled(dir, names[0]);
  assert.equal(header.unit, 'fake');
  assert.equal(header.tool, 'fake_research');
  assert.equal(header.status, 'ok');
  assert.equal(header.partial, false);
  assert.equal(header.detached, false);
  assert.equal(header.promptPreview, 'what is up');
  assert.ok(header.durationMs >= 0);
  assert.equal(text, res.result.content[0].text, 'the spooled text is the answer the client would have got');
  assert.equal(`${header.resultId}.md`, names[0]);
  const end = readFileSync(join(dir, 'fleet-log.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse).at(-1);
  assert.equal(end.event, 'end');
  assert.equal(end.resultId, header.resultId, 'the feed and the spool name the same run');
});

test('a partial answer is spooled as a partial ok', async () => {
  const { dir, env: e } = env(null);
  await createUnitRuntime(fakeUnit(), { env: e }).callTool('fake_partial', {});
  const h = readSpooled(dir, spooled(dir)[0]).header;
  assert.equal(h.status, 'ok');
  assert.equal(h.partial, true);
});

test('results: false writes nothing; the feed being off does not stop the spool', async () => {
  const off = env({ units: { fake: { results: false } } });
  await createUnitRuntime(fakeUnit(), { env: off.env }).callTool('fake_research', { prompt: 'x' });
  assert.deepEqual(spooled(off.dir), []);
  assert.equal(existsSync(join(off.dir, 'results')), false, 'not even the directory');

  const feedOff = env({ units: { fake: { status: false } } });
  await createUnitRuntime(fakeUnit(), { env: feedOff.env }).callTool('fake_research', { prompt: 'x' });
  assert.equal(spooled(feedOff.dir).length, 1, 'the spool is not the status feed');
  assert.equal(existsSync(join(feedOff.dir, `status-fake-${process.pid}.json`)), false);
});

test('a refusal before the spawn is an answer too — spooled as an error; a catalog read never is', async () => {
  const { dir, env: e } = env({ units: { fake: { mode: 'workspace-write' } } }, { OMELETTE_ALLOW_WRITE: 'fake' });
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  assert.equal((await rt.callTool('fake_research', { prompt: 'x', model: 'm-nope' })).isError, true);
  assert.equal((await rt.callTool('fake_research', { prompt: 'please git push this' })).isError, true);
  await rt.callTool('fake_models', {});
  const names = spooled(dir);
  assert.equal(names.length, 2, 'two refusals, and not the catalog read');
  for (const n of names) assert.equal(readSpooled(dir, n).header.status, 'error');

  const disabled = env({ units: { fake: { enabled: false } } });
  const dis = createUnitRuntime(fakeUnit(), { env: disabled.env });
  assert.equal((await dis.callTool('fake_research', { prompt: 'x' })).isError, true);
  const one = spooled(disabled.dir);
  assert.equal(one.length, 1, 'a disabled unit still owes the caller an answer');
  assert.match(readSpooled(disabled.dir, one[0]).text, /disabled in the fleet config/);
  assert.equal(readSpooled(disabled.dir, one[0]).header.status, 'error');
});

test('a server prunes its spool at boot, so a lowered resultsKeep needs no call to take effect', () => {
  const { dir, env: e } = env({ units: { fake: { resultsKeep: 1 } } });
  const s = createResultStore({ home: dir, unit: 'fake' });
  for (let i = 1; i <= 3; i++) {
    s.write({ resultId: `20260908T142501Z-1-${i}`, tool: 'fake_research', status: 'ok', partial: false, detached: false,
      startedAt: '2026-09-08T14:25:01.000Z', endedAt: `2026-09-08T14:4${i}:00.000Z`, durationMs: 1, text: 'x' });
  }
  assert.equal(spooled(dir).length, 3);
  createUnitRuntime(fakeUnit(), { env: e });
  assert.deepEqual(spooled(dir), ['20260908T142501Z-1-3.md']);
});

test('every unit gets a <unit>_result tool: local, advertised once, never spooled', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  const names = rt.tools.map((t) => t.name);
  assert.equal(names.filter((n) => n === 'fake_result').length, 1);
  const t = rt.tools.find((x) => x.name === 'fake_result');
  assert.equal(t.kind, undefined, 'tools/list shape: no kind, no run');
  assert.equal(t.run, undefined);
  assert.deepEqual(Object.keys(t.inputSchema.properties), ['id']);
  assert.equal(t.inputSchema.required, undefined, 'id is optional');
  const empty = await rt.callTool('fake_result', {});
  assert.equal(empty.isError, true);
  assert.match(empty.text, /result spool is empty/);
  assert.deepEqual(spooled(dir), [], 'a local tool is never spooled');
});

test('<unit>_result: no id gives the newest answer plus the last ten; an id gives that one', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  await rt.callTool('fake_research', { prompt: 'first' });
  await rt.callTool('fake_research', { prompt: 'second' });
  const names = spooled(dir);
  assert.equal(names.length, 2);
  const newest = readSpooled(dir, names.at(-1)).header;
  assert.equal(newest.promptPreview, 'second');

  const r = await rt.callTool('fake_result', {});
  assert.equal(r.isError, undefined);
  assert.match(r.text, /^---\nunit: fake\n/);
  assert.ok(r.text.includes(`resultId: ${newest.resultId}`));
  const [body, listing] = r.text.split('\n\nRecent results:\n');
  assert.ok(body.endsWith(readSpooled(dir, names.at(-1)).text), 'the whole answer, verbatim');
  const lines = listing.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], new RegExp(`^${newest.resultId}  fake_research  ok  \\d+ms  20\\d\\d-`));

  const one = await rt.callTool('fake_result', { id: newest.resultId });
  assert.equal(one.isError, undefined);
  assert.ok(one.text.includes(`resultId: ${newest.resultId}`));
  assert.doesNotMatch(one.text, /Recent results:/);
  // A blank id means "the newest", not "a broken id".
  assert.equal((await rt.callTool('fake_result', { id: '   ' })).isError, undefined);
});

test('<unit>_result without an id says so when another server process wrote the newest answer, and where it ran', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  await rt.callTool('fake_research', { prompt: 'mine', cwd: dir });
  assert.match((await rt.callTool('fake_result', {})).text, /^---\nunit: fake\n/, 'an answer of this process has nothing above it');

  const store = createResultStore({ home: dir, unit: 'fake' });
  const pid = process.pid + 1;
  const theirs = (seq, cwd) => ({
    resultId: `29990101T000000Z-${pid}-${seq}`, tool: 'fake_research', status: 'ok', cwd,
    startedAt: `2999-01-01T00:00:0${seq}.000Z`, endedAt: `2999-01-01T00:00:0${seq}.000Z`, promptPreview: 'theirs', text: 'their answer',
  });
  store.write(theirs(1, '/tmp/other project'));
  const other = (await rt.callTool('fake_result', {})).text;
  const [notice, ...rest] = other.split('\n');
  assert.equal(notice, `[fake: written by another server process (pid ${pid}) — another session's, or this one's before a restart; cwd: /tmp/other project]`);
  assert.equal(rest[0], '---', 'one line, then the answer as it always prints');
  // Asked for by its id, it is the answer the caller named: nothing above it.
  assert.match((await rt.callTool('fake_result', { id: theirs(1).resultId })).text, /^---\n/);

  store.write(theirs(2, ''));
  assert.equal((await rt.callTool('fake_result', {})).text.split('\n')[0], `[fake: written by another server process (pid ${pid}) — another session's, or this one's before a restart; no cwd recorded]`);
});

test('a server logs an invalid `contract` once at start, beside the contract it falls back to', () => {
  const { env: e } = env({ version: 1, contract: 'shrot' }, { OMELETTE_UPDATE_CHECK: '0' });
  const r = spawnSync(node, [join(ROOT, 'servers', 'codex.mjs')], { cwd: e.OMELETTE_HOME, env: e, input: '', encoding: 'utf8', timeout: 5000 });
  assert.equal(r.signal, null, r.stderr);
  assert.equal(r.stderr.split('fleet config: contract = "shrot" is invalid — ignored').length - 1, 1, r.stderr);
  assert.match(r.stderr, / · contract=(?:short|full) \((?!contract=)/);
});

test('<unit>_result refuses a bad id before it builds a path, in one line', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  await rt.callTool('fake_research', { prompt: 'x' });
  for (const id of ['../../../etc/passwd', 'nope', '20260908T142501Z-1', '20260908T142501Z-1-1/../x', 42]) {
    const r = await rt.callTool('fake_result', { id });
    assert.equal(r.isError, true, JSON.stringify(id));
    assert.equal(r.text.split('\n').length, 1, 'one line');
    assert.match(r.text, /is not a result id/);
  }
  const gone = await rt.callTool('fake_result', { id: '20260101T000000Z-1-1' });
  assert.equal(gone.isError, true);
  assert.match(gone.text, /no spooled result/);
  assert.equal(spooled(dir).length, 1, 'and none of that was spooled');
});

test('the spool is still readable with results: false — the switch stops writing, not fetching', async () => {
  const { dir, env: e } = env(null);
  await createUnitRuntime(fakeUnit(), { env: e }).callTool('fake_research', { prompt: 'x' });
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { fake: { results: false } } }));
  const r = await createUnitRuntime(fakeUnit(), { env: e }).callTool('fake_result', {});
  assert.equal(r.isError, undefined);
  assert.match(r.text, /^---\nunit: fake\n/);
});

test('an adapter that declares its own <unit>_result keeps it', () => {
  const base = fakeUnit();
  const own = fakeUnit({
    tools: [...base.tools, { name: 'fake_result', kind: 'catalog', description: 'mine', inputSchema: { type: 'object', properties: {} } }],
  });
  const rt = createUnitRuntime(own, env(null));
  const found = rt.tools.filter((x) => x.name === 'fake_result');
  assert.equal(found.length, 1);
  assert.equal(found[0].description, 'mine');
});

// ─── the model a result is filed under (P3 · spec 3a) ─────────────────────────

/** The fake unit plus one tool that reports the model it pinned itself. */
const pinningUnit = (id) => fakeUnit({
  tools: [
    ...fakeUnit().tools,
    {
      name: 'fake_pin', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
      run(_a, ctx) { ctx.usedModel(id); return `pinned=${id};ctx.model=${ctx.model}`; },
    },
  ],
});

/** The fake unit plus one tool that runs `body(ctx)` and answers 'ok'. */
const reportingUnit = (name, body) => fakeUnit({
  tools: [
    ...fakeUnit().tools,
    { name, kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} }, run(_a, ctx) { body(ctx); return 'ok'; } },
  ],
});

test('the spooled model: the explicit one, the configured one, the one the adapter pinned, else the vendor default', async () => {
  // Nothing anywhere. The header says so IN WORDS: an empty `model:` line told
  // a reader nothing, and these are exactly the runs whose model nobody could
  // name afterwards.
  const plain = env(null);
  await createUnitRuntime(fakeUnit(), { env: plain.env }).callTool('fake_research', { prompt: 'x' });
  assert.equal(readSpooled(plain.dir, spooled(plain.dir)[0]).header.model, '(vendor default)');

  // An explicit argument.
  const explicit = env(null);
  await createUnitRuntime(fakeUnit(), { env: explicit.env }).callTool('fake_research', { prompt: 'x', model: 'm-deep' });
  assert.equal(readSpooled(explicit.dir, spooled(explicit.dir)[0]).header.model, 'm-deep');

  // A configured default the catalog accepts.
  const configured = env({ units: { fake: { model: 'm-fast' } } });
  await createUnitRuntime(fakeUnit(), { env: configured.env }).callTool('fake_research', { prompt: 'x' });
  assert.equal(readSpooled(configured.dir, spooled(configured.dir)[0]).header.model, 'm-fast');

  // Nothing configured and the adapter pinned one itself — codex's case.
  const pinned = env(null);
  const r = await createUnitRuntime(pinningUnit('m-deep'), { env: pinned.env }).callTool('fake_pin', {});
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, 'pinned=m-deep;ctx.model=', 'a report never changes ctx.model');
  assert.equal(readSpooled(pinned.dir, spooled(pinned.dir)[0]).header.model, 'm-deep');
});

test('usedModel is a report, not an override: the caller wins, the first call wins, and junk is not a report', async () => {
  // An explicit model is what the caller asked for; an adapter cannot rename it.
  const over = env(null);
  const r = await createUnitRuntime(pinningUnit('m-deep'), { env: over.env }).callTool('fake_pin', { model: 'm-fast' });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(readSpooled(over.dir, spooled(over.dir)[0]).header.model, 'm-fast');

  // Idempotent: a retried run reports twice, and one call cannot end up with
  // two different answers about which model it used.
  const twice = env(null);
  await createUnitRuntime(reportingUnit('fake_twice', (ctx) => {
    ctx.usedModel('m-fast'); ctx.usedModel('m-deep'); ctx.usedModel('m-deep');
  }), { env: twice.env }).callTool('fake_twice', {});
  assert.equal(readSpooled(twice.dir, spooled(twice.dir)[0]).header.model, 'm-fast');

  // Anything that is not a non-empty string is not a report.
  const junk = env(null);
  await createUnitRuntime(reportingUnit('fake_junk', (ctx) => {
    for (const bad of ['', '   ', null, undefined, 42, { id: 'm-deep' }, ['m-deep'], () => 'm-deep']) ctx.usedModel(bad);
  }), { env: junk.env }).callTool('fake_junk', {});
  assert.equal(readSpooled(junk.dir, spooled(junk.dir)[0]).header.model, '(vendor default)');

  // A report is a FACT about the run, not a request: it is NOT checked against
  // the catalog. The id the CLI was actually told is the id worth filing.
  const unlisted = env(null);
  await createUnitRuntime(pinningUnit('m-unlisted-9'), { env: unlisted.env }).callTool('fake_pin', {});
  assert.equal(readSpooled(unlisted.dir, spooled(unlisted.dir)[0]).header.model, 'm-unlisted-9');
});

test('the status feed keeps its own model field, and a local tool gets a usedModel that does nothing', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(pinningUnit('m-deep'), { env: e });
  await rt.callTool('fake_pin', {});
  // Schema 1 is unchanged: `start` still records what the RUNTIME resolved,
  // which is nothing here, and `end` never carried a model at all. The
  // adapter's report reaches the spool and stops there.
  const lines = readFileSync(join(dir, 'fleet-log.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  assert.equal(lines.find((l) => l.event === 'start').model, null);
  assert.equal(rt.status.lastEvent.model, undefined);
  assert.equal(readSpooled(dir, spooled(dir)[0]).header.model, 'm-deep');

  // A `local` tool answers from disk. Its usedModel is a no-op, and calling it
  // is not an error an adapter has to guard against.
  const local = env(null);
  const lt = createUnitRuntime(fakeUnit({
    tools: [...fakeUnit().tools, {
      name: 'fake_localpin', kind: 'local', description: 'd', inputSchema: { type: 'object', properties: {} },
      run(_a, ctx) { ctx.usedModel('m-deep'); return 'ok'; },
    }],
  }), { env: local.env });
  assert.equal((await lt.callTool('fake_localpin', {})).text, 'ok');
  assert.deepEqual(spooled(local.dir), [], 'a local tool is still never spooled');
});

test('`<unit>_result` hands back exactly the string the spool file carries', async () => {
  const { dir, env: e } = env(null);
  const rt = createUnitRuntime(fakeUnit(), { env: e });
  await rt.callTool('fake_research', { prompt: 'x' });
  const body = readFileSync(join(spoolDir(dir), spooled(dir)[0]), 'utf8');
  assert.match(body, /\nmodel: \(vendor default\)\n/);
  const back = await rt.callTool('fake_result', {});
  assert.equal(back.isError, undefined, back.text);
  // The tool re-renders the file it just read, so the two cannot drift — and
  // `omelette-fleet results <unit> <id>` renders the same expression over the
  // same file (bin/omelette-fleet.mjs, cmdResults).
  assert.ok(back.text.startsWith(body), 'the tool answers with the file, verbatim, then the listing');
  assert.match(back.text, /\nmodel: \(vendor default\)\n/);
});

/** The fake unit plus one tool that reports the usage a vendor would. */
const countingUnit = (usage) => fakeUnit({
  tools: [
    ...fakeUnit().tools,
    {
      name: 'fake_tokens', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
      run: () => ({ text: 'counted', usage }),
    },
  ],
});

test('the tokens an adapter reports reach the spooled record, the feed, and nothing else', async () => {
  // Codex's shape: all four counts.
  const codexLike = env(null);
  await createUnitRuntime(countingUnit({ input: 60835, cachedInput: 45312, output: 236, reasoning: 103 }), { env: codexLike.env })
    .callTool('fake_tokens', {});
  const one = readSpooled(codexLike.dir, spooled(codexLike.dir)[0]);
  assert.deepEqual(one.header.usage, { input: 60835, output: 236, cachedInput: 45312, reasoning: 103 });
  assert.equal(one.text, 'counted');

  // A run whose CLI reported nothing: no line, and no zero standing in for one.
  const silent = env(null);
  await createUnitRuntime(countingUnit(null), { env: silent.env }).callTool('fake_tokens', {});
  const name = spooled(silent.dir)[0];
  assert.equal(readSpooled(silent.dir, name).header.usage, undefined);
  assert.ok(!readFileSync(join(spoolDir(silent.dir), name), 'utf8').includes('usage:'));

  // And the status feed still gets the object it always got.
  const feed = env(null);
  const rt = createUnitRuntime(countingUnit({ input: 1, output: 2 }), { env: feed.env });
  await rt.callTool('fake_tokens', {});
  assert.deepEqual(rt.status.lastEvent.usage, { input: 1, output: 2 });
});

/** The fake unit plus one tool that spawns with whatever `wrap` / `outFd` the test hands it. */
const wrappingUnit = (spawnExtra) => fakeUnit({
  tools: [
    ...fakeUnit().tools,
    {
      name: 'fake_wrap', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
      async run(_a, ctx) {
        const r = await ctx.spawn({ args: ['-e', 'console.log(process.argv.slice(1).join(" "))'], hardKillMs: 5000, ...spawnExtra() });
        return r.stdout.trim() || '(nothing on stdout)';
      },
    },
  ],
});

test('wrap receives the located CLI and the call\'s args, and its command is what runs', async () => {
  let seen;
  let wrap = (exe, a) => { seen = { exe, a }; return { bin: exe, args: [...a, 'x', 'y'] }; };
  const rt = createUnitRuntime(wrappingUnit(() => ({ wrap })), env(null));
  const r = await rt.callTool('fake_wrap', {});
  assert.equal(r.isError, undefined, r.text);
  assert.equal(r.text, 'x y');
  assert.equal(seen.exe, node);
  assert.deepEqual(seen.a, ['-e', 'console.log(process.argv.slice(1).join(" "))']);
  wrap = () => ({ bin: 7 });
  const bad = await rt.callTool('fake_wrap', {});
  assert.equal(bad.isError, true);
  assert.match(bad.text, /wrap must return \{ bin, args \}/);
});

test('a wrap that throws is a rejection of ctx.spawn, not a throw', async () => {
  const rt = createUnitRuntime(fakeUnit({
    tools: [...fakeUnit().tools, {
      name: 'fake_wrap_throws', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
      run(_a, ctx) {
        return ctx.spawn({ args: [], wrap: () => { throw new Error('boom'); } }).then(() => 'resolved', (e) => `rejected ${e.message}`);
      },
    }],
  }), env(null));
  assert.equal((await rt.callTool('fake_wrap_throws', {})).text, 'rejected boom');
});

test('outFd passes through ctx.spawn', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'unit-outfd-')), 'out.txt');
  const fd = openSync(f, 'wx', 0o600);
  const rt = createUnitRuntime(fakeUnit({
    tools: [...fakeUnit().tools, {
      name: 'fake_outfd', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} },
      async run(_a, ctx) {
        const r = await ctx.spawn({ args: ['-e', "process.stdout.write('o\\n');process.stderr.write('e\\n')"], hardKillMs: 5000, outFd: fd });
        return `stdout=${JSON.stringify(r.stdout)}`;
      },
    }],
  }), env(null));
  try {
    const r = await rt.callTool('fake_outfd', {});
    assert.equal(r.text, 'stdout=""');
  } finally { closeSync(fd); }
  assert.equal(readFileSync(f, 'utf8'), 'o\ne\n');
});

test('a tool\'s modelKey: an unnamed model comes from that key, not from model', async () => {
  const keyedUnit = () => fakeUnit({
    catalog: makeCatalog({ models: [{ id: 'm1' }, { id: 'm2' }] }),
    extraSchema: { testModel: { type: 'string', default: 'm2' } },
    tools: [
      { name: 'fake_keyed', kind: 'research', modelKey: 'testModel', description: 'd', inputSchema: { type: 'object', properties: {} }, run: (_a, ctx) => `model=${ctx.model}` },
      { name: 'fake_plain', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} }, run: (_a, ctx) => `model=${ctx.model}` },
    ],
  });
  const records = [];
  const { env: e } = env({ units: { fake: { model: 'm1' } } });
  const rt = createUnitRuntime(keyedUnit(), { env: e, onResult: (rec) => records.push(rec) });
  assert.equal((await rt.callTool('fake_keyed', {})).text, 'model=m2');
  assert.equal(records[0].model, 'm2');
  assert.equal((await rt.callTool('fake_plain', {})).text, 'model=m1');
  assert.equal((await rt.callTool('fake_keyed', { model: 'm1' })).text, 'model=m1');
  for (const t of rt.tools) assert.equal('modelKey' in t, false, `${t.name} shows its modelKey in tools/list`);

  // A configured value off the catalog: warned about under the key's own name, and no model.
  const off = createUnitRuntime(keyedUnit(), env({ units: { fake: { testModel: 'm-gone' } } }));
  const lines = [];
  const write = process.stderr.write;
  process.stderr.write = (chunk) => { lines.push(String(chunk)); return true; };
  let r;
  try { r = await off.callTool('fake_keyed', {}); } finally { process.stderr.write = write; }
  assert.equal(r.text, 'model=');
  assert.ok(lines.some((l) => l.includes('config: default testModel "m-gone" is not in the catalog — using the vendor default')), lines.join(''));

  assert.throws(() => fakeUnit({ tools: [{ name: 't', kind: 'research', modelKey: 7, description: 'd', inputSchema: {}, run: () => '' }] }),
    /tool "t" has a modelKey that is not a string/);
});

test('a tool\'s modelKey must name a config key of the unit', () => {
  const withKey = (modelKey) => fakeUnit({
    extraSchema: { testModel: { type: 'string', default: '' } },
    tools: [{ name: 't', kind: 'research', modelKey, description: 'd', inputSchema: {}, run: () => '' }],
  });
  for (const bad of ['ghost', '']) assert.throws(() => withKey(bad), /tool "t" has a modelKey ".*" that is no config key of the unit/, JSON.stringify(bad));
  assert.doesNotThrow(() => withKey('model'));
  assert.doesNotThrow(() => withKey('testModel'));
});

/* ── Debt C5 ─────────────────────────────────────────────────────────────── */

/** Everything written to stderr while `fn` runs, as one string. */
async function stderrOf(fn) {
  const write = process.stderr.write;
  let out = '';
  process.stderr.write = (chunk) => { out += chunk; return true; };
  try { await fn(); } finally { process.stderr.write = write; }
  return out;
}

const oneTool = (run, overrides = {}) => fakeUnit({
  tools: [{ name: 'fake_one', kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} }, run }], ...overrides,
});

test('ctx.retry says on one line what the first attempt failed with, before it waits', async () => {
  let n = 0;
  const run = (_a, ctx) => ctx.retry(async () => { n++; if (n === 1) throw new Error('the backend\nhung up'); return 'second'; }, { delayMs: 1 });
  const rt = createUnitRuntime(oneTool(run), env(null));
  let r;
  const err = await stderrOf(async () => { r = await rt.callTool('fake_one', {}); });
  assert.equal(r.text, 'second');
  assert.equal(err.split('\n').filter((l) => /the backend.*hung up/.test(l)).length, 1, err);
});

test('boundedRetry: a cancel during the wait rejects with `cancelled` and the first error; the line was logged by then', async () => {
  const c = new AbortController();
  const lines = [];
  let n = 0;
  const log = (m) => { lines.push(m); setImmediate(() => c.abort()); };
  await assert.rejects(
    boundedRetry(async () => { n++; throw new Error('the backend hung up'); }, { delayMs: 60_000, signal: c.signal, log }),
    /^Error: cancelled\b.*the backend hung up/,
  );
  assert.equal(n, 1);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /the backend hung up/);
});

test('a run whose directory is gone is not tried again: a second attempt cannot find it either', async () => {
  let n = 0;
  const { dir, env: e } = env(null);
  const run = (_a, ctx) => ctx.retry(async () => { n++; return (await ctx.spawn({ args: ['-e', ''], cwd: join(dir, 'gone') })).stdout; }, { delayMs: 1 });
  const r = await createUnitRuntime(oneTool(run), { env: e }).callTool('fake_one', {});
  assert.equal(r.isError, true);
  assert.ok(r.text.includes(join(dir, 'gone')), r.text);
  assert.equal(n, 1);
});

test('after shutdown a call still unwinding starts no other process: a pipeline\'s next stage would outlive the server', async () => {
  const { dir, env: e } = env(null);
  const [ready, second] = [join(dir, 'ready'), join(dir, 'second')];
  let rt;
  const run = async (_a, ctx) => {
    const first = ctx.spawn({ args: ['-e', `require('fs').writeFileSync(${JSON.stringify(ready)}, ''); setTimeout(() => {}, 10000)`] });
    const poll = setInterval(() => { if (existsSync(ready)) { clearInterval(poll); rt.shutdown(); } }, 10);
    await first;
    return (await ctx.spawn({ args: ['-e', `require('fs').writeFileSync(${JSON.stringify(second)}, '')`] })).stdout;
  };
  rt = createUnitRuntime(oneTool(run), { env: e });
  const r = await rt.callTool('fake_one', {});
  assert.equal(existsSync(second), false, 'the second stage ran');
  assert.equal(r.isError, true);
});

test('a call the server\'s shutdown ends is not spooled as an answer, with the status feed off as with it on', { timeout: 30_000 }, async () => {
  for (const status of [true, false]) {
    const { dir, env: e } = env({ units: { fake: { status } } }, { OMELETTE_UPDATE_CHECK: '0' });
    const hung = join(dir, 'hung');
    const script = join(dir, 'server.mjs');
    writeFileSync(script, [
      `import { defineUnit, startUnit } from ${JSON.stringify(new URL('../core/unit.mjs', import.meta.url).href)};`,
      `import { makeCatalog } from ${JSON.stringify(new URL('../core/catalog.mjs', import.meta.url).href)};`,
      "const tool = (name, run) => ({ name, kind: 'research', description: 'd', inputSchema: { type: 'object', properties: {} }, run });",
      'startUnit(defineUnit({',
      "  name: 'fake', label: 'Fake', bin: process.execPath, catalog: makeCatalog({ models: [{ id: 'm' }] }),",
      '  tools: [',
      "    tool('fake_big', async () => 'x'.repeat(4_000_000)),",
      `    tool('fake_hang', async (_a, ctx) => (await ctx.spawn({ args: ['-e', ${JSON.stringify(`require('fs').writeFileSync(${JSON.stringify(hung)}, ''); setTimeout(() => {}, 5000)`)}] })).stdout),`,
      '  ],',
      '}));',
    ].join('\n'));
    const server = spawn(node, [script], { cwd: dir, env: e, stdio: ['pipe', 'pipe', 'ignore'] });
    const kill = setTimeout(() => server.kill('SIGKILL'), 5000);
    const exited = new Promise((r) => { server.on('exit', (code, signal) => r({ code, signal })); });
    const until = async (check, what) => {
      for (const end = Date.now() + 5000; !check();) {
        assert.ok(Date.now() < end, what);
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    try {
      const call = (id, name) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } })}\n`);
      server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } })}\n`);
      call(1, 'fake_big'); // never read from the pipe: the server's exit waits for it up to a second, and the ended call unwinds meanwhile
      call(2, 'fake_hang');
      await until(() => existsSync(hung) && spooled(dir).length === 1, 'the first answer spooled and the second call running');
      server.kill('SIGTERM');
      assert.deepEqual(await exited, { code: 0, signal: null });
    } finally {
      clearTimeout(kill);
      server.kill('SIGKILL');
      server.stdout.destroy();
    }
    assert.deepEqual(spooled(dir).map((n) => readSpooled(dir, n).header.tool), ['fake_big'], `status: ${status}`);
  }
});

test('the warning for a configured model outside the catalog names what runs instead', async () => {
  const run = (_a, ctx) => `model=${ctx.model}`;
  const config = { units: { fake: { model: 'm-gone' } } };
  const warned = async (overrides, cfg = config) => (await stderrOf(() => createUnitRuntime(oneTool(run, overrides), env(cfg)).callTool('fake_one', {})))
    .split('\n').find((l) => l.includes('"m-gone" is not in the catalog')) || '';
  assert.match(await warned({}), /using the vendor default$/);
  assert.match(await warned({ pairedEffort: true }), /using the catalog head "m-fast"$/);
  // A unit whose ids carry their level (mistral) pins the head itself, and an effort may move it.
  const runsAs = ({ model, effort }) => ({ model: effort === 'low' ? 'm-deep' : model || 'm-fast', effort });
  assert.match(await warned({ runsAs }), /using the catalog head "m-fast"$/);
  assert.match(await warned({ runsAs }, { units: { fake: { model: 'm-gone', effort: 'low' } } }), /"m-deep"/);
  // A tool that runs something of its own says what; one that refuses the call itself says nothing here.
  const tool = (offCatalog) => ({ tools: [{ name: 'fake_one', kind: 'research', offCatalog, description: 'd', inputSchema: { type: 'object', properties: {} }, run }] });
  assert.match(await warned(tool('its own stages')), /using its own stages$/);
  assert.equal(await warned(tool('')), '');
  assert.equal(createUnitRuntime(oneTool(run, tool('x')), env(config)).tools.some((t) => 'offCatalog' in t), false, 'not in tools/list');
  assert.throws(() => oneTool(run, tool(7)), /tool "fake_one" has an offCatalog that is not a string/);
});
