import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

/** A runtime whose every spawn argv is recorded; each spawn answers a canned stage. `config` adds to the gemini block; `write` opens the ceiling. */
function recordingRuntime(config = {}, { write = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-gemini-mode-pin-'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { timeoutS: 30, ...config } } }));
  const env = { ...process.env, OMELETTE_HOME: dir, AGY_BIN: process.execPath, OMELETTE_ALLOW_WRITE: write ? 'gemini' : '', ORION_ALLOW_GEMINI_MUTATE: '' };
  const spawns = [];
  const stub = (o) => {
    spawns.push(o.args);
    const prompt = o.args[o.args.indexOf('-p') + 1];
    if (/Decompose the following research question/.test(prompt)) {
      return Promise.resolve({ stdout: JSON.stringify({ status: 'SUCCESS', response: '{"subquestions":["alpha"]}', structured_output: { subquestions: ['alpha'] } }), stderr: '', code: 0, signal: null, killed: false, capped: false });
    }
    return Promise.resolve({ stdout: JSON.stringify({ status: 'SUCCESS', response: '## Summary\nthe report' }), stderr: '', code: 0, signal: null, killed: false, capped: false });
  };
  const rt = createUnitRuntime(
    {
      ...unit,
      tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: stub }) } : t)),
    },
    { env },
  );
  return { rt, spawns };
}

/** Assert the argv holds one `--settings`, the unit's whole session object with `allow` as its allow list, and no `--mode`. */
function assertPinned(argv, allow) {
  assert.equal(argv.filter((x) => x === '--settings').length, 1, `one --settings in ${JSON.stringify(argv)}`);
  assert.deepEqual(JSON.parse(argv[argv.indexOf('--settings') + 1]), { agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { allow } });
  assert.ok(!argv.includes('--mode'), `--mode in ${JSON.stringify(argv)}`);
}

// The unit's own allow list replaces the operator's: without `permissions` in the session object every rule of
// their settings.json ran in a research run (audit 3, gemini-unit #1).
for (const [config, allow] of [[{}, []], [{ allowRead: true }, ['read_file(*)']]]) {
  const under = `with ${JSON.stringify(config)}`;

  test(`a gemini_research spawn pins the Default agent mode and the allow list ${JSON.stringify(allow)} ${under}`, async () => {
    const { rt, spawns } = recordingRuntime(config);
    const r = await rt.callTool('gemini_research', { prompt: 'a question' });
    assert.ok(!r.isError, r.text);
    assert.equal(spawns.length, 1);
    assertPinned(spawns[0], allow);
  });

  test(`every gemini_deep_research stage spawn pins the Default agent mode and the allow list ${JSON.stringify(allow)} ${under}`, async () => {
    const { rt, spawns } = recordingRuntime(config);
    const r = await rt.callTool('gemini_deep_research', { question: 'why' });
    assert.ok(!r.isError, r.text);
    assert.equal(spawns.length, 3, 'decompose, one gather, the synthesis');
    for (const argv of spawns) assertPinned(argv, allow);
  });
}

/** Assert the argv holds `--mode accept-edits` and the unit's own settings: agy's defaults, no allow rule, no agent mode beside the flag. */
function assertAcceptEditsPinned(argv) {
  assert.equal(argv[argv.indexOf('--mode') + 1], 'accept-edits', JSON.stringify(argv));
  assert.equal(argv.filter((x) => x === '--settings').length, 1, `one --settings in ${JSON.stringify(argv)}`);
  assert.equal(argv[argv.indexOf('--settings') + 1], '{"toolPermission":"request-review","allowNonWorkspaceAccess":false,"permissions":{"allow":[]}}');
}

// Under accept-edits a saved `always-proceed` ran a command and a saved `allowNonWorkspaceAccess` wrote outside the cwd
// (agy 1.6.2, 2026-12-22). gemini.allowRead adds no rule to such a run.
test('a gemini_image spawn is accept-edits under the unit\'s own settings, with gemini.allowRead on too', async () => {
  const { rt, spawns } = recordingRuntime({ allowRead: true });
  await rt.callTool('gemini_image', { prompt: 'a cat' });
  assert.equal(spawns.length, 1);
  assertAcceptEditsPinned(spawns[0]);
});

test('a workspace-write research spawn is accept-edits under the unit\'s own settings, with gemini.allowRead on too', async () => {
  const { rt, spawns } = recordingRuntime({ mode: 'workspace-write', allowRead: true }, { write: true });
  await rt.callTool('gemini_research', { prompt: 'q', cwd: mkdtempSync(join(tmpdir(), 'omelette-gemini-ws-')) });
  assert.equal(spawns.length, 1);
  assertAcceptEditsPinned(spawns[0]);
});

const READ_ONLY_PREAMBLE = 'You are a read-only research assistant. Work from what this prompt gives you and the files it names; use web search when the question needs it — no tool here opens one exact page. Do NOT run terminal commands, they are unavailable. Do NOT run git, deploy, publish, or modify project files. Answer in plain text.';
const EDIT_PREAMBLE = 'You may edit files inside your working directory and nowhere else. Do NOT run terminal commands, they are unavailable. Do NOT run git, deploy or publish. Say which files you changed. Answer in plain text.';

test('a research run is told what its mode lets it do: read-only, or edits inside its directory', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'omelette-gemini-ws-'));
  for (const [write, preamble] of [[false, READ_ONLY_PREAMBLE], [true, EDIT_PREAMBLE]]) {
    const { rt, spawns } = recordingRuntime({ mode: 'workspace-write' }, { write });
    await rt.callTool('gemini_research', { prompt: 'the question', cwd });
    assert.equal(spawns[0][spawns[0].indexOf('-p') + 1], `${preamble}\n\nthe question`);
  }
});
