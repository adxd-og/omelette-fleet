// 1.9.0 Task 1 (plan git show 376fc0a:docs/superpowers/plans/2026-11-06-1.9.0-mistral-unit.md;
// spec git show 376fc0a:docs/superpowers/specs/2026-11-06-mistral-unit-design.md §1 Environment,
// §2): the Mistral catalog and the two Vibe homes the unit renders under the
// fleet home. HOME and OMELETTE_HOME point at temp dirs: the operator's ~/.vibe
// is never read or written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCatalog } from '../core/catalog.mjs';
import { EFFORTS, GUIDE, MISTRAL_MODELS } from '../units/mistral/models.js';
import { VIBE_ALIAS_PREFIX, ensureHome, renderVibeConfig, renderWrapper, resolveAlias, vibeAlias } from '../units/mistral/home.mjs';
import { NODEUP_NONE, nodeEnv, readEnv } from '../units/mistral/repro.mjs';
import { RUNUP_NONE } from '../core/seatbelt.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const POLICY = [
  'enable_telemetry = false',
  'enable_update_checks = false',
  'enable_auto_update = false',
  'enable_subagents = false',
  'enable_mcp = false',
  'enable_connectors = false',
  'outside_workdir = "deny"',
];
/**
 * The repro profile, verbatim. The probe-4 skeleton (2026-11-06, probes 4 and 7), then every change since: the 1.9.0
 * review fix round (A1–A4, E4) put the whole of HOME and the work tree (SRC) out of reach, the operator's ptys,
 * launchd jobs, preference writes and other processes' info, and the clone's .vibe out of a command's writes.
 */
const REPRO_SB = readFileSync(join(ROOT, 'units', 'mistral', 'repro.sb'), 'utf8');
const SB_LINES = [
  '(allow default)',
  '(deny network*)',
  '(deny file-write*)',
  '(allow file-write*\n  (subpath (param "CLONE"))\n  (subpath (param "TMP"))\n  (literal "/dev/null")\n  (literal "/dev/tty")\n  (regex #"^/dev/fd/"))',
  '(deny file-read* (regex #"^/dev/ttys"))',
  '(deny file-write* (regex #"^/dev/ttys"))',
  '(deny file-read* (subpath (param "HOME")))',
  '(allow file-read-metadata (regex (param "NODEUP")))',
  '(allow file-read* (regex (param "NODE")))',
  '(deny file-read* (subpath (param "SRC")))',
  '(deny file-read* (subpath (param "FLEET")))',
  '(deny appleevent-send)',
  '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/bin/launchctl") (literal "/usr/bin/automator") (literal "/usr/bin/security") (literal "/usr/bin/pbpaste") (literal "/usr/bin/pbcopy"))',
  '(deny mach-lookup (global-name "com.apple.coreservices.launchservicesd") (global-name "com.apple.lsd.mapdb") (global-name "com.apple.lsd.modifydb"))',
  '(deny mach-lookup (global-name "com.apple.sysmond"))',
  '(deny job-creation)',
  '(deny user-preference-write)',
  '(deny signal)',
  '(allow signal (target same-sandbox))',
  '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
  '(deny process-info*)',
  '(allow process-info* (target same-sandbox))',
  '(deny file-read* (subpath (param "OUT")))',
  '(deny file-write* (subpath (param "OUT")))',
  '(deny file-read* (regex (string-append "^" (param "TMPROOT") "/omelette-")))',
  '(deny file-write* (regex (string-append "^" (param "TMPROOT") "/omelette-")))',
  '(deny file-read* (require-all\n  (require-any (subpath (param "TMPREAD")) (regex #"^/private/var/folders/[^/]+/[^/]+(/|$)") (subpath "/private/tmp") (subpath "/private/var/tmp") (subpath "/Volumes") (subpath "/Users/Shared"))\n  (require-not (regex (param "NODE"))) (require-not (regex (param "NODEUP")))))',
  '(deny file-read* (subpath (param "RUNS")))',
  '(deny file-write* (subpath (param "RUNS")))',
  '(allow file-read-metadata (literal (param "RUNS")) (literal (param "RUN")))',
  '(allow file-read-metadata (regex (param "RUNUP")))',
  '(allow file-read* (subpath (param "CLONE")) (subpath (param "TMP")))',
  '(allow file-write* (subpath (param "CLONE")) (subpath (param "TMP")))',
  '(deny file-write-flags (subpath (param "CLONE")) (subpath (param "TMP")))',
  '(deny file-write-unlink (literal (param "CLONE")) (literal (param "TMP")))',
  '(deny file-write* (subpath (string-append (param "CLONE") "/.vibe")))',
  '(deny file-write* (subpath (string-append (param "CLONE") "/.gemini")) (subpath (string-append (param "CLONE") "/.agents")) (subpath (string-append (param "CLONE") "/.agent")) (subpath (string-append (param "CLONE") "/_agents")) (subpath (string-append (param "CLONE") "/_agent")) (subpath (string-append (param "CLONE") "/.antigravity")))',
  '(allow file-write-unlink (subpath (string-append (param "CLONE") "/.vibe")) (subpath (string-append (param "CLONE") "/.gemini")) (subpath (string-append (param "CLONE") "/.agents")) (subpath (string-append (param "CLONE") "/.agent")) (subpath (string-append (param "CLONE") "/_agents")) (subpath (string-append (param "CLONE") "/_agent")) (subpath (string-append (param "CLONE") "/.antigravity")))',
];

