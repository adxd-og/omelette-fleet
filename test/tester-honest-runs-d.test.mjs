// honest-runs D (spec git show 376fc0a:docs/superpowers/specs/2026-12-09-honest-runs-design.md, "D. Mistral's wrapper"), the tester's rows:
// what each of the three helpers' spawns really receives when the server's environment is poisoned, the rendered wrapper of
// BOTH profiles run for real with the three variables (a command, Vibe's login-env probe, the review refusal), and the other
// children of the unit. Darwin only, like the unit's repro tool.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { checkDeps } from '../units/gemini/test-run.mjs';
import { BILLING_ENV } from '../core/spawn.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const DARWIN = process.platform === 'darwin';
const KERNEL = DARWIN && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0;

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-hrd-')));
const HOMES = DARWIN ? '/private/tmp' : BASE;
const made = [BASE];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const GIT_ID = ['-c', 'user.name=omelette test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];

function gitRepo(dir) {
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe' }).toString();
  mkdirSync(dir, { recursive: true });
  git('init', '-q');
  writeFileSync(join(dir, 'README.md'), 'demo\n');
  git('add', '-A');
  git(...GIT_ID, 'commit', '-qm', 'one');
}

async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

const exportFor = (profile) => ({
  outcome: 'finished', stop_reason: null, error: null, session_id: 'b7c1e2d0-0000-4000-8000-000000000003',
  usage: { input_tokens: 1, output_tokens: 1, cached_input_tokens: 0, total_tokens: 2 }, cost_usd: 0, steps: 1, exit_code: 0,
  config: { active_model: '$MODEL', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enabled_tools: [profile === 'repro' ? 'bash' : 'read_file'], tools: { bash: { shell: '$SHELL' } } },
});

// A fake vibe: runs the home's wrapper with `calls` (argument lists) under the env it has plus `poison`, records each
// status/stdout/stderr, optionally swaps the wrapper for a recorder of its environment (what fixModes and clearRun then
// spawn), and writes the export.
const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { readFileSync, writeFileSync, appendFileSync, realpathSync, chmodSync } from "node:fs";',
  'import { spawnSync } from "node:child_process";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'const cfg = readFileSync(join(process.env.VIBE_HOME, "config.toml"), "utf8");',
  'const shell = JSON.parse(/^shell = (".*")$/m.exec(cfg)[1]);',
  'const ran = (sc.calls || []).map((args) => { const r = spawnSync(shell, args, { env: { ...process.env, ...sc.poison }, encoding: "utf8", timeout: 5000 }); return { args, status: r.status, stdout: r.stdout, stderr: r.stderr }; });',
  'appendFileSync(sc.record, JSON.stringify({ env: process.env, ran }) + "\\n");',
  'if (sc.recorder) { writeFileSync(shell, sc.recorder); chmodSync(shell, 0o700); }',
  'const esc = (s) => JSON.stringify(s).slice(1, -1);',
  'const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll("$MODEL", esc(opt("--model"))).replaceAll("$SHELL", esc(shell)));',
  'writeFileSync(join(opt("--output-dir"), "export.json"), JSON.stringify(fill(sc.export)));',
  'process.stdout.write("finding: README.md:1 · nothing");',
].join('\n'));

let n = 0;
function world({ scenario = {}, syncStub, serverEnv = {} } = {}) {
  const root = join(BASE, `w${++n}`);
  mkdirSync(root);
  const home = mkdtempSync(join(HOMES, 'omelette-mistral-hrd-home-'));
  made.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  const work = join(root, 'repo');
  gitRepo(work);
  const record = join(root, 'record.jsonl');
  const sc = { record, ...scenario };
  const scenarioPath = join(root, 'scenario.json');
  const env = { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath, ...serverEnv };
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, {
        ...ctx,
        ...(syncStub ? { spawnSync: syncStub } : {}),
        spawn: (o) => ctx.spawn({ ...o, args: [FAKE, scenarioPath, ...o.args] }),
      }),
    } : t)),
  }, { env });
  const write = () => writeFileSync(scenarioPath, JSON.stringify(sc));
  write();
  const spawns = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return {
    home, work, spawns, sc, write,
    repro: (vars = {}) => withEnv({ OMELETTE_ALLOW_REPRO: '1', HOME: home, ...vars }, () => rt.callTool('mistral_security_repro', { prompt: 'reproduce the bug', cwd: work })),
    review: (vars = {}) => withEnv({ HOME: home, ...vars }, () => rt.callTool('mistral_security_review', { prompt: 'find the bug', cwd: work })),
  };
}

