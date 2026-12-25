// harness T5 (spec .omelette/specs/2026-12-10-harness-design.md, C2 "A disabled unit is
// visible"): a unit switched off in the fleet config leaves the rendered rules file's
// routing table — its rows dropped or given their fallback, one sentence under the
// opening paragraph, a marker on line 2 — and `doctor` and the guard's SessionStart say
// when the rendered file and the config disagree. With every unit on, the render is
// BASE's byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, RULES_MARKER, parseRulesMarker, renderHookFile, renderRulesFile } from '../core/rules.mjs';
import { ledger, PRINT_MARKER, project } from './fixtures/ledger-1.7.3.mjs';
import geminiUnit from '../units/gemini/adapter.mjs';
import grokUnit from '../units/grok/adapter.mjs';
import codexUnit from '../units/codex/adapter.mjs';
import mistralUnit from '../units/mistral/adapter.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const ADAPTERS = { gemini: geminiUnit, grok: grokUnit, codex: codexUnit, mistral: mistralUnit };
const ORDER = ['gemini', 'grok', 'codex', 'mistral'];

// ── the routing table as BASE renders it ───────────────────────────────────────

const ROW = {
  head: '| Task | Route to |',
  sep: '|---|---|',
  web: '| Grounded web research, fact synthesis | Gemini `gemini_research` — search only, it opens no exact page |',
  deep: '| Multi-source deep research (~5 CLI runs, minutes) | Gemini `gemini_deep_research`, deliberately |',
  files: '| Reading local images / PDFs / screenshots | Gemini `gemini_research`, absolute path, "view the file directly, no terminal commands"; a file outside `cwd` needs `gemini.allowRead=true` (SECURITY, Recommended agy allow-rules) |',
  cheap: '| Cheap second opinion, mechanical review, volume sweeps | Grok `grok_research` / `grok_code_review` (reads its `cwd` only), then verify |',
  review: '| Strongest code review, sandboxed terminal analysis | Codex `codex_code_review`, absolute `cwd` |',
  running: '| Research that depends on running things | Codex `codex_research` |',
  astra: '| Final pre-release security audit, when the release lets new input reach a shell, a file or the network | Codex on `gpt-6.3-astra` (heavy reviews only; the default is `gpt-6.1-sol`) — 2–3 runs per release, not per PR; otherwise skipped, with a ledger line |',
  repro: '| Security review by a model that reproduces | Mistral `mistral_security_review`, then `mistral_security_repro` under `OMELETTE_ALLOW_REPRO=1` — a disposable clone under a kernel sandbox, a diff the session applies |',
  tie: '| Tie-breaker when Grok and Helium disagree | Gemini `Gemini 4 Neon (High)`; if refused, Codex `gpt-6.1-sol` |',
  image: '| Image generation / editing | any `_image` tool / Grok `grok_image_edit` |',
  session: '| Architecture, planning, UI taste, any file edit, git, deploy, publish | **this session** |',
  result: '| A client timeout dropped an answer | `<unit>_result` on that unit (no id = the newest) — it was spooled before the response was sent; nothing is re-run |',
};
/** The rows that change with Codex, Gemini or an image unit off, as C2 words them. */
const ASTRA_OFF = '| Final pre-release security audit, when the release lets new input reach a shell, a file or the network | not available while Codex is switched off — say so at the release that needs it |';
const TIE_GEMINI = '| Tie-breaker when Grok and Helium disagree | Gemini `Gemini 4 Neon (High)` |';
const TIE_CODEX = '| Tie-breaker when Grok and Helium disagree | Codex `gpt-6.1-sol` |';
const image = (route) => `| Image generation / editing | ${route} |`;
const BASE_TABLE = Object.values(ROW);

const OPENING = 'Gemini, Grok, Codex and Mistral are wired into this session as **read-only units**. They research, review and propose; **this session applies**. Nothing a unit returns reaches the code, a document or a decision until the session has checked it against the code and the plan.';
const sentence = (names) => `**Switched off in the fleet config: ${names}** — do not call them; a row below that named one gives its fallback or is gone.`;
const marker = (names) => `<!-- units-off: ${names} -->`;

