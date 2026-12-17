// 1.17.0 T1 (Mistral 5 rows, the $10 caps, the cached price) and the Node advisory: what the
// implementer's tests leave unpinned. A fake `vibe` (node script) records argv and the home's
// config.toml; HOME and OMELETTE_HOME are temp dirs, no vendor is called.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { MISTRAL_MODELS } from '../units/mistral/models.js';
import { ensureHome, renderVibeConfig, resolveAlias } from '../units/mistral/home.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { nodeAdvisory } from '../core/node-advisory.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-m5-')));

/* ── effort moves inside a family and never across ─────────────────────────── */

test('resolveAlias, every id at every effort: same family, the asked level when the family has it, else the id itself', () => {
  for (const from of MISTRAL_MODELS) {
    for (const effort of ['low', 'medium', 'high', 'max', 'off']) {
      const to = MISTRAL_MODELS.find((m) => m.id === resolveAlias(from.id, effort));
      assert.ok(to, `${from.id} @ ${effort}`);
      assert.equal(to.family, from.family, `${from.id} @ ${effort} left its family`);
      const has = MISTRAL_MODELS.find((m) => m.family === from.family && m.effort === effort);
      assert.equal(to.id, has ? has.id : from.id, `${from.id} @ ${effort}`);
    }
  }
  // the two new families are distinct from each other and from the GLMs, which also offer low | high | max
  assert.notEqual(MISTRAL_MODELS.find((m) => m.id === 'mistral-5-0-flash').family, MISTRAL_MODELS.find((m) => m.id === 'mistral-5-0-nano').family);
  assert.equal(resolveAlias('mistral-5-0-nano-max', 'low'), 'mistral-5-0-nano-low');
  assert.equal(resolveAlias('mistral-5-0-flash-low', 'max'), 'mistral-5-0-flash-max');
});

/* ── rendered config: valid TOML, cached price only on priced rows ─────────── */

const pyToml = (text) => {
  const r = spawnSync('python3', ['-I', '-c', 'import sys,json,tomllib;print(json.dumps(tomllib.loads(sys.stdin.read())))'], { input: text, encoding: 'utf8', timeout: 5000 });
  return r.status === 0 ? JSON.parse(r.stdout) : null;
};
const HAVE_TOML = pyToml('a = 1.5\n') !== null;

test('the rendered config parses as TOML: cached_input_price is a float on every priced row, absent on the $0 rows', { skip: !HAVE_TOML && 'python3 tomllib unavailable' }, () => {
  for (const profile of ['review', 'repro']) {
    const doc = pyToml(renderVibeConfig({ models: MISTRAL_MODELS, profile, home: '/h', version: '1' }));
    assert.ok(doc, `${profile} config is not valid TOML`);
    assert.equal(doc.models.length, MISTRAL_MODELS.length);
    for (const m of MISTRAL_MODELS) {
      const e = doc.models.find((x) => x.alias === `omelette-${m.id}`);
      assert.ok(e, m.id);
      assert.equal(typeof e.input_price, 'number', m.id);
      assert.equal(e.input_price, m.priceIn, m.id);
      assert.equal(e.output_price, m.priceOut, m.id);
      if (m.priceIn > 0) {
        assert.equal(typeof m.priceCached, 'number', `${m.id}: a priced row without a cached price`);
        assert.equal(e.cached_input_price, m.priceCached, m.id);
        assert.ok(e.cached_input_price > 0 && e.cached_input_price < e.input_price, `${m.id}: cached ${e.cached_input_price} vs input ${e.input_price}`);
      } else {
        assert.equal('cached_input_price' in e, false, `${m.id} is $0 and carries a cached price`);
        assert.equal(m.priceOut, 0, `${m.id}: $0 in, priced out`);
      }
    }
    // the rulings: Medium 3.5 renders 0.15; the two Mistral 5 families their list rates at the catalog's 400000 threshold
    const by = (id) => doc.models.find((x) => x.alias === `omelette-${id}`);
    assert.equal(by('mistral-medium-3.5').cached_input_price, 0.15);
    assert.equal(by('mistral-medium-3.5-off').cached_input_price, 0.15);
    for (const id of ['mistral-5-0-nano', 'mistral-5-0-nano-low', 'mistral-5-0-nano-max']) {
      assert.deepEqual([by(id).input_price, by(id).cached_input_price, by(id).output_price, by(id).auto_compact_threshold, by(id).temperature], [0.105, 0.0125, 0.3, 400000, 1.0], id);
    }
    for (const id of ['mistral-5-0-flash-low', 'mistral-5-0-flash-max']) {
      assert.deepEqual([by(id).input_price, by(id).cached_input_price, by(id).output_price, by(id).auto_compact_threshold], [0.21, 0.025, 0.6, 400000], id);
    }
    assert.deepEqual([by('mistral-5-0-flash-max').thinking, by('mistral-5-0-nano-low').thinking], ['max', 'low']);
    for (const id of ['glm-5-3', 'glm-5-3-low', 'glm-5-3-max']) assert.equal(by(id).cached_input_price, 0.14, id);
  }
});