// The server's environment as a hostile or merely cluttered operator shell would leave it.
const POISONED_SERVER = (benv) => ({
  MISTRAL_API_KEY: 'sk-mistral-server', OPENAI_API_KEY: 'sk-openai-server', XAI_API_KEY: 'sk-xai-server', GEMINI_API_KEY: 'sk-gemini-server', ANTHROPIC_API_KEY: 'sk-anthropic-server',
  SHELLOPTS: 'xtrace', BASH_ENV: benv, ENV: benv, PS4: 'STEERED ', 'BASH_FUNC_exec%%': '() { echo steered-by-a-function >&2; }', OMELETTE_SERVER_ONLY: 'x',
});

const RECORDER = (rec) => [
  '#!/bin/bash -p',
  `/usr/bin/env -0 > ${JSON.stringify(rec)}.$3`,
  'exec /usr/bin/env -i /bin/bash -c "$2" "${@:3}"',
  '',
].join('\n');

// spec D, first bullet: all three helpers, not only the check, and with the names the spec lists.
test('fixModes and clearRun, as the profile check, get PATH=/usr/bin:/bin and the run\'s variables only, whatever the server\'s environment holds', { skip: !DARWIN }, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-hrd-env-')));
  const benv = join(dir, 'benv.sh');
  writeFileSync(benv, 'echo steered-by-BASH_ENV >&2\n');
  const fakeBin = join(dir, 'bin');
  mkdirSync(fakeBin);
  for (const name of ['chmod', 'rm', 'sandbox-exec']) { writeFileSync(join(fakeBin, name), '#!/bin/sh\nexit 99\n'); chmodSync(join(fakeBin, name), 0o755); }
  const rec = join(dir, 'rec');
  const checked = [];
  const w = world({
    scenario: { recorder: RECORDER(rec), export: exportFor('repro') },
    syncStub: (_bin, _args, opts) => { checked.push(opts.env); return { status: 0, signal: null, stderr: Buffer.from('') }; },
  });
  const r = await w.repro({ ...POISONED_SERVER(benv), PATH: `${fakeBin}:${process.env.PATH}` });
  assert.equal(r.isError, undefined, r.text);
  assert.equal(checked.length, 1);
  const names = (env) => Object.keys(env).filter((k) => !['_', 'SHLVL', 'PWD', 'OLDPWD'].includes(k)).sort();
  const parse = (file) => Object.fromEntries(readFileSync(file, 'utf8').split('\0').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const seen = { check: checked[0], chmod: parse(`${rec}.chmod`), rm: parse(`${rec}.rm`) };
  const spawned = readdirSync(dir).filter((f) => f.startsWith('rec.')).sort();
  assert.deepEqual(spawned, ['rec.chmod', 'rec.rm'], 'fixModes and clearRun each spawned the wrapper once');
  for (const [who, env] of Object.entries(seen)) {
    assert.equal(env.PATH, '/usr/bin:/bin', `${who}: PATH`);
    for (const bad of ['MISTRAL_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'SHELLOPTS', 'BASH_ENV', 'ENV', 'PS4', 'BASH_FUNC_exec%%', 'OMELETTE_SERVER_ONLY', 'OMELETTE_ALLOW_REPRO']) {
      assert.equal(bad in env, false, `${who}: ${bad}`);
    }
    assert.equal(env.HOME, realpathSync(w.home), `${who}: HOME is the operator's, resolved`);
    assert.deepEqual(names(env), names(seen.check), `${who}: the same variables as the check`);
    // what the wrapper reads must still be there: HOME, the OMELETTE_REPRO_* set, and Vibe's home and tmp
    assert.deepEqual(names(env), [
      'HOME', 'OMELETTE_FLEET_HOME', 'OMELETTE_REPRO_CLONE', 'OMELETTE_REPRO_NODE', 'OMELETTE_REPRO_NODEUP', 'OMELETTE_REPRO_OUT', 'OMELETTE_REPRO_RUN',
      'OMELETTE_REPRO_RUNS', 'OMELETTE_REPRO_RUNUP', 'OMELETTE_REPRO_SRC', 'OMELETTE_REPRO_TMP', 'OMELETTE_REPRO_TMPREAD', 'OMELETTE_REPRO_TMPROOT', 'PATH', 'TMPDIR', 'VIBE_HOME',
    ], `${who}: the run's variables`);
  }
});

// spec D, second bullet, on a profile that loads: the helpers lose nothing they need under -p, both with and without the variables.
test('a profile that loads: the -p wrapper still runs a command with the run\'s variables, answers the login-env probe, and the three variables change nothing', { skip: !KERNEL }, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-hrd-ok-')));
  const benv = join(dir, 'benv.sh');
  writeFileSync(benv, 'echo steered-by-BASH_ENV >&2\n');
  const calls = [
    ['-c', 'echo "[$HOME]"; echo out; echo err >&2; exit 3'],
    ['-lc', 'echo ignored; echo mistralai-vibe-login-env-abc_1; exec env -0'],
  ];
  const poisons = [{}, { SHELLOPTS: 'xtrace' }, { BASH_ENV: benv }, { 'BASH_FUNC_exec%%': '() { echo steered-by-a-function >&2; }' }, { ENV: benv, PS4: 'STEERED ' }];
  const w = world({ scenario: { calls, export: exportFor('repro') } });
  // one fake-vibe spawn per poison: the scenario is rewritten between calls
  const results = [];
  for (const poison of poisons) {
    w.sc.poison = poison;
    w.write();
    const r = await w.repro();
    assert.equal(r.isError, undefined, `${JSON.stringify(poison)}: ${r.text}`);
    results.push(w.spawns().at(-1));
  }
  for (const [i, s] of results.entries()) {
    const tag = JSON.stringify(poisons[i]);
    const [cmd, probe] = s.ran;
    const tmp = s.env.OMELETTE_REPRO_TMP; // already resolved by the adapter; the run dir is gone by now
    assert.equal(cmd.status, 3, `${tag}: ${cmd.stderr}`);
    assert.equal(cmd.stdout, `[${tmp}]\nout\n`, tag);
    assert.equal(cmd.stderr, 'err\n', tag);
    assert.equal(probe.status, 0, `${tag}: ${probe.stderr}`);
    assert.ok(probe.stdout.startsWith('mistralai-vibe-login-env-abc_1'), `${tag}: ${probe.stdout.slice(0, 80)}`);
    assert.equal(probe.stderr, '', tag);
    assert.ok(probe.stdout.split('\0').some((l) => l.startsWith('OMELETTE_REPRO_CLONE=')), `${tag}: the probe's env is the process's own`);
  }
});

