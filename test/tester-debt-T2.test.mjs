/**
 * omelette-fleet :: test/tester-debt-T2.test.mjs
 * Spec 2026-12-23 debt, T2: a tracked `.omelette/decisions.md` under a spelling
 * the filesystem opens as that name is the repository's (point 6); the whole
 * print stays within 9,500 bytes whatever the register's encoding and however
 * long the lines above the handoffs are (point 10); PreCompact calls no
 * handoff written that has no time or a time hours ahead (point 7); an inline
 * span opens no fence (point 2); a name in the print carries no bidi or tag
 * character as it is.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { GIT_SKIP, ledger, project } from './fixtures/ledger-1.7.3.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOME = mkdtempSync(join(tmpdir(), 'omelette-home-tdt2-'));
const GUARD = join(mkdtempSync(join(tmpdir(), 'omelette-guard-tdt2-')), HOOK_FILES[0]);
writeFileSync(GUARD, renderHookFile(HOOK_FILES[0], '1.19.0-test', { enabled: true }, ROOT));

/** The SessionStart print's context text, marker included; '' for none. */
function printOf(p) {
  const r = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify({ cwd: p.dir, hook_event_name: 'SessionStart', source: 'clear' }),
    encoding: 'utf8', cwd: p.dir, timeout: 5000, env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.status, 0, `${r.signal} ${r.stderr}`);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
}

test('a tracked decisions.md spelled with a long s, which the filesystem opens as decisions.md, is not printed', { skip: GIT_SKIP }, (t) => {
  const p = project();
  writeFileSync(join(p.dir, '.omelette', 'deciſions.md'), 'PLANTED by the repository\n');
  if (!existsSync(join(p.dir, '.omelette', 'decisions.md'))) return t.skip('this filesystem keeps the two names apart');
  p.git(['add', '-f', '.omelette']);
  assert.doesNotMatch(printOf(p), /PLANTED/);
});

test('a register that is not UTF-8 does not take the print past 9,500 bytes', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-a.md', ledger('main', '## Handoff', 'state'));
  // One line of 120 bytes that are each one replacement character (three bytes) once decoded.
  const line = Buffer.concat([Buffer.from('- '), Buffer.alloc(120, 0xf0), Buffer.from('\n')]);
  writeFileSync(join(p.dir, '.omelette', 'decisions.md'), Buffer.concat(Array.from({ length: 100 }, () => line)));
  const out = printOf(p);
  assert.match(out, /decisions register/);
  assert.ok(Buffer.byteLength(out, 'utf8') <= 9500, `${Buffer.byteLength(out, 'utf8')} bytes`);
});

const TODAY_LINE = 'HANDOFF: re-read .omelette/ledger-*.md before continuing.\n';
const MARKER = '--- omelette-fleet · read before continuing ---\n';
const FENCE = '`'.repeat(3);

/** PreCompact's stdout; `node` are flags before the guard's path. */
function compactOf(p, node = []) {
  const r = spawnSync(process.execPath, [...node, GUARD], {
    input: JSON.stringify({ cwd: p.dir, hook_event_name: 'PreCompact', trigger: 'auto' }),
    encoding: 'utf8', cwd: p.dir, timeout: 5000, env: { PATH: process.env.PATH, HOME },
  });
  assert.equal(r.status, 0, `${r.signal} ${r.stderr}`);
  return r.stdout;
}
const two = (n) => String(n).padStart(2, '0');
const day = (at) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

test('a heading with a date alone is not a handoff just written, five minutes into that day either', () => {
  const p = project({ git: false });
  const at = new Date(2026, 11, 5, 0, 5);
  const clock = join(HOME, 'clock.cjs');
  writeFileSync(clock, `Date.now = () => ${at.getTime()};\n`);
  p.write('.omelette/ledger-a.md', ledger('main', `## Handoff (${day(at)} — day alone)`));
  assert.equal(compactOf(p, ['--require', clock]), TODAY_LINE);
});

test('a heading dated hours ahead is not a handoff just written', () => {
  const p = project({ git: false });
  const at = new Date(Date.now() + 3 * 3600_000);
  p.write('.omelette/ledger-a.md', ledger('main', `## Handoff (${day(at)} ${two(at.getHours())}:${two(at.getMinutes())} — ahead)`));
  assert.equal(compactOf(p), TODAY_LINE);
});

