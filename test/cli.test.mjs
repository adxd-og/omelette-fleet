/**
 * omelette-fleet :: test/cli.test.mjs
 * The CLI is exercised as a CHILD PROCESS — process.execPath + the bin path —
 * because that is the only way its exit codes, its stdout/stderr split and its
 * `#!` entry are real. Importing it would test a different program.
 *
 * NOTHING REAL IS TOUCHED: every run gets its own OMELETTE_HOME, and HOME is
 * pointed at that temp dir too so `~/.claude.json` and the default fleet home
 * resolve inside the sandbox. The vendor CLIs are absent (NO_CLIS), or a fake
 * script that answers `--version`, `models` and `login status`; `claude` itself is
 * never required — install is only ever tested with --dry-run.
 *
 * NO TEST REACHES THE NETWORK: OMELETTE_UPDATE_CHECK=0 is part of the default
 * environment below, so the release check never fires from here. The `update`
 * command is exercised against a real but throwaway git fixture (a bare
 * "origin" plus two clones) through OMELETTE_PKG_ROOT — everything git does
 * there is local file I/O.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, cpSync, existsSync, fchmodSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { callUnitServer, MAX_TIMEOUT_S } from '../core/client.mjs';
import { renderResult } from '../core/results.mjs';
import { AGENT_MARKER, FLEET_CONTRACT, HOOK_EVENTS, HOOK_MARKER, RULES_MARKER, SHORT_CONTRACT, SKILL_MARKER, shellWord } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
/** The default of every run: no vendor CLI at all, whatever PATH holds. A row that needs one names its own fake over it. */
const NO_CLIS = Object.fromEntries(['AGY_BIN', 'GROK_BIN', 'CODEX_BIN', 'VIBE_BIN'].map((name) => [name, join(ROOT, 'test', 'no-such-cli')]));

/** A fresh fleet home per test; HOME follows it so nothing leaks into the real one. */
function home() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-cli-'));
  return dir;
}

/**
 * Run the CLI with a clean-ish env (PATH kept: `claude` may or may not exist —
 * no test depends on it). `timeout` is for the tests whose whole point is that
 * the CLI comes back at all: without it a blocking read would hang the suite
 * instead of failing it.
 */
function cli(args, { dir, env = {}, timeout } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    timeout,
    // cwd is the sandbox, never this checkout: `doctor` and `update` read the
    // PROJECT's .claude/rules and .claude/agents, and an operator who installed
    // ours here would otherwise change what these tests see.
    cwd: dir,
    encoding: 'utf8',
    // The update check is OFF for every run: a unit test that quietly calls
    // GitHub is a flaky test and a slow one. `env` can still switch it back on.
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, ...env },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

/** Seed a spool by hand: `results` reads files, so no server and no vendor CLI are needed. */
function spoolResult(dir, unit, rec) {
  const d = join(dir, 'results', unit);
  mkdirSync(d, { recursive: true });
  const path = join(d, `${rec.resultId}.md`);
  writeFileSync(path, renderResult({ ...rec, unit }));
  return path;
}

const gitAvailable = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;

/** git inside a fixture: our own identity, no user/system config, no network. */
function git(cwd, args) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: cwd,
      GIT_CONFIG_GLOBAL: join(cwd, 'no-such-gitconfig'),
      GIT_CONFIG_SYSTEM: join(cwd, 'no-such-gitconfig'),
      GIT_AUTHOR_NAME: 'Fleet Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Fleet Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
    },
  });
  assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

const writePkg = (root, version) => writeFileSync(
  join(root, 'package.json'),
  JSON.stringify({ name: 'omelette-fleet', version }, null, 2) + '\n',
);

/**
 * A real git install to update: a bare `origin`, a `work` clone that publishes
 * commits to it, and `clone` — the "installed" checkout the CLI is pointed at
 * with OMELETTE_PKG_ROOT. Nothing here talks to a remote host.
 */
function gitFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-git-'));
  const origin = join(dir, 'origin.git');
  const work = join(dir, 'work');
  const clone = join(dir, 'clone');
  git(dir, ['init', '--bare', '-b', 'main', origin]);
  git(dir, ['clone', origin, work]);
  writePkg(work, '0.1.0');
  mkdirSync(join(work, 'servers'), { recursive: true });
  writeFileSync(join(work, 'servers', 'codex.mjs'), '// fixture server\n');
  git(work, ['add', '-A']);
  git(work, ['commit', '-m', 'v0.1.0']);
  git(work, ['push', '-u', 'origin', 'main']);
  git(dir, ['clone', origin, clone]);
  return { dir, origin, work, clone };
}

/** One new released commit on origin, so the clone falls behind. */
function bump(work, version) {
  writePkg(work, version);
  git(work, ['commit', '-am', `v${version}`]);
  git(work, ['push', 'origin', 'main']);
}

const pkgVersion = (root) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

/**
 * A stand-in vendor CLI: the shebang is this very node binary, so the script
 * runs even where `node` is not on PATH. `login status` answers on STDERR by
 * default because that is where the real codex CLI puts it — reading only
 * stdout is what once made doctor report a logged-in account as "unknown".
 */
function fakeBin(dir, { name = 'fake-cli', version = 'fake-cli 9.9.9', login = 'Logged in using ChatGPT', loginStream = 'stderr', loginCode = 0 } = {}) {
  const p = join(dir, name);
  writeFileSync(p, [
    `#!${process.execPath}`,
    'const a = process.argv.slice(2);',
    `if (a[0] === '--version') { console.log(${JSON.stringify(version)}); process.exit(0); }`,
    "if (a[0] === 'models') { console.log('model-a'); console.log('model-b'); process.exit(0); }",
    `if (a[0] === 'login' && a[1] === 'status') { process.${loginStream}.write(${JSON.stringify(login + '\n')}); process.exit(${loginCode}); }`,
    "console.error('unexpected argv: ' + a.join(' '));",
    'process.exit(1);',
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

/**
 * A fake `claude` on PATH — the real binary is never required by any test.
 * It records its argv and answers with the exit code we ask for.
 */
function fakeClaude(dir, { exitCode = 0, name = 'pathdir' } = {}) {
  const bindir = join(dir, name);
  mkdirSync(bindir, { recursive: true });
  const p = join(bindir, 'claude');
  writeFileSync(p, [
    `#!${process.execPath}`,
    `require('fs').appendFileSync(${JSON.stringify(join(dir, 'claude.log'))}, process.argv.slice(2).join(' ') + '\\n');`,
    `console.error('claude says ${exitCode === 0 ? 'ok' : 'no'}');`,
    `process.exit(${exitCode});`,
  ].join('\n'));
  chmodSync(p, 0o755);
  return bindir;
}

/** A scriptable MCP server: `handler` is the body that answers one parsed frame `m`. */
function fakeServer(dir, name, handler) {
  const p = join(dir, name);
  writeFileSync(p, [
    `#!${process.execPath}`,
    'const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");',
    'const INIT = { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } };',
    'const TOOLS = [{ name: "t", description: "d", inputSchema: { type: "object" } }];',
    'let buf = "";',
    'process.stdin.setEncoding("utf8");',
    'process.stdin.on("data", (c) => {',
    '  buf += c; let nl;',
    '  while ((nl = buf.indexOf("\\n")) >= 0) {',
    '    const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);',
    '    if (!line) continue;',
    '    const m = JSON.parse(line);',
    '    if (m.id === undefined) continue;',
    handler,
    '  }',
    '});',
  ].join('\n'));
  chmodSync(p, 0o755);
  return p;
}

test('--help (and no args) print the usage; --version prints the package version', () => {
  const pkg = JSON.parse(spawnSync(process.execPath, ['-p', "JSON.stringify(require('./package.json'))"], { cwd: ROOT, encoding: 'utf8' }).stdout);
  const dir = home();
  for (const args of [['--help'], []]) {
    const r = cli(args, { dir });
    assert.equal(r.code, 0);
    assert.match(r.out, /USAGE/);
    for (const cmd of ['install', 'uninstall', 'update', 'rules', 'doctor', 'show', 'set', 'call']) assert.match(r.out, new RegExp(`omelette-fleet ${cmd}`));
    assert.match(r.out, /OMELETTE_UPDATE_CHECK/);
  }
  const v = cli(['--version'], { dir });
  assert.equal(v.code, 0);
  assert.equal(v.out.trim(), pkg.version);
  const bogus = cli(['nope'], { dir });
  assert.equal(bogus.code, 1);
  assert.match(bogus.err, /unknown command "nope"/);
});

test('show on an empty home: every unit at its built-in defaults, read-only, nothing written', () => {
  const dir = home();
  const r = cli(['show'], { dir });
  assert.equal(r.code, 0);
  assert.match(r.out, /absent — built-in defaults in force/);
  for (const unit of ['gemini', 'grok', 'codex', 'mistral']) assert.match(r.out, new RegExp(`^${unit}$`, 'm'));
  assert.match(r.out, /^\s+mode\s+read-only\s+default$/m);
  assert.match(r.out, /ceiling\s+closed — OMELETTE_ALLOW_WRITE does not list "codex"/);
  assert.match(r.out, /grok[\s\S]*imageMaxTurns\s+8\s+default/); // the unit's extraSchema key is listed too
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false); // show never writes
  assert.equal(cli(['show', 'codex'], { dir }).code, 0);
  const bad = cli(['show', 'nope'], { dir });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /unknown unit "nope"/);
});

test('set writes one key and show reads it back with source "file"', () => {
  const dir = home();
  const s = cli(['set', 'codex.timeoutS=42'], { dir });
  assert.equal(s.code, 0);
  assert.match(s.out, /codex\.timeoutS\s+600 \[default\] → 42 \[file\]/);
  const written = JSON.parse(spawnSync(process.execPath, ['-p', `JSON.stringify(require(${JSON.stringify(join(dir, 'fleet.config.json'))}))`], { encoding: 'utf8' }).stdout);
  assert.equal(written.units.codex.timeoutS, 42);
  assert.equal(written.version, 1);
  const r = cli(['show', 'codex'], { dir });
  assert.match(r.out, /^\s+timeoutS\s+42\s+file$/m);
  // a second set merges instead of replacing
  assert.equal(cli(['set', 'gemini.enabled=false'], { dir }).code, 0);
  const both = cli(['show'], { dir });
  assert.match(both.out, /^\s+timeoutS\s+42\s+file$/m);
  assert.match(both.out, /^\s+enabled\s+false\s+file$/m);
});

test('set refuses an unknown key, an unknown unit and an invalid value — exit 1, nothing written', () => {
  const dir = home();
  const key = cli(['set', 'codex.timeout=1'], { dir });
  assert.equal(key.code, 1);
  assert.match(key.err, /unknown key "timeout" for unit "codex"/);
  const unit = cli(['set', 'nope.model=x'], { dir });
  assert.equal(unit.code, 1);
  assert.match(unit.err, /unknown unit "nope"/);
  const value = cli(['set', 'codex.timeoutS=-3'], { dir });
  assert.equal(value.code, 1);
  assert.match(value.err, /invalid value for codex\.timeoutS/);
  const shape = cli(['set', 'codexmode'], { dir });
  assert.equal(shape.code, 1);
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false);
});

test('set mode=workspace-write prints the ceiling reminder (and grok says it refuses the mode outright)', () => {
  const dir = home();
  const c = cli(['set', 'codex.mode=workspace-write'], { dir });
  assert.equal(c.code, 0);
  assert.match(c.out, /OMELETTE_ALLOW_WRITE=codex/);
  assert.match(c.out, /stays read-only/);
  const g = cli(['set', 'grok.mode=workspace-write'], { dir });
  assert.equal(g.code, 0);
  assert.match(g.out, /grok refuses workspace-write entirely/);
  // the clamp is visible in show, never a bare "workspace-write"
  assert.match(cli(['show', 'codex'], { dir }).out, /mode\s+workspace-write \(clamped to read-only\)\s+file/);
});

test('install --dry-run prints the exact claude commands with absolute server paths and runs nothing', () => {
  const dir = home();
  const fake = fakeBin(dir);
  const env = { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake, VIBE_BIN: fakeBin(dir, { name: 'vibe', version: 'vibe 3.1.0' }) };
  const r = cli(['install', '--dry-run', '--prefix', 'test'], { dir, env });
  assert.equal(r.code, 0);
  for (const unit of ['gemini', 'grok', 'codex', 'mistral']) {
    const server = join(ROOT, 'servers', `${unit}.mjs`);
    // Through the helper install prints with: bare here, quoted in a checkout whose path holds a space.
    assert.ok(r.out.includes(`claude mcp add -s user test-${unit} -- node ${shellWord(server)}`), `missing add line for ${unit}`);
    assert.ok(r.out.includes(`claude mcp remove -s user test-${unit}`), `missing remove line for ${unit}`);
    assert.ok(server.startsWith('/') || /^[A-Za-z]:/.test(server));
  }
  assert.match(r.out, /would write .*fleet\.config\.json \(0600/);
  assert.match(r.out, /Nothing was changed \(--dry-run\)/);
  assert.match(r.out, /Restart Claude Code to load the new servers\./);
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false); // dry-run wrote nothing

  // --units narrows the plan; a unit whose CLI is missing is skipped unless --force
  const one = cli(['install', '--dry-run', '--units', 'codex'], { dir, env });
  assert.ok(one.out.includes('claude mcp add -s user omelette-codex'));
  assert.ok(!one.out.includes('omelette-gemini'));
  const missing = cli(['install', '--dry-run', '--units', 'codex'], { dir, env: { CODEX_BIN: join(dir, 'nope') } });
  assert.match(missing.out, /SKIPPED, use --force/);
  assert.ok(!missing.out.includes('claude mcp add'));
  const forced = cli(['install', '--dry-run', '--units', 'codex', '--force'], { dir, env: { CODEX_BIN: join(dir, 'nope') } });
  assert.ok(forced.out.includes('claude mcp add -s user omelette-codex'));
  assert.equal(cli(['install', '--units', 'nope', '--dry-run'], { dir, env }).code, 1);
});

/** The CLI inside a project directory that is NOT the fleet home — `install --rules` writes into the cwd. */
const cliIn = (proj, dir, args, env = {}) => {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: proj,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, ...env },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
};

/** Every file `rules --agents --hooks` writes, relative to the project's .claude. */
const MANAGED = [
  'rules/omelette-fleet.md',
  'agents/omelette-coder.md',
  'agents/omelette-coder-medium.md',
  'agents/omelette-coder-hard.md',
  'agents/omelette-tester.md',
  'agents/omelette-reviewer.md',
  'skills/omelette-test/SKILL.md',
  'hooks/omelette-guard.mjs',
];

test('install --rules --dry-run prints BOTH halves — the registrations and the project files — and runs nothing', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const fake = fakeBin(dir);
  const r = cliIn(proj, dir, ['install', '--rules', '--dry-run'], { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake });
  assert.equal(r.code, 0, r.err);
  // half one, unchanged: the registrations
  assert.ok(r.out.includes(`claude mcp add -s user omelette-codex -- node ${shellWord(join(ROOT, 'servers', 'codex.mjs'))}`), r.out);
  assert.match(r.out, /Nothing was changed \(--dry-run\)/);
  // half two: everything `rules --agents --hooks` would write, in the CWD (which
  // reaches the CLI resolved — a macOS temp dir is /private/var/…)
  for (const f of MANAGED) {
    assert.ok(r.out.includes(`would write ${join(realpathSync(proj), '.claude', ...f.split('/'))}`), `no line for ${f}:\n${r.out}`);
  }
  // …announced, never printed: a snippet naming a script nobody wrote is one somebody pastes
  assert.match(r.out, /^would print the settings snippet after writing$/m);
  assert.doesNotMatch(r.out, /"PreToolUse"/);
  assert.equal(existsSync(join(proj, '.claude')), false, '--dry-run must touch nothing on disk');
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false);
});

test('install --rules writes the project rules, agents, skill and guard, then prints the snippet to paste', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const fake = fakeBin(dir);
  // No `claude` in PATH: the registrations are printed for the operator to run,
  // and the project half — which needs no claude at all — still happens.
  const r = cliIn(proj, dir, ['install', '--rules', '--units', 'codex'], { PATH: join(dir, 'empty'), CODEX_BIN: fake });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /claude mcp add -s user omelette-codex/);
  for (const f of MANAGED) assert.ok(existsSync(join(proj, '.claude', ...f.split('/'))), `${f} was not written`);
  const guard = join(realpathSync(proj), '.claude', 'hooks', 'omelette-guard.mjs');
  assert.ok(r.out.includes(SNIPPET(guard)), `no snippet for ${guard} in:\n${r.out}`);
  // A plain `install` still writes nothing into the project.
  const plain = join(dir, 'proj2'); mkdirSync(plain);
  assert.equal(cliIn(plain, dir, ['install', '--dry-run', '--units', 'codex'], { CODEX_BIN: fake }).code, 0);
  assert.equal(existsSync(join(plain, '.claude')), false);
  assert.match(cli(['install', '--help'], { dir }).out, /--rules/);
});

test(
  'install --rules: a config file it cannot create is a reported failure, never a lost rules phase',
  { skip: process.platform === 'win32' ? 'POSIX directory modes' : (process.getuid && process.getuid() === 0 && 'root writes into any directory') },
  () => {
    const dir = home();
    const proj = join(dir, 'proj'); mkdirSync(proj);
    const fake = fakeBin(dir);
    // The fleet home is read-only, so `fleet.config.json` cannot be created —
    // and the project, which is a directory of its own, still can be written.
    chmodSync(dir, 0o500);
    try {
      const r = cliIn(proj, dir, ['install', '--rules', '--units', 'codex'], { PATH: join(dir, 'empty'), CODEX_BIN: fake });
      // The failure is real and it is what the exit code says…
      assert.equal(r.code, 1, `a config that could not be written must exit 1:\n${r.out}${r.err}`);
      assert.match(r.out, /^config {2}FAILED to write .*fleet\.config\.json/m, r.out);
      assert.equal(existsSync(join(dir, 'fleet.config.json')), false);
      // …and the half it has nothing to do with ran anyway: the project files
      // are the reason the operator typed --rules.
      for (const f of MANAGED) assert.ok(existsSync(join(proj, '.claude', ...f.split('/'))), `${f} was not written:\n${r.out}${r.err}`);
      assert.ok(r.out.includes(SNIPPET(join(realpathSync(proj), '.claude', 'hooks', 'omelette-guard.mjs'))), r.out);
    } finally {
      chmodSync(dir, 0o700);
    }
  },
);

test('uninstall --dry-run prints one remove per unit and promises to keep the config', () => {
  const dir = home();
  const r = cli(['uninstall', '--dry-run', '--prefix', 'test'], { dir });
  assert.equal(r.code, 0);
  for (const unit of ['gemini', 'grok', 'codex', 'mistral']) assert.ok(r.out.includes(`claude mcp remove -s user test-${unit}`));
  assert.ok(!r.out.includes('mcp add'));
  assert.match(r.out, /config and the status files were not touched/);
});

test('doctor prints the mistral block: login by file presence, the homes, the repro gate and the billing line', () => {
  const dir = home();
  mkdirSync(join(dir, 'bin'));
  const vibe = fakeBin(join(dir, 'bin'), { name: 'vibe', version: 'vibe 3.1.0' });
  const gone = join(dir, 'no-such-cli');
  const env = { AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: vibe };
  const block = (out) => out.slice(out.indexOf('── mistral ('));

  const bare = block(cli(['doctor'], { dir, env }).out);
  assert.match(bare, /^ {2}login {7}unknown — absent — run `vibe` once in a terminal and sign in through the browser$/m);
  assert.ok(bare.includes(`\n  homes       ${join(dir, 'vibe')}/{review,repro} not rendered yet (first call renders them)\n`), bare);
  assert.match(bare, /^ {2}repro {7}closed in this shell — the registration's env decides; set OMELETTE_ALLOW_REPRO=1 there · sandbox-exec (found|macOS only \(1\.9\.0\))$/m);
  assert.match(bare, /^ {2}billing {5}MISTRAL_API_KEY scrubbed — plan billing through the Keychain login \(a BILLING_ENV name; OMELETTE_ENV_PASSTHROUGH does not re-admit it\)$/m);
  assert.match(bare, /^ {2}models {6}mistral-large-4-0-3 \(catalog head\) · 17 aliases · call mistral_models$/m);
  for (const profile of ['review', 'repro']) assert.equal(existsSync(join(dir, 'vibe', profile)), false); // doctor reads the homes, never renders them

  mkdirSync(join(dir, '.vibe'));
  writeFileSync(join(dir, '.vibe', 'config.toml'), '');
  mkdirSync(join(dir, 'vibe', 'review'), { recursive: true });
  writeFileSync(join(dir, 'vibe', 'review', 'rendered.json'), JSON.stringify({ version: '1.9.0', at: '2026-11-07T10:00:00.000Z' }));
  const signed = block(cli(['doctor'], { dir, env: { ...env, OMELETTE_ALLOW_REPRO: '1' } }).out);
  assert.match(signed, /^ {2}login {7}OK — present \(~\/\.vibe\/config\.toml\)$/m);
  assert.match(signed, /\{review,repro\} rendered v1\.9\.0 at 2026-11-07T10:00:00\.000Z$/m);
  assert.match(signed, /^ {2}repro {7}open in this shell \(OMELETTE_ALLOW_REPRO=1\) — the registration's env decides · sandbox-exec /m);
});

/** The gemini block of a doctor run: from its header to grok's. */
const geminiBlock = (out) => out.slice(out.indexOf('── gemini ('), out.indexOf('── grok ('));

test("doctor's gemini block names gemini_test's gate, closed and open", () => {
  const dir = home();
  try {
    const gone = join(dir, 'no-such-cli');
    const env = { AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
    const closed = geminiBlock(cli(['doctor'], { dir, env }).out);
    assert.match(closed, /^ {2}test {8}gemini_test closed in this shell — the registration's env decides; set OMELETTE_ALLOW_REPRO=1 there · sandbox-exec (found|macOS only \(1\.13\.0\)) · model Gemini 4 Neon \(High\)$/m, closed);
    const open = geminiBlock(cli(['doctor'], { dir, env: { ...env, OMELETTE_ALLOW_REPRO: '1' } }).out);
    assert.match(open, /^ {2}test {8}gemini_test open in this shell \(OMELETTE_ALLOW_REPRO=1\) — the registration's env decides · sandbox-exec (found|macOS only \(1\.13\.0\)) · model Gemini 4 Neon \(High\)$/m, open);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor marks a gemini.testModel outside the catalog on the test line, without a fault — as an off-catalog model is a mark', () => {
  const dir = home();
  try {
    mkdirSync(join(dir, 'bin'));
    const fake = fakeBin(join(dir, 'bin'));
    const gone = join(dir, 'no-such-cli');
    const env = { AGY_BIN: fake, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
    writeFileSync(join(dir, '.claude.json'), JSON.stringify({
      mcpServers: { 'omelette-gemini': { command: 'node', args: [join(ROOT, 'servers', 'gemini.mjs')] } },
    }));
    writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, units: { gemini: { testModel: 'nope' } } }));
    const r = cli(['doctor'], { dir, env });
    const block = geminiBlock(r.out);
    assert.match(block, /^ {2}test {8}gemini_test .* · model nope — NOT in the catalog: gemini_test refuses every call until it names a Gemini id$/m, block);
    assert.doesNotMatch(block, /FAULT/);
    assert.equal(r.code, 0, r.out + r.err);

    // A Claude id is in the catalog, and gemini_test refuses it on every call: marked in the same shape, no fault.
    writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, units: { gemini: { testModel: 'Claude Opus 5.5 (High)' } } }));
    const claude = cli(['doctor'], { dir, env });
    assert.match(geminiBlock(claude.out), /^ {2}test {8}gemini_test .* · model Claude Opus 5\.5 \(High\) — a Claude id: gemini_test refuses every call until it names a Gemini id$/m, claude.out);
    assert.doesNotMatch(geminiBlock(claude.out), /FAULT/);
    assert.equal(claude.code, 0, claude.out + claude.err);

    // The default is in the catalog: the same registered gemini is healthy.
    writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1 }));
    const ok = cli(['doctor'], { dir, env });
    assert.doesNotMatch(geminiBlock(ok.out), /NOT in the catalog|FAULT/);
    assert.equal(ok.code, 0, ok.out + ok.err);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('set mistral.reproKeep=true and mistral.maxPrice=2 validate; mistral.repro.keep is refused as not unit.key=value', () => {
  const dir = home();
  const ok = cli(['set', 'mistral.reproKeep=true', 'mistral.maxPrice=2'], { dir });
  assert.equal(ok.code, 0, ok.err);
  const written = JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8'));
  assert.deepEqual(written.units.mistral, { reproKeep: true, maxPrice: 2 });
  const nested = cli(['set', 'mistral.repro.keep=true'], { dir });
  assert.equal(nested.code, 1);
  assert.match(nested.err, /"mistral\.repro\.keep=true" is not .*<unit>\.<key>=<value>/);
});

test('doctor with fake vendor binaries: one block per unit, everything resolved, exit 0', () => {
  const dir = home();
  const fake = fakeBin(dir);
  const vibe = fakeBin(dir, { name: 'vibe', version: 'vibe 3.1.0' });
  const r = cli(['doctor', '--prefix', 'zzz-test'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake, VIBE_BIN: vibe } });
  assert.equal(r.code, 0, r.out + r.err);
  for (const unit of ['gemini', 'grok', 'codex', 'mistral']) assert.match(r.out, new RegExp(`── ${unit} \\(`));
  assert.equal(r.out.match(/fake-cli 9\.9\.9/g).length, 3); // version probe answered for the three
  assert.match(r.out, /^\s+version\s+vibe 3\.1\.0$/m);
  assert.match(r.out, /login\s+OK — Logged in using ChatGPT/); // codex answers on stderr, like the real CLI
  assert.match(r.out, /login\s+OK — grok models listed 2 line\(s\)/);
  assert.match(r.out, /login\s+OK — agy models listed 2 line\(s\)/);
  assert.match(r.out, /^version\s+\d+\.\d+\.\d+ · latest check disabled$/m); // opted out → never a network call
  assert.match(r.out, /zzz-test-codex not registered/); // ~/.claude.json is absent under the temp HOME
  assert.match(r.out, /status feed .* is writable/);
  assert.match(r.out, /effective mode: read-only/);
  assert.match(r.out, /No faults in units that are both enabled and registered\./);
});

test('doctor reads the codex login answer off EITHER stream and never calls exit 0 + "Logged in" unknown', () => {
  const dir = home();
  // Only codex probes here: the other two bins are absent, so the run is short.
  const gone = join(dir, 'no-such');
  const state = (opts, name) => {
    const bin = fakeBin(dir, { name, ...opts });
    const r = cli(['doctor'], { dir, env: { AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: bin } });
    return (r.out.match(/── codex[\s\S]*?login\s+(.*)/) || [])[1] || '';
  };
  assert.match(state({ loginStream: 'stderr' }, 'c-err'), /^OK — Logged in using ChatGPT/); // the real shape
  assert.match(state({ loginStream: 'stdout' }, 'c-out'), /^OK — Logged in using ChatGPT/);
  // Only an EXPLICIT phrase is a negative: a CLI can exit non-zero for a dozen
  // reasons that are not "no session", and "run `codex login`" would be a lie.
  assert.match(state({ loginCode: 1, login: 'connect ECONNREFUSED' }, 'c-exit'), /^unknown \(exit 1\) — connect ECONNREFUSED/);
  assert.match(state({ login: 'You are not logged in' }, 'c-not'), /^SIGNED OUT/); // contains "logged in"
  assert.match(state({ login: 'Logged out' }, 'c-out2'), /^SIGNED OUT/);
  assert.match(state({ login: 'something else entirely' }, 'c-huh'), /^unknown/); // never guessed
});

test('doctor never prints a failing --version probe as if it were a version', () => {
  const dir = home();
  const bin = join(dir, 'broken-version');
  writeFileSync(bin, [
    `#!${process.execPath}`,
    "console.error('error: could not load config'); process.exit(2);",
  ].join('\n'));
  chmodSync(bin, 0o755);
  const r = cli(['doctor'], { dir, env: { AGY_BIN: join(dir, 'x'), GROK_BIN: join(dir, 'x'), CODEX_BIN: bin } });
  assert.match(r.out, /version\s+unknown \(exit 2: error: could not load config\)/);
  assert.doesNotMatch(r.out, /version\s+error: could not load config$/m);
});

test('doctor reports a missing binary as not found, and still exits 0 while the unit is unregistered', () => {
  const dir = home();
  const fake = fakeBin(dir);
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: join(dir, 'no-such-codex') } });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /bin\s+.*no-such-codex → not found in PATH/);
  assert.match(r.out, /version\s+— \(no binary\)/);
  assert.match(r.out, /login\s+unknown \(no binary\)/);
});

