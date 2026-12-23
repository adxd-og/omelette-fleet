// harness T5, tester's file (spec .omelette/specs/2026-12-10-harness-design.md, C2): what
// test/units-off.test.mjs leaves open. Every unit subset against the spec's routing rules
// written out independently; `doctor` and the guard's scope cases (a file of ours behind a
// foreign one, a project file in step with a global one behind); a CRLF-converted rendered
// file; the guard's SessionStart with the stragglers line beside the units-off line, and with
// a core/rules.mjs that throws, hangs, lacks the function or whose function throws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, renderHookFile, renderRulesFile } from '../core/rules.mjs';
import { ledger, PRINT_MARKER, project } from './fixtures/ledger-1.7.3.mjs';
import { UNHELD, heldMs } from './fixtures/timer-held.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const ORDER = ['gemini', 'grok', 'codex', 'mistral'];
const LABEL = { gemini: 'Gemini', grok: 'Grok', codex: 'Codex', mistral: 'Mistral' };
const POLICIES = [['session', 'operator'], ['session', 'session'], ['pr', 'operator'], ['pr', 'session']];

// ── the spec's routing rules, written out ─────────────────────────────────────

const rowStart = (task) => `| ${task} | `;
/** The line of a routing row in `text`, found by its first cell. */
const rowOf = (lines, task) => lines.find((l) => l.startsWith(rowStart(task)));
const TASKS = {
  web: 'Grounded web research, fact synthesis',
  deep: 'Multi-source deep research (~5 CLI runs, minutes)',
  files: 'Reading local images / PDFs / screenshots',
  cheap: 'Cheap second opinion, mechanical review, volume sweeps',
  review: 'Strongest code review, sandboxed terminal analysis',
  running: 'Research that depends on running things',
  astra: 'Final pre-release security audit, when the release lets new input reach a shell, a file or the network',
  repro: 'Security review by a model that reproduces',
  tie: 'Tie-breaker when Grok and Helium disagree',
  image: 'Image generation / editing',
};
const ASTRA_OFF_CELL = 'not available while Codex is switched off — say so at the release that needs it';

/** The table the spec says a render shows with `off` switched off: the all-on lines, edited row by row. */
function expectedTable(allOn, off) {
  const on = (u) => !off.includes(u);
  const out = [];
  for (const line of allOn) {
    const task = Object.values(TASKS).find((t) => line.startsWith(rowStart(t)));
    if (!task) { out.push(line); continue; }
    const name = Object.keys(TASKS).find((k) => TASKS[k] === task);
    const keep = {
      web: on('gemini'), deep: on('gemini'), files: on('gemini'), cheap: on('grok'),
      review: on('codex'), running: on('codex'), repro: on('mistral'), astra: true,
      tie: on('grok') && (on('gemini') || on('codex')),
      image: on('gemini') || on('grok') || on('codex'),
    }[name];
    if (!keep) continue;
    if (name === 'astra' && !on('codex')) out.push(`${rowStart(task)}${ASTRA_OFF_CELL} |`);
    else if (name === 'tie' && !on('codex')) out.push(`${rowStart(task)}Gemini \`Gemini 4 Neon (High)\` |`);
    else if (name === 'tie' && !on('gemini')) out.push(`${rowStart(task)}Codex \`gpt-6.1-sol\` |`);
    else if (name === 'image' && !(on('gemini') && on('grok') && on('codex'))) {
      const tools = ['gemini', 'grok', 'codex'].filter(on).map((u) => `\`${u}_image\``).join(' or ');
      out.push(`${rowStart(task)}${tools}${on('grok') ? ' / Grok `grok_image_edit`' : ''} |`);
    } else out.push(line);
  }
  return out;
}

