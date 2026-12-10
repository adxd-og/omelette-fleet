// harness T3 (spec .omelette/specs/2026-12-10-harness-design.md, C1 "`workflow.push`"):
// a second workflow key decides the push sentence of the branch bullet. The
// default renders BASE's bullet with one join changed — `ready; pushing` became
// `ready. Pushing` when the push clause left the merge sentence (operator
// ruling, 2026-12-10) — and nothing else in the file moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderRulesFile } from '../core/rules.mjs';
import { workflowSettings } from '../core/config.mjs';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');

/** The default bullet, whole, as a session reads it with no `workflow` block at all. */
const DEFAULT_BULLET = "- **Branch per feature; main is gated.** Work on a `feat/<name>` branch. The session commits each task on that branch once its review passes; no shipped sub-agent role commits — the coder reports its diff, the tester reports what it ran, the reviewer reports its findings, and the guard hook refuses any of their `git commit`. The session merges the branch into main itself once every review is clean and it is confident the work is ready. Pushing and tagging wait for the operator's explicit approval. Where the project has CI, the branch is pushed — on the operator's approval where pushing waits for it — and seen green there before the merge.";

const HEAD = "- **Branch per feature; main is gated.** Work on a `feat/<name>` branch. The session commits each task on that branch once its review passes; no shipped sub-agent role commits — the coder reports its diff, the tester reports what it ran, the reviewer reports its findings, and the guard hook refuses any of their `git commit`. ";
const CI = " Where the project has CI, the branch is pushed — on the operator's approval where pushing waits for it — and seen green there before the merge.";
const MERGE = {
  session: 'The session merges the branch into main itself once every review is clean and it is confident the work is ready.',
  pr: "The session opens a pull request from the feature branch and never merges into main itself; merging is the operator's or the repository's gate.",
};
const PUSH = {
  operator: "Pushing and tagging wait for the operator's explicit approval.",
  session: 'The session pushes, tags and publishes the release itself, and says what it pushed.',
};

/** Every line of a rendered file that is the branch bullet. */
const bullets = (text) => text.split('\n').filter((l) => l.startsWith('- **Branch per feature; main is gated.**'));

const home = (config) => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-push-'));
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return dir;
};

/** The CLI with the fleet home and HOME in a temp dir: the real config is never read or written. */
const run = (dir, args, cwd = dir) => {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, encoding: 'utf8', timeout: 30000,
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
};

test('no workflow.push: the branch bullet is the default one, whole, and the old joined clause is gone', () => {
  const text = renderRulesFile('1.2.0');
  assert.deepEqual(bullets(text), [DEFAULT_BULLET]);
  assert.equal(renderRulesFile('1.2.0', { merge: 'session' }), text, 'merge alone renders the same file');
  assert.ok(!text.includes('ready; pushing'), 'the push clause is no longer part of the merge sentence');
  assert.ok(!text.includes('{{push}}'), 'no placeholder survives');
});

test('workflow.push=operator renders exactly the default file', () => {
  assert.equal(renderRulesFile('1.2.0', { merge: 'session', push: 'operator' }), renderRulesFile('1.2.0'));
  assert.equal(renderRulesFile('1.2.0', { push: 'operator' }), renderRulesFile('1.2.0'));
});

test('workflow.push=session: its sentence straight after the merge sentence, the operator one gone, nothing else moved', () => {
  const text = renderRulesFile('1.2.0', { merge: 'session', push: 'session' });
  assert.deepEqual(bullets(text), [HEAD + MERGE.session + ' ' + PUSH.session + CI]);
  assert.ok(!text.includes(PUSH.operator));
  assert.equal(text.replace(PUSH.session, PUSH.operator), renderRulesFile('1.2.0'), 'one sentence apart from the default');
});

for (const push of ['operator', 'session']) {
  test(`the pr merge policy with workflow.push=${push}: the push sentence follows the pr sentence`, () => {
    const text = renderRulesFile('1.2.0', { merge: 'pr', push });
    assert.deepEqual(bullets(text), [HEAD + MERGE.pr + ' ' + PUSH[push] + CI]);
    const other = push === 'operator' ? 'session' : 'operator';
    assert.ok(!text.includes(PUSH[other]), `the ${other} sentence is absent`);
    assert.ok(!text.includes(MERGE.session), 'and so is the session merge sentence');
  });
}

