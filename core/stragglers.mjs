/**
 * omelette-fleet :: core/stragglers.mjs
 * What the fleet or its tests left running (1.14.7, spec git show 376fc0a:docs/superpowers/specs/2026-12-09-orphans-design.md, D):
 * one `ps -axo pid=,ppid=,uid=,etime=,command=`, no shell, bounded (5 s for doctor, 1 s for the guard), read for two
 * classes among this user's processes (orphans-2 T3) — and nothing is killed: a pid's command line is not proof of
 * ownership.
 *   1. a unit server with no parent: a node process whose command names `<root>/servers/<unit>.mjs` of this package
 *      as a word of its own, and the parent is pid 1;
 *   2. a node process under a fleet scratch, older than 10 minutes: the command names a path under the temp root's
 *      `omelette-<name>`, a name the fleet could have written (1–64 of `[A-Za-z0-9._-]`) — the root as given and as
 *      its real path (on macOS /var is /private/var).
 * The scan sees what `ps` shows it: under a sandbox that hides other processes it finds nothing.
 *
 * The row's shape and the self-and-ancestors walk are scripts/mutants.mjs's (`processTable`, `findProcesses`), copied
 * rather than imported: that script's reporter copy stands alone on node built-ins (its `copyFileSync(SELF`).
 *
 * Zero deps. Read by bin/omelette-fleet.mjs (doctor) and hooks/omelette-guard.mjs (SessionStart, PreCompact).
 */
import { spawnSync } from 'node:child_process';
import { accessSync, constants, realpathSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import { basename, resolve } from 'node:path';
import { visible } from './log.mjs';

/** The one `ps` the scan runs (spec D), its arguments as given. */
export const PS_ARGV = Object.freeze(['-axo', 'pid=,ppid=,uid=,etime=,command=']);
/** doctor's bound on that `ps`; the guard passes its own, 1 s. */
export const DOCTOR_PS_MS = 5000;
/** A scratch process is a straggler past this age, in seconds: 10 minutes. */
export const SCRATCH_MIN_AGE_S = 600;
/** The unit servers whose files class 1 looks for. */
export const SERVER_UNITS = Object.freeze(['gemini', 'grok', 'codex', 'mistral']);
/** The guard's line names this many processes at most. */
export const LINE_MAX = 3;
/** A path in a printed row is cut to this many characters, the last of them an ellipsis. */
const PATH_SHOWN = 160;
const PS_MAX_BYTES = 16 * 1024 * 1024;
const KIND_LABEL = Object.freeze({ server: 'unit server with no parent', scratch: 'node under a fleet scratch' });

/** `ps`'s elapsed time, `[[dd-]hh:]mm:ss`, in seconds — or null for anything else. */
export function etimeSeconds(etime) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(etime ?? '').trim());
  if (!m) return null;
  return Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

/** `ps -o pid=,ppid=,uid=,etime=,command=` output as rows `{ pid, ppid, uid, etime, ageS, command }`; a line of another shape is skipped. */
export function parsePs(text) {
  const rows = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/s.exec(line);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), uid: Number(m[3]), etime: m[4], ageS: etimeSeconds(m[4]), command: m[5] });
  }
  return rows;
}

/** Slack over the machine's uptime, in seconds: `ps` and `os.uptime()` read two clocks. */
const UPTIME_SLACK_S = 60;
/** The machine's uptime in seconds; Infinity where a sandbox refuses it (EPERM on macOS), so no age is dropped. */
const machineUpS = () => { try { return uptime(); } catch { return Infinity; } };
/** `rows` with an age past the machine's uptime `upS` set to null: procps has printed `441077234-…` for a process that had just started, and nothing is older than the boot. */
export const dropImpossibleAges = (rows, upS = machineUpS()) => rows.map((r) => (r.ageS !== null && r.ageS > upS + UPTIME_SLACK_S ? { ...r, ageS: null } : r));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `p` as given (resolved, no trailing separator) and as its real path, each once; [] for no path. */
function spellings(p) {
  if (typeof p !== 'string' || !p) return [];
  const given = resolve(p);
  let real = given;
  try { real = realpathSync(given); } catch { /* absent: the given spelling only */ }
  return [...new Set([given, real])];
}

