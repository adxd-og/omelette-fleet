/**
 * omelette-fleet :: core/runs.mjs
 * Who owns a `run-*` (gemini_test's, mistral_security_repro's), and the pass that removes the runs a server left
 * behind when it died before its call's own removal (1.15.1).
 *
 * THE OWNER RECORD — `<runDir>/owner.json`, written by core/clone.mjs's prepareClone right after the mkdtemp, before
 * anything else, mode 0600, flag `wx`: `{"v":1,"pid":<the server>,"tool":"<tool>","made":"<ISO time>","kept":<bool>,
 * "ended":false}`, `kept` the tool's keep key (`gemini.testKeep`, `mistral.reproKeep`). Neither sandbox profile lets a
 * command write the run directory's root (units/mistral/repro.sb's RUNS deny), so the record is the unit's alone. When
 * the call is over and its own removal has been tried, the tool calls endRun (a pass must not take a run its own call
 * is still removing; a server that dies before that has a dead pid): the record rewritten with `"ended":true`, through a
 * temp file in the run directory and a rename.
 *
 * WHEN A RUN MAY BE SWEPT (runState), by its record — `kept: true`: never, it is the operator's; `ended: true`, not
 * kept: at once; not ended, its pid alive (`process.kill(pid, 0)` succeeds or says EPERM): no; not ended, its pid gone:
 * at once; no record, or one that does not parse (4 KiB read at most): only when the newest mtime among the run
 * directory and its direct children is more than 24 hours old. A pid the system handed to another process keeps a dead
 * server's run until that process ends — an error in the safe direction, which doctor's `runs` row shows.
 *
 * THE REMOVAL (sweepRun) — each of `clone`, `tmp`, `home` lstat'ed: a link or a file standing there is unlinked, never
 * walked; then `/bin/chmod -R u+rwX` and `/bin/rm -rf` over the ones that are directories and, only where one of them
 * still stands, the same two once more behind a `/usr/bin/find` that clears an ACL that denies delete (it keeps a file
 * whatever its mode is): `chmod -N` on each named pipe, `chmod -h -N` on the rest, never `-RN` or `-h` on a pipe, which
 * they open and wait on for ever. An ACL that denies `list` on a directory with something in it is not cleared, `chmod
 * -N` having to open what it clears: the run stands, with its not-removed line. Each runs under
 * `sandbox-exec -f core/remove.sb -D CLONE=<run>/clone -D TMP=<run>/tmp -D HOME=<run>/home` — writes under those three
 * only, none of the three itself unlinked — no shell, cwd `/`,
 * `PATH=/usr/bin:/bin` its only variable, 30 s each, through core/spawn.mjs's runProcess, so a server told to stop
 * kills it. Then, outside the sandbox, the three directories by rmdir / unlink, `out` recursively (last of the
 * contents, as core/clone.mjs's removal), owner.json, and the run directory by rmdir: anything else standing in the
 * run's root makes that fail — one log line, naming the rm's exit code or signal when it ended so, or the last command
 * the bound stopped, and the run is skipped for the server's life. The unit itself never walks a directory a sandboxed
 * command could have written.
 *
 * THE PASS (sweepRuns) — asynchronous, single-flight per root, and it never rejects: its errors go to the log. It lists
 * the `run-*` under the root (real directories of this user's), takes the sweepable ones oldest first (`made`, else the
 * mtime above), three at most, the server's skipped ones left out; with `reviews` (Mistral's root) it also removes,
 * plainly and recursively, every `review-*` whose newest mtime is more than 24 hours old (no command ever writes there,
 * so this half needs no sandbox). A start while a pass of the root runs is not a second pass: that pass goes round once
 * more when it is done, so the run a call just left is seen. Without /usr/bin/sandbox-exec no run is removed. A root
 * that is absent is never made here. Each tool starts one, never awaiting it, at its first call in the server's life
 * and after every call of it ends; mistral_security_review starts mistral_security_repro's pass. A server told to stop
 * (stopSweeps, core/unit.mjs's shutdown) starts no pass and no further chmod or rm.
 *
 * DOCTOR (runsRow) — one row, only when a runs root holds a `run-*`: how many are kept, in use and to sweep at the next
 * call, by the table above. It counts; it never sweeps.
 *
 * Zero deps.
 */
import { closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SANDBOX_EXEC, sandboxExecFound } from './seatbelt.mjs';
import { runProcess } from './spawn.mjs';

/** The run's owner record, in the run directory's root. */
export const OWNER_FILE = 'owner.json';
/** endRun's temp file, renamed over the record; a server killed between the write and the rename leaves it, and both removals take it. */
export const OWNER_TEMP = 'owner.json.tmp';
/** The most of a record read: past it the record does not parse. */
export const RECORD_MAX = 4096;
/** A run with no record that parses is swept once its newest mtime is older than this. So is a `review-*`. */
export const STALE_MS = 24 * 60 * 60 * 1000;
/** The bound on each of the removal's commands. */
export const SWEEP_BOUND_MS = 30_000;
/** The most runs one pass removes. */
export const PER_PASS = 3;
/** The removal's profile: writes under the run's clone, tmp and home only. */
export const REMOVE_PROFILE = fileURLToPath(new URL('./remove.sb', import.meta.url));

/** The run's directories a sandboxed command could write, and the profile parameter each is. */
const CONTENTS = [['clone', 'CLONE'], ['tmp', 'TMP'], ['home', 'HOME']];

/** The rows of the sweep table, as the log line names them. */
export const ROWS = {
  kept: 'kept: true',
  ended: 'ended: true, not kept',
  live: 'not ended, its pid alive',
  gone: 'not ended, its pid gone',
  none: 'no record, or one that does not parse',
};

/**
 * The run's owner record, written once: right after the run directory is made, before anything else in it.
 * Throws as writeFileSync does (`wx`: a record already there is an error).
 * @param {string} runDir
 * @param {{tool: string, kept?: boolean, pid?: number, made?: Date}} o
 */
export function writeOwner(runDir, { tool, kept = false, pid = process.pid, made = new Date() }) {
  const record = { v: 1, pid, tool, made: made.toISOString(), kept: kept === true, ended: false };
  writeFileSync(join(runDir, OWNER_FILE), JSON.stringify(record), { flag: 'wx', mode: 0o600 });
}

/** A record the table can read: version 1, a positive whole pid, `kept` and `ended` booleans. */
const readable = (r) => !!r && typeof r === 'object' && r.v === 1 && Number.isInteger(r.pid) && r.pid > 0
  && typeof r.kept === 'boolean' && typeof r.ended === 'boolean';

/**
 * The run's owner record, or null when there is none or it does not parse: a regular file (no link followed, never a
 * FIFO waited on), its first RECORD_MAX bytes read as JSON, a record the table can read.
 * @returns {{v: 1, pid: number, tool?: string, made?: string, kept: boolean, ended: boolean}|null}
 */
export function readOwner(runDir) {
  let fd;
  try { fd = openSync(join(runDir, OWNER_FILE), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK); } catch { return null; }
  try {
    if (!fstatSync(fd).isFile()) return null;
    const buf = Buffer.alloc(RECORD_MAX);
    let got = 0;
    while (got < RECORD_MAX) {
      const n = readSync(fd, buf, got, RECORD_MAX - got, null);
      if (n <= 0) break;
      got += n;
    }
    const record = JSON.parse(buf.subarray(0, got).toString('utf8'));
    return readable(record) ? record : null;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/**
 * The call is over: the run's record rewritten with `"ended":true`, the rest as it was — a temp file in the run
 * directory, then a rename over the record. Never throws (it runs in a call's `finally`).
 * @returns {boolean} false when there was no record to end, or the rewrite failed
 */
export function endRun(runDir) {
  const record = readOwner(runDir);
  if (!record) return false;
  const temp = join(runDir, OWNER_TEMP);
  try {
    rmSync(temp, { force: true });
    writeFileSync(temp, JSON.stringify({ ...record, ended: true }), { flag: 'wx', mode: 0o600 });
    renameSync(temp, join(runDir, OWNER_FILE));
    return true;
  } catch {
    try { rmSync(temp, { force: true }); } catch { /* left: the removal's last rmdir names the run */ }
    return false;
  }
}

/** `pid` names a live process: `process.kill(pid, 0)` succeeds, or fails with EPERM (another user's). */
export function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return !!e && e.code === 'EPERM';
  }
}

