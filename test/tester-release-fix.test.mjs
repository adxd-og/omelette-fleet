// Tester pass on the harness release-fix round: what units-off, workflow-push and
// their tester files leave open. Every case runs the CLI against a temp fleet home
// and a temp project; nothing real is read.
//   - the `not re-rendered … --global` state of the policy lines (no test before),
//   - which file answers when both scopes hold one, for the policy lines,
//   - `$CLAUDE_CONFIG_DIR` as the global file's place,
//   - `set` help naming `enabled`, and the single note on `set`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin', 'omelette-fleet.mjs');

const NOT_RERENDERED = 'config; rules not re-rendered — run rules';

/** A temp fleet home with a project inside it; HOME is the home, so the global file is <dir>/.claude/rules. */
function setup(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-trfix-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  const p = { dir, proj };
  writeConfig(p, config);
  return p;
}
const writeConfig = ({ dir }, config) => writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
const policy = (merge, push) => ({ version: 1, workflow: { merge, push } });
/** An empty PATH (no `gh`, no network); 5 s on every child. */
function cli({ dir, proj }, args, extraEnv = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: proj, encoding: 'utf8', timeout: 5000,
    env: { PATH: join(dir, 'no-path'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...extraEnv },
  });
  assert.equal(r.signal, null, `${args.join(' ')} timed out`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}
const projectRules = ({ proj }) => join(proj, '.claude', 'rules', 'omelette-fleet.md');
const globalRules = ({ dir }) => join(dir, '.claude', 'rules', 'omelette-fleet.md');
const policyLines = (out) => out.split('\n').filter((l) => /^(merge|push) policy/.test(l));
const installLines = (p) => policyLines(cli(p, ['install', '--rules', '--dry-run', '--units', 'codex']).out);
const asInstall = (lines) => lines.map((l) => l.replace(/^(\w+) policy\s+/, '$1 policy: '));

test('policy lines: a rules file that spells the other policy says `not re-rendered`, with `--global` only when the global file answered', () => {
  // merge=session/push=operator rendered, then the config says push=session: only the push line is behind.
  const p = setup(policy('session', 'operator'));
  assert.equal(cli(p, ['rules', '--global']).code, 0);
  writeConfig(p, policy('session', 'session'));
  const want = [`merge policy  session (rules rendered)`, `push policy   session (${NOT_RERENDERED} --global)`];
  assert.deepEqual(policyLines(cli(p, ['doctor']).out), want, 'doctor, global file alone');
  assert.deepEqual(installLines(p), asInstall(want), 'install --rules, global file alone');

  // The same file at the project: the command is the plain one.
  const q = setup(policy('session', 'operator'));
  assert.equal(cli(q, ['rules']).code, 0);
  writeConfig(q, policy('session', 'session'));
  const plain = [`merge policy  session (rules rendered)`, `push policy   session (${NOT_RERENDERED})`];
  assert.deepEqual(policyLines(cli(q, ['doctor']).out), plain, 'doctor, project file');
  assert.deepEqual(installLines(q), asInstall(plain), 'install --rules, project file');

  // Both scopes hold a file of ours: each is named with its state (orphans-2 T1).
  const r = setup(policy('session', 'operator'));
  assert.equal(cli(r, ['rules', '--global']).code, 0);   // global: operator
  writeConfig(r, policy('session', 'session'));
  assert.equal(cli(r, ['rules']).code, 0);               // project: session, in step
  assert.deepEqual(policyLines(cli(r, ['doctor']).out), [`merge policy  session (rules rendered)`, `push policy   session (config; project rules rendered, global rules not re-rendered — run rules --global)`], 'project in step, global behind: the global one to run');
  writeConfig(r, policy('session', 'operator'));         // now the project file is the one behind; the global one matches the config
  assert.deepEqual(policyLines(cli(r, ['doctor']).out), [`merge policy  session (rules rendered)`, `push policy   operator (config; project rules not re-rendered, global rules rendered — run rules)`], 'project behind, global in step: the project one to run');
});

