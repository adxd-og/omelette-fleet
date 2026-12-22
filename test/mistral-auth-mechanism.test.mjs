// 2026-12-22 audit, wave 2, Task L: Vibe 3.2.7 pins the sign-in mechanism it inferred in the home's
// auth_mechanism.json, so after a move to the OIDC sign-in every run died on a missing API key. ensureHome removes
// that file on every call, and the error a run died with says how to sign in. HOME and OMELETTE_HOME are temp dirs and
// `vibe` is a fake: the operator's ~/.vibe is never read or written.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unit from '../units/mistral/adapter.mjs';
import { ensureHome } from '../units/mistral/home.mjs';
import { createUnitRuntime } from '../core/unit.mjs';

const BASE = mkdtempSync(join(tmpdir(), 'omelette-mistral-auth-'));
after(() => rmSync(BASE, { recursive: true, force: true }));

const PINNED = '{"mechanism":"api_key","source":"inferred"}';
const PROFILES = ['review', 'repro'];

/** A home already rendered for `profile`, with a file of Vibe's own beside ours. */
function renderedHome(profile) {
  const home = mkdtempSync(join(BASE, 'fleet-'));
  const { dir } = ensureHome({ home, profile });
  writeFileSync(join(dir, 'trusted_folders.toml'), 'trusted = []\n');
  return { home, dir, pin: join(dir, 'auth_mechanism.json') };
}

/** Every file of `dir` but the pin, by name: its bytes. */
const others = (dir) => Object.fromEntries(readdirSync(dir).filter((f) => f !== 'auth_mechanism.json').sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

for (const profile of PROFILES) {
  test(`${profile}: a pinned sign-in mechanism is removed on every call, the other files untouched, nothing counted as rendered`, () => {
    const { home, dir, pin } = renderedHome(profile);
    const before = others(dir);
    for (const call of ['first', 'second']) {
      writeFileSync(pin, PINNED);
      const logs = [];
      assert.deepEqual(ensureHome({ home, profile, log: (m) => logs.push(m) }), { dir, rendered: false }, call);
      assert.equal(existsSync(pin), false, call);
      assert.deepEqual(others(dir), before, call);
      assert.deepEqual(logs, [], call);
    }
  });

  test(`${profile}: a symlink of that name is unlinked, its target intact`, () => {
    const { home, pin } = renderedHome(profile);
    const target = join(home, 'outside.json');
    writeFileSync(target, PINNED);
    symlinkSync(target, pin);
    assert.equal(ensureHome({ home, profile }).rendered, false);
    assert.throws(() => lstatSync(pin), { code: 'ENOENT' });
    assert.equal(readFileSync(target, 'utf8'), PINNED);
  });

  test(`${profile}: a removal that fails is one log line with the path and the code, and the home is still returned`, () => {
    const { home, dir, pin } = renderedHome(profile);
    mkdirSync(pin); // unlink refuses a directory
    const logs = [];
    assert.deepEqual(ensureHome({ home, profile, log: (m) => logs.push(m) }), { dir, rendered: false });
    assert.equal(logs.length, 1, logs.join('\n'));
    assert.ok(logs[0].includes(pin), logs[0]);
    assert.match(logs[0], /\b(EPERM|EISDIR)\b/);
  });
}

const FAKE = join(BASE, 'fake-vibe.mjs');
writeFileSync(FAKE, [
  'import { appendFileSync, existsSync, writeFileSync } from "node:fs";',
  'import { join } from "node:path";',
  'const [record, message, ...argv] = process.argv.slice(2);',
  'appendFileSync(record, `pinned=${existsSync(join(process.env.VIBE_HOME, "auth_mechanism.json"))}\\n`);',
  'const error = { message, code: null };',
  'writeFileSync(join(argv[argv.indexOf("--output-dir") + 1], "export.json"), JSON.stringify({ outcome: "config_error", error, config: null, exit_code: 1 }));',
  'process.exitCode = 1;',
].join('\n'));

/** One review call under a home that holds the pin; the fake `vibe` ends without starting the run, saying `message`. */
async function reviewDying(message) {
  const root = mkdtempSync(join(BASE, 'w-'));
  const fleet = join(root, '.omelette');
  const work = join(root, 'work');
  const record = join(root, 'record');
  mkdirSync(work);
  writeFileSync(join(ensureHome({ home: fleet, profile: 'review' }).dir, 'auth_mechanism.json'), PINNED);
  const rt = createUnitRuntime({
    ...unit,
    tools: unit.tools.map((t) => (t.run ? {
      ...t,
      run: (a, ctx) => t.run(a, { ...ctx, log: () => {}, sweepRuns: () => {}, spawn: (o) => ctx.spawn({ ...o, hardKillMs: 5000, args: [FAKE, record, message, ...o.args] }) }),
    } : t)),
  }, { env: { PATH: process.env.PATH, HOME: root, OMELETTE_HOME: fleet, VIBE_BIN: process.execPath } });
  const r = await rt.callTool('mistral_security_review', { prompt: 'find the auth bug', cwd: work });
  return { r, runs: readFileSync(record, 'utf8') };
}

test('a run that died on the missing API key says how to sign in, once — the pin was gone before it started', async () => {
  const message = 'Missing MISTRAL_API_KEY environment variable for mistral provider';
  const { r, runs } = await reviewDying(message);
  assert.equal(r.isError, true);
  assert.equal(r.text, `Mistral error: mistral: Vibe did not start the run (${message}) — outcome=config_error — run \`vibe\` once in a terminal and sign in through the browser; the login lives in the Keychain`);
  assert.equal(runs, 'pinned=false\n', 'one run, never a second');
});

test('a run Vibe did not start for another reason gets no sign-in help', async () => {
  const { r } = await reviewDying('Unknown model: x');
  assert.equal(r.text, 'Mistral error: mistral: Vibe did not start the run (Unknown model: x) — outcome=config_error');
});