/** The table of a rendered file: every line that opens with `|`. */
const table = (text) => text.split('\n').filter((l) => l.startsWith('|'));
const POLICIES = [['session', 'operator'], ['session', 'session'], ['pr', 'operator'], ['pr', 'session']];

// ── CLI and guard harness: a temp fleet home, HOME and project, nothing real read ──

/** A temp dir holding the fleet config (when given) and a project directory. */
function setup(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-units-off-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  if (config !== undefined) writeConfig(dir, config);
  return { dir, proj };
}
const writeConfig = (dir, config) => writeFileSync(join(dir, 'fleet.config.json'), typeof config === 'string' ? config : JSON.stringify(config));
const off = (...units) => ({ version: 1, units: Object.fromEntries(units.map((u) => [u, { enabled: false }])) });

/** The CLI under the temp home; an empty PATH, so `doctor` finds no `gh` and no vendor CLI. */
function cli({ dir, proj }, args) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: proj, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  assert.equal(r.signal, null, `${args.join(' ')} timed out`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}
const projectRules = ({ proj }) => join(proj, '.claude', 'rules', 'omelette-fleet.md');
const globalRules = ({ dir }) => join(dir, '.claude', 'rules', 'omelette-fleet.md');
/** doctor's units-off line, or none. */
const driftLines = (out) => out.split('\n').filter((l) => l.startsWith('rules') && l.includes('rendered with'));

// ── every unit on: BASE, byte for byte ─────────────────────────────────────────

test('every unit on: the render is the one with no unit list at all, under the four policies, and the table is BASE\'s', () => {
  for (const [merge, push] of POLICIES) {
    const base = renderRulesFile('1.2.0', { merge, push });
    assert.equal(renderRulesFile('1.2.0', { merge, push }, []), base, `${merge}/${push}`);
    assert.deepEqual(table(base), BASE_TABLE, `${merge}/${push}: the routing table`);
    assert.equal(base.split('\n')[1], '# Working with the omelette fleet', 'no marker on line 2');
    assert.ok(!base.includes('Switched off') && !base.includes('units-off') && !base.includes('{{'), 'no sentence, no marker, no tag');
  }
});

test('every unit on through the CLI: a config naming all four enabled prints what an empty config prints', () => {
  const empty = setup();
  const all = setup({ version: 1, units: Object.fromEntries(ORDER.map((u) => [u, { enabled: true }])) });
  const printed = cli(empty, ['rules', '--print']);
  assert.equal(printed.code, 0, printed.err);
  assert.equal(cli(all, ['rules', '--print']).out, printed.out);
  assert.equal(printed.out, renderRulesFile(VERSION));
});

// ── one unit off ───────────────────────────────────────────────────────────────

test('codex off: the marker on line 2, the sentence under the opening paragraph, its rows gone or at their fallback, nothing else moved', () => {
  for (const [merge, push] of POLICIES) {
    const on = renderRulesFile('1.2.0', { merge, push });
    const expected = on
      .replace(`${RULES_MARKER('1.2.0')}\n`, `${RULES_MARKER('1.2.0')}\n${marker('codex')}\n`)
      .replace(`${OPENING}\n`, `${OPENING}\n\n${sentence('Codex')}\n`)
      .replace(`${ROW.review}\n`, '')
      .replace(`${ROW.running}\n`, '')
      .replace(ROW.astra, ASTRA_OFF)
      .replace(ROW.tie, TIE_GEMINI)
      .replace(ROW.image, image('`gemini_image` or `grok_image` / Grok `grok_image_edit`'));
    assert.equal(renderRulesFile('1.2.0', { merge, push }, ['codex']), expected, `${merge}/${push}`);
  }
});

test('codex off through the CLI: `rules --print` and the written file carry it, and line 1 still parses as ours', () => {
  const p = setup(off('codex'));
  const printed = cli(p, ['rules', '--print']);
  assert.equal(printed.out, renderRulesFile(VERSION, {}, ['codex']));
  assert.equal(cli(p, ['rules']).code, 0);
  const written = readFileSync(projectRules(p), 'utf8');
  assert.equal(written, printed.out);
  assert.equal(parseRulesMarker(written), VERSION);
  assert.equal(written.split('\n')[1], marker('codex'));
});

