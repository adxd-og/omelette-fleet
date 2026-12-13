// Tester pass on harness T3 (spec .omelette/specs/2026-12-10-harness-design.md, C1):
// what test/workflow-push.test.mjs and the two cli.test.mjs cases leave open.
// Everything runs through the CLI against a temp fleet home and a temp project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');
const OP = "Pushing and tagging wait for the operator's explicit approval.";
const SE = 'The session pushes, tags and publishes the release itself, and says what it pushed.';
const PR = "The session opens a pull request from the feature branch and never merges into main itself; merging is the operator's or the repository's gate.";

/** A temp fleet home (config optional) with a project directory inside it. */
const setup = (config) => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-tpush-'));
  const proj = join(dir, 'proj'); mkdirSync(proj);
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return { dir, proj };
};
/** An empty PATH: no `gh`, so `doctor` makes no network call. */
const run = ({ dir, proj }, args) => {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: proj, encoding: 'utf8', timeout: 30000,
    env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
};
const ruleFile = ({ proj }) => join(proj, '.claude', 'rules', 'omelette-fleet.md');
const branchBullet = (text) => text.split('\n').find((l) => l.startsWith('- **Branch per feature; main is gated.**'));
const policyLines = (out) => out.split('\n').filter((l) => /^(merge|push) policy/.test(l));

test('a project whose rules file was rendered by the previous version: each policy line says so, exactly, until `rules` re-renders it', () => {
  // The previous version rendered `…is ready; pushing and tagging wait for the operator's explicit approval.`
  // (merge=session) and no push sentence at all under merge=pr. The file exists and is ours.
  const AGAIN = 'config; rules from another version — run rules';
  for (const merge of ['session', 'pr']) {
    for (const push of ['operator', 'session']) {
      const p = setup({ version: 1, workflow: { merge, push } });
      assert.equal(run(p, ['rules']).code, 0);
      const fresh = readFileSync(ruleFile(p), 'utf8');
      const old = merge === 'session'
        ? fresh.replace(`ready. ${push === 'operator' ? OP : SE}`, 'ready; pushing and tagging wait for the operator\'s explicit approval.')
        : fresh.replace(` ${push === 'operator' ? OP : SE}`, '');
      assert.notEqual(old, fresh, 'the fixture really is the previous render');
      writeFileSync(ruleFile(p), old);
      // merge=pr keeps its (unchanged) sentence, so that line is truthfully current there.
      const want = [
        `merge policy  ${merge} (${merge === 'pr' ? 'rules rendered' : AGAIN})`,
        `push policy   ${push} (${AGAIN})`,
      ];
      assert.deepEqual(policyLines(run(p, ['doctor']).out), want, `${merge}/${push}`);
      assert.deepEqual(policyLines(run(p, ['install', '--rules', '--dry-run', '--units', 'codex']).out),
        want.map((l) => l.replace(/^(\w+) policy\s+/, '$1 policy: ')), `${merge}/${push} (install --rules)`);
      // And `rules` brings it to the current render, after which both lines are plain.
      assert.equal(run(p, ['rules']).code, 0);
      assert.deepEqual(policyLines(run(p, ['doctor']).out), [`merge policy  ${merge} (rules rendered)`, `push policy   ${push} (rules rendered)`]);
    }
  }
});

test('every merge x push pair: the rendered bullet carries exactly its two sentences and both doctor lines read "rules rendered"', () => {
  for (const merge of ['session', 'pr']) {
    for (const push of ['operator', 'session']) {
      const p = setup({ version: 1, workflow: { merge, push } });
      const w = run(p, ['rules']);
      assert.equal(w.code, 0, w.err);
      assert.equal(w.err, '');
      const bullet = branchBullet(readFileSync(ruleFile(p), 'utf8'));
      const wantPush = push === 'operator' ? OP : SE;
      const otherPush = push === 'operator' ? SE : OP;
      assert.ok(bullet.includes(`${merge === 'pr' ? PR : 'work is ready.'} ${wantPush} Where the project has CI`), `${merge}/${push}: ${bullet}`);
      assert.ok(!bullet.includes(otherPush), `${merge}/${push}: the other push sentence is absent`);
      assert.deepEqual(policyLines(run(p, ['doctor']).out), [
        `merge policy  ${merge} (rules rendered)`,
        `push policy   ${push} (rules rendered)`,
      ]);
    }
  }
});

