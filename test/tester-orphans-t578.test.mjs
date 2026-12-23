/**
 * omelette-fleet :: test/tester-orphans-t578.test.mjs
 * Tester's rows for orphans D (doctor's `stragglers` rows) and E (a CLI newer than measured, the floor), beyond
 * test/cli-versions.test.mjs and test/doctor-stragglers.test.mjs. doctor runs only against fake CLIs under a scratch
 * OMELETTE_HOME.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliVersionMarks } from '../core/update.mjs';
import codex from '../units/codex/adapter.mjs';
import gemini from '../units/gemini/adapter.mjs';
import grok from '../units/grok/adapter.mjs';
import mistral from '../units/mistral/adapter.mjs';
import { psBinary, scanStragglers } from '../core/stragglers.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const NOTE = (m) => ` · newer than measured ${m}: read its changelog for changed defaults`;
const bump = (v, i, d) => v.split('.').map(Number).map((n, k) => (k === i ? n + d : k > i ? 0 : n)).join('.');

test('real descriptors: equal to measured is silent, above it is the exact note, below it silent; agy and vibe have a floor', () => {
  const units = [
    [gemini, 'agy', (v) => `agy ${v}`],
    [grok, 'grok', (v) => `grok ${v} (abc123)`],
    [codex, 'codex', (v) => `codex-cli ${v}`],
    [mistral, 'vibe', (v) => `vibe ${v}`],
  ];
  for (const [u, cli, say] of units) {
    const o = { cli, measured: u.measured, floor: u.floor };
    assert.deepEqual(cliVersionMarks(say(u.measured), o), { note: '', problem: null }, `${cli} equal`);
    assert.equal(cliVersionMarks(say(bump(u.measured, 2, 1)), o).note, NOTE(u.measured), `${cli} patch above`);
    assert.equal(cliVersionMarks(say(bump(u.measured, 1, 1)), o).note, NOTE(u.measured), `${cli} minor above`);
    assert.equal(cliVersionMarks(say(bump(u.measured, 0, 1)), o).note, NOTE(u.measured), `${cli} major above`);
    assert.equal(cliVersionMarks(say(bump(u.measured, 2, -1)), o).note, '', `${cli} patch below`);
  }
  assert.deepEqual([grok.floor, codex.floor], [null, null]);
  assert.deepEqual([gemini.floor.version, mistral.floor.version], ['1.5.14', '3.1.4']);
});

test('cliVersionMarks compares numbers, not strings, and reads the first x.y.z of the line', () => {
  const agy = { cli: 'agy', measured: '1.5.27', floor: { version: '1.5.7', need: 'N' } };
  assert.deepEqual(cliVersionMarks('agy 1.5.10', agy), { note: '', problem: null }, '1.5.10 is above the 1.5.7 floor');
  assert.equal(cliVersionMarks('agy 1.10.0', agy).note, NOTE('1.5.27'), '1.10.0 is above 1.5.27');
  assert.equal(cliVersionMarks('v1.6.0', agy).note, NOTE('1.5.27'));
  assert.equal(cliVersionMarks('1.6.0-beta.1', agy).note, NOTE('1.5.27'));
  assert.equal(cliVersionMarks('agy 1.5.6-beta.1', agy).problem, 'agy older than 1.5.7: N');
  assert.deepEqual(cliVersionMarks('agy 1.5.7\u0000', agy), { note: '', problem: null });
  assert.deepEqual(cliVersionMarks('agy 1.5', agy), { note: '', problem: null }, 'two parts: unparsable');
  assert.deepEqual(cliVersionMarks('', agy), { note: '', problem: null });
  assert.deepEqual(cliVersionMarks(undefined, agy), { note: '', problem: null });
  // below the floor and above measured cannot both hold, but an odd line must not raise either mark twice
  assert.deepEqual(cliVersionMarks('agy 1.5.6 (built from 1.9.9)', agy), { note: '', problem: 'agy older than 1.5.7: N' });
  assert.deepEqual(cliVersionMarks('agy 1.5.28 and 1.5.1', agy), { note: NOTE('1.5.27'), problem: null });
});

/** A fake CLI: `--version` prints `stdout` / `stderr` and exits `code`; every other call answers `other` the same way, or exits 1. */
function fakeCli(dir, name, { stdout = '', stderr = '', code = 0, other = null }) {
  const p = join(dir, name);
  const answer = (o) => `process.stdout.write(${JSON.stringify(o.stdout || '')}); process.stderr.write(${JSON.stringify(o.stderr || '')}); process.exit(${o.code ?? 0});`;
  writeFileSync(p, [
    `#!${process.execPath}`,
    `if (process.argv[2] === '--version') { ${answer({ stdout, stderr, code })} }`,
    other ? answer(other) : 'process.exit(1);',
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

/**
 * doctor under a scratch home; `bins` maps AGY/GROK/CODEX/VIBE to a fake spec; `register` the units registered to the
 * package doctor runs from: `pkg`, this checkout or a link to it (linkedPackage), the link kept as doctor's root.
 */
function doctor(bins, register = ['gemini'], pkg = ROOT) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-t578-')));
  const gone = join(dir, 'no-such-cli');
  const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  for (const [k, spec] of Object.entries(bins)) env[`${k}_BIN`] = fakeCli(dir, `fake-${k}`, spec);
  const mcpServers = Object.fromEntries(register.map((u) => [`omelette-${u}`, { command: 'node', args: [join(pkg, 'servers', `${u}.mjs`)] }]));
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers }));
  const r = spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', join(pkg, 'bin', 'omelette-fleet.mjs'), 'doctor'], { cwd: dir, encoding: 'utf8', timeout: 5000, env });
  const out = r.stdout || '';
  const block = (u, next) => out.slice(out.indexOf(`── ${u} (`), next ? out.indexOf(`── ${next} (`) : undefined);
  return { code: r.status, out, gemini: block('gemini', 'grok'), grok: block('grok', 'codex'), codex: block('codex', 'mistral'), mistral: block('mistral') };
}