test('gemini, grok and mistral off, each alone: the sentence names it by its label, and the table reads as C2 says', () => {
  const cases = {
    gemini: [ROW.head, ROW.sep, ROW.cheap, ROW.review, ROW.running, ROW.astra, ROW.repro, TIE_CODEX,
      image('`grok_image` or `codex_image` / Grok `grok_image_edit`'), ROW.session, ROW.result],
    grok: [ROW.head, ROW.sep, ROW.web, ROW.deep, ROW.files, ROW.review, ROW.running, ROW.astra, ROW.repro,
      image('`gemini_image` or `codex_image`'), ROW.session, ROW.result],
    mistral: BASE_TABLE.filter((r) => r !== ROW.repro),
  };
  for (const [unit, rows] of Object.entries(cases)) {
    const text = renderRulesFile('1.2.0', {}, [unit]);
    assert.deepEqual(table(text), rows, unit);
    assert.equal(text.split('\n')[1], marker(unit), unit);
    assert.ok(text.includes(`${OPENING}\n\n${sentence(ADAPTERS[unit].label)}\n\n## Operating model for the session`), unit);
  }
});

test('the image row names the `_image` tool of whichever image unit is left on, and is gone when none is', () => {
  const imageUnits = ORDER.filter((u) => ADAPTERS[u].tools.some((t) => t.name === `${u}_image`));
  assert.ok(imageUnits.length > 1, 'more than one unit generates images');
  for (const unit of imageUnits) {
    const text = renderRulesFile('1.2.0', {}, imageUnits.filter((u) => u !== unit));
    const row = table(text).find((r) => r.startsWith('| Image generation / editing |'));
    assert.equal(row, image(`\`${unit}_image\`${unit === 'grok' ? ' / Grok `grok_image_edit`' : ''}`), unit);
  }
  assert.ok(!renderRulesFile('1.2.0', {}, imageUnits).includes('| Image generation'), 'no image unit on: no row');
  for (const unit of ORDER.filter((u) => !imageUnits.includes(u))) {
    assert.ok(table(renderRulesFile('1.2.0', {}, [unit])).includes(ROW.image), `${unit} off leaves the image row as it is`);
  }
});

// ── two, three, four off ──────────────────────────────────────────────────────

test('two off: grok and codex — the tie-breaker goes with grok; gemini and codex — it goes with both', () => {
  const gc = renderRulesFile('1.2.0', {}, ['codex', 'grok']);
  assert.equal(gc.split('\n')[1], marker('grok, codex'), 'the fleet order, whatever order it was given in');
  assert.ok(gc.includes(sentence('Grok and Codex')));
  assert.deepEqual(table(gc), [ROW.head, ROW.sep, ROW.web, ROW.deep, ROW.files, ASTRA_OFF, ROW.repro, image('`gemini_image`'), ROW.session, ROW.result]);
  const gm = renderRulesFile('1.2.0', {}, ['gemini', 'codex']);
  assert.equal(gm.split('\n')[1], marker('gemini, codex'));
  assert.ok(gm.includes(sentence('Gemini and Codex')));
  assert.deepEqual(table(gm), [ROW.head, ROW.sep, ROW.cheap, ASTRA_OFF, ROW.repro, image('`grok_image` / Grok `grok_image_edit`'), ROW.session, ROW.result]);
});

test('three off: gemini, grok and codex — joined as prose, no image row, the astra row at its fallback', () => {
  const text = renderRulesFile('1.2.0', {}, ['gemini', 'grok', 'codex']);
  assert.ok(text.includes(sentence('Gemini, Grok and Codex')));
  assert.equal(text.split('\n')[1], marker('gemini, grok, codex'));
  assert.deepEqual(table(text), [ROW.head, ROW.sep, ASTRA_OFF, ROW.repro, ROW.session, ROW.result]);
});