test('an inline span on a line of its own does not pair with a later fence and hide the handoff between them', () => {
  const p = project({ git: false });
  p.write('.omelette/ledger-a.md', ledger('main', '## Handoff', 'old', '', `${FENCE}npm test${FENCE}`, '## Handoff', 'new', FENCE, 'code', FENCE));
  // The last handoff's section starts at the second heading: a hidden one would leave the first section running over it.
  assert.match(printOf(p), /last handoff ---\n## Handoff\nnew\n/);
});

test('a ledger name with bidi and tag characters is named escaped, never as it is', { skip: GIT_SKIP }, () => {
  const p = project();
  p.write('.omelette/ledger-a‮\u{e0041}.md', ledger('main'));
  const out = printOf(p);
  assert.match(out, /open ledgers with no handoff block: ledger-a\\u202e\\u\{e0041\}\.md\n/);
  assert.doesNotMatch(out, /[‮\u{e0041}]/u);
});

/** The guard rendered against a package whose stragglers line is `LEAD` characters long: the print's lead, sized to the byte. */
function sizedLeadGuard() {
  const pkg = mkdtempSync(join(tmpdir(), 'omelette-pkg-tdt2-'));
  mkdirSync(join(pkg, 'core'));
  writeFileSync(join(pkg, 'core', 'ledger.mjs'), `export * from ${JSON.stringify(pathToFileURL(join(ROOT, 'core', 'ledger.mjs')).href)};\n`);
  writeFileSync(join(pkg, 'core', 'stragglers.mjs'), "export const scanStragglers = () => ({});\nexport const stragglerLine = () => 'x'.repeat(Number(process.env.LEAD));\n");
  const path = join(mkdtempSync(join(tmpdir(), 'omelette-guard-tdt2-')), HOOK_FILES[0]);
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.19.0-test', { enabled: true }, pkg));
  return path;
}

test('whatever the first line weighs, the print is within 9,500 bytes and the newest handoff is whole: the marker line, then the backlog, then the other lines give way', () => {
  const guard = sizedLeadGuard();
  const block = ['## Handoff (2026-12-05 09:00 — newest)', ...Array.from({ length: 39 }, (_, i) => `${'a'.repeat(99)}${i % 10}`)].join('\n');
  const p = project({ git: false });
  p.write('.omelette/ledger-a.md', ledger('main', block));
  p.write('.omelette/ledger-b.md', ledger('main', '## Handoff (2026-12-01 — other)', 'b'.repeat(200)));
  p.write('.omelette/backlog.md', `| What |\n|---|\n${Array.from({ length: 30 }, () => `| ${'y'.repeat(60)} |`).join('\n')}\n`);
  const run = (lead) => {
    const r = spawnSync(process.execPath, [guard], {
      input: JSON.stringify({ cwd: p.dir, hook_event_name: 'SessionStart', source: 'clear' }),
      encoding: 'utf8', cwd: p.dir, timeout: 5000, env: { PATH: process.env.PATH, HOME, LEAD: String(lead) },
    });
    assert.equal(r.status, 0, `${r.signal} ${r.stderr}`);
    return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  };
  const bytes = (s) => Buffer.byteLength(s, 'utf8');
  const newest = `--- ledger-a.md · last handoff ---\n${block}\n`;
  const backlog = run(1).slice(run(1).indexOf('--- .omelette/backlog.md'));
  // The lead at which the first slot and the backlog leave five bytes: too few for the truncation line.
  const tight = 9500 - bytes(MARKER) - (bytes(newest) + 1) - (bytes(backlog) + 1) - 2 - 5;
  for (const [what, lead, hasBacklog] of [['five bytes left', tight, true], ['no room for the backlog', tight + 600, false], ['no room for the lead', 9500, false]]) {
    const out = run(lead);
    assert.ok(bytes(out) <= 9500, `${what}: ${bytes(out)} bytes`);
    assert.ok(out.includes(newest), `${what}: the newest handoff is not whole`);
    assert.equal(out.includes('--- .omelette/backlog.md'), hasBacklog, `${what}: backlog`);
    assert.equal(out.includes('x'.repeat(100)), what !== 'no room for the lead', `${what}: lead`);
  }
});
