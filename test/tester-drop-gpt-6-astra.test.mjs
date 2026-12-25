/**
 * omelette-fleet :: test/tester-drop-gpt-6-astra.test.mjs
 * The tester's row for gpt-6-astra leaving the Codex catalog (2026-12-25): a
 * model the served guide routes a caller to is one the unit takes.
 *
 * CODEX_BIN names no file and OMELETTE_HOME is a temp dir: nothing spawns.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import unit from '../units/codex/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

test('every route the served model guide offers, `<id> (<effort>)=`, is a model codex_research does not refuse', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-drop-astra-'));
  const rt = createUnitRuntime(unit, {
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', CODEX_BIN: join(dir, 'no-such-codex') },
  });
  const guide = unit.tools.find((t) => t.name === 'codex_research').inputSchema.properties.model.description;
  const routes = [...guide.matchAll(/(gpt-[\w.-]+) \((?:low|medium|high|xhigh|max|ultra)\)=/g)].map((m) => m[1]);
  assert.ok(routes.includes('gpt-6.3-astra'), `no routes read from the guide: ${routes}`);
  for (const model of routes) {
    const r = await rt.callTool('codex_research', { prompt: 'x', model });
    assert.doesNotMatch(r.text, /unknown model/, `the guide routes to ${model}`);
  }
});
