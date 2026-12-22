// 2026-12-22 audit, wave 2, Task D: a work directory that cannot be removed never replaces the answer (mistral #1,
// core-runtime #6); an id a call names by its level is not moved by a configured effort (mistral #3); the spool record
// and the status feed name the model and the effort that ran (mistral #5). The repro half: test/audit-2-d-repro.test.mjs.
// The fake `vibe` is mistral.test.mjs's, cut to what these rows read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { releaseWorkDir, takeWorkDir } from '../core/spawn.mjs';
import { snapshotPath } from '../core/status.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const ROOT_USER = !!process.getuid && process.getuid() === 0; // root enters a mode-000 directory
const BASE = mkdtempSync(join(tmpdir(), 'omelette-audit-2-d-'));
const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { appendFileSync, chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'appendFileSync(sc.record, JSON.stringify({ model: opt("--model"), tmp: process.env.TMPDIR }) + "\\n");',
  'writeFileSync(join(opt("--output-dir"), "export.json"), JSON.stringify(sc.export).replaceAll("$MODEL", opt("--model")));',
  // What a CLI may leave in its TMPDIR: a directory nobody can enter, holding a file.
  'if (sc.lock) { const d = join(process.env.TMPDIR, "left"); mkdirSync(d); writeFileSync(join(d, "f"), "x"); chmodSync(d, 0); }',
  'process.stdout.write(sc.answer);',
].join('\n'));

let n = 0;
function world({ config, extraEnv = {}, edit = () => {} } = {}) {
  const root = join(BASE, `w${++n}`);
  const fleet = join(root, 'home', '.omelette');
  const work = join(root, 'work');
  mkdirSync(fleet, { recursive: true });
  mkdirSync(work);
  if (config) writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { mistral: config } }));
  const record = join(root, 'record.jsonl');
  const scenario = {
    record,
    answer: 'finding: auth.js:1 · …',
    export: {
      outcome: 'finished', error: null, session_id: 's', usage: { input_tokens: 10, output_tokens: 2 }, cost_usd: 0, steps: 4,
      config: {
        active_model: '$MODEL', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enable_auto_approve: false,
        enabled_tools: ['read_file'], tools: { bash: { shell: join(fleet, 'vibe', 'review', 'shell.sh') } },
      },
    },
  };
  edit(scenario);
  const scenarioPath = join(root, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify(scenario));
  const env = { PATH: process.env.PATH, HOME: join(root, 'home'), OMELETTE_HOME: fleet, VIBE_BIN: process.execPath, ...extraEnv };
  const logs = [];
  const records = [];
  const running = []; // the feed's own entry for the call, read while it runs
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, {
        ...ctx,
        log: (m) => logs.push(m),
        spawn: (o) => {
          running.push(...JSON.parse(readFileSync(snapshotPath(fleet, 'mistral', process.pid), 'utf8')).active);
          return ctx.spawn({ ...o, hardKillMs: 5000, args: [FAKE, scenarioPath, ...o.args] });
        },
      }),
    } : t)),
  }, { env, onResult: (r) => records.push(r) });
  const spawns = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  const review = (args = {}) => rt.callTool('mistral_security_review', { prompt: 'find the auth bug', cwd: work, ...args });
  return { fleet, logs, records, running, spawns, review };
}

/* ── a cleanup that fails ─────────────────────────────────────────────────── */

/** The code a directory that cannot be emptied fails with: Node 26 on macOS reports the parent it then cannot remove. */
const NOT_EMPTIED = /EACCES|ENOTEMPTY/;

test('review: a spool that cannot be removed costs one log line, never the answer and never a second run', { skip: ROOT_USER }, async () => {
  const w = world({ edit: (s) => { s.lock = true; } });
  const r = await w.review();
  const spools = w.spawns().map((s) => s.tmp);
  try {
    assert.equal(r.isError, undefined, r.text);
    assert.ok(r.text.startsWith('finding: auth.js:1 · …\n\n_(vibe: '), r.text);
    assert.equal(spools.length, 1, 'the run is not bought twice');
    assert.equal(w.records[0].status, 'ok');
    const lines = w.logs.filter((l) => l.includes('not removed'));
    assert.equal(lines.length, 1, w.logs.join(' | '));
    assert.match(lines[0], new RegExp(`/review-[^ ]+ .*${NOT_EMPTIED.source}`));
  } finally {
    for (const d of spools) { if (existsSync(join(d, 'left'))) chmodSync(join(d, 'left'), 0o700); rmSync(d, { recursive: true, force: true }); }
  }
});