test('a workflow.push that is not a string, or a workflow block that is not an object: default rendered, said out loud, merge unharmed', () => {
  for (const push of [['session'], 1, {}, null, true, '']) {
    const p = setup({ version: 1, workflow: { merge: 'pr', push } });
    const r = run(p, ['rules', '--print']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /fleet config: workflow\.push = .* is invalid — ignored/, JSON.stringify(push));
    const bullet = branchBullet(r.out);
    assert.ok(bullet.includes(`${PR} ${OP} `), JSON.stringify(push));
    assert.ok(!bullet.includes(SE));
  }
  for (const workflow of ['session', ['push'], 5, null]) {
    const p = setup({ version: 1, workflow });
    const r = run(p, ['rules', '--print']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /fleet config: workflow is not an object — ignored/, JSON.stringify(workflow));
    assert.ok(branchBullet(r.out).includes(`work is ready. ${OP} `));
  }
});

test('set takes merge and push in one call and leaves a sibling workflow key alone', () => {
  const p = setup({ version: 1, workflow: { merge: 'pr' } });
  const r = run(p, ['set', 'workflow.push=session']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(readFileSync(join(p.dir, 'fleet.config.json'), 'utf8')).workflow, { merge: 'pr', push: 'session' });
  const both = run(p, ['set', 'workflow.merge=session', 'workflow.push=operator']);
  assert.equal(both.code, 0, both.err);
  assert.match(both.out, /^workflow\.merge {2}pr \[file\] → session \[file\]$/m, both.out);
  assert.match(both.out, /^workflow\.push {2}session \[file\] → operator \[file\]$/m, both.out);
});

test('an unmarked file at the project path is not ours: no rules file, unless a marked global one answers', () => {
  const NONE = ['merge policy  session (config; no rules file)', 'push policy   operator (config; no rules file)'];
  const AGAIN = 'config; rules from another version — run rules';
  const p = setup();
  mkdirSync(join(p.proj, '.claude', 'rules'), { recursive: true });
  writeFileSync(ruleFile(p), '# my own rules, no marker\n');
  assert.deepEqual(policyLines(run(p, ['doctor']).out), NONE, 'unmarked project file only');
  // A marked global file of the previous version beside it: THAT one answers, and the command re-renders it.
  const q = setup();
  assert.equal(run(q, ['rules']).code, 0);
  const fresh = readFileSync(ruleFile(q), 'utf8');
  mkdirSync(join(p.dir, '.claude', 'rules'), { recursive: true });
  writeFileSync(join(p.dir, '.claude', 'rules', 'omelette-fleet.md'), fresh.replace('ready. Pushing', 'ready; pushing'));
  assert.deepEqual(policyLines(run(p, ['doctor']).out), [`merge policy  session (${AGAIN} --global)`, `push policy   operator (${AGAIN} --global)`]);
  // ... and a current one makes both lines plain.
  writeFileSync(join(p.dir, '.claude', 'rules', 'omelette-fleet.md'), fresh);
  assert.deepEqual(policyLines(run(p, ['doctor']).out), [`merge policy  session (rules rendered)`, `push policy   operator (rules rendered)`]);
});

test('both scopes hold a file of ours: both are in the session\'s context, so each is named with its state (orphans-2 T1)', () => {
  const globalFile = (p) => join(p.dir, '.claude', 'rules', 'omelette-fleet.md');
  const cfg = (p, workflow) => writeFileSync(join(p.dir, 'fleet.config.json'), JSON.stringify({ version: 1, workflow }));
  const p = setup();
  // A global file rendered under merge=pr; a project file of the previous version (merge=session).
  cfg(p, { merge: 'pr' });
  assert.equal(run(p, ['rules', '--global']).code, 0);
  cfg(p, {});
  assert.equal(run(p, ['rules']).code, 0);
  const current = readFileSync(ruleFile(p), 'utf8');
  writeFileSync(ruleFile(p), current.replace('ready. Pushing', 'ready; pushing'));
  cfg(p, { merge: 'pr' });
  // The project file is the one that tells this session to merge itself: the global `pr` file must not vouch for it.
  const projectBehind = 'config; project rules from another version, global rules rendered — run rules';
  assert.deepEqual(policyLines(run(p, ['doctor']).out), [`merge policy  pr (${projectBehind})`, `push policy   operator (${projectBehind})`]);

  // The reverse: a current project file beside a previous-version global one — the global one is named too.
  const q = setup();
  assert.equal(run(q, ['rules']).code, 0);
  mkdirSync(join(q.dir, '.claude', 'rules'), { recursive: true });
  writeFileSync(globalFile(q), readFileSync(ruleFile(q), 'utf8').replace('ready. Pushing', 'ready; pushing'));
  const globalBehind = 'config; project rules rendered, global rules from another version — run rules --global';
  assert.deepEqual(policyLines(run(q, ['doctor']).out), [`merge policy  session (${globalBehind})`, `push policy   operator (${globalBehind})`]);
});
