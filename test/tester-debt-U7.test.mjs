// Debt plan, U7: the rows the task's own tests leave open. Every run is a fake
// `codex`; no vendor CLI is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import unit, { extractResult } from '../units/codex/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const line = (o) => JSON.stringify(o) + '\n';
const answer = (text) => line({ type: 'item.completed', item: { type: 'agent_message', text } })
  + line({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });

/** A runtime whose `codex` is node running `body` (argv in `args`, the -C directory in `cwd`). */
function fakeRuntime(body, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-u7-'));
  const fake = join(dir, 'fake-codex.mjs');
  writeFileSync(fake, [
    'import * as fs from "node:fs";',
    'import { join } from "node:path";',
    'const args = process.argv.slice(2);',
    'const cwd = args[args.indexOf("-C") + 1];',
    'process.stdin.resume();',
    'process.stdin.on("end", () => {',
    body,
    '});',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { timeoutS: 4, mode: 'workspace-write' } } }));
  const tools = unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t));
  const rt = createUnitRuntime({ ...unit, tools }, { env: { ...process.env, OMELETTE_HOME: dir, CODEX_BIN: process.execPath, ...env } });
  return { rt, dir };
}

test('codex_image: an image in the run directory dated before the run is not the artifact', async () => {
  const { rt } = fakeRuntime([
    'fs.writeFileSync(join(cwd, "old.png"), "PNG");',
    'const before = new Date(Date.now() - 3600000);',
    'fs.utimesSync(join(cwd, "old.png"), before, before);',
    `process.stdout.write(${JSON.stringify(answer('I could not generate the image.'))});`,
  ].join('\n'));
  const r = await rt.callTool('codex_image', { prompt: 'a red circle' });
  assert.equal(r.isError, true, r.text);
  assert.match(r.text, /finished without a saved image on disk/);
});

test('codex_image: the image the model names is the answer, not a reference it copied into the run directory after it', async () => {
  const { rt } = fakeRuntime([
    'fs.mkdirSync(join(cwd, "out"));',
    'fs.writeFileSync(join(cwd, "out", "cat.png"), "PNG");',
    'fs.writeFileSync(join(cwd, "reference.jpg"), "JPG");',
    'const later = new Date(Date.now() + 1000);',
    'fs.utimesSync(join(cwd, "reference.jpg"), later, later);',
    `process.stdout.write(${JSON.stringify(answer('Saved to @@'))}.replace('@@', join(cwd, 'out', 'cat.png')));`,
  ].join('\n'));
  const r = await rt.callTool('codex_image', { prompt: 'a cat like this one' });
  assert.equal(r.isError, undefined, r.text);
  assert.ok(r.text.endsWith(join('out', 'cat.png')), r.text);
});

test('codex_image: a directory named image.png is not the artifact — the image saved inside it is', async () => {
  const { rt } = fakeRuntime([
    'fs.mkdirSync(join(cwd, "image.png"));',
    'fs.writeFileSync(join(cwd, "image.png", "cat.png"), "PNG");',
    `process.stdout.write(${JSON.stringify(answer('done'))});`,
  ].join('\n'));
  const r = await rt.callTool('codex_image', { prompt: 'a cat' });
  assert.equal(r.isError, undefined, r.text);
  assert.ok(r.text.endsWith(join('image.png', 'cat.png')), r.text);
});

test('extractResult: a killed run names the failed turn over an error event, else the LAST error event', () => {
  const kill = (stdout) => () => extractResult({ stdout, stderr: '', code: null, killed: true }, { timeoutS: 3 });
  const early = line({ type: 'error', message: 'Reconnecting... 1/5' });
  const late = line({ type: 'error', message: 'You have hit your usage limit' });
  const failed = line({ type: 'turn.failed', error: { message: 'the model is not supported' } });
  const head = 'codex hard-killed after 3s (raise codex.timeoutS in the fleet config) — the CLI had reported: ';
  assert.throws(kill(early + late), { message: `${head}You have hit your usage limit` });
  assert.throws(kill(line({ type: 'turn.failed', error: { code: 'no_quota' } })), { message: `${head}{"code":"no_quota"}` });
  assert.throws(kill(failed + late), { message: `${head}the model is not supported` });
});

test('extractResult: a killed run that has an answer to return keeps it, without the reported-error clause', () => {
  const stdout = line({ type: 'error', message: 'You have hit your usage limit' })
    + line({ type: 'item.completed', item: { type: 'agent_message', text: 'ANSWER' } });
  const r = extractResult({ stdout, stderr: '', code: null, killed: true }, { timeoutS: 3 });
  assert.equal(r.text, 'ANSWER\n\n[codex: hard-killed after 3s — treat the answer as partial; raise codex.timeoutS in the fleet config]');
});

test('codex_code_review: write mode asked for with no cwd runs read-only and carries neither exclude key', async () => {
  const { rt, dir } = fakeRuntime([
    'fs.writeFileSync(join(import.meta.dirname, "argv.json"), JSON.stringify(args));',
    `process.stdout.write(${JSON.stringify(answer('reviewed'))});`,
  ].join('\n'), { OMELETTE_ALLOW_WRITE: 'codex' });
  const r = await rt.callTool('codex_code_review', { prompt: 'look' });
  assert.equal(r.isError, undefined, r.text);
  const argv = JSON.parse(readFileSync(join(dir, 'argv.json'), 'utf8'));
  assert.equal(argv[argv.indexOf('-s') + 1], 'read-only');
  assert.deepEqual(argv.filter((x) => /sandbox_workspace_write/.test(x)), []);
});
