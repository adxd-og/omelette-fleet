// 2026-12-22 audit, wave 2, Task D, mistral #2: a repro run that changed the clone and ended with no final text, or with
// a backend failure in its export, comes back as its diff, partial, the first line saying how the run ended; one that
// changed nothing, and one whose answer is withheld, fail as before. The fake `vibe` edits the clone itself (what the
// kernel lets a command do is mistral-repro.test.mjs's); the wrapper's profile check before it is the real one.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { PARTIAL_MARK_RE } from '../core/partial.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const MAC = { skip: process.platform !== 'darwin' };
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-audit-2-d-repro-')));
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [scenarioPath, ...argv] = process.argv.slice(2);',
  'const sc = JSON.parse(readFileSync(scenarioPath, "utf8"));',
  'const opt = (f) => argv[argv.indexOf(f) + 1];',
  'const [outDir, workdir] = [opt("--output-dir"), opt("--workdir")];',
  'appendFileSync(sc.record, workdir + "\\n");',
  'if (sc.edits) writeFileSync(join(workdir, "README.md"), "fixed\\n");',
  'if (sc.breakDiff) rmSync(join(outDir, "git"), { recursive: true, force: true });',
  'writeFileSync(join(outDir, "export.json"), JSON.stringify(sc.export).replaceAll("$MODEL", opt("--model")).replaceAll("$SHELL", sc.shell));',
  'process.stdout.write(sc.answer);',
  'process.exitCode = sc.code;',
].join('\n'));

let n = 0;
/** A git repo as the cwd, a HOME the profile denies, and a runtime whose tools spawn the fake; `edit(scenario)` scripts the run. */
function world({ config, dirty = false, edit = () => {} } = {}) {
  const root = join(BASE, `w${++n}`);
  const work = join(root, 'repo');
  mkdirSync(work, { recursive: true });
  const git = (...a) => execFileSync('git', ['-C', work, ...a], { stdio: 'pipe', timeout: 5000 });
  git('init', '-q');
  writeFileSync(join(work, 'README.md'), 'demo\n');
  git('add', '-A');
  git('-c', 'user.name=omelette test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
  if (dirty) writeFileSync(join(work, 'new.txt'), 'x\n');
  const home = mkdtempSync(join(process.platform === 'darwin' ? '/private/tmp' : BASE, 'omelette-audit-2-d-home-'));
  made.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  if (config) writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { mistral: config } }));
  const record = join(root, 'record');
  const scenario = {
    record, edits: true, answer: '', code: 3, shell: join(fleet, 'vibe', 'repro', 'shell.sh'),
    export: {
      outcome: 'max_turns', error: null, session_id: 's', usage: { input_tokens: 1200, output_tokens: 300 }, cost_usd: 0, steps: 150,
      config: { active_model: '$MODEL', outside_workdir: 'deny', enable_mcp: false, enable_connectors: false, enabled_tools: ['bash'], tools: { bash: { shell: '$SHELL' } } },
    },
  };
  edit(scenario);
  const scenarioPath = join(root, 'scenario.json');
  writeFileSync(scenarioPath, JSON.stringify(scenario));
  const records = [];
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, sweepRuns: () => {}, spawn: (o) => ctx.spawn({ ...o, hardKillMs: 5000, args: [FAKE, scenarioPath, ...o.args] }) }),
    } : t)),
  }, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath }, onResult: (r) => records.push(r) });
  const repro = async () => {
    const saved = { HOME: process.env.HOME, gate: process.env.OMELETTE_ALLOW_REPRO };
    Object.assign(process.env, { HOME: home, OMELETTE_ALLOW_REPRO: '1' });
    try { return await rt.callTool('mistral_security_repro', { prompt: 'reproduce the auth bug', cwd: work }); } finally {
      process.env.HOME = saved.HOME;
      if (saved.gate === undefined) delete process.env.OMELETTE_ALLOW_REPRO; else process.env.OMELETTE_ALLOW_REPRO = saved.gate;
    }
  };
  const clones = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n') : []);
  return { work, records, repro, clones };
}

const PATCH = '\n\n## proposed patch (not applied)\n';
const backendFailure = (s) => { Object.assign(s.export, { outcome: 'infrastructure_failure', error: { code: 'backend_error', message: 'upstream 503' } }); s.code = 1; };