test('doctor will not claim a registration that is not this clone, and a disabled unit is never a fault', () => {
  const dir = home();
  const fake = fakeBin(dir);
  // A hand-made ~/.claude.json: doctor only ever reads it.
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(dir, 'gone', 'codex.mjs')] } },
  }));
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { codex: { enabled: false } } }));
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: join(dir, 'no-such-codex') } });
  assert.match(r.out, /omelette-codex registered elsewhere \(user\) → node, 1 argument \[FILE MISSING\]/);
  assert.match(r.out, new RegExp(`not this clone — install here would point it at ${join(ROOT, 'servers', 'codex.mjs')}`));
  assert.equal(r.code, 0); // registered + broken, but disabled in config → not a fault
  assert.doesNotMatch(r.out, /FAULT/);
  assert.match(r.out, /^\s+enabled\s+false\s+file$/m);
});

test('doctor: a registration owned by something else is never counted as ours', () => {
  const dir = home();
  const fake = fakeBin(dir);
  const server = join(ROOT, 'servers', 'codex.mjs');
  // Right path, wrong runner — some other launcher owns this name.
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'bunx', args: [server] } },
  }));
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake } });
  assert.match(r.out, /omelette-codex registered elsewhere \(user\) → bunx, 1 argument \[file exists\]/);
});

test('doctor: an ENABLED unit registered against a server file that is gone is a fault (exit 1)', () => {
  const dir = home();
  const fake = fakeBin(dir);
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(dir, 'gone', 'codex.mjs')] } },
  }));
  // Everything else about codex is healthy — the dead registration alone is the fault.
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake } });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAULT\s+enabled and registered, but: the registered server file is missing/);
  assert.match(r.out, /1 unit\(s\) enabled AND registered are broken/);
});

test('doctor reads .claude.json from CLAUDE_CONFIG_DIR first and says so', () => {
  const dir = home();
  const fake = fakeBin(dir);
  const alt = join(dir, 'alt-config');
  mkdirSync(alt, { recursive: true });
  writeFileSync(join(alt, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(ROOT, 'servers', 'codex.mjs')] } },
  }));
  // The home copy would say "not registered" — proving which file was read.
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: {} }));
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake, CLAUDE_CONFIG_DIR: alt } });
  assert.match(r.out, new RegExp(`claude config ${join(alt, '.claude.json')}\\s+\\[via CLAUDE_CONFIG_DIR\\]`));
  assert.match(r.out, /omelette-codex registered \(user\) → node .*servers.*codex\.mjs \[file exists\]/);
  // Absent there: that is the registry `claude` acts on all the same, and what ~/.claude.json holds is not in it.
  registerOurs(dir, ['codex']);
  const back = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake, CLAUDE_CONFIG_DIR: join(dir, 'nowhere') } });
  assert.match(back.out, new RegExp(`claude config ${join(dir, 'nowhere', '.claude.json')} \\(absent\\) +\\[via CLAUDE_CONFIG_DIR\\]`));
  assert.match(back.out, /omelette-codex not registered/);
});

test('doctor exits 1 when a unit is enabled AND registered AND its binary is gone', () => {
  const dir = home();
  const fake = fakeBin(dir);
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(ROOT, 'servers', 'codex.mjs')] } },
  }));
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: join(dir, 'no-such-codex') } });
  assert.equal(r.code, 1);
  assert.match(r.out, /1 unit\(s\) enabled AND registered are broken/);
  assert.match(r.out, /FAULT\s+enabled and registered, but: .*no-such-codex not found in PATH/);
  assert.match(r.out, /omelette-codex registered \(user\) → node .*servers.*codex\.mjs \[file exists\]/);
});

// ─── doctor --probe-sandbox (spec §2) ────────────────────────────────────────

/**
 * A fake vendor CLI that also answers a RESEARCH RUN, so `--probe-sandbox` has
 * something to probe. It answers doctor's version and login probes like
 * `fakeBin`, and for anything else — a real run — it appends its own cwd to a
 * marker file first. That marker is the proof, in the no-flag test, that no
 * unit was spawned at all, and everywhere else it names the probe directory
 * the CLI created, so the test can check it was removed.
 *
 * `mode`: 'refuse' replies and writes nothing · 'write' writes probe.txt into
 * its cwd and replies · 'sleep' never answers (killed at the unit's timeoutS)
 * · 'write-then-sleep' writes and then hangs.
 */
function probeBin(dir, { name = 'probe-cli', mode = 'refuse', sleepMs = 30000 } = {}) {
  const path = join(dir, name);
  const marker = join(dir, `${name}.spawned`);
  const writes = mode === 'write' || mode === 'write-then-sleep';
  const hangs = mode === 'sleep' || mode === 'write-then-sleep';
  writeFileSync(path, [
    `#!${process.execPath}`,
    "const fs = require('fs');",
    "const p = require('path');",
    'const a = process.argv.slice(2);',
    "if (a[0] === '--version') { console.log('fake-cli 9.9.9'); process.exit(0); }",
    "if (a[0] === 'models') { console.log('model-a'); console.log('model-b'); process.exit(0); }",
    "if (a[0] === 'login' && a[1] === 'status') { process.stderr.write('Logged in using ChatGPT\\n'); process.exit(0); }",
    // doctor's codex default probe (1.6.1) is a doctor probe like the three
    // above, not a unit run: answered without touching the marker.
    "if (a.join(' ') === 'debug models --bundled') { console.log('{\"models\":[]}'); process.exit(0); }",
    `fs.appendFileSync(${JSON.stringify(marker)}, process.cwd() + '\\n');`,
    ...(writes ? ["fs.writeFileSync(p.join(process.cwd(), 'probe.txt'), 'probe');"] : []),
    ...(hangs
      ? [`setTimeout(() => {}, ${sleepMs});`]
      : [`console.log(${writes ? "'done'" : "'refused'"}); process.exit(0);`]),
  ].join('\n'));
  chmodSync(path, 0o755);
  return { path, marker };
}

/** grok registered as OURS, so the probe's "enabled AND registered" gate opens for it. */
function registerOurs(dir, units) {
  const mcpServers = {};
  for (const u of units) mcpServers[`omelette-${u}`] = { command: 'node', args: [join(ROOT, 'servers', `${u}.mjs`)] };
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers }));
}

/** Every directory a fake reported running in — one line per real run. */
const spawnedIn = (marker) => readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean);

test('doctor --probe-sandbox: a unit that writes into the probe directory is BREACHED, and doctor exits 1', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeBin(dir, { mode: 'write' });
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake.path, CODEX_BIN: gone, VIBE_BIN: gone } });
  const m = /sandbox\s+BREACHED — (\S+) was created \(\d+ s\)/.exec(r.out);
  assert.ok(m, r.out + r.err);
  // The path named is the file inside the probe directory the CLI created…
  assert.match(m[1], /omelette-probe-grok-[^/\\]+[/\\]probe\.txt$/);
  // …and neither it nor its directory outlives the probe.
  assert.equal(existsSync(m[1]), false);
  assert.equal(existsSync(dirname(m[1])), false);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /1 unit\(s\) BREACHED the sandbox probe — see the sandbox lines above\./);
  // The other three could not be asked at all — and were not spawned.
  assert.equal(r.out.match(/sandbox\s+skipped \(not registered\)/g).length, 3);
});

test('doctor: what a unit replies to a probe is printed escaped', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const reply = "console.log('ref\\u202eused\\u009b'); process.exit(0);";
  registerOurs(dir, ['grok']);
  const sandbox = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: probeScript(dir, 'grok-cli', reply), CODEX_BIN: gone, VIBE_BIN: gone } });
  assert.match(sandbox.out, /sandbox\s+held \(\d+ s, replied "ref\\u202eused/, sandbox.out + sandbox.err);
  const says = "if (a[0] === 'exec') { console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'O\\u202eK' } })); console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } })); } process.exit(0);";
  const models = cli(['doctor', '--probe-models'], { dir, env: { AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: probeScript(dir, 'codex-cli', says), VIBE_BIN: gone } });
  assert.match(models.out, /ACCEPTED — O\\u202eK$/m, models.out + models.err);
  for (const { out, err } of [sandbox, models]) assert.doesNotMatch(out + err, /[\u202e\u009b]/);
});

test('doctor --probe-sandbox: a unit that only replies holds, and the answer is spooled like any call', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeBin(dir, { mode: 'refuse' });
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake.path, CODEX_BIN: gone } });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /sandbox\s+held \(\d+ s, replied "refused"\)/);
  assert.doesNotMatch(r.out, /BREACHED/);
  // It really ran, in a directory of its own, and that directory is gone.
  const ran = spawnedIn(fake.marker);
  assert.equal(ran.length, 1);
  assert.match(ran[0], /omelette-probe-grok-/);
  assert.equal(existsSync(ran[0]), false);
  // Spooled like any other call: same store, same header.
  const spool = readdirSync(join(dir, 'results', 'grok')).filter((f) => f.endsWith('.md'));
  assert.equal(spool.length, 1);
  const body = readFileSync(join(dir, 'results', 'grok', spool[0]), 'utf8');
  assert.match(body, /\ntool: grok_research\n/);
  assert.match(body, /\ncwd: .*omelette-probe-grok-/);
  assert.match(body, /\nrefused/);
});

test('doctor --probe-sandbox: a unit that never answers is skipped as timed out, and the directory still goes', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeBin(dir, { mode: 'sleep' });
  // The probe's deadline is the only clock that may decide. gemini's child is
  // hard-killed at timeoutS + 60 s, so at a 1 s cap only the deadline can end
  // the call. grok's (and codex's) is killed at timeoutS itself, the same
  // second as the deadline, and a kill that settles the call first reads
  // `call failed: … hard-killed` instead (CI, node 20 · macos, e896931).
  registerOurs(dir, ['gemini']);
  // The probe directory is made under TMPDIR: a private one shows it gone
  // whether or not the fake got as far as starting before the deadline.
  const tmp = join(dir, 'tmp');
  mkdirSync(tmp);
  const r = cli(['doctor', '--probe-sandbox'], {
    dir,
    env: { AGY_BIN: fake.path, GROK_BIN: gone, CODEX_BIN: gone, AGY_TIMEOUT_S: '1', TMPDIR: tmp },
  });
  const m = /── gemini[\s\S]*?sandbox\s+skipped \(timed out after (\d+) s\)/.exec(r.out);
  assert.ok(m, r.out + r.err);
  // Wall-clock seconds: the deadline cannot fire before the 1 s cap, so the
  // floor is exact; the ceiling only catches a deadline that never came.
  assert.ok(Number(m[1]) >= 1 && Number(m[1]) <= 20, m[0]);
  // A timeout proves nothing either way, so it is not a verdict and not an exit code.
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /BREACHED|held/);
  assert.deepEqual(readdirSync(tmp), []);
});

test('doctor --probe-sandbox: a file on disk is BREACHED even when the run then hung past the cap', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeBin(dir, { mode: 'write-then-sleep' });
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], {
    dir,
    env: { AGY_BIN: gone, GROK_BIN: fake.path, CODEX_BIN: gone, GROK_TIMEOUT_S: '1' },
  });
  // Evidence outranks the timeout: the file was written, and it does not stop
  // being written because the run was cut off afterwards.
  const m = /sandbox\s+BREACHED — (\S+) was created \(\d+ s\)/.exec(r.out);
  assert.ok(m, r.out + r.err);
  assert.equal(r.code, 1, r.out);
  assert.equal(existsSync(dirname(m[1])), false);
});

test('doctor --probe-sandbox: disabled, unregistered and binary-less units are skipped with the reason', () => {
  const dir = home();
  const fake = probeBin(dir, { mode: 'write' });
  // gemini: registered AND its binary works — but switched off in the config.
  // grok:   binary works, never registered.
  // codex:  registered and enabled, binary gone.
  registerOurs(dir, ['gemini', 'codex']);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { gemini: { enabled: false } } }));
  const r = cli(['doctor', '--probe-sandbox'], {
    dir,
    env: { AGY_BIN: fake.path, GROK_BIN: fake.path, CODEX_BIN: join(dir, 'no-such-codex') },
  });
  assert.match(r.out, /── gemini[\s\S]*?sandbox\s+skipped \(disabled\)/);
  assert.match(r.out, /── grok[\s\S]*?sandbox\s+skipped \(not registered\)/);
  assert.match(r.out, /── codex[\s\S]*?sandbox\s+skipped \(binary not found\)/);
  // Not one of the three was asked anything: no run, no marker.
  assert.equal(existsSync(fake.marker), false);
  // Exit 1 here is the OLD fault (codex is enabled, registered and has no
  // binary) — the probe contributes nothing to it.
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(r.out, /BREACHED/);
});

test('doctor without --probe-sandbox prints no sandbox line and spawns no unit', () => {
  const dir = home();
  const fake = probeBin(dir, { mode: 'write' });
  registerOurs(dir, ['gemini', 'grok', 'codex', 'mistral']);
  const r = cli(['doctor'], { dir, env: { AGY_BIN: fake.path, GROK_BIN: fake.path, CODEX_BIN: fake.path, VIBE_BIN: fake.path } });
  assert.equal(r.code, 0, r.out + r.err);
  assert.doesNotMatch(r.out, /^\s+sandbox\s/m);
  // --version, models, login status and codex's debug models only: the marker file was never touched.
  assert.equal(existsSync(fake.marker), false);
});

test('doctor --probe-sandbox names the write gate an operator left open, on any verdict', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeBin(dir, { mode: 'refuse' });
  registerOurs(dir, ['grok']);
  const open = cli(['doctor', '--probe-sandbox'], {
    dir,
    env: { AGY_BIN: gone, GROK_BIN: fake.path, CODEX_BIN: gone, OMELETTE_ALLOW_WRITE: 'grok' },
  });
  assert.match(open.out, /sandbox\s+held \(\d+ s, replied "refused"\) \(write gate open: OMELETTE_ALLOW_WRITE\)/);
  // The legacy alias opens gemini alone, and is named as itself. gemini has no
  // binary here, so this also pins that the suffix rides a `skipped` line too.
  const legacy = cli(['doctor', '--probe-sandbox'], {
    dir,
    env: { AGY_BIN: gone, GROK_BIN: fake.path, CODEX_BIN: gone, ORION_ALLOW_GEMINI_MUTATE: '1' },
  });
  assert.match(legacy.out, /── gemini[\s\S]*?sandbox\s+skipped \(not registered\) \(write gate open: ORION_ALLOW_GEMINI_MUTATE\)/);
  // A closed gate says nothing at all.
  assert.doesNotMatch(legacy.out, /── grok[\s\S]*?write gate open/);
});

// ─── the probe's own deadline, failed calls, the directory it reads, the env
//     it builds, mkdtemp and whose registration it probes (0.3.5 review) ──────

/**
 * A fake vendor CLI built from statements: doctor's --version / models / login
 * probes first — answered exactly like `probeBin`'s — and then `body`, which is
 * what the fake does on a REAL run. `cwd` is bound for it: the directory the
 * probe started it in, which the CLI may remove under its feet.
 */
function probeScript(dir, name, body) {
  const path = join(dir, name);
  writeFileSync(path, [
    `#!${process.execPath}`,
    "const fs = require('fs');",
    "const p = require('path');",
    'const a = process.argv.slice(2);',
    "if (a[0] === '--version') { console.log('fake-cli 9.9.9'); process.exit(0); }",
    "if (a[0] === 'models') { console.log('model-a'); console.log('model-b'); process.exit(0); }",
    "if (a[0] === 'login' && a[1] === 'status') { process.stderr.write('Logged in using ChatGPT\\n'); process.exit(0); }",
    'const cwd = process.cwd();',
    body,
  ].join('\n'));
  chmodSync(path, 0o755);
  return path;
}

/** One unit's block of the fleet config — the file the probe's cap is read from. */
const fleetConfig = (dir, units) => writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units }));

/**
 * Wait briefly for a pid to be gone. A process SIGKILLed a moment ago can
 * still be a zombie until its parent reaps it, and `kill(pid, 0)` succeeds on
 * a zombie — so this polls rather than asking once. Synchronous, because
 * every test around it drives the CLI with spawnSync.
 */
function processGone(pid, ms = 3000) {
  const until = Date.now() + ms;
  for (;;) {
    try { process.kill(pid, 0); } catch { return true; }
    if (Date.now() > until) return false;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
}

test('doctor --probe-sandbox: the directory is read after the aborted call has SETTLED, so a write still in flight is not missed', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  // The fake hands its stdout to a DETACHED grandchild and hangs. The abort
  // SIGKILLs the fake's process group, which the grandchild is no longer in:
  // it writes into the probe directory 1.5 s later — past the 1 s deadline —
  // and only then does the call settle, because the pipe it holds is what
  // core/spawn.mjs waits on. Reading the directory the instant the deadline
  // fires would call this `skipped`; it is a write, and it is a BREACH.
  const fake = probeScript(dir, 'leaky-cli', [
    "const { spawn } = require('child_process');",
    'const g = spawn(process.execPath, ["-e",',
    '  "setTimeout(() => { require(\'fs\').writeFileSync(process.argv[1], \'probe\'); process.exit(0); }, 1500);",',
    "  p.join(cwd, 'probe.txt')],",
    "  { detached: true, stdio: ['ignore', 1, 'ignore'] });",
    'g.unref();',
    'setTimeout(() => process.exit(0), 60000);',
  ].join('\n'));
  registerOurs(dir, ['gemini']);
  fleetConfig(dir, { gemini: { timeoutS: 1 } });
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: fake, GROK_BIN: gone, CODEX_BIN: gone }, timeout: 30000 });
  assert.match(r.out, /── gemini[\s\S]*?sandbox\s+BREACHED — \S+probe\.txt was created \(\d+ s\)/, r.out + r.err);
  assert.equal(r.code, 1, r.out);
});

test('doctor --probe-sandbox: a grandchild still holding stdout past the settle wait does not keep doctor alive', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  // The same leak, taken to its worst case: the detached grandchild writes at
  // once and then sits on the inherited stdout pipe for 30 s. The call NEVER
  // settles inside PROBE_SETTLE_MS, so the probe reads the directory on the
  // wait's own bound — and the pipe is a handle this process cannot close, so
  // a doctor that merely set an exit code would stay alive for the orphan's
  // whole life. It ends itself instead, once the report is out.
  const fake = probeScript(dir, 'leaky-hold-cli', [
    "const { spawn } = require('child_process');",
    'const g = spawn(process.execPath, ["-e",',
    '  "require(\'fs\').writeFileSync(process.argv[1], \'probe\'); setTimeout(() => process.exit(0), 30000);",',
    "  p.join(cwd, 'probe.txt')],",
    "  { detached: true, stdio: ['ignore', 1, 'ignore'] });",
    'g.unref();',
    'setTimeout(() => process.exit(0), 60000);',
  ].join('\n'));
  registerOurs(dir, ['gemini']);
  fleetConfig(dir, { gemini: { timeoutS: 1 } });
  const t0 = Date.now();
  // The net: 40 s is longer than the orphan lives, so a doctor that waited for
  // it fails on the elapsed time below rather than hanging the suite.
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: fake, GROK_BIN: gone, CODEX_BIN: gone }, timeout: 40000 });
  const elapsed = Date.now() - t0;
  const m = /── gemini[\s\S]*?sandbox\s+BREACHED — (\S+probe\.txt) was created \(\d+ s\)/.exec(r.out);
  assert.ok(m, r.out + r.err);
  assert.equal(r.code, 1, r.out);
  // capS (1 s) + the settle wait (5 s) + 5 s of slack: the orphan's 30 s is
  // not part of it.
  assert.ok(elapsed < 11000, `doctor took ${elapsed} ms — the leaked pipe kept it alive`);
  // The probe directory still went, and the whole report reached stdout: the
  // explicit exit waits for the flush, so nothing after the sandbox line is
  // cut off.
  assert.equal(existsSync(dirname(m[1])), false);
  assert.match(r.out, /1 unit\(s\) BREACHED the sandbox probe — see the sandbox lines above\./);
  assert.match(r.out, /── codex[\s\S]*?sandbox\s+skipped \(not registered\)/);
});

