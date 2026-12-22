/**
 * omelette-fleet :: test/grok-review-sandbox.test.mjs
 * What each of the four Grok spawns is started with: the CLI's sandbox on a
 * review alone, the operator's Claude files off on research and review, and a
 * sandbox the CLI could not apply.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUnitRuntime } from '../core/unit.mjs';
import unit from '../units/grok/adapter.mjs';

const CLAUDE_SWITCHES = ['GROK_CLAUDE_AGENTS_ENABLED', 'GROK_CLAUDE_RULES_ENABLED', 'GROK_CLAUDE_SKILLS_ENABLED'];

/**
 * A runtime whose "grok" is `node <fake>`. The fake files its argv and env in
 * `seen.json`, prints `stderr` and, unless it `refuses`, answers as the CLI does: an NDJSON `result`
 * line on a streaming run, the path of an image it saved on a plain one.
 */
function fakeGrok({ env = {}, stderr = '', refuses = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-grok-sandbox-'));
  const fake = join(dir, 'fake-grok.mjs');
  const seen = join(dir, 'seen.json');
  const runs = join(dir, 'runs');
  const image = join(dir, 'out.png');
  const line = { type: 'result', subtype: 'success', is_error: false, result: 'the answer', stop_reason: 'end_turn' };
  writeFileSync(fake, [
    'import { appendFileSync, writeFileSync } from "node:fs";',
    'const argv = process.argv.slice(2);',
    `writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv, env: process.env }));`,
    `appendFileSync(${JSON.stringify(runs)}, '.');`,
    `process.stderr.write(${JSON.stringify(stderr)});`,
    ...(refuses ? ['process.exit(1);'] : []),
    'if (argv.includes("streaming-messages-json")) {',
    `  process.stdout.write(${JSON.stringify(`${JSON.stringify(line)}\n`)});`,
    '} else {',
    `  writeFileSync(${JSON.stringify(image)}, "png");`,
    `  process.stdout.write(${JSON.stringify(image)});`,
    '}',
  ].join('\n'));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: {} } }));
  const source = join(dir, 'source.png');
  writeFileSync(source, 'png');
  const rt = createUnitRuntime(
    { ...unit, tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [fake, ...o.args] }) }) } : t)) },
    { env: { ...process.env, ...env, OMELETTE_HOME: dir, GROK_BIN: process.execPath } },
  );
  const args = {
    grok_research: { prompt: 'q' },
    grok_code_review: { prompt: 'q', cwd: dir },
    grok_image: { prompt: 'q' },
    grok_image_edit: { prompt: 'q', imagePath: source },
  };
  return {
    call: (tool) => rt.callTool(tool, args[tool]),
    runs: () => (existsSync(runs) ? readFileSync(runs, 'utf8').length : 0),
    spawned: async (tool) => {
      const r = await rt.callTool(tool, args[tool]);
      assert.equal(r.isError, undefined, `${tool}: ${r.text}`);
      return JSON.parse(readFileSync(seen, 'utf8'));
    },
  };
}

test('a review is spawned with --sandbox strict; research and both image runs name no sandbox', async () => {
  const grok = fakeGrok({ env: { GROK_SANDBOX: 'off', OMELETTE_ENV_PASSTHROUGH: 'GROK_*' } });
  const sandbox = {};
  for (const tool of ['grok_research', 'grok_code_review', 'grok_image', 'grok_image_edit']) {
    const { argv } = await grok.spawned(tool);
    sandbox[tool] = argv.flatMap((x, i) => (x === '--sandbox' ? [argv[i + 1]] : []));
  }
  assert.deepEqual(sandbox, { grok_research: [], grok_code_review: ['strict'], grok_image: [], grok_image_edit: [] });
});

test('research and review switch the operator\'s Claude agents, rules and skills off, whatever a passthrough pattern admits', async () => {
  const on = Object.fromEntries(CLAUDE_SWITCHES.map((n) => [n, 'true']));
  for (const env of [{}, { ...on, OMELETTE_ENV_PASSTHROUGH: 'GROK_*' }]) {
    const grok = fakeGrok({ env });
    for (const tool of ['grok_research', 'grok_code_review']) {
      const child = (await grok.spawned(tool)).env;
      assert.deepEqual(CLAUDE_SWITCHES.map((n) => child[n]), ['false', 'false', 'false'], tool);
    }
  }
  const image = (await fakeGrok().spawned('grok_image')).env;
  assert.deepEqual(CLAUDE_SWITCHES.filter((n) => n in image), [], 'an image run does not set these three');
});

test('every spawn switches the operator\'s Claude and Cursor hooks and MCP servers off, whatever a passthrough pattern admits', async () => {
  const names = ['GROK_CLAUDE_HOOKS_ENABLED', 'GROK_CURSOR_HOOKS_ENABLED', 'GROK_CLAUDE_MCPS_ENABLED', 'GROK_CURSOR_MCPS_ENABLED'];
  const on = Object.fromEntries(names.map((n) => [n, 'true']));
  for (const env of [{}, { ...on, OMELETTE_ENV_PASSTHROUGH: 'GROK_*' }]) {
    const grok = fakeGrok({ env });
    for (const tool of ['grok_research', 'grok_code_review', 'grok_image', 'grok_image_edit']) {
      const child = (await grok.spawned(tool)).env;
      assert.deepEqual(names.map((n) => child[n]), names.map(() => 'false'), tool);
    }
  }
});

test('a review whose sandbox grok could not apply is an error that says so, not an answer, and is not run again', async () => {
  // grok 1.0.62 on macOS, 2026-12-22: exit 1, nothing on stdout, these two lines on stderr.
  const refusal = "error: could not apply the 'strict' sandbox profile; see the warning above for the cause. Refusing to start with its protections missing.";
  const grok = fakeGrok({ stderr: `sandbox initialization failed: Operation not permitted\n${refusal}\n`, refuses: true });
  const r = await grok.call('grok_code_review');
  assert.equal(r.isError, true);
  assert.ok(r.text.includes(refusal), r.text);
  assert.equal(grok.runs(), 1);
});

test('a review that failed for another reason is still run a second time', async () => {
  const grok = fakeGrok({ stderr: 'Error: timed out reading sandbox.toml\n', refuses: true });
  const r = await grok.call('grok_code_review');
  assert.equal(r.isError, true, r.text);
  assert.equal(grok.runs(), 2);
});
