// orphans-2 T1 (tester): what test/drift-every-file.test.mjs and the re-pinned tests leave open —
// the API (`rulesFilesOfOurs`, `unitsOffDrifts`, the legacy `unitsOffDrift`) at its edges, two
// files both from another version, and the guard's handling of what a module's answer holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, MERGE_SENTENCES, PUSH_SENTENCES, renderHookFile, renderRulesFile, unitsOffDrift, unitsOffDrifts } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

function setup(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tdrift-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return { dir, proj, env: { HOME: dir, OMELETTE_HOME: dir, CLAUDE_CONFIG_DIR: join(dir, '.claude') } };
}
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const projectRules = (p) => join(p.proj, '.claude', 'rules', 'omelette-fleet.md');
const globalRules = (p) => join(p.dir, '.claude', 'rules', 'omelette-fleet.md');
const at = (p, extra = {}) => ({ cwd: p.proj, env: p.env, ...extra });
const CODEX_OFF = { version: 1, units: { codex: { enabled: false } } };

test('unitsOffDrifts: [] for a config that cannot be read, or one past configMaxBytes, however many files drift', () => {
  const p = setup('{ not json');
  put(projectRules(p), renderRulesFile(VERSION, {}, ['grok']));
  put(globalRules(p), renderRulesFile(VERSION, {}, ['grok']));
  assert.deepEqual(unitsOffDrifts(at(p)), [], 'garbled config');
  const q = setup(CODEX_OFF);
  put(projectRules(q), renderRulesFile(VERSION, {}, []));
  put(globalRules(q), renderRulesFile(VERSION, {}, []));
  assert.equal(unitsOffDrifts(at(q)).length, 2, 'the same pair drifts under a config that reads');
  assert.deepEqual(unitsOffDrifts(at(q, { configMaxBytes: 5 })), [], 'config past the cap');
  assert.equal(unitsOffDrift(at(q, { configMaxBytes: 5 })), null);
});

// ── doctor: two files, both from another version ──────────────────────────────

function doctorPolicy(p, cwd) {
  const r = spawnSync(process.execPath, [BIN, 'doctor'], {
    cwd, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(p.dir, 'no-path'), HOME: p.dir, OMELETTE_HOME: p.dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  assert.equal(r.signal, null, 'doctor timed out');
  return r.stdout.split('\n').filter((l) => /^(merge|push) policy/.test(l));
}

test('doctor: the policy sentence past the first 8 KiB of a file of ours is still read (renderedPolicy keeps its own read size)', () => {
  const p = setup({ version: 1, workflow: { merge: 'session', push: 'session' } });
  const pad = `\n${'x'.repeat(9000)}\n`;
  const text = renderRulesFile(VERSION, { merge: 'session', push: 'session' })
    .replace(MERGE_SENTENCES.session, () => pad + MERGE_SENTENCES.session)
    .replace(PUSH_SENTENCES.session, () => pad + PUSH_SENTENCES.session);
  assert.ok(text.indexOf(PUSH_SENTENCES.session) > 8192 && text.indexOf(MERGE_SENTENCES.session) > 8192);
  put(projectRules(p), text);
  assert.deepEqual(doctorPolicy(p, p.proj), ['merge policy  session (rules rendered)', 'push policy   session (rules rendered)']);
});

// ── the guard reads what the module answers ───────────────────────────────────

const real = (name) => JSON.stringify(pathToFileURL(join(ROOT, 'core', name)).href);
function guardOver(rulesBody) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tdrift-pkg-')));
  mkdirSync(join(root, 'core'));
  writeFileSync(join(root, 'core', 'ledger.mjs'), `export * from ${real('ledger.mjs')};\n`);
  writeFileSync(join(root, 'core', 'stragglers.mjs'), `export * from ${real('stragglers.mjs')};\nexport const scanStragglers = () => ({ ok: true, found: [] });\n`);
  writeFileSync(join(root, 'core', 'rules.mjs'), rulesBody);
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tdrift-guard-'))), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], VERSION, { enabled: true }, root));
  return path;
}
function sessionStart(guard, p) {
  const r = spawnSync(process.execPath, [guard], {
    input: JSON.stringify({ cwd: p.proj, hook_event_name: 'SessionStart', source: 'startup' }),
    encoding: 'utf8', cwd: p.proj, timeout: 5000,
    env: { PATH: process.env.PATH, HOME: p.dir, OMELETTE_HOME: p.dir },
  });
  assert.equal(r.signal, null, 'the guard hung');
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
}
const LINE = (a, b, cmd = 'omelette-fleet rules') => `omelette-fleet: the rules file was rendered with ${a} switched off, the fleet config says ${b} — run ${cmd}`;

test('guard: unitsOffDrifts wins over unitsOffDrift; a non-object entry is dropped and the rest print; no scope = the plain command', () => {
  const p = setup(CODEX_OFF);
  const body = 'export const unitsOffDrift = () => ({ rendered: [], config: ["stale"], scope: "project" });\n'
    + 'export const unitsOffDrifts = () => [null, "x", { rendered: ["a"], config: ["b"] }, { rendered: [], config: ["c"], scope: "global" }, { rendered: "no", config: [] }];\n';
  assert.equal(sessionStart(guardOver(body), p), `${LINE('a', 'b')}\n${LINE('none', 'c', 'omelette-fleet rules --global')}\n`);
});

test('guard: a unitsOffDrifts that throws or answers a non-array prints nothing and exits 0', () => {
  const p = setup(CODEX_OFF);
  assert.equal(sessionStart(guardOver('export const unitsOffDrifts = () => { throw new Error("x"); };\n'), p), '');
  assert.equal(sessionStart(guardOver('export const unitsOffDrifts = () => ({ rendered: [], config: ["c"] });\n'), p), '');
  assert.equal(sessionStart(guardOver('export const unitsOffDrift = () => null;\n'), p), '', 'the old name answering null: no line');
});