test('catalog head is mistral-large-4-0-3 and resolveAlias moves within a family', () => {
  const catalog = makeCatalog({ models: MISTRAL_MODELS, efforts: EFFORTS, guide: GUIDE });
  assert.deepEqual(catalog.ids, [
    'mistral-large-4-0-3', 'mistral-large-4-0-3-medium', 'mistral-large-4-0-3-low',
    'mistral-5-0-flash', 'mistral-5-0-flash-low', 'mistral-5-0-flash-max',
    'mistral-5-0-nano', 'mistral-5-0-nano-low', 'mistral-5-0-nano-max',
    'zai-glm-5-3-flash', 'zai-glm-5-3-flash-low', 'zai-glm-5-3-flash-max',
    'glm-5-3', 'glm-5-3-low', 'glm-5-3-max',
    'mistral-medium-3.5', 'mistral-medium-3.5-off',
  ]);
  assert.deepEqual(EFFORTS, ['low', 'medium', 'high', 'max']);
  assert.equal(resolveAlias('mistral-large-4-0-3', 'low'), 'mistral-large-4-0-3-low');
  assert.equal(resolveAlias('mistral-large-4-0-3-low', 'high'), 'mistral-large-4-0-3');
  assert.equal(resolveAlias('glm-5-3', 'medium'), 'glm-5-3');
  // 1.17.0 T1: Mistral 5 Flash and Nano each move within their own family (low | high | max); medium keeps the alias.
  assert.equal(resolveAlias('mistral-5-0-flash', 'max'), 'mistral-5-0-flash-max');
  assert.equal(resolveAlias('mistral-5-0-flash-low', 'high'), 'mistral-5-0-flash');
  assert.equal(resolveAlias('mistral-5-0-nano', 'low'), 'mistral-5-0-nano-low');
  assert.equal(resolveAlias('mistral-5-0-nano-max', 'high'), 'mistral-5-0-nano');
  assert.equal(resolveAlias('mistral-5-0-flash', 'medium'), 'mistral-5-0-flash');
  assert.equal(resolveAlias('mistral-5-0-nano-low', 'medium'), 'mistral-5-0-nano-low');
});

