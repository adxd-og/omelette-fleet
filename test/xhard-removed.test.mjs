// Harness 2026-12-10, G1 (spec .omelette/specs/2026-12-10-harness-design.md,
// "G1. The `xhard` rung goes"): `rules --agents` writes five definitions; a
// managed `omelette-coder-xhard.md` an install already has is removed by the
// next run, one that is not ours is left and named; `agents.coderXhard` in the
// fleet config warns once and is ignored; `set` refuses it. Every run is the
// CLI as a child process, in a throwaway home and project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_MARKER } from '../core/rules.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, 'bin', 'omelette-fleet.mjs');

const FIVE = ['omelette-coder-hard.md', 'omelette-coder-medium.md', 'omelette-coder.md', 'omelette-reviewer.md', 'omelette-tester.md'];
const XHARD = 'omelette-coder-xhard.md';

/** A throwaway home with a project in it, and a fleet config when one is given. */
function sandbox(config) {
  // The prefix must not hold "xhard": the clean-install test reads every line for it.
  const dir = mkdtempSync(join(tmpdir(), 'omelette-g1-'));
  const proj = join(dir, 'proj');
  mkdirSync(proj);
  if (config !== undefined) writeFileSync(join(dir, 'fleet.config.json'), JSON.stringify(config));
  return { dir, proj };
}

/** The CLI as a child process, HOME and OMELETTE_HOME inside the sandbox — never the real ones. */
function cli(args, { dir, cwd, env = {} }) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: process.env.PATH, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', ...env },
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

/** A definition as an earlier release rendered it: the agent marker on line 2. */
const managedXhard = (version = '1.14.7') => `---\n${AGENT_MARKER(version)}\nname: omelette-coder-xhard\nmodel: claude-fable-5-2\neffort: xhigh\n---\n\nThe extra-hard coder.\n`;

/** Puts a file named omelette-coder-xhard.md into <agentsDir>, creating the directory. */
function plant(agentsDir, text) {
  mkdirSync(agentsDir, { recursive: true });
  const path = join(agentsDir, XHARD);
  writeFileSync(path, text);
  return path;
}

const linesNaming = (text, path) => text.split('\n').filter((l) => l.includes(path));

test('rules --agents writes five definitions and no omelette-coder-xhard.md, and says nothing about the rung on a clean install', () => {
  const { dir, proj } = sandbox();
  const r = cli(['rules', '--agents'], { dir, cwd: proj });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(readdirSync(join(proj, '.claude', 'agents')).sort(), FIVE);
  assert.doesNotMatch(r.out + r.err, /xhard/i);
});

test('a managed omelette-coder-xhard.md is removed by the next rules --agents, with one line naming it', () => {
  const { dir, proj } = sandbox();
  const path = plant(join(proj, '.claude', 'agents'), managedXhard());
  const r = cli(['rules', '--agents'], { dir, cwd: proj });
  assert.equal(r.code, 0, r.err);
  assert.equal(existsSync(path), false, 'the managed leftover is gone');
  const named = linesNaming(r.out, path);
  assert.equal(named.length, 1, r.out);
  assert.match(named[0], /^removed /);
  assert.match(named[0], /1\.15\.0/, 'the line says which release stopped shipping it');
  assert.equal(linesNaming(r.err, path).length, 0, r.err);
  assert.deepEqual(readdirSync(join(proj, '.claude', 'agents')).sort(), FIVE);
});

test('under --dry-run the managed omelette-coder-xhard.md stays and the same one line names it', () => {
  const { dir, proj } = sandbox();
  const text = managedXhard();
  const path = plant(join(proj, '.claude', 'agents'), text);
  const r = cli(['rules', '--agents', '--dry-run'], { dir, cwd: proj });
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(path, 'utf8'), text, 'nothing removed');
  const named = linesNaming(r.out, path);
  assert.equal(named.length, 1, r.out);
  assert.match(named[0], /^would remove /);
  assert.match(named[0], /1\.15\.0/);
});

test('an omelette-coder-xhard.md without our marker is left alone and named in one line; the run still succeeds', () => {
  const { dir, proj } = sandbox();
  const text = '---\nname: omelette-coder-xhard\nmodel: claude-fable-5-2\n---\n\nMy own extra-hard coder.\n';
  const path = plant(join(proj, '.claude', 'agents'), text);
  const r = cli(['rules', '--agents'], { dir, cwd: proj });
  assert.equal(r.code, 0, r.err);
  assert.equal(readFileSync(path, 'utf8'), text, 'the operator\'s own file is untouched');
  const named = linesNaming(r.out + r.err, path);
  assert.equal(named.length, 1, r.out + r.err);
  assert.doesNotMatch(named[0], /^(would )?remove/);
});

test('--global: a managed omelette-coder-xhard.md under CLAUDE_CONFIG_DIR is removed the same way', () => {
  const { dir, proj } = sandbox();
  const cfg = join(dir, 'cfgdir');
  const path = plant(join(cfg, 'agents'), managedXhard());
  const r = cli(['rules', '--global', '--agents'], { dir, cwd: proj, env: { CLAUDE_CONFIG_DIR: cfg } });
  assert.equal(r.code, 0, r.err);
  assert.equal(existsSync(path), false);
  assert.equal(linesNaming(r.out, path).length, 1, r.out);
  assert.deepEqual(readdirSync(join(cfg, 'agents')).sort(), FIVE);
});

test('--print touches nothing and prints no removal line; --remove --agents takes the managed leftover with the rest', () => {
  const { dir, proj } = sandbox();
  const path = plant(join(proj, '.claude', 'agents'), managedXhard());
  const printed = cli(['rules', '--agents', '--print'], { dir, cwd: proj });
  assert.equal(printed.code, 0, printed.err);
  assert.ok(existsSync(path), '--print removes nothing');
  assert.equal(linesNaming(printed.out + printed.err, path).length, 0);
  const removed = cli(['rules', '--agents', '--remove'], { dir, cwd: proj });
  assert.equal(removed.code, 0, removed.err);
  assert.equal(existsSync(path), false);
  assert.equal(linesNaming(removed.out, path).length, 1, removed.out);
});

test('agents.coderXhard in the fleet config warns once, naming the removal, and every other definition still renders from its settings', () => {
  const { dir, proj } = sandbox({ version: 1, agents: { coderXhard: { effort: 'high', model: 'claude-opus-5-5' }, coderHard: { effort: 'max' } } });
  const r = cli(['rules', '--agents'], { dir, cwd: proj });
  assert.equal(r.code, 0, r.err);
  const warned = r.err.split('\n').filter((l) => /coderXhard/.test(l));
  assert.equal(warned.length, 1, r.err);
  assert.match(warned[0], /removed in 1\.15\.0/);
  assert.deepEqual(readdirSync(join(proj, '.claude', 'agents')).sort(), FIVE);
  assert.match(readFileSync(join(proj, '.claude', 'agents', 'omelette-coder-hard.md'), 'utf8'), /^effort: max$/m, 'the hard coder still takes its own setting');
});

test('set agents.coderXhard.<key> is refused with the removal named, in any case, and writes nothing', () => {
  for (const key of ['agents.coderXhard.effort=high', 'agents.coderxhard.model=claude-opus-5-5']) {
    const { dir, proj } = sandbox();
    const r = cli(['set', key], { dir, cwd: proj });
    assert.notEqual(r.code, 0, `${key}: refused`);
    assert.match(r.err, /removed in 1\.15\.0/, r.err);
    assert.equal(existsSync(join(dir, 'fleet.config.json')), false, `${key}: no config written`);
  }
});
