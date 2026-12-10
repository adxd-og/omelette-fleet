// Harness 2026-12-10, G1 — what test/xhard-removed.test.mjs does not pin: the
// cleanup of a leftover `omelette-coder-xhard.md` never reads or removes through
// a link, never takes a file that carries another kind's marker, and only runs
// under --agents; the retired config block warns once whatever it holds and
// never blocks a valid `set`; the superpowers bullet keeps every other word.
// Every run is the CLI as a child process in a throwaway home and project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_MARKER, RULES_MARKER, renderRulesFile } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');
const XHARD = 'omelette-coder-xhard.md';

function sandbox(config) {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-g1t-'));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return { dir, proj, agents: join(proj, '.claude', 'agents') };
}

function cli(args, { dir, proj }) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: proj,
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0' },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

const managed = (version) => `---\n${AGENT_MARKER(version)}\nname: omelette-coder-xhard\n---\n\nbody\n`;
const named = (text, path) => text.split('\n').filter((l) => l.includes(path));

test('a leftover that is a symlink or a directory, or sits behind a symlinked .claude/agents, is left in place and the run does not crash', () => {
  // A link to a managed file, a dangling link, a directory with the file's name.
  const cases = {
    'a symlink to a managed file': (s, path) => { writeFileSync(join(s.dir, 'real.md'), managed('1.14.7')); symlinkSync(join(s.dir, 'real.md'), path); },
    'a dangling symlink': (s, path) => symlinkSync(join(s.dir, 'nowhere.md'), path),
    'a directory': (s, path) => mkdirSync(path),
  };
  for (const [what, make] of Object.entries(cases)) {
    const s = sandbox();
    mkdirSync(s.agents, { recursive: true });
    const path = join(s.agents, XHARD);
    make(s, path);
    const r = cli(['rules', '--agents'], s);
    assert.equal(r.code, 0, `${what}: ${r.err}`);
    assert.doesNotThrow(() => lstatSync(path), `${what}: still there`);
    assert.equal(named(r.out, path).length, 1, `${what}: named once\n${r.out}`);
    assert.doesNotMatch(named(r.out, path)[0], /^removed /, what);
    assert.doesNotMatch(r.err, /\n\s+at /, `${what}: no stack trace`);
  }

  // The directory that holds the definitions is itself a link: the file behind it is not ours to delete.
  const s = sandbox();
  mkdirSync(join(s.proj, '.claude'), { recursive: true });
  mkdirSync(join(s.dir, 'elsewhere'));
  writeFileSync(join(s.dir, 'elsewhere', XHARD), managed('1.14.7'));
  symlinkSync(join(s.dir, 'elsewhere'), s.agents);
  const r = cli(['rules', '--agents'], s);
  assert.equal(existsSync(join(s.dir, 'elsewhere', XHARD)), true, 'the file behind a symlinked agents directory survives');
  assert.deepEqual(readdirSync(join(s.dir, 'elsewhere')), [XHARD], 'and nothing else was written through the link');
  assert.doesNotMatch(r.err, /\n\s+at /, 'no stack trace');

  // Further up: `.claude` itself is a link (a dotfile manager's), and the file is behind it.
  const t = sandbox();
  mkdirSync(join(t.dir, 'dotfiles', 'agents'), { recursive: true });
  writeFileSync(join(t.dir, 'dotfiles', 'agents', XHARD), managed('1.14.7'));
  symlinkSync(join(t.dir, 'dotfiles'), join(t.proj, '.claude'));
  const r2 = cli(['rules', '--agents'], t);
  assert.equal(existsSync(join(t.dir, 'dotfiles', 'agents', XHARD)), true, 'the file behind a symlinked .claude survives');
  assert.doesNotMatch(r2.err, /\n\s+at /, 'no stack trace');
});

test('a leftover this run cannot remove is reported on stderr, exits 1, and is never claimed removed', { skip: typeof process.getuid === 'function' && process.getuid() === 0 }, () => {
  const s = sandbox();
  assert.equal(cli(['rules', '--agents'], s).code, 0);
  const path = join(s.agents, XHARD);
  writeFileSync(path, managed('1.14.7'));
  chmodSync(s.agents, 0o555); // the five definitions are up to date, so only the leftover's removal can fail
  try {
    const r = cli(['rules', '--agents'], s);
    assert.equal(r.code, 1, r.out + r.err);
    assert.equal(existsSync(path), true);
    assert.equal(named(r.err, path).length, 1, r.err);
    assert.equal(named(r.out, path).length, 0, `no "removed" claim\n${r.out}`);
  } finally { chmodSync(s.agents, 0o755); }
});