test('renderVibeConfig carries the policy block, every alias and the wrapper path', () => {
  const home = '/fleet-home';
  const text = renderVibeConfig({ models: MISTRAL_MODELS, profile: 'review', home, version: '9.9.9' });
  const lines = text.split('\n');
  assert.equal(lines[0], '# omelette-fleet mistral/review home v9.9.9 — rendered from units/mistral/models.js; edits are overwritten');
  assert.ok(lines.includes('active_model = "omelette-mistral-large-4-0-3"'));
  for (const p of POLICY) assert.ok(lines.includes(p), p);
  for (const m of MISTRAL_MODELS) assert.ok(text.includes(`alias = "omelette-${m.id}"`), m.id);
  const entry = (alias) => lines.find((l) => l.includes(`alias = "omelette-${alias}"`));
  assert.match(entry('zai-glm-5-3-flash-max'), /thinking = "max"/);
  assert.doesNotMatch(entry('mistral-medium-3.5-off'), /thinking =/);
  // Vibe's ModelConfig prices default to 0.0: without them a paid row's
  // `--max-price` never trips and its cost_usd reads $0.
  assert.match(entry('glm-5-3'), /input_price = 1\.4, output_price = 4\.4/);
  // 1.17.0 T1: a priced row carries its cached rate (Vibe bills cached tokens at input_price without it); Medium 3.5's
  // is the one in Vibe's built-in config. A Mistral 5 row: the list's prices and the catalog's 400000 threshold.
  assert.match(entry('glm-5-3'), /, cached_input_price = 0\.14\b/);
  assert.match(entry('mistral-medium-3.5'), /, cached_input_price = 0\.15\b/);
  assert.match(entry('mistral-5-0-flash'),
    /^ {2}\{ name = "mistral-5-0-flash", .*temperature = 1\.0, thinking = "high", input_price = 0\.21, output_price = 0\.6, cached_input_price = 0\.025, auto_compact_threshold = 400000 \},$/);
  // The same defaults would run it at 0.2; the replay ran at the server catalog's 1.0.
  assert.match(entry('mistral-large-4-0-3'), /temperature = 1\.0/);
  assert.ok(lines.includes('[tools.bash]'));
  assert.ok(lines.includes(`shell = "${home}/vibe/review/shell.sh"`));
  // 1.9.0 T2 round 3: Vibe's session log is off in both homes — on, a run left its
  // prompt and the files the model read under <home>/logs/session/unified/.
  for (const profile of ['review', 'repro']) {
    const l = renderVibeConfig({ models: MISTRAL_MODELS, profile, home, version: '9.9.9' }).split('\n');
    const at = l.indexOf('[session_logging]');
    assert.ok(at > 0, `${profile}: [session_logging] rendered`);
    assert.equal(l[at + 1], 'enabled = false', `${profile}: logging off, inside its table`);
    assert.ok(at < l.indexOf('[tools.bash]'), `${profile}: before [tools.bash]`);
  }
});

// vibe-approval Task 1: the review home forbids auto-approve; in the repro home the key would make `--agent auto-approve` a
// usage error. `show_greeting` is retired in Vibe 3.2 and leaves both.
test('the review config holds enable_auto_approve = false before its first table; the repro config does not; neither holds show_greeting', () => {
  for (const profile of ['review', 'repro']) {
    const lines = renderVibeConfig({ models: MISTRAL_MODELS, profile, home: '/fleet-home', version: '9.9.9' }).split('\n');
    const keyed = lines.filter((l) => /^\s*enable_auto_approve\b/.test(l));
    if (profile === 'review') {
      assert.deepEqual(keyed, ['enable_auto_approve = false']);
      const firstTable = lines.findIndex((l) => l.startsWith('['));
      assert.ok(firstTable > 0, 'the config has a table');
      assert.ok(lines.indexOf('enable_auto_approve = false') < firstTable, 'a top-level key, before the first table');
    } else {
      assert.deepEqual(keyed, [], 'repro: no enable_auto_approve');
    }
    assert.ok(!lines.some((l) => /^\s*show_greeting\b/.test(l)), `${profile}: no show_greeting`);
  }
});

// vibe-approval Task 2b (spec amendment E): on Vibe 3.2.1 a plain id that is also one of Vibe's model names is dropped or
// replaced by Vibe's own entry; every alias the homes render carries the prefix, and nothing else in an entry moves.
test('every alias and active_model in both homes open omelette-; each entry\'s name stays Vibe\'s model name', () => {
  assert.equal(VIBE_ALIAS_PREFIX, 'omelette-');
  assert.equal(vibeAlias('glm-5-3'), 'omelette-glm-5-3');
  for (const profile of ['review', 'repro']) {
    const lines = renderVibeConfig({ models: MISTRAL_MODELS, profile, home: '/fleet-home', version: '9.9.9' }).split('\n');
    assert.deepEqual(lines.filter((l) => l.startsWith('active_model = ')), ['active_model = "omelette-mistral-large-4-0-3"'], profile);
    const entries = lines.filter((l) => /\balias = /.test(l));
    assert.deepEqual(entries.map((l) => /\balias = "([^"]*)"/.exec(l)[1]), MISTRAL_MODELS.map((m) => `omelette-${m.id}`), profile);
    for (const [i, m] of MISTRAL_MODELS.entries()) assert.ok(entries[i].startsWith(`  { name = "${m.vendorName}", provider = "mistral", alias = `), entries[i]);
  }
});