test('a push value that is not one of the two renders the default sentence, under either merge policy', () => {
  for (const merge of ['session', 'pr']) {
    const expected = renderRulesFile('1.2.0', { merge, push: 'operator' });
    for (const push of ['team', 'Session', 'constructor', 'toString', '', null, 0, false, {}, ['session']]) {
      assert.equal(renderRulesFile('1.2.0', { merge, push }), expected, `${merge} / ${JSON.stringify(push)}`);
    }
  }
});

test('workflowSettings reads workflow.push with its source, and an invalid one is a warning naming it and the default', () => {
  const bare = workflowSettings({ OMELETTE_HOME: home() });
  assert.equal(bare.push, 'operator');
  assert.equal(bare.sources.push, 'default');
  assert.deepEqual(bare.warnings, []);

  const set = workflowSettings({ OMELETTE_HOME: home({ version: 1, workflow: { push: 'session' } }) });
  assert.equal(set.push, 'session');
  assert.equal(set.sources.push, 'file');
  assert.equal(set.merge, 'session', 'merge keeps its own default');
  assert.equal(set.sources.merge, 'default');
  assert.deepEqual(set.warnings, []);

  const bad = workflowSettings({ OMELETTE_HOME: home({ version: 1, workflow: { push: 'team' } }) });
  assert.equal(bad.push, 'operator');
  assert.equal(bad.sources.push, 'default');
  assert.deepEqual(bad.warnings, ['fleet config: workflow.push = "team" is invalid — ignored']);
});

test('rules --print: an invalid workflow.push is said out loud and the default sentence rendered; a valid one is rendered', () => {
  const bad = home({ version: 1, workflow: { push: 'team' } });
  const r = run(bad, ['rules', '--print']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /^omelette-fleet rules: fleet config: workflow\.push = "team" is invalid — ignored$/m, r.err);
  assert.deepEqual(bullets(r.out), [DEFAULT_BULLET]);

  const good = home({ version: 1, workflow: { merge: 'pr', push: 'session' } });
  const g = run(good, ['rules', '--print']);
  assert.equal(g.code, 0, g.err);
  assert.equal(g.err, '');
  assert.deepEqual(bullets(g.out), [HEAD + MERGE.pr + ' ' + PUSH.session + CI]);
});

test('set workflow.push writes the block, show lists it beside merge, a bad value is refused the way a bad merge is, and rules renders it', () => {
  const dir = home();
  const s = run(dir, ['set', 'workflow.push=session']);
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /^workflow\.push {2}operator \[default\] → session \[file\]$/m, s.out);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')).workflow, { push: 'session' });

  const shown = run(dir, ['show', 'workflow']);
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^\s+merge\s+session\s+default$/m, shown.out);
  assert.match(shown.out, /^\s+push\s+session\s+file$/m, shown.out);

  const before = readFileSync(join(dir, 'fleet.config.json'), 'utf8');
  for (const [assignment, message] of [
    ['workflow.push=bogus', /^omelette-fleet set: invalid value for workflow\.push: "bogus" — expected operator \| session$/m],
    ['workflow.push=Session', /invalid value for workflow\.push: "Session"/],
  ]) {
    const r = run(dir, ['set', assignment]);
    assert.equal(r.code, 1, assignment);
    assert.match(r.err, message, r.err);
  }
  assert.equal(readFileSync(join(dir, 'fleet.config.json'), 'utf8'), before, 'a refusal writes nothing');
  assert.match(run(dir, ['set', 'workflow.gate=ci']).err, /known keys: merge, push/);

  const proj = join(dir, 'proj'); mkdirSync(proj);
  const written = run(dir, ['rules'], proj);
  assert.equal(written.code, 0, written.err);
  assert.deepEqual(bullets(readFileSync(join(proj, '.claude', 'rules', 'omelette-fleet.md'), 'utf8')),
    [HEAD + MERGE.session + ' ' + PUSH.session + CI]);
});
