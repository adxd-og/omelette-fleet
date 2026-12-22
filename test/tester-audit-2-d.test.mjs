// Task D, tester: the spec sentence neither task file pins — «a configured model with a configured effort keeps
// today's behaviour», for a configured id that states its own level. Only a CALL that names such an id is immune to a
// configured effort (the orchestrator's ruling on the third bullet). The fake `vibe` answers and records its argv.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const BASE = mkdtempSync(join(tmpdir(), 'omelette-tester-audit-2-d-'));
const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [record, shell, ...argv] = process.argv.slice(2);',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'writeFileSync(record, opt("--model"));',
  'writeFileSync(join(opt("--output-dir"), "export.json"), JSON.stringify({ outcome: "finished", error: null, session_id: "s", usage: {}, cost_usd: 0, steps: 1,',
  '  config: { active_model: opt("--model"), outside_workdir: "deny", enable_mcp: false, enable_connectors: false, enable_auto_approve: false, enabled_tools: ["read_file"], tools: { bash: { shell } } } }));',
  'process.stdout.write("finding");',
].join('\n'));

let n = 0;
/** One review call; what `vibe` was asked for and what the spool record says ran. */
async function ran({ config, extraEnv = {}, args = {} }) {
  const root = join(BASE, `w${++n}`);
  const fleet = join(root, 'home', '.omelette');
  const work = join(root, 'work');
  mkdirSync(fleet, { recursive: true });
  mkdirSync(work);
  if (config) writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { mistral: config } }));
  const record = join(root, 'record');
  const shell = join(fleet, 'vibe', 'review', 'shell.sh');
  const records = [];
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, hardKillMs: 5000, args: [FAKE, record, shell, ...o.args] }) }),
    } : t)),
  }, { env: { PATH: process.env.PATH, HOME: join(root, 'home'), OMELETTE_HOME: fleet, VIBE_BIN: process.execPath, ...extraEnv }, onResult: (r) => records.push(r) });
  const r = await rt.callTool('mistral_security_review', { prompt: 'look', cwd: work, ...args });
  assert.equal(r.isError, undefined, r.text);
  return [readFileSync(record, 'utf8'), records[0].model, records[0].effort];
}

test('a configured id that states its level is still moved by a configured effort: the file\'s pair, and the env\'s', async () => {
  assert.deepEqual(await ran({ config: { model: 'glm-5-3-low', effort: 'max' } }), ['omelette-glm-5-3-max', 'glm-5-3-max', 'max']);
  assert.deepEqual(
    await ran({ extraEnv: { MISTRAL_DEFAULT_MODEL: 'mistral-large-4-0-3-medium', MISTRAL_EFFORT: 'low' } }),
    ['omelette-mistral-large-4-0-3-low', 'mistral-large-4-0-3-low', 'low'],
  );
});