// Review focus: a home rendered by 1.14.1 — show_greeting, no enable_auto_approve, plain aliases — is rewritten before the next spawn.
test('a review home holding 1.14.1\'s policy lines and plain aliases is rewritten by ensureHome', () => {
  const fleet = mkdtempSync(join(tmpdir(), 'omelette-mistral-1141-'));
  const { dir } = ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' });
  const now = renderVibeConfig({ models: MISTRAL_MODELS, profile: 'review', home: fleet, version: '9.9.9' });
  const old = now.replace('enable_auto_approve = false\n', '').replace('outside_workdir = "deny"\n', 'outside_workdir = "deny"\nshow_greeting = false\n')
    .replace(/\b(alias|active_model) = "omelette-/g, '$1 = "');
  assert.notEqual(old, now);
  assert.ok(old.includes('alias = "mistral-large-4-0-3"'));
  writeFileSync(join(dir, 'config.toml'), old);
  assert.equal(ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }).rendered, true);
  const after = readFileSync(join(dir, 'config.toml'), 'utf8');
  assert.equal(after, now);
  assert.ok(after.split('\n').includes('enable_auto_approve = false'));
  assert.ok(!after.includes('show_greeting'));
  assert.ok(after.includes('alias = "omelette-mistral-large-4-0-3"'));
});

test('ensureHome renders wx, re-renders on change, never follows a symlink', () => {
  const saved = { HOME: process.env.HOME, OMELETTE_HOME: process.env.OMELETTE_HOME };
  const home = mkdtempSync(join(tmpdir(), 'omelette-mistral-home-'));
  const fleet = join(home, '.omelette');
  process.env.HOME = home;
  process.env.OMELETTE_HOME = fleet;
  try {
    const first = ensureHome({ profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' });
    assert.deepEqual(first, { dir: join(fleet, 'vibe', 'review'), rendered: true });
    assert.equal(readFileSync(join(first.dir, 'config.toml'), 'utf8'), renderVibeConfig({ models: MISTRAL_MODELS, profile: 'review', home: fleet, version: '9.9.9' }));
    assert.equal(readFileSync(join(first.dir, 'shell.sh'), 'utf8'), renderWrapper({ profile: 'review', home: fleet }));
    assert.equal(ensureHome({ profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }).rendered, false);

    const repro = ensureHome({ home: fleet, profile: 'repro', models: MISTRAL_MODELS, version: '9.9.9' });
    assert.ok(readFileSync(join(repro.dir, 'repro.sb')).equals(readFileSync(join(ROOT, 'units', 'mistral', 'repro.sb'))));
    // The rules, in this order (Seatbelt's last matching rule wins), and nothing else but comments.
    const rules = REPRO_SB.split('\n(').slice(1).map((r) => `(${r}`.replace(/\n;[^\n]*/g, '').replace(/\n$/, ''));
    assert.deepEqual(rules, SB_LINES);
    assert.ok(REPRO_SB.startsWith('(version 1)\n;'));

    const changed = MISTRAL_MODELS.map((m, i) => (i === 1 ? { ...m, id: 'mistral-large-4-0-3-renamed' } : m));
    assert.equal(ensureHome({ home: fleet, profile: 'review', models: changed, version: '9.9.9' }).rendered, true);
    assert.match(readFileSync(join(first.dir, 'config.toml'), 'utf8'), /alias = "omelette-mistral-large-4-0-3-renamed"/);

    // A regular file left at the temporary name (a run that died before its rename, its pid come round again) is removed.
    const tmp = join(first.dir, `config.toml.tmp-${process.pid}`);
    writeFileSync(tmp, 'leftover');
    assert.equal(ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }).rendered, true);
    assert.equal(existsSync(tmp), false);
    assert.doesNotMatch(readFileSync(join(first.dir, 'config.toml'), 'utf8'), /renamed/);

    // wx: a link planted at the temporary name fails the write instead of being followed.
    const victim = join(home, 'victim');
    writeFileSync(victim, 'untouched');
    symlinkSync(victim, tmp);
    assert.throws(() => ensureHome({ home: fleet, profile: 'review', models: changed, version: '9.9.9' }), (e) => e.message.includes(tmp));
    assert.equal(readFileSync(victim, 'utf8'), 'untouched');
    unlinkSync(tmp);

    // The right bytes under a looser mode get the mode back: one log line, nothing rendered.
    const shell = join(first.dir, 'shell.sh');
    chmodSync(shell, 0o755);
    const logged = [];
    assert.equal(ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9', log: (l) => logged.push(l) }).rendered, false);
    assert.equal(statSync(shell).mode & 0o777, 0o700);
    assert.equal(logged.length, 1);

    // A symlink at one of the names, at the profile dir or at <home>/vibe is refused, naming the path.
    unlinkSync(shell);
    symlinkSync(victim, shell);
    assert.throws(() => ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }), (e) => e.message.includes(shell));
    assert.equal(readFileSync(victim, 'utf8'), 'untouched');

    const elsewhere = mkdtempSync(join(tmpdir(), 'omelette-mistral-elsewhere-'));
    renameSync(first.dir, join(elsewhere, 'moved'));
    symlinkSync(elsewhere, first.dir);
    assert.throws(() => ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }), (e) => e.message.includes(first.dir));

    const other = mkdtempSync(join(tmpdir(), 'omelette-mistral-fleet-'));
    mkdirSync(join(other, 'elsewhere'));
    symlinkSync(join(other, 'elsewhere'), join(other, 'vibe'));
    assert.throws(() => ensureHome({ home: other, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }), (e) => e.message.includes(join(other, 'vibe')));
    assert.equal(existsSync(join(other, 'elsewhere', 'review')), false);

    assert.equal(existsSync(join(home, '.vibe')), false);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('ensureHome leaves rendered.json with the version when it renders; a call that renders nothing keeps its time', () => {
  const fleet = mkdtempSync(join(tmpdir(), 'omelette-mistral-sidecar-'));
  const first = ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' });
  const sidecar = join(first.dir, 'rendered.json');
  const written = JSON.parse(readFileSync(sidecar, 'utf8'));
  assert.equal(written.version, '9.9.9');
  assert.ok(!Number.isNaN(Date.parse(written.at)));
  assert.equal(statSync(sidecar).mode & 0o777, 0o600);
  assert.equal(ensureHome({ home: fleet, profile: 'review', models: MISTRAL_MODELS, version: '9.9.9' }).rendered, false);
  assert.equal(JSON.parse(readFileSync(sidecar, 'utf8')).at, written.at);
});