test('only a leftover with the AGENTS marker is ours: another kind\'s marker is left alone and named, an older version of ours is removed with its version', () => {
  const rulesKind = `${RULES_MARKER('1.14.7')}\n\nbody\n`;
  const s = sandbox();
  mkdirSync(s.agents, { recursive: true });
  const path = join(s.agents, XHARD);
  writeFileSync(path, rulesKind);
  const kept = cli(['rules', '--agents'], s);
  assert.equal(kept.code, 0, kept.err);
  assert.equal(readFileSync(path, 'utf8'), rulesKind, 'a rules-kind marker is not an agents-kind marker');
  assert.equal(named(kept.out + kept.err, path).length, 1, kept.out + kept.err);

  writeFileSync(path, managed('0.3.1'));
  const gone = cli(['rules', '--agents'], s);
  assert.equal(gone.code, 0, gone.err);
  assert.equal(existsSync(path), false, 'any version of our own marker');
  assert.match(named(gone.out, path)[0], /0\.3\.1/, 'the line says which version was removed');
});

test('rules without --agents never touches or mentions a leftover omelette-coder-xhard.md', () => {
  const s = sandbox();
  mkdirSync(s.agents, { recursive: true });
  const path = join(s.agents, XHARD);
  writeFileSync(path, managed('1.14.7'));
  for (const args of [['rules'], ['rules', '--hooks'], ['rules', '--remove']]) {
    const r = cli(args, s);
    assert.equal(r.code, 0, `${args.join(' ')}: ${r.err}`);
    assert.equal(existsSync(path), true, `${args.join(' ')}: the leftover stays`);
    assert.equal(named(r.out + r.err, path).length, 0, `${args.join(' ')}: nothing said about it\n${r.out}${r.err}`);
  }
});

test('an agents.coderXhard block is ONE warning whatever it holds, never a failure, and the other definitions still render', () => {
  for (const value of ['high', null, [1], {}, { model: 'm', effort: 'turbo' }]) {
    const s = sandbox({ version: 1, agents: { coderXhard: value, tester: { maxTurns: 7 } } });
    const r = cli(['rules', '--agents'], s);
    const label = JSON.stringify(value);
    assert.equal(r.code, 0, `${label}: ${r.err}`);
    const warned = r.err.split('\n').filter((l) => /xhard/i.test(l));
    assert.equal(warned.length, 1, `${label}: ${r.err}`);
    assert.match(warned[0], /removed in 1\.15\.0/, `${label}: the one warning names the removal, not "unknown agent"`);
    assert.equal(readdirSync(s.agents).length, 5, label);
    assert.match(readFileSync(join(s.agents, 'omelette-tester.md'), 'utf8'), /^maxTurns: 7$/m, `${label}: a valid block beside it still applies`);
  }
  // A role spelled in another case is not the removed role's block (config keys are exact), but it is still one warning and no failure.
  for (const key of ['coderxhard', 'CODERXHARD']) {
    const s = sandbox({ version: 1, agents: { [key]: { effort: 'high' } } });
    const r = cli(['rules', '--agents'], s);
    assert.equal(r.code, 0, `${key}: ${r.err}`);
    assert.equal(r.err.split('\n').filter((l) => /xhard/i.test(l)).length, 1, `${key}: ${r.err}`);
    assert.equal(readdirSync(s.agents).length, 5, key);
  }
});

test('set: the removed role beside a valid assignment refuses the whole call and writes nothing; a valid set in a config that still holds the block succeeds and keeps it', () => {
  const s = sandbox();
  for (const args of [['agents.coder.effort=high', 'agents.coderXhard.effort=high'], ['agents.coderXhard.effort=high', 'agents.coder.effort=high']]) {
    const r = cli(['set', ...args], s);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.err, /removed in 1\.15\.0/, r.err);
    assert.equal(r.err.trim().split('\n').length, 1, `one message, not a removal notice plus an unknown-agent one\n${r.err}`);
    assert.equal(existsSync(join(s.dir, 'fleet.config.json')), false, `${args.join(' ')}: the valid half is not applied either`);
  }
  const held = sandbox({ version: 1, agents: { coderXhard: { effort: 'high' } } });
  const ok = cli(['set', 'agents.coder.effort=max'], held);
  assert.equal(ok.code, 0, ok.err);
  const config = JSON.parse(readFileSync(join(held.dir, 'fleet.config.json'), 'utf8'));
  assert.equal(config.agents.coder.effort, 'max');
  assert.deepEqual(config.agents.coderXhard, { effort: 'high' }, 'the operator\'s block is not rewritten or dropped by `set`');
});

test('the superpowers bullet loses only its extra round: every other word is the shipped text', () => {
  const BULLET = '- **Where superpowers is installed, this file wins** — its own skill says CLAUDE.md and rules do, and its sub-agents are told to ignore it. Five of its habits conflict with the rules above and are resolved this way: the coder never commits, the session does; the reviewer gets the spec and the diff, never the coder\'s report; a tester exists and runs the real runner before any review; a review reports findings only, no praise; fix rounds stop at 2–3 and go to the operator, not to five rounds and self-adjudication.';
  for (const merge of ['session', 'pr']) {
    const lines = renderRulesFile('1.2.0', { merge }).split('\n');
    assert.ok(lines.includes(BULLET), `${merge}: the bullet, whole`);
  }
});
