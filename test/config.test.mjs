import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync, unlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  unitConfig, effectiveMode, allowWriteUnits, loadFleetConfig, writeFleetConfig, fleetHome, fleetSettings,
  coerce, AGENT_SETTINGS_SCHEMA, HANDOFF_SCHEMA, SETTINGS_SCHEMA, handoffSettings, CONFIG_VERSION, KEY_SCHEMA,
  WORKFLOW_SCHEMA, workflowSettings, configRefusal,
} from '../core/config.mjs';
import { recordGuard } from '../core/guards.mjs';
import { createStatus, makeFleetHome } from '../core/status.mjs';
import { cachedCheck } from '../core/update.mjs';

function home(config) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cfg-'));
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return dir;
}
const MODES_CODEX = { 'read-only': true, 'workspace-write': true };
const MODES_GROK = { 'read-only': true, 'workspace-write': null };

test('OMELETTE_HOME overrides the default home', () => {
  assert.equal(fleetHome({ OMELETTE_HOME: '/tmp/x' }), '/tmp/x');
  assert.match(fleetHome({}), /\.omelette$/);
});

test('coerce accepts env-style strings for booleans and ints', () => {
  assert.deepEqual(coerce({ type: 'boolean' }, 'off'), { ok: true, value: false });
  assert.deepEqual(coerce({ type: 'boolean' }, 'maybe'), { ok: false });
  assert.deepEqual(coerce({ type: 'posint' }, '900'), { ok: true, value: 900 });
  assert.deepEqual(coerce({ type: 'posint' }, '-1'), { ok: false });
  assert.deepEqual(coerce({ type: 'enum', values: ['a'] }, 'b'), { ok: false });
});

test('coerce: a posint is a WHOLE number — a fraction is refused, never floored', () => {
  // Flooring made `0.5` mean `0`, which every posint key exists to forbid, and
  // `1.9` mean `1`, a value the operator never wrote. Both are typos: refuse.
  for (const raw of [0.5, '0.5', 1.9, '1.9', '1e-3', 0.999]) {
    assert.deepEqual(coerce({ type: 'posint' }, raw), { ok: false }, JSON.stringify(raw));
  }
  assert.deepEqual(coerce({ type: 'posint' }, 1), { ok: true, value: 1 });
  assert.deepEqual(coerce({ type: 'posint' }, '1'), { ok: true, value: 1 });
  assert.deepEqual(coerce({ type: 'posint' }, ' 900 '), { ok: true, value: 900 });
  assert.deepEqual(coerce({ type: 'posint' }, 0), { ok: false });
  assert.deepEqual(coerce({ type: 'posint' }, Infinity), { ok: false });
  assert.deepEqual(coerce({ type: 'posint' }, 'abc'), { ok: false });
});