test('doctor: equal to the floor is no problem; below it is a FAULT only when the unit is registered', { timeout: 30_000 }, () => {
  let r = doctor({ AGY: { stdout: 'agy 1.5.14\n' } });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.gemini, /FAULT/);
  r = doctor({ AGY: { stdout: 'agy 1.5.13\n' } }, []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.gemini, /^ {2}version {5}agy 1\.5\.13$/m);
  assert.doesNotMatch(r.gemini, /FAULT/);
});

test('doctor: a probe that failed is not read for a version, even when its complaint holds one', { timeout: 30_000 }, () => {
  const r = doctor({ AGY: { stderr: 'agy 1.5.1 cannot start\n', code: 3 } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.gemini, /^ {2}version {5}unknown \(exit 3: agy 1\.5\.1 cannot start\)$/m);
  assert.doesNotMatch(r.gemini, /FAULT|newer than measured/);
});

test('doctor: only the first line is read, stderr answers when stdout is empty', { timeout: 30_000 }, () => {
  let r = doctor({ AGY: { stdout: 'agy nightly\nbuild 1.5.1\n' } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.gemini, /^ {2}version {5}agy nightly$/m);
  r = doctor({ AGY: { stdout: '\n', stderr: 'agy 1.5.13\n' } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.gemini, /^ {2}FAULT {7}enabled and registered, but: agy older than 1\.5\.14: /m);
});

test('doctor: grok, codex and vibe above their measured version get the note and never a fault', { timeout: 30_000 }, () => {
  const r = doctor({
    GROK: { stdout: `grok ${bump(grok.measured, 2, 1)} (abc123)\n` },
    CODEX: { stdout: `codex-cli ${bump(codex.measured, 1, 1)}\n` },
    VIBE: { stdout: `vibe ${bump(mistral.measured, 0, 1)}\n` },
  }, ['grok', 'codex', 'mistral']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.grok, new RegExp(`^ {2}version {5}grok \\S+ \\(abc123\\)${NOTE(grok.measured).replace(/[.·]/g, '\\$&')}$`, 'm'));
  assert.match(r.codex, /^ {2}version {5}codex-cli \S+ · newer than measured /m);
  assert.match(r.mistral, /^ {2}version {5}vibe \S+ · newer than measured /m);
  assert.doesNotMatch(r.out, /FAULT/);
});

// Standing contract (core/log.mjs: "bin/omelette-fleet.mjs prints through `visible`"): text a CLI wrote must not reach
// the terminal with a live control character. The version line printed raw before this diff; the note rides on it.
test('doctor: a version line carrying control characters is printed escaped', { timeout: 30_000 }, () => {
  const r = doctor({ AGY: { stdout: '\u001b[2Kagy 99.0.0\u0007\n' } });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /[\u0000-\u0008\u000b-\u001f\u007f]/, 'no raw control character on the screen');
  assert.match(r.gemini, /version {5}\\u001b\[2Kagy 99\.0\.0\\u0007 · newer than measured/);
});

test("doctor: a login probe's answer carrying control characters is printed escaped", { timeout: 30_000 }, () => {
  const r = doctor({ AGY: { stdout: 'agy 1.5.14\n', other: { stderr: '\u001b[31mquota\u0007 exceeded\n', code: 2 } } });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /[\u0000-\u0008\u000b-\u001f\u007f]/, 'no raw control character on the screen');
  assert.match(r.gemini, /^ {2}login {7}unknown \(exit 2\) — \\u001b\[31mquota\\u0007 exceeded$/m);
});

/**
 * A link to this checkout under a scratch directory. An orphan naming the link's server file is a straggler of a doctor
 * run from the link, never of a scan rooted at this checkout — the guard of a hook test running alongside.
 */
function linkedPackage() {
  const pkg = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-t578-link-'))), 'pkg');
  symlinkSync(ROOT, pkg);
  return pkg;
}

/** An orphan (parent pid 1) whose command line names `pkg`'s server file; null when the machine cannot make one. */
function orphan(pkg, unit) {
  const server = join(pkg, 'servers', `${unit}.mjs`);
  const made = spawnSync(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 9000)', ${JSON.stringify(server)}], { detached: true, stdio: 'ignore' }); process.stdout.write(String(c.pid)); c.unref();`], { encoding: 'utf8', timeout: 5000 });
  const pid = Number(made.stdout);
  return pid > 0 ? { pid, server } : null;
}

test('doctor: two stragglers are two rows, label once, and a faulty doctor still exits 1', { timeout: 40_000 }, (t) => {
  if (!psBinary()) { t.skip('no ps'); return; }
  const pkg = linkedPackage();
  const a = orphan(pkg, 'gemini');
  const b = orphan(pkg, 'codex');
  try {
    assert.ok(a && b);
    const ppid = (p) => Number(spawnSync(psBinary(), ['-o', 'ppid=', '-p', String(p)], { encoding: 'utf8', timeout: 5000 }).stdout.trim());
    if (ppid(a.pid) !== 1 || ppid(b.pid) !== 1) { t.skip('the orphans are not parented to pid 1 here'); return; }
    const own = scanStragglers({ root: ROOT });
    assert.equal(own.ok, true, own.why);
    assert.ok(!own.found.some((s) => s.pid === a.pid || s.pid === b.pid), `a scan of this checkout lists a fixture: ${JSON.stringify(own.found)}`);
    assert.equal(doctor({ AGY: { stdout: 'agy 1.5.14\n' } }, ['gemini'], pkg).code, 0, 'many stragglers, no fault: exit 0');
    const r = doctor({ AGY: { stdout: 'agy 1.5.13\n' } }, ['gemini'], pkg);
    assert.equal(r.code, 1, 'a floor fault keeps its exit code with stragglers listed');
    const lines = r.out.split('\n');
    const rows = lines.filter((l) => /^(stragglers {4}| {14})\d+ \S+ unit server with no parent /.test(l));
    assert.equal(rows.filter((l) => l.startsWith('stragglers')).length, 1, 'the label opens the first row only');
    assert.ok(rows.some((l) => l.includes(` ${a.server}`) && l.includes(String(a.pid))), r.out);
    assert.ok(rows.some((l) => l.includes(` ${b.server}`) && l.includes(String(b.pid))), r.out);
    assert.doesNotMatch(r.out, /stragglers {4}none/);
  } finally {
    for (const o of [a, b]) if (o) try { process.kill(o.pid, 'SIGKILL'); } catch { /* gone */ }
  }
});
