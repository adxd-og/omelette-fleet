/**
 * omelette-fleet :: test/guards-record-1.16.0.test.mjs
 * Spec T7 (the guard pass, 2026-12-13): `rules --hooks` records each guard it
 * writes in the fleet home's guards.json (path → sha256 and version, 0600,
 * atomic, read with a cap), and doctor's guard line says when the project's
 * copy is not one the record holds. The CLI always runs in a sandbox: HOME and
 * OMELETTE_HOME point into the fixture, never at the operator's own home.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOOK_FILES, hookSettingsSnippet } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const PKG_VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const NOTE = ' · project guard not recorded by this install — the mod will not run it: run omelette-fleet rules --hooks';
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

/** A home with a project in it; the CLI run there with HOME and OMELETTE_HOME inside, no vendor CLI, no update check. */
function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-guards-')));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  const gone = join(dir, 'gone');
  const env = { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: join(dir, 'fleet'), OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone };
  const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, encoding: 'utf8', env, timeout: 20000 });
  const G = join(dir, 'fleet', 'guards.json');
  const P = join(proj, '.claude', 'hooks', HOOK_FILES[0]);
  const H = join(dir, '.claude', 'hooks', HOOK_FILES[0]);
  const guardLine = () => (cli('doctor').stdout.split('\n').find((line) => line.startsWith('guard ')) ?? null);
  /** The project's settings wired by the snippet `rules --hooks` prints for P. */
  const wire = () => writeFileSync(join(proj, '.claude', 'settings.json'), hookSettingsSnippet(P).join('\n'));
  return { dir, proj, cli, G, P, H, guardLine, wire };
}

const ok = (r) => assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
const records = (G) => JSON.parse(readFileSync(G, 'utf8'));

test('rules --hooks records the project guard 0600; --global adds the home one beside it; an up-to-date run leaves the record as it was', () => {
  const f = fixture();
  ok(f.cli('rules', '--hooks'));
  assert.equal(statSync(f.G).mode & 0o777, 0o600);
  assert.deepEqual(records(f.G), { [f.P]: { sha256: sha(f.P), version: PKG_VERSION } });

  ok(f.cli('rules', '--global', '--hooks'));
  const both = records(f.G);
  assert.deepEqual(both, { [f.P]: { sha256: sha(f.P), version: PKG_VERSION }, [f.H]: { sha256: sha(f.H), version: PKG_VERSION } });

  const again = f.cli('rules', '--hooks');
  ok(again);
  assert.match(again.stdout, /up to date/);
  assert.deepEqual(records(f.G), both);
});

test('rules --hooks --dry-run and --print record nothing', () => {
  const f = fixture();
  ok(f.cli('rules', '--hooks', '--dry-run'));
  assert.equal(existsSync(f.G), false);
  ok(f.cli('rules', '--hooks', '--print'));
  assert.equal(existsSync(f.G), false);
});

test('a guards.json that is there and does not read as an object is refused and left as it was: rules names the file and exits 1', () => {
  const f = fixture();
  mkdirSync(dirname(f.G), { recursive: true });
  // The other project's record is what a rewrite would lose: a hand edit is a comma away from being good.
  const other = `{"/elsewhere/.claude/hooks/omelette-guard.mjs": {"sha256": "${'a'.repeat(64)}", "version": "0"}`;
  for (const text of [`${other},}`, '[1, 2]', '', `${other},"x":${' '.repeat(2 * 1024 * 1024)}1}`]) {
    writeFileSync(f.G, text);
    const r = f.cli('rules', '--hooks');
    assert.equal(r.status, 1, r.stdout);
    assert.ok(r.stderr.includes(f.G), r.stderr);
    assert.equal(r.stderr.includes('elsewhere'), false, 'no byte of the file is printed');
    assert.equal(readFileSync(f.G, 'utf8'), text);
  }
  unlinkSync(f.G);
  symlinkSync(join(f.dir, 'gone.json'), f.G);
  assert.equal(f.cli('rules', '--hooks').status, 1);
  assert.equal(lstatSync(f.G).isSymbolicLink(), true, 'a link that leads nowhere: the record it named is not known to be empty');
  unlinkSync(f.G);
  ok(f.cli('rules', '--hooks'));
  assert.deepEqual(records(f.G), { [f.P]: { sha256: sha(f.P), version: PKG_VERSION } }, 'an absent one is created');
});

test('a symlink at guards.json is replaced by the record, never written through', () => {
  const f = fixture();
  mkdirSync(dirname(f.G), { recursive: true });
  const outside = join(f.dir, 'outside.json');
  writeFileSync(outside, '{}');
  symlinkSync(outside, f.G);
  ok(f.cli('rules', '--hooks'));
  assert.equal(readFileSync(outside, 'utf8'), '{}');
  assert.equal(lstatSync(f.G).isFile(), true);
  assert.deepEqual(records(f.G), { [f.P]: { sha256: sha(f.P), version: PKG_VERSION } });
});

test('doctor: the guard line names a project guard the record does not hold, and only beside another half', () => {
  const f = fixture();
  ok(f.cli('rules', '--hooks'));
  f.wire();
  assert.equal(f.guardLine().includes('not recorded'), false, f.guardLine());

  appendFileSync(f.P, '// x\n');
  assert.ok(f.guardLine().endsWith(NOTE), f.guardLine());

  ok(f.cli('rules', '--hooks'));
  assert.equal(f.guardLine().includes('not recorded'), false, 'the file re-rendered and recorded');

  unlinkSync(f.G);
  assert.ok(f.guardLine().endsWith(NOTE), f.guardLine());

  unlinkSync(join(f.proj, '.claude', 'settings.json'));
  assert.equal(f.guardLine(), null, 'no settings file and no plugin files: no guard line');
});