/** The `<root>/servers/<unit>.mjs` a command names as a word of its own, or ''. */
function serverNamed(command, roots) {
  for (const root of roots) {
    for (const unit of SERVER_UNITS) {
      const file = `${root}/servers/${unit}.mjs`;
      if (new RegExp(`(?:^|\\s)${escapeRe(file)}(?:\\s|$)`).test(command)) return file;
    }
  }
  return '';
}

/**
 * The `<temp root>/omelette-<name>` directory a command names (as a word, after `=`, or in a file URL), or '': a name
 * the fleet could have written, 1–64 of `[A-Za-z0-9._-]`, ended by `/`, whitespace or the end of the command.
 */
function scratchNamed(command, tmpRoots) {
  for (const t of tmpRoots) {
    const m = new RegExp(`(?:^|[\\s=]|file://)(${escapeRe(t)}/omelette-[A-Za-z0-9._-]{1,64})(?=/|\\s|$)`).exec(command);
    if (m) return m[1];
  }
  return '';
}

/**
 * A command run by node: its first word is `node` or `nodejs`, bare or by path; or it starts with this process's own
 * node; or it opens with an absolute path that holds spaces and ends in `/node` or `/nodejs`. The words up to there are
 * read as one path: a word among them that begins another (`/…`, `./…`, `../…`) or an option (`-c`) says they are a
 * program and its arguments. ps quotes nothing, so `/usr/bin/vim src/node` reads as such a path too.
 */
function isNode(command) {
  if (command === process.execPath || command.startsWith(`${process.execPath} `)) return true;
  const [first, ...words] = command.split(/\s+/);
  if (/^(node|nodejs)$/.test(basename(first))) return true;
  if (!first.startsWith('/')) return false;
  for (const word of words) {
    if (/^(?:\/|\.{1,2}\/|-\S)/.test(word)) return false;
    if (/\/(?:node|nodejs)$/.test(word)) return true;
  }
  return false;
}

/**
 * The stragglers among `rows` (parsePs's), oldest first: `{ pid, ppid, ageS, kind, path }` — kind `server` (class 1,
 * which wins when a row is both) or `scratch` (class 2: age above `minAgeS`). `self` and every ancestor of it in the
 * table are never listed: the scanning process and the shell or session that started it. The walk reads the whole
 * table; then a row whose `uid` is not `uid` (this user's, by default) is dropped — null drops none.
 * @param {object[]} rows
 * @param {{ roots?: string[], tmpRoots?: string[], minAgeS?: number, self?: number, uid?: number | null }} [o]
 */
export function classifyStragglers(rows, { roots = [], tmpRoots = [], minAgeS = SCRATCH_MIN_AGE_S, self = process.pid, uid = typeof process.getuid === 'function' ? process.getuid() : null } = {}) {
  const parentOf = new Map(rows.map((r) => [r.pid, r.ppid]));
  const mine = new Set([self]);
  for (let p = parentOf.get(self); p !== undefined && p > 1 && !mine.has(p); p = parentOf.get(p)) mine.add(p);
  const found = [];
  for (const r of rows) {
    if (uid !== null && r.uid !== uid) continue;
    if (mine.has(r.pid)) continue;
    const server = r.ppid === 1 && isNode(r.command) ? serverNamed(r.command, roots) : '';
    if (server) { found.push({ pid: r.pid, ppid: r.ppid, ageS: r.ageS, kind: 'server', path: server }); continue; }
    if (!isNode(r.command) || !(typeof r.ageS === 'number' && r.ageS > minAgeS)) continue;
    const scratch = scratchNamed(r.command, tmpRoots);
    if (scratch) found.push({ pid: r.pid, ppid: r.ppid, ageS: r.ageS, kind: 'scratch', path: scratch });
  }
  return found.sort((a, b) => (b.ageS ?? -1) - (a.ageS ?? -1) || a.pid - b.pid);
}

/** The `ps` the scan runs: /bin/ps, else /usr/bin/ps — an absolute path, never a PATH lookup — or null. */
export function psBinary() {
  for (const p of ['/bin/ps', '/usr/bin/ps']) {
    try { accessSync(p, constants.X_OK); return p; } catch { /* not here */ }
  }
  return null;
}