test('every one of the 16 unit subsets, under the four policies: the file is the all-on file with exactly the spec\'s edits, and fits the ceiling', () => {
  for (const [merge, push] of POLICIES) {
    const allOn = renderRulesFile('1.2.0', { merge, push }).split('\n');
    const tableAt = allOn.findIndex((l) => l === '| Task | Route to |');
    let tableEnd = tableAt;
    while (allOn[tableEnd].startsWith('|')) tableEnd++;
    for (let mask = 0; mask < 16; mask++) {
      const off = ORDER.filter((_, i) => mask & (1 << i));
      const tag = `${merge}/${push}/off=${off.join() || 'none'}`;
      const text = renderRulesFile('1.2.0', { merge, push }, off);
      assert.ok(text.length <= 20700, `${tag}: ${text.length} characters`);
      assert.ok(!/\{\{|\}\}/.test(text), `${tag}: a tag or placeholder survived`);
      const lines = text.split('\n');
      // The expected file: the all-on one with the table edited by the spec's rules, the marker after line 1, and the sentence as its own paragraph after the opening one.
      const expected = [...allOn.slice(0, tableAt), ...allOn.slice(tableAt, tableAt + 2), ...expectedTable(allOn.slice(tableAt + 2, tableEnd), off), ...allOn.slice(tableEnd)];
      if (off.length) {
        const names = off.map((u) => LABEL[u]);
        const prose = names.length < 2 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
        const at = expected.findIndex((l) => l.startsWith('Gemini, Grok, Codex and Mistral are wired into'));
        expected.splice(at + 1, 0, '', `**Switched off in the fleet config: ${prose}** — do not call them; a row below that named one gives its fallback or is gone.`);
        expected.splice(1, 0, `<!-- units-off: ${off.join(', ')} -->`);
      }
      assert.deepEqual(lines, expected, tag);
    }
  }
});

// ── CLI and guard scaffolding ─────────────────────────────────────────────────