test('a run that changed the clone and hit a cap with no final text returns its diff: the first line says how it ended, the answer is partial', MAC, async () => {
  const w = world({ dirty: true });
  const r = await w.repro();
  assert.equal(r.isError, undefined, r.text);
  const [first, ...rest] = r.text.split('\n\n');
  assert.equal(first, '_(vibe: the run ended with no final text — outcome=max_turns, exit=3; what it changed in the clone is below)_');
  assert.match(rest[0], /^_\(the clone is HEAD \w+; uncommitted changes in /, 'above the line about the dirty tree');
  assert.match(rest[1], /^_\(vibe: model=mistral-large-4-0-3 · outcome=max_turns · steps=150 · .* · export=\/.*\)_$/);
  assert.equal(rest[2], '[mistral: CLI exited 3 — treat the answer as partial]');
  const patch = r.text.slice(r.text.indexOf(PATCH));
  assert.ok(patch.includes('\n-demo\n+fixed\n'), r.text);
  const [rec] = w.records;
  assert.deepEqual([rec.status, rec.partial, rec.usage.input, rec.usage.output], ['ok', true, 1200, 300]);
  assert.equal(w.clones().length, 1, 'one run');
  assert.equal(existsSync(dirname(w.clones()[0])), false, 'the run dir is gone');
  assert.equal(readFileSync(join(w.work, 'README.md'), 'utf8'), 'demo\n', 'proposed, never applied');
});

test('a run that changed the clone and ended on a backend failure returns its diff, with whatever text it had printed', MAC, async () => {
  const silent = await world({ edit: backendFailure }).repro();
  assert.equal(silent.isError, undefined, silent.text);
  assert.equal(silent.text.split('\n\n')[0], '_(vibe: the run ended on a backend failure (upstream 503) — outcome=infrastructure_failure, exit=1; what it changed in the clone is below)_');
  assert.ok(silent.text.includes('\n-demo\n+fixed\n'), silent.text);

  const w = world({ config: { reproKeep: true }, edit: (s) => { backendFailure(s); s.answer = 'confirmed: README.md:1'; } });
  const spoke = await w.repro();
  made.push(dirname(w.clones()[0]));
  const parts = spoke.text.split('\n\n');
  assert.ok(parts[0].startsWith('_(vibe: the run ended on a backend failure '), spoke.text);
  assert.equal(parts[1], 'confirmed: README.md:1');
  assert.ok(spoke.text.endsWith(`_(clone kept: ${w.clones()[0]})_`), spoke.text);
});

// Exit 0 and nothing cut short: no exit code, kill or deadline to mark it by, and it is no whole answer either.
test('a run that finished cleanly with an empty last message is still marked partial when its diff is returned', MAC, async () => {
  const w = world({ edit: (s) => { s.export.outcome = 'finished'; s.code = 0; } });
  const r = await w.repro();
  assert.ok(r.text.startsWith('_(vibe: the run ended with no final text — outcome=finished, exit=0; '), r.text);
  assert.match(r.text.slice(0, r.text.indexOf(PATCH)), PARTIAL_MARK_RE);
  assert.equal(w.records[0].partial, true);
});

test('no final text and nothing changed: the error it always was', MAC, async () => {
  const w = world({ edit: (s) => { s.edits = false; } });
  const r = await w.repro();
  assert.deepEqual(r, { text: 'Mistral error: mistral: produced no answer (outcome=max_turns, exit=3)', isError: true });
});

test('a withheld answer keeps its diff withheld: a run that did not carry the unit\'s policy returns no patch', MAC, async () => {
  const w = world({ edit: (s) => { s.export.config.outside_workdir = 'allow'; } });
  const r = await w.repro();
  assert.equal(r.isError, true);
  assert.match(r.text, /did not carry the unit's policy \(outside_workdir=allow\)/);
  assert.ok(!r.text.includes('proposed patch'), r.text);
});

test('no final text and a diff that cannot be taken: the run\'s own error, saying there may have been a patch', MAC, async () => {
  const w = world({ edit: (s) => { s.breakDiff = true; } });
  const r = await w.repro();
  assert.equal(r.isError, true);
  assert.match(r.text, /^Mistral error: mistral: produced no answer \(outcome=max_turns, exit=3\); diff unavailable: .+; set mistral\.reproKeep=true to inspect the clone$/);
});
