/**
 * orphans B, tester's rows (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, B): what test/orphans-workdirs.test.mjs
 * leaves open — SIGHUP, two calls in flight, an image run and a deep-research run cut by a signal, a caller's cwd for every
 * unit that takes one, a call that ends by itself (research: gone and unlisted; image: kept and unlisted), a directory that
 * cannot be removed. Fake vendor CLIs only; every server runs in its own scratch world.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import geminiUnit from '../units/gemini/adapter.mjs';
import codexUnit from '../units/codex/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { releaseWorkDir, removeWorkDirs, takeWorkDir } from '../core/spawn.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEADLINE_MS = 10_000;

async function until(check, what) {
  const end = Date.now() + DEADLINE_MS;
  let v;
  while (Date.now() < end) {
    try { v = check(); } catch { v = undefined; }
    if (v) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out after ${DEADLINE_MS} ms waiting for ${what}`);
}
function within(promise, what) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`timed out after ${DEADLINE_MS} ms waiting for ${what}`)), DEADLINE_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}
const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } };

/** A fake CLI that records {pid, dir} to `recDir/<pid>.json` (dir = its cwd or $TMPDIR), optionally saves `file` into its cwd, then sleeps. */
function sleepingCli(path, recDir, { from = 'cwd', image = '' } = {}) {
  writeFileSync(path, [
    `#!${process.execPath}`,
    "const fs = require('fs'); const p = require('path');",
    `const dir = ${from === 'tmpdir' ? 'process.env.TMPDIR' : 'process.cwd()'};`,
    image ? `fs.writeFileSync(p.join(process.cwd(), ${JSON.stringify(image)}), 'PNG');` : '',
    `fs.writeFileSync(p.join(${JSON.stringify(recDir)}, process.pid + '.tmp'), JSON.stringify({ pid: process.pid, dir }));`,
    `fs.renameSync(p.join(${JSON.stringify(recDir)}, process.pid + '.tmp'), p.join(${JSON.stringify(recDir)}, process.pid + '.json'));`,
    'setTimeout(() => {}, 60000);',
  ].join('\n'));
  chmodSync(path, 0o755);
}

const BIN_ENV = { gemini: 'AGY_BIN', codex: 'CODEX_BIN', grok: 'GROK_BIN', mistral: 'VIBE_BIN' };

/** `unit`'s server in a scratch world with `calls` ([{ tool, args(base) }]) sent at once; its fake CLI sleeps. */
function start(unit, calls, cli = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-t2-')));
  for (const d of ['home', 'tmp', 'project', 'rec']) mkdirSync(join(base, d));
  const recDir = join(base, 'rec');
  sleepingCli(join(base, 'fake'), recDir, cli);
  const env = { PATH: process.env.PATH, HOME: join(base, 'home'), TMPDIR: join(base, 'tmp'), OMELETTE_HOME: base, OMELETTE_UPDATE_CHECK: '0', [BIN_ENV[unit]]: join(base, 'fake') };
  const child = spawn(process.execPath, [join(ROOT, 'servers', `${unit}.mjs`)], { env, cwd: base, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stdout.on('data', () => {});
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (c) => { stderr += c; });
  child.stdin.on('error', () => {});
  child.on('error', () => {});
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })}\n`);
  calls.forEach((c, i) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i + 2, method: 'tools/call', params: { name: c.tool, arguments: c.args(base) } })}\n`));
  const records = () => readdirSync(recDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(recDir, f), 'utf8')));
  return { base, child, exited, records, get stderr() { return stderr; } };
}

async function cut(s, n, signal) {
  const fakes = await until(() => { const r = s.records(); return r.length >= n ? r : null; }, `${n} fake CLI(s) to start`);
  for (const f of fakes) assert.ok(existsSync(f.dir), `exists during the call: ${f.dir}`);
  process.kill(s.child.pid, signal);
  assert.deepEqual(await within(s.exited, `the server to exit on ${signal}`), { code: 0, signal: null });
  return fakes;
}
const reap = (s) => { try { s.child.kill('SIGKILL'); } catch { /* gone */ } for (const f of s.records()) killQuietly(f.pid); };

test('SIGHUP during gemini_research: the work directory is gone when the server has exited', { timeout: 25_000 }, async () => {
  const s = start('gemini', [{ tool: 'gemini_research', args: () => ({ prompt: 'q' }) }]);
  try {
    const [f] = await cut(s, 1, 'SIGHUP');
    assert.equal(existsSync(f.dir), false, `left behind: ${f.dir}\n${s.stderr}`);
    assert.match(s.stderr, /shutdown: removed 1 work dir\(s\)/);
  } finally { reap(s); }
});

