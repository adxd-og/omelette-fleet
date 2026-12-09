/**
 * omelette-fleet :: test/tester-orphans-t6.test.mjs
 * orphans D, the guard, what test/hooks-stragglers.test.mjs leaves open: one JSON document in every source and
 * switch combination, the line inside the 12 KB budget in the first slot, a scan that throws or a module that fails
 * to load leaving the print and the PreCompact output exactly as without the module, the scan's arguments, and no
 * scan on PreToolUse, SubagentStop or an unknown event. The scan is a fixture package's stub.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { PRINT_MARKER, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-t6-'));
after(() => rmSync(HOME, { recursive: true, force: true }));

const real = pathToFileURL(join(ROOT, 'core', 'stragglers.mjs')).href;
/** A package root with the real ledger core and a stragglers module whose body is `source` (null: no module). */
function pkgWith(source) {
  const pkg = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t6-pkg-')));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\n`);
  if (source !== null) writeFileSync(join(pkg, 'core', 'stragglers.mjs'), source);
  return pkg;
}
const stub = (body) => `export * from ${JSON.stringify(real)};\nexport const scanStragglers = (o) => { ${body} };\n`;
const row = (pid, path = '/opt/fleet/servers/gemini.mjs', ageS = 29000) => `{ pid: ${pid}, ppid: 1, ageS: ${ageS}, kind: 'server', path: ${JSON.stringify(path)} }`;
const ONE = stub(`return { ok: true, found: [${row(4242)}] };`);
const LINE = 'stragglers: 1 — 4242 8h03m unit server with no parent /opt/fleet/servers/gemini.mjs (nothing killed: a server with no parent may still be finishing a call)';

function guard(pkg, enabled = true) {
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-t6-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.14.7', { enabled }, pkg));
  return path;
}
function fire(path, event, cwd) {
  const r = spawnSync(process.execPath, [path], { input: JSON.stringify(event), encoding: 'utf8', cwd, timeout: 20_000, env: { PATH: process.env.PATH, HOME } });
  assert.equal(r.signal, null, `the guard hung: ${r.stdout}${r.stderr}`);
  return r;
}
const start = (path, dir, source) => fire(path, { cwd: dir, hook_event_name: 'SessionStart', source }, dir);
const bare = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t6-bare-')));
const doc = (stdout) => JSON.parse(stdout).hookSpecificOutput; // throws on two documents or a broken one
const withLane = () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', '## Handoff (2026-12-09 10:00 — lane)', 'state lane'));
  return p;
};

test('one JSON document in every source and switch: the line leads the print where one prints, stands alone where none does', () => {
  const p = withLane();
  const on = guard(pkgWith(ONE));
  for (const source of ['clear', 'compact']) {
    const out = doc(start(on, p.dir, source).stdout);
    assert.equal(out.hookEventName, 'SessionStart');
    assert.ok(out.additionalContext.startsWith(`${PRINT_MARKER}${LINE}\n\n--- ledger-lane.md`), `${source}: ${out.additionalContext.slice(0, 200)}`);
  }
  const alone = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${LINE}\n` } });
  for (const source of ['startup', 'resume']) assert.equal(start(on, p.dir, source).stdout, alone, source);
  // handoff.enabled false: the print is not read at all, the line still goes, alone, on a source the print would have served
  assert.equal(start(guard(pkgWith(ONE), false), p.dir, 'clear').stdout, alone);
});

test('a clear in a project whose .omelette holds no ledger, register or backlog: the print has nothing, so the line stands alone, without the marker', () => {
  const alone = JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${LINE}\n` } });
  const empty = project({ git: false });
  assert.equal(start(guard(pkgWith(ONE)), empty.dir, 'clear').stdout, alone);
});

test('with none found, every source and switch prints what a core without the module prints', () => {
  const p = withLane();
  const none = guard(pkgWith(stub('return { ok: true, found: [] };')));
  const absent = guard(pkgWith(null));
  for (const source of ['startup', 'resume', 'clear', 'compact']) {
    const a = start(none, p.dir, source);
    const b = start(absent, p.dir, source);
    assert.equal(a.stdout, b.stdout, source);
    assert.equal(a.stderr, b.stderr, source);
    assert.equal(a.status, 0);
  }
});