test('the wrapper answers the login-env probe with env -0 and no login shell', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-mistral-wrap-'));
  const home = join(dir, 'home');
  mkdirSync(home);
  // A login shell would source these and export the planted value.
  for (const f of ['.bash_profile', '.profile']) writeFileSync(join(home, f), 'export ZZZ_PLANTED=planted\n');
  const wrapper = join(dir, 'shell.sh');
  writeFileSync(wrapper, renderWrapper({ profile: 'review', home: join(dir, 'fleet') }));
  chmodSync(wrapper, 0o700);
  const env = { PATH: '/usr/bin:/bin', OMELETTE_T: '1', HOME: home };
  // Vibe keeps what follows its marker: the marker first, then the NUL-separated env.
  const marker = 'mistralai-vibe-login-env-0f3a9c1d2b4e5a6f';
  const out = execFileSync(wrapper, ['-lc', `printf '%s' ${marker}; printf '%s' ${marker}; exec env -0`], { env }).toString();
  assert.ok(out.startsWith(marker));
  const dump = out.slice(marker.length);
  assert.ok(dump.endsWith('\0'));
  assert.ok(dump.split('\0').includes('OMELETTE_T=1'));
  assert.ok(!out.includes('ZDOTDIR'));
  assert.ok(!out.includes('ZZZ_PLANTED'));
  // Review has no shell by policy: a command that reaches the wrapper is refused, never run.
  const refused = spawnSync(wrapper, ['-c', 'echo hi'], { env });
  assert.equal(refused.status, 126);
  assert.equal(refused.stdout.toString(), '');
  assert.match(refused.stderr.toString(), /review profile has no shell/);
});

test('the repro wrapper puts the developer dir ahead of the /usr/bin shims before sandbox-exec; the review wrapper has no such line', () => {
  const line = 'd="$(/usr/bin/xcode-select -p 2>/dev/null)"; [ -n "$d" ] && [ -d "$d/usr/bin" ] && export PATH="$d/usr/bin:$PATH"';
  const repro = renderWrapper({ profile: 'repro', home: '/x' }).split('\n');
  const at = repro.indexOf(line);
  assert.ok(at > 0, 'the xcode-select line');
  // Review fix round (A1): bash gets the run's tmp as its HOME; the profile's -D HOME is expanded from the real one first.
  assert.match(repro[at + 1], /^HOME="\$\{OMELETTE_REPRO_TMP:\?\}" exec \/usr\/bin\/sandbox-exec .* -D HOME="\$\{HOME:\?\}" /);
  assert.ok(!renderWrapper({ profile: 'review', home: '/x' }).includes('xcode-select'));
});

