/**
 * omelette-fleet :: test/tester-orphans-fix.test.mjs
 * orphans fix round, ruling 1 (core/spawn.mjs, settle 'exit'): at the end of the 1 s pipe wait the group is signalled
 * only when it stayed after the CLI's exit AND still has a member then. The fix round's own row covers a group empty
 * throughout; these cover the two edges it leaves open:
 *   - a group that emptied DURING the wait is not signalled (an empty group's id is free);
 *   - a group that was empty AT the exit and holds a member again at the wait's end (the id reused by a stranger) is
 *     not signalled — the check is made at the exit, not only at the wait's end.
 * Every spawn here is bounded; the pipe holders are killed in `finally`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from '../core/spawn.mjs';

const killQuietly = (pid) => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } };
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), 'omelette-orphans-fix-')));

/**
 * A fake CLI: answers `--version`, leaves a detached child holding stdout and stderr for 8 s (so `close` cannot come
 * and the 1 s wait is what ends the probe), optionally leaves a member of its own group that lives `memberS` s with
 * its stdio ignored, writes `<dir>/exited` and exits.
 */
function cli(dir, { memberS = 0 } = {}) {
  const p = join(dir, 'fake-cli');
  const pids = join(dir, 'pids');
  writeFileSync(p, [
    `#!${process.execPath}`,
    "const { spawn } = require('child_process');",
    "const { appendFileSync, writeFileSync } = require('fs');",
    `const h = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 8000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] });`,
    `appendFileSync(${JSON.stringify(pids)}, h.pid + '\\n'); h.unref();`,
    memberS ? `const m = spawn('/bin/sleep', ['${memberS}'], { stdio: 'ignore' }); appendFileSync(${JSON.stringify(pids)}, m.pid + '\\n'); m.unref();` : '',
    "console.log('fake 1.2.3');",
    `writeFileSync(${JSON.stringify(join(dir, 'exited'))}, String(Date.now()));`,
    'process.exit(0);',
  ].join('\n'));
  chmodSync(p, 0o755);
  return {
    bin: p,
    exited: join(dir, 'exited'),
    cleanup: () => { if (existsSync(pids)) for (const l of readFileSync(pids, 'utf8').split('\n').filter(Boolean)) killQuietly(Number(l)); },
  };
}

/** The signals (not the existence checks) sent to a process group by `process.kill`, recorded and not delivered. */
function recordGroupSignals(t) {
  const real = process.kill.bind(process);
  const sent = [];
  t.mock.method(process, 'kill', (pid, sig) => {
    if (typeof pid === 'number' && pid < 0 && sig !== 0) { sent.push([pid, sig]); return true; }
    return real(pid, sig);
  });
  return { sent };
}

test("settle 'exit': a group that emptied during the wait is not signalled at its end", { timeout: 20_000 }, async (t) => {
  const fake = cli(scratch(), { memberS: 0.3 });
  const rec = recordGroupSignals(t);
  try {
    const r = await runProcess({ bin: fake.bin, args: ['--version'], hardKillMs: 10_000, settle: 'exit' });
    assert.equal(r.stdout, 'fake 1.2.3\n');
    assert.deepEqual(rec.sent, [], 'a group signal at the wait end, for a group whose last member had gone');
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});

test("settle 'exit': a group empty at the exit and occupied again at the wait's end is not signalled — its id is another's", { timeout: 20_000 }, async (t) => {
  const dir = scratch();
  const fake = cli(dir);
  const real = process.kill.bind(process);
  const sent = [];
  let firstSeen = 0;
  // The id's reuse, simulated: the group looks empty for the first 400 ms after the CLI wrote its exit marker, and has a
  // member from then on. The real group is empty throughout (the holder sits in a group of its own).
  t.mock.method(process, 'kill', (pid, sig) => {
    if (typeof pid === 'number' && pid < 0) {
      if (sig !== 0) { sent.push([pid, sig]); return true; }
      if (!existsSync(fake.exited)) return real(pid, sig);
      if (!firstSeen) firstSeen = Date.now();
      if (Date.now() - firstSeen < 400) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' });
      return true;
    }
    return real(pid, sig);
  });
  try {
    const r = await runProcess({ bin: fake.bin, args: ['--version'], hardKillMs: 10_000, settle: 'exit' });
    assert.equal(r.stdout, 'fake 1.2.3\n');
    assert.ok(firstSeen > 0, 'the simulated reuse never came into play: the exit marker was not seen');
    assert.deepEqual(sent, [], 'a group signal at the wait end, for a group that was empty at the CLI exit');
  } finally { t.mock.restoreAll(); fake.cleanup(); }
});