/** The newest mtime (ms) among `dir` and its direct children, lstat'ed; null when `dir` cannot be read. */
function newestMtime(dir) {
  try {
    let newest = lstatSync(dir).mtimeMs;
    for (const name of readdirSync(dir)) {
      try { newest = Math.max(newest, lstatSync(join(dir, name)).mtimeMs); } catch { /* gone meanwhile */ }
    }
    return newest;
  } catch {
    return null;
  }
}

/**
 * Where the run stands in the sweep table: `state` — `kept`, `in use` (not swept now, not kept) or `sweep` — the
 * table's `row`, and `at`, the time it is ordered by (`made`, else the newest mtime; null when neither is known).
 * @param {string} runDir
 * @param {{now?: number, isAlive?: (pid: number) => boolean}} [o]
 */
export function runState(runDir, { now = Date.now(), isAlive = pidAlive } = {}) {
  const record = readOwner(runDir);
  if (!record) {
    const at = newestMtime(runDir);
    const old = at !== null && now - at > STALE_MS;
    return { state: old ? 'sweep' : 'in use', row: ROWS.none, at };
  }
  const made = Date.parse(record.made);
  const at = Number.isFinite(made) ? made : newestMtime(runDir);
  if (record.kept) return { state: 'kept', row: ROWS.kept, at };
  if (record.ended) return { state: 'sweep', row: ROWS.ended, at };
  if (isAlive(record.pid)) return { state: 'in use', row: ROWS.live, at };
  return { state: 'sweep', row: ROWS.gone, at };
}

/** `p` gone, never followed: rmdir, or unlink when a link or a file stands there; absent is gone. */
function removeEntry(p) {
  try { rmdirSync(p); } catch (e) {
    if (e && e.code === 'ENOENT') return;
    if (e && e.code === 'ENOTDIR') { unlinkSync(p); return; }
    throw e;
  }
}

/** What a removal runs over the directories `dirs` that still stand, and before it where an ACL may hold them. */
const REMOVE = (dirs) => [['/bin/chmod', '-R', 'u+rwX', ...dirs], ['/bin/rm', '-rf', ...dirs]];
const CLEAR_ACLS = (dirs) => ['/usr/bin/find', ...dirs, '-type', 'p', '-exec', '/bin/chmod', '-N', '{}', '+', '-o', '-exec', '/bin/chmod', '-h', '-N', '{}', '+'];

/**
 * How the removal's commands ended, for the not-removed line: the last rm's signal, or its code other than 0 and 1; else
 * the same of the last command before it that ended so — an earlier rm by its signal or such a code, any other by its
 * signal alone, the bound's included; '' when none did. The rm's code 1 says nothing: under
 * the profile it cannot remove the three directories themselves, so it ends 1 on every run.
 */
function endOf(ends) {
  const note = ({ name, res }) => {
    if (!res || typeof res !== 'object' || res.code === undefined) return '';
    if (name === '/bin/rm' && res.code !== null && res.code !== 0 && res.code !== 1) return ` (/bin/rm: code ${res.code})`;
    return res.signal ? ` (${name}: signal ${res.signal})` : '';
  };
  const rms = ends.filter(({ name }) => name === '/bin/rm');
  return [...ends, ...rms.slice(-1)].map(note).filter(Boolean).at(-1) ?? '';
}

/**
 * One run removed (see the header, THE REMOVAL): `<tool> sweep: removed <runDir> (<row>)`, or
 * `<tool> sweep: not removed: <runDir> — <error>`, how the commands ended (endOf) behind it. Never rejects. `runDir`
 * must be a real path: the profile's parameters are made from it. `spawn` is runProcess's seam for a test, `boundMs`
 * the bound on each command. `halted`, checked before each spawn: when it says so the run is left as it is (`— the
 * server is stopping`).
 * @returns {Promise<boolean>} true when the run directory is gone
 */