// The repro read denials (plan git show 376fc0a:docs/superpowers/plans/2026-11-28-repro-read-denials.md, Task 1 step 3): the profile
// reads two more parameters, and the wrapper is the one that hands them over.
const READ_PARAMS = ' -D TMPREAD="${OMELETTE_REPRO_TMPREAD:?}" -D RUNUP="${OMELETTE_REPRO_RUNUP:?}"';

test('the repro wrapper hands the profile TMPREAD and RUNUP from the environment, each required, before -f', () => {
  const exec = renderWrapper({ profile: 'repro', home: '/x' }).split('\n').find((l) => l.includes('/usr/bin/sandbox-exec'));
  const at = exec.indexOf(READ_PARAMS);
  assert.ok(at > 0, exec);
  assert.ok(at < exec.indexOf(' -f '), exec);
  assert.ok(!renderWrapper({ profile: 'review', home: '/x' }).includes('TMPREAD'));
});

// Review focus 1: a new profile must never run through an old wrapper — sandbox-exec would refuse every command.
test('a repro home rendered before the read denials gets the new wrapper and the new profile on the next call', () => {
  const fleet = mkdtempSync(join(tmpdir(), 'omelette-mistral-oldhome-'));
  const { dir } = ensureHome({ home: fleet, profile: 'repro', models: MISTRAL_MODELS, version: '9.9.9' });
  const wrapper = renderWrapper({ profile: 'repro', home: fleet });
  const oldWrapper = wrapper.replace(READ_PARAMS, '');
  assert.notEqual(oldWrapper, wrapper);
  writeFileSync(join(dir, 'shell.sh'), oldWrapper);
  writeFileSync(join(dir, 'repro.sb'), '(version 1)\n(allow default)\n');
  assert.equal(ensureHome({ home: fleet, profile: 'repro', models: MISTRAL_MODELS, version: '9.9.9' }).rendered, true);
  assert.equal(readFileSync(join(dir, 'shell.sh'), 'utf8'), wrapper);
  assert.equal(readFileSync(join(dir, 'repro.sb'), 'utf8'), REPRO_SB);
});

test('the repro wrapper stops before sandbox-exec when HOME is unset: an empty HOME would turn the ~/.ssh read-denies into /.ssh', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-mistral-nohome-'));
  const [clone, tmpd, fleet] = ['clone', 'tmp', 'fleet'].map((n) => join(dir, n));
  for (const d of [clone, tmpd, fleet]) mkdirSync(d);
  const wrapper = join(dir, 'shell.sh');
  writeFileSync(wrapper, renderWrapper({ profile: 'repro', home: fleet }));
  chmodSync(wrapper, 0o700);
  const env = { PATH: '/usr/bin:/bin', OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmpd, OMELETTE_FLEET_HOME: fleet };
  const run = spawnSync(wrapper, ['-c', 'touch "$OMELETTE_REPRO_CLONE/ran"'], { env });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr.toString(), /HOME/);
  assert.equal(existsSync(join(clone, 'ran')), false);
});