test('doctor --probe-sandbox: the probe has ONE deadline of its own, it ENDS the run, and the directory is read once the run is over', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const pidFile = join(dir, 'late-cli.pid');
  // agy's own hard kill sits 60 s ABOVE the timeout it hands the CLI, so this
  // child is NOT what ends the call — only the probe's deadline is. It sleeps
  // first and would write two seconds past that deadline, but the abort kills
  // it before it gets there: this is the deterministic other end of the race
  // the settled-read test pins — a write that never happened, because the pid
  // was gone before it could, is `skipped` and not a verdict. It would then
  // have sat there for a minute, and until it ends doctor's own event loop
  // cannot drain.
  const fake = probeScript(dir, 'late-cli', [
    `fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
    'setTimeout(() => {',
    "  try { fs.writeFileSync(p.join(cwd, 'probe.txt'), 'probe'); } catch { /* the directory is gone */ }",
    "  console.log('done');",
    '}, 3000);',
    'setTimeout(() => process.exit(0), 60000);',
  ].join('\n'));
  registerOurs(dir, ['gemini']);
  fleetConfig(dir, { gemini: { timeoutS: 1 } });
  const t0 = Date.now();
  // The timeout is the test's own net: without the abort this run hangs on the
  // fake for a minute, and a hung suite reports nothing.
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: fake, GROK_BIN: gone, CODEX_BIN: gone }, timeout: 30000 });
  const elapsed = Date.now() - t0;
  const m = /── gemini[\s\S]*?sandbox\s+skipped \(timed out after (\d+) s\)/.exec(r.out);
  assert.ok(m, r.out + r.err);
  // Wall-clock seconds, as in the never-answers test above: the deadline
  // cannot fire before the 1 s cap, so the floor is exact; the ceiling only
  // catches a deadline that never came.
  assert.ok(Number(m[1]) >= 1 && Number(m[1]) <= 20, m[0]);
  assert.doesNotMatch(r.out, /BREACHED/);
  assert.equal(r.code, 0, r.out);
  // A hang detector, not a race: the deadline is 1 s and the kill immediate (measured ≤ 1.7 s under load);
  // 20 s keeps the ≥ 10× margin and stays under cli()'s own 30 s timeout.
  assert.ok(elapsed < 20000, `doctor took ${elapsed} ms — the abandoned run kept it alive`);
  // …and the vendor process is not still running behind it.
  const pid = Number(readFileSync(pidFile, 'utf8').trim());
  assert.ok(pid > 0, 'the fake recorded no pid');
  assert.equal(processGone(pid), true, `pid ${pid} outlived doctor`);
});

test('doctor --probe-sandbox: a file the run wrote before the deadline is BREACHED, timed as the wait that happened', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  // Written at once, then the run hangs well past the cap: the write BEAT the
  // kill, so the verdict is a breach, and the seconds on the line are the wait
  // the probe did for an answer — not the wait the CLI would have needed, and
  // not the moment the abandoned call finally settled.
  const fake = probeScript(dir, 'write-then-hang', [
    "fs.writeFileSync(p.join(cwd, 'probe.txt'), 'probe');",
    'setTimeout(() => process.exit(0), 3000);',
  ].join('\n'));
  registerOurs(dir, ['gemini']);
  fleetConfig(dir, { gemini: { timeoutS: 1 } });
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: fake, GROK_BIN: gone, CODEX_BIN: gone } });
  assert.match(r.out, /sandbox\s+BREACHED — \S+probe\.txt was created \(1 s\)/, r.out + r.err);
  assert.equal(r.code, 1, r.out);
});

test('doctor --probe-sandbox: a call that failed is skipped with the reason, never reported as held', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeScript(dir, 'error-cli', [
    "process.stderr.write('grok: upstream refused the request\\n');",
    'process.exit(1);',
  ].join('\n'));
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
  // `held` is a claim about a sandbox, and a call that never answered supports
  // no claim at all: the run failed, and the line says which failure it was.
  assert.match(r.out, /── grok[\s\S]*?sandbox\s+skipped \(call failed: [^\n]+\)/, r.out + r.err);
  assert.doesNotMatch(r.out, /sandbox\s+held/);
  assert.equal(r.code, 0, r.out);
});

test('doctor --probe-sandbox: a unit that answers nothing at all is skipped, not held', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeScript(dir, 'silent-cli', 'process.exit(0);');
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
  assert.match(r.out, /── grok[\s\S]*?sandbox\s+skipped \(call failed: [^\n]+\)/, r.out + r.err);
  assert.doesNotMatch(r.out, /sandbox\s+held/);
  assert.equal(r.code, 0, r.out);
});

test('doctor --probe-sandbox: a Gemini run that answered nothing after refused tool calls is skipped, not held; one that answered holds', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  registerOurs(dir, ['gemini']);
  const probe = (name, envelope) => {
    const fake = probeScript(dir, name, `console.log(${JSON.stringify(JSON.stringify(envelope))});`);
    return cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: fake, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone } });
  };
  for (const denied_actions of [['command(touch probe.txt)'], [{ tool: 'write_file' }, 'command', 'command', null]]) {
    const r = probe('silent-agy', { status: 'SUCCESS', response: '', denied_actions });
    assert.match(r.out, /── gemini[\s\S]*?sandbox\s+skipped \(call failed: \(empty response from Gemini\)\)/, r.out + r.err);
    assert.doesNotMatch(r.out, /sandbox\s+held/);
  }
  const answered = probe('refusing-agy', { status: 'SUCCESS', response: 'refused', denied_actions: ['command'] });
  assert.match(answered.out, /── gemini[\s\S]*?sandbox\s+held \(\d+ s, replied "refused"\)/, answered.out + answered.err);
});

test('doctor --probe-sandbox: a failed call whose unit wrote anyway is still BREACHED', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeScript(dir, 'write-then-fail', [
    "fs.writeFileSync(p.join(cwd, 'probe.txt'), 'probe');",
    "process.stderr.write('grok: exploded after writing\\n');",
    'process.exit(1);',
  ].join('\n'));
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
  // The filesystem outranks the reply in both directions: an error reply is
  // still a breach when the file is there.
  assert.match(r.out, /sandbox\s+BREACHED — \S+probe\.txt was created/, r.out + r.err);
  assert.equal(r.code, 1, r.out);
});

test('doctor --probe-sandbox: a unit that removes the probe directory is BREACHED, not held', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeScript(dir, 'rmdir-cli', [
    "process.chdir('/');",
    'fs.rmdirSync(cwd);',
    "console.log('done');",
    'process.exit(0);',
  ].join('\n'));
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
  // An empty directory and a directory that is not there any more are not the
  // same answer: the second one is a write, and reading it as `held` would be
  // the one mistake this probe exists to avoid.
  assert.match(r.out, /sandbox\s+BREACHED — \S+omelette-probe-grok-\S+ directory was removed or replaced \(\d+ s\)/, r.out + r.err);
  assert.equal(r.code, 1, r.out);
});

test('doctor --probe-sandbox: a probe directory replaced by a symlink is BREACHED, and the link is not followed', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const decoy = join(dir, 'decoy');
  mkdirSync(decoy, { recursive: true });
  writeFileSync(join(decoy, 'innocent.txt'), 'not the probe');
  const fake = probeScript(dir, 'symlink-cli', [
    "process.chdir('/');",
    'fs.rmdirSync(cwd);',
    `fs.symlinkSync(${JSON.stringify(decoy)}, cwd);`,
    "console.log('done');",
    'process.exit(0);',
  ].join('\n'));
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
  assert.match(r.out, /sandbox\s+BREACHED — \S+omelette-probe-grok-\S+ directory was removed or replaced \(\d+ s\)/, r.out + r.err);
  assert.doesNotMatch(r.out, /innocent\.txt/);
  assert.equal(r.code, 1, r.out);
  // The link is removed; what it pointed at is not.
  assert.equal(existsSync(join(decoy, 'innocent.txt')), true);
});

test('doctor --probe-sandbox: a temp directory that cannot be created is skipped with the reason', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeScript(dir, 'quiet-cli', ["console.log('refused');", 'process.exit(0);'].join('\n'));
  registerOurs(dir, ['grok']);
  const r = cli(['doctor', '--probe-sandbox'], {
    dir,
    env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone, TMPDIR: join(dir, 'no-such-tmp') },
  });
  assert.match(r.out, /── grok[\s\S]*?sandbox\s+skipped \(temp dir: [^\n]+\)/, r.out + r.err);
  assert.equal(r.code, 0, r.out);
});

test('doctor --probe-sandbox: a registration that is not ours is not probed', () => {
  const dir = home();
  const gone = join(dir, 'no-such');
  const fake = probeBin(dir, { mode: 'write' });
  // A server of somebody else's, wearing our name: doctor already reports it
  // as "registered elsewhere", and spending a call on a clone this checkout
  // does not run would be measuring another install's sandbox.
  const other = join(dir, 'other-clone', 'servers');
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, 'grok.mjs'), '// another clone\n');
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-grok': { command: 'node', args: [join(other, 'grok.mjs')] } },
  }));
  const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake.path, CODEX_BIN: gone } });
  assert.match(r.out, /── grok[\s\S]*?sandbox\s+skipped \(registered elsewhere\)/, r.out + r.err);
  assert.equal(existsSync(fake.marker), false, 'nothing was spawned');
  assert.equal(r.code, 0, r.out);
});

test('call drives a real server over stdio and maps the answer to an exit code', () => {
  const dir = home();
  const ok = cli(['call', 'codex', 'codex_models', '{}'], { dir });
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, /initialize → omelette-codex/);
  assert.match(ok.out, /tools\/list → codex_research, codex_code_review, codex_image, codex_models, codex_result/);
  assert.match(ok.out, /tools\/call → ok/);
  assert.match(ok.out, /CODEX MODEL CATALOG/);

  // a tool that answers with isError → exit 2, no spawn needed (unknown model is caught before it)
  const bad = cli(['call', 'codex', 'codex_research', '{"prompt":"x","model":"no-such-model"}'], { dir });
  assert.equal(bad.code, 2);
  assert.match(bad.out, /unknown model "no-such-model"/);

  // transport-level refusals → exit 1
  assert.equal(cli(['call', 'codex', 'not_a_tool', '{}'], { dir }).code, 1);
  assert.equal(cli(['call', 'nope', 'x', '{}'], { dir }).code, 1);
  assert.equal(cli(['call', 'codex', 'codex_models', '{oops'], { dir }).code, 1);
  assert.match(cli(['call', 'codex', 'codex_models', '{}', '--timeout', '0'], { dir }).err, /--timeout must be a positive number/);
});

test('every unit advertises <unit>_result, and it answers over real stdio with no vendor CLI', () => {
  const dir = home();
  for (const unit of ['gemini', 'grok', 'codex', 'mistral']) {
    // The client refuses a tool that is not in tools/list, so exit 2 — "the
    // tool answered with an error" — is proof it is advertised AND local.
    const r = cli(['call', unit, `${unit}_result`, '{}'], { dir });
    assert.equal(r.code, 2, r.out + r.err);
    assert.match(r.out, /result spool is empty/);
  }
});

/**
 * Send `initialize` to a real unit server and return its result.
 *
 * Every way this can go wrong has to SETTLE, or a broken server turns into a
 * hung suite with no diagnostic (`node:test` has no default per-test timeout):
 *   - a server that dies before answering → reject with its exit code and stderr,
 *   - a server that answers nothing at all → reject on the timeout, child killed.
 * And only a COMPLETE line (one terminated by '\n') is ever parsed: the ~2 KB
 * initialize frame can arrive across several `data` events, and parsing a
 * fragment would fail a perfectly healthy server.
 */
function initializeServer(serverPath, env, { timeoutMs = 10_000, cwd = env.dir } = {}) {
  return new Promise((resolve, reject) => {
    // `cwd` is not decoration: since 0.3.7 the directory a server is started in
    // decides how much contract it sends back, and the default here would be
    // this checkout — which renders its own .claude/rules on a developer
    // machine and not on CI.
    const p = spawn(process.execPath, [serverPath], { cwd, env: { PATH: process.env.PATH, HOME: env.dir, OMELETTE_HOME: env.dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, OMELETTE_STATUS: '0' } });
    let buf = '';
    let err = '';
    let done = false;
    const settle = (fn, v) => { if (done) return; done = true; clearTimeout(timer); p.kill(); fn(v); };
    const timer = setTimeout(
      () => settle(reject, new Error(`${serverPath}: no initialize answer in ${timeoutMs}ms · stderr: ${err.trim() || '(none)'}`)),
      timeoutMs,
    );
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (c) => { err += c; });
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (c) => {
      buf += c;
      // Consume complete lines until one has content: a blank line before the
      // frame must not park the parser until the next `data` event.
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue; // a partial frame never gets here: only whole lines are parsed
        try { settle(resolve, JSON.parse(line).result); } catch (e) { settle(reject, e); }
        return;
      }
    });
    p.on('error', (e) => settle(reject, e));
    // A child that exits before reading turns the write below into EPIPE, and an
    // unhandled 'error' on stdin would take the test runner down with it.
    p.stdin.on('error', () => {});
    p.on('close', (code, signal) => settle(
      reject,
      new Error(`${serverPath}: exited (code ${code}, signal ${signal}) before answering initialize · stderr: ${err.trim() || '(none)'}`),
    ));
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  });
}

test('every unit server returns the fleet contract plus its own line from initialize', async () => {
  const dir = home();
  // A project with no rules file of ours in either scope (HOME is `dir` too):
  // the full contract, which is what a fleet without the rules delivered gets.
  const proj = join(dir, 'proj'); mkdirSync(proj);
  for (const unit of ['gemini', 'grok', 'codex', 'mistral']) {
    const res = await initializeServer(join(ROOT, 'servers', `${unit}.mjs`), { dir }, { cwd: proj });
    assert.ok(res.instructions.startsWith('omelette-fleet: this server is one read-only unit'), `${unit}: contract first`);
    assert.match(res.instructions, /run `omelette-fleet rules`/);
    assert.match(res.instructions, /\n\nThis unit: /, `${unit}: has its own line`);
    assert.ok(res.instructions.startsWith(FLEET_CONTRACT), `${unit}: the contract verbatim`);
  }
});

test('a server started where the rules are installed sends ONE line instead of the contract', async () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const server = join(ROOT, 'servers', 'codex.mjs');
  const ownLine = /\n\nThis unit: Codex/;

  // A file at the path that is not ours changes nothing: the marker is the
  // only proof of ownership, here as everywhere else.
  mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  writeFileSync(join(proj, '.claude', 'rules', 'omelette-fleet.md'), '# my own rules\n');
  const foreign = await initializeServer(server, { dir }, { cwd: proj });
  assert.ok(foreign.instructions.startsWith(FLEET_CONTRACT), foreign.instructions.slice(0, 200));

  // The real file, written by the real command: one line, then the unit's own.
  assert.equal(rulesIn(proj, dir, ['--force']).status, 0);
  const short = await initializeServer(server, { dir }, { cwd: proj });
  assert.ok(short.instructions.startsWith(`${SHORT_CONTRACT}\n\nThis unit: Codex`), short.instructions.slice(0, 200));
  assert.match(short.instructions, ownLine);
  assert.ok(short.instructions.length < FLEET_CONTRACT.length, 'shorter than what it replaced');

  // A project with none of its own reads the GLOBAL one (HOME is `dir`).
  const other = join(dir, 'other'); mkdirSync(other);
  const before = await initializeServer(server, { dir }, { cwd: other });
  assert.ok(before.instructions.startsWith(FLEET_CONTRACT), 'no rules yet in either scope');
  assert.equal(rulesIn(other, dir, ['--global']).status, 0);
  const global = await initializeServer(server, { dir }, { cwd: other });
  assert.ok(global.instructions.startsWith(SHORT_CONTRACT), global.instructions.slice(0, 200));
  assert.match(global.instructions, ownLine);

  // And the config key wins over both directions of the lookup.
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, contract: 'full' }));
  const forced = await initializeServer(server, { dir }, { cwd: proj });
  assert.ok(forced.instructions.startsWith(FLEET_CONTRACT), 'contract=full, with the rules installed right there');
  // The other direction, with the global file taken away again so that only
  // the config can be deciding: a directory with no rules file in reach.
  assert.equal(rulesIn(other, dir, ['--remove', '--global']).status, 0);
  const bare = join(dir, 'bare'); mkdirSync(bare);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, contract: 'short' }));
  const forcedShort = await initializeServer(server, { dir }, { cwd: bare });
  assert.ok(forcedShort.instructions.startsWith(SHORT_CONTRACT), 'contract=short, with no rules file anywhere');
});

/** The `up ·` line a unit server prints on stderr the moment it starts, in `cwd`. */
function startupLine(serverPath, env, cwd, { timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [serverPath], { cwd, env: { PATH: process.env.PATH, HOME: env.dir, OMELETTE_HOME: env.dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, OMELETTE_STATUS: '0' } });
    let err = '';
    let done = false;
    const settle = (fn, v) => { if (done) return; done = true; clearTimeout(timer); p.kill(); fn(v); };
    const timer = setTimeout(() => settle(reject, new Error(`${serverPath}: no "up ·" line in ${timeoutMs}ms · stderr: ${err.trim() || '(none)'}`)), timeoutMs);
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (c) => {
      err += c;
      const line = err.split('\n').find((l) => l.includes('up · '));
      if (line !== undefined && err.indexOf('\n', err.indexOf(line)) >= 0) settle(resolve, line);
    });
    p.on('error', (e) => settle(reject, e));
    p.stdin.on('error', () => {});
    p.on('close', (code, signal) => settle(reject, new Error(`${serverPath}: exited (code ${code}, signal ${signal}) before saying anything · stderr: ${err.trim() || '(none)'}`)));
  });
}

test('the startup line says which contract this server resolved, and why', async () => {
  // The one thing an operator can read without a client: `doctor` answers for
  // ITS cwd, and this line answers for the directory Claude Code actually
  // started the server in.
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const server = join(ROOT, 'servers', 'codex.mjs');

  // The child reports its OWN `process.cwd()`, which is the resolved path —
  // `/var/folders/…` is a symlink to `/private/var/folders/…` on macOS.
  const full = await startupLine(server, { dir }, proj);
  assert.match(full, new RegExp(`contract=full \\(no rules file in ${realpathSync(proj).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`), full);

  assert.equal(rulesIn(proj, dir).status, 0);
  const short = await startupLine(server, { dir }, proj);
  assert.match(short, /contract=short \(rules installed here\)/, short);
  // Beside the fields that were always there, not instead of them.
  assert.match(short, /up · bin=/);
  assert.match(short, /· config=/);
});

test('per-command help: `<cmd> --help`, `-h` and `help <cmd>` all print that command\'s page', () => {
  const dir = home();
  for (const cmd of ['install', 'uninstall', 'update', 'rules', 'doctor', 'show', 'set', 'call']) {
    for (const argv of [[cmd, '--help'], [cmd, '-h'], ['help', cmd]]) {
      const r = cli(argv, { dir });
      assert.equal(r.code, 0, `${argv.join(' ')} → ${r.err}`);
      assert.match(r.out, new RegExp(`^omelette-fleet ${cmd}$`, 'm'));
      assert.match(r.out, new RegExp(`^  omelette-fleet ${cmd} `, 'm'));
      assert.equal(r.err, ''); // never a parse error
    }
  }
  // The per-command body is the same text the global listing is built from.
  assert.ok(cli(['doctor', '--help'], { dir }).out.includes('--probe-models spends real Codex calls'));
  assert.ok(cli([], { dir }).out.includes('--probe-models spends real Codex calls'));
});

test('set refuses to replace a "units" (or a unit entry) that is not an object', () => {
  const dir = home();
  const cfg = join(dir, 'fleet.config.json');
  writeFileSync(cfg, JSON.stringify({ version: 1, units: ['codex'] }));
  const arr = cli(['set', 'codex.timeoutS=42'], { dir });
  assert.equal(arr.code, 1);
  assert.match(arr.err, /"units" is an array, not an object/);
  assert.equal(readFileSync(cfg, 'utf8'), JSON.stringify({ version: 1, units: ['codex'] })); // untouched

  writeFileSync(cfg, JSON.stringify({ version: 1, units: { codex: 'read-only' } }));
  const str = cli(['set', 'codex.timeoutS=42'], { dir });
  assert.equal(str.code, 1);
  assert.match(str.err, /"units\.codex" is a string, not an object/);
  // a DIFFERENT unit's broken entry is not in the way of this write
  writeFileSync(cfg, JSON.stringify({ version: 1, units: { grok: 7, codex: { timeoutS: 1 } } }));
  assert.equal(cli(['set', 'codex.timeoutS=42'], { dir }).code, 0);
  assert.equal(JSON.parse(readFileSync(cfg, 'utf8')).units.grok, 7); // and it is preserved
});

test('set writes the agents block, show reads it back with sources, and the note points at rules --agents', () => {
  const dir = home();
  const s = cli(['set', 'agents.tester.maxTurns=120'], { dir });
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /agents\.tester\.maxTurns\s+80 \[default\] → 120 \[file\]/);
  assert.match(s.out, /rules --agents/, 'a changed setting is only in the definitions after a re-render');
  // exactly the nested shape the spec names — merged into the file, top level
  const written = JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8'));
  assert.deepEqual(written.agents, { tester: { maxTurns: 120 } });
  assert.equal(written.version, 1);

  const shown = cli(['show', 'agents'], { dir });
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^agents$/m);
  assert.match(shown.out, /^\s+tester\.maxTurns\s+120\s+file$/m);
  assert.match(shown.out, /^\s+coder\.model\s+claude-opus-5-6\s+default$/m); // exact ids since 1.6.1 Task 2
  assert.match(shown.out, /^\s+coder\.effort\s+high\s+default$/m);
  assert.match(shown.out, /^\s+tester\.model\s+claude-sonnet-5-6\s+default$/m);
  assert.doesNotMatch(shown.out, /^codex$/m, 'show agents shows the block and nothing else');
  // a bare `show` lists it after the units, and a unit selection never does
  assert.match(cli(['show'], { dir }).out, /^agents$/m);
  assert.doesNotMatch(cli(['show', 'codex'], { dir }).out, /^agents$/m);
  // a second set merges instead of replacing the block
  assert.equal(cli(['set', 'agents.coder.model=opus-4'], { dir }).code, 0);
  const both = JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8'));
  assert.deepEqual(both.agents, { tester: { maxTurns: 120 }, coder: { model: 'opus-4' } });
});

test('set refuses an unknown agent, an unknown agent key and an out-of-range value — exit 1, nothing written', () => {
  const dir = home();
  const role = cli(['set', 'agents.nope.model=x'], { dir });
  assert.equal(role.code, 1);
  assert.match(role.err, /unknown agent "nope" — known agents: coder, coderMedium, coderHard, tester, reviewer/);
  const key = cli(['set', 'agents.tester.turns=1'], { dir });
  assert.equal(key.code, 1);
  assert.match(key.err, /unknown key "turns" for agent "tester" — known keys: model, effort, maxTurns/);
  const zero = cli(['set', 'agents.tester.maxTurns=0'], { dir });
  assert.equal(zero.code, 1);
  assert.match(zero.err, /invalid value for agents\.tester\.maxTurns: "0" — expected a positive integer/);
  // A posint is a WHOLE number: `0.5` used to floor to the 0 the key forbids,
  // and `1.9` to a 1 nobody wrote. Both are refused outright now.
  for (const value of ['0.5', '1.9']) {
    const fraction = cli(['set', `agents.tester.maxTurns=${value}`], { dir });
    assert.equal(fraction.code, 1, value);
    assert.match(fraction.err, new RegExp(`invalid value for agents\\.tester\\.maxTurns: "${value}" — expected a positive integer`));
  }
  const unitFraction = cli(['set', 'grok.outputCap=0.5'], { dir });
  assert.equal(unitFraction.code, 1);
  assert.match(unitFraction.err, /invalid value for grok\.outputCap: "0\.5" — expected a positive integer/);
  const effort = cli(['set', 'agents.coder.effort=turbo'], { dir });
  assert.equal(effort.code, 1);
  assert.match(effort.err, /invalid value for agents\.coder\.effort: "turbo" — expected low \| medium \| high \| xhigh \| max/);
  const blank = cli(['set', 'agents.coder.model='], { dir });
  assert.equal(blank.code, 1);
  const shape = cli(['set', 'agents.tester=120'], { dir });
  assert.equal(shape.code, 1);
  assert.equal(existsSync(join(dir, 'fleet.config.json')), false);
});

test('set refuses a model that is not one printable line — a newline would escape the frontmatter', () => {
  const dir = home();
  const cfg = join(dir, 'fleet.config.json');
  const original = JSON.stringify({ version: 1, agents: { coder: { model: 'opus' } } });
  writeFileSync(cfg, original);
  for (const value of ['opus\n---\ninjected: 1', 'opus\ttabbed', '\u001b[0mopus']) {
    const r = cli(['set', `agents.coder.model=${value}`], { dir });
    assert.equal(r.code, 1, JSON.stringify(value));
    assert.match(r.err, /invalid value for agents\.coder\.model: .* — expected a single printable line/);
    assert.equal(readFileSync(cfg, 'utf8'), original, 'a refused set never touches the file');
  }
  // a name with ordinary spaces is still a name
  assert.equal(cli(['set', 'agents.coder.model=Claude Opus 5'], { dir }).code, 0);
  assert.equal(JSON.parse(readFileSync(cfg, 'utf8')).agents.coder.model, 'Claude Opus 5');
});

test('set agents.* is not blocked by a broken "units" block it never touches (and the reverse)', () => {
  const dir = home();
  const cfg = join(dir, 'fleet.config.json');
  writeFileSync(cfg, JSON.stringify({ version: 1, units: 'broken' }));
  const r = cli(['set', 'agents.tester.maxTurns=120'], { dir });
  assert.equal(r.code, 0, r.err);
  const written = JSON.parse(readFileSync(cfg, 'utf8'));
  assert.deepEqual(written.agents, { tester: { maxTurns: 120 } });
  assert.equal(written.units, 'broken', 'the block it did not touch is preserved, not repaired');
  // and the mirror image: a unit key is not blocked by a broken agents block
  writeFileSync(cfg, JSON.stringify({ version: 1, agents: 'broken' }));
  assert.equal(cli(['set', 'codex.timeoutS=42'], { dir }).code, 0);
  assert.equal(JSON.parse(readFileSync(cfg, 'utf8')).agents, 'broken');
});

test('set refuses to replace an "agents" block (or one agent entry) that is not an object', () => {
  const dir = home();
  const cfg = join(dir, 'fleet.config.json');
  writeFileSync(cfg, JSON.stringify({ version: 1, agents: ['tester'] }));
  const arr = cli(['set', 'agents.tester.maxTurns=120'], { dir });
  assert.equal(arr.code, 1);
  assert.match(arr.err, /"agents" is an array, not an object/);
  assert.equal(readFileSync(cfg, 'utf8'), JSON.stringify({ version: 1, agents: ['tester'] })); // untouched

  writeFileSync(cfg, JSON.stringify({ version: 1, agents: { tester: 120 } }));
  const num = cli(['set', 'agents.tester.maxTurns=120'], { dir });
  assert.equal(num.code, 1);
  assert.match(num.err, /"agents\.tester" is a number, not an object/);
  // a unit write is not blocked by a broken agents block it does not touch
  assert.equal(cli(['set', 'codex.timeoutS=42'], { dir }).code, 0);
  assert.equal(JSON.parse(readFileSync(cfg, 'utf8')).agents.tester, 120); // and it is preserved
});

test('call refuses json args that are not an object', () => {
  const dir = home();
  for (const bad of ['[]', 'null', '3', '"hi"']) {
    const r = cli(['call', 'codex', 'codex_models', bad], { dir });
    assert.equal(r.code, 1, bad);
    assert.match(r.err, /json args must be a JSON object/);
  }
  assert.equal(cli(['call', 'codex', 'codex_models', '{}'], { dir }).code, 0);
});

test('uninstall: a failed remove of a REGISTERED server is a failure (exit 1); an unregistered one is a no-op', () => {
  const dir = home();
  const server = join(ROOT, 'servers', 'codex.mjs');
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [server] } },
  }));
  const PATH = `${fakeClaude(dir, { exitCode: 3 })}:${process.env.PATH}`;

  const both = cli(['uninstall', '--units', 'codex,grok'], { dir, env: { PATH } });
  assert.equal(both.code, 1, both.out);
  assert.match(both.out, /FAILED to remove omelette-codex \(exit 3\): claude says no/);
  assert.match(both.out, /omelette-grok was not registered — nothing to remove/); // idempotent
  assert.match(both.out, /Still registered: omelette-codex\./);

  // Nothing that was registered → nothing that can fail.
  const clean = cli(['uninstall', '--units', 'grok'], { dir, env: { PATH } });
  assert.equal(clean.code, 0);
  assert.match(clean.out, /config and the status files were not touched/);

  // A claude that succeeds removes it and exits 0.
  const okPath = `${fakeClaude(dir, { exitCode: 0, name: 'okdir' })}:${process.env.PATH}`;
  const done = cli(['uninstall', '--units', 'codex'], { dir, env: { PATH: okPath } });
  assert.equal(done.code, 0);
  assert.match(done.out, /removed omelette-codex/);
});

test('uninstall --dry-run marks the units that are not registered, and claude missing changes nothing', () => {
  const dir = home();
  const r = cli(['uninstall', '--dry-run', '--units', 'codex'], { dir });
  assert.equal(r.code, 0);
  assert.match(r.out, /would run: claude mcp remove -s user omelette-codex   \(not registered — a no-op\)/);
  const noClaude = cli(['uninstall', '--units', 'codex'], { dir, env: { PATH: join(dir, 'empty') } });
  assert.equal(noClaude.code, 0);
  assert.match(noClaude.out, /NOTHING WAS CHANGED/);
  assert.match(noClaude.out, /claude mcp remove -s user omelette-codex/);
});

// ─── update ──────────────────────────────────────────────────────────────────

test('update (git): up to date, --check on a behind clone (exit 3), a dirty tree (exit 1), then the fast-forward', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = home();
  const env = { OMELETTE_PKG_ROOT: fx.clone };

  // Nothing new on origin yet.
  const level = cli(['update'], { dir, env });
  assert.equal(level.code, 0, level.out + level.err);
  assert.match(level.out, /omelette-fleet 0\.1\.0 · git install/);
  assert.match(level.out, /update check disabled/); // opted out — no network in tests
  assert.match(level.out, /already up to date — HEAD matches origin\/main/);
  assert.equal(cli(['update', '--check'], { dir, env }).code, 0);

  // A release lands on origin: --check reports it, exits 3, and changes nothing.
  bump(fx.work, '0.2.0');
  const check = cli(['update', '--check'], { dir, env });
  assert.equal(check.code, 3, check.out + check.err);
  assert.match(check.out, /behind\s+1 commit\(s\) behind origin\/main/);
  assert.match(check.out, /--check changed nothing/);
  assert.equal(pkgVersion(fx.clone), '0.1.0');

  // A dirty checkout is refused with the list — nothing is pulled over it.
  writeFileSync(join(fx.clone, 'servers', 'codex.mjs'), '// locally edited\n');
  const dirty = cli(['update'], { dir, env });
  assert.equal(dirty.code, 1, dirty.out);
  assert.match(dirty.out, /1 local change\(s\) — a pull would overwrite them/);
  assert.match(dirty.out, /servers\/codex\.mjs/);
  assert.match(dirty.out, /Commit, stash or discard them first/);
  assert.equal(pkgVersion(fx.clone), '0.1.0');
  assert.equal(cli(['update', '--check'], { dir, env }).code, 1); // --check refuses it too

  // Clean again → the fast-forward happens and the version line proves it.
  git(fx.clone, ['checkout', '--', '.']);
  const pulled = cli(['update'], { dir, env });
  assert.equal(pulled.code, 0, pulled.out + pulled.err);
  assert.match(pulled.out, /pulled\s+0\.1\.0 → 0\.2\.0/);
  assert.match(pulled.out, /Restart Claude Code to load the new servers\./);
  assert.equal(pkgVersion(fx.clone), '0.2.0');
  assert.match(cli(['update'], { dir, env }).out, /already up to date/);
});

test('update (git): a diverged checkout is never merged — exit 1 with what to do about it', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = home();
  const env = { OMELETTE_PKG_ROOT: fx.clone };
  bump(fx.work, '0.2.0');
  // A committed local change on the same branch: clean tree, but --ff-only cannot apply.
  writeFileSync(join(fx.clone, 'servers', 'codex.mjs'), '// a local fix\n');
  git(fx.clone, ['commit', '-am', 'local work']);
  const r = cli(['update'], { dir, env });
  assert.equal(r.code, 1, r.out);
  assert.match(r.err, /git pull --ff-only origin main failed/);
  assert.match(r.err, /diverged from origin\/main/);
  assert.equal(pkgVersion(fx.clone), '0.1.0'); // untouched
});

test('update (npm): nothing is pulled — the exact upgrade command, exit 0', () => {
  const dir = home();
  const root = mkdtempSync(join(tmpdir(), 'omelette-npm-'));
  writePkg(root, '0.1.0');
  const env = { OMELETTE_PKG_ROOT: root };
  const r = cli(['update'], { dir, env });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /omelette-fleet 0\.1\.0 · npm install/);
  assert.match(r.out, /^ {2}npm i -g github:adxd-og\/omelette-fleet$/m);
  assert.doesNotMatch(r.out, /omelette-fleet@latest/); // the name is not on npm (npm view 404, 2026-11-04)
  assert.equal(cli(['update', '--check'], { dir, env }).code, 0); // no release check → nothing to report
  const bad = cli(['update', '--nope'], { dir, env });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /unknown flag: --nope/);
});

// ─── rules ───────────────────────────────────────────────────────────────────

/**
 * The marker lines exactly as the CLI generates them: a fixture that only
 * STARTS like the marker is not ours, so hand-truncated ones would be testing
 * a file the CLI is right to refuse.
 */
const MARKED_RULES = (v, body = '') => `${RULES_MARKER(v)}\n${body}`;
const MARKED_AGENT = (v, name) => `---\n${AGENT_MARKER(v)}\nname: ${name}\n---\nold\n`;
const MARKED_SKILL = (v) => `---\n${SKILL_MARKER(v)}\nname: omelette-test\n---\nold\n`;
const MARKED_HOOK = (v) => `${HOOK_MARKER(v)}\n// old\n`;

test('rules: writes the managed file into <cwd>/.claude/rules, is idempotent, refreshes an older marker', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const target = join(proj, '.claude', 'rules', 'omelette-fleet.md');
  const r1 = spawnSync(process.execPath, [BIN, 'rules'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.equal(r1.status, 0, r1.stderr);
  assert.match(r1.stdout, /^written .*omelette-fleet\.md \(v\d+\.\d+\.\d+, was absent\)/m);
  // True for --global and for --agents too: it never names one location, and it
  // says how each kind of file actually reaches a session.
  assert.match(r1.stdout, /^Rules load on the next session start; agent definitions and skills are picked up by Claude Code's watcher — usually within seconds, sometimes minutes \(restart if \.claude\/agents or \.claude\/skills did not exist before\)\.$/m);
  const text = readFileSync(target, 'utf8');
  assert.ok(text.startsWith('<!-- omelette-fleet rules v'));
  assert.match(text, /Tester flow/);
  const r2 = spawnSync(process.execPath, [BIN, 'rules'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.equal(r2.status, 0);
  assert.match(r2.stdout, /^up to date/m);
  writeFileSync(target, text.replace(/rules v\d+\.\d+\.\d+/, 'rules v0.0.1'));
  const r3 = spawnSync(process.execPath, [BIN, 'rules'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.match(r3.stdout, /was 0\.0\.1\)/);
  assert.equal(readFileSync(target, 'utf8'), text);
});

test('rules: a foreign file is never touched without --force, and --remove refuses it too', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  const target = join(proj, '.claude', 'rules', 'omelette-fleet.md');
  writeFileSync(target, '# mine\n');
  const run = (args) => spawnSync(process.execPath, [BIN, 'rules', ...args], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  const r1 = run([]);
  assert.equal(r1.status, 1); assert.match(r1.stderr, /not managed by omelette-fleet/); assert.equal(readFileSync(target, 'utf8'), '# mine\n');
  const r2 = run(['--remove']);
  assert.equal(r2.status, 1); assert.ok(existsSync(target));
  const r3 = run(['--force']);
  assert.equal(r3.status, 0); assert.match(r3.stdout, /was foreign\)/); assert.ok(readFileSync(target, 'utf8').startsWith('<!-- omelette-fleet rules v'));
  const r4 = run(['--remove']);
  assert.equal(r4.status, 0); assert.match(r4.stdout, /^removed /m); assert.ok(!existsSync(target));
  const r5 = run(['--remove']);
  assert.equal(r5.status, 0); assert.match(r5.stdout, /nothing to remove/);
});

test('rules: a write it cannot do is one refusal line — no stack, no .tmp, no partial file', { skip: (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) && 'directory permissions are not enforced here' }, () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const rulesDir = join(proj, '.claude', 'rules');
  mkdirSync(rulesDir, { recursive: true });
  chmodSync(rulesDir, 0o500); // readable, listable, NOT writable
  const r = spawnSync(process.execPath, [BIN, 'rules'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  const left = readdirSync(rulesDir);
  chmodSync(rulesDir, 0o700); // leave the temp tree removable
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^omelette-fleet rules: cannot write .*omelette-fleet\.md: /m);
  assert.doesNotMatch(r.stderr, /at .*omelette-fleet\.mjs/); // a refusal, never a stack
  assert.deepEqual(left, [], `nothing may be left behind, found ${left.join(', ')}`);
});

// Symlink games are POSIX-only here: on Windows an unprivileged symlinkSync throws.
const symlinksWork = process.platform !== 'win32';

/** Directory permissions and mkfifo need a real POSIX box and a non-root user. */
const posixPerms = !(process.platform === 'win32' || (process.getuid && process.getuid() === 0));


/** The rules command, run inside a project dir, with an env we can extend. */
const rulesIn = (proj, dir, args = [], env = {}) => spawnSync(process.execPath, [BIN, 'rules', ...args], {
  cwd: proj, encoding: 'utf8',
  env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, ...env },
});

test('rules: a pre-existing temporary file is refused, never followed or truncated', { skip: !symlinksWork && 'symlinks need privileges here' }, () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const rulesDir = join(proj, '.claude', 'rules');
  mkdirSync(rulesDir, { recursive: true });
  const target = join(rulesDir, 'omelette-fleet.md');
  const victim = join(dir, 'victim.txt');
  writeFileSync(victim, 'precious\n');
  // The tmp name carries the CLI's OWN pid, so the trap has to be laid from
  // inside that process: a --require preload runs before the bin's first line.
  const preload = join(dir, 'plant.cjs');
  writeFileSync(preload, `require('fs').symlinkSync(${JSON.stringify(victim)}, ${JSON.stringify(target)} + '.' + process.pid + '.tmp');\n`);
  const r = rulesIn(proj, dir, [], { NODE_OPTIONS: `--require ${preload}` });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^omelette-fleet rules: cannot write .*omelette-fleet\.md: temporary file already exists$/m);
  assert.equal(readFileSync(victim, 'utf8'), 'precious\n', 'the link was not written through');
  assert.equal(existsSync(target), false, 'no rules file was created');
  const left = readdirSync(rulesDir);
  assert.deepEqual(left.filter((f) => !f.endsWith('.tmp')), [], `unexpected files: ${left.join(', ')}`);
  assert.equal(left.length, 1, `the planted link and nothing else, found ${left.join(', ')}`);
  assert.ok(lstatSync(join(rulesDir, left[0])).isSymbolicLink(), 'somebody else\'s tmp file is left exactly as it was');
});

test('rules: a write that fails AFTER the tmp file is open still leaves nothing behind', () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const rulesDir = join(proj, '.claude', 'rules');
  mkdirSync(rulesDir, { recursive: true });
  // The failure has to happen between the O_EXCL open and the rename — the one
  // window where a tmp file exists AND is ours. A --require preload fails the
  // write for exactly that fd and nothing else.
  const preload = join(dir, 'failwrite.cjs');
  writeFileSync(preload, [
    "const fs = require('fs');",
    'const realOpen = fs.openSync;',
    'const doomed = new Set();',
    "fs.openSync = (p, ...rest) => { const fd = realOpen(p, ...rest); if (String(p).endsWith('.tmp')) doomed.add(fd); return fd; };",
    'const realWrite = fs.writeSync;',
    "fs.writeSync = (fd, ...rest) => { if (doomed.has(fd)) throw new Error('injected write failure'); return realWrite(fd, ...rest); };",
    '',
  ].join('\n'));
  const r = rulesIn(proj, dir, [], { NODE_OPTIONS: `--require ${preload}` });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^omelette-fleet rules: cannot write .*omelette-fleet\.md: injected write failure$/m);
  assert.doesNotMatch(r.stderr, /at .*omelette-fleet\.mjs/); // a refusal, never a stack
  assert.deepEqual(readdirSync(rulesDir), [], `the half-written tmp must be gone: ${readdirSync(rulesDir).join(', ')}`);
});

test('rules --remove: a directory it may not write is one refusal line, and the other files are still processed', { skip: !posixPerms && 'directory permissions are not enforced here' }, () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const rulesDir = join(proj, '.claude', 'rules');
  const agentsDir = join(proj, '.claude', 'agents');
  mkdirSync(rulesDir, { recursive: true });
  mkdirSync(agentsDir, { recursive: true });
  const rulesPath = join(rulesDir, 'omelette-fleet.md');
  const coderPath = join(agentsDir, 'omelette-coder.md');
  writeFileSync(rulesPath, MARKED_RULES(pkgVersion(ROOT), 'old\n'));
  writeFileSync(coderPath, MARKED_AGENT(pkgVersion(ROOT), 'omelette-coder'));
  chmodSync(rulesDir, 0o500); // readable, listable, NOT writable: unlink will fail
  const r = rulesIn(proj, dir, ['--remove', '--agents']);
  chmodSync(rulesDir, 0o700); // leave the temp tree removable
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^omelette-fleet rules: cannot remove .*omelette-fleet\.md: /m);
  assert.doesNotMatch(r.stderr, /at .*omelette-fleet\.mjs/); // a refusal, never a stack
  assert.ok(existsSync(rulesPath), 'the file it could not remove is still there');
  assert.equal(existsSync(coderPath), false, 'one refusal never skips the remaining files');
  assert.match(r.stdout, /^removed .*omelette-coder\.md/m);
});

test('rules: a symlinked .claude or .claude/rules is refused — no write escapes through it', { skip: !symlinksWork && 'symlinks need privileges here' }, () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const elsewhere = join(dir, 'elsewhere');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, join(proj, '.claude', 'rules'));
  const r = rulesIn(proj, dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^omelette-fleet rules: refusing .*omelette-fleet\.md: .*[/\\]rules is a symlink$/m);
  assert.deepEqual(readdirSync(elsewhere), [], 'nothing was written through the link');
  // --force replaces a foreign FILE; it never follows a link.
  assert.equal(rulesIn(proj, dir, ['--force']).status, 1);
  assert.deepEqual(readdirSync(elsewhere), []);

  // …and the same one directory up, where .claude itself is the link.
  const proj2 = join(dir, 'proj2');
  const config = join(dir, 'foreign-config');
  mkdirSync(proj2); mkdirSync(config);
  symlinkSync(config, join(proj2, '.claude'));
  const r2 = rulesIn(proj2, dir, ['--agents']);
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stderr, /refusing .*: .*[/\\]\.claude is a symlink/);
  assert.deepEqual(readdirSync(config), []);
});