test('all four off: the table keeps its header, the astra fallback, the `this session` row and the result row', () => {
  const text = renderRulesFile('1.2.0', {}, ORDER);
  assert.ok(text.includes(sentence('Gemini, Grok, Codex and Mistral')));
  assert.equal(text.split('\n')[1], marker('gemini, grok, codex, mistral'));
  assert.deepEqual(table(text), [ROW.head, ROW.sep, ASTRA_OFF, ROW.session, ROW.result]);
  // The "Never a sole source" bullets are not the routing table: they stay.
  for (const line of renderRulesFile('1.2.0').split('\n').filter((l) => /^- \*\*(Grok|Mistral)\*\*|^- Codex is the strongest/.test(l))) {
    assert.ok(text.split('\n').includes(line), line);
  }
});

test('names that are not units, and a value that is not a list, render as every unit on', () => {
  const base = renderRulesFile('1.2.0');
  assert.equal(renderRulesFile('1.2.0', {}, ['claude', 'Codex']), base);
  assert.equal(renderRulesFile('1.2.0', {}, 'codex'), base);
  assert.equal(renderRulesFile('1.2.0', {}, null), base);
});

// ── `enabled` as the schema reads it ──────────────────────────────────────────

test('`enabled` as the config schema reads it: the true/false words count, any other value is ignored, `defaults` applies to all', () => {
  const second = (config) => cli(setup(config), ['rules', '--print']).out.split('\n')[1];
  const unitSays = (value) => second({ version: 1, units: { codex: { enabled: value } } });
  assert.equal(unitSays('off'), marker('codex'));
  assert.equal(unitSays('No'), marker('codex'));
  assert.equal(unitSays(false), marker('codex'));
  for (const ignored of [0, 'nope', null, {}]) assert.equal(unitSays(ignored), '# Working with the omelette fleet', JSON.stringify(ignored));
  assert.equal(second({ version: 1, defaults: { enabled: false }, units: { codex: { enabled: true } } }), marker('gemini, grok, mistral'));
  // What lets the render, doctor and the guard read `enabled` from the file alone: no unit maps it to an env name or a built-in.
  for (const [name, a] of Object.entries(ADAPTERS)) {
    assert.ok(!Object.hasOwn(a.envMap || {}, 'enabled') && !Object.hasOwn(a.builtin || {}, 'enabled') && !Object.hasOwn(a.extraSchema || {}, 'enabled'), name);
  }
});

test('set <unit>.enabled says that `rules` re-renders the rules file and names the key, as a workflow key beside it does; another unit key says nothing of it', () => {
  const note = (key) => `  note: \`omelette-fleet rules\` re-renders the rules file with the new ${key}.`;
  const notes = (r) => { assert.equal(r.code, 0, r.err); return r.out.split('\n').filter((l) => l.includes('re-renders the rules file')).sort(); };
  const p = setup();
  assert.deepEqual(notes(cli(p, ['set', 'codex.enabled=false'])), [note('codex.enabled')]);
  assert.deepEqual(notes(cli(p, ['set', 'grok.enabled=false', 'workflow.push=session', 'codex.enabled=true'])), ['codex.enabled', 'grok.enabled', 'workflow.push'].map(note));
  assert.deepEqual(notes(cli(p, ['set', 'codex.timeoutS=300'])), []);
});

// ── doctor ────────────────────────────────────────────────────────────────────

test('doctor: no line while the rendered file and the config agree, all on or codex off', () => {
  for (const config of [undefined, off('codex')]) {
    const p = setup(config);
    assert.equal(cli(p, ['rules']).code, 0);
    const r = cli(p, ['doctor']);
    assert.deepEqual(driftLines(r.out), [], JSON.stringify(config));
    assert.match(r.out, /^push policy {3}/m, 'the block it belongs to was printed');
  }
});

test('doctor: the config changed after the render, either way, is one line', () => {
  const p = setup();
  assert.equal(cli(p, ['rules']).code, 0);
  writeConfig(p.dir, off('codex'));
  assert.deepEqual(driftLines(cli(p, ['doctor']).out), ['rules         rendered with none switched off, the config says codex — run omelette-fleet rules']);
  const q = setup(off('codex'));
  assert.equal(cli(q, ['rules']).code, 0);
  writeConfig(q.dir, { version: 1 });
  assert.deepEqual(driftLines(cli(q, ['doctor']).out), ['rules         rendered with codex switched off, the config says none — run omelette-fleet rules']);
  writeConfig(q.dir, off('grok', 'codex'));
  assert.deepEqual(driftLines(cli(q, ['doctor']).out), ['rules         rendered with codex switched off, the config says grok, codex — run omelette-fleet rules']);
  assert.equal(cli(q, ['rules']).code, 0);
  assert.deepEqual(driftLines(cli(q, ['doctor']).out), [], 'and a fresh render clears it');
});