test('policy lines: a global file from another version beside a project file of ours from the current one, and the other way round: both named, each with its state', () => {
  const p = setup(policy('session', 'operator'));
  assert.equal(cli(p, ['rules']).code, 0);
  const fresh = readFileSync(projectRules(p), 'utf8');
  mkdirSync(dirname(globalRules(p)), { recursive: true });
  writeFileSync(globalRules(p), fresh.replace('ready. Pushing', 'ready; pushing'));
  const globalOld = 'config; project rules rendered, global rules from another version — run rules --global';
  assert.deepEqual(policyLines(cli(p, ['doctor']).out), [`merge policy  session (${globalOld})`, `push policy   operator (${globalOld})`]);
  // And the other way round: the project file is the old one, the global one current.
  writeFileSync(projectRules(p), fresh.replace('ready. Pushing', 'ready; pushing'));
  writeFileSync(globalRules(p), fresh);
  const projectOld = 'config; project rules from another version, global rules rendered — run rules';
  assert.deepEqual(policyLines(cli(p, ['doctor']).out), [`merge policy  session (${projectOld})`, `push policy   operator (${projectOld})`], 'the project file behind, plain command');
});

test('$CLAUDE_CONFIG_DIR is the global file\'s place: the policy lines and the units-off line name `--global` for it', () => {
  const p = setup(policy('session', 'operator'));
  const cfgDir = join(p.dir, 'claude-cfg');
  const env = { CLAUDE_CONFIG_DIR: cfgDir };
  assert.equal(cli(p, ['rules', '--global'], env).code, 0);
  assert.equal(readFileSync(join(cfgDir, 'rules', 'omelette-fleet.md'), 'utf8').includes('# Working with the omelette fleet'), true, 'the file is where the variable says');
  writeConfig(p, { version: 1, units: { codex: { enabled: false } }, workflow: { merge: 'session', push: 'session' } });
  const out = cli(p, ['doctor'], env).out;
  assert.deepEqual(policyLines(out), [`merge policy  session (rules rendered)`, `push policy   session (${NOT_RERENDERED} --global)`]);
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('rules') && l.includes('rendered with')),
    ['rules         rendered with none switched off, the config says codex — run omelette-fleet rules --global']);
});

test('set --help names a unit\'s `enabled` among what `omelette-fleet rules` re-renders into a session', () => {
  const p = setup({ version: 1 });
  const help = cli(p, ['set', '--help']).out.replace(/\s+/g, ' ');
  assert.match(help, /`enabled` on the next `omelette-fleet rules`, which re-render/);
});

test('set: the rules note comes once for each `enabled` and `workflow` key the call carries, naming it, and not when the call is refused', () => {
  const p = setup({ version: 1 });
  const notes = (r) => [...r.out.matchAll(/^  note: `omelette-fleet rules` re-renders the rules file with the new (\S+)\.$/gm)].map((m) => m[1]).sort();
  const r = cli(p, ['set', 'codex.enabled=false', 'grok.enabled=false', 'workflow.merge=pr', 'workflow.push=session']);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(notes(r), ['codex.enabled', 'grok.enabled', 'workflow.merge', 'workflow.push']);
  // `enabled` set beside an agents key and a hygiene key: still one rules note, and the `--agents` note stays its own.
  const s = cli(p, ['set', 'gemini.enabled=true', 'agents.tester.maxTurns=40']);
  assert.equal(s.code, 0, s.err);
  assert.deepEqual(notes(s), ['gemini.enabled']);
  assert.ok(s.out.includes('`omelette-fleet rules --agents` re-renders the definitions'), s.out);
  // A refused value writes nothing and says nothing of re-rendering.
  const bad = cli(p, ['set', 'codex.enabled=maybe']);
  assert.notEqual(bad.code, 0);
  assert.deepEqual(notes(bad), []);
  assert.ok(!bad.out.includes('re-renders the rules file'), bad.out);
});

// Release review R7: the skill's brief is fixed text, so the second pass runs on
// that route only while its words are the trigger the tester definition names.
test('the /omelette-test skill asks for the second pass in the words the tester definition waits for', async () => {
  const { renderAgentFile, renderSkillFile } = await import('../core/rules.mjs');
  const trigger = /when the brief says "([^"]+)"/.exec(renderAgentFile('omelette-tester.md', '1.15.0'));
  assert.ok(trigger, 'the tester definition names the phrase that starts its second pass');
  const brief = renderSkillFile('omelette-test/SKILL.md', '1.15.0').trimEnd().split('\n').at(-1);
  assert.ok(brief.includes(trigger[1]), `the skill's last line carries "${trigger[1]}"`);
});