// 1.9.0 T3 fix round (Q7): CLONE and TMP are required like HOME — an empty one would hand the profile `(subpath "")`;
// round 2: RUNS and TMPROOT likewise, an empty one would deny nothing.
// The repro read denials (review focus 2): TMPREAD and RUNUP likewise — sandbox-exec refuses a profile that reads a parameter nobody passed.
test('the repro wrapper stops before sandbox-exec when OMELETTE_REPRO_CLONE, _TMP, _RUNS, _RUN, _TMPROOT, _SRC, _NODE, _NODEUP, _TMPREAD or _RUNUP is unset', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-mistral-noclone-'));
  const [clone, tmpd, fleet, out, home] = ['clone', 'tmp', 'fleet', 'out', 'home'].map((n) => join(dir, n));
  for (const d of [clone, tmpd, fleet, out, home]) mkdirSync(d);
  const wrapper = join(dir, 'shell.sh');
  writeFileSync(wrapper, renderWrapper({ profile: 'repro', home: fleet }));
  chmodSync(wrapper, 0o700);
  const full = {
    PATH: '/usr/bin:/bin', HOME: home, OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmpd, OMELETTE_FLEET_HOME: fleet, OMELETTE_REPRO_OUT: out,
    OMELETTE_REPRO_RUNS: dir, OMELETTE_REPRO_RUN: dir, OMELETTE_REPRO_TMPROOT: dir, OMELETTE_REPRO_SRC: join(dir, 'src'), OMELETTE_REPRO_NODE: join(dir, 'node'), OMELETTE_REPRO_NODEUP: NODEUP_NONE,
    OMELETTE_REPRO_TMPREAD: dir, OMELETTE_REPRO_RUNUP: RUNUP_NONE, T_MARK: join(dir, 'ran'),
  };
  for (const name of ['OMELETTE_REPRO_CLONE', 'OMELETTE_REPRO_TMP', 'OMELETTE_REPRO_RUNS', 'OMELETTE_REPRO_RUN', 'OMELETTE_REPRO_TMPROOT', 'OMELETTE_REPRO_SRC', 'OMELETTE_REPRO_NODE', 'OMELETTE_REPRO_NODEUP', 'OMELETTE_REPRO_TMPREAD', 'OMELETTE_REPRO_RUNUP']) {
    const env = { ...full };
    delete env[name];
    const run = spawnSync(wrapper, ['-c', 'touch "$T_MARK"'], { env });
    assert.notEqual(run.status, 0, name);
    assert.match(run.stderr.toString(), new RegExp(name), name);
    assert.equal(existsSync(join(dir, 'ran')), false, `${name}: nothing executed`);
  }
});

// Its fixture now lies under a place the read denials cover; the rule is isolated by the row «SRC, FLEET and OUT are each refused by their own rule…» in test/tester-repro-read-t1.test.mjs.
test('the repro profile read-denies the fleet home wherever OMELETTE_HOME put it; the clone stays readable', { skip: process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec') }, () => {
  // sandbox-exec cannot nest: inside a sandbox even an allow-everything profile fails, and only then is this skipped.
  if (spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status !== 0) return;
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-fleetdeny-')));
  const fleet = join(base, 'relocated-fleet');
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const [clone, tmpd, home, out] = ['clone', 'tmp', 'home', 'out'].map((n) => join(base, n));
  for (const d of [clone, tmpd, home, out]) mkdirSync(d);
  writeFileSync(join(fleet, 'fleet.config.json'), 'fleet secret\n');
  writeFileSync(join(clone, 'readme'), 'in the clone\n');
  const env = {
    PATH: '/usr/bin:/bin', HOME: home, OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmpd, OMELETTE_FLEET_HOME: fleet, OMELETTE_REPRO_OUT: out,
    OMELETTE_REPRO_RUNS: join(base, 'runs'), OMELETTE_REPRO_RUN: base, OMELETTE_REPRO_TMPROOT: realpathSync(tmpdir()), OMELETTE_REPRO_SRC: join(base, 'src'),
    ...nodeEnv({ home }), ...readEnv({ tmproot: realpathSync(tmpdir()), run: base }),
  };
  const run = (cmd) => spawnSync(join(dir, 'shell.sh'), ['-c', cmd], { env });
  const denied = run('cat "$OMELETTE_FLEET_HOME/fleet.config.json"');
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr.toString(), /Operation not permitted/);
  assert.doesNotMatch(denied.stdout.toString(), /fleet secret/);
  const allowed = run('cat "$OMELETTE_REPRO_CLONE/readme"');
  assert.equal(allowed.status, 0, allowed.stderr.toString());
  assert.equal(allowed.stdout.toString(), 'in the clone\n');
});

