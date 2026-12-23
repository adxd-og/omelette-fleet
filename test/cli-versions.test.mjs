/**
 * omelette-fleet :: test/cli-versions.test.mjs
 * orphans E (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, E): each unit states the vendor CLI version
 * the release was measured on — the last row of MEASUREMENTS' vendor CLI matrix — and doctor's version line reads it
 * and the unit's floor.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import codex from '../units/codex/adapter.mjs';
import gemini from '../units/gemini/adapter.mjs';
import grok from '../units/grok/adapter.mjs';
import mistral from '../units/mistral/adapter.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// Spec E: «The release step that adds the matrix row also sets `measured`; a test compares the descriptors with the matrix's last row.»
test("each unit's measured is its CLI's version in the last row of the vendor CLI matrix", () => {
  const lines = readFileSync(join(ROOT, 'docs', 'MEASUREMENTS.md'), 'utf8').split('\n');
  const head = lines.indexOf('| omelette-fleet | agy | grok | codex-cli | vibe |');
  assert.ok(head >= 0, 'the matrix header, in the order agy, grok, codex-cli, vibe');
  const rows = [];
  for (let i = head + 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i]);
  const last = rows.at(-1).split('|').slice(1, -1).map((c) => c.trim());
  assert.deepEqual(
    { gemini: gemini.measured, grok: grok.measured, codex: codex.measured, mistral: mistral.measured },
    { gemini: last[1], grok: last[2], codex: last[3], mistral: last[4] },
    `the matrix's last row: ${rows.at(-1)}`,
  );
});

import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as update from '../core/update.mjs';

test('cliVersionMarks: newer than measured is a note, below the floor a problem, a line with no x.y.z nothing', () => {
  const agy = { cli: 'agy', measured: '1.5.27', floor: { version: '1.5.7', need: 'the pin' } };
  const marks = (line, u = agy) => update.cliVersionMarks(line, u);
  const NOTE = ' · newer than measured 1.5.27: read its changelog for changed defaults';
  assert.deepEqual(marks('agy 1.5.28'), { note: NOTE, problem: null });
  assert.deepEqual(marks('1.6.0 (build 7)'), { note: NOTE, problem: null });
  assert.deepEqual(marks('agy 1.5.27'), { note: '', problem: null });
  assert.deepEqual(marks('agy 1.5.7'), { note: '', problem: null });
  assert.deepEqual(marks('agy 1.5.6'), { note: '', problem: 'agy older than 1.5.7: the pin' });
  assert.deepEqual(marks('agy nightly'), { note: '', problem: null });
  assert.deepEqual(marks('codex-cli 9.0.0', { cli: 'codex', measured: null, floor: null }), { note: '', problem: null });
});

const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
/** A fake CLI whose --version prints `version` and whose `models` lists one line. */
function fakeCli(dir, version) {
  const p = join(dir, 'fake-cli');
  writeFileSync(p, [
    `#!${process.execPath}`,
    'const a = process.argv.slice(2);',
    `if (a[0] === '--version') { console.log(${JSON.stringify(version)}); process.exit(0); }`,
    "if (a[0] === 'models') { console.log('model-a'); process.exit(0); }",
    'process.exit(1);',
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}
/** doctor with that agy, gemini registered to this checkout, the other units without a binary. */
function doctorWith(version) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-cli-versions-')));
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-gemini': { command: 'node', args: [join(ROOT, 'servers', 'gemini.mjs')] } } }));
  const gone = join(dir, 'no-such-cli');
  const r = spawnSync(process.execPath, [BIN, 'doctor'], {
    cwd: dir, encoding: 'utf8', timeout: 30_000,
    env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: fakeCli(dir, version), GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone },
  });
  const out = r.stdout || '';
  return { code: r.status, out, gemini: out.slice(out.indexOf('── gemini ('), out.indexOf('── grok (')) };
}

test('doctor: a newer agy is a note on its version line; one below the floor is a FAULT of a registered gemini; an unparsable one changes nothing', { timeout: 90_000 }, () => {
  const [a, b, c] = gemini.measured.split('.').map(Number);
  const newer = `${a}.${b}.${c + 1}`;
  const dot = (v) => v.replace(/\./g, '\\.');
  let r = doctorWith(`agy ${newer}`);
  assert.equal(r.code, 0, r.out);
  assert.match(r.gemini, new RegExp(`^ {2}version {5}agy ${dot(newer)} · newer than measured ${dot(gemini.measured)}: read its changelog for changed defaults$`, 'm'));
  assert.doesNotMatch(r.gemini, /FAULT/);
  r = doctorWith('agy 1.5.13');
  assert.equal(r.code, 1, r.out);
  assert.match(r.gemini, /^ {2}version {5}agy 1\.5\.13$/m);
  assert.match(r.gemini, /^ {2}FAULT {7}enabled and registered, but: agy older than 1\.5\.14: the session settings \(--settings\) every research spawn passes$/m);
  r = doctorWith('agy nightly');
  assert.equal(r.code, 0, r.out);
  assert.match(r.gemini, /^ {2}version {5}agy nightly$/m);
});

// Debt U6.5: a vibe without --approval-policy fails every review; doctor names the cause.
test('doctor: a vibe below the floor is a FAULT of a registered mistral, one at the floor is not', { timeout: 60_000 }, () => {
  for (const [version, code] of [['3.1.3', 1], ['3.1.4', 0]]) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-cli-versions-')));
    writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: { 'omelette-mistral': { command: 'node', args: [join(ROOT, 'servers', 'mistral.mjs')] } } }));
    const gone = join(dir, 'no-such-cli');
    const r = spawnSync(process.execPath, [BIN, 'doctor'], {
      cwd: dir, encoding: 'utf8', timeout: 30_000,
      env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: fakeCli(dir, `vibe ${version}`) },
    });
    assert.equal(r.status, code, r.stdout);
    const fault = '  FAULT       enabled and registered, but: vibe older than 3.1.4: the approval policy (--approval-policy) every review passes';
    assert.equal(r.stdout.split('\n').includes(fault), code === 1, r.stdout);
  }
});