// spec D, second bullet, review profile: the refusal is the wrapper's own line, exit 126, with the three variables set.
test('the review wrapper refuses a command with exit 126 and its own line only, and still answers the login-env probe, under each of the three variables', { skip: !DARWIN }, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-hrd-rv-')));
  const benv = join(dir, 'benv.sh');
  writeFileSync(benv, 'echo steered-by-BASH_ENV >&2\n');
  const calls = [['-c', 'echo should-not-run'], ['-lc', 'echo mistralai-vibe-login-env-zz9; exec env -0']];
  const poisons = [{ SHELLOPTS: 'xtrace' }, { BASH_ENV: benv }, { 'BASH_FUNC_exec%%': '() { echo steered-by-a-function >&2; }' }, { 'BASH_FUNC_echo%%': '() { :; }' }];
  const w = world({ scenario: { calls, export: exportFor('review') } });
  const refusal = 'omelette-fleet mistral/review: the review profile has no shell — command refused\n';
  for (const poison of poisons) {
    w.sc.poison = poison;
    w.write();
    await w.review();
    const [cmd, probe] = w.spawns().at(-1).ran;
    const tag = JSON.stringify(poison);
    assert.equal(cmd.status, 126, `${tag}: ${cmd.stderr}`);
    assert.equal(cmd.stdout, '', tag);
    assert.equal(cmd.stderr, refusal, tag);
    assert.equal(probe.status, 0, `${tag}: ${probe.stderr}`);
    assert.ok(probe.stdout.startsWith('mistralai-vibe-login-env-zz9'), tag);
    assert.equal(probe.stderr, '', tag);
  }
});

