/**
 * omelette-fleet :: test/gemini-allow-read.test.mjs
 * `gemini.allowRead`: the CLI knows the key from the unit's extraSchema, and a
 * run agy ended on a refused tool call says which list refused it. agy's own
 * advice there names the operator's settings.json, whose allow list no run of
 * the unit uses (what the argv carries: test/gemini-mode-pin.test.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const home = () => mkdtempSync(join(tmpdir(), 'omelette-gemini-allow-read-'));
const configure = (dir, gemini) => writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini } }));

/** The CLI in a home of its own, with no vendor CLI and no `claude` on its PATH. */
function cli(dir, ...args) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: dir, encoding: 'utf8', timeout: 60_000,
    env: { PATH: dir, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('show, set and doctor know gemini.allowRead: a boolean, off by default', () => {
  const dir = home();
  assert.match(cli(dir, 'show', 'gemini').out, /^\s+allowRead\s+false\s+default$/m);
  const refused = cli(dir, 'set', 'gemini.allowRead=~/docs');
  assert.equal(refused.code, 1);
  const s = cli(dir, 'set', 'gemini.allowRead=true');
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /gemini\.allowRead\s+false \[default\] → true \[file\]/);
  assert.match(cli(dir, 'show', 'gemini').out, /^\s+allowRead\s+true\s+file$/m);
  assert.match(cli(dir, 'doctor').out, /^\s+allowRead\s+true\s+file$/m);
  configure(dir, { allowRead: '~/docs' });
  assert.match(cli(dir, 'doctor').out, /gemini\.allowRead = "~\/docs" is invalid — ignored/);
});

/** agy's words for a refused call, in the two pieces it was seen to print (docs/SECURITY.md, Recommended agy allow-rules). */
const refusal = (tool) => `a tool required the "${tool}" permission that headless mode cannot prompt for. Add an allow-rule under permissions.allow in settings.json (e.g. ${tool}(<target>))`;
const OWN_LIST = ' — the unit runs agy under its own allow list: an allow-rule in settings.json changes nothing here';

/** The answer of one call whose every agy run ended with `run`. */
async function ended(run, { config = {}, env = {}, tool = 'gemini_research', args = { prompt: 'q' } } = {}) {
  const dir = home();
  configure(dir, { timeoutS: 30, ...config });
  const spawn = async () => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...run });
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath, OMELETTE_ALLOW_WRITE: '', ORION_ALLOW_GEMINI_MUTATE: '', ...env } },
  );
  const r = await rt.callTool(tool, tool === 'gemini_research' && env.OMELETTE_ALLOW_WRITE ? { ...args, cwd: dir } : args);
  assert.equal(r.isError, true, r.text);
  return r.text;
}

test('an empty run that was refused a file read names gemini.allowRead, whatever the exit code', async () => {
  const stderr = refusal('read_file');
  const said = `${stderr}${OWN_LIST}; set gemini.allowRead=true in the fleet config to let it read local files`;
  assert.equal(await ended({ stderr }), `Gemini error: agy produced no output: ${said}`);
  assert.equal(await ended({ stderr, code: 1 }), `Gemini error: agy exited 1: ${said}`);
});

test('with gemini.allowRead on, a refused file read is not told to turn it on', async () => {
  const stderr = refusal('read_file');
  assert.equal(await ended({ stderr }, { config: { allowRead: true } }),
    `Gemini error: agy produced no output: ${stderr}${OWN_LIST}; gemini.allowRead is on already, and a deny rule in settings.json still holds`);
});

test('an empty run that was refused any other tool says the list is the unit\'s, and names no key', async () => {
  const adviceAlone = refusal('command').replace(/^.*?\. /, '');
  const onReadFile = refusal('command').replace('command(<target>)', 'command(cat read_file.txt)');
  assert.match(onReadFile, /cat read_file/);
  for (const stderr of [refusal('command'), refusal('read_url'), adviceAlone, onReadFile]) {
    assert.equal(await ended({ stderr }), `Gemini error: agy produced no output: ${stderr}${OWN_LIST}`);
  }
});

test('a stderr that names no refused call is passed on as it is', async () => {
  assert.equal(await ended({ stderr: 'boom' }), 'Gemini error: agy produced no output: boom');
});

test('an accept-edits run is under the unit\'s own list too, and gemini.allowRead, which it does not take, is not advised', async () => {
  const stderr = refusal('read_file');
  const said = `Gemini error: agy produced no output: ${stderr}${OWN_LIST}`;
  assert.equal(await ended({ stderr }, { tool: 'gemini_image', args: { prompt: 'a cat' } }), said);
  for (const allowRead of [false, true]) {
    assert.equal(await ended({ stderr }, { config: { mode: 'workspace-write', allowRead }, env: { OMELETTE_ALLOW_WRITE: 'gemini' } }), said);
  }
});

test('a refused file read whose first sentence fell off the stderr tail still names gemini.allowRead', async () => {
  const stderr = refusal('read_file').replace('(<target>)', `(/${'a'.repeat(380)})`);
  // The error carries the last 500 characters: the advice is in them, the refusal's own sentence is not.
  assert.doesNotMatch(stderr.slice(-500), /"read_file" permission/);
  assert.match(stderr.slice(-500), /allow-rule under permissions\.allow/);
  assert.match(await ended({ stderr }), /changes nothing here; set gemini\.allowRead=true in the fleet config to let it read local files$/);
});
