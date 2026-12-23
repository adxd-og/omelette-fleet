/**
 * omelette-fleet :: test/tester-debt-FIX3.test.mjs
 * The tester's rows for `beforeStrike` (fc944fd): register lines struck by a `superseded by` appended with no `~~`,
 * which the sweep holds, and the live ruling it must still harvest. Every sweep is over a throwaway project.
 * Then two rows for the guard's `CD_READ` (9a2b50b) and `mayGoUp` (8ec7e12), over throwaway repositories: the
 * rendered guard answers the events, and nothing a row spells is run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { sweepLedgers } from '../core/ledger.mjs';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

/** The register's lines after a sweep of a ledger holding `ruling` over a register holding `line`. */
function swept(line, ruling) {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${ruling}`));
  p.write('.omelette/decisions.md', `- 2026-11-01 · lane · ${line}\n`);
  sweepLedgers(p.dir, { now: new Date('2026-12-04T12:00:00.000Z'), hygiene: { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 } });
  return p.read('.omelette/decisions.md').split('\n').length - 1;
}

const R = (body) => `Ruling(binding): ${body}`;

test('`superseded by` appended behind a ruling that ends in a sign of its own holds that ruling: it is not harvested again', () => {
  const again = ['never write under ~/', 'never run rm -rf /', 'the separator is `=>`', "the glob is '*'", 'why not ?', 'deploy now !', 'read ~~the plan~~ the spec']
    .filter((body) => swept(`${R(body)} superseded by B`, R(body)) !== 1);
  assert.deepEqual(again, []);
});

test('an arrow and then a bold or bracketed `superseded by`, with no `~~`, holds the struck ruling', () => {
  const again = ['=> **superseded by B**', '-> [superseded by B]', '=> (superseded by B)', '=> · superseded by B']
    .filter((tail) => swept(`${R('old — why — cost')} ${tail}`, R('old — why — cost')) !== 1);
  assert.deepEqual(again, []);
});

test('a struck ruling that ends in a sign of its own does not take the different ruling without that sign', () => {
  const lost = [['allow 10 %', 'allow 10'], ['build with C ++', 'build with C']]
    .filter(([held, live]) => swept(`${R(held)} superseded by B`, R(live)) !== 2);
  assert.deepEqual(lost, []);
});

test('a ruling that ends in a letter above U+FFFF keeps its last word under an appended `superseded by`', () => {
  assert.equal(swept(`${R('keep the \u{20BB7}')} superseded by B`, R('keep the \u{20BB7}')), 1);
});

// ─── the guard ───────────────────────────────────────────────────────────────

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-fix3-')));
const GUARD = join(fresh(), 'omelette-guard.mjs');
writeFileSync(GUARD, renderHookFile(HOOK_FILES[0], '1.2.3'));
const ENV = { ...process.env, HOME: fresh() };

function put(path, text = '# a line\n') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** What a repository's top is read by. */
function gitDir(at) {
  for (const name of ['refs', 'objects']) mkdirSync(join(at, '.git', name), { recursive: true });
  put(join(at, '.git', 'HEAD'), 'ref: refs/heads/main\n');
}

/** The exit of the guard for each command from `cwd`: 2 refused over a curated file, 0 passed in silence. */
function answers(cwd, commands, status) {
  const events = commands.map((command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } }));
  guardBatch(GUARD, events, { env: ENV }).forEach((got, i) => {
    assert.equal(got.status, status, commands[i]);
    assert.match(got.stderr, status ? /backlog\.md is appended to, never rewritten/ : /^$/, commands[i]);
  });
}

test('a `cd` in a `{` block that itself opens a command is followed: the project above the repository stays out of reach', () => {
  const outer = fresh();
  const inner = join(outer, 'inner');
  for (const at of [outer, inner]) gitDir(at);
  put(join(outer, '.omelette', 'backlog.md'));
  mkdirSync(join(inner, 'src'));
  answers(inner, ['{ cd src && git stash -a; }', 'true && { cd src; git stash -a; }', '{ cd src; git clean -fdx :/; }'], 0);
});

test('a component that may name `..` is found behind other components of a pathspec, not in its first alone', () => {
  const top = fresh();
  gitDir(top);
  put(join(top, 'pkg-b', '.omelette', 'backlog.md'));
  mkdirSync(join(top, 'pkg-a', 'src'), { recursive: true });
  answers(join(top, 'pkg-a'), ['git clean -fdx -- ./.?/pkg-b', 'git stash push -a -- src/.?/.?/pkg-b'], 2);
});