export async function sweepRun(runDir, { tool, row, log = () => {}, spawn = runProcess, boundMs = SWEEP_BOUND_MS, halted = () => false }) {
  const ends = [];
  try {
    let dirs = [];
    for (const [name] of CONTENTS) {
      const p = join(runDir, name);
      let st;
      try { st = lstatSync(p); } catch (e) {
        if (e && e.code === 'ENOENT') continue;
        throw e;
      }
      if (st.isDirectory()) dirs.push(p);
      else unlinkSync(p);
    }
    const params = CONTENTS.flatMap(([name, param]) => ['-D', `${param}=${join(runDir, name)}`]);
    // Each command under the profile, in turn; false when the server was told to stop.
    const each = async (commands) => {
      for (const cmd of commands) {
        if (halted()) return false;
        // env {} with PATH as the only extra: buildChildEnv selects nothing from an empty parent, so PATH is the child's
        // only variable (no allowlist entry, no OMELETTE_ENV_PASSTHROUGH of the server's).
        const res = await spawn({
          bin: SANDBOX_EXEC, args: ['-f', REMOVE_PROFILE, ...params, ...cmd],
          cwd: '/', env: {}, extraEnv: { PATH: '/usr/bin:/bin' }, hardKillMs: boundMs,
        });
        ends.push({ name: cmd[0], res });
      }
      return true;
    };
    for (const clearing of [false, true]) {
      if (!dirs.length) break;
      if (!await each([...(clearing ? [CLEAR_ACLS(dirs)] : []), ...REMOVE(dirs)])) {
        log(`${tool} sweep: not removed: ${runDir} — the server is stopping`);
        return false;
      }
      dirs = dirs.filter((dir) => {
        try { removeEntry(dir); return false; } catch (e) {
          if (clearing) throw e;
          return true;
        }
      });
    }
    rmSync(join(runDir, 'out'), { recursive: true, force: true });
    removeEntry(join(runDir, OWNER_TEMP));
    removeEntry(join(runDir, OWNER_FILE));
    removeEntry(runDir);
    log(`${tool} sweep: removed ${runDir} (${row})`);
    return true;
  } catch (e) {
    // A code or a signal, never a stderr: the clone's file names stay out of the log.
    log(`${tool} sweep: not removed: ${runDir} — ${(e && e.message) || e}${endOf(ends)}`);
    return false;
  }
}

/** `root` resolved when it is a real directory of this user's (lstat: a link is not one); null otherwise, or absent. */
function ownRoot(root) {
  try {
    const st = lstatSync(root);
    if (!st.isDirectory()) return null;
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return null;
    return realpathSync(root);
  } catch {
    return null;
  }
}

/** The entries of `root` named `<prefix>…` that are real directories of this user's (lstat), as paths. */
function ownDirs(root, prefix) {
  let names;
  try { names = readdirSync(root); } catch { return []; }
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  return names.filter((n) => n.startsWith(prefix)).map((n) => join(root, n)).filter((p) => {
    try {
      const st = lstatSync(p);
      return st.isDirectory() && (uid === null || st.uid === uid);
    } catch { return false; }
  });
}

/**
 * A server's sweeper: its passes in flight, one per root, and the runs it could not remove, skipped for its life.
 * One per server (the module's own below); a test makes two to stand for two servers on one root.
 */