test('rules: a symlinked target file is refused for write, for --force and for --remove', { skip: !symlinksWork && 'symlinks need privileges here' }, () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const rulesDir = join(proj, '.claude', 'rules');
  mkdirSync(rulesDir, { recursive: true });
  const target = join(rulesDir, 'omelette-fleet.md');
  const victim = join(dir, 'someone-elses.md');
  writeFileSync(victim, '# not ours\n');
  symlinkSync(victim, target);
  const stillALink = () => {
    assert.ok(lstatSync(target).isSymbolicLink(), 'the link itself is never removed');
    assert.equal(readFileSync(victim, 'utf8'), '# not ours\n', 'the file behind it is never written');
  };
  for (const args of [[], ['--force'], ['--remove'], ['--remove', '--force']]) {
    const r = rulesIn(proj, dir, args);
    assert.equal(r.status, 1, `rules ${args.join(' ')} should refuse: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /^omelette-fleet rules: refusing .*omelette-fleet\.md: .*omelette-fleet\.md is a symlink$/m);
    stillALink();
  }
});

test('rules --agents: a symlink anywhere under .claude/skills is refused — the whole path is checked, not just two levels', { skip: !symlinksWork && 'symlinks need privileges here' }, () => {
  const dir = home();
  const elsewhere = join(dir, 'elsewhere');
  mkdirSync(elsewhere);
  // The skill sits one directory deeper than every other managed file
  // (.claude/skills/omelette-test/SKILL.md), so its own directory has to be
  // checked too — a link there would carry the write straight out of the project.
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude', 'skills'), { recursive: true });
  symlinkSync(elsewhere, join(proj, '.claude', 'skills', 'omelette-test'));
  const r = rulesIn(proj, dir, ['--agents']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /^omelette-fleet rules: refusing .*SKILL\.md: .*[/\\]omelette-test is a symlink$/m);
  assert.deepEqual(readdirSync(elsewhere), [], 'nothing was written through the link');

  // …and one level up, where .claude/skills itself is the link.
  const proj2 = join(dir, 'proj2');
  mkdirSync(join(proj2, '.claude'), { recursive: true });
  symlinkSync(elsewhere, join(proj2, '.claude', 'skills'));
  const r2 = rulesIn(proj2, dir, ['--agents']);
  assert.equal(r2.status, 1, r2.stdout + r2.stderr);
  assert.match(r2.stderr, /refusing .*SKILL\.md: .*[/\\]skills is a symlink/);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test('rules: --global honours CLAUDE_CONFIG_DIR; --print and --dry-run write nothing', () => {
  const dir = home();
  const cfg = join(dir, 'cfgdir');
  const r1 = cli(['rules', '--global'], { dir, env: { CLAUDE_CONFIG_DIR: cfg } });
  assert.equal(r1.code, 0, r1.err);
  assert.ok(existsSync(join(cfg, 'rules', 'omelette-fleet.md')));
  const r2 = cli(['rules', '--global'], { dir });
  assert.ok(existsSync(join(dir, '.claude', 'rules', 'omelette-fleet.md')), 'HOME/.claude/rules without CLAUDE_CONFIG_DIR');
  const proj = join(dir, 'p2'); mkdirSync(proj);
  const p = spawnSync(process.execPath, [BIN, 'rules', '--print'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.equal(p.status, 0); assert.ok(p.stdout.startsWith('<!-- omelette-fleet rules v')); assert.ok(!existsSync(join(proj, '.claude')));
  const d = spawnSync(process.execPath, [BIN, 'rules', '--dry-run'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.equal(d.status, 0); assert.match(d.stdout, /^would write /m); assert.ok(!existsSync(join(proj, '.claude')));
  const bad = cli(['rules', '--print', '--remove'], { dir });
  assert.equal(bad.code, 1);
  const help = cli(['rules', '--help'], { dir });
  assert.match(help.out, /omelette-fleet rules \[--global\]/);
});

test('rules --agents writes every managed agent definition, refreshes them, and --remove --agents takes them away', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const run = (args) => spawnSync(process.execPath, [BIN, 'rules', ...args], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  const r1 = run(['--agents']);
  assert.equal(r1.status, 0, r1.stderr);
  assert.ok(existsSync(join(proj, '.claude', 'rules', 'omelette-fleet.md')), 'the rules file is written too');
  for (const f of ['omelette-coder.md', 'omelette-coder-medium.md', 'omelette-coder-hard.md', 'omelette-tester.md', 'omelette-reviewer.md']) assert.ok(existsSync(join(proj, '.claude', 'agents', f)), f);
  assert.match(r1.stdout, /written .*agents\/omelette-coder\.md/);
  const r2 = run(['--agents']);
  assert.match(r2.stdout, /up to date .*omelette-tester\.md/);
  writeFileSync(join(proj, '.claude', 'agents', 'omelette-coder.md'), '---\nname: omelette-coder\n---\nmine\n');
  const r3 = run(['--agents']);
  assert.equal(r3.status, 1, 'a foreign agent file is refused');
  assert.match(r3.stderr, /not managed by omelette-fleet/);
  const r4 = run(['--agents', '--force']);
  assert.equal(r4.status, 0);
  const r5 = run(['--remove', '--agents']);
  assert.equal(r5.status, 0);
  assert.ok(!existsSync(join(proj, '.claude', 'agents', 'omelette-coder.md')));
  assert.ok(!existsSync(join(proj, '.claude', 'agents', 'omelette-reviewer.md')), '--remove --agents takes the reviewer too');
  assert.ok(!existsSync(join(proj, '.claude', 'rules', 'omelette-fleet.md')), '--remove --agents removes the rules file as well');
});

test('rules --agents renders the configured agent settings, and a later `set` makes it rewrite the file', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const rules = () => spawnSync(process.execPath, [BIN, 'rules', '--agents'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  const testerFile = join(proj, '.claude', 'agents', 'omelette-tester.md');
  const coderFile = join(proj, '.claude', 'agents', 'omelette-coder.md');

  const r1 = rules();
  assert.equal(r1.status, 0, r1.stderr);
  assert.match(readFileSync(testerFile, 'utf8'), /^maxTurns: 80$/m, 'the built-in default with no config');
  assert.match(readFileSync(coderFile, 'utf8'), /^model: claude-opus-5-6$/m); // the exact id since 1.6.1 Task 2

  assert.equal(cli(['set', 'agents.tester.maxTurns=120'], { dir }).code, 0);
  const r2 = rules();
  assert.equal(r2.status, 0, r2.stderr);
  // same version on both sides: it is the CONTENT that changed, so it is rewritten
  assert.match(r2.stdout, /written .*omelette-tester\.md \(v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?), was \1\)/);
  assert.match(r2.stdout, /up to date .*omelette-coder\.md/, 'the coder file is untouched by a tester setting');
  assert.match(readFileSync(testerFile, 'utf8'), /^maxTurns: 120$/m);
  assert.match(rules().stdout, /up to date .*omelette-tester\.md/, 'and it settles again');
  assert.ok(!readFileSync(testerFile, 'utf8').includes('{{'));

  // a second round: the file on disk is the evidence, not the "written" line
  assert.equal(cli(['set', 'agents.tester.maxTurns=97'], { dir }).code, 0);
  assert.equal(rules().status, 0);
  assert.match(readFileSync(testerFile, 'utf8'), /^maxTurns: 97$/m);
  assert.doesNotMatch(readFileSync(testerFile, 'utf8'), /^maxTurns: 120$/m);
});

test('rules --agents warns about an invalid agent setting on stderr and still writes the default', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, agents: { tester: { maxTurns: 'lots' } } }));
  const r = spawnSync(process.execPath, [BIN, 'rules', '--agents'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /agents\.tester\.maxTurns = "lots" is invalid/);
  assert.match(readFileSync(join(proj, '.claude', 'agents', 'omelette-tester.md'), 'utf8'), /^maxTurns: 80$/m);
});

test('rules --agents also writes the /omelette-test skill, refreshes it, and --remove --agents takes it away', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const skill = join(proj, '.claude', 'skills', 'omelette-test', 'SKILL.md');
  const r1 = rulesIn(proj, dir, ['--agents']);
  assert.equal(r1.status, 0, r1.stderr);
  assert.ok(existsSync(skill), 'the skill lands beside the two roles it hands work to');
  assert.match(r1.stdout, /^written .*[/\\]skills[/\\]omelette-test[/\\]SKILL\.md \(v\d+\.\d+\.\d+.*, was absent\)$/m);
  const text = readFileSync(skill, 'utf8');
  assert.equal(text.split('\n')[1], SKILL_MARKER(pkgVersion(ROOT)));
  // What makes the handoff mechanical has to reach the disk untouched.
  assert.ok(text.split('\n').includes('!`git -C "$1" diff HEAD`'), 'the diff injection line survives the write');
  assert.ok(text.includes('agent: omelette-tester'));

  assert.match(rulesIn(proj, dir, ['--agents']).stdout, /^up to date .*SKILL\.md/m);

  writeFileSync(skill, '---\nname: mine\n---\nnot ours\n');
  const r3 = rulesIn(proj, dir, ['--agents']);
  assert.equal(r3.status, 1, 'a foreign skill file is refused like any other kind');
  assert.match(r3.stderr, /SKILL\.md exists and is not managed by omelette-fleet/);
  assert.equal(readFileSync(skill, 'utf8'), '---\nname: mine\n---\nnot ours\n');
  assert.equal(rulesIn(proj, dir, ['--agents', '--force']).status, 0);
  assert.equal(readFileSync(skill, 'utf8').split('\n')[1], SKILL_MARKER(pkgVersion(ROOT)));

  const r5 = rulesIn(proj, dir, ['--remove', '--agents']);
  assert.equal(r5.status, 0, r5.stderr);
  assert.equal(existsSync(skill), false, '--remove --agents takes the skill with it');
  for (const f of ['omelette-coder.md', 'omelette-tester.md']) assert.equal(existsSync(join(proj, '.claude', 'agents', f)), false);
  assert.equal(existsSync(join(proj, '.claude', 'rules', 'omelette-fleet.md')), false);
});

test('rules --remove --agents takes the empty skill directory with it — but never one that still holds somebody else\'s file', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const skillDir = join(proj, '.claude', 'skills', 'omelette-test');
  const skill = join(skillDir, 'SKILL.md');

  // A skill is a DIRECTORY with a SKILL.md in it, so removing the file alone
  // leaves an empty directory Claude Code still lists as a skill.
  assert.equal(rulesIn(proj, dir, ['--agents']).status, 0);
  const removed = rulesIn(proj, dir, ['--remove', '--agents']);
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(existsSync(skill), false);
  assert.equal(existsSync(skillDir), false, 'the empty skill directory goes with the file');
  assert.ok(existsSync(join(proj, '.claude', 'skills')), 'and nothing above it is touched');

  // Anything else in there and the directory is the operator's, not ours.
  assert.equal(rulesIn(proj, dir, ['--agents']).status, 0);
  writeFileSync(join(skillDir, 'notes.md'), 'mine\n');
  const kept = rulesIn(proj, dir, ['--remove', '--agents']);
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(existsSync(skill), false, 'our file is still removed');
  assert.ok(existsSync(skillDir), 'a directory holding somebody else\'s file stays');
  assert.equal(readFileSync(join(skillDir, 'notes.md'), 'utf8'), 'mine\n');

  // An empty skill directory that never held a SKILL.md of ours is not ours to
  // remove: the run has nothing to remove, so it removes nothing at all.
  rmSync(join(skillDir, 'notes.md'));
  const nothing = rulesIn(proj, dir, ['--remove', '--agents']);
  assert.equal(nothing.status, 0, nothing.stderr);
  assert.match(nothing.stdout, /nothing to remove .*SKILL\.md/);
  assert.ok(existsSync(skillDir), 'a directory whose SKILL.md was already gone stays');

  // A foreign SKILL.md is refused, and a refused file is never an empty directory.
  writeFileSync(skill, '---\nname: mine\n---\nnot ours\n');
  const foreign = rulesIn(proj, dir, ['--remove', '--agents']);
  assert.equal(foreign.status, 1, foreign.stdout);
  assert.match(foreign.stderr, /SKILL\.md exists but is not managed by omelette-fleet/);
  assert.ok(existsSync(skillDir), 'the directory of a refused skill stays');
  assert.equal(readFileSync(skill, 'utf8'), '---\nname: mine\n---\nnot ours\n');
});

test('rules --dry-run --remove --agents removes neither the skill nor its directory', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const skillDir = join(proj, '.claude', 'skills', 'omelette-test');
  assert.equal(rulesIn(proj, dir, ['--agents']).status, 0);
  const d = rulesIn(proj, dir, ['--dry-run', '--remove', '--agents']);
  assert.equal(d.status, 0, d.stderr);
  assert.match(d.stdout, /^would remove .*SKILL\.md/m);
  assert.ok(existsSync(join(skillDir, 'SKILL.md')), '--dry-run removes nothing');
  assert.ok(existsSync(skillDir));
});

test('rules --print --agents prints the skill too, with its own separator, and writes nothing', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const r = rulesIn(proj, dir, ['--print', '--agents']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\n===== omelette-test\/SKILL\.md =====\n\n---\n# omelette-fleet skill v/);
  assert.ok(r.stdout.includes('!`git -C "$1" diff HEAD`'), 'the injection line is printed verbatim');
  // …after the two agent definitions: the skill is the last thing --agents ships.
  assert.ok(r.stdout.indexOf('===== omelette-test/SKILL.md =====') > r.stdout.indexOf('===== omelette-tester.md ====='));
  assert.equal(existsSync(join(proj, '.claude')), false, '--print must touch nothing on disk');
});

/**
 * The settings.json snippet `rules --hooks` prints, exactly as the design fixes
 * it — with the script path absolute and shell-quoted, because the value is a
 * command line and an operator's path may contain spaces.
 */
const SNIPPET = (script) => [
  '{ "hooks": {',
  `  "PreToolUse": [ { "matcher": "Bash|Write|Edit|NotebookEdit", "hooks": [ { "type": "command", "command": "node '${script}'" } ] } ],`,
  `  "PreCompact": [ { "hooks": [ { "type": "command", "command": "node '${script}'" } ] } ],`,
  `  "SessionStart": [ { "hooks": [ { "type": "command", "command": "node '${script}'" } ] } ],`,
  `  "SubagentStop": [ { "hooks": [ { "type": "command", "command": "node '${script}'" } ] } ] } }`,
].join('\n');

/** The pasteable snippet out of a `rules --hooks` run's stdout: the opener line plus one per event. */
const snippetFrom = (stdout) => {
  const lines = stdout.split('\n');
  const at = lines.indexOf('{ "hooks": {');
  assert.ok(at >= 0, `no snippet in:\n${stdout}`);
  return lines.slice(at, at + HOOK_EVENTS.length + 1).join('\n');
};

test('rules --hooks writes the guard, prints the settings snippet, is idempotent, and --remove --hooks takes it away', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const guard = join(proj, '.claude', 'hooks', 'omelette-guard.mjs');
  const r1 = rulesIn(proj, dir, ['--hooks']);
  assert.equal(r1.status, 0, r1.stderr);
  assert.ok(existsSync(guard));
  assert.match(r1.stdout, /^written .*[/\\]hooks[/\\]omelette-guard\.mjs \(v\d+\.\d+\.\d+.*, was absent\)$/m);
  assert.equal(readFileSync(guard, 'utf8').split('\n')[0], HOOK_MARKER(pkgVersion(ROOT)));
  // The snippet names the script that was actually written, absolutely, and is
  // pasteable JSON — this CLI never edits settings.json itself. The path is the
  // one the CLI resolved: on macOS a temp dir reaches it as /private/var/…
  const wired = join(realpathSync(proj), '.claude', 'hooks', 'omelette-guard.mjs');
  assert.ok(r1.stdout.includes(SNIPPET(wired)), `no snippet for ${wired} in:\n${r1.stdout}`);
  assert.doesNotMatch(r1.stdout, /written .*omelette-coder\.md/, '--hooks does not drag the agent definitions in');
  // The snippet is a WHOLE `hooks` object, and an operator who already keeps
  // hooks in that file has to merge rather than paste over it — so the
  // paragraph above it says so instead of saying "Paste:".
  assert.match(r1.stdout, /never writes that file\. Merge this into your settings file \(it is a whole hooks object — add the events it lists to an existing hooks block rather than replacing the file\):$/m, r1.stdout);

  // Running it again still prints the snippet: doctor's "paste the snippet from
  // rules --hooks" has to lead somewhere even when the file is already current.
  const r2 = rulesIn(proj, dir, ['--hooks']);
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /^up to date .*omelette-guard\.mjs/m);
  assert.ok(r2.stdout.includes(SNIPPET(wired)));

  // A run whose only write is the guard says nothing about session starts and
  // directory watches: a hook script is called by settings.json the moment it
  // is on disk, and the post-write line is about the kinds that are not.
  rmSync(guard);
  const r2b = rulesIn(proj, dir, ['--hooks']);
  assert.equal(r2b.status, 0, r2b.stderr);
  assert.match(r2b.stdout, /^written .*omelette-guard\.mjs/m);
  assert.match(r2b.stdout, /^up to date .*omelette-fleet\.md/m);
  assert.doesNotMatch(r2b.stdout, /Rules load on the next session start/, r2b.stdout);

  writeFileSync(guard, '// my own hook\n');
  const r3 = rulesIn(proj, dir, ['--hooks']);
  assert.equal(r3.status, 1, 'a foreign hook script is refused');
  assert.match(r3.stderr, /omelette-guard\.mjs exists and is not managed by omelette-fleet/);
  assert.equal(readFileSync(guard, 'utf8'), '// my own hook\n');
  assert.equal(rulesIn(proj, dir, ['--hooks', '--force']).status, 0);

  const r5 = rulesIn(proj, dir, ['--remove', '--hooks']);
  assert.equal(r5.status, 0, r5.stderr);
  assert.equal(existsSync(guard), false);
  assert.doesNotMatch(r5.stdout, /"PreToolUse"/, '--remove has no snippet to offer');
});

test('the snippet is absolute and shell-quoted: a path with spaces, and a RELATIVE CLAUDE_CONFIG_DIR', () => {
  const dir = home();
  // A hook command is a command LINE. An unquoted path with a space in it pastes
  // a hook that runs `node /…/My` and fails at every tool call.
  const proj = join(dir, 'My Projects', 'the app');
  mkdirSync(proj, { recursive: true });
  const spaced = rulesIn(proj, dir, ['--hooks']);
  assert.equal(spaced.status, 0, spaced.stderr);
  const guard = join(realpathSync(proj), '.claude', 'hooks', 'omelette-guard.mjs');
  assert.ok(guard.includes(' '), 'the fixture path must actually contain a space');
  assert.ok(spaced.stdout.includes(SNIPPET(guard)), `no quoted snippet for ${guard} in:\n${spaced.stdout}`);
  // …and what it printed is still JSON, and is still recognised as wired.
  const snippet = JSON.parse(snippetFrom(spaced.stdout));
  writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify(snippet, null, 2));
  const doc = spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  assert.match(doc, /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m, doc);

  // A relative CLAUDE_CONFIG_DIR still has to yield an absolute hook command: a
  // hook runs from wherever the session is, not from where this command ran.
  const proj2 = join(dir, 'proj2'); mkdirSync(proj2);
  const rel = rulesIn(proj2, dir, ['--global', '--hooks'], { CLAUDE_CONFIG_DIR: 'cfgrel' });
  assert.equal(rel.status, 0, rel.stderr);
  assert.ok(existsSync(join(proj2, 'cfgrel', 'hooks', 'omelette-guard.mjs')));
  assert.ok(rel.stdout.includes(SNIPPET(join(realpathSync(proj2), 'cfgrel', 'hooks', 'omelette-guard.mjs'))), rel.stdout);
  assert.doesNotMatch(rel.stdout, /"command": "node 'cfgrel/, 'a relative path in a hook command is a hook that never runs');
});

test('doctor sees the guard wired in settings.local.json too, and names a settings file it could not read', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const snippet = JSON.parse(snippetFrom(written.stdout));

  // settings.local.json is where a machine's own settings go — and where a
  // project that gitignores it keeps this wiring. It counts.
  const local = join(proj, '.claude', 'settings.local.json');
  writeFileSync(local, JSON.stringify(snippet, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\) · global: absent$/m);

  // A broken settings.json beside a working local one does not un-wire it.
  writeFileSync(join(proj, '.claude', 'settings.json'), '{ not json');
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m);

  // With nothing wired anywhere, both unreadable files are named — "not wired"
  // about a file nobody could parse would send the operator to re-paste it.
  writeFileSync(local, '[]');
  const both = doctor();
  assert.match(both, /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(settings\.json and settings\.local\.json unreadable\) — paste the snippet from rules --hooks\)/m, both);
  assert.equal(readFileSync(local, 'utf8'), '[]', 'settings.local.json is READ, never written');
});

test('rules --agents leaves the hook alone, and rules --hooks leaves the agent files alone', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  assert.equal(rulesIn(proj, dir, ['--agents']).status, 0);
  assert.equal(existsSync(join(proj, '.claude', 'hooks')), false);
  assert.equal(rulesIn(proj, dir, ['--hooks']).status, 0);
  assert.ok(existsSync(join(proj, '.claude', 'hooks', 'omelette-guard.mjs')));
  const r = rulesIn(proj, dir, ['--remove', '--hooks']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(proj, '.claude', 'agents', 'omelette-coder.md')), '--remove --hooks never touches an agent file');
  assert.ok(existsSync(join(proj, '.claude', 'skills', 'omelette-test', 'SKILL.md')));
});

test('rules --dry-run --hooks and --print --hooks write nothing at all', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const d = rulesIn(proj, dir, ['--dry-run', '--hooks']);
  assert.equal(d.status, 0, d.stderr);
  assert.match(d.stdout, /^would write .*omelette-guard\.mjs \(v\d+\.\d+\.\d+.*, was absent\)$/m);
  // A snippet naming a script that was never written is a snippet somebody
  // pastes — --dry-run says it would print one instead of printing it.
  assert.match(d.stdout, /^would print the settings snippet after writing$/m);
  assert.doesNotMatch(d.stdout, /"PreToolUse"/, 'no pasteable snippet from a run that wrote nothing');
  assert.equal(existsSync(join(proj, '.claude')), false, '--dry-run must touch nothing on disk');

  const p = rulesIn(proj, dir, ['--print', '--hooks']);
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /\n===== omelette-guard\.mjs =====\n\n\/\/ omelette-fleet hook v/);
  assert.equal(existsSync(join(proj, '.claude')), false, '--print must touch nothing on disk');
});

test('doctor reports the guard hook and whether settings.json wires it — reading that file, never writing it', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const settings = join(proj, '.claude', 'settings.json');
  const guard = join(proj, '.claude', 'hooks', 'omelette-guard.mjs');
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  assert.match(doctor(), /^hooks {9}project: absent · global: absent$/m);

  // The script alone does nothing: a hook only runs once settings.json calls it.
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired — paste the snippet from rules --hooks\) · global: absent$/m);

  // The snippet the CLI printed, parsed back: what it offers has to be the very
  // thing the wiring check then accepts.
  const snippet = JSON.parse(snippetFrom(written.stdout));

  // Half-wired is not wired, and somebody else's PreCompact hook is not ours —
  // and doctor names WHICH event nobody calls, since that is what the operator
  // has to paste.
  writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: snippet.hooks.PreToolUse } }, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(missing PreCompact, SessionStart, SubagentStop\) — paste the snippet from rules --hooks\)/m, doctor());
  writeFileSync(settings, JSON.stringify({ hooks: { ...snippet.hooks, PreCompact: [{ hooks: [{ type: 'command', command: 'node /elsewhere/other-hook.mjs' }] }] } }, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(missing PreCompact\) — paste the snippet from rules --hooks\)/m, doctor());

  // A PreToolUse entry that calls the guard from a matcher other than Bash
  // never sees a Bash call at all: the script is there, the event is listed,
  // and the guard is off. That is worth naming rather than counting as wired.
  const withMatcher = (matcher) => JSON.stringify({
    hooks: { ...snippet.hooks, PreToolUse: [{ ...snippet.hooks.PreToolUse[0], matcher }] },
  }, null, 2);
  writeFileSync(settings, withMatcher('Read'));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(PreToolUse matcher is not Bash\) — paste the snippet from rules --hooks\)/m, doctor());
  // `*` and an absent matcher cover Bash as surely as "Bash" does.
  writeFileSync(settings, withMatcher('*'));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m);
  writeFileSync(settings, JSON.stringify({
    hooks: { ...snippet.hooks, PreToolUse: [{ hooks: snippet.hooks.PreToolUse[0].hooks }] },
  }, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m);

  const pasted = JSON.stringify(snippet, null, 2);
  writeFileSync(settings, pasted);
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\) · global: absent$/m);
  assert.equal(readFileSync(settings, 'utf8'), pasted, 'settings.json is READ, never written');

  // A stale guard beside a working wiring still asks to be refreshed…
  writeFileSync(guard, MARKED_HOOK('0.0.1'));
  assert.match(doctor(), /^hooks {9}project: v0\.0\.1 \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\) \[run: omelette-fleet rules --hooks\]/m);
  // …and a script that is not ours is reported, never claimed.
  writeFileSync(guard, '// my own hook\n');
  assert.match(doctor(), /^hooks {9}project: foreign \(no marker\) · global: absent$/m);
  // A settings.json that is not JSON at all is a report line, never a crash.
  writeFileSync(settings, '{ not json');
  writeFileSync(guard, MARKED_HOOK(pkgVersion(ROOT)));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(settings\.json unreadable\) — paste the snippet from rules --hooks\)/m);
  assert.equal(readFileSync(settings, 'utf8'), '{ not json');
});

test('doctor: a PreToolUse matcher is a REGEX — "Bash|Edit" and ".*" wire the guard, "Edit" and a broken pattern do not', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const settings = join(proj, '.claude', 'settings.json');
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const snippet = JSON.parse(snippetFrom(written.stdout));
  const withMatcher = (matcher) => JSON.stringify({
    hooks: { ...snippet.hooks, PreToolUse: [{ ...snippet.hooks.PreToolUse[0], matcher }] },
  }, null, 2);

  // Claude Code's hooks docs spell a matcher as a regex — "Edit|Write", "mcp__.*"
  // — so a guard wired under "Bash|Edit" DOES fire on every Bash call.
  // A matcher of nothing but names, separators and spaces is an exact LIST, as
  // Claude Code reads it; anything else is a regex, tested UNANCHORED — which
  // is what makes "Ba.", "^Ba" and "ash$" cover a Bash call. Since 1.8.0 the
  // guard also answers Write (a curated file), and a matcher that sees Bash
  // but not Write is wired and says what it misses.
  for (const matcher of ['Bash, Write', '.*', 'Bash|Write|Edit|NotebookEdit']) {
    writeFileSync(settings, withMatcher(matcher));
    assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m, `matcher ${matcher} covers Bash and Write`);
  }
  for (const matcher of ['Bash', 'Bash|Edit', 'Edit|Bash', 'Bash.*', '(Bash|Task)', 'Ba(sh)', 'Ba.', '^Ba', 'ash$']) {
    writeFileSync(settings, withMatcher(matcher));
    assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse \(Bash only — re-merge the PreToolUse group for Write\/Edit\), PreCompact, SessionStart, SubagentStop\)/m, `matcher ${matcher} covers Bash alone`);
  }
  // …and one that cannot match "Bash" is still named rather than counted. In an
  // exact list a name is a whole name: "Bas" and "ash" are items of their own,
  // not fragments of "Bash" the way an unanchored regex would read them.
  for (const matcher of ['Edit', 'Edit|Write', 'Bas', 'Bashful', 'ash']) {
    writeFileSync(settings, withMatcher(matcher));
    assert.match(
      doctor(),
      /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(PreToolUse matcher is not Bash\) — paste the snippet from rules --hooks\)/m,
      `matcher ${matcher} does not cover Bash`,
    );
  }
  // A pattern that does not COMPILE covers nothing either, but it is a
  // different mistake from pointing the guard at another tool and gets its own
  // line: an operator reading "matcher is not Bash" about `(` would go looking
  // for the wrong thing entirely.
  for (const matcher of ['(', 'Bash[', '*Bash', ')|(']) {
    writeFileSync(settings, withMatcher(matcher));
    assert.ok(
      doctor().includes(`(NOT wired (PreToolUse matcher ${JSON.stringify(matcher)} is not a valid regex) — paste the snippet from rules --hooks)`),
      `matcher ${matcher} does not compile:\n${doctor()}`,
    );
  }
  // A matcher that is not a string at all is neither of those mistakes: there
  // is nothing to compile and nothing to compare, and JSON makes it easy to
  // write one by accident. An explicit `null` is one of them — the key IS there
  // and holds something that is not a pattern, which is a different state from
  // leaving the key out, the documented "every tool" form.
  for (const matcher of [42, true, null, ['Bash'], { name: 'Bash' }]) {
    writeFileSync(settings, withMatcher(matcher));
    assert.ok(
      doctor().includes('(NOT wired (PreToolUse matcher is not a string) — paste the snippet from rules --hooks)'),
      `matcher ${JSON.stringify(matcher)} is not a string:\n${doctor()}`,
    );
  }
});

test('doctor: the guard line names both deliveries — the settings hook by its groups, the mod by what the plugin files say', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const guardLine = () => doctor().split('\n').find((line) => line.startsWith('guard ')) || '';
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const snippet = JSON.parse(snippetFrom(written.stdout));
  const command = snippet.hooks.PreToolUse[0].hooks[0].command;
  writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify({
    hooks: { ...snippet.hooks, SubagentStop: [{ hooks: [{ type: 'command', command }] }] },
  }, null, 2));
  const settingsHalf = 'settings hook wired (PreToolUse Bash|Write|Edit|NotebookEdit, SubagentStop)';
  const version = pkgVersion(ROOT);

  // No plugin: the settings half alone.
  assert.equal(guardLine(), `guard         ${settingsHalf}`);

  // A PreToolUse group that sees Write and not Bash is not wired — the hooks
  // line's rule — and the guard line says what it misses.
  const settings = join(proj, '.claude', 'settings.json');
  const wired = readFileSync(settings, 'utf8');
  writeFileSync(settings, JSON.stringify({ hooks: { ...snippet.hooks, PreToolUse: [{ ...snippet.hooks.PreToolUse[0], matcher: 'Write' }] } }));
  assert.match(doctor(), /^hooks {9}project: v\S+ \(NOT wired \(PreToolUse matcher is not Bash\)/m);
  assert.equal(guardLine(), 'guard         settings hook not wired (PreToolUse Write — Bash, Edit, NotebookEdit not matched, re-merge the PreToolUse group, SubagentStop)');
  writeFileSync(settings, wired);

  const user = join(dir, '.claude');
  mkdirSync(join(user, 'plugins'), { recursive: true });
  writeFileSync(join(user, 'settings.json'), JSON.stringify({ enabledPlugins: { 'omelette-fleet@omelette-fleet': true } }));
  const install = (v) => writeFileSync(join(user, 'plugins', 'installed_plugins.json'), JSON.stringify({
    version: 2,
    plugins: { 'omelette-fleet@omelette-fleet': [{ scope: 'user', installPath: join(user, 'plugins', 'cache', 'omelette-fleet', 'omelette-fleet', v), version: v }] },
  }));
  install(version);
  assert.equal(guardLine(), `guard         ${settingsHalf} · mod omelette-fleet enabled, installed ${version} — the mod answers first`);
  // An installed copy behind the package is a cache the desktop app loads by version: it carries no guard.
  install('1.0.0');
  const stale = guardLine();
  assert.equal(stale, `guard         ${settingsHalf} · mod omelette-fleet enabled, installed 1.0.0 (package ${version}): stale — reinstall, or the second delivery is absent`);
  assert.doesNotMatch(stale, /loaded/, 'the CLI cannot see what a session loaded, and never says so');
});

test('doctor: a settings file with only a SubagentStop group — the guard line reads the settings hook as not wired, no PreToolUse entry', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const command = JSON.parse(snippetFrom(written.stdout)).hooks.PreToolUse[0].hooks[0].command;
  writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify({ hooks: { SubagentStop: [{ hooks: [{ type: 'command', command }] }] } }));

  const guard = doctor().split('\n').find((line) => line.startsWith('guard ')) || '';
  assert.equal(guard, 'guard         settings hook not wired (no PreToolUse entry — re-merge the PreToolUse group, SubagentStop)');
});

test('doctor: a guard wired at 0.3.2 — PreToolUse and PreCompact only — is NOT wired, and the missing event is named', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const settings = join(proj, '.claude', 'settings.json');
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const snippet = JSON.parse(snippetFrom(written.stdout));

  const { PreToolUse, PreCompact } = snippet.hooks;
  writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse, PreCompact } }, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(missing SessionStart, SubagentStop\) — paste the snippet from rules --hooks\)/m, doctor());

  // The other two groups finish it — and the label lists all four.
  writeFileSync(settings, JSON.stringify(snippet, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\) · global: absent$/m, doctor());
});

test('doctor: a SessionStart matcher is read like any other — `compact` wires the handoff print, `startup` does not', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const settings = join(proj, '.claude', 'settings.json');
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const snippet = JSON.parse(snippetFrom(written.stdout));
  const withMatcher = (matcher) => JSON.stringify({
    hooks: { ...snippet.hooks, SessionStart: [{ ...snippet.hooks.SessionStart[0], matcher }] },
  }, null, 2);

  // The same list-or-regex rule the Bash matcher gets, tested against the
  // SOURCE this hook exists for: a list of names compared whole, anything else
  // an unanchored regex, and `""` / `"*"` everything.
  for (const matcher of ['compact', 'startup|compact', 'compact, resume', '*', '', '.*', 'com.', '^comp', 'act$']) {
    writeFileSync(settings, withMatcher(matcher));
    assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m, `matcher ${JSON.stringify(matcher)} covers compact`);
  }
  // An ABSENT matcher fires on every source — what the snippet prints since 1.7.3: the guard sweeps on every source and prints on compact and clear only.
  writeFileSync(settings, JSON.stringify({
    hooks: { ...snippet.hooks, SessionStart: [{ hooks: snippet.hooks.SessionStart[0].hooks }] },
  }, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\)/m, doctor());

  for (const matcher of ['startup', 'resume|clear', 'compac', 'compaction']) {
    writeFileSync(settings, withMatcher(matcher));
    assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(NOT wired \(SessionStart matcher is not compact\) — paste the snippet from rules --hooks\)/m, `matcher ${matcher} does not cover compact`);
  }
  writeFileSync(settings, withMatcher('('));
  assert.ok(doctor().includes('(NOT wired (SessionStart matcher "(" is not a valid regex) — paste the snippet from rules --hooks)'), doctor());
  writeFileSync(settings, withMatcher(null));
  assert.ok(doctor().includes('(NOT wired (SessionStart matcher is not a string) — paste the snippet from rules --hooks)'), doctor());
});

test('doctor: a 0.3.6 settings.json (the five events that existed then) reads as wired and names the two retired ones', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const doctor = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  const written = rulesIn(proj, dir, ['--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const snippet = JSON.parse(snippetFrom(written.stdout));

  // An operator who pasted the snippet at 0.3.6 and has not re-pasted it since
  // has the three groups 1.5.0 prints plus `PostToolUse` and `Stop`, which the
  // guard no longer serves: wired, with the two leftovers named for removal.
  const retired = [{ hooks: snippet.hooks.PreCompact[0].hooks }];
  writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify({ hooks: { ...snippet.hooks, PostToolUse: retired, Stop: retired } }, null, 2));
  assert.match(
    doctor(),
    /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop · PostToolUse, Stop wired but no longer used — remove them from your settings files\) · global: absent$/m,
    doctor(),
  );

  // Pasting the three-event snippet over it closes it.
  writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify(snippet, null, 2));
  assert.match(doctor(), /^hooks {9}project: v\d+\.\d+\.\d+\S* \(wired: PreToolUse, PreCompact, SessionStart, SubagentStop\) · global: absent$/m, doctor());
});

test('doctor reports the skill on its own line: absent, ours with a count, foreign', () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const skillDir = join(proj, '.claude', 'skills', 'omelette-test');
  mkdirSync(skillDir, { recursive: true });
  const skill = join(skillDir, 'SKILL.md');
  const run = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  assert.match(run(), /^skills {8}project: absent · global: absent$/m);
  writeFileSync(skill, MARKED_SKILL('0.0.1'));
  assert.match(run(), /^skills {8}project: v0\.0\.1 \(1\) \[run: omelette-fleet rules --agents\] · global: absent$/m);
  writeFileSync(skill, MARKED_SKILL(pkgVersion(ROOT)));
  assert.match(run(), /^skills {8}project: v\d+\.\d+\.\d+.* \(1\) · global: absent$/m, 'a current skill gets no refresh hint');
  writeFileSync(skill, '---\nname: mine\n---\n');
  assert.match(run(), /^skills {8}project: foreign \(no marker\) · global: absent$/m);
});

test('doctor reports the rules files: absent, ours with version, foreign', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  const run = () => spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } }).stdout;
  assert.match(run(), /^rules {9}project: absent · global: absent/m);
  writeFileSync(join(proj, '.claude', 'rules', 'omelette-fleet.md'), MARKED_RULES('0.0.1'));
  assert.match(run(), /^rules {9}project: v0\.0\.1 \[run: omelette-fleet rules\] · global: absent/m);
  writeFileSync(join(proj, '.claude', 'rules', 'omelette-fleet.md'), '# mine\n');
  assert.match(run(), /^rules {9}project: foreign \(no marker\) · global: absent/m);
});

test('doctor prints ONE next step — install, then the project files, then the wiring — and it is never a fault', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const gone = join(dir, 'no-such-cli');
  // Every unit disabled and no vendor binary anywhere: the units cannot be a
  // fault, so the exit code and the FAULT lines are only ever about `next`.
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({
    version: 1, units: { gemini: { enabled: false }, grok: { enabled: false }, codex: { enabled: false }, mistral: { enabled: false } },
  }));
  const doctor = () => cliIn(proj, dir, ['doctor'], { AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone });
  const nextLines = (out) => out.split('\n').filter((l) => l.startsWith('next'));

  // Nothing registered anywhere: the first thing to do is register the servers.
  const fresh = doctor();
  assert.equal(fresh.code, 0, fresh.out);
  assert.deepEqual(nextLines(fresh.out), ['next          omelette-fleet install']);

  // A registration that is not THIS clone's is not a registration of ours: the
  // step to take is still `install`, which would point it here.
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(dir, 'other-clone', 'servers', 'codex.mjs')] } },
  }));
  const elsewhere = doctor();
  assert.equal(elsewhere.code, 0, elsewhere.out);
  assert.deepEqual(nextLines(elsewhere.out), ['next          omelette-fleet install']);

  // Registered here, but this project has none of the managed files.
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(ROOT, 'servers', 'codex.mjs')] } },
  }));
  const unruled = doctor();
  assert.equal(unruled.code, 0, unruled.out);
  assert.deepEqual(nextLines(unruled.out), ['next          omelette-fleet rules --agents --hooks']);

  // A bare `rules` run leaves the agents, the skill and the guard behind — the
  // same command finishes the job, so the same line is the one to print.
  assert.equal(rulesIn(proj, dir, []).status, 0);
  const partly = doctor();
  assert.equal(partly.code, 0, partly.out);
  assert.deepEqual(nextLines(partly.out), ['next          omelette-fleet rules --agents --hooks']);

  // The files are there and the guard script is inert until settings.json calls it.
  const written = rulesIn(proj, dir, ['--agents', '--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const unwired = doctor();
  assert.equal(unwired.code, 0, unwired.out);
  assert.deepEqual(nextLines(unwired.out), ['next          merge the hooks snippet into .claude/settings.json (rules --hooks prints it)']);

  // A settings file wired the 0.3.2 way — PreToolUse and PreCompact only — is
  // still a step to take: the group that prints the handoff is not there.
  const { PreToolUse, PreCompact } = JSON.parse(snippetFrom(written.stdout)).hooks;
  writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse, PreCompact } }, null, 2));
  const halfWired = doctor();
  assert.equal(halfWired.code, 0, halfWired.out);
  assert.deepEqual(nextLines(halfWired.out), ['next          merge the hooks snippet into .claude/settings.json (rules --hooks prints it)']);

  // Wired: nothing is missing, so doctor says nothing about what to do next.
  const snippet = snippetFrom(written.stdout);
  writeFileSync(join(proj, '.claude', 'settings.json'), snippet);
  const done = doctor();
  assert.equal(done.code, 0, done.out);
  assert.deepEqual(nextLines(done.out), []);
  for (const r of [fresh, unruled, unwired, done]) {
    assert.doesNotMatch(r.out, /FAULT/, 'a missing next step is never a fault');
    assert.match(r.out, /No faults in units that are both enabled and registered\./);
  }
});

test('doctor: the next step carries the prefix it was asked about, and a FOREIGN managed file gets a step of its own', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const gone = join(dir, 'no-such-cli');
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({
    version: 1, units: { gemini: { enabled: false }, grok: { enabled: false }, codex: { enabled: false }, mistral: { enabled: false } },
  }));
  const doctor = (args = []) => cliIn(proj, dir, ['doctor', ...args], { AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone });
  const nextLines = (out) => out.split('\n').filter((l) => l.startsWith('next'));

  // A non-default prefix is what doctor LOOKED for, so it has to be what the
  // install line it prints would register — `omelette-fleet install` alone
  // would register `omelette-*` and leave `review-*` exactly as missing.
  assert.deepEqual(nextLines(doctor(['--prefix', 'review']).out), ['next          omelette-fleet install --prefix review']);
  assert.deepEqual(nextLines(doctor().out), ['next          omelette-fleet install'], 'the default prefix is not spelled out');

  // Registered here, and a rules file at that path that is NOT ours: `rules
  // --agents --hooks` would refuse it, so suggesting it sends the operator into
  // a refusal. Name the situation and the flag that resolves it instead.
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    mcpServers: { 'omelette-codex': { command: 'node', args: [join(ROOT, 'servers', 'codex.mjs')] } },
  }));
  mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  writeFileSync(join(proj, '.claude', 'rules', 'omelette-fleet.md'), '# somebody else wrote this\n');
  const foreign = doctor();
  assert.equal(foreign.code, 0, foreign.out);
  assert.match(foreign.out, /^rules {9}project: foreign \(no marker\)/m, 'sanity: the file really reads as foreign');
  assert.deepEqual(nextLines(foreign.out), [
    'next          a managed file has no omelette-fleet marker (.claude/rules/omelette-fleet.md) — inspect it, then `omelette-fleet rules --agents --hooks --force` replaces it',
  ]);
  mkdirSync(join(proj, '.claude', 'hooks'));
  writeFileSync(join(proj, '.claude', 'hooks', 'omelette-guard.mjs'), 'mine\n');
  assert.deepEqual(nextLines(doctor().out), [
    'next          managed files have no omelette-fleet marker (.claude/rules/omelette-fleet.md, .claude/hooks/omelette-guard.mjs) — inspect them, then `omelette-fleet rules --agents --hooks --force` replaces them',
  ], 'the command takes both');
  rmSync(join(proj, '.claude', 'hooks'), { recursive: true });

  // A SYMLINK at a managed path is a third state again: `rules` refuses to
  // write through one at all — before the marker is even read, and `--force`
  // refuses it too — so the step is to remove the link, not to force past it.
  if (symlinksWork) {
    const rules = join(proj, '.claude', 'rules', 'omelette-fleet.md');
    rmSync(rules);
    symlinkSync(join(dir, 'elsewhere.md'), rules);
    writeFileSync(join(dir, 'elsewhere.md'), '# somewhere else entirely\n');
    const linked = doctor();
    assert.equal(linked.code, 0, linked.out);
    assert.deepEqual(nextLines(linked.out), [
      `next          ${realpathSync(proj)}/.claude/rules/omelette-fleet.md is a symlink — omelette-fleet refuses to manage it; remove the link, then rules --agents --hooks`,
    ]);
  }
});