/**
 * One scan: `{ ok: true, found }` (classifyStragglers' rows) or `{ ok: false, why }` — no ps, a ps that could not
 * start, ran past `timeoutMs` (SIGKILL) or exited non-zero. `ps` runs with no shell, `PATH=/usr/bin:/bin` and
 * `LC_ALL=C` only. `root` is the package whose servers class 1 names; `tmpRoot` the temp root class 2 reads;
 * `upS` the machine's uptime in seconds, past which (and UPTIME_SLACK_S) a row's age is dropped.
 * Never throws.
 */
export function scanStragglers({ root, tmpRoot = tmpdir(), timeoutMs = DOCTOR_PS_MS, minAgeS = SCRATCH_MIN_AGE_S, ps = psBinary(), self = process.pid, upS = machineUpS() } = {}) {
  if (!ps) return { ok: false, why: 'no ps at /bin/ps or /usr/bin/ps' };
  let r;
  try {
    r = spawnSync(ps, [...PS_ARGV], {
      encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: PS_MAX_BYTES,
      stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
    });
  } catch (e) {
    return { ok: false, why: `ps could not start: ${(e && e.message) || e}` };
  }
  if (r.error && r.error.code === 'ETIMEDOUT') return { ok: false, why: `ps ran past ${timeoutMs / 1000} s` };
  if (r.error) return { ok: false, why: `ps: ${r.error.code || r.error.message}` };
  if (r.status !== 0) return { ok: false, why: `ps exited ${r.status === null ? r.signal : r.status}` };
  try {
    return { ok: true, found: classifyStragglers(dropImpossibleAges(parsePs(r.stdout), upS), { roots: spellings(root), tmpRoots: spellings(tmpRoot), minAgeS, self }) };
  } catch (e) {
    return { ok: false, why: `the scan failed: ${(e && e.message) || e}` };
  }
}

/** An age in seconds as doctor and the guard print it: `45s`, `11m`, `8h03m`, `1d2h`; `?` for none. */
export function formatAge(s) {
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 0) return '?';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
  return `${Math.floor(s / 86400)}d${Math.floor((s % 86400) / 3600)}h`;
}

/** One straggler as a row says it: `<pid> <age> <class> <path>`, the path cut to PATH_SHOWN and escaped (visible). */
export function describeStraggler(s) {
  const chars = [...String(s.path ?? '')];
  const path = chars.length > PATH_SHOWN ? `${chars.slice(0, PATH_SHOWN - 1).join('')}…` : chars.join('');
  return `${s.pid} ${formatAge(s.ageS)} ${KIND_LABEL[s.kind] || s.kind} ${visible(path)}`;
}

/**
 * Closes the guard's line. A server with no parent may be draining the calls of a client that went away (spec A; each
 * for as long as its tool's own bound — `timeoutS`, or the longer `testTimeoutS`, `reproTimeoutS` and deep research's
 * stages), and a live call older than 10 minutes under a node CLI is class 2: the line reaches a
 * model's context, and a kill there loses the answer the drain exists to keep.
 */
const LINE_NOTE = ' (nothing killed: a server with no parent may still be finishing a call)';
/** The note when every row it speaks for is a scratch process (orphans-2 T3): a call or a test may still be running. */
const SCRATCH_NOTE = ' (nothing killed: a process under a fleet scratch may be a call or a test still running)';

/**
 * The reason the note gives for `rows`, without its parentheses and leading space: LINE_NOTE's when a row is a
 * server, SCRATCH_NOTE's otherwise. The guard's line passes the rows it lists; doctor passes every row found.
 */
export function stragglerNote(rows) {
  const note = Array.isArray(rows) && rows.some((s) => s && s.kind === 'server') ? LINE_NOTE : SCRATCH_NOTE;
  return note.slice(2, -1);
}

/**
 * The guard's line: `stragglers: N — <row>; <row>; <row>`, LINE_MAX rows at most, then `; … <n> more`, then the note
 * for the listed rows (stragglerNote); '' for a scan that failed or found none.
 */
export function stragglerLine(scan) {
  if (!scan || scan.ok !== true || !Array.isArray(scan.found) || !scan.found.length) return '';
  const n = scan.found.length;
  const listed = scan.found.slice(0, LINE_MAX);
  return `stragglers: ${n} — ${listed.map(describeStraggler).join('; ')}${n > LINE_MAX ? `; … ${n - LINE_MAX} more` : ''} (${stragglerNote(listed)})`;
}