test('two calls in flight at SIGTERM (a research run and an image run): both directories go, both counted', { timeout: 25_000 }, async () => {
  const s = start('gemini', [
    { tool: 'gemini_research', args: () => ({ prompt: 'q' }) },
    { tool: 'gemini_image', args: () => ({ prompt: 'a cat' }) },
  ], { image: 'img.png' });
  try {
    const fakes = await cut(s, 2, 'SIGTERM');
    assert.equal(new Set(fakes.map((f) => f.dir)).size, 2);
    for (const f of fakes) assert.equal(existsSync(f.dir), false, `left behind: ${f.dir}\n${s.stderr}`);
    assert.match(s.stderr, /shutdown: removed 2 work dir\(s\)/);
  } finally { reap(s); }
});

for (const [unit, tool, name] of [['gemini', 'gemini_image', 'omelette-gemini-image-'], ['codex', 'codex_image', 'omelette-codex-image-']]) {
  test(`SIGTERM during ${tool}: a server told to stop removes the image directory with the run`, { timeout: 25_000 }, async () => {
    const s = start(unit, [{ tool, args: () => ({ prompt: 'a cat' }) }], { image: 'img.png' });
    try {
      const [f] = await cut(s, 1, 'SIGTERM');
      assert.ok(f.dir.includes(name), f.dir);
      assert.equal(existsSync(f.dir), false, `left behind: ${f.dir}\n${s.stderr}`);
    } finally { reap(s); }
  });
}

test('SIGTERM during gemini_deep_research: the shared directory of its stages is gone', { timeout: 25_000 }, async () => {
  const s = start('gemini', [{ tool: 'gemini_deep_research', args: () => ({ question: 'why' }) }]);
  try {
    const [f] = await cut(s, 1, 'SIGTERM');
    assert.match(f.dir, /omelette-gemini-research-/);
    assert.equal(existsSync(f.dir), false, `left behind: ${f.dir}\n${s.stderr}`);
    assert.match(s.stderr, /shutdown: removed 1 work dir\(s\)/);
  } finally { reap(s); }
});

for (const [unit, tool] of [['codex', 'codex_research'], ['grok', 'grok_research']]) {
  test(`SIGTERM during ${tool} with the caller's cwd: it stays, and nothing is counted as removed`, { timeout: 25_000 }, async () => {
    const s = start(unit, [{ tool, args: (base) => ({ prompt: 'q', cwd: join(base, 'project') }) }]);
    try {
      const [f] = await cut(s, 1, 'SIGTERM');
      assert.equal(f.dir, join(s.base, 'project'));
      assert.equal(existsSync(join(s.base, 'project')), true);
      assert.doesNotMatch(s.stderr, /work dir/);
    } finally { reap(s); }
  });
}

test('SIGTERM during mistral_security_review: the caller\'s directory stays, only the review spool goes', { timeout: 25_000 }, async () => {
  const s = start('mistral', [{ tool: 'mistral_security_review', args: (base) => ({ prompt: 'review', cwd: join(base, 'project') }) }], { from: 'tmpdir' });
  try {
    const [f] = await cut(s, 1, 'SIGTERM');
    assert.equal(existsSync(f.dir), false, `left behind: ${f.dir}\n${s.stderr}`);
    assert.equal(existsSync(join(s.base, 'project')), true);
    assert.match(s.stderr, /shutdown: removed 1 work dir\(s\)/);
  } finally { reap(s); }
});

// --- in-process: a call that ends by itself, and a shutdown over a directory that cannot go ---------------------------

const wrap = (unit, env, fake) => createUnitRuntime(
  { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
  { env },
);

test('a research call that ends by itself: its directory is gone and nothing is left listed; an image call: kept, and a later shutdown leaves it', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-t2-inproc-')));
  const fake = join(dir, 'fake-agy.mjs');
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    `writeFileSync(join(${JSON.stringify(dir)}, "cwd-" + Date.now() + "-" + process.pid), process.cwd());`,
    'if ((process.argv.join(" ")).includes("image generation")) writeFileSync(join(process.cwd(), "img.png"), "PNG");',
    'process.stdout.write(JSON.stringify({ status: "SUCCESS", response: "Saved it to " + join(process.cwd(), "img.png") }));',
  ].join('\n'));
  const rt = wrap(geminiUnit, { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath }, fake);
  const cwds = () => readdirSync(dir).filter((f) => f.startsWith('cwd-')).map((f) => readFileSync(join(dir, f), 'utf8'));
  const r = await rt.callTool('gemini_research', { prompt: 'q' });
  assert.ok(!r.isError, r.text);
  const [rdir] = cwds();
  assert.match(rdir, /omelette-gemini-research-/);
  assert.equal(existsSync(rdir), false);
  assert.equal(removeWorkDirs(), 0, 'a finished call is no longer listed');

  const img = await rt.callTool('gemini_image', { prompt: 'a cat' });
  assert.ok(!img.isError, img.text);
  assert.equal(readFileSync(img.text, 'utf8'), 'PNG');
  assert.equal(removeWorkDirs(), 0, 'a finished image call is no longer listed');
  rt.shutdown();
  assert.equal(existsSync(img.text), true, 'a shutdown after the image call returned must leave its artifact');
  rmSync(dirname(img.text), { recursive: true, force: true });
});