test('doctor: the project file answers before the global one, a file that is not ours answers nothing, and no file is no line; the command names the scope that answered', () => {
  const p = setup(off('codex'));
  assert.equal(cli(p, ['rules', '--global']).code, 0); // the global file: codex off, in step
  assert.deepEqual(driftLines(cli(p, ['doctor']).out), [], 'the global file alone, in step');
  writeConfig(p.dir, { version: 1 });
  assert.deepEqual(driftLines(cli(p, ['doctor']).out), ['rules         rendered with codex switched off, the config says none — run omelette-fleet rules --global'], 'the global file alone, behind: the command that re-renders IT');
  assert.equal(cli(p, ['rules']).code, 0); // the project file: every unit on
  writeConfig(p.dir, off('codex'));
  assert.deepEqual(driftLines(cli(p, ['doctor']).out), ['rules         rendered with none switched off, the config says codex — run omelette-fleet rules'], 'the project file answers');
  writeFileSync(projectRules(p), '# my own rules\n');
  assert.deepEqual(driftLines(cli(p, ['doctor']).out), [], 'an unmarked project file is passed over: the global one answers, in step');
  rmSync(globalRules(p));
  assert.deepEqual(driftLines(cli(p, ['doctor']).out), [], 'no rules file of ours: no line');
});

// ── the guard's SessionStart ──────────────────────────────────────────────────

