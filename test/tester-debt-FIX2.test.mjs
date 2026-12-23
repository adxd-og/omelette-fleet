/**
 * omelette-fleet :: test/tester-debt-FIX2.test.mjs
 * The tester's rows for the session's fixes to the panel (572f74d and the head of feat/debt, edc3e14): the forms of `.`
 * that source a file, an alias that hides one, a `.git/HEAD` in capitals, three configs that may give a repository
 * another top, a pathspec made by backticks, which register lines are one ruling, and the cut of an image error. The
 * rendered guard answers the events; nothing a row spells is run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { sweepLedgers } from '../core/ledger.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import gemini from '../units/gemini/adapter.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

const fresh = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-tester-fix2-')));
const GUARD = join(fresh(), 'omelette-guard.mjs');
writeFileSync(GUARD, renderHookFile(HOOK_FILES[0], '1.2.3'));
const ENV = { ...process.env, HOME: fresh() };

function put(path, text = '# a line\n') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** An outer repository that is a project with a backlog, and a repository `inner` in it with `head` for its HEAD. */
function nested(head = 'ref: refs/heads/main\n') {
  const outer = fresh();
  const inner = join(outer, 'inner');
  for (const at of [outer, inner]) {
    for (const name of ['refs', 'objects']) mkdirSync(join(at, '.git', name), { recursive: true });
    put(join(at, '.git', 'HEAD'), at === inner ? head : 'ref: refs/heads/main\n');
  }
  put(join(outer, '.omelette', 'backlog.md'));
  return inner;
}

/** The exit of the guard for each command from `cwd`: 2 refused over a curated file, 0 passed in silence. */
function answers(cwd, commands, status) {
  const events = commands.map((command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd, tool_input: { command } }));
  guardBatch(GUARD, events, { env: ENV }).forEach((got, i) => {
    assert.equal(got.status, status, commands[i]);
    assert.match(got.stderr, status ? /backlog\.md is appended to, never rewritten/ : /^$/, commands[i]);
  });
}

// The file is `go.sh`: a name with the word `env` in it is read wide for `env` alone, whatever stands before it.
test('a `.` with a redirection, `--` or -p before its file sources it: a whole-repository form reaches the project above', () => {
  const inner = nested();
  const firsts = ['>/dev/null', '&>/dev/null', '</dev/null', '2>&1', '--', '-p /x', '-p/x', '-p"$D"'];
  answers(inner, firsts.map((first) => `. ${first} ./go.sh; git stash -a`), 2);
  answers(inner, ['git add . && git stash -a', 'ls . -la; git stash -a', 'grep -rn x . | head; git stash -a'], 0);
});

test('an alias leaves the reading wide after a followed cd: the file it sources stands behind a `=`', () => {
  answers(nested(), ["cd . && alias x='. ./go.sh'\nx; git stash -a"], 2);
});

test('a HEAD that is a hash in capitals is one git stops at: the project above is out of reach', () => {
  answers(nested(`${'ABCDEF0123'.repeat(4)}\n`), ['git stash -a', 'git clean -fdx :/'], 0);
});

test('a key behind its header, an included file or a `worktreeConfig` with no value leaves the reading wide', () => {
  const inner = nested();
  // git 2.38.1 and 2.54 take the first and the third for the project above; the second they do not, and F6 keeps it wide.
  for (const config of ['[core] worktree = ../..\n', '[include]\n\tpath = more\n', '[extensions]\n\tworktreeConfig\n']) {
    put(join(inner, '.git', 'config'), config);
    answers(inner, ['git stash -a'], 2);
  }
});

test('a glob pathspec that a backtick makes is read at the top: a curated file beside the directory is taken', () => {
  const inner = nested();
  put(join(inner, 'pkg-b', '.omelette', 'backlog.md'));
  mkdirSync(join(inner, 'pkg-a'));
  answers(join(inner, 'pkg-a'), ["git clean -fdx -- `pwd`/'*'"], 2);
});

// ─── the cut of an image error ───────────────────────────────────────────────

test('the raw output of a gemini_image error is cut between characters, never inside one', async () => {
  const home = fresh();
  // 1001 code units: the last 1000 begin in the middle of the first character.
  const response = `\u{1F600}${'a'.repeat(999)}`;
  const run = { stdout: JSON.stringify({ status: 'SUCCESS', response }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
  const runtime = createUnitRuntime(
    { ...gemini, tools: gemini.tools.map((t) => (t.run ? { ...t, run: (a, ctx) => t.run(a, { ...ctx, spawn: async () => run }) } : t)) },
    { env: { ...process.env, OMELETTE_HOME: home, AGY_BIN: process.execPath } },
  );
  const out = await runtime.callTool('gemini_image', { prompt: 'a cat' });
  assert.match(out.text, /finished without a saved image on disk.*aaa/s);
  assert.ok(out.text.isWellFormed(), 'half of a character is in the error');
});

// ─── which register lines are one ruling ─────────────────────────────────────

/** The lines of the register after a sweep of a ledger holding `ruling` over a register holding `line`. */
function swept(line, ruling) {
  const p = project({ git: false });
  p.write('.omelette/ledger-lane.md', ledger('main', `- 2026-12-01 ${ruling}`));
  p.write('.omelette/decisions.md', `- 2026-11-01 · lane · ${line}\n`);
  sweepLedgers(p.dir, { now: new Date('2026-12-04T12:00:00.000Z'), hygiene: { touchedKeepDays: 14, reportsKeepDays: 60, laneMaxKB: 64 } });
  return p.read('.omelette/decisions.md').split('\n').length - 1;
}

test('a strike joined to `superseded by` by `=>` or `/` holds the struck ruling', () => {
  const R = 'Ruling(binding): old — why — cost';
  for (const sign of ['=>', '/']) assert.equal(swept(`${R.replace(': ', ': ~~')}~~ ${sign} superseded by B`, R), 1, sign);
});

test('whatever signs without a letter or a digit join a strike to `superseded by` hold the struck ruling', () => {
  const R = 'Ruling(binding): old — why — cost';
  const harvestedAgain = ['⇒', '!', '<-', '&', '+'].filter((sign) => swept(`${R.replace(': ', ': ~~')}~~ ${sign} superseded by B`, R) !== 1);
  assert.deepEqual(harvestedAgain, []);
});

test('two rulings that differ only in a sign at the end that says something are two: the second is harvested', () => {
  const lost = [['writes nothing under ~/', 'writes nothing under /'], ['the answer ends with =', 'the answer ends with >']]
    .filter(([held, live]) => swept(`Ruling(binding): ${held}`, `Ruling(binding): ${live}`) !== 2);
  assert.deepEqual(lost, []);
});