// honest-runs D: the wrapper cannot be steered by what it inherits. Probed with bash 3.2.57 (spec, What was probed): without
// -p, SHELLOPTS=xtrace and BASH_ENV each print another first line, and an exported function named exec never reaches
// sandbox-exec; with -p all three print sandbox-exec's own line first. The profile is never written, so it cannot load.
test('both wrappers open #!/bin/bash -p; with SHELLOPTS, BASH_ENV or an exported function named exec, a profile that cannot load still answers sandbox-exec\'s own line first, exit 65', { skip: process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec') }, () => {
  for (const profile of ['review', 'repro']) assert.equal(renderWrapper({ profile, home: '/x' }).split('\n')[0], '#!/bin/bash -p', profile);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-p-')));
  const [clone, tmpd, fleet, out, home] = ['clone', 'tmp', 'fleet', 'out', 'home'].map((n) => join(dir, n));
  for (const d of [clone, tmpd, fleet, out, home]) mkdirSync(d);
  const wrapper = join(dir, 'shell.sh');
  writeFileSync(wrapper, renderWrapper({ profile: 'repro', home: fleet }));
  chmodSync(wrapper, 0o700);
  const benv = join(dir, 'benv.sh');
  writeFileSync(benv, 'echo steered-by-BASH_ENV >&2\n');
  const full = {
    PATH: '/usr/bin:/bin', HOME: home, OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmpd, OMELETTE_FLEET_HOME: fleet, OMELETTE_REPRO_OUT: out,
    OMELETTE_REPRO_RUNS: dir, OMELETTE_REPRO_RUN: dir, OMELETTE_REPRO_TMPROOT: dir, OMELETTE_REPRO_SRC: join(dir, 'src'), OMELETTE_REPRO_NODE: join(dir, 'node'),
    OMELETTE_REPRO_NODEUP: NODEUP_NONE, OMELETTE_REPRO_TMPREAD: dir, OMELETTE_REPRO_RUNUP: RUNUP_NONE,
  };
  for (const [name, value] of [['SHELLOPTS', 'xtrace'], ['BASH_ENV', benv], ['BASH_FUNC_exec%%', '() { echo steered-by-a-function >&2; }']]) {
    const r = spawnSync(wrapper, ['-c', 'exec /usr/bin/true'], { env: { ...full, [name]: value }, timeout: 5_000 });
    assert.equal(r.status, 65, `${name}: ${r.stderr}`);
    assert.match(r.stderr.toString().split('\n')[0], /^sandbox-exec: /, name);
  }
});

// Debt U1: PATH on the command path is the unit's own (OMELETTE_REPRO_PATH); an older server's run passes none and goes on.
test('the repro wrapper gives a command OMELETTE_REPRO_PATH as its PATH, the inherited one without it, and the login-env probe the PATH it inherited', { skip: process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec') }, () => {
  if (spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 5_000 }).status !== 0) return;
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-mistral-path-')));
  const fleet = join(base, 'fleet');
  const { dir } = ensureHome({ home: fleet, profile: 'repro' });
  const [clone, tmpd, home, out] = ['clone', 'tmp', 'home', 'out'].map((n) => join(base, n));
  for (const d of [clone, tmpd, home, out]) mkdirSync(d);
  const env = {
    PATH: '/inherited/bin:/usr/bin:/bin', HOME: home, OMELETTE_REPRO_CLONE: clone, OMELETTE_REPRO_TMP: tmpd, OMELETTE_FLEET_HOME: fleet, OMELETTE_REPRO_OUT: out,
    OMELETTE_REPRO_RUNS: join(base, 'runs'), OMELETTE_REPRO_RUN: base, OMELETTE_REPRO_TMPROOT: realpathSync(tmpdir()), OMELETTE_REPRO_SRC: join(base, 'src'),
    ...nodeEnv({ home }), ...readEnv({ tmproot: realpathSync(tmpdir()), run: base }),
  };
  const run = (args, extra = {}) => spawnSync(join(dir, 'shell.sh'), args, { env: { ...env, ...extra }, encoding: 'utf8', timeout: 5_000 });
  // The developer dir's binaries, where there is one, stay ahead of both.
  const dev = spawnSync('/usr/bin/xcode-select', ['-p'], { encoding: 'utf8', timeout: 5_000 }).stdout.trim();
  const ahead = dev && existsSync(join(dev, 'usr/bin')) ? `${dev}/usr/bin:` : '';
  for (const [extra, want] of [[{ OMELETTE_REPRO_PATH: '/unit/bin:/usr/bin:/bin' }, '/unit/bin:/usr/bin:/bin'], [{}, '/inherited/bin:/usr/bin:/bin'], [{ OMELETTE_REPRO_PATH: '' }, '/inherited/bin:/usr/bin:/bin']]) {
    const r = run(['-c', 'printf %s "$PATH"'], extra);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${ahead}${want}`);
  }
  const marker = 'mistralai-vibe-login-env-0f3a9c1d2b4e5a6f';
  const probe = run(['-lc', `printf '%s' ${marker}; exec env -0`], { OMELETTE_REPRO_PATH: '/unit/bin' });
  assert.ok(probe.stdout.slice(marker.length).split('\0').includes(`PATH=${env.PATH}`), probe.stdout);
});