test('codex_image that ends by itself keeps its directory and is unlisted', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-t2-codex-')));
  const fake = join(dir, 'fake-codex.mjs');
  writeFileSync(fake, [
    'import { writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'let s=""; process.stdin.on("data", (c) => s += c).on("end", () => {',
    '  const args = process.argv.slice(2); const cwd = args[args.indexOf("-C") + 1];',
    '  writeFileSync(join(cwd, "image.png"), "PNG");',
    '  const line = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    '  line({ type: "item.completed", item: { type: "agent_message", text: join(cwd, "image.png") } });',
    '  line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });',
    '});',
  ].join('\n'));
  const rt = wrap(codexUnit, { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath }, fake);
  const r = await rt.callTool('codex_image', { prompt: 'a cat' });
  assert.ok(!r.isError, r.text);
  assert.equal(removeWorkDirs(), 0, 'unlisted after a normal return');
  rt.shutdown();
  assert.equal(readFileSync(r.text, 'utf8'), 'PNG');
  rmSync(dirname(r.text), { recursive: true, force: true });
});

test('removeWorkDirs and shutdown: one directory that cannot be removed does not stop the others and throws nothing', { skip: process.getuid && process.getuid() === 0 }, () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-t2-rm-')));
  const locked = join(base, 'locked');
  mkdirSync(locked);
  const a = takeWorkDir(join(base, 'a-'));
  const stuck = takeWorkDir(join(locked, 's-'));
  const b = takeWorkDir(join(base, 'b-'));
  const gone = takeWorkDir(join(base, 'g-'));
  rmSync(gone, { recursive: true });
  chmodSync(locked, 0o555);
  try {
    const rt = createUnitRuntime(geminiUnit, { env: { ...process.env, OMELETTE_HOME: base } });
    assert.doesNotThrow(() => rt.shutdown());
    assert.equal(existsSync(a), false);
    assert.equal(existsSync(b), false);
    assert.equal(existsSync(stuck), true, 'the unremovable one is still there');
    assert.equal(removeWorkDirs(), 0, 'and the registry was cleared by the shutdown, not retried');
  } finally {
    chmodSync(locked, 0o755);
    releaseWorkDir(stuck);
    rmSync(base, { recursive: true, force: true });
  }
});

test('grok_research, codex_research and gemini_deep_research that end by themselves: each directory is gone and nothing is left listed', async () => {
  const { default: grokUnit } = await import('../units/grok/adapter.mjs');
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-t2-done-')));
  const seen = join(dir, 'seen.log');
  const record = `require("fs").appendFileSync(${JSON.stringify(seen)}, process.cwd() + "\\n");`;
  const grokFake = join(dir, 'fake-grok.cjs');
  writeFileSync(grokFake, [record,
    'process.stdout.write([JSON.stringify({ type: "system", subtype: "init", session_id: "s" }),',
    'JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "done", stop_reason: "end_turn" })].join("\\n") + "\\n");'].join('\n'));
  const codexFake = join(dir, 'fake-codex.cjs');
  writeFileSync(codexFake, [record, 'process.stdin.resume(); process.stdin.on("end", () => {',
    'const line = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    'line({ type: "item.completed", item: { type: "agent_message", text: "done" } });',
    'line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } }); });'].join('\n'));
  const agyFake = join(dir, 'fake-agy.cjs');
  writeFileSync(agyFake, [record,
    'const argv = process.argv.slice(2); const prompt = argv[argv.indexOf("-p") + 1] || "";',
    'const say = (r) => process.stdout.write(JSON.stringify({ status: "SUCCESS", response: r }));',
    'say(/Decompose the following/.test(prompt) ? JSON.stringify(["q one"]) : "a finding");'].join('\n'));
  const cases = [
    [grokUnit, { GROK_BIN: process.execPath }, grokFake, 'grok_research', { prompt: 'q' }, /omelette-grok-research-/],
    [codexUnit, { CODEX_BIN: process.execPath }, codexFake, 'codex_research', { prompt: 'q' }, /omelette-codex-research-/],
    [geminiUnit, { AGY_BIN: process.execPath }, agyFake, 'gemini_deep_research', { question: 'why' }, /omelette-gemini-research-/],
  ];
  const before = () => (existsSync(seen) ? readFileSync(seen, 'utf8').split('\n').filter(Boolean) : []);
  for (const [unit, bin, fake, tool, args, re] of cases) {
    const n = before().length;
    const rt = wrap(unit, { ...process.env, OMELETTE_HOME: dir, ...bin }, fake);
    const r = await rt.callTool(tool, args);
    assert.ok(!r.isError, `${tool}: ${r.text}`);
    const used = before().slice(n);
    assert.ok(used.length >= 1, `${tool}: the fake ran`);
    for (const d of new Set(used)) {
      assert.match(d, re);
      assert.equal(existsSync(d), false, `${tool}: left behind ${d}`);
    }
    assert.equal(removeWorkDirs(), 0, `${tool}: a finished call is no longer listed`);
  }
});