/* ── a world: the review tool against a fake vibe ──────────────────────────── */

const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { appendFileSync, readFileSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'const outDir = opt("--output-dir");',
  'const exp = JSON.parse(JSON.stringify(sc.export).replaceAll("$MODEL", opt("--model")));',
  'appendFileSync(sc.record, JSON.stringify({ argv, homeConfig: readFileSync(join(process.env.VIBE_HOME, "config.toml"), "utf8") }) + "\\n");',
  'writeFileSync(join(outDir, "export.json"), JSON.stringify(exp));',
  'process.stdout.write(sc.answer);',
].join('\n'));

let n = 0;
function world({ config, beforeCall } = {}) {
  const root = join(BASE, `w${++n}`);
  const home = join(root, 'home');
  const fleet = join(home, '.omelette');
  const work = join(root, 'work');
  mkdirSync(fleet, { recursive: true });
  mkdirSync(work);
  writeFileSync(join(work, 'auth.js'), 'module.exports = 1;\n');
  if (config) writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { mistral: config } }));
  const record = join(root, 'record.jsonl');
  const scenario = {
    record,
    answer: 'finding: auth.js:1 · the answer',
    export: {
      outcome: 'finished', stop_reason: null, error: null, session_id: '201e0f60-561c-2bcb-f3fd-c70a7cbe0997',
      usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: 4, total_tokens: 15 }, cost_usd: 0, steps: 1,
      schema_version: 1, vibe_version: '3.2.1', journal_dir: 'session',
      started_at: '2026-12-18T10:00:00.000000Z', ended_at: '2026-12-18T10:01:00.000000Z',
      limits: { max_turns: 150, max_price: 10, max_tokens: null, time_limit_s: 1485 }, exit_code: 0,
      config: {
        active_model: '$MODEL', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enable_auto_approve: false,
        enabled_tools: ['read_file'], tools: { bash: { shell: join(fleet, 'vibe', 'review', 'shell.sh') } },
        session_logging: { save_dir: join(fleet, 'vibe', 'review', 'logs', 'session'), session_prefix: 'session', enabled: true, generate_titles: true },
      },
    },
  };
  const scenarioPath = join(root, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify(scenario));
  const env = { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath };
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: (o) => ctx.spawn({ ...o, args: [FAKE, scenarioPath, ...o.args] }) }) } : t)),
  }, { env });
  const spawns = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  const review = (args = {}) => rt.callTool('mistral_security_review', { prompt: 'find the auth bug', cwd: work, ...args });
  return { fleet, work, spawns, review };
}
const flag = (s, f) => s.argv[s.argv.indexOf(f) + 1];

test('review: effort moves flash-5 and nano-5 inside their own family, the fallback check accepts the alias, medium keeps it', async () => {
  const cases = [
    ['mistral-5-0-flash', 'max', 'omelette-mistral-5-0-flash-max'],
    ['mistral-5-0-flash', 'low', 'omelette-mistral-5-0-flash-low'],
    ['mistral-5-0-flash', 'medium', 'omelette-mistral-5-0-flash'],
    ['mistral-5-0-nano', 'max', 'omelette-mistral-5-0-nano-max'],
    ['mistral-5-0-nano-max', 'high', 'omelette-mistral-5-0-nano'],
  ];
  for (const [model, effort, alias] of cases) {
    const w = world();
    const r = await w.review({ model, effort });
    assert.equal(r.isError, undefined, `${model} @ ${effort}: ${r.text}`);
    assert.match(r.text, /the answer/, `${model} @ ${effort} answer withheld`);
    const [s] = w.spawns();
    assert.equal(flag(s, '--model'), alias, `${model} @ ${effort}`);
  }
});

test('review: a configured maxPrice wins over the default 10, whatever reproMaxPrice says; reproMaxPrice alone leaves the review at 10', async () => {
  for (const [config, expected] of [
    [undefined, '10'],
    [{ maxPrice: 1 }, '1'], // the operator's hand-set value still holds
    [{ maxPrice: 4, reproMaxPrice: 6 }, '4'],
    [{ reproMaxPrice: 2 }, '10'],
    [{ maxPrice: 25 }, '25'],
  ]) {
    const w = world({ config });
    const r = await w.review();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(flag(w.spawns()[0], '--max-price'), expected, JSON.stringify(config));
  }
});

