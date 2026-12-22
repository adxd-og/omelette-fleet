// Tester, Task L: what the task's own tests leave open — a link that resolves to nothing is still a link to unlink, a
// home reached through a link is refused before anything in it is removed, a home that is not writable does not stop
// the run, and the sign-in help goes by the words wherever they stand in Vibe's message.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureHome } from '../units/mistral/home.mjs';
import { catalog, extractResult } from '../units/mistral/adapter.mjs';

const BASE = mkdtempSync(join(tmpdir(), 'omelette-tester-taskl-'));
after(() => rmSync(BASE, { recursive: true, force: true }));

const PINNED = '{"mechanism":"api_key","source":"inferred"}';

test('a dangling symlink of that name is unlinked too, so Vibe cannot write through it, and nothing appears at its target', () => {
  const home = mkdtempSync(join(BASE, 'fleet-'));
  const { dir } = ensureHome({ home, profile: 'review' });
  const target = join(home, 'outside.json');
  const pin = join(dir, 'auth_mechanism.json');
  symlinkSync(target, pin);
  const logs = [];
  assert.equal(ensureHome({ home, profile: 'review', log: (m) => logs.push(m) }).rendered, false);
  assert.throws(() => lstatSync(pin), { code: 'ENOENT' });
  assert.throws(() => lstatSync(target), { code: 'ENOENT' });
  assert.deepEqual(logs, []);
});

for (const [what, link] of [['<home>/vibe', ['vibe']], ['<home>/vibe/review', ['vibe', 'review']]]) {
  test(`${what} a symlink: the home is refused and the file of that name behind the link stays`, () => {
    const home = mkdtempSync(join(BASE, 'fleet-'));
    ensureHome({ home, profile: 'review' });
    const at = join(home, ...link);
    // The same tree, moved out of the fleet home and reached through a link: what a pointer to a foreign home looks like.
    const elsewhere = join(mkdtempSync(join(BASE, 'foreign-')), 'moved');
    mkdirSync(join(home, 'vibe'), { recursive: true });
    renameSync(at, elsewhere);
    symlinkSync(elsewhere, at);
    const foreign = join(home, 'vibe', 'review', 'auth_mechanism.json'); // spelled through the link
    writeFileSync(foreign, PINNED);
    assert.throws(() => ensureHome({ home, profile: 'review' }), /is a symlink/);
    assert.equal(readFileSync(foreign, 'utf8'), PINNED);
  });
}

test('a home that is not writable: the removal that fails is one log line with the path and EACCES, the home is returned', { skip: process.getuid?.() === 0 && 'root writes anywhere' }, () => {
  const home = mkdtempSync(join(BASE, 'fleet-'));
  const { dir } = ensureHome({ home, profile: 'review' });
  const pin = join(dir, 'auth_mechanism.json');
  writeFileSync(pin, PINNED);
  chmodSync(dir, 0o500);
  try {
    const logs = [];
    assert.deepEqual(ensureHome({ home, profile: 'review', log: (m) => logs.push(m) }), { dir, rendered: false });
    assert.deepEqual(logs, [`mistral: could not remove ${pin} (EACCES)`]);
  } finally {
    chmodSync(dir, 0o700);
  }
});

test('the sign-in help goes with the missing key wherever the words stand in the message', () => {
  const exp = { outcome: 'config_error', error: { message: 'Error: Missing MISTRAL_API_KEY environment variable' }, config: null };
  assert.throws(
    () => extractResult({ stdout: '', code: 1 }, exp, { requested: catalog.ids[0], timeoutS: 60 }),
    { message: /did not start the run .*— outcome=config_error — run `vibe` once in a terminal and sign in/ },
  );
});