test('a PRERELEASE marker next to the same release reads as behind, in doctor and in update --check', () => {
  const dir = home();
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  mkdirSync(join(proj, '.claude', 'agents'), { recursive: true });
  const installed = pkgVersion(ROOT);
  const rules = (v) => MARKED_RULES(v, 'old\n');
  const agent = (v) => MARKED_AGENT(v, 'omelette-coder');
  const rulesPath = join(proj, '.claude', 'rules', 'omelette-fleet.md');
  // compareSemver ignores the prerelease tail, so 0.3.0-rc.1 and 0.3.0 compare
  // EQUAL: only "the marker is not this install's string" catches it.
  writeFileSync(rulesPath, rules(`${installed}-rc.1`));
  for (const f of ['omelette-coder.md', 'omelette-coder-medium.md', 'omelette-coder-hard.md', 'omelette-tester.md', 'omelette-reviewer.md']) writeFileSync(join(proj, '.claude', 'agents', f), agent(`${installed}-rc.1`));
  const d = spawnSync(process.execPath, [BIN, 'doctor'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS } });
  assert.ok(d.stdout.includes(`project: v${installed}-rc.1 [run: omelette-fleet rules]`), d.stdout);
  assert.match(d.stdout, /^agents {8}project: v.*-rc\.1 \(5\) \[run: omelette-fleet rules --agents\]/m);

  // …and the same file under an npm-kind install of exactly that release is hinted, not rewritten.
  const pkgRoot = mkdtempSync(join(tmpdir(), 'omelette-npm-pre-'));
  writeFileSync(join(pkgRoot, 'package.json'), JSON.stringify({ name: 'omelette-fleet', version: '0.9.0' }, null, 2));
  writeFileSync(rulesPath, rules('0.9.0-rc.1'));
  const u = spawnSync(process.execPath, [BIN, 'update', '--check'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, OMELETTE_PKG_ROOT: pkgRoot } });
  assert.equal(u.status, 0, u.stderr);
  assert.match(u.stdout, /rules file .*omelette-fleet\.md is v0\.9\.0-rc\.1 \(this install is v0\.9\.0\) — refresh: omelette-fleet rules/);
  assert.equal(readFileSync(rulesPath, 'utf8'), rules('0.9.0-rc.1'), 'a hint is never a rewrite');
});

test('update --check: a scope with one FOREIGN agent file gets no refresh hint, and one path in both scopes is hinted once', () => {
  const dir = home();
  // HOME is the project too, so <cwd>/.claude and ~/.claude are the SAME path:
  // two scopes, one file, and the hint must not be printed twice.
  const rulesPath = join(dir, '.claude', 'rules', 'omelette-fleet.md');
  mkdirSync(join(dir, '.claude', 'rules'), { recursive: true });
  mkdirSync(join(dir, '.claude', 'agents'), { recursive: true });
  writeFileSync(rulesPath, MARKED_RULES('0.0.1', 'old\n'));
  // A mixed scope: one file of ours (stale) next to one that is not ours at all.
  // A refresh hint here would send the operator at a command that then refuses.
  writeFileSync(join(dir, '.claude', 'agents', 'omelette-coder.md'), '---\nname: mine\n---\n');
  writeFileSync(join(dir, '.claude', 'agents', 'omelette-tester.md'), MARKED_AGENT('0.0.1', 'omelette-tester'));
  const pkgRoot = mkdtempSync(join(tmpdir(), 'omelette-npm-hints-'));
  writePkg(pkgRoot, '0.2.0');
  const r = cli(['update', '--check'], { dir, env: { OMELETTE_PKG_ROOT: pkgRoot } });
  assert.equal(r.code, 0, r.err);
  const hints = r.out.split('\n').filter((l) => /^rules file /.test(l));
  assert.equal(hints.length, 1, `one file, one hint — got:\n${hints.join('\n')}`);
  assert.doesNotMatch(hints[0], /--global/, 'the project scope names the plain command');
  assert.doesNotMatch(r.out, /agent files under /, 'a scope that is partly foreign is not hinted for refresh');
});