function setup(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tuo-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return { dir, proj };
}
const off = (...units) => ({ version: 1, units: Object.fromEntries(units.map((u) => [u, { enabled: false }])) });
const projectRules = ({ proj }) => join(proj, '.claude', 'rules', 'omelette-fleet.md');
const globalRules = ({ dir }) => join(dir, '.claude', 'rules', 'omelette-fleet.md');
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
function doctor({ dir, proj }) {
  const r = spawnSync(process.execPath, [BIN, 'doctor'], {
    cwd: proj, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  assert.equal(r.signal, null, 'doctor timed out');
  return r.stdout.split('\n').filter((l) => l.startsWith('rules') && l.includes('rendered with'));
}
const DRIFT = (a, b) => `rules         rendered with ${a} switched off, the config says ${b} — run omelette-fleet rules`;
const GUARD_LINE = (a, b) => `omelette-fleet: the rules file was rendered with ${a} switched off, the fleet config says ${b} — run omelette-fleet rules`;

const real = (name) => JSON.stringify(pathToFileURL(join(ROOT, 'core', name)).href);
const STRAGGLER_LINE = 'stragglers: 1 — 4242 2h unit server with no parent /x/servers/codex.mjs';
/** A package root: the real ledger module, a stragglers module (finding one process or none), and `rulesBody` as core/rules.mjs (null: absent; undefined: the real one). */
function pkg({ rulesBody, stragglers = false } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tuo-pkg-')));
  mkdirSync(join(dir, 'core'));
  writeFileSync(join(dir, 'core', 'ledger.mjs'), `export * from ${real('ledger.mjs')};\n`);
  writeFileSync(join(dir, 'core', 'stragglers.mjs'), `export * from ${real('stragglers.mjs')};\nexport const scanStragglers = () => ({ ok: true, found: ${stragglers ? '[{ pid: 4242 }]' : '[]'} });\n${stragglers ? `export const stragglerLine = () => ${JSON.stringify(STRAGGLER_LINE)};\n` : ''}`);
  if (rulesBody !== null) writeFileSync(join(dir, 'core', 'rules.mjs'), rulesBody === undefined ? `export * from ${real('rules.mjs')};\n` : rulesBody);
  return dir;
}
function guard(root, handoff = { enabled: true }) {
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tuo-guard-'))), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], VERSION, handoff, root));
  return path;
}
/** One guard run; `runIn` is the directory the process starts in (the event's `cwd` unless given), `flags` are node's. */
function fire(path, event, home, runIn = event.cwd, flags = []) {
  const r = spawnSync(process.execPath, [...flags, path], {
    input: JSON.stringify(event), encoding: 'utf8', cwd: runIn, timeout: 6000,
    env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home },
  });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}
const start = (cwd, source = 'startup') => ({ cwd, hook_event_name: 'SessionStart', source });
const contextOf = (r) => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;

// ── doctor and the guard: which file answers ──────────────────────────────────

test('a file that is not ours in the project does not hide a global file of ours that is behind; nor does a project file in step (orphans-2 T1)', () => {
  const g = guard(pkg());
  // Project: somebody else's file. Global: ours, rendered with every unit on, while the config switches codex off.
  const a = setup(off('codex'));
  put(projectRules(a), '# my own rules\n');
  put(globalRules(a), renderRulesFile(VERSION, {}, []));
  assert.deepEqual(doctor(a), [`${DRIFT('none', 'codex')} --global`], 'doctor: the global file answers');
  const r = fire(g, start(a.proj), a.dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(contextOf(r), `${GUARD_LINE('none', 'codex')} --global\n`, 'guard: the global file answers');
  // Project: ours and in step. Global: ours and behind. Both are in a session's context: the global one is named.
  const b = setup(off('codex'));
  put(projectRules(b), renderRulesFile(VERSION, {}, ['codex']));
  put(globalRules(b), renderRulesFile(VERSION, {}, []));
  assert.deepEqual(doctor(b), [`${DRIFT('none', 'codex')} --global`], 'doctor: the global file behind is named');
  assert.equal(contextOf(fire(g, start(b.proj), b.dir)), `${GUARD_LINE('none', 'codex')} --global\n`, 'guard: the global file behind is named');
  // Project absent, global ours and in step: nothing.
  const c = setup(off('codex'));
  put(globalRules(c), renderRulesFile(VERSION, {}, ['codex']));
  assert.deepEqual(doctor(c), []);
  assert.equal(fire(g, start(c.proj), c.dir).stdout, '');
});

test('a rendered file whose line endings were converted to CRLF is still read: in step says nothing, behind says the sets', () => {
  const g = guard(pkg());
  const crlf = (names) => renderRulesFile(VERSION, {}, names).replaceAll('\n', '\r\n');
  const inStep = setup(off('grok', 'codex'));
  put(projectRules(inStep), crlf(['grok', 'codex']));
  assert.deepEqual(doctor(inStep), []);
  assert.equal(fire(g, start(inStep.proj), inStep.dir).stdout, '');
  const behind = setup(off('codex'));
  put(projectRules(behind), crlf(['grok']));
  assert.deepEqual(doctor(behind), [DRIFT('grok', 'codex')]);
  assert.equal(contextOf(fire(g, start(behind.proj), behind.dir)), `${GUARD_LINE('grok', 'codex')}\n`);
});

test('doctor says nothing, and does not fail, when the config cannot be parsed', () => {
  const p = setup('{ "units": ');
  put(projectRules(p), renderRulesFile(VERSION, {}, ['codex']));
  assert.deepEqual(doctor(p), []);
});

// ── the guard: beside the stragglers line, and a rules module that misbehaves ─

test('guard SessionStart: the stragglers line and the units-off line both print, each on its own line, with or without a handoff to print', () => {
  const g = guard(pkg({ stragglers: true }));
  const p = setup(off('codex'));
  put(projectRules(p), renderRulesFile(VERSION, {}, []));
  const r = fire(g, start(p.proj), p.dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(contextOf(r).split('\n').filter(Boolean).sort(), [GUARD_LINE('none', 'codex'), STRAGGLER_LINE].sort());
  const q = project({ git: false });
  q.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-10 10:00 — lane)', 'state lane'));
  q.write('.claude/rules/omelette-fleet.md', renderRulesFile(VERSION, {}, []));
  const home = setup(off('mistral')).dir;
  const t = contextOf(fire(g, start(q.dir, 'clear'), home));
  assert.ok(t.startsWith(PRINT_MARKER), 'the marker leads');
  const head = t.slice(PRINT_MARKER.length, t.indexOf('--- ledger-lane.md'));
  assert.deepEqual(head.split('\n').filter(Boolean).sort(), [GUARD_LINE('none', 'mistral'), STRAGGLER_LINE].sort());
  assert.ok(t.includes('## Handoff (2026-12-10 10:00 — lane)\nstate lane'), 'the handoff still prints');
});

test('guard SessionStart: a core/rules.mjs that throws at import, lacks the function, hangs, or whose function throws or answers nonsense: nothing, exit 0, the stragglers line intact', () => {
  const bodies = {
    'syntax error': 'export const x = ;',
    'throws at import': 'throw new Error("boom");',
    'lacks the function': 'export const nothing = 1;',
    'the function is not a function': 'export const unitsOffDrift = 5;',
    'the function throws': 'export const unitsOffDrift = () => { throw new Error("x"); };',
    'the function answers a string': 'export const unitsOffDrift = () => "codex";',
    'the function answers lists of the wrong kind': 'export const unitsOffDrift = () => ({ rendered: "a", config: [] });',
    'hangs at import': 'await new Promise(() => {});',
  };
  for (const [name, rulesBody] of Object.entries(bodies)) {
    const g = guard(pkg({ rulesBody, stragglers: true }));
    const p = setup(off('codex'));
    put(projectRules(p), renderRulesFile(VERSION, {}, []));
    const started = Date.now();
    const r = fire(g, start(p.proj), p.dir);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.equal(r.stderr, '', name);
    assert.equal(contextOf(r), `${STRAGGLER_LINE}\n`, name);
    assert.ok(Date.now() - started < 5000, `${name}: the hook waited ${Date.now() - started} ms`);
  }
});

test('guard PreToolUse: an allowed command is let through, as before, while the render is behind the config', () => {
  const g = guard(pkg());
  const p = setup(off('codex'));
  put(projectRules(p), renderRulesFile(VERSION, {}, []));
  const r = fire(g, { cwd: p.proj, hook_event_name: 'PreToolUse', agent_type: 'omelette-coder', tool_name: 'Bash', tool_input: { command: 'ls -la' } }, p.dir);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
});

test('guard SessionStart: the line is printed whatever handoff.enabled says, reads the project the EVENT names, and does not hold the hook', async () => {
  const p = setup(off('codex'));
  put(projectRules(p), renderRulesFile(VERSION, {}, []));
  // handoff.enabled=false: no sweep, no print — and still the line, as the stragglers line is.
  const switchedOff = guard(pkg(), { enabled: false });
  const a = fire(switchedOff, start(p.proj), p.dir);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(contextOf(a), `${GUARD_LINE('none', 'codex')}\n`, 'handoff.enabled=false');
  // The hook started in another directory than the session's: the event's cwd decides which rules file is read.
  const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tuo-elsewhere-')));
  const g = guard(pkg());
  const ran = (...flags) => () => {
    const t0 = performance.now();
    const b = fire(g, start(p.proj), p.dir, elsewhere, flags);
    const ms = performance.now() - t0;
    assert.equal(contextOf(b), `${GUARD_LINE('none', 'codex')}\n`, 'the event cwd, not the process cwd');
    return ms;
  };
  // A module import that settles leaves no timer behind: the 2 s import clock does not hold the hook.
  const held = await heldMs(ran(), ran('--import', UNHELD));
  assert.ok(held < 1000, `the hook took ${held.toFixed(0)} ms more than one no timer holds`);
});