// spec D's own claim: "MISTRAL_API_KEY then reaches no child of the unit" and "A failure would be: a key any child of the unit can still read".
// When it was written, core/clone.mjs's git calls (isolatedGitEnv) took process.env whole; since audit 3 they start from the allowlist.
test('no git the repro call starts is handed MISTRAL_API_KEY', { skip: !DARWIN }, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-hrd-git-')));
  const fakeBin = join(dir, 'bin');
  mkdirSync(fakeBin);
  const rec = join(dir, 'git-env');
  const real = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(fakeBin, 'git'), `#!/bin/bash -p\n/usr/bin/env -0 >> ${JSON.stringify(rec)}\nexec ${JSON.stringify(real)} "$@"\n`);
  chmodSync(join(fakeBin, 'git'), 0o755);
  const w = world({ scenario: { export: exportFor('repro') }, syncStub: () => ({ status: 0, signal: null, stderr: Buffer.from('') }) });
  const r = await w.repro({ MISTRAL_API_KEY: 'sk-mistral-server', PATH: `${fakeBin}:${process.env.PATH}` });
  assert.equal(r.isError, undefined, r.text);
  assert.ok(existsSync(rec), 'the fake git ran');
  assert.equal(readFileSync(rec, 'utf8').includes('MISTRAL_API_KEY'), false, 'a git child of the unit received MISTRAL_API_KEY');
});

// gemini_test's deps check runs git too (ls-files, then check-ignore with the operator's global excludes).
test('no git gemini_test\'s deps check starts is handed a billing key', { skip: !DARWIN }, async () => {
  const dir = join(BASE, 'gemini-deps');
  const fakeBin = join(dir, 'bin');
  mkdirSync(fakeBin, { recursive: true });
  const rec = join(dir, 'git-env');
  const real = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8', timeout: 5_000 }).trim();
  writeFileSync(join(fakeBin, 'git'), `#!/bin/bash -p\n/usr/bin/env -0 >> ${JSON.stringify(rec)}\nexec ${JSON.stringify(real)} "$@"\n`);
  chmodSync(join(fakeBin, 'git'), 0o755);
  const top = join(dir, 'work');
  gitRepo(top);
  writeFileSync(join(top, '.gitignore'), '/node_modules/\n');
  mkdirSync(join(top, 'node_modules', 'dep'), { recursive: true });
  const keys = Object.fromEntries(BILLING_ENV.map((name) => [name, `sk-${name}`]));
  const accepted = await withEnv({ ...keys, PATH: `${fakeBin}:${process.env.PATH}` }, () => checkDeps({ top, deps: ['node_modules'], root: dir }));
  assert.deepEqual(accepted, ['node_modules'], 'check-ignore ran and found the entry ignored');
  const names = readFileSync(rec, 'utf8').split('\0').map((kv) => kv.slice(0, kv.indexOf('=')));
  assert.deepEqual(BILLING_ENV.filter((name) => names.includes(name)), [], 'a git child of gemini_test received a billing key');
});