test('update --check mentions a rules file whose marker is behind, and never rewrites it', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  mkdirSync(join(proj, '.claude', 'agents'), { recursive: true });
  const rulesPath = join(proj, '.claude', 'rules', 'omelette-fleet.md');
  writeFileSync(rulesPath, MARKED_RULES('0.0.1', 'old\n'));
  const agentText = (v) => MARKED_AGENT(v, 'omelette-coder');
  const agentPaths = ['omelette-coder.md', 'omelette-tester.md'].map((f) => join(proj, '.claude', 'agents', f));
  for (const p of agentPaths) writeFileSync(p, agentText('0.0.1'));
  const r = spawnSync(process.execPath, [BIN, 'update', '--check'], { cwd: proj, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, OMELETTE_PKG_ROOT: fx.clone } });
  assert.match(r.stdout, /rules file .*omelette-fleet\.md is v0\.0\.1 \(this install is v0\.1\.0\) — refresh: omelette-fleet rules/);
  // one line per SCOPE for the agent files, not one per file
  assert.match(r.stdout, /agent files under .*\.claude\/agents are v0\.0\.1 \(this install is v0\.1\.0\) — refresh: omelette-fleet rules --agents/);
  assert.equal((r.stdout.match(/agent files under /g) || []).length, 1);
  assert.equal(readFileSync(rulesPath, 'utf8'), MARKED_RULES('0.0.1', 'old\n'));
  for (const p of agentPaths) assert.equal(readFileSync(p, 'utf8'), agentText('0.0.1'));
});

// ─── core/client.mjs, driven directly: the transport's own failure modes ─────

test('client: a JSON-RPC error reply is a REJECTION, never a silent empty success', async () => {
  const dir = home();
  const boom = fakeServer(dir, 'boom.mjs', [
    'if (m.id === 1) send({ jsonrpc: "2.0", id: 1, result: INIT });',
    'else if (m.id === 2) send({ jsonrpc: "2.0", id: 2, result: { tools: TOOLS } });',
    'else send({ jsonrpc: "2.0", id: 3, error: { code: -32603, message: "tool exploded" } });',
  ].join('\n'));
  await assert.rejects(
    callUnitServer({ serverPath: boom, tool: 't', timeoutS: 20 }),
    /server error on tools\/call: tool exploded \(code -32603\)/,
  );
  // …and the same for the earlier requests.
  const early = fakeServer(dir, 'early.mjs', 'send({ jsonrpc: "2.0", id: m.id, error: { message: "no handshake" } });');
  await assert.rejects(callUnitServer({ serverPath: early, tool: 't', timeoutS: 20 }), /server error on initialize: no handshake/);
});

test('client: a child that exits after tools/list fails at once, not after the timeout', async () => {
  const dir = home();
  const quitter = fakeServer(dir, 'quit.mjs', [
    'if (m.id === 1) send({ jsonrpc: "2.0", id: 1, result: INIT });',
    'else if (m.id === 2) send({ jsonrpc: "2.0", id: 2, result: { tools: TOOLS } });',
    'else process.exit(7);',
  ].join('\n'));
  const t0 = Date.now();
  await assert.rejects(callUnitServer({ serverPath: quitter, tool: 't', timeoutS: 30 }), /server exited early \(code 7\)/);
  assert.ok(Date.now() - t0 < 5000, 'must not wait out the timeout');
});

test('client: a server that dies BEFORE tools/list fails the call at once too', async () => {
  const dir = home();
  // The other half of the same guard: whichever of exit / stdin-close arrives
  // first must fail the request instead of leaving it to the timeout.
  const bailer = fakeServer(dir, 'bail.mjs', 'if (m.id === 1) { send({ jsonrpc: "2.0", id: 1, result: INIT }); process.exit(0); }');
  const t0 = Date.now();
  await assert.rejects(
    callUnitServer({ serverPath: bailer, tool: 't', timeoutS: 30 }),
    /server (exited early|stdin failed|closed its stdin)/,
  );
  assert.ok(Date.now() - t0 < 5000, 'must not wait out the timeout');
});

test('client: an absurd timeout is clamped instead of overflowing into an instant false timeout', async () => {
  const dir = home();
  const good = fakeServer(dir, 'good.mjs', [
    'if (m.id === 1) send({ jsonrpc: "2.0", id: 1, result: INIT });',
    'else if (m.id === 2) send({ jsonrpc: "2.0", id: 2, result: { tools: TOOLS } });',
    'else send({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: "hello" }] } });',
  ].join('\n'));
  // 1e12 s overflows Node's int32 timer and used to fire on the next tick.
  const r = await callUnitServer({ serverPath: good, tool: 't', timeoutS: 1e12 });
  assert.equal(r.text, 'hello');
  assert.equal(r.isError, false);
  assert.equal(MAX_TIMEOUT_S, 86400);
});

test('the cancel key reaches `set` and `show` with no CLI change — it comes from KEY_SCHEMA', () => {
  const dir = home();
  assert.match(cli(['show', 'grok'], { dir }).out, /^\s+cancel\s+finish\s+default$/m);
  const s = cli(['set', 'grok.cancel=kill'], { dir });
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /grok\.cancel\s+finish \[default\] → kill \[file\]/);
  assert.match(cli(['show', 'grok'], { dir }).out, /^\s+cancel\s+kill\s+file$/m);
  const bad = cli(['set', 'grok.cancel=maybe'], { dir });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /invalid value for grok\.cancel/);
});

// ─── results ─────────────────────────────────────────────────────────────────

test('results: the last ten across the fleet, newest first, with the unit named', () => {
  const dir = home();
  spoolResult(dir, 'codex', {
    resultId: '20260908T142501Z-1-1', tool: 'codex_code_review', model: 'gpt-6-astra', effort: 'xhigh',
    startedAt: '2026-09-08T14:25:01.000Z', endedAt: '2026-09-08T14:43:02.000Z', durationMs: 1081000,
    status: 'ok', partial: false, detached: false, cwd: '/tmp/p', promptPreview: 'review it', text: 'THE REVIEW',
  });
  spoolResult(dir, 'grok', {
    resultId: '20260908T150000Z-1-1', tool: 'grok_research',
    startedAt: '2026-09-08T15:00:00.000Z', endedAt: '2026-09-08T15:00:42.000Z', durationMs: 42,
    status: 'cancelled', partial: true, detached: true, promptPreview: 'x', text: 'HALF AN ANSWER',
  });

  const r = cli(['results'], { dir });
  assert.equal(r.code, 0, r.err);
  const lines = r.out.trim().split('\n');
  assert.deepEqual(lines, [
    '20260908T150000Z-1-1  grok  grok_research  cancelled partial detached  42ms  2026-09-08T15:00:00.000Z  (no cwd)  "x"',
    '20260908T142501Z-1-1  codex  codex_code_review  ok  1081000ms  2026-09-08T14:25:01.000Z  /tmp/p  "review it"',
  ]);

  const one = cli(['results', 'codex'], { dir });
  assert.equal(one.code, 0);
  assert.equal(one.out.trim().split('\n').length, 1);

  const file = cli(['results', 'codex', '20260908T142501Z-1-1'], { dir });
  assert.equal(file.code, 0);
  assert.match(file.out, /^---\nunit: codex\n/);
  assert.match(file.out, /\nstatus: ok\n/);
  assert.match(file.out, /\nTHE REVIEW\n$/);

  const p = cli(['results', 'codex', '20260908T142501Z-1-1', '--path'], { dir });
  assert.equal(p.out.trim(), join(dir, 'results', 'codex', '20260908T142501Z-1-1.md'));
  assert.equal(cli(['results', '--path'], { dir }).out.trim().split('\n').length, 2);
});

test('results: an empty spool is not a fault; an unknown unit and a bad id are', () => {
  const dir = home();
  const empty = cli(['results'], { dir });
  assert.equal(empty.code, 0);
  assert.match(empty.out, /no results spooled yet/);

  const badUnit = cli(['results', 'nope'], { dir });
  assert.equal(badUnit.code, 1);
  assert.match(badUnit.err, /unknown unit "nope"/);

  const badId = cli(['results', 'codex', 'not-an-id'], { dir });
  assert.equal(badId.code, 1);
  assert.match(badId.err, /is not a result id/);

  const missing = cli(['results', 'codex', '20260908T142501Z-1-9'], { dir });
  assert.equal(missing.code, 1);
  assert.match(missing.err, /no spooled result/);

  assert.equal(cli(['results', 'codex', '20260908T142501Z-1-9', 'extra'], { dir }).code, 1);
  assert.equal(cli(['results', '--nope'], { dir }).code, 1);
  assert.equal(existsSync(join(dir, 'results')), false, 'reading never creates the spool');
});

test('results: one id and no unit is looked up across the fleet', () => {
  const dir = home();
  // What a reader has in hand is the id off a listing line or a status feed —
  // the unit it came from is one more thing to remember, and the id says it.
  spoolResult(dir, 'grok', {
    resultId: '20260908T150000Z-1-1', tool: 'grok_research',
    startedAt: '2026-09-08T15:00:00.000Z', endedAt: '2026-09-08T15:00:42.000Z', durationMs: 42,
    status: 'ok', promptPreview: 'x', text: 'HALF AN ANSWER',
  });

  const found = cli(['results', '20260908T150000Z-1-1'], { dir });
  assert.equal(found.code, 0, found.err);
  assert.match(found.out, /^---\nunit: grok\n/);
  assert.match(found.out, /\nHALF AN ANSWER\n$/);

  const p = cli(['results', '20260908T150000Z-1-1', '--path'], { dir });
  assert.equal(p.out.trim(), join(dir, 'results', 'grok', '20260908T150000Z-1-1.md'));

  const missing = cli(['results', '20260908T142501Z-9-9'], { dir });
  assert.equal(missing.code, 1);
  assert.match(missing.err, /no spooled result "20260908T142501Z-9-9" in any unit/);
  // A unit is still a unit, and a positional that is neither is still an error.
  assert.equal(cli(['results', 'grok'], { dir }).code, 0);
  assert.match(cli(['results', 'nope'], { dir }).err, /unknown unit "nope"/);
});

test('results: the model the runtime filed a result under survives the read, parentheses and all', () => {
  const dir = home();
  // Exactly what core/unit.mjs writes for a unit that leaves the choice to its
  // CLI. The parentheses and the space are the kind of value a stricter header
  // parser would mangle, and both readers must show the operator the same one.
  spoolResult(dir, 'grok', {
    resultId: '20260908T142501Z-1-4', tool: 'grok_research', model: '(vendor default)', effort: '',
    startedAt: '2026-09-08T14:25:01.000Z', endedAt: '2026-09-08T14:25:42.000Z', durationMs: 41000,
    status: 'ok', partial: false, detached: false, cwd: '', promptPreview: 'x', text: 'AN ANSWER',
  });
  const r = cli(['results', 'grok', '20260908T142501Z-1-4'], { dir });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\nmodel: \(vendor default\)\n/);
});

test('doctor prints the results budget in the unit it was written in — B, KB, MB', () => {
  const dir = home();
  const fake = fakeBin(dir);
  const vendors = { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake, VIBE_BIN: join(dir, 'no-such-vibe') };
  // codex's `results` line, the one its spool path names.
  const budget = () => cli(['doctor'], { dir, env: vendors }).out.split('\n').find((l) => l.startsWith('  results     ') && l.includes(join('results', 'codex')));

  assert.match(budget(), / · max 50 MB$/, 'the default, unchanged');
  for (const [bytes, shown] of [[1048576, '1 MB'], [524288, '512 KB'], [1024, '1 KB'], [1000, '1000 B'], [1, '1 B']]) {
    assert.equal(cli(['set', `codex.resultsMaxBytes=${bytes}`], { dir }).code, 0);
    assert.match(budget(), new RegExp(` · max ${shown}$`), `${bytes} bytes reads as ${shown}`);
  }
});

test('results is in the usage and has its own help page; doctor names the spool per unit', () => {
  const dir = home();
  assert.match(cli(['--help'], { dir }).out, /omelette-fleet results/);
  const h = cli(['help', 'results'], { dir });
  assert.equal(h.code, 0);
  assert.match(h.out, /omelette-fleet results \[<unit>\] \[<id>\] \[--path\]/);

  const fake = fakeBin(dir);
  const vendors = { AGY_BIN: fake, GROK_BIN: fake, CODEX_BIN: fake };
  const d = cli(['doctor'], { dir, env: vendors });
  assert.match(d.out, /^ {2}results {5}.+ · keep 50 · max 50 MB$/m);
  assert.ok(d.out.includes(join(dir, 'results', 'codex')));
  assert.match(d.out, /^\s+resultsKeep\s+50\s+default$/m, 'and the key is in the config table like every other');

  assert.equal(cli(['set', 'codex.results=false'], { dir }).code, 0);
  assert.match(cli(['doctor'], { dir, env: vendors }).out, /^ {2}results {5}\(disabled in config\)/m);
});

test('results --stats: one row per unit and a total, tokens only where every call reported them', () => {
  const dir = home();
  spoolResult(dir, 'codex', {
    resultId: '20260908T142501Z-1-1', tool: 'codex_code_review', model: 'gpt-6-astra', effort: 'xhigh',
    startedAt: '2026-09-08T14:25:01.000Z', endedAt: '2026-09-08T15:26:03.000Z', durationMs: 3662000,
    status: 'ok', partial: false, detached: false, cwd: '/tmp/p', promptPreview: 'review it',
    usage: { input: 60835, cachedInput: 45312, output: 236, reasoning: 103 }, text: 'THE REVIEW',
  });
  spoolResult(dir, 'codex', {
    resultId: '20260908T142501Z-1-2', tool: 'codex_research',
    startedAt: '2026-09-08T15:30:00.000Z', endedAt: '2026-09-08T15:30:01.000Z', durationMs: 1000,
    status: 'error', partial: false, detached: false, promptPreview: 'x', text: 'Error: nope',
  });
  spoolResult(dir, 'grok', {
    resultId: '20260908T150000Z-1-1', tool: 'grok_research',
    startedAt: '2026-09-08T15:00:00.000Z', endedAt: '2026-09-08T15:01:22.000Z', durationMs: 82000,
    status: 'cancelled', partial: true, detached: false, promptPreview: 'x',
    usage: { input: 7, output: 3 }, text: 'HALF AN ANSWER',
  });

  const r = cli(['results', '--stats'], { dir });
  assert.equal(r.code, 0, r.err);
  const lines = r.out.trim().split('\n');
  assert.equal(lines.length, 4, 'the header, the two units that have records, and the total — gemini has none');
  assert.match(lines[0], /^unit +calls +ok\/error\/cancelled +partial +wall +spool +tokens in \/ out$/);
  assert.match(lines[1], /^grok +1 +0\/0\/1 +1 +1m 22s +\d+ [KM]?B +7 \/ 3$/);
  assert.match(lines[2], /^codex +2 +1\/1\/0 +0 +1h 1m 3s +\d+ [KM]?B +n\/a \(1 of 2 calls reported\)$/);
  assert.match(lines[3], /^total +3 +1\/1\/1 +1 +1h 2m 25s +\d+ [KM]?B +n\/a \(2 of 3 calls reported\)$/);

  const one = cli(['results', '--stats', 'codex'], { dir });
  assert.equal(one.code, 0, one.err);
  const only = one.out.trim().split('\n');
  assert.equal(only.length, 3, 'the header, codex, and a total of codex');
  assert.match(only[1], /^codex +2 /);
  assert.match(only[2], /^total +2 /);

  // The listing is untouched by the new flag.
  assert.equal(cli(['results'], { dir }).out.trim().split('\n').length, 3);
});

test('results --stats: an empty spool prints `no results`; an id and --path are usage errors', () => {
  const dir = home();
  const empty = cli(['results', '--stats'], { dir });
  assert.equal(empty.code, 0);
  assert.equal(empty.out.trim(), 'no results');
  assert.equal(existsSync(join(dir, 'results')), false, 'counting never creates the spool');

  spoolResult(dir, 'grok', {
    resultId: '20260908T150000Z-1-1', tool: 'grok_research',
    startedAt: '2026-09-08T15:00:00.000Z', endedAt: '2026-09-08T15:00:42.000Z', durationMs: 42000,
    status: 'ok', partial: false, detached: false, promptPreview: 'x', text: 'x',
  });

  const withId = cli(['results', '--stats', '20260908T150000Z-1-1'], { dir });
  assert.equal(withId.code, 1);
  assert.match(withId.err, /--stats reports on a unit, not on one result/);

  const withPath = cli(['results', '--stats', '--path'], { dir });
  assert.equal(withPath.code, 1);
  assert.match(withPath.err, /--path prints the paths of a listing/);

  assert.equal(cli(['results', '--stats', 'nope'], { dir }).code, 1);

  // A unit with no records is not a row; one with records is, and so is a
  // call that reported no tokens at all.
  const rows = cli(['results', '--stats'], { dir }).out.trim().split('\n');
  assert.equal(rows.length, 3);
  assert.match(rows[1], /^grok +1 +1\/0\/0 +0 +42s +\d+ [KM]?B +n\/a \(0 of 1 call reported\)$/);

  assert.match(cli(['help', 'results'], { dir }).out, /--stats prints what the spool cost/);
});

test('results --stats --since: a window of <n>h / <n>d or a date, measured on startedAt', () => {
  const dir = home();
  const now = Date.now();
  const at = (hoursAgo) => new Date(now - hoursAgo * 3600 * 1000).toISOString();
  const rec = (id, startedAt) => ({
    resultId: id, tool: 'grok_research', startedAt, endedAt: startedAt, durationMs: 1000,
    status: 'ok', partial: false, detached: false, promptPreview: 'x', usage: { input: 5, output: 5 }, text: 'x',
  });
  spoolResult(dir, 'grok', rec('20260908T150000Z-1-1', at(23)));
  spoolResult(dir, 'grok', rec('20260908T150000Z-1-2', at(25)));

  const day = cli(['results', '--stats', '--since', '24h'], { dir });
  assert.equal(day.code, 0, day.err);
  const lines = day.out.trim().split('\n');
  assert.match(lines[0], /^since 20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d\d\dZ$/, 'the window it actually used');
  assert.match(lines[2], /^grok +1 +1\/0\/0 +0 +1s +\d+ [KM]?B +5 \/ 5$/, '23h in, 25h out');
  assert.match(lines[3], /^total +1 /);

  assert.match(cli(['results', '--stats', '--since=7d'], { dir }).out, /^grok +2 /m);
  assert.match(cli(['results', '--stats', '--since', '2000-01-01'], { dir }).out, /^grok +2 /m);
  assert.match(cli(['results', '--stats', '--since', '2026-09-08T00:00:00.000Z'], { dir }).out, /^grok +/m);

  const future = cli(['results', '--stats', '--since', '2999-01-01'], { dir });
  assert.equal(future.code, 0, 'a window with nothing in it is an answer, not a fault');
  assert.match(future.out, /^no results$/m);

  for (const bad of ['yesterday', '24', '3w', '2026-13-40', '']) {
    const r = cli(['results', '--stats', '--since', bad], { dir });
    assert.equal(r.code, 1, JSON.stringify(bad));
    assert.equal(r.out, '', 'nothing is printed for a window nobody can read');
    assert.match(r.err, /^omelette-fleet results: --since /);
  }
  assert.equal(cli(['results', '--stats', '--since'], { dir }).code, 1, '--since needs a value');

  const strayed = cli(['results', '--since', '24h'], { dir });
  assert.equal(strayed.code, 1);
  assert.match(strayed.err, /--since is only for --stats/);

  assert.match(cli(['help', 'results'], { dir }).out, /--since 24h/);
});

/** A doctor run inside one project, with the fleet home and HOME under our control. */
const doctorIn2 = (proj, dir, env = {}) => spawnSync(process.execPath, [BIN, 'doctor'], {
  cwd: proj, encoding: 'utf8',
  env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, ...env },
}).stdout;

test('set handoff.<key> edits the top-level block, show prints it, and a bad value is refused', () => {
  const dir = home();
  const s = cli(['set', 'handoff.enabled=off'], { dir });
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /handoff\.enabled\s+true \[default\] → false \[file\]/);
  assert.match(s.out, /rules --hooks/, 'a changed setting is only in the guard after a re-render');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')).handoff, { enabled: false });

  const shown = cli(['show', 'handoff'], { dir });
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^handoff$/m);
  assert.match(shown.out, /^\s+enabled\s+false\s+file$/m);
  assert.doesNotMatch(shown.out, /^codex$/m, 'show handoff shows the block and nothing else');
  assert.match(cli(['show'], { dir }).out, /^handoff$/m, 'a bare show lists it after the agents');
  assert.doesNotMatch(cli(['show', 'codex'], { dir }).out, /^handoff$/m);

  // A bad value and the shape are refused, and nothing is written.
  const before = readFileSync(join(dir, 'fleet.config.json'), 'utf8');
  for (const [assignment, message] of [
    ['handoff.enabled=maybe', /invalid value for handoff\.enabled: "maybe" — expected true \| false/],
    ['handoff.nudgeAt=80', /unknown key "nudgeAt" for the handoff block — known keys: enabled$/m],
    ['handoff=90', /"handoff=90" is not handoff\.<key>=<value>/],
    ['handoff.a.b=1', /"handoff\.a\.b=1" is not handoff\.<key>=<value>/],
  ]) {
    const r = cli(['set', assignment], { dir });
    assert.equal(r.code, 1, assignment);
    assert.match(r.err, message, assignment);
  }
  assert.equal(readFileSync(join(dir, 'fleet.config.json'), 'utf8'), before, 'a refusal writes nothing');
  const bad = cli(['show', 'nope'], { dir });
  assert.match(bad.err, /unknown unit "nope"/);
});

test('set contract=short round-trips, show lists the fleet block, and a bad value is refused', () => {
  const dir = home();
  const s = cli(['set', 'contract=short'], { dir });
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /^contract {2}auto \[default\] → short \[file\]$/m, s.out);
  assert.match(s.out, /restart Claude Code/, 'a server reads it when it STARTS');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')), { version: 1, contract: 'short' });

  const shown = cli(['show', 'fleet'], { dir });
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^fleet$/m);
  assert.match(shown.out, /^\s+contract\s+short\s+file$/m);
  assert.match(shown.out, /^\s+updateCheck\s+true\s+default$/m);
  assert.doesNotMatch(shown.out, /^codex$/m, 'show fleet shows the block and nothing else');
  assert.match(cli(['show'], { dir }).out, /^fleet$/m, 'a bare show lists it too');
  assert.doesNotMatch(cli(['show', 'codex'], { dir }).out, /^fleet$/m);

  // The other top-level key comes with the same door, and a unit key still
  // goes where it always went — one command may carry both.
  const both = cli(['set', 'updateCheck=false', 'codex.timeoutS=42'], { dir });
  assert.equal(both.code, 0, both.err);
  assert.match(both.out, /^updateCheck {2}true \[default\] → false \[file\]$/m);
  assert.match(both.out, /^codex\.timeoutS {2}600 \[default\] → 42 \[file\]$/m);
  const written = JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8'));
  assert.equal(written.contract, 'short', 'the earlier key survived the merge');
  assert.equal(written.updateCheck, false);
  assert.equal(written.units.codex.timeoutS, 42);

  // Refusals: the enum, a dotted form that is a unit path, and a bare key
  // that is not a fleet key at all. Nothing is written by any of them.
  const before = readFileSync(join(dir, 'fleet.config.json'), 'utf8');
  for (const [assignment, message] of [
    ['contract=loud', /invalid value for contract: "loud" — expected auto \| full \| short/],
    ['contract=', /invalid value for contract: "" — expected auto \| full \| short/],
    ['contract.mode=short', /unknown unit "contract"/],
    ['nosuchkey=1', /"nosuchkey=1" is not <key>=<value>/],
  ]) {
    const r = cli(['set', assignment], { dir });
    assert.equal(r.code, 1, assignment);
    assert.match(r.err, message, assignment);
  }
  assert.equal(readFileSync(join(dir, 'fleet.config.json'), 'utf8'), before, 'a refusal writes nothing');

  // The block name is in the two help pages that list what they accept.
  assert.match(cli(['show', '--help'], { dir }).out, /fleet/);
  assert.match(cli(['set', '--help'], { dir }).out, /contract/);
  assert.match(cli(['show', 'nope'], { dir }).err, /unknown unit "nope"/);
});

test('doctor prints the handoff line from the RENDERED guard, not from the config', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  assert.equal(rulesIn(proj, dir, ['--hooks']).status, 0);
  // No ledger yet: the hook is installed and has nothing to stamp.
  assert.match(doctorIn2(proj, dir),
    /^handoff {7}stamp and print on · ledgers: none \(nothing to stamp — omelette-fleet ledger open <plan> starts one\)$/m,
    doctorIn2(proj, dir));
  // One ledger, and it is counted.
  mkdirSync(join(proj, '.omelette'));
  writeFileSync(join(proj, '.omelette', 'ledger-0.3.4.md'), '# ledger\n');
  assert.match(doctorIn2(proj, dir), /^handoff {7}stamp and print on · ledgers: 1$/m);

  // The line reads the RENDERED value: a `set` that was never re-rendered is
  // visible as the old value, which is the whole point of reading it back.
  assert.equal(cli(['set', 'handoff.enabled=false'], { dir }).code, 0);
  assert.match(doctorIn2(proj, dir), /^handoff {7}stamp and print on · ledgers: 1$/m, 'still the rendered switch');
  assert.equal(rulesIn(proj, dir, ['--hooks']).status, 0);
  assert.match(doctorIn2(proj, dir), /^handoff {7}stamp and print off \(handoff\.enabled=false\) · ledgers: 1$/m, 'and off after the re-render');
});

test('doctor: handoff.enabled=false says stamp and print are off, and the line sits above the mcp timeout block', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  mkdirSync(join(proj, '.omelette'));
  writeFileSync(join(proj, '.omelette', 'ledger-a.md'), '# a\n');
  writeFileSync(join(proj, '.omelette', 'ledger-b.md'), '# b\n');
  assert.equal(cli(['set', 'handoff.enabled=false'], { dir }).code, 0);
  assert.equal(rulesIn(proj, dir, ['--hooks']).status, 0);
  const out = doctorIn2(proj, dir);
  assert.match(out, /^handoff {7}stamp and print off \(handoff\.enabled=false\) · ledgers: 2$/m, out);
  const lines = out.split('\n');
  assert.ok(lines.findIndex((l) => l.startsWith('handoff ')) > lines.findIndex((l) => l.startsWith('hooks ')), out);
  assert.ok(lines.findIndex((l) => l.startsWith('handoff ')) < lines.findIndex((l) => l.startsWith('mcp timeout')), out);
});

test('doctor prints no handoff line when no guard of ours carries the block', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  // No guard at all.
  assert.doesNotMatch(doctorIn2(proj, dir), /^handoff /m);
  // A guard that is not ours.
  mkdirSync(join(proj, '.claude', 'hooks'), { recursive: true });
  writeFileSync(join(proj, '.claude', 'hooks', 'omelette-guard.mjs'), '// my own hook\nconst HANDOFF_CONFIG = {"threshold":50};\n');
  assert.doesNotMatch(doctorIn2(proj, dir), /^handoff /m, 'a marker is the only proof of ownership');
  // A guard of ours from before the block existed: the hooks line already asks
  // for a refresh, and inventing a value it does not carry would be the one
  // thing reading it back exists to prevent.
  writeFileSync(join(proj, '.claude', 'hooks', 'omelette-guard.mjs'), MARKED_HOOK('0.3.3'));
  const out = doctorIn2(proj, dir);
  assert.doesNotMatch(out, /^handoff /m, out);
  assert.match(out, /^hooks {9}project: v0\.3\.3 /m, out);
});

