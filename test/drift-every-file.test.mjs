// orphans-2 T1 (spec .omelette/specs/2026-12-13-orphans-2-design.md, "T1. Drift in every rules
// file"): what the re-pinned tests in tester-workflow-push, tester-release-fix, tester-units-off
// and units-off leave open — both files behind (`run rules and rules --global`), cwd = home
// (one file, the global one), and the guard's line per drifting file, also from a module that
// has only `unitsOffDrift`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, RULES_MARKER, renderHookFile, renderRulesFile } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

/** A temp fleet home (config written) with a project inside it; HOME is `home`, the fleet home by default. */
function setup(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-drift-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return { dir, proj, home: dir };
}
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const projectRules = ({ proj }) => join(proj, '.claude', 'rules', 'omelette-fleet.md');
const globalRules = ({ home }) => join(home, '.claude', 'rules', 'omelette-fleet.md');
/** A rules file of ours that spells none of the sentences: what another version of the package wrote. */
const OTHER_VERSION = `${RULES_MARKER('0.9.0')}\n# Working with the omelette fleet\n`;

/** The CLI with an empty PATH (no `gh`, no network), run in `cwd`; 5 s at most. */
function cli({ dir, home }, cwd, args) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(dir, 'no-path'), HOME: home, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  assert.equal(r.signal, null, `${args.join(' ')} timed out`);
  return r.stdout || '';
}
const policyLines = (out) => out.split('\n').filter((l) => /^(merge|push) policy/.test(l));
/** doctor's `rules` rows about the units switched off, the continuation row included. */
const driftRows = (out) => out.split('\n').filter((l) => /^(rules {9}| {14})rendered with /.test(l));

test('both files of ours behind the configured policy: each state named, and the command re-renders both — doctor and install --rules', () => {
  const p = setup({ version: 1, workflow: { merge: 'pr', push: 'session' } });
  put(projectRules(p), renderRulesFile(VERSION, { merge: 'session', push: 'session' }));
  put(globalRules(p), OTHER_VERSION);
  const want = [
    'merge policy  pr (config; project rules not re-rendered, global rules from another version — run rules and rules --global)',
    'push policy   session (config; project rules rendered, global rules from another version — run rules --global)',
  ];
  assert.deepEqual(policyLines(cli(p, p.proj, ['doctor'])), want);
  assert.deepEqual(policyLines(cli(p, p.proj, ['install', '--rules', '--dry-run', '--units', 'codex'])),
    want.map((l) => l.replace(/^(\w+) policy\s+/, '$1 policy: ')), 'install --rules prints the same value');
});

test('cwd is the home directory: the one file under two spellings is listed once, as the global one', () => {
  const p = setup({ version: 1, workflow: { push: 'session' }, units: { codex: { enabled: false } } });
  // HOME reaches the directory through a link, the process stands in it by its real path: two
  // spellings of one file, on every platform.
  const home = join(p.dir, 'home');
  mkdirSync(home);
  symlinkSync(home, join(p.dir, 'home-link'));
  p.home = join(p.dir, 'home-link');
  put(join(home, '.claude', 'rules', 'omelette-fleet.md'), renderRulesFile(VERSION, {}, []));
  const out = cli(p, home, ['doctor']);
  assert.deepEqual(policyLines(out), [
    'merge policy  session (rules rendered)',
    'push policy   session (config; rules not re-rendered — run rules --global)',
  ]);
  assert.deepEqual(driftRows(out), ['rules         rendered with none switched off, the config says codex — run omelette-fleet rules --global']);
});

// ── the guard's SessionStart ──────────────────────────────────────────────────

const real = (name) => JSON.stringify(pathToFileURL(join(ROOT, 'core', name)).href);
/** A package root: the real ledger module, a stragglers scan that finds nothing, and `rulesBody` as core/rules.mjs. */
function pkg(rulesBody = `export * from ${real('rules.mjs')};\n`) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-drift-pkg-')));
  mkdirSync(join(dir, 'core'));
  writeFileSync(join(dir, 'core', 'ledger.mjs'), `export * from ${real('ledger.mjs')};\n`);
  writeFileSync(join(dir, 'core', 'stragglers.mjs'), `export * from ${real('stragglers.mjs')};\nexport const scanStragglers = () => ({ ok: true, found: [] });\n`);
  writeFileSync(join(dir, 'core', 'rules.mjs'), rulesBody);
  return dir;
}
function guard(root) {
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-drift-guard-'))), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], VERSION, { enabled: true }, root));
  return path;
}
function sessionStart(path, { proj, dir }) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify({ cwd: proj, hook_event_name: 'SessionStart', source: 'startup' }),
    encoding: 'utf8', cwd: proj, timeout: 5000,
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
}
const GUARD_LINE = (a, b) => `omelette-fleet: the rules file was rendered with ${a} switched off, the fleet config says ${b} — run omelette-fleet rules`;

test('both files of ours drift: doctor has a row for each, the second a continuation row, and the guard a line for each; a guard on a module without unitsOffDrifts still prints one', () => {
  const p = setup({ version: 1, units: { codex: { enabled: false } } });
  put(projectRules(p), renderRulesFile(VERSION, {}, ['grok']));
  put(globalRules(p), renderRulesFile(VERSION, {}, []));
  assert.deepEqual(driftRows(cli(p, p.proj, ['doctor'])), [
    'rules         rendered with grok switched off, the config says codex — run omelette-fleet rules',
    '              rendered with none switched off, the config says codex — run omelette-fleet rules --global',
  ]);
  assert.equal(sessionStart(guard(pkg()), p), `${GUARD_LINE('grok', 'codex')}\n${GUARD_LINE('none', 'codex')} --global\n`);
  // A core/rules.mjs from before unitsOffDrifts: the first drifting file, as the guard said before.
  assert.equal(sessionStart(guard(pkg(`export { unitsOffDrift } from ${real('rules.mjs')};\n`)), p), `${GUARD_LINE('grok', 'codex')}\n`);
});