test('rules --hooks --remove drops the script\'s record and names every settings file that still calls it, whichever scope holds it', () => {
  const f = fixture();
  ok(f.cli('rules', '--hooks'));
  ok(f.cli('rules', '--global', '--hooks'));
  f.wire();
  const hooks = (hook) => JSON.stringify({ hooks: { PreCompact: [{ hooks: [{ type: 'command', ...hook }] }] } });
  const local = join(f.proj, '.claude', 'settings.local.json');
  const user = join(f.dir, '.claude', 'settings.json');
  const userLocal = join(f.dir, '.claude', 'settings.local.json');
  writeFileSync(local, hooks({ command: `node ${f.H}` })); // the home copy: not this script
  writeFileSync(user, hooks({ command: 'sh -c \'node "$CLAUDE_PROJECT_DIR"/.claude/hooks/omelette-guard.mjs\'' }));
  writeFileSync(userLocal, '{');
  const named = (r) => r.stdout.split('\n').filter((l) => /settings(\.local)?\.json/.test(l));
  const calls = (path, script) => `${path} still calls ${script} — remove those hook entries from it; omelette-fleet never writes that file`;
  const unread = (script) => `${userLocal} cannot be read — whether it calls ${script} is not known`;

  const dry = f.cli('rules', '--hooks', '--remove', '--dry-run');
  ok(dry);
  assert.deepEqual(named(dry), [calls(join(f.proj, '.claude', 'settings.json'), f.P), calls(user, f.P), unread(f.P)]);
  assert.deepEqual(Object.keys(records(f.G)), [f.P, f.H], 'a dry run drops nothing');

  const removed = f.cli('rules', '--hooks', '--remove');
  ok(removed);
  assert.equal(existsSync(f.P), false);
  assert.deepEqual(named(removed), named(dry));
  assert.deepEqual(Object.keys(records(f.G)), [f.H]);

  // The home copy: the exec form and `~` name it too.
  writeFileSync(local, hooks({ command: 'node', args: [f.H] }));
  writeFileSync(user, hooks({ command: 'node ~/.claude/hooks/omelette-guard.mjs' }));
  // A file whose own path holds a `$` is that file; a variable nobody expands may be this one.
  const dollar = join(f.dir, 'pa$y', 'omelette-guard.mjs');
  mkdirSync(join(f.dir, 'pa$y'));
  writeFileSync(dollar, '');
  writeFileSync(userLocal, hooks({ command: `node '${dollar}'` }));
  const other = join(f.proj, '.claude', 'settings.json');
  writeFileSync(other, hooks({ command: 'node "$ELSEWHERE"/omelette-guard.mjs' }));
  const home = f.cli('rules', '--global', '--hooks', '--remove');
  ok(home);
  assert.deepEqual(named(home), [calls(other, f.H), calls(local, f.H), calls(user, f.H)]);
  assert.deepEqual(records(f.G), {});
});

test('rules --hooks --remove: a script that is not ours keeps its record, and a guards.json that does not read is named, exit 1', () => {
  const f = fixture();
  ok(f.cli('rules', '--hooks'));
  const mine = readFileSync(f.P);
  writeFileSync(f.P, '// somebody else\'s\n');
  const foreign = f.cli('rules', '--hooks', '--remove');
  assert.equal(foreign.status, 1);
  assert.deepEqual(Object.keys(records(f.G)), [f.P]);

  writeFileSync(f.P, mine);
  writeFileSync(f.G, '{');
  const r = f.cli('rules', '--hooks', '--remove');
  assert.equal(r.status, 1, r.stdout);
  assert.equal(existsSync(f.P), false, 'the script goes all the same');
  assert.ok(r.stderr.includes(`omelette-fleet rules: cannot drop the record of ${f.P}: ${f.G} is not valid JSON`), r.stderr);
  assert.equal(readFileSync(f.G, 'utf8'), '{');
});

test('a guard whose marker names a newer release is left alone only while guards.json records it: one a clone brought is replaced', () => {
  const f = fixture();
  ok(f.cli('rules', '--hooks'));
  const planted = readFileSync(f.P, 'utf8').replaceAll(PKG_VERSION, '99.1.0');
  writeFileSync(f.P, planted);
  const hooks = () => f.cli('doctor').stdout.split('\n').find((line) => line.startsWith('hooks '));
  assert.match(hooks(), /project: v99\.1\.0 .*\[run: omelette-fleet rules --hooks\]/);
  f.wire();
  assert.ok(f.guardLine().endsWith(NOTE), f.guardLine());
  ok(f.cli('rules', '--hooks'));
  assert.deepEqual(records(f.G), { [f.P]: { sha256: sha(f.P), version: PKG_VERSION } });
  assert.doesNotMatch(readFileSync(f.P, 'utf8'), /99\.1\.0/);

  // The same bytes, recorded by the newer install that rendered them.
  writeFileSync(f.P, planted);
  writeFileSync(f.G, JSON.stringify({ [f.P]: { sha256: sha(f.P), version: '99.1.0' } }));
  const refused = f.cli('rules', '--hooks');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /is v99\.1\.0, newer than this install/);
  assert.equal(readFileSync(f.P, 'utf8'), planted);
  assert.match(hooks(), /newer than this install/);
  assert.doesNotMatch(f.guardLine(), /not recorded/);
});