/** A package whose core is the real one but for a stragglers scan that finds nothing (`rules`: false leaves core/rules.mjs out). */
function pkg({ rules = true } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-units-off-pkg-')));
  mkdirSync(join(dir, 'core'));
  const real = (name) => JSON.stringify(pathToFileURL(join(ROOT, 'core', name)).href);
  writeFileSync(join(dir, 'core', 'ledger.mjs'), `export * from ${real('ledger.mjs')};\n`);
  writeFileSync(join(dir, 'core', 'stragglers.mjs'), `export * from ${real('stragglers.mjs')};\nexport const scanStragglers = () => ({ ok: true, found: [] });\n`);
  if (rules) writeFileSync(join(dir, 'core', 'rules.mjs'), `export * from ${real('rules.mjs')};\n`);
  return dir;
}
function guard(root = pkg()) {
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-units-off-guard-'))), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], VERSION, { enabled: true }, root));
  return path;
}
/** One guard run; `home` is HOME and the fleet home. */
function fire(path, event, home) {
  const r = spawnSync(process.execPath, [path], {
    input: JSON.stringify(event), encoding: 'utf8', cwd: event.cwd, timeout: 5000,
    env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}
const start = (cwd, source = 'startup') => ({ cwd, hook_event_name: 'SessionStart', source });
const GUARD_LINE = (rendered, config) => `omelette-fleet: the rules file was rendered with ${rendered} switched off, the fleet config says ${config} — run omelette-fleet rules`;
const context = (line) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${line}\n` } });
/** A project whose rules file was rendered with `rendered` off, under a fleet config `config`. */
function rendered(renderedOff, config) {
  const p = setup(config);
  mkdirSync(dirname(projectRules(p)), { recursive: true });
  writeFileSync(projectRules(p), renderRulesFile(VERSION, {}, renderedOff));
  return p;
}

test('guard SessionStart: out of step, either way, is the one line, on every source; in step is nothing', () => {
  const g = guard();
  const behind = rendered([], off('codex'));
  for (const source of ['startup', 'resume', 'clear', 'compact']) {
    const r = fire(g, start(behind.proj, source), behind.dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, context(GUARD_LINE('none', 'codex')), source);
  }
  const ahead = rendered(['gemini', 'codex'], { version: 1 });
  assert.equal(fire(g, start(ahead.proj), ahead.dir).stdout, context(GUARD_LINE('gemini, codex', 'none')));
  for (const [renderedOff, config] of [[[], undefined], [['codex'], off('codex')]]) {
    const p = rendered(renderedOff, config);
    const r = fire(g, start(p.proj), p.dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '', JSON.stringify(config));
  }
});

test('guard SessionStart: the command names the scope that answered — `--global` for the global file, none for the project\'s or from a rules module that names no scope', () => {
  const p = setup(off('codex'));
  mkdirSync(dirname(globalRules(p)), { recursive: true });
  writeFileSync(globalRules(p), renderRulesFile(VERSION, {}, []));
  const g = guard();
  assert.equal(fire(g, start(p.proj), p.dir).stdout, context(`${GUARD_LINE('none', 'codex')} --global`), 'the global file alone, behind');
  // An older core/rules.mjs (no unitsOffDrifts): the same answer without `scope` keeps the line as it was.
  const older = pkg();
  writeFileSync(join(older, 'core', 'rules.mjs'), 'export const unitsOffDrift = () => ({ rendered: [], config: [\'codex\'], path: \'/x\' });\n');
  assert.equal(fire(guard(older), start(p.proj), p.dir).stdout, context(GUARD_LINE('none', 'codex')), 'no scope in the answer');
  mkdirSync(dirname(projectRules(p)), { recursive: true });
  writeFileSync(projectRules(p), renderRulesFile(VERSION, {}, ['grok']));
  assert.equal(fire(g, start(p.proj), p.dir).stdout, context(`${GUARD_LINE('grok', 'codex')}\n${GUARD_LINE('none', 'codex')} --global`), 'both files behind: the project\'s line, then the global one\'s');
});

test('guard SessionStart: on clear the line rides the print, after the marker and before the newest handoff', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-10 10:00 — lane)', 'state lane'));
  p.write('.claude/rules/omelette-fleet.md', renderRulesFile(VERSION));
  const home = setup(off('mistral')).dir;
  const r = fire(guard(), { cwd: p.dir, hook_event_name: 'SessionStart', source: 'clear' }, home);
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.equal(text, `${PRINT_MARKER}${GUARD_LINE('none', 'mistral')}\n\n--- ledger-lane.md · last handoff ---\n## Handoff (2026-12-10 10:00 — lane)\nstate lane\n`);
});

test('guard SessionStart: a garbled, unreadable or oversized config, no rules file of ours, or a package without the module: nothing, exit 0', () => {
  const g = guard();
  const garbled = rendered(['codex'], '{ "units": ');
  const unreadable = rendered(['codex']);
  mkdirSync(join(unreadable.dir, 'fleet.config.json'));
  const oversized = rendered([], JSON.stringify({ version: 1, units: { codex: { enabled: false } }, pad: 'x'.repeat(1024 * 1024) }));
  const none = setup(off('codex'));
  const foreign = setup(off('codex'));
  mkdirSync(dirname(projectRules(foreign)), { recursive: true });
  writeFileSync(projectRules(foreign), '# my own rules\n');
  for (const [name, p] of Object.entries({ garbled, unreadable, oversized, none, foreign })) {
    const r = fire(g, start(p.proj), p.dir);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.equal(r.stdout, '', name);
  }
  assert.deepEqual(driftLines(cli(oversized, ['doctor']).out), ['rules         rendered with none switched off, the config says codex — run omelette-fleet rules'], 'doctor reads the oversized config all the same');
  const behind = rendered([], off('codex'));
  const r = fire(guard(pkg({ rules: false })), start(behind.proj), behind.dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '', 'a package without core/rules.mjs');
});

test('guard PreToolUse: a stale render changes nothing about a refusal — exit 2, the role named, nothing about units', () => {
  const p = rendered([], off('codex'));
  const r = fire(guard(), { cwd: p.proj, hook_event_name: 'PreToolUse', agent_type: 'omelette-coder', tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }, p.dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /omelette-coder/);
  assert.ok(!r.stderr.includes('switched off') && r.stdout === '', 'the units-off line is a SessionStart line only');
});