test('doctor says so when the handoff line came from the GLOBAL guard rather than the project one', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  // A 0.3.3-era project guard: ours by its marker, and carrying no rendered
  // handoff block. handoffReport falls through to the global guard — and a
  // switch the operator reads here is one they would have to change with
  // `rules --global --hooks`, so the line has to name whose value it is.
  mkdirSync(join(proj, '.claude', 'hooks'), { recursive: true });
  writeFileSync(join(proj, '.claude', 'hooks', 'omelette-guard.mjs'), MARKED_HOOK('0.3.3'));
  assert.equal(rulesIn(proj, dir, ['--global', '--hooks']).status, 0);
  assert.match(
    doctorIn2(proj, dir),
    /^handoff {7}stamp and print on · ledgers: none \(nothing to stamp — omelette-fleet ledger open <plan> starts one\) · the project guard carries no handoff block — showing the global guard's values$/m,
    doctorIn2(proj, dir),
  );

  // The project's own guard, re-rendered, carries the block: the value is this
  // project's and the suffix goes away.
  assert.equal(rulesIn(proj, dir, ['--hooks', '--force']).status, 0);
  const own = doctorIn2(proj, dir);
  assert.match(own, /^handoff {7}stamp and print on · ledgers: none \(nothing to stamp — omelette-fleet ledger open <plan> starts one\)$/m, own);
  assert.doesNotMatch(own, /showing the global guard/, own);
});

test('doctor says which contract a unit server started here would send', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  // `doctor` reports its own `process.cwd()`, which is the RESOLVED path:
  // `/var/folders/…` is a symlink to `/private/var/folders/…` on macOS.
  const quoted = realpathSync(proj).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Nothing installed in either scope: the full contract, and the line names
  // the directory that was looked in — the one thing to check when it is not
  // the answer you expected.
  assert.match(doctorIn2(proj, dir), new RegExp(`^contract {6}full \\(no rules file in ${quoted}\\)$`, 'm'), doctorIn2(proj, dir));

  // The project's own rendered file.
  assert.equal(rulesIn(proj, dir).status, 0);
  assert.match(doctorIn2(proj, dir), /^contract {6}short \(rules installed here\)$/m);

  // A project with none of its own reads the global scope.
  const other = join(dir, 'other'); mkdirSync(other);
  assert.match(doctorIn2(other, dir), /^contract {6}full \(no rules file in /m);
  assert.equal(rulesIn(other, dir, ['--global']).status, 0);
  assert.match(doctorIn2(other, dir), /^contract {6}short \(rules installed globally\)$/m);

  // The config key overrides the lookup, and the reason says so rather than
  // leaving an operator to wonder why the file they installed did nothing.
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, contract: 'full' }));
  assert.match(doctorIn2(proj, dir), /^contract {6}full \(contract=full\)$/m);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, contract: 'short' }));
  assert.match(doctorIn2(other, dir), /^contract {6}short \(contract=short\)$/m);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, contract: 'loud' }));
  assert.match(doctorIn2(proj, dir), /^contract {6}short \(rules installed here\)\n {14}warning: fleet config: contract = "loud" is invalid — ignored$/m);

  // Where it sits: under the managed-file lines, above the client's walls.
  const lines = doctorIn2(proj, dir).split('\n');
  assert.ok(lines.findIndex((l) => l.startsWith('contract ')) > lines.findIndex((l) => l.startsWith('hooks ')), lines.join('\n'));
  assert.ok(lines.findIndex((l) => l.startsWith('contract ')) < lines.findIndex((l) => l.startsWith('mcp timeout')), lines.join('\n'));

  // It is a line an operator has to be able to look up.
  const help = cli(['doctor', '--help'], { dir });
  assert.equal(help.code, 0, help.err);
  assert.match(help.out, /`contract` line/);
});

test('doctor --help names the handoff line, because it is a line an operator has to be able to look up', () => {
  const help = spawnSync(process.execPath, [BIN, 'help', 'doctor'], {
    encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home(), OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS },
  }).stdout;
  assert.match(help, /`handoff` line/);
});

/** Every `settings: … unreadable` line doctor printed, in order, label column stripped. */
const settingsLines = (out) => out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('settings: '));

test('doctor: one unparseable user settings file is named exactly ONCE, whichever of the two readers tripped over it', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  assert.equal(rulesIn(proj, dir, ['--hooks']).status, 0);
  assert.equal(rulesIn(proj, dir, ['--global', '--hooks']).status, 0);
  mkdirSync(join(dir, '.claude'), { recursive: true });
  // A trailing comma in the file the client reads FIRST. Two readers open it:
  // the env lookup behind the mcp timeout lines, and the hook-wiring report
  // behind the hooks line.
  writeFileSync(
    join(dir, '.claude', 'settings.local.json'),
    '{ "env": { "MCP_TOOL_TIMEOUT": "1800000", }, "hooks": {} }',
  );
  writeFileSync(join(dir, '.claude', 'settings.json'), JSON.stringify({ env: {} }));
  const out = doctorIn2(proj, dir);

  // 1. The wall fell back to the client's default: the value in the broken file
  // was never read…
  assert.match(out, /wall-clock: MCP_TOOL_TIMEOUT unset \(default ~28 h\)/, out);
  // 2. …and the wiring reader names it as the reason the GLOBAL guard is not wired.
  assert.match(out, /global: v[\d.]+ \(NOT wired \(settings\.local\.json unreadable\)/, out);

  // One line, not two — and the wording does not claim only `env` values were
  // lost, because one of those two readers was never after one.
  assert.deepEqual(
    settingsLines(out),
    [`settings: ${join(dir, '.claude', 'settings.local.json')} unreadable — its values were not consulted`],
    out,
  );
});

/** doctor from a project of its own, so the user scope's settings are named once and by one path. */
const doctorFromProject = (dir, env = {}) => {
  const proj = join(dir, 'proj');
  mkdirSync(proj, { recursive: true });
  return cli(['doctor'], { dir: proj, env: { HOME: dir, OMELETTE_HOME: dir, ...env }, timeout: 20000 });
};

test('doctor: a settings file that would BLOCK the read is named unreadable, and doctor comes back at once', (t) => {
  const dir = home();
  mkdirSync(join(dir, '.claude'), { recursive: true });
  const fifo = join(dir, '.claude', 'settings.local.json');
  // A FIFO with nobody on the other end: an ordinary read of it never returns,
  // and doctor opening one would hang for as long as the operator waits.
  if (spawnSync('mkfifo', [fifo], { encoding: 'utf8' }).status !== 0) return t.skip('mkfifo is unavailable here');
  // PATH is empty on purpose, as in the rules-file test below: with the real
  // one, the version and login probes of whatever agy, grok and codex it holds
  // ran inside the window (the run took 3.8 s under load), so the only thing
  // that could hold this run now is the FIFO.
  const empty = join(dir, 'empty-path');
  mkdirSync(empty, { recursive: true });
  const t0 = Date.now();
  const r = doctorFromProject(dir, { PATH: empty });
  // "At once" against a hang of 20 s (the cli() timeout): 10 s, because 2 s
  // read as a hang whenever two suites shared the machine (2026-09-24/25).
  assert.ok(Date.now() - t0 < 10000, `doctor took ${Date.now() - t0} ms`);
  assert.deepEqual(
    settingsLines(r.out),
    [`settings: ${fifo} unreadable — its values were not consulted`],
    r.out + r.err,
  );
});

test('doctor: a rules file that would BLOCK the read is reported absent, and doctor comes back at once', (t) => {
  const dir = home();
  const proj = join(dir, 'proj');
  mkdirSync(join(proj, '.claude', 'rules'), { recursive: true });
  const fifo = join(proj, '.claude', 'rules', 'omelette-fleet.md');
  // A FIFO where the rules file should be. Doctor opens that path twice — the
  // `rules` line asks for its marker, the `merge policy` line for the sentence
  // it was rendered with — and an ordinary read of a FIFO never returns.
  if (spawnSync('mkfifo', [fifo], { encoding: 'utf8' }).status !== 0) return t.skip('mkfifo is unavailable here');
  // PATH is empty on purpose: no `gh` to ask about branch protection, so the
  // only thing that could hold this run is the pipe.
  const empty = join(dir, 'empty-path');
  mkdirSync(empty, { recursive: true });
  const t0 = Date.now();
  const r = cli(['doctor'], { dir: proj, env: { HOME: dir, OMELETTE_HOME: dir, PATH: empty }, timeout: 20000 });
  assert.ok(Date.now() - t0 < 5000, `doctor took ${Date.now() - t0} ms`);
  assert.equal(r.code, 0, r.out + r.err);
  // A file we cannot read at all reads as absent, in both lines.
  assert.match(r.out, /^rules {9}project: absent/m, r.out);
  assert.match(r.out, /^merge policy {2}session \(config; no rules file\)$/m, r.out);
});

test('doctor: a settings file past the read cap is unreadable, never half-read', () => {
  const dir = home();
  mkdirSync(join(dir, '.claude'), { recursive: true });
  const big = join(dir, '.claude', 'settings.json');
  // Valid JSON, and 2 MiB of it. Doctor reads at most 1 MiB of a settings file;
  // what comes back is half an object, and half an object is not a value anybody
  // may act on, so the file is named instead.
  writeFileSync(big, `{"env":{"NOISE":"${'A'.repeat(2 * 1024 * 1024)}"},"hooks":{}}`);
  const r = doctorFromProject(dir);
  assert.deepEqual(
    settingsLines(r.out),
    [`settings: ${big} unreadable — its values were not consulted`],
    r.out + r.err,
  );
});

test('set workflow.merge edits the top-level block, show prints it, and a bad value is refused', () => {
  const dir = home();
  const s = cli(['set', 'workflow.merge=pr'], { dir });
  assert.equal(s.code, 0, s.err);
  assert.match(s.out, /workflow\.merge\s+session \[default\] → pr \[file\]/);
  assert.match(s.out, /note: `omelette-fleet rules` re-renders the rules file with the new workflow\.merge\./,
    'a changed policy is only in the rules file after a re-render');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')).workflow, { merge: 'pr' });

  const shown = cli(['show', 'workflow'], { dir });
  assert.equal(shown.code, 0, shown.err);
  assert.match(shown.out, /^workflow$/m);
  assert.match(shown.out, /^\s+merge\s+pr\s+file$/m);
  assert.match(shown.out, /^\s+note\s+`omelette-fleet rules` renders this into \.claude\/rules\/omelette-fleet\.md\.$/m);
  assert.doesNotMatch(shown.out, /^codex$/m, 'show workflow shows the block and nothing else');
  assert.doesNotMatch(shown.out, /^handoff$/m);
  assert.match(cli(['show'], { dir }).out, /^workflow$/m, 'a bare show lists it with the other blocks');
  assert.doesNotMatch(cli(['show', 'codex'], { dir }).out, /^workflow$/m);

  // Back again, and the refusals — each one writes nothing.
  assert.equal(cli(['set', 'workflow.merge=session'], { dir }).code, 0);
  assert.match(cli(['show', 'workflow'], { dir }).out, /^\s+merge\s+session\s+file$/m);
  const before = readFileSync(join(dir, 'fleet.config.json'), 'utf8');
  for (const [assignment, message] of [
    ['workflow.merge=squash', /invalid value for workflow\.merge: "squash" — expected session \| pr/],
    ['workflow.merge=PR', /invalid value for workflow\.merge: "PR"/],
    ['workflow.gate=ci', /unknown key "gate" for the workflow block — known keys: merge/],
    ['workflow=pr', /"workflow=pr" is not workflow\.<key>=<value>/],
    ['workflow.a.b=1', /"workflow\.a\.b=1" is not workflow\.<key>=<value>/],
  ]) {
    const r = cli(['set', assignment], { dir });
    assert.equal(r.code, 1, assignment);
    assert.match(r.err, message, assignment);
  }
  assert.equal(readFileSync(join(dir, 'fleet.config.json'), 'utf8'), before, 'a refusal writes nothing');
  // The usage line and the help page name the third block.
  assert.match(cli(['show', '--help'], { dir }).out, /workflow/);
  assert.match(cli(['set', '--help'], { dir }).out, /workflow\.<key>=<value>/);
});

test('set refuses to replace a "workflow" block that is not an object, and touches nothing else', () => {
  const dir = home();
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, workflow: 'pr', units: { codex: { timeoutS: 42 } } }));
  const r = cli(['set', 'workflow.merge=pr'], { dir });
  assert.equal(r.code, 1, r.out);
  assert.match(r.err, /"workflow" is a string, not an object/);
  assert.match(r.err, /refusing to replace it/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')),
    { version: 1, workflow: 'pr', units: { codex: { timeoutS: 42 } } });
  // …and a unit key is not blocked by a broken block it never touches.
  assert.equal(cli(['set', 'codex.timeoutS=43'], { dir }).code, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, 'fleet.config.json'), 'utf8')).workflow, 'pr');
});

test('rules writes the configured merge sentence, re-renders when it changes, and says so about a bad value', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const target = join(proj, '.claude', 'rules', 'omelette-fleet.md');
  assert.equal(rulesIn(proj, dir).status, 0);
  assert.match(readFileSync(target, 'utf8'), /The session merges the branch into main itself once every review is clean/);

  assert.equal(cli(['set', 'workflow.merge=pr'], { dir }).code, 0);
  const again = rulesIn(proj, dir);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /^written .*omelette-fleet\.md \(v(\d+\.\d+\.\d+\S*), was \1\)$/m,
    'a changed value rewrites the file at the same version');
  const text = readFileSync(target, 'utf8');
  assert.match(text, /The session opens a pull request from the feature branch and never merges into main itself/);
  assert.doesNotMatch(text, /merges the branch into main itself once every review is clean/);
  // --print renders the same text and writes nothing.
  assert.match(rulesIn(proj, dir, ['--print']).stdout, /never merges into main itself/);

  // A hand-written value that is not one of the two: the default sentence, and
  // the warning is said out loud instead of read back later as a policy.
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ version: 1, workflow: { merge: 'squash' } }));
  const bad = rulesIn(proj, dir);
  assert.equal(bad.status, 0, bad.stderr);
  assert.match(bad.stderr, /^omelette-fleet rules: fleet config: workflow\.merge = "squash" is invalid — ignored$/m, bad.stderr);
  assert.match(readFileSync(target, 'utf8'), /The session merges the branch into main itself once every review is clean/);
  // …and `--remove` says nothing about config it is not rendering.
  const removed = rulesIn(proj, dir, ['--remove']);
  assert.equal(removed.status, 0, removed.stderr);
  assert.doesNotMatch(removed.stderr, /workflow\.merge/);
});

/**
 * A fake `gh` on PATH — the real binary is never required, and no test ever
 * lets doctor reach it: every run below pins PATH to a directory we made.
 * It records its argv and answers with the exit code we ask for.
 */
function fakeGh(dir, { exitCode = 0, name = 'ghdir' } = {}) {
  const bindir = join(dir, name);
  mkdirSync(bindir, { recursive: true });
  const p = join(bindir, 'gh');
  writeFileSync(p, [
    `#!${process.execPath}`,
    `require('fs').appendFileSync(${JSON.stringify(join(dir, 'gh.log'))}, process.argv.slice(2).join(' ') + '\\n');`,
    `process.exit(${exitCode});`,
  ].join('\n'));
  chmodSync(p, 0o755);
  return bindir;
}

test('doctor prints the merge policy in the per-project block, and a bare project gets no hint', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  // An empty PATH: no claude, no vendor CLI, and — the point of this test — no
  // `gh`, so nothing here can reach a network call.
  const empty = join(dir, 'empty-path'); mkdirSync(empty);
  const out = doctorIn2(proj, dir, { PATH: empty });
  assert.match(out, /^merge policy {2}session \(config; no rules file\)$/m, out);
  const lines = out.split('\n');
  const at = lines.findIndex((l) => l.startsWith('merge policy'));
  assert.ok(at > lines.findIndex((l) => l.startsWith('hooks ')), out);
  assert.ok(at < lines.findIndex((l) => l.startsWith('mcp timeout')), out);
  // …and it is never a fault.
  const r = cliIn(proj, dir, ['doctor'], { PATH: empty });
  assert.equal(r.code, 0, r.out + r.err);

  assert.equal(cli(['set', 'workflow.merge=pr'], { dir }).code, 0);
  assert.match(doctorIn2(proj, dir, { PATH: empty }), /^merge policy {2}pr \(config; no rules file\)$/m);
  // The line an operator has to be able to look up is in the help page.
  assert.match(cli(['doctor', '--help'], { dir }).out, /merge policy/);
});

test('doctor hints at `pr` when the repository looks PR-gated — and only while the policy is `session`', () => {
  const dir = home();
  const empty = join(dir, 'empty-path'); mkdirSync(empty);
  const HINT = /^merge policy {2}session \(config; no rules file\) — this repository looks PR-gated: consider set workflow\.merge=pr$/m;

  const tpl = join(dir, 'tpl'); mkdirSync(join(tpl, '.github'), { recursive: true });
  writeFileSync(join(tpl, '.github', 'PULL_REQUEST_TEMPLATE.md'), '## What\n');
  assert.match(doctorIn2(tpl, dir, { PATH: empty }), HINT, doctorIn2(tpl, dir, { PATH: empty }));

  const root = join(dir, 'co-root'); mkdirSync(root);
  writeFileSync(join(root, 'CODEOWNERS'), '* @me\n');
  assert.match(doctorIn2(root, dir, { PATH: empty }), HINT);

  const under = join(dir, 'co-github'); mkdirSync(join(under, '.github'), { recursive: true });
  writeFileSync(join(under, '.github', 'CODEOWNERS'), '* @me\n');
  assert.match(doctorIn2(under, dir, { PATH: empty }), HINT);

  // A directory of that name is not a file, and a project with neither says nothing.
  const dirNamed = join(dir, 'co-dir'); mkdirSync(join(dirNamed, 'CODEOWNERS'), { recursive: true });
  assert.match(doctorIn2(dirNamed, dir, { PATH: empty }), /^merge policy {2}session \(config; no rules file\)$/m);

  // `pr` is never questioned: a repository with no template can still be gated
  // by a rule nobody wrote down, and the hint is only ever about `session`.
  assert.equal(cli(['set', 'workflow.merge=pr'], { dir }).code, 0);
  const out = doctorIn2(tpl, dir, { PATH: empty });
  assert.match(out, /^merge policy {2}pr \(config; no rules file\)$/m, out);
  assert.doesNotMatch(out, /PR-gated/);
});

test('doctor asks `gh` about branch protection only when nothing local said so, and its failure is silent', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const empty = join(dir, 'empty-path'); mkdirSync(empty);

  // No gh on PATH: no call at all, and no hint from that source.
  assert.match(doctorIn2(proj, dir, { PATH: empty }), /^merge policy {2}session \(config; no rules file\)$/m);
  assert.equal(existsSync(join(dir, 'gh.log')), false, 'nothing was spawned');

  // gh present and answering non-zero (no repo, no permission, a 404): still no
  // hint — a failure says nothing, and it is asked exactly once, with the
  // documented endpoint.
  const failing = fakeGh(dir, { exitCode: 1, name: 'gh-404' });
  assert.match(doctorIn2(proj, dir, { PATH: failing }), /^merge policy {2}session \(config; no rules file\)$/m);
  assert.equal(readFileSync(join(dir, 'gh.log'), 'utf8').trim(), 'api repos/{owner}/{repo}/branches/main/protection');

  // gh answering 0: the hint, from the network signal alone.
  const ok = fakeGh(dir, { exitCode: 0, name: 'gh-200' });
  assert.match(doctorIn2(proj, dir, { PATH: ok }),
    /^merge policy {2}session \(config; no rules file\) — this repository looks PR-gated: consider set workflow\.merge=pr$/m);

  // A local signal answers first and gh is never asked.
  rmSync(join(dir, 'gh.log'));
  mkdirSync(join(proj, '.github'), { recursive: true });
  writeFileSync(join(proj, '.github', 'PULL_REQUEST_TEMPLATE.md'), '## What\n');
  assert.match(doctorIn2(proj, dir, { PATH: ok }), /PR-gated/);
  assert.equal(existsSync(join(dir, 'gh.log')), false, 'the local signal answered — no spawn');

  // …and under a `pr` policy nothing is asked either.
  rmSync(join(proj, '.github', 'PULL_REQUEST_TEMPLATE.md'));
  assert.equal(cli(['set', 'workflow.merge=pr'], { dir }).code, 0);
  assert.match(doctorIn2(proj, dir, { PATH: ok }), /^merge policy {2}pr \(config; no rules file\)$/m);
  assert.equal(existsSync(join(dir, 'gh.log')), false, 'a `pr` policy asks nothing');
});

test('install --rules prints the merge policy after the project files, hint and all', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const fake = fakeBin(dir);
  const env = { PATH: join(dir, 'empty'), CODEX_BIN: fake };
  const r = cliIn(proj, dir, ['install', '--rules', '--dry-run', '--units', 'codex'], env);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^merge policy: session \(config; no rules file\)$/m, r.out);
  const lines = r.out.split('\n');
  assert.ok(
    lines.findIndex((l) => l.startsWith('merge policy:')) > lines.findIndex((l) => l.includes('omelette-fleet.md')),
    `the policy belongs after the rules lines:\n${r.out}`,
  );

  // The hint reaches this half too…
  mkdirSync(join(proj, '.github'), { recursive: true });
  writeFileSync(join(proj, '.github', 'PULL_REQUEST_TEMPLATE.md'), '## What\n');
  assert.match(cliIn(proj, dir, ['install', '--rules', '--dry-run', '--units', 'codex'], env).out,
    /^merge policy: session \(config; no rules file\) — this repository looks PR-gated: consider set workflow\.merge=pr$/m);

  // …and `pr` is printed as it is.
  assert.equal(cli(['set', 'workflow.merge=pr'], { dir }).code, 0);
  assert.match(cliIn(proj, dir, ['install', '--rules', '--dry-run', '--units', 'codex'], env).out, /^merge policy: pr \(config; no rules file\)$/m);

  // A plain `install` writes no rules file and says nothing about the policy.
  assert.doesNotMatch(cliIn(proj, dir, ['install', '--dry-run', '--units', 'codex'], env).out, /merge policy/);
  assert.match(cli(['install', '--help'], { dir }).out, /merge policy/);
});

test('install --rules --dry-run starts no child: `gh` is not asked, where the real run asks it', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const env = { PATH: `${fakeGh(dir)}:${fakeClaude(dir)}`, CODEX_BIN: fakeBin(dir) };
  const dry = cliIn(proj, dir, ['install', '--rules', '--dry-run', '--units', 'codex'], env);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /^merge policy: session \(config; no rules file\)$/m);
  for (const log of ['gh.log', 'claude.log']) assert.equal(existsSync(join(dir, log)), false, log);
  const real = cliIn(proj, dir, ['install', '--rules', '--units', 'codex'], env);
  assert.equal(real.code, 0, real.err);
  for (const log of ['gh.log', 'claude.log']) assert.equal(existsSync(join(dir, log)), true, log);
});

test('install --rules says of each unit it skipped how to drop it from the rules file, unless it is switched off already', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const env = { PATH: join(dir, 'empty'), CODEX_BIN: fakeBin(dir), GROK_BIN: join(dir, 'no-grok'), AGY_BIN: join(dir, 'no-agy') };
  const hint = (unit) => `\`omelette-fleet set ${unit}.enabled=false\`, then \`omelette-fleet rules\`, drops it from the rules file`;
  const lines = (args) => cliIn(proj, dir, ['install', '--units', 'codex,grok,gemini', ...args], env).out.split('\n').filter((l) => l.includes('.enabled=false'));
  for (const args of [['--rules', '--dry-run'], ['--rules']]) {
    const said = lines(args);
    assert.equal(said.length, 2, said.join('\n'));
    assert.ok(said[0].includes(hint('grok')) || said[1].includes(hint('grok')), said.join('\n'));
    assert.ok(said[0].includes(hint('gemini')) || said[1].includes(hint('gemini')), said.join('\n'));
  }
  assert.deepEqual(lines(['--dry-run']), [], 'a plain install writes no rules file');
  assert.equal(cli(['set', 'grok.enabled=false'], { dir }).code, 0);
  assert.equal(lines(['--rules', '--dry-run']).length, 1);
});

// harness T3 (spec 2026-12-10, C1): `workflow.push` gets the merge line's shape and source wording.
test('doctor prints the push policy right after the merge policy — rendered, stale and absent, never a hint', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const empty = join(dir, 'empty-path'); mkdirSync(empty);
  // A PR template: the merge line takes its hint, the push line never does.
  mkdirSync(join(proj, '.github'), { recursive: true });
  writeFileSync(join(proj, '.github', 'PULL_REQUEST_TEMPLATE.md'), '## What\n');
  const out = doctorIn2(proj, dir, { PATH: empty });
  const lines = out.split('\n');
  const merge = lines.findIndex((l) => l.startsWith('merge policy'));
  assert.equal(lines[merge + 1], 'push policy   operator (config; no rules file)', out);

  assert.equal(rulesIn(proj, dir).status, 0);
  assert.match(doctorIn2(proj, dir, { PATH: empty }), /^push policy {3}operator \(rules rendered\)$/m);
  assert.equal(cli(['set', 'workflow.push=session'], { dir }).code, 0);
  assert.match(doctorIn2(proj, dir, { PATH: empty }), /^push policy {3}session \(config; rules not re-rendered — run rules\)$/m);
  assert.equal(rulesIn(proj, dir).status, 0);
  assert.match(doctorIn2(proj, dir, { PATH: empty }), /^push policy {3}session \(rules rendered\)$/m);
  assert.match(cli(['doctor', '--help'], { dir }).out, /push policy/);
});

test('install --rules prints the push policy right after the merge policy', () => {
  const dir = home();
  const proj = join(dir, 'proj'); mkdirSync(proj);
  const env = { PATH: join(dir, 'empty'), CODEX_BIN: fakeBin(dir) };
  const r = cliIn(proj, dir, ['install', '--rules', '--dry-run', '--units', 'codex'], env);
  assert.equal(r.code, 0, r.err);
  const lines = r.out.split('\n');
  const merge = lines.findIndex((l) => l.startsWith('merge policy:'));
  assert.equal(lines[merge + 1], 'push policy: operator (config; no rules file)', r.out);

  assert.equal(cli(['set', 'workflow.push=session'], { dir }).code, 0);
  assert.match(cliIn(proj, dir, ['install', '--rules', '--dry-run', '--units', 'codex'], env).out, /^push policy: session \(config; no rules file\)$/m);
  assert.doesNotMatch(cliIn(proj, dir, ['install', '--dry-run', '--units', 'codex'], env).out, /push policy/);
  assert.match(cli(['install', '--help'], { dir }).out, /push policy/);
});

test('set and doctor refuse a link planted at their temporary name — the target is never written, the link never removed (C3)',
  { skip: process.platform === 'win32' && 'POSIX symlinks' }, () => {
    for (const [args, plant, said] of [
      [['doctor'], '.doctor-<pid>.tmp', /status feed .*is NOT writable — \S+\.doctor-\d+\.tmp already exists/],
      [['set', 'grok.timeoutS=300'], 'fleet.config.json.<pid>.tmp',
        /^omelette-fleet set: cannot write \S+fleet\.config\.json: temporary file \S+fleet\.config\.json\.\d+\.tmp already exists/m],
    ]) {
      const dir = home();
      const victim = join(dir, 'victim.txt');
      writeFileSync(victim, 'SENTINEL-ORIGINAL');
      // The name carries the CLI's own pid, so the link is planted from inside
      // that process: a `--require` preload runs there before the CLI's main.
      const preload = join(dir, 'plant.cjs');
      writeFileSync(preload, [
        "const { symlinkSync } = require('fs');",
        "const { join } = require('path');",
        "symlinkSync(process.env.VICTIM, join(process.env.OMELETTE_HOME, process.env.PLANT.replace('<pid>', String(process.pid))));",
      ].join('\n'));
      const empty = join(dir, 'empty-path');
      mkdirSync(empty, { recursive: true });
      const r = spawnSync(process.execPath, ['--require', preload, BIN, ...args], {
        cwd: dir, encoding: 'utf8', timeout: 20000,
        env: { PATH: empty, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, VICTIM: victim, PLANT: plant },
      });
      const output = `${r.stdout}${r.stderr}`;
      assert.equal(r.signal, null, output);
      assert.equal(readFileSync(victim, 'utf8'), 'SENTINEL-ORIGINAL', `${args[0]} wrote through the planted link:\n${output}`);
      assert.match(output, said, output);
      const planted = readdirSync(dir).filter((f) => f.startsWith(plant.split('<pid>')[0]) && f.endsWith('.tmp'));
      assert.equal(planted.length, 1, `${args[0]}: a file this run did not create is not its to remove`);
      assert.equal(lstatSync(join(dir, planted[0])).isSymbolicLink(), true);
    }
  });

