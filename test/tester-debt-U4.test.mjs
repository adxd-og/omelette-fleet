/**
 * omelette-fleet :: test/tester-debt-U4.test.mjs
 * Tester's rows for debt plan U4 (what the Gemini unit says when a run goes wrong).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit, { interpretAgy } from '../units/gemini/adapter.mjs';
import { extractImagePath } from '../core/artifact.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const res = (over = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false, ...over });

test('a plain text that quotes a JSON object on a line of its own, with more text under it, is returned whole (U4 point 1)', () => {
  for (const object of ['{"status":"OK"}', '{"status":"ERROR","message":"bad token"}', '{"response":"hello"}', '{\n  "status": "FAILED",\n  "code": 5\n}']) {
    const text = `The endpoint answers with:\n${object}\nIf it does not, restart the service.`;
    assert.equal(interpretAgy(res({ stdout: text }), { timeoutS: 30 }).text, text);
  }
});

test('gemini_image with no file does not name its directory when the temp directory is under the home (U4 point 7)', async () => {
  const saved = { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR };
  const home = mkdtempSync(join(tmpdir(), 'omelette-debt-u4-home-'));
  const fleet = join(home, 'fleet');
  mkdirSync(fleet);
  mkdirSync(join(home, 'tmp'));
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30 } } }));
  process.env.HOME = home;
  process.env.TMPDIR = join(home, 'tmp');
  try {
    let stderrOf;
    const rt = createUnitRuntime(
      { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: async (o) => res({ stderr: stderrOf(o.cwd), code: 1 }) }) } : t)) },
      { env: { ...process.env, OMELETTE_HOME: fleet, AGY_BIN: process.execPath } },
    );
    // The second stderr is long enough that the 500-character tail begins inside the directory's own name.
    for (const stderr of [(cwd) => `cannot write ${cwd}/a.png`, (cwd) => `cannot write ${cwd}/a.png ${'y'.repeat(460)}`]) {
      stderrOf = stderr;
      const out = await rt.callTool('gemini_image', { prompt: 'a cat' });
      assert.equal(out.isError, true);
      assert.doesNotMatch(out.text, /gemini-image-/, out.text);
    }
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('sign-in: agy\'s host, or a URL under an empty envelope, is a failed sign-in; a cancelled run and a clean answer with no URL are not (U4 point 5)', () => {
  const read = (over) => () => interpretAgy(res(over), { timeoutS: 30 });
  const empty = JSON.stringify({ status: 'ERROR', response: '' });
  assert.throws(read({ stderr: 'open https://accounts.google.com/signin?x=1', code: 1 }), /run `agy` once and sign in/);
  assert.throws(read({ stdout: empty, stderr: 'open https://id.example/o/oauth2/auth?x=1', code: 1 }), /run `agy` once and sign in/);
  assert.throws(read({ stderr: 'Authentication required', code: null, killed: true, cancelled: true }), /^Error: agy cancelled by the client$/);
  const answer = 'Authentication required errors come from a missing token.';
  assert.equal(read({ stdout: answer })().text, answer);
});

test('extractImagePath: a file whose name holds a literal %20 is preferred over the decoded name beside it (U4 point 6)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-u4-pct-'));
  writeFileSync(join(dir, 'a b.png'), 'PNG');
  writeFileSync(join(dir, 'a%20b.png'), 'PNG');
  assert.equal(extractImagePath(`Saved ${join(dir, 'a%20b.png')}`), join(dir, 'a%20b.png'));
});

test('an accept-edits research run that was refused a file read is not told of gemini.allowRead, which it does not take (U4 point 4)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-debt-u4-edits-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { mode: 'workspace-write', timeoutS: 30 } } }));
  const spawned = [];
  const stdout = JSON.stringify({ status: 'SUCCESS', response: 'edited', denied_actions: ['read_file'] });
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: async (o) => { spawned.push(o); return res({ stdout }); } }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath, OMELETTE_ALLOW_WRITE: 'gemini' } },
  );
  const out = await rt.callTool('gemini_research', { prompt: 'q', cwd: dir });
  assert.ok(spawned[0].args.includes('accept-edits'));
  assert.equal(out.text, 'edited\n\n_(1 tool call was refused in this run: read_file)_');
});