/* ── an existing home is re-rendered when the catalog changed ───────────────── */

test('ensureHome re-renders a home rendered from the old catalog (no Mistral 5 rows, no cached price), then settles', { skip: !HAVE_TOML && 'python3 tomllib unavailable' }, () => {
  const old = MISTRAL_MODELS.filter((m) => !m.family.endsWith('-5')).map(({ priceCached, ...m }) => m);
  const home = join(BASE, 'rehome');
  mkdirSync(home);
  assert.equal(ensureHome({ home, profile: 'review', models: old }).rendered, true);
  const path = join(home, 'vibe', 'review', 'config.toml');
  assert.ok(!readFileSync(path, 'utf8').includes('cached_input_price'));
  assert.equal(ensureHome({ home, profile: 'review' }).rendered, true, 'the changed catalog was not re-rendered');
  const doc = pyToml(readFileSync(path, 'utf8'));
  assert.equal(doc.models.length, MISTRAL_MODELS.length);
  assert.equal(doc.models.find((m) => m.alias === 'omelette-glm-5-3').cached_input_price, 0.14);
  assert.equal(ensureHome({ home, profile: 'review' }).rendered, false);
});

test('a review call re-renders a stale home before spawning: the vibe it runs sees the Mistral 5 rows and the cached prices', async () => {
  const w = world();
  const old = MISTRAL_MODELS.filter((m) => !m.family.endsWith('-5')).map(({ priceCached, ...m }) => m);
  ensureHome({ home: w.fleet, profile: 'review', models: old });
  const r = await w.review({ model: 'mistral-5-0-nano' });
  assert.equal(r.isError, undefined, r.text);
  const cfg = w.spawns()[0].homeConfig;
  assert.match(cfg, /alias = "omelette-mistral-5-0-nano-max"/);
  assert.match(cfg, /cached_input_price = 0\.0125/);
  assert.match(cfg, /cached_input_price = 0\.15\b/);
});

/* ── nodeAdvisory: the version parse ────────────────────────────────────────── */

test('nodeAdvisory: prereleases, nightlies, a missing v, minors compared as numbers', () => {
  const flagged = [
    ['26.15.0', '26.15.1'], // no leading v
    ['v26.15.0-rc.1', '26.15.1'],
    ['v26.15.0-nightly20261201abcdef', '26.15.1'],
    ['v26.0.0-nightly20260101abcdef', '26.15.1'],
    ['v26.2.0', '26.15.1'], // 2 < 15, not "2" > "15"
    ['v26.9.9', '26.15.1'],
    ['v26.15.0+build.7', '26.15.1'],
    ['v27.0.0-alpha.0.0.0', '27.0.0-alpha.0.4.0'],
    ['v27.0.0-alpha.0.3.9', '27.0.0-alpha.0.4.0'],
    ['27.0.0-alpha.0.1.0', '27.0.0-alpha.0.4.0'],
  ];
  for (const [version, fixed] of flagged) {
    const text = nodeAdvisory(version);
    assert.ok(text, `${version} should be flagged`);
    assert.ok(text.startsWith(`${version} has CVE-2026-143945`), text);
    assert.ok(text.includes(`upgrade to ${fixed} or newer`), text);
  }
  const clean = [
    'v26.15.1', 'v26.15.2', 'v26.15.10', 'v26.15.1-rc.1', 'v26.16.0', 'v26.100.0', 'v26.150.0', '26.15.1',
    'v27.0.0-alpha.0.4.0', 'v27.0.0-alpha.0.4.1', 'v27.0.0-alpha.0.10.0', 'v27.0.0-alpha.1.0.0', 'v27.0.0-alpha.10.3.0',
    'v27.0.0', 'v27.0.0-rc.1', 'v27.0.0-nightly20261201abcdef', 'v27.1.0-alpha.0.0.0', 'v27.0.0-alpha.0.3', 'v27.0.0-alpha',
    'v260.15.0', 'v126.0.0', 'v26', 'v26.15', 'v25.9.0', 'v24.0.0',
    '', ' ', 'garbage', 'v', 'null', 'vv26.15.0', '[26.15.0]',
  ];
  for (const version of clean) assert.equal(nodeAdvisory(version), null, JSON.stringify(version));
  for (const v of [null, undefined, 26, {}, [], ['v26.15.0'], true, Symbol.iterator]) assert.equal(nodeAdvisory(v), null, String(typeof v));
});
