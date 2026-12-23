/**
 * omelette-fleet :: test/cli-model-mark.test.mjs
 * The config table (`show`, `doctor`) marks a configured model the unit's
 * catalog does not list: a catalog sweep (1.11.0 retired the 3.8 Flash ids)
 * leaves an older config naming an id that no longer resolves. Run through
 * the CLI as a child process on a throwaway OMELETTE_HOME.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const MARK = " — not in the catalog's list: ignored at call time";

/** `show <unit>` on a fresh home holding `units` as its config; returns the `model` row. */
function modelRow(unit, units) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-model-mark-'));
  if (units) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units }));
  const r = spawnSync(process.execPath, [BIN, 'show', unit], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  const row = (r.stdout || '').split('\n').find((l) => /^\s+model\s/.test(l));
  assert.ok(row, r.stdout);
  return row;
}

test('show gemini: a retired 3.8 Flash id carries the mark', () => {
  const row = modelRow('gemini', { gemini: { model: 'Gemini 3.8 Flash (High)' } });
  assert.ok(row.endsWith(MARK), row);
});

test('show gemini: a catalog id carries no mark', () => {
  const row = modelRow('gemini', { gemini: { model: 'Gemini Helium (High)' } });
  assert.ok(!row.includes('not in the catalog'), row);
});

test('show gemini: no configured model carries no mark', () => {
  const row = modelRow('gemini');
  assert.ok(!row.includes('not in the catalog'), row);
});

test('show codex: a stale id carries the same unit-neutral mark', () => {
  const row = modelRow('codex', { codex: { model: 'gpt-0-nope' } });
  assert.ok(row.endsWith(MARK), row);
});

test('set: a model outside the catalog is written with the note under its line, gemini.testModel outside it is refused and an empty one takes the key out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-model-set-'));
  const file = join(dir, 'fleet.config.json');
  const set = (...args) => {
    const r = spawnSync(process.execPath, [BIN, 'set', ...args], {
      cwd: dir, encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
    });
    return { code: r.status, err: r.stderr, lines: r.stdout.split('\n') };
  };
  for (const args of [['gemini.testModel=Gemini 0 Nope'], ['gemini.testModel=Claude Opus 5.5 (High)'], ['gemini.testModel=nope', 'codex.timeoutS=900']]) {
    const refused = set(...args);
    assert.equal(refused.code, 1, args.join(' '));
    assert.match(refused.err, /invalid value for gemini\.testModel: ".*" — expected one of the catalog's Gemini models: (?!.*Claude).*Gemini 4 Neon \(High\)/);
    assert.equal(existsSync(file), false, args.join(' '));
  }
  const r = set('codex.model=gpt-0-nope', 'codex.timeoutS=900', 'grok.model=');
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).units.codex.model, 'gpt-0-nope');
  assert.deepEqual(r.lines.flatMap((l, i) => (l.startsWith('  note: ') ? [[r.lines[i - 1].split(' ')[0], l]] : [])),
    [['codex.model', "  note: gpt-0-nope is not in the catalog's list: codex calls will ignore it."]]);
  const known = set('gemini.testModel=Gemini 4 Neon (High)', 'gemini.model=Gemini Helium (High)');
  assert.equal(known.code, 0, known.err);
  assert.equal(known.lines.some((l) => l.includes('note:')), false);
  const cleared = set('gemini.testModel=');
  assert.equal(cleared.code, 0, cleared.err);
  assert.ok(cleared.lines.some((l) => /^gemini\.testModel {2}Gemini 4 Neon \(High\) \[file\] → .+ \[default\]$/.test(l)), cleared.lines.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).units.gemini, { model: 'Gemini Helium (High)' });
});