export function createSweeper() {
  const passes = new Map();
  const skipped = new Set();
  let stopped = false;

  async function pass({ root, tool, log = () => {}, now = Date.now, isAlive = pidAlive, spawn = null, boundMs = SWEEP_BOUND_MS, reviews = false }) {
    const done = { removed: [], failed: [] };
    const real = ownRoot(root);
    if (!real) return done;
    const t = now();
    const order = (r) => (r.at === null || r.at === undefined ? Infinity : r.at);
    // No sandbox-exec, no run removed: nothing here empties one unsandboxed. A test's `spawn` stands in for both.
    const due = (spawn || sandboxExecFound() ? ownDirs(real, 'run-') : [])
      .filter((dir) => !skipped.has(dir))
      .map((dir) => ({ dir, ...runState(dir, { now: t, isAlive }) }))
      .filter((r) => r.state === 'sweep')
      .sort((a, b) => order(a) - order(b) || 0)
      .slice(0, PER_PASS);
    for (const r of due) {
      if (stopped) return done;
      if (await sweepRun(r.dir, { tool, row: r.row, log, spawn: spawn || runProcess, boundMs, halted: () => stopped })) done.removed.push(r.dir);
      else {
        // A run the stop halted is left as it is, not skipped: the server is going away.
        if (!stopped) skipped.add(r.dir);
        done.failed.push(r.dir);
      }
    }
    if (stopped) return done;
    if (reviews) {
      for (const dir of ownDirs(real, 'review-')) {
        const at = newestMtime(dir);
        if (at === null || t - at <= STALE_MS) continue;
        try {
          rmSync(dir, { recursive: true, force: true });
          done.removed.push(dir);
          log(`${tool} sweep: removed ${dir} (a review spool more than 24 hours old)`);
        } catch (e) {
          done.failed.push(dir);
          log(`${tool} sweep: not removed: ${dir} — ${(e && e.message) || e}`);
        }
      }
    }
    return done;
  }

  /**
   * The pass over `root` (see the header, THE PASS), started at once; the promise is for a test — a tool never awaits
   * it. It never rejects: `{ removed, failed }`, the paths of every round it went. `now`, `isAlive`, `spawn` and
   * `boundMs` are seams for a test; `reviews` adds the `review-*` spools (Mistral's root).
   * @param {{root: string, tool: string, log?: (line: string) => void, now?: () => number, isAlive?: (pid: number) => boolean,
   *          spawn?: Function|null, boundMs?: number, reviews?: boolean}} o
   * @returns {Promise<{removed: string[], failed: string[]}>}
   */
  function sweepRuns(o) {
    if (stopped) return Promise.resolve({ removed: [], failed: [] });
    const running = passes.get(o.root);
    if (running) {
      running.again = o;
      return running.done;
    }
    const entry = { again: null, done: null };
    passes.set(o.root, entry);
    entry.done = (async () => {
      const all = { removed: [], failed: [] };
      try {
        for (let next = o; next; next = entry.again) {
          entry.again = null;
          const r = await pass(next);
          all.removed.push(...r.removed);
          all.failed.push(...r.failed);
        }
      } catch (e) {
        try { (o.log || (() => {}))(`${o.tool} sweep: ${(e && e.message) || e}`); } catch { /* the log is not the pass's to fail */ }
      } finally {
        passes.delete(o.root);
      }
      return all;
    })();
    return entry.done;
  }

  /** The server is told to stop: no pass starts from now on, and the one running starts no further spawn. */
  function stop() {
    stopped = true;
  }

  return { sweepRuns, skipped, stop };
}

const SERVER = createSweeper();

/** This server's pass over a runs root (createSweeper's sweepRuns, one sweeper per process). */
export const sweepRuns = (o) => SERVER.sweepRuns(o);

/** This server is told to stop (core/unit.mjs's shutdown): its sweeper starts nothing more. */
export const stopSweeps = () => SERVER.stop();

/**
 * The `run-*` under `roots`, counted by the sweep table: `{ kept, inUse, toSweep, runs }`. A root that is absent, a
 * link or another user's counts nothing; nothing is made or removed.
 * @param {string[]} roots
 * @param {{now?: number, isAlive?: (pid: number) => boolean}} [o]
 */
export function countRuns(roots, { now = Date.now(), isAlive = pidAlive } = {}) {
  const n = { kept: 0, inUse: 0, toSweep: 0, runs: 0 };
  for (const root of roots) {
    const real = ownRoot(root);
    if (!real) continue;
    for (const dir of ownDirs(real, 'run-')) {
      const { state } = runState(dir, { now, isAlive });
      n.runs++;
      if (state === 'kept') n.kept++;
      else if (state === 'sweep') n.toSweep++;
      else n.inUse++;
    }
  }
  return n;
}

/**
 * Doctor's `runs` row: `runs          <n> kept, <n> in use, <n> to sweep at the next call`, the counts of every root
 * summed, a zero count left out; null when no root holds a `run-*`.
 * @param {string[]} roots
 * @param {{now?: number, isAlive?: (pid: number) => boolean}} [o]
 * @returns {string|null}
 */
export function runsRow(roots, o) {
  const n = countRuns(roots, o);
  if (!n.runs) return null;
  const parts = [[n.kept, 'kept'], [n.inUse, 'in use'], [n.toSweep, 'to sweep at the next call']]
    .filter(([count]) => count > 0)
    .map(([count, what]) => `${count} ${what}`);
  return `runs          ${parts.join(', ')}`;
}