test('coerce: a `line` spec is one printable line — no blank, no control character, no smuggled newline', () => {
  // The type exists for values that get RENDERED into a managed file: a newline
  // would close a definition's frontmatter early and push the rest of it,
  // `disallowedTools: Agent` included, into the body of a file still marked ours.
  assert.deepEqual(coerce({ type: 'line' }, '   '), { ok: false });
  assert.deepEqual(coerce({ type: 'line' }, ''), { ok: false });
  assert.deepEqual(coerce({ type: 'line' }, ' opus '), { ok: true, value: 'opus' });
  assert.deepEqual(coerce({ type: 'line' }, 'Gemini 4 Hydrogen (High)'), { ok: true, value: 'Gemini 4 Hydrogen (High)' });
  for (const bad of ['opus\n---\ninjected: 1', 'opus\r\nx', 'opus\tx', 'opus\u000bx', 'opus\fx', 'opus\u0000x', 'opus\u001b[0m']) {
    assert.deepEqual(coerce({ type: 'line' }, bad), { ok: false }, JSON.stringify(bad));
  }
  // The Unicode line breaks a YAML reader ends a line on as readily as on \n:
  // NEL, LINE SEPARATOR, PARAGRAPH SEPARATOR. Built from a char code so this
  // source file never carries one — what a config file may contain is the point.
  for (const code of [0x0085, 0x2028, 0x2029]) {
    const bad = `opus${String.fromCharCode(code)}disallowedTools: `;
    assert.deepEqual(coerce({ type: 'line' }, bad), { ok: false }, `U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
  }
  // the unit keys are unaffected: '' is how a plain string key says "unset"
  assert.deepEqual(coerce({ type: 'string' }, ''), { ok: true, value: '' });
});

test('AGENT_SETTINGS_SCHEMA: the shipped roles, their keys and the defaults the templates render', () => {
  assert.deepEqual(Object.keys(AGENT_SETTINGS_SCHEMA), ['coder', 'coderMedium', 'coderHard', 'tester', 'reviewer']);
  assert.deepEqual(Object.keys(AGENT_SETTINGS_SCHEMA.reviewer), ['model', 'effort']);
  // 1.6.1 Task 2: exact model ids by default, and the tester at high.
  assert.equal(AGENT_SETTINGS_SCHEMA.reviewer.model.default, 'claude-opus-5-6');
  assert.equal(AGENT_SETTINGS_SCHEMA.reviewer.effort.default, 'xhigh');
  assert.deepEqual(AGENT_SETTINGS_SCHEMA.reviewer.effort.values, AGENT_SETTINGS_SCHEMA.coder.effort.values, 'the same effort ladder as the coder');
  assert.deepEqual(Object.keys(AGENT_SETTINGS_SCHEMA.coder), ['model', 'effort']);
  assert.deepEqual(Object.keys(AGENT_SETTINGS_SCHEMA.tester), ['model', 'effort', 'maxTurns']);
  assert.equal(AGENT_SETTINGS_SCHEMA.coder.model.default, 'claude-opus-5-6');
  assert.equal(AGENT_SETTINGS_SCHEMA.coder.effort.default, 'high');
  assert.equal(AGENT_SETTINGS_SCHEMA.tester.model.default, 'claude-sonnet-5-6');
  assert.equal(AGENT_SETTINGS_SCHEMA.tester.effort.default, 'high');
  assert.equal(AGENT_SETTINGS_SCHEMA.tester.maxTurns.default, 80);
  assert.deepEqual(AGENT_SETTINGS_SCHEMA.tester.effort.values, ['low', 'medium', 'high', 'xhigh', 'max']);
  // and the specs are ordinary `coerce` specs, so a turn limit of 0 is not a value
  assert.deepEqual(coerce(AGENT_SETTINGS_SCHEMA.tester.maxTurns, '0'), { ok: false });
  assert.deepEqual(coerce(AGENT_SETTINGS_SCHEMA.coder.model, ''), { ok: false });
  assert.deepEqual(coerce(AGENT_SETTINGS_SCHEMA.coder.model, 'opus\n---'), { ok: false }, 'a rendered value can never carry a newline');
});

test('no file: built-in defaults, no warnings, read-only', () => {
  const env = { OMELETTE_HOME: home() };
  const c = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env });
  assert.equal(c.values.mode, 'read-only');
  assert.equal(c.values.enabled, true);
  assert.equal(c.values.timeoutS, 300);
  assert.deepEqual(c.warnings, []);
  assert.equal(c.sources.timeoutS, 'default');
});

test('precedence: builtin < file defaults < file unit < env, with sources recorded', () => {
  const env = {
    OMELETTE_HOME: home({ version: 1, defaults: { timeoutS: 111, webSearch: false }, units: { codex: { timeoutS: 222, model: 'm-file' } } }),
    CODEX_TIMEOUT_S: '333',
  };
  const c = unitConfig({
    unit: 'codex', builtin: { timeoutS: 600 }, envMap: { timeoutS: 'CODEX_TIMEOUT_S', model: 'CODEX_DEFAULT_MODEL' },
    supportedModes: MODES_CODEX, env,
  });
  assert.equal(c.values.timeoutS, 333);
  assert.equal(c.sources.timeoutS, 'env:CODEX_TIMEOUT_S');
  assert.equal(c.values.model, 'm-file');
  assert.equal(c.sources.model, 'file');
  assert.equal(c.values.webSearch, false);
  assert.equal(c.sources.webSearch, 'file:defaults');
  assert.equal(c.values.maxTurns, 30);
  assert.equal(c.sources.maxTurns, 'default');
});

test('invalid values warn and fall through to the next-lower layer; unknown keys warn', () => {
  const env = { OMELETTE_HOME: home({ units: { grok: { timeoutS: 'soon', timeout: 5, enabled: 'yes' } } }), GROK_MAX_TURNS: 'lots' };
  const c = unitConfig({ unit: 'grok', envMap: { maxTurns: 'GROK_MAX_TURNS' }, supportedModes: MODES_GROK, env });
  assert.equal(c.values.timeoutS, 300);
  assert.equal(c.values.enabled, true);
  assert.equal(c.values.maxTurns, 30);
  assert.ok(c.warnings.some((w) => /grok\.timeoutS = "soon" is invalid/.test(w)));
  assert.ok(c.warnings.some((w) => /grok\.timeout is not a known key/.test(w)));
  assert.ok(c.warnings.some((w) => /GROK_MAX_TURNS = "lots" is invalid/.test(w)));
});

test('outputCap: a schema key like any other — 400 000 by default, raised by a unit builtin, tunable per unit', () => {
  const plain = unitConfig({ unit: 'gemini', supportedModes: MODES_CODEX, env: { OMELETTE_HOME: home() } });
  assert.equal(plain.values.outputCap, 400000);
  assert.equal(plain.sources.outputCap, 'default');
  // Grok's thinking deltas ride the same stream, so its adapter raises the
  // built-in. This is a hand-built stand-in mirroring the real value (a core
  // test imports no unit adapter); the adapter's own number is pinned in
  // test/grok.test.mjs.
  const grok = unitConfig({ unit: 'grok', builtin: { outputCap: 10000000 }, supportedModes: MODES_GROK, env: { OMELETTE_HOME: home() } });
  assert.equal(grok.values.outputCap, 10000000);
  assert.equal(grok.sources.outputCap, 'default');
  // The operator narrows or widens it per unit or fleet-wide; a bad value warns
  // and falls through to the layer below, like every other key.
  const env = { OMELETTE_HOME: home({ defaults: { outputCap: 50000 }, units: { grok: { outputCap: 8000000 }, codex: { outputCap: 'lots' } } }) };
  const perUnit = unitConfig({ unit: 'grok', builtin: { outputCap: 10000000 }, supportedModes: MODES_GROK, env });
  assert.equal(perUnit.values.outputCap, 8000000, 'the per-unit file value wins over the builtin, up or down');
  assert.equal(perUnit.sources.outputCap, 'file');
  const fleetWide = unitConfig({ unit: 'gemini', supportedModes: MODES_CODEX, env });
  assert.equal(fleetWide.values.outputCap, 50000);
  assert.equal(fleetWide.sources.outputCap, 'file:defaults');
  const bad = unitConfig({ unit: 'codex', builtin: { outputCap: 10000000 }, supportedModes: MODES_CODEX, env });
  assert.equal(bad.values.outputCap, 50000, 'the invalid unit value falls through to `defaults`');
  assert.ok(bad.warnings.some((w) => /codex\.outputCap = "lots" is invalid/.test(w)));
});

test('an unknown key in `defaults` warns too — a fleet-wide typo is the quietest one', () => {
  const env = { OMELETTE_HOME: home({ defaults: { webSerch: false, timeoutS: 42 } }) };
  const c = unitConfig({ unit: 'grok', supportedModes: MODES_GROK, env });
  assert.ok(c.warnings.some((w) => /defaults\.webSerch is not a known key/.test(w)));
  assert.ok(!c.warnings.some((w) => /defaults\.timeoutS/.test(w)));
  assert.equal(c.values.timeoutS, 42);
});

test('malformed file: warning, defaults stay in force, and never throws', () => {
  const env = { OMELETTE_HOME: home('{ not json') };
  const c = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env });
  assert.equal(c.values.mode, 'read-only');
  assert.ok(c.warnings.some((w) => /fleet config:/.test(w)));
});

test('a newer config version warns but still applies known keys', () => {
  const env = { OMELETTE_HOME: home({ version: CONFIG_VERSION + 1, units: { codex: { timeoutS: 42 } } }) };
  const c = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env });
  assert.equal(c.values.timeoutS, 42);
  assert.ok(c.warnings.some((w) => /newer than this fleet/.test(w)));
});

test('CEILING: workspace-write without OMELETTE_ALLOW_WRITE falls back to read-only with a warning', () => {
  const env = { OMELETTE_HOME: home({ units: { codex: { mode: 'workspace-write' } } }) };
  const c = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env });
  assert.equal(c.values.requestedMode, 'workspace-write');
  assert.equal(c.values.mode, 'read-only');
  assert.equal(c.ceilingOpen, false);
  assert.ok(c.warnings.some((w) => /ceiling closed/.test(w)));
});

test('CEILING: the env key opens exactly the units it lists', () => {
  const dir = home({ units: { codex: { mode: 'workspace-write' }, gemini: { mode: 'workspace-write' } } });
  const open = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env: { OMELETTE_HOME: dir, OMELETTE_ALLOW_WRITE: 'codex' } });
  assert.equal(open.values.mode, 'workspace-write');
  assert.equal(open.ceilingOpen, true);
  assert.deepEqual(open.warnings, []);
  const closed = unitConfig({ unit: 'gemini', supportedModes: MODES_CODEX, env: { OMELETTE_HOME: dir, OMELETTE_ALLOW_WRITE: 'codex' } });
  assert.equal(closed.values.mode, 'read-only');
  assert.deepEqual([...allowWriteUnits({ OMELETTE_ALLOW_WRITE: ' Codex , gemini' })], ['codex', 'gemini']);
});

test('CEILING: ORION_ALLOW_GEMINI_MUTATE=1 is a legacy alias for gemini only', () => {
  assert.deepEqual([...allowWriteUnits({ ORION_ALLOW_GEMINI_MUTATE: '1' })], ['gemini']);
  assert.deepEqual([...allowWriteUnits({ ORION_ALLOW_GEMINI_MUTATE: '0' })], []);
});

test('CEILING: a unit that does not implement the mode refuses it even with the ceiling open', () => {
  const r = effectiveMode({ unit: 'grok', requested: 'workspace-write', supported: MODES_GROK, env: { OMELETTE_ALLOW_WRITE: 'grok' } });
  assert.equal(r.mode, 'read-only');
  assert.ok(r.warnings.some((w) => /not supported by unit "grok"/.test(w)));
});

test('the file is re-read when it changes (live toggles), and cached otherwise', async () => {
  const dir = home({ units: { codex: { enabled: true } } });
  const env = { OMELETTE_HOME: dir };
  assert.equal(unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env }).values.enabled, true);
  await new Promise((r) => setTimeout(r, 20));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { enabled: false } } }));
  // force a distinct mtime on coarse filesystems
  const { utimesSync } = await import('node:fs');
  utimesSync(join(dir, 'fleet.config.json'), new Date(), new Date(Date.now() + 5000));
  assert.equal(unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env }).values.enabled, false);
});

test('fleetSettings: top-level keys, validated, defaulted, and never fatal', () => {
  // absent file → the built-in default
  assert.equal(fleetSettings({ OMELETTE_HOME: home() }).updateCheck, true);
  // an explicit value, in either notation coerce understands
  assert.equal(fleetSettings({ OMELETTE_HOME: home({ version: 1, updateCheck: false }) }).updateCheck, false);
  assert.equal(fleetSettings({ OMELETTE_HOME: home({ updateCheck: 'off' }) }).updateCheck, false);
  // an invalid value warns and leaves the default in force — never throws
  const bad = fleetSettings({ OMELETTE_HOME: home({ updateCheck: 'maybe' }) });
  assert.equal(bad.updateCheck, true);
  assert.ok(bad.warnings.some((w) => /updateCheck = "maybe" is invalid/.test(w)));
  // a malformed file is a warning too, and the unit layer is untouched by any of this
  const broken = fleetSettings({ OMELETTE_HOME: home('{ not json') });
  assert.equal(broken.updateCheck, true);
  assert.ok(broken.warnings.some((w) => /fleet config:/.test(w)));
  assert.match(broken.configPath, /fleet\.config\.json$/);
  const dir = home({ updateCheck: false, units: { codex: { timeoutS: 7 } } });
  assert.equal(unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env: { OMELETTE_HOME: dir } }).values.timeoutS, 7);
});

test('SETTINGS_SCHEMA: `contract` is a top-level key like updateCheck, resolved with its source', () => {
  // The schema is the contract other packages plan against: the three values
  // and the default are pinned here, not derived from a reader.
  assert.deepEqual(Object.keys(SETTINGS_SCHEMA), ['updateCheck', 'contract']);
  assert.deepEqual(SETTINGS_SCHEMA.contract, { type: 'enum', values: ['auto', 'full', 'short'], default: 'auto' });

  const plain = fleetSettings({ OMELETTE_HOME: home() });
  assert.equal(plain.contract, 'auto');
  assert.equal(plain.sources.contract, 'default');
  assert.equal(plain.sources.updateCheck, 'default');

  const chosen = fleetSettings({ OMELETTE_HOME: home({ version: 1, contract: 'short' }) });
  assert.equal(chosen.contract, 'short');
  assert.equal(chosen.sources.contract, 'file');
  assert.equal(chosen.sources.updateCheck, 'default', 'one key from the file does not move the others');
  assert.deepEqual(chosen.warnings, []);

  // An invalid value is a warning and the default stays in force — the same
  // forgiveness every other block gets, and never a throw.
  const bad = fleetSettings({ OMELETTE_HOME: home({ contract: 'loud' }) });
  assert.equal(bad.contract, 'auto');
  assert.equal(bad.sources.contract, 'default');
  assert.ok(bad.warnings.some((w) => /contract = "loud" is invalid/.test(w)), bad.warnings.join(' · '));

  // A malformed file answers with both defaults rather than an exception.
  const broken = fleetSettings({ OMELETTE_HOME: home('{ not json') });
  assert.equal(broken.contract, 'auto');
  assert.equal(broken.updateCheck, true);
});

test('writeFleetConfig writes atomically with version and 0600', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'omelette-w-')), 'nested');
  mkdirSync(dir, { recursive: true });
  const env = { OMELETTE_HOME: dir };
  const p = writeFleetConfig({ units: { codex: { timeoutS: 7 } } }, env);
  const back = JSON.parse(readFileSync(p, 'utf8'));
  assert.equal(back.version, CONFIG_VERSION);
  assert.equal(back.units.codex.timeoutS, 7);
  assert.equal(loadFleetConfig(env).config.units.codex.timeoutS, 7);
});

test('cancel: an enum key like any other — `finish` by default, per unit or fleet-wide', () => {
  const plain = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env: { OMELETTE_HOME: home() } });
  assert.equal(plain.values.cancel, 'finish');
  assert.equal(plain.sources.cancel, 'default');
  const env = { OMELETTE_HOME: home({ defaults: { cancel: 'kill' }, units: { grok: { cancel: 'finish' }, codex: { cancel: 'stop' } } }) };
  const fleetWide = unitConfig({ unit: 'gemini', supportedModes: MODES_CODEX, env });
  assert.equal(fleetWide.values.cancel, 'kill');
  assert.equal(fleetWide.sources.cancel, 'file:defaults');
  const perUnit = unitConfig({ unit: 'grok', supportedModes: MODES_GROK, env });
  assert.equal(perUnit.values.cancel, 'finish');
  assert.equal(perUnit.sources.cancel, 'file');
  const bad = unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env });
  assert.equal(bad.values.cancel, 'kill', 'the invalid unit value falls through to `defaults`');
  assert.ok(bad.warnings.some((w) => /codex\.cancel = "stop" is invalid/.test(w)));
  // The enum is exact: no case folding, no third value.
  assert.deepEqual(coerce(KEY_SCHEMA.cancel, 'kill'), { ok: true, value: 'kill' });
  assert.deepEqual(coerce(KEY_SCHEMA.cancel, 'KILL'), { ok: false });
  assert.deepEqual(KEY_SCHEMA.cancel.values, ['finish', 'kill']);
});

test('the result spool has three keys, resolved like every other one', () => {
  const base = { unit: 'codex', supportedModes: MODES_CODEX };

  const d = unitConfig({ ...base, env: { OMELETTE_HOME: home() } });
  assert.equal(d.values.results, true);
  assert.equal(d.values.resultsKeep, 50);
  assert.equal(d.values.resultsMaxBytes, 52428800);
  assert.equal(d.sources.results, 'default');

  const c = unitConfig({
    ...base,
    env: { OMELETTE_HOME: home({ version: 1, defaults: { results: false }, units: { codex: { resultsKeep: 5, resultsMaxBytes: '1048576' } } }) },
  });
  assert.equal(c.values.results, false);
  assert.equal(c.sources.results, 'file:defaults');
  assert.equal(c.values.resultsKeep, 5);
  assert.equal(c.values.resultsMaxBytes, 1048576, 'a numeric string is coerced like every other posint');

  // An invalid value is a warning and the built-in default — never a throw.
  const bad = unitConfig({ ...base, env: { OMELETTE_HOME: home({ units: { codex: { resultsKeep: 0, results: 'maybe' } } }) } });
  assert.equal(bad.values.resultsKeep, 50);
  assert.equal(bad.values.results, true);
  assert.equal(bad.warnings.filter((w) => /results/.test(w)).length, 2);
});

test('coerce: a bounded posint refuses what is outside its range, and `nonneg` is a whole number 0 or above', () => {
  // The bounds live on the spec, so one coercion serves every key that has
  // them: a value outside the range a key can use is a typo, not a preference.
  const bounded = { type: 'posint', min: 50, max: 99, default: 90 };
  assert.deepEqual(coerce(bounded, 50), { ok: true, value: 50 });
  assert.deepEqual(coerce(bounded, '85'), { ok: true, value: 85 });
  assert.deepEqual(coerce(bounded, 99), { ok: true, value: 99 });
  for (const raw of [49, 100, 0, -1, '49', '100', 85.5, '85.5', 'high', '', '   ', true, null, []]) {
    assert.deepEqual(coerce(bounded, raw), { ok: false }, JSON.stringify(raw));
  }
  // An unbounded posint keeps the behaviour every other key relies on.
  assert.deepEqual(coerce({ type: 'posint' }, ' 900 '), { ok: true, value: 900 });
  assert.deepEqual(coerce({ type: 'posint' }, 0), { ok: false });

  // `nonneg` exists for a key whose 0 MEANS something, so 0 is a value and not
  // a refusal.
  const zeroMeans = { type: 'nonneg', default: 0 };
  assert.deepEqual(coerce(zeroMeans, 0), { ok: true, value: 0 });
  assert.deepEqual(coerce(zeroMeans, '0'), { ok: true, value: 0 });
  assert.deepEqual(coerce(zeroMeans, 500000), { ok: true, value: 500000 });
  // `Number('')`, `Number(null)` and `Number([])` are all 0: a raw that is not
  // a number or a non-blank string is not a value nobody wrote.
  for (const raw of [-1, '-1', 1.5, '1.5', '', '   ', 'lots', null, true, [], {}]) {
    assert.deepEqual(coerce(zeroMeans, raw), { ok: false }, JSON.stringify(raw));
  }
  // `max` bounds it the same way.
  const safe = { type: 'nonneg', max: Number.MAX_SAFE_INTEGER, default: 0 };
  assert.deepEqual(coerce(safe, Number.MAX_SAFE_INTEGER), { ok: true, value: Number.MAX_SAFE_INTEGER });
  assert.deepEqual(coerce(safe, 9007199254740992), { ok: false });
});

test('HANDOFF_SCHEMA: one key, `enabled`, an ordinary boolean that defaults to true', () => {
  assert.deepEqual(Object.keys(HANDOFF_SCHEMA), ['enabled']);
  assert.equal(HANDOFF_SCHEMA.enabled.type, 'boolean');
  assert.equal(HANDOFF_SCHEMA.enabled.default, true);
  // The words `coerce` takes everywhere else work here too.
  assert.deepEqual(coerce(HANDOFF_SCHEMA.enabled, 'off'), { ok: true, value: false });
  assert.deepEqual(coerce(HANDOFF_SCHEMA.enabled, 'maybe'), { ok: false });
});

test('handoffSettings: file values with their sources, invalid ones warned and defaulted, never fatal', () => {
  // No file at all: the built-in default, no warnings.
  const bare = handoffSettings({ OMELETTE_HOME: home() });
  assert.equal(bare.enabled, true);
  assert.deepEqual(bare.warnings, []);
  assert.deepEqual(bare.sources, { enabled: 'default' });
  assert.match(bare.configPath, /fleet\.config\.json$/);

  const set = handoffSettings({ OMELETTE_HOME: home({ version: 1, handoff: { enabled: 'off' } }) });
  assert.equal(set.enabled, false, 'the boolean words coerce accepts work here like everywhere else');
  assert.deepEqual(set.sources, { enabled: 'file' });
  assert.deepEqual(set.warnings, []);

  // An invalid value, an unknown key and a block that is not an object are
  // warnings and the default — `rules --hooks` must never refuse to render.
  const bad = handoffSettings({ OMELETTE_HOME: home({ handoff: { enabled: 'sometimes', nudgeAt: 80 } }) });
  assert.equal(bad.enabled, true);
  assert.equal(bad.sources.enabled, 'default');
  assert.ok(bad.warnings.some((w) => /handoff\.enabled = "sometimes" is invalid — ignored/.test(w)), bad.warnings.join(' | '));
  assert.ok(bad.warnings.some((w) => /handoff\.nudgeAt is not a known key — ignored/.test(w)), bad.warnings.join(' | '));
  const shape = handoffSettings({ OMELETTE_HOME: home({ handoff: 90 }) });
  assert.equal(shape.enabled, true);
  assert.ok(shape.warnings.some((w) => /handoff is not an object — ignored/.test(w)), shape.warnings.join(' | '));
  const broken = handoffSettings({ OMELETTE_HOME: home('{ not json') });
  assert.equal(broken.enabled, true);
  assert.ok(broken.warnings.some((w) => /fleet config:/.test(w)));
});

// harness T3 (2026-12-10): `push` joined `merge`.
test('WORKFLOW_SCHEMA: two keys, two values each — merge defaults to `session`, push to `operator`', () => {
  assert.deepEqual(Object.keys(WORKFLOW_SCHEMA), ['merge', 'push']);
  assert.deepEqual(WORKFLOW_SCHEMA.merge.values, ['session', 'pr']);
  assert.equal(WORKFLOW_SCHEMA.merge.default, 'session');
  assert.equal(WORKFLOW_SCHEMA.merge.type, 'enum');
  assert.deepEqual(WORKFLOW_SCHEMA.push, { type: 'enum', values: ['operator', 'session'], default: 'operator' });
  // An ordinary `coerce` spec, and the enum is exact — no case folding, no third value.
  assert.deepEqual(coerce(WORKFLOW_SCHEMA.merge, 'pr'), { ok: true, value: 'pr' });
  assert.deepEqual(coerce(WORKFLOW_SCHEMA.merge, 'session'), { ok: true, value: 'session' });
  assert.deepEqual(coerce(WORKFLOW_SCHEMA.merge, 'PR'), { ok: false });
  assert.deepEqual(coerce(WORKFLOW_SCHEMA.merge, 'squash'), { ok: false });
  assert.deepEqual(coerce(WORKFLOW_SCHEMA.merge, true), { ok: false });
});

test('workflowSettings: the file value with its source, an invalid one warned and defaulted, never fatal', () => {
  // No file at all: the built-in default, no warnings.
  const bare = workflowSettings({ OMELETTE_HOME: home() });
  assert.equal(bare.merge, 'session');
  assert.deepEqual(bare.warnings, []);
  assert.deepEqual(bare.sources, { merge: 'default', push: 'default' });
  assert.match(bare.configPath, /fleet\.config\.json$/);

  const set = workflowSettings({ OMELETTE_HOME: home({ version: 1, workflow: { merge: 'pr' } }) });
  assert.equal(set.merge, 'pr');
  assert.deepEqual(set.sources, { merge: 'file', push: 'default' });
  assert.deepEqual(set.warnings, []);

  // An invalid value and an unknown key are warnings and the default — the
  // alternative is `rules` refusing to write the file a session needs.
  const bad = workflowSettings({ OMELETTE_HOME: home({ workflow: { merge: 'squash', gate: 'ci' } }) });
  assert.equal(bad.merge, 'session');
  assert.equal(bad.sources.merge, 'default');
  assert.ok(bad.warnings.some((w) => /workflow\.merge = "squash" is invalid — ignored/.test(w)), bad.warnings.join(' | '));
  assert.ok(bad.warnings.some((w) => /workflow\.gate is not a known key — ignored/.test(w)), bad.warnings.join(' | '));

  // A block of the wrong shape, and a malformed file: the same rule.
  const shape = workflowSettings({ OMELETTE_HOME: home({ workflow: 'pr' }) });
  assert.equal(shape.merge, 'session');
  assert.ok(shape.warnings.some((w) => /workflow is not an object — ignored/.test(w)), shape.warnings.join(' | '));
  const broken = workflowSettings({ OMELETTE_HOME: home('{ not json') });
  assert.equal(broken.merge, 'session');
  assert.ok(broken.warnings.some((w) => /fleet config:/.test(w)));

  // The unit layer is untouched by any of it.
  const dir = home({ workflow: { merge: 'pr' }, units: { codex: { timeoutS: 7 } } });
  assert.equal(unitConfig({ unit: 'codex', supportedModes: MODES_CODEX, env: { OMELETTE_HOME: dir } }).values.timeoutS, 7);
});

test('an agent model holding a C1 control or a bidi override is rejected — default kept, a warning; plain is accepted', async () => {
  const { agentSettings } = await import('../core/rules.mjs');
  const spec = AGENT_SETTINGS_SCHEMA.coder.model;
  assert.deepEqual(coerce(spec, 'op\u009bus'), { ok: false });
  assert.deepEqual(coerce(spec, 'opus‮'), { ok: false });
  assert.deepEqual(coerce(spec, 'opus­'), { ok: false });
  assert.deepEqual(coerce(spec, 'opus\u{e0041}'), { ok: false });
  assert.deepEqual(coerce(spec, 'opus'), { ok: true, value: 'opus' });
  for (const bad of ['op\u009bus', 'opus‮']) {
    const dir = home({ agents: { coder: { model: bad } } });
    const s = agentSettings({ OMELETTE_HOME: dir });
    assert.equal(s.coder.model, 'claude-opus-5-6', 'the default (an exact id since 1.6.1 Task 2) stays in force');
    assert.equal(s.sources.coder.model, 'default');
    assert.ok(s.warnings.some((w) => w.startsWith('fleet config: agents.coder.model = ') && w.endsWith('is invalid — ignored')), s.warnings.join('\n'));
  }
  const good = agentSettings({ OMELETTE_HOME: home({ agents: { coder: { model: 'opus' } } }) });
  assert.equal(good.sources.coder.model, 'file');
  assert.deepEqual(good.warnings, []);
});

// ── the config layer, 2026-12-23 ─────────────────────────────────────────────

test('a key every object inherits is an unknown key like any other: units, defaults, handoff and workflow warn about it', () => {
  const env = { OMELETTE_HOME: home('{"defaults":{"valueOf":1},"units":{"codex":{"toString":1,"__proto__":1}},"handoff":{"constructor":1},"workflow":{"toString":1}}') };
  const said = [unitConfig({ unit: 'codex', env }), handoffSettings(env), workflowSettings(env)].flatMap((r) => r.warnings);
  assert.deepEqual(said.sort(), [
    'defaults.valueOf', 'handoff.constructor', 'units.codex.__proto__', 'units.codex.toString', 'workflow.toString',
  ].map((key) => `fleet config: ${key} is not a known key — ignored`));
});

test('the cached parse is reused only for the same file: a link moved to another of the same mtime and size, and an edit that keeps the mtime, are read', { skip: process.platform === 'win32' && 'POSIX links' }, () => {
  const dir = home();
  const env = { OMELETTE_HOME: dir };
  const path = join(dir, 'fleet.config.json');
  const at = new Date('2026-12-01T00:00:00Z');
  const plant = (name, keep) => {
    writeFileSync(join(dir, name), JSON.stringify({ units: { codex: { resultsKeep: keep } } }));
    utimesSync(join(dir, name), at, at);
  };
  const keep = () => loadFleetConfig(env).config.units.codex.resultsKeep;
  plant('a.json', 1);
  plant('b.json', 2);
  symlinkSync('a.json', path);
  assert.equal(keep(), 1);
  assert.equal(loadFleetConfig(env).config, loadFleetConfig(env).config, 'an unchanged file is not parsed again');
  unlinkSync(path);
  symlinkSync('b.json', path);
  assert.equal(keep(), 2, 'another inode');
  plant('b.json', 33);
  assert.equal(keep(), 33, 'another size');
});

test('a fleet home this package makes is 0700 at every writer, and one that exists keeps its mode', { skip: process.platform === 'win32' && 'POSIX modes' }, async () => {
  const root = home();
  const feed = (dir) => createStatus({ unit: 'codex', spawnTools: new Set(), resolve: () => ({ dir, enabled: true }) }).boot();
  const offline = async () => { throw new Error('offline'); };
  const writers = {
    config: (dir) => writeFleetConfig({}, { OMELETTE_HOME: dir }),
    guards: (dir) => recordGuard(join(root, 'guard.mjs'), 'x', '1.0.0', { OMELETTE_HOME: dir }),
    status: feed,
    update: (dir) => cachedCheck({ home: dir, current: '0.1.0', fetchImpl: offline }),
  };
  const before = process.umask(0o022);
  try {
    for (const [name, write] of Object.entries(writers)) {
      const made = join(root, name);
      await write(made);
      assert.equal(statSync(made).mode & 0o777, 0o700, `${name}: made`);
      const kept = join(root, `${name}-kept`);
      mkdirSync(kept);
      chmodSync(kept, 0o755);
      await write(kept);
      assert.equal(statSync(kept).mode & 0o777, 0o755, `${name}: kept`);
    }
  } finally { process.umask(before); }
});

test('a relative OMELETTE_HOME makes no directory, whoever writes', () => {
  const env = { OMELETTE_HOME: '~/fleet-c2' };
  assert.match(configRefusal(env), /"~\/fleet-c2".*not an absolute path/);
  // From a directory of its own: a directory named `~` in the checkout is one `rm -rf ~` away from the reader's home.
  const from = process.cwd();
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-relative-home-')));
  process.chdir(cwd);
  try {
    for (const write of [() => writeFleetConfig({}, env), () => recordGuard('/x/guard.mjs', 'x', '1.0.0', env), () => makeFleetHome(fleetHome(env))]) {
      assert.throws(write, /~\/fleet-c2(", which)? is not an absolute path(?!.*fix the file)/);
    }
    assert.deepEqual(readdirSync(cwd), []);
  } finally { process.chdir(from); }
});

test('a JSON error names the place where the file stops being JSON and holds no byte of it', () => {
  for (const [text, position, line, column] of [
    ['{"units": sk-SECRET}', 10, 1, 11],
    ['{\n  "a": 1,\n  "b": [1, 2, sk-SECRET]\n}', 26, 3, 15],
    ['{"a": {"b": true,}}', 17, 1, 18],
    ['{"a": "sk-SECRET', 6, 1, 7], // the string nobody closed
    ['{"a": "\\q sk-SECRET"}', 6, 1, 7],
    ['{"a": "\\u00e9\\n" sk-SECRET}', 17, 1, 18],
    ['{"a" "sk-SECRET"}', 5, 1, 6],
    ['{sk-SECRET: 1}', 1, 1, 2],
    ['{"a": 01}', 7, 1, 8],
    ['{"a": -1.5e+3, "b": [], "c": {}, "d": null} sk-SECRET', 44, 1, 45],
    ['[1, 2}', 5, 1, 6],
    ['{"a": 1', 7, 1, 8],
    ['', 0, 1, 1],
    ['\ufeff{}', 0, 1, 1],
  ]) {
    assert.throws(() => JSON.parse(text), undefined, text);
    const dir = home(text);
    assert.equal(loadFleetConfig({ OMELETTE_HOME: dir }).error, `${join(dir, 'fleet.config.json')}: not valid JSON at position ${position} (line ${line}, column ${column})`, text);
  }
});