test('the line is paid for inside the 12 KB: a long line at a full print leaves the newer-handoff line second and the newest handoff whole', () => {
  const p = project({ git: false });
  const block = (tag) => [`## Handoff (2026-11-04 — ${tag})`, ...Array.from({ length: 39 }, (_, i) => `${tag[0].repeat(99)}${i % 10}`)];
  const a = p.write('.omelette/ledger-a.md', ledger('main', ...block('alpha')));
  const b = p.write('.omelette/ledger-b.md', ledger('main', ...block('beta')));
  utimesSync(b, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
  utimesSync(a, new Date('2026-11-02T00:00:00Z'), new Date('2026-11-02T00:00:00Z'));
  p.write('.omelette/decisions.md', `${Array.from({ length: 80 }, (_, i) => `- 2026-11-01 · p · Ruling(binding): ${String(i).padStart(2, '0')} ${'r'.repeat(80)}`).join('\n')}\n`);
  p.write('.omelette/backlog.md', ['| # | What |', '|---|---|', ...Array.from({ length: 60 }, (_, i) => `| ${i} | ${'y'.repeat(60)} |`), ''].join('\n'));
  p.write('.omelette/archive/ledger-old.md', ledger('feat/gate', '## Handoff (2026-11-05 — release out)', 'state', 'closed 2026-12-05T21:10:00.000Z by sweep — 0 binding rulings → .omelette/decisions.md'));
  const long = '/very/long/'.repeat(30);
  const five = stub(`return { ok: true, found: [${[1, 2, 3, 4, 5].map((n) => row(1000 + n, `${long}${n}`)).join(', ')}] };`);
  const r = start(guard(pkgWith(five)), p.dir, 'clear');
  assert.equal(r.status, 0, r.stderr);
  const text = doc(r.stdout).additionalContext;
  assert.ok(Buffer.byteLength(text, 'utf8') <= 12 * 1024, `${Buffer.byteLength(text, 'utf8')} bytes`);
  assert.match(text, new RegExp(`^${PRINT_MARKER.replace(/[.*+?^${}()|[\]\\·]/g, '\\$&')}stragglers: 5 — 1001 8h03m [^\\n]*; … 2 more \\(nothing killed: a server with no parent may still be finishing a call\\)\\nnewer handoff: \\.omelette/archive/ledger-old\\.md \\(2026-11-05 — release out\\)\\n\\n--- ledger-a\\.md · last handoff ---\\n`));
  assert.ok(text.includes(`${block('alpha').join('\n')}\n`), 'the newest handoff is whole');
});

test('a throwing scan, a module that throws on load and one without the functions leave the print and the PreCompact output as without it', () => {
  const p = withLane();
  const absent = guard(pkgWith(null));
  const base = start(absent, p.dir, 'clear');
  assert.notEqual(base.stdout, '');
  const compactEvent = { cwd: p.dir, hook_event_name: 'PreCompact', trigger: 'manual' };
  const baseCompact = fire(absent, compactEvent, p.dir);
  assert.ok(baseCompact.stdout.length > 0, 'the compaction announces itself with a ledger present');
  for (const source of [stub("throw new Error('boom');"), "throw new Error('load');\n", 'export const x = 1;\n', ONE + "export const stragglerLine = () => { throw new Error('line'); };\n"]) {
    const g = guard(pkgWith(source));
    const s = start(g, p.dir, 'clear');
    assert.equal(s.stdout, base.stdout, source);
    assert.equal(s.status, 0);
    const c = fire(g, compactEvent, p.dir);
    assert.equal(c.stdout, baseCompact.stdout, source);
    assert.equal(c.stderr, baseCompact.stderr, source);
    assert.equal(c.status, 0);
  }
});

test('PreCompact: the line is stderr only, exit 0 and the announcement on stdout unchanged — with a ledger and with handoff.enabled false', () => {
  const p = withLane();
  for (const enabled of [true, false]) {
    const withLine = fire(guard(pkgWith(ONE), enabled), { cwd: p.dir, hook_event_name: 'PreCompact', trigger: 'auto' }, p.dir);
    const without = fire(guard(pkgWith(null), enabled), { cwd: p.dir, hook_event_name: 'PreCompact', trigger: 'auto' }, p.dir);
    assert.equal(withLine.status, 0);
    assert.equal(withLine.stdout, without.stdout, `enabled ${enabled}`);
    assert.equal(withLine.stderr, `${LINE}\n${without.stderr}`, `enabled ${enabled}`);
  }
});

test('the scan gets the package root and a 2 s bound, runs once on SessionStart and once on PreCompact, and never on PreToolUse, SubagentStop or another event', () => {
  const log = join(mkdtempSync(join(tmpdir(), 'omelette-t6-log-')), 'calls');
  const pkg = pkgWith(`import { appendFileSync } from 'node:fs';\nexport * from ${JSON.stringify(real)};\nexport const scanStragglers = (o) => { appendFileSync(${JSON.stringify(log)}, JSON.stringify(o) + '\\n'); return { ok: true, found: [] }; };\n`);
  const g = guard(pkg);
  const dir = bare();
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

  // events that run no scan
  const refused = fire(g, { hook_event_name: 'PreToolUse', agent_type: 'omelette-reviewer', tool_name: 'Write', cwd: dir, tool_input: { file_path: join(dir, 'x.txt'), content: 'x' } }, dir);
  assert.equal(refused.status, 2, 'the fence still refuses');
  fire(g, { hook_event_name: 'PreToolUse', agent_type: 'omelette-coder', tool_name: 'Bash', cwd: dir, tool_input: { command: 'ls' } }, dir);
  fire(g, { hook_event_name: 'SubagentStop', agent_type: 'omelette-coder', agent_id: 'abcdef12abcdef12', cwd: dir }, dir);
  fire(g, { hook_event_name: 'Stop', cwd: dir }, dir);
  fire(g, { hook_event_name: 'UserPromptSubmit', cwd: dir }, dir);
  assert.deepEqual(calls(), [], 'no scan on those events');

  for (const source of ['startup', 'resume', 'clear', 'compact']) start(g, dir, source);
  assert.equal(calls().length, 4, 'one scan per SessionStart');
  fire(g, { cwd: dir, hook_event_name: 'PreCompact', trigger: 'manual' }, dir);
  const all = calls();
  assert.equal(all.length, 5, 'one scan per PreCompact');
  for (const o of all) {
    assert.equal(o.timeoutMs, 2000);
    assert.equal(o.root, pkg);
  }
});