test('review: with the spool not removable, a refusal keeps its own text and is not run again', { skip: ROOT_USER }, async () => {
  const w = world({ edit: (s) => { s.lock = true; s.answer = ''; } });
  const r = await w.review();
  const spools = w.spawns().map((s) => s.tmp);
  try {
    assert.equal(r.text, 'Mistral error: mistral: produced no answer (outcome=finished, exit=0)');
    assert.equal(spools.length, 1);
  } finally {
    for (const d of spools) { if (existsSync(join(d, 'left'))) chmodSync(join(d, 'left'), 0o700); rmSync(d, { recursive: true, force: true }); }
  }
});

// The other units release with no `log` of their own: the line reaches stderr all the same.
test('releaseWorkDir throws at no caller: a directory it cannot empty is one stderr line naming the path and the code', { skip: ROOT_USER }, () => {
  const dir = takeWorkDir(join(BASE, 'work-'));
  const locked = join(dir, 'left');
  mkdirSync(locked);
  writeFileSync(join(locked, 'f'), 'x');
  chmodSync(locked, 0);
  const lines = [];
  const { write } = process.stderr;
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  try { assert.doesNotThrow(() => releaseWorkDir(dir)); } finally { process.stderr.write = write; chmodSync(locked, 0o700); }
  assert.equal(lines.length, 1, lines.join(''));
  assert.ok(lines[0].includes(dir) && NOT_EMPTIED.test(lines[0]) && lines[0].endsWith('\n'), lines[0]);
});

/* ── the id a call names, and what the record says ran ────────────────────── */

/** The one run of a call: the alias in argv, and the model and effort the running feed entry, its start line and the record carry. */
async function ran(w, args) {
  const r = await w.review(args);
  assert.equal(r.isError, undefined, r.text);
  assert.equal(w.spawns().length, 1);
  const start = readFileSync(join(w.fleet, 'fleet-log.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((e) => e.event === 'start');
  const [feed] = w.running;
  const [rec] = w.records;
  const id = w.spawns()[0].model.replace(/^omelette-/, '');
  assert.deepEqual({ feed: feed.model, start: start.model, record: rec.model }, { feed: id, start: id, record: id });
  assert.equal(feed.effort, rec.effort, 'the feed and the record name one effort');
  return `${id} ${rec.effort}`;
}

test('an id that states its level, named with no effort, runs as named, whatever effort the file or the env configures', async () => {
  assert.equal(await ran(world({ config: { effort: 'high' } }), { model: 'glm-5-3-low' }), 'glm-5-3-low low');
  assert.equal(await ran(world({ config: { effort: 'max' } }), { model: 'mistral-medium-3.5-off' }), 'mistral-medium-3.5-off off');
  assert.equal(await ran(world({ extraEnv: { MISTRAL_EFFORT: 'high' } }), { model: 'mistral-medium-3.5-off' }), 'mistral-medium-3.5-off off');
});

test('a family\'s plain id named with no effort states no level: the configured effort moves it, and the record says where', async () => {
  assert.equal(await ran(world({ config: { effort: 'low' } }), { model: 'glm-5-3' }), 'glm-5-3-low low');
});

test('an effort on the call moves the id it names, and a configured one the configured model; the record names where they landed', async () => {
  assert.equal(await ran(world({ config: { effort: 'high' } }), { model: 'glm-5-3-low', effort: 'max' }), 'glm-5-3-max max');
  assert.equal(await ran(world({ config: { model: 'glm-5-3', effort: 'low' } })), 'glm-5-3-low low');
  assert.equal(await ran(world({ config: { effort: 'low' } })), 'mistral-large-4-0-3-low low', 'the built-in model is the configured one');
  assert.equal(await ran(world(), { effort: 'low' }), 'mistral-large-4-0-3-low low');
});

test('the record says the level that ran, not the one asked for or built in', async () => {
  assert.equal(await ran(world()), 'mistral-large-4-0-3 high');
  assert.equal(await ran(world(), { model: 'glm-5-3-low' }), 'glm-5-3-low low', 'the built-in high is not what ran');
  assert.equal(await ran(world(), { model: 'glm-5-3', effort: 'medium' }), 'glm-5-3 high', 'a level the family lacks keeps the id at its own');
});

test('a call refused for its model or its effort is filed under what it asked', async () => {
  const w = world();
  assert.match((await w.review({ model: 'glm-9' })).text, /unknown model "glm-9"/);
  assert.match((await w.review({ model: 'glm-5-3-low', effort: 'ultra' })).text, /unknown effort "ultra"/);
  assert.equal(w.spawns().length, 0);
  assert.deepEqual(w.records.map((r) => [r.model, r.effort]), [['glm-9', 'high'], ['glm-5-3-low', 'ultra']]);
});
