/**
 * omelette-fleet :: test/doctor-stragglers.test.mjs
 * orphans D, doctor: a process whose command line names this package's servers/gemini.mjs and whose parent is pid 1
 * is printed on a `stragglers` row — pid, age, class, path — and doctor's exit code does not change. (`none` is not
 * asserted: the machine running the suite may hold a straggler of its own.) doctor runs from a link to this package,
 * the link kept as its root (`--preserve-symlinks-main`), and the orphan names the link's server file: a scan rooted at
 * this checkout — the guard of a hook test running alongside — does not list it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { psBinary, scanStragglers } from '../core/stragglers.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('doctor names a unit server of this package whose parent is gone, and still exits 0', { timeout: 40_000 }, (t) => {
  const ps = psBinary();
  if (!ps) { t.skip('no ps on this machine'); return; }
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-strag-doctor-')));
  const pkg = join(dir, 'pkg');
  symlinkSync(ROOT, pkg);
  const server = join(pkg, 'servers', 'gemini.mjs');
  // An orphan whose command line names the server file without running it: `node -e` holds 8 s, then exits.
  const made = spawnSync(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 8000)', ${JSON.stringify(server)}], { detached: true, stdio: 'ignore' }); process.stdout.write(String(c.pid)); c.unref();`], { encoding: 'utf8', timeout: 5000 });
  const pid = Number(made.stdout);
  assert.ok(pid > 0, made.stderr);
  try {
    const ppid = Number(spawnSync(ps, ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).stdout.trim());
    if (ppid !== 1) { t.skip(`the orphan's parent is ${ppid || 'not visible'}, not pid 1 (a subreaper, or a sandbox that hides it)`); return; }
    const own = scanStragglers({ root: ROOT });
    assert.equal(own.ok, true, own.why);
    assert.ok(!own.found.some((s) => s.pid === pid), `a scan of this checkout lists the fixture: ${JSON.stringify(own.found)}`);
    const gone = join(dir, 'no-such-cli');
    const r = spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', join(pkg, 'bin', 'omelette-fleet.mjs'), 'doctor'], {
      cwd: dir, encoding: 'utf8', timeout: 30_000,
      env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, OMELETTE_HOME: dir, OMELETTE_UPDATE_CHECK: '0', AGY_BIN: gone, GROK_BIN: gone, CODEX_BIN: gone, VIBE_BIN: gone },
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`^(stragglers {4}| {14})${pid} \\S+ unit server with no parent ${escapeRe(server)}$`, 'm'), r.stdout);
  } finally {
    try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  }
});