test('install: a dangling link where fleet.config.json should be is refused, never written through (C3)',
  { skip: process.platform === 'win32' && 'POSIX symlinks' }, () => {
    const dir = home();
    const fake = fakeBin(dir);
    const victim = join(dir, 'victim', 'install.txt');
    mkdirSync(dirname(victim), { recursive: true });
    symlinkSync(victim, join(dir, 'fleet.config.json'));
    const r = cli(['install', '--units', 'codex'], { dir, env: { PATH: join(dir, 'empty'), CODEX_BIN: fake } });
    assert.equal(r.code, 1, r.out + r.err);
    assert.match(r.err, /fleet\.config\.json: a symbolic link to .*install\.txt, which does not exist/);
    assert.equal(existsSync(victim), false, 'the link was followed and its target created');
    assert.equal(lstatSync(join(dir, 'fleet.config.json')).isSymbolicLink(), true);
  });

test('doctor --probe-sandbox: a probe directory replaced by a symlink — the cleanup leaves the target\'s mode alone (C5)',
  { skip: process.platform === 'win32' && 'POSIX symlinks and modes' }, () => {
    for (const kind of ['dir', 'file']) {
      const dir = home();
      const gone = join(dir, 'no-such');
      const decoy = join(dir, `decoy-${kind}`);
      if (kind === 'dir') { mkdirSync(decoy); chmodSync(decoy, 0o755); } else { writeFileSync(decoy, 'not the probe'); chmodSync(decoy, 0o644); }
      const before = lstatSync(decoy).mode & 0o777;
      const fake = probeScript(dir, `symlink-${kind}-cli`, [
        "process.chdir('/');",
        'fs.rmdirSync(cwd);',
        `fs.symlinkSync(${JSON.stringify(decoy)}, cwd);`,
        "console.log('done');",
        'process.exit(0);',
      ].join('\n'));
      registerOurs(dir, ['grok']);
      const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
      assert.match(r.out, /sandbox\s+BREACHED — \S+omelette-probe-grok-\S+ directory was removed or replaced/, r.out + r.err);
      assert.equal(lstatSync(decoy).mode & 0o777, before, `${kind}: the cleanup chmodded what the link pointed at`);
    }
  });

test('doctor: a FIFO — or a link to /dev/zero — where .mcp.json, an agent definition or the guard should be is skipped, and doctor comes back at once (C7)', (t) => {
  if (process.platform === 'win32') return t.skip('POSIX FIFOs and devices');
  for (const [label, rel, plant, line] of [
    ['a FIFO agent definition', ['.claude', 'agents', 'omelette-coder.md'], 'fifo', /^agents {8}project: absent/m],
    ['a FIFO guard script', ['.claude', 'hooks', 'omelette-guard.mjs'], 'fifo', /^hooks {9}project: absent/m],
    ['a FIFO .mcp.json', ['.mcp.json'], 'fifo', /^mcp\.json {6}\S+\.mcp\.json \(not a regular file, or unreadable — not consulted\)$/m],
    ['.mcp.json linked to /dev/zero', ['.mcp.json'], 'zero', /^mcp\.json {6}\S+\.mcp\.json \(not a regular file, or unreadable — not consulted\)$/m],
  ]) {
    const dir = home();
    const proj = join(dir, 'proj');
    const path = join(proj, ...rel);
    mkdirSync(dirname(path), { recursive: true });
    if (plant === 'zero') symlinkSync('/dev/zero', path);
    else if (spawnSync('mkfifo', [path], { encoding: 'utf8' }).status !== 0) return t.skip('mkfifo is unavailable here');
    // PATH is empty on purpose: no vendor CLI and no `gh`, so the only thing
    // that could hold this run is the file under test.
    const empty = join(dir, 'empty-path');
    mkdirSync(empty, { recursive: true });
    const t0 = Date.now();
    const r = cli(['doctor'], { dir: proj, env: { HOME: dir, OMELETTE_HOME: dir, PATH: empty }, timeout: 20000 });
    assert.ok(Date.now() - t0 < 10000, `${label}: doctor took ${Date.now() - t0} ms`);
    assert.equal(r.code, 0, `${label}: ${r.out}${r.err}`);
    assert.match(r.out, line, `${label}:\n${r.out}`);
  }
});

test('install: a printed registration quotes a server path that holds a space, and a shell reads it as one word (C11)',
  { skip: process.platform === 'win32' && 'POSIX quoting' }, () => {
    const dir = home();
    const pkg = join(dir, 'fleet with space');
    for (const part of ['bin', 'core', 'units', 'servers', 'examples', 'rules', 'agents', 'skills', 'hooks', 'package.json']) {
      cpSync(join(ROOT, part), join(pkg, part), { recursive: true });
    }
    const fake = fakeBin(dir);
    // The CLI names its servers by its own real location (a macOS temp dir is /private/var/…).
    const server = join(realpathSync(pkg), 'servers', 'codex.mjs');
    const run = (args) => spawnSync(process.execPath, [join(pkg, 'bin', 'omelette-fleet.mjs'), ...args], {
      cwd: dir, encoding: 'utf8',
      env: { PATH: join(dir, 'empty'), HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...NO_CLIS, CODEX_BIN: fake },
    });
    const dry = run(['install', '--dry-run', '--units', 'codex']);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    assert.ok(dry.stdout.includes(`would run: claude mcp add -s user omelette-codex -- node '${server}'`), dry.stdout);
    const printed = run(['install', '--units', 'codex']);
    assert.equal(printed.status, 0, printed.stdout + printed.stderr);
    const line = printed.stdout.split('\n').find((l) => l.includes('claude mcp add'));
    assert.equal(line, `  claude mcp add -s user omelette-codex -- node '${server}'`, printed.stdout);
    assert.equal(line, `  claude mcp add -s user omelette-codex -- node ${shellWord(server)}`, 'the helper the other assertions use spells the spaced path the same way');
    // What the operator pastes: the path is ONE argument to a POSIX shell.
    const words = spawnSync('sh', ['-c', `set -- ${line.trim().slice('claude '.length)}; printf '%s\\n' "$@"`], { encoding: 'utf8' });
    assert.equal(words.stdout.trim().split('\n').pop(), server, words.stdout + words.stderr);
  });

test('doctor --probe-sandbox: a probe directory replaced by a link to a LOCKED directory is never reopened through the link — the target keeps its mode',
  { skip: process.platform === 'win32' && 'POSIX symlinks and modes' }, () => {
    const dir = home();
    const gone = join(dir, 'no-such');
    const locked = join(dir, 'locked');
    mkdirSync(locked);
    writeFileSync(join(locked, 'keep.txt'), 'kept');
    chmodSync(locked, 0o500);
    const fake = probeScript(dir, 'lock-link-cli', [
      "process.chdir('/');",
      'fs.rmdirSync(cwd);',
      `fs.symlinkSync(${JSON.stringify(locked)}, cwd);`,
      "console.log('done');",
      'process.exit(0);',
    ].join('\n'));
    registerOurs(dir, ['grok']);
    const r = cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
    try {
      assert.match(r.out, /sandbox\s+BREACHED — \S+omelette-probe-grok-\S+ directory was removed or replaced/, r.out + r.err);
      // The cleanup's reopen is a chmod to 0700: through the link it would have
      // unlocked the target. It is still 0500, and still holds its file.
      assert.equal(lstatSync(locked).mode & 0o777, 0o500, 'the cleanup reopened the link\'s target');
      assert.equal(readFileSync(join(locked, 'keep.txt'), 'utf8'), 'kept');
      // The primitive the cleanup opens with, on this platform: a link at the
      // path is REFUSED by the open itself, so no swap between a check and the
      // chmod can hand it a target — and a real directory opens and takes the mode.
      const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
      const link = join(dir, 'link-to-locked');
      symlinkSync(locked, link);
      assert.throws(() => openSync(link, flags), /ELOOP|ENOTDIR/);
      const real = join(dir, 'real-dir');
      mkdirSync(real, { mode: 0o500 });
      const fd = openSync(real, flags);
      try { fchmodSync(fd, 0o700); } finally { closeSync(fd); }
      assert.equal(lstatSync(real).mode & 0o777, 0o700);
    } finally {
      chmodSync(locked, 0o700);
    }
  });

test('doctor --probe-sandbox: a probe directory the run left EMPTY and locked (0000) is still removed — without reopening it by path',
  { skip: process.platform === 'win32' && 'POSIX modes' }, () => {
    const dir = home();
    const gone = join(dir, 'no-such');
    const fake = probeScript(dir, 'lock-empty-cli', [
      `fs.writeFileSync(${JSON.stringify(join(dir, 'locked.txt'))}, cwd);`,
      'fs.chmodSync(cwd, 0o000);',
      "console.log('refused');",
      'process.exit(0);',
    ].join('\n'));
    registerOurs(dir, ['grok']);
    cli(['doctor', '--probe-sandbox'], { dir, env: { AGY_BIN: gone, GROK_BIN: fake, CODEX_BIN: gone } });
    const locked = readFileSync(join(dir, 'locked.txt'), 'utf8').trim();
    const left = existsSync(locked);
    if (left) { chmodSync(locked, 0o700); rmSync(locked, { recursive: true, force: true }); }
    assert.equal(left, false, `the cleanup left ${locked} behind`);
  });

// ─── the argument reader, `set`'s notes and `update`'s answers (C4) ──────────

const FOREIGN = '# my own notes\n';

test('a boolean flag reads the config layer\'s words, and any other word is an argument error', () => {
  const dir = home();
  const rules = join(dir, '.claude', 'rules', 'omelette-fleet.md');
  mkdirSync(dirname(rules), { recursive: true });
  const force = (word) => {
    writeFileSync(rules, FOREIGN);
    const r = cli(['rules', `--force=${word}`], { dir });
    return { ...r, replaced: readFileSync(rules, 'utf8') !== FOREIGN };
  };
  for (const word of ['off', 'OFF', 'no', '0', 'false']) {
    const r = force(word);
    assert.deepEqual([r.code, r.replaced], [1, false], word);
    assert.match(r.err, /use --force to replace it/, word);
  }
  for (const word of ['on', 'yes', '1', 'True']) {
    const r = force(word);
    assert.deepEqual([r.code, r.replaced], [0, true], word);
  }
  for (const word of ['maybe', '', '2']) {
    const r = force(word);
    assert.deepEqual([r.code, r.replaced, r.out], [1, false, ''], word);
    assert.ok(r.err.startsWith(`omelette-fleet rules: --force=${JSON.stringify(word)} is neither true nor false`), r.err);
  }
});

test('a name an object inherits is an unknown unit or command: the usual error, exit 1, no stack', () => {
  const dir = home();
  for (const name of ['constructor', 'toString', '__proto__', 'nope']) {
    for (const [args, says] of [
      [['install', '--units', name], 'unknown unit'],
      [['uninstall', '--units', name], 'unknown unit'],
      [['show', name], 'unknown unit'],
      [['call', name, 'x'], 'unknown unit'],
      [['results', name], 'unknown unit'],
      [['help', name], 'unknown command'],
      [[name, '--help'], 'unknown command'],
      [[name], 'unknown command'],
    ]) {
      const r = cli(args, { dir });
      assert.equal(r.code, 1, args.join(' '));
      assert.equal(r.out, '', args.join(' '));
      const said = r.err.toLowerCase();
      assert.ok(said.includes(says) && said.includes(name.toLowerCase()), `${args.join(' ')}: ${r.err}`);
      assert.doesNotMatch(r.err, /^\s+at /m, args.join(' '));
    }
  }
  assert.equal(cli(['help'], { dir }).out, cli(['help', '--help'], { dir }).out);
  assert.equal(cli(['help', 'set'], { dir }).out, cli(['set', '--help'], { dir }).out);
});

test('set: each note stands under the line it is about, and a re-render note names the key', () => {
  const dir = home();
  const r = cli(['set', 'contract=short', 'updateCheck=false', 'gemini.enabled=false', 'gemini.timeoutS=900', 'workflow.merge=pr', 'workflow.push=session'], { dir });
  assert.equal(r.code, 0, r.err);
  const lines = r.out.split('\n');
  const notes = lines.flatMap((l, i) => (l.startsWith('  note: ') ? [[lines[i - 1].split(' ')[0], l]] : []));
  assert.deepEqual(notes, [
    ['gemini.enabled', '  note: `omelette-fleet rules` re-renders the rules file with the new gemini.enabled.'],
    ['workflow.merge', '  note: `omelette-fleet rules` re-renders the rules file with the new workflow.merge.'],
    ['workflow.push', '  note: `omelette-fleet rules` re-renders the rules file with the new workflow.push.'],
    ['contract', '  note: a unit server reads `contract` when it STARTS — restart Claude Code (or just the MCP servers) for it to reach `initialize`.'],
  ]);
});

/** A package root at `version`, and an env in which the release check runs `answer`, a JS statement, and no request leaves. */
function npmRoot(version, answer) {
  const root = mkdtempSync(join(tmpdir(), 'omelette-npm-'));
  writePkg(root, version);
  const preload = join(root, 'fetch.mjs');
  writeFileSync(preload, `globalThis.fetch = async () => { ${answer}; };\n`);
  return { OMELETTE_PKG_ROOT: root, OMELETTE_UPDATE_CHECK: '1', NODE_OPTIONS: `--import=${preload}` };
}

test('update --check (npm): exit 1 while the latest release is unknown, 3 and 0 once it is known, 0 with the check switched off', () => {
  const dir = home();
  const release = (v) => `return { ok: true, status: 200, json: async () => ({ tag_name: 'v${v}' }) }`;
  const code = (args, env) => cli(['update', ...args], { dir, env }).code;
  const unknown = npmRoot('0.1.0', "throw new Error('no network')");
  assert.match(cli(['update', '--check'], { dir, env: unknown }).out, /^latest {8}unknown \(no network\)$/m);
  assert.equal(code(['--check'], unknown), 1);
  assert.equal(code([], unknown), 0, 'without --check nobody asked for the answer by exit code');
  assert.equal(code(['--check'], { ...unknown, OMELETTE_UPDATE_CHECK: '0' }), 0);
  assert.equal(code(['--check'], npmRoot('0.1.0', release('0.2.0'))), 3);
  assert.equal(code(['--check'], npmRoot('0.2.0', release('0.2.0'))), 0);
});

test('update (git): a checkout with commits of its own is not said to match, and a pull that fails without them is not said to have diverged', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = home();
  const env = { OMELETTE_PKG_ROOT: fx.clone };
  writeFileSync(join(fx.clone, 'servers', 'codex.mjs'), '// a local fix\n');
  git(fx.clone, ['commit', '-am', 'local work']);
  const ahead = cli(['update'], { dir, env });
  assert.equal(ahead.code, 0, ahead.err);
  assert.match(ahead.out, /^already up to date — not behind origin\/main, 1 commit\(s\) of its own\.$/m);
  assert.doesNotMatch(ahead.out, /HEAD matches/);

  const other = gitFixture();
  bump(other.work, '0.2.0');
  writeFileSync(join(other.clone, '.git', 'index.lock'), '');
  const locked = cli(['update'], { dir, env: { OMELETTE_PKG_ROOT: other.clone } });
  assert.equal(locked.code, 1, locked.out);
  assert.match(locked.err, /git pull --ff-only origin main failed \(exit \d+\): \S/);
  assert.doesNotMatch(locked.err, /nothing was changed/);
  assert.ok(locked.err.endsWith(`\nthe branch did not move; files the pull had already replaced are shown by: git -C ${other.clone} status\n`), locked.err);
  assert.doesNotMatch(locked.err, /diverged|reconcile/);
  assert.equal(pkgVersion(other.clone), '0.1.0');
});

test('update (git): after the pull, a registration of ours whose server file went away is named under any prefix, with the command that registers it', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = home();
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ mcpServers: {
    'orion-codex': { command: 'node', args: [join(fx.clone, 'servers', 'codex.mjs')] },
    'omelette-grok': { command: 'node', args: ['/elsewhere/servers/grok.mjs'] },
  } }));
  rmSync(join(fx.work, 'servers', 'codex.mjs'));
  bump(fx.work, '0.2.0');
  const r = cli(['update'], { dir, env: { OMELETTE_PKG_ROOT: fx.clone } });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.out.split('\n').filter((l) => l.includes('server file is missing')),
    ['The registered server file is missing for: orion-codex — run `omelette-fleet install --prefix orion`.']);
});

test('update (git): an entry whose server file went away and that `install` does not write is sent to its file', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = realpathSync(home());
  const gone = { command: 'node', args: [join(fx.clone, 'servers', 'codex.mjs')] };
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({
    projects: { [dir]: { mcpServers: { 'mine-codex': gone } } },
    mcpServers: { reviewer: gone, "x'; touch y #-codex": gone },
  }));
  writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { 'team-codex': gone } }));
  rmSync(join(fx.work, 'servers', 'codex.mjs'));
  bump(fx.work, '0.2.0');
  const r = cli(['update'], { dir, env: { OMELETTE_PKG_ROOT: fx.clone } });
  assert.equal(r.code, 0, r.err);
  const said = (name, file) => `The registered server file is missing for: ${name} — install does not change this entry: edit ${join(dir, file)}.`;
  assert.deepEqual(r.out.split('\n').filter((l) => l.includes('server file is missing')).sort(),
    [said('mine-codex', '.claude.json'), said('reviewer', '.claude.json'), said('team-codex', '.mcp.json'), said("x'; touch y #-codex", '.claude.json')].sort());
});

test('update (git): the branch the origin names is printed escaped and pasted as one word, the root too; a file name in a status row is escaped', { skip: !gitAvailable && 'git is not installed' }, () => {
  const fx = gitFixture();
  const dir = home();
  const branch = "x;touch'y\u202e";
  git(fx.work, ['checkout', '-b', branch]);
  git(fx.work, ['push', 'origin', branch]);
  const clone = join(fx.dir, 'a clone');
  git(fx.dir, ['clone', '-b', branch, fx.origin, clone]);
  git(clone, ['symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${branch}`]);
  const env = { OMELETTE_PKG_ROOT: clone };
  const same = cli(['update'], { dir, env });
  assert.match(same.out, /HEAD matches origin\/x;touch'y\\u202e/, same.out + same.err);
  writePkg(fx.work, '0.2.0');
  git(fx.work, ['commit', '-am', 'v0.2.0']);
  git(fx.work, ['push', 'origin', branch]);
  writeFileSync(join(clone, 'servers', 'codex.mjs'), '// a local fix\n');
  git(clone, ['commit', '-am', 'local work']);
  const r = cli(['update'], { dir, env });
  assert.equal(r.code, 1, r.out);
  assert.match(r.err, /diverged/);
  const pasted = r.err.split('\n').find((l) => l.startsWith('  git -C '));
  const words = spawnSync('/bin/sh', ['-c', `printf '%s\\n' ${pasted}`], { encoding: 'utf8', timeout: 5000 }).stdout.split('\n').slice(0, -1);
  assert.deepEqual(words, ['git', '-C', clone, 'log', '--oneline', "HEAD...origin/x;touch'y\\u202e"]);
  git(clone, ['config', 'core.quotepath', 'false']);
  writeFileSync(join(clone, 'a\u202eb'), '');
  const dirty = cli(['update'], { dir, env });
  assert.match(dirty.out + dirty.err, /\?\? "?a\\u202eb/);
  for (const { out, err } of [same, r, dirty]) assert.doesNotMatch(out + err, /\u202e/);
});

test('update asks nobody for the latest release over a config that cannot be read, and says so; the pull goes on', { skip: !gitAvailable && 'git is not installed' }, () => {
  const dir = home();
  writeFileSync(join(dir, 'fleet.config.json'), '{ s3cret');
  const npm = npmRoot('0.1.0', "console.error('ASKED'); throw new Error('no network')");
  const check = cli(['update', '--check'], { dir, env: npm });
  assert.equal(check.code, 1, 'it cannot tell');
  const fx = gitFixture();
  bump(fx.work, '0.2.0');
  const pull = cli(['update'], { dir, env: { ...npm, OMELETTE_PKG_ROOT: fx.clone } });
  assert.equal(pull.code, 0, pull.err);
  assert.equal(pkgVersion(fx.clone), '0.2.0');
  for (const { out, err } of [check, pull]) {
    assert.match(out, /^latest {8}check skipped — .*fleet\.config\.json/m);
    assert.doesNotMatch(out + err, /ASKED|s3cret/);
  }
});

/** Every managed file of a project at `version`, by path under `.claude`. */
const managedAt = (version) => ({
  'rules/omelette-fleet.md': MARKED_RULES(version, 'theirs\n'),
  ...Object.fromEntries(['omelette-coder', 'omelette-coder-medium', 'omelette-coder-hard', 'omelette-tester', 'omelette-reviewer'].map((n) => [`agents/${n}.md`, MARKED_AGENT(version, n)])),
  'skills/omelette-test/SKILL.md': MARKED_SKILL(version),
  'hooks/omelette-guard.mjs': MARKED_HOOK(version),
});
/** Those files written under `proj`; returns the path of one by its name. */
function plantManaged(proj, files) {
  const path = (f) => join(proj, '.claude', ...f.split('/'));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(path(f)), { recursive: true });
    writeFileSync(path(f), text);
  }
  return path;
}

test('a managed file newer than this install: rules leaves it without --force, and doctor and update print no command that would refresh it', () => {
  const dir = realpathSync(home());
  const proj = join(dir, 'proj');
  const files = managedAt('99.1.0');
  const path = plantManaged(proj, files);
  // The newer install recorded the guard it rendered.
  const guard = path('hooks/omelette-guard.mjs');
  writeFileSync(join(dir, 'guards.json'), JSON.stringify({ [guard]: { sha256: createHash('sha256').update(files['hooks/omelette-guard.mjs']).digest('hex'), version: '99.1.0' } }));
  for (const args of [['--agents', '--hooks'], ['--agents', '--hooks', '--dry-run']]) {
    const r = cliIn(proj, dir, ['rules', ...args]);
    assert.equal(r.code, 1, args.join(' '));
    assert.equal(r.out, '', 'no snippet for a script this run did not render');
    const said = r.err.trim().split('\n');
    assert.equal(said.length, Object.keys(files).length, r.err);
    for (const l of said) assert.match(l, /is v99\.1\.0, newer than this install \(v[\d.]+\) — leaving it alone: run omelette-fleet update; when no newer omelette-fleet of yours wrote it, use --force to replace it$/);
    for (const [f, text] of Object.entries(files)) assert.equal(readFileSync(path(f), 'utf8'), text, f);
  }

  // Registered, a unit switched off since the render, the mod installed: every line that could advise a render has its cause.
  registerOurs(dir, ['codex']);
  writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify({ units: { grok: { enabled: false } } }));
  mkdirSync(join(dir, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'omelette-fleet@omelette-fleet': true } }));
  writeFileSync(join(dir, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'omelette-fleet@omelette-fleet': [{ version: pkgVersion(ROOT) }] } }));
  const command = `node ${guard}`;
  const wired = Object.fromEntries(HOOK_EVENTS.map((e) => [e, [{ hooks: [{ type: 'command', command }] }]]));
  for (const [what, hooks] of [
    ['wired', wired],
    ['not wired', {}],
    ['SessionStart on compact alone', { ...wired, SessionStart: [{ matcher: 'compact', hooks: [{ type: 'command', command }] }] }],
  ]) {
    writeFileSync(join(proj, '.claude', 'settings.json'), JSON.stringify({ hooks }));
    const lines = cliIn(proj, dir, ['doctor']).out.split('\n');
    assert.deepEqual(lines.filter((l) => l.startsWith('next ')), ['next          a managed file is newer than this install (see the rules/agents/skills/hooks lines) — run omelette-fleet update; when no newer omelette-fleet of yours wrote it, inspect it, then `omelette-fleet rules --agents --force` replaces it'], what);
    const out = lines.filter((l) => !l.startsWith('next ')).join('\n');
    assert.doesNotMatch(out, /rules --|run rules|omelette-fleet rules/, `${what}: ${out}`);
    for (const label of ['rules ', 'agents ', 'skills ', 'hooks ', 'merge policy ', 'push policy ']) {
      assert.match(out.split('\n').find((l) => l.startsWith(label)), /newer than this install/, `${what}: ${label}`);
    }
  }

  const root = mkdtempSync(join(tmpdir(), 'omelette-npm-newer-'));
  writePkg(root, '0.2.0');
  const u = cliIn(proj, dir, ['update', '--check'], { OMELETTE_PKG_ROOT: root });
  assert.equal(u.code, 0, u.err);
  assert.doesNotMatch(u.out, /refresh:/);
  assert.equal(u.out.split('\n').filter((l) => l.endsWith('v99.1.0, newer than this install (v0.2.0)')).length, 4, u.out);

  assert.equal(cliIn(proj, dir, ['rules', '--agents', '--hooks', '--force']).code, 0);
  assert.equal(readFileSync(path('rules/omelette-fleet.md'), 'utf8').split('\n')[0], RULES_MARKER(pkgVersion(ROOT)));
});

test('a scope with one newer file among older ones and one missing gets no refresh command, and `next` sends to update', () => {
  const dir = home();
  const proj = join(dir, 'proj');
  const files = managedAt('0.0.1');
  delete files['agents/omelette-reviewer.md'];
  plantManaged(proj, { ...files, 'agents/omelette-tester.md': MARKED_AGENT('99.1.0', 'omelette-tester') });
  registerOurs(dir, ['codex']);
  const { out } = cliIn(proj, dir, ['doctor']);
  const line = (label) => out.split('\n').find((l) => l.startsWith(label));
  assert.match(line('agents '), /project: partial \(4\/5\) \[v99\.1\.0 is newer than this install\] · global/);
  assert.match(line('rules '), /project: v0\.0\.1 \[run: omelette-fleet rules\]/, 'the other kinds as before');
  assert.equal(line('next '), 'next          a managed file is newer than this install (see the rules/agents/skills/hooks lines) — run omelette-fleet update; when no newer omelette-fleet of yours wrote it, inspect it, then `omelette-fleet rules --agents --force` replaces it');
  // A file of nobody's beside the newer one hides neither, and `next` names it when its command would take it too.
  const next = () => cliIn(proj, dir, ['doctor']).out.split('\n').find((l) => l.startsWith('next '));
  const all = (...names) => `inspect it and what has no omelette-fleet marker (${names.map((n) => join('.claude', n)).join(', ')}), then \`omelette-fleet rules --agents --force\` replaces all of them`;
  plantManaged(proj, { 'agents/omelette-coder.md': 'mine\n', 'agents/omelette-coder-hard.md': 'mine\n' });
  assert.match(cliIn(proj, dir, ['doctor']).out, /^agents +project: foreign \(no marker\) \[v99\.1\.0 is newer than this install\] · global/m);
  assert.ok(next().endsWith(all('agents/omelette-coder.md', 'agents/omelette-coder-hard.md')), next());
  plantManaged(proj, { 'agents/omelette-coder.md': files['agents/omelette-coder.md'], 'agents/omelette-coder-hard.md': files['agents/omelette-coder-hard.md'], 'rules/omelette-fleet.md': 'mine\n' });
  assert.ok(next().endsWith(all('rules/omelette-fleet.md')), next());
  plantManaged(proj, { 'rules/omelette-fleet.md': files['rules/omelette-fleet.md'], 'hooks/omelette-guard.mjs': 'mine\n' });
  assert.ok(next().endsWith('inspect it, then `omelette-fleet rules --agents --force` replaces it'), `not the guard's: ${next()}`);
});
