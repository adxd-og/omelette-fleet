/**
 * omelette-fleet :: test/tester-debt-m1.test.mjs
 * Tester row for debt M1: the mod's gate and core/ledger.mjs read one `branch:`
 * header alike — the same texts through both, and git is asked by the gate for
 * exactly the name `core` would ask it for. A node test, since the kit cannot
 * import core.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLedgerHeader, STANDING_BRANCHES } from '../core/ledger.mjs';
import { gateReading } from '../mods/omelette-fleet/hooks/handoff.mjs';

/** The names the gate asks git about for a project of one ledger reading `text`. */
async function asked(text) {
  const names = [];
  const $ = {
    fs: {
      list: async () => [{ name: 'ledger-x.md', kind: 'file', isLink: false, size: text.length, mtimeMs: 0 }],
      read: async () => text,
    },
    process: { run: async (argv) => { names.push(argv.at(-1).slice('refs/heads/'.length)); return { exitCode: 0, stdout: '', stderr: '' }; } },
  };
  await gateReading($, '/proj', 0);
  return names;
}

const NAMES = [
  'feat/x', 'release/1.2_x', 'Fix-9', '.dot', '/lead', 'a-', 'a.lockx', 'x.lock/y', 'x.lock', '-x', 'a..b', 'a//b', 'x/', 'x.',
  'a@b', 'a~1', 'a^', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', 'a$b', 'a;b', 'café', 'main', 'master', 'trunk', 'two words', '',
  'n'.repeat(128),
];

const HEADERS = [
  ...NAMES.map((name) => `# ledger\nbranch: ${name}\n`),
  'branch:feat/x\n',
  'branch:\tfeat/x\t\n',
  '# ledger\r\nbranch: feat/x\r\n',
  'Branch: feat/x\n',
  ' branch: feat/x\n',
  'branch: feat/first\nbranch: feat/second\n',
  'branch: a b\nbranch: feat/second\n',
  `${'\n'.repeat(19)}branch: feat/line20\n`,
  `${'\n'.repeat(20)}branch: feat/line21\n`,
];

test('a git run of the gate is in the project read and under a 2 s clock', async () => {
  const inits = [];
  const $ = {
    fs: {
      list: async () => [{ name: 'ledger-x.md', kind: 'file', isLink: false, size: 16, mtimeMs: 0 }],
      read: async () => 'branch: feat/x\n',
    },
    process: { run: async (_argv, init) => { inits.push(init); return { exitCode: 0, stdout: '', stderr: '' }; } },
  };
  await gateReading($, '/proj', 0);
  assert.deepEqual(inits, [{ cwd: '/proj', timeoutMs: 2000 }]);
});

test('the gate asks git for the branch core reads from a header, and for no other', async () => {
  for (const text of HEADERS) {
    const branch = parseLedgerHeader(text);
    const expected = branch === null || STANDING_BRANCHES.includes(branch) ? [] : [branch];
    assert.deepEqual(await asked(text), expected, JSON.stringify(text));
  }
});
