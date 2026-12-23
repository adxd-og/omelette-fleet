/**
 * omelette-fleet :: mods/omelette-fleet/hooks/guard.mjs
 * Guard v2, the mod's delivery (1.8.0): the rendered guard script asked about
 * one tool call, as Claude Code's PreToolUse settings hook asks it. The script
 * decides, for every loop (the role gate is its own); this file finds it,
 * hands it the event on stdin and reads its exit code. Exit 2 is a refusal,
 * stderr its reason, and exit 0 lets the call go on. The mod's one refusal of
 * its own is a guarded role's call the script gave no answer on: it ran out of
 * its clock, or ended with any other exit (noAnswer). What was not read is not
 * let through; everyone else's call goes on. No rendered script and no `node`
 * let every call go on, said once per module load.
 *
 * Only a copy this install rendered runs (spec T7). `omelette-fleet rules
 * --hooks` records each guard it writes in the fleet home's guards.json, path →
 * sha256; the mod looks up the project's copies, from a subdirectory too
 * (project.mjs), then the home copy, keeps each that exists AND has a record for
 * its exact path, and never reads or runs one that has none — a cloned
 * repository shipping `.claude/hooks/omelette-guard.mjs` is not ours. `node` runs VERIFY_SOURCE, a loader that reads the copy once,
 * hashes those bytes, exits UNVERIFIED_EXIT when they are not the recorded ones
 * and otherwise imports that same buffer, so what runs is what was hashed. A
 * copy that fails the check hands the call to the next copy; a project copy
 * passed over is said once, by its path (unrecordedAt), and no copy left is NO_SCRIPT.
 *
 * Also the touched record's line for the pane: the file the script's
 * SubagentStop writes, named and counted, never written here; and the
 * handoff print (printHandoff): the script run as SessionStart on `clear`,
 * its text handed to the mod's SessionStart context entry.
 *
 * `$` is always spelled `$.noun.method(...)` literally: the engine scans the
 * source and refuses a call it did not see.
 */
import { projectDirs, sessionRoot, trimmed } from './project.mjs';
import { ROLES } from './roles.mjs';
import { clean } from './text.mjs';

/** One guard run's wall clock, the settings hook's git clock (GIT_TIMEOUT_MS). */
export const GUARD_TIMEOUT_MS = 2000;

export const NO_SCRIPT = 'guard v2: no rendered script — omelette-fleet rules --hooks';
export const NO_NODE = 'guard v2: node not found on PATH';
/** The notice of a project copy passed over: which one to re-render, its path without the characters a terminal acts on (a cloned repository names its own directories). */
export const unrecordedAt = (path) => `omelette-guard: the project's guard was not rendered by this install — run omelette-fleet rules --hooks (${clean(path)})`;

/** The loader's exit when the copy cannot be read or its bytes are not the recorded ones. */
export const UNVERIFIED_EXIT = 64;

/** The loader's dynamic-import keyword, in two pieces (VERIFY_SOURCE says why). */
const IMPORT = 'im' + 'port';

/** The most of a guard copy the loader reads, core/guards.mjs's GUARD_READ_MAX: a longer copy is not one we rendered. */
const GUARD_READ_MAX = 4 * 1024 * 1024;

/**
 * What `node -e` runs, with the copy's path and its recorded sha256 as its two
 * arguments: ONE read of the file, the hash of those bytes, exit 64 on a
 * mismatch, and on a match the import of that same buffer as a data: URL —
 * never the path again, so nothing swapped in after the hash runs. The read
 * goes through one descriptor opened read-only and non-blocking (a FIFO cannot
 * park the open) and refuses, with exit 64, an open that fails, anything that
 * does not fstat as a regular file (a FIFO, a device, a directory), a file past
 * GUARD_READ_MAX bytes, and a read that fails or comes back short. It reads the
 * event to its end before that exit: left unread, one longer than a pipe holds
 * breaks the engine's write, and the next copy is never asked.
 * The rendered guard imports only Node's builtin modules statically and loads
 * the package's own modules by absolute file URL, which a data: module may do.
 * The word is split because the engine may refuse a module whose text holds a
 * dynamic import, and this text is node's program, not the mod's.
 */
export const VERIFY_SOURCE = "const [f,h]=process.argv.slice(1);const fs=require('fs');let b;try{const d=fs.openSync(f,fs.constants.O_RDONLY|fs.constants.O_NONBLOCK),s=fs.fstatSync(d);if(!s.isFile()||s.size>" + GUARD_READ_MAX + ")throw 0;b=Buffer.alloc(s.size);if(fs.readSync(d,b,0,s.size,0)!==s.size)throw 0;fs.closeSync(d)}catch{b=null}if(b&&require('crypto').createHash('sha256').update(b).digest('hex')===h)" + IMPORT + "('data:text/javascript;base64,'+b.toString('base64'));else{process.exitCode=64;process.stdin.on('error',()=>{}).resume()}";

/** The rendered copy, never the package's template (`{{marker}}` on its line 1), under the project, then the user's home. */
const SCRIPT = '.claude/hooks/omelette-guard.mjs';

/** The record of the copies this install rendered, in the fleet home (core/guards.mjs writes it). */
const GUARDS_FILE = 'guards.json';

/** The record's read bound, core/guards.mjs's: a longer text is no record at all. */
const GUARDS_READ_MAX = 1024 * 1024;

const SHA256 = /^[0-9a-f]{64}$/;

/**
 * @typedef {{ path: string, sha256: string, project: boolean }} GuardCopy
 * A rendered guard the mod may run: its path, the sha256 guards.json records
 * for that path, and whether it is the project's copy (else the home's).
 */

/** What the mod denies with when the script exits 2 and writes nothing: still the script's refusal. */
const UNSAID = 'omelette-guard refused this call (no reason on stderr)';

/** What the mod denies a guarded role's call with when the script's run ended without an answer: its clock ran out, it never started, or it ended by a signal or with a code that is none of the script's. */
const noAnswer = (role) => `${role}: the guard gave no answer on this call (it ran past its ${GUARD_TIMEOUT_MS / 1000} s, did not start or broke off) — refused; try again, a long command split, or report it`;

/** The deny text's bound in UTF-8 bytes, the CUT mark of a cut included: a reason, not a log. */
const DENY_MAX_BYTES = 2048;
const CUT = ' …';

/** ANSI escapes: CSI (ESC [ or C1 0x9b), OSC up to its BEL or ST, ESC and one more character; then any ESC left alone. */
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x9b[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[@-Z\\-_]|\x1b/g;

/** What the escape pass can leave behind — a lone C1 introducer, a BEL, a CR, DEL — and a reason has no use for: every C0/C1 control but newline and tab. */
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** The keys of `tool.call`'s input that are the engine's, not the tool's: left out of `tool_input`. */
const RESERVED = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta', 'consent']);

/** A name the touched record's file name may carry: the script's AGENT_ID rule. */
const PLAIN = /^[\w-]{1,64}$/;

/** The notices said since this module loaded. */
const said = new Set();

/** Says `text` once per module load, in the transcript and the debug log; a notice that cannot be shown changes nothing. */
function sayOnce($, text) {
  if (said.has(text)) return;
  said.add(text);
  try {
    $.ui.log(text);
  } catch {
    // Nothing to fall back on: the call goes on either way.
  }
}

/** The UTF-8 bytes of one code point (a lone surrogate as the U+FFFD an encoder writes for it). */
function bytesOf(point) {
  const cp = point.codePointAt(0) ?? 0;
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/**
 * The script's stderr as the reason the model reads: ANSI escapes stripped,
 * trimmed, and past DENY_MAX_BYTES cut on a code point with CUT after it, the
 * whole within the bound.
 * @param {string} stderr
 * @returns {string}
 */
export function denyText(stderr) {
  const text = String(stderr).replace(ANSI, '').replace(CONTROLS, '').trim();
  const room = DENY_MAX_BYTES - [...CUT].reduce((sum, point) => sum + bytesOf(point), 0);
  let bytes = 0;
  let end = 0;
  let cutAt = -1;
  for (const point of text) {
    bytes += bytesOf(point);
    if (cutAt < 0 && bytes > room) cutAt = end;
    if (bytes > DENY_MAX_BYTES) return `${text.slice(0, cutAt).trimEnd()}${CUT}`;
    end += point.length;
  }
  return text;
}

/**
 * A PATH with its absolute entries only, joined again; '' when none is. A
 * relative entry would look `node` up in whatever directory the child starts in.
 * @param {string | undefined} path
 * @returns {string}
 */
export function absolutePath(path) {
  return String(path ?? '').split(':').filter((dir) => dir.startsWith('/')).join(':');
}

/**
 * The fleet home as register.tsx's fleetHome reads it — `$OMELETTE_HOME`
 * trimmed, else `$HOME/.omelette` — and none unless it is absolute.
 * @param {any} $ the engine interface
 * @returns {Promise<string | undefined>}
 */
export async function fleetHomeOf($) {
  const own = String((await $.env.get('OMELETTE_HOME')) ?? '').trim();
  if (own) return own.startsWith('/') ? own : undefined;
  const home = await $.env.get('HOME');
  return typeof home === 'string' && home.startsWith('/') ? `${trimmed(home)}/.omelette` : undefined;
}

/**
 * The fleet home's guards.json as path → sha256: no record at all when there
 * is no absolute fleet home, when the read is refused, past GUARDS_READ_MAX
 * characters, not JSON or not an object; an entry whose key is not absolute or
 * whose sha256 is not 64 lowercase hex digits is dropped (core/guards.mjs's rules).
 * @param {any} $ the engine interface
 * @returns {Promise<Map<string, string>>}
 */
export async function readGuardRecords($) {
  const records = new Map();
  const home = await fleetHomeOf($);
  if (!home) return records;
  let parsed;
  try {
    const text = await $.fs.read(`${trimmed(home)}/${GUARDS_FILE}`);
    if (typeof text !== 'string' || text.length > GUARDS_READ_MAX) return records;
    parsed = JSON.parse(text);
  } catch {
    return records;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return records;
  for (const [path, value] of Object.entries(parsed)) {
    if (path.startsWith('/') && value && typeof value.sha256 === 'string' && SHA256.test(value.sha256)) records.set(path, value.sha256);
  }
  return records;
}

/**
 * The rendered guards the mod may run, in order: the project's — every
 * `.claude/hooks/omelette-guard.mjs` from the cwd upward, then from the
 * session's root (projectDirs) — and `<HOME>/.claude/hooks/omelette-guard.mjs`
 * (an absolute HOME only), each that exists and that guards.json records under
 * its exact path. All of them, since only the run itself reads a copy's bytes:
 * one changed after it was recorded hands the call to the next (askGuard). A
 * project copy that exists with no record is passed over — never read or run —
 * and said once (unrecordedAt) when none nearer is recorded; no copy at all is
 * NO_SCRIPT, once.
 * @param {any} $ the engine interface
 * @param {string | undefined} cwd the loop's directory, absolute
 * @returns {Promise<GuardCopy[] | undefined>}
 */
export async function findGuardScript($, cwd) {
  const records = await readGuardRecords($);
  const home = await $.env.get('HOME');
  /** @type {GuardCopy[]} */
  const copies = [];
  for (const dir of await projectDirs($, [cwd, await sessionRoot($)])) {
    const path = `${trimmed(dir)}/${SCRIPT}`;
    if (!(await $.fs.exists(path).catch(() => false))) continue;
    const sha256 = records.get(path);
    if (sha256 !== undefined) {
      copies.push({ path, sha256, project: true });
    } else if (copies.length === 0) {
      sayOnce($, unrecordedAt(path));
    }
  }
  if (typeof home === 'string' && home.startsWith('/')) {
    const path = `${trimmed(home)}/${SCRIPT}`;
    const sha256 = records.get(path);
    if (sha256 !== undefined && !copies.some((copy) => copy.path === path) && (await $.fs.exists(path).catch(() => false))) copies.push({ path, sha256, project: false });
  }
  if (copies.length) return copies;
  sayOnce($, NO_SCRIPT);
  return undefined;
}

/**
 * The PreToolUse event the script reads, from a `tool.call` input: the tool,
 * its own arguments as `tool_input`, the loop's role as `agent_type` when the
 * mod knows one (nothing on the main loop, as Claude Code sends it), the cwd.
 * @param {{ tool: unknown, [key: string]: unknown }} e `tool.call`'s input
 * @param {string | undefined} role
 * @param {string | undefined} cwd
 * @returns {{ hook_event_name: 'PreToolUse', tool_name: string, tool_input: Record<string, unknown>, agent_type?: string, cwd?: string }}
 */
export function toPreToolUse(e, role, cwd) {
  return {
    hook_event_name: 'PreToolUse',
    tool_name: String(e.tool),
    tool_input: Object.fromEntries(Object.entries(e).filter(([key]) => !RESERVED.has(key))),
    ...(typeof role === 'string' && role ? { agent_type: role } : {}),
    ...(typeof cwd === 'string' && cwd ? { cwd } : {}),
  };
}

/** Whether an entry of `path` (absolute entries, joined) holds a `node`. */
async function hasNode($, path) {
  for (const dir of path.split(':')) {
    if (await $.fs.exists(`${trimmed(dir)}/node`).catch(() => false)) return true;
  }
  return false;
}

/** `node -e VERIFY_SOURCE <copy> <its sha256>`: the copy runs only if its bytes are the recorded ones. */
const verifiedRun = (copy) => ['node', '-e', VERIFY_SOURCE, copy.path, copy.sha256];

/** The answer to a call the script gave none on: a guarded role's is denied, anybody else's goes on. */
const unanswered = ({ agent_type: role }) => (ROLES.includes(role) ? { deny: noAnswer(role) } : {});

/**
 * Asks the copies in order, each through the loader (`node` looked up in PATH's
 * absolute entries) with `event` on stdin under GUARD_TIMEOUT_MS: a copy whose
 * bytes are not its recorded ones (UNVERIFIED_EXIT) hands the call to the next,
 * a project copy saying so once (unrecordedAt). The first copy that runs
 * answers: `{ deny }` with its stderr on exit 2 (denyText: no ANSI, 2 KB at
 * most), `{}` on exit 0. Any other end is none of the script's answers, and a
 * run that rejects outlasted the clock or did not start: with no `node` in
 * PATH, `{}`, said once; else `{ deny }` for a guarded role (noAnswer) and `{}`
 * for anybody else. `{}` too with no absolute
 * PATH entry, for an event JSON cannot hold (nothing run, nothing said), and
 * when no copy ran (NO_SCRIPT, once).
 * @param {any} $ the engine interface
 * @param {GuardCopy[]} copies findGuardScript's answer
 * @param {{ agent_type?: string }} event the PreToolUse event (toPreToolUse)
 * @returns {Promise<{ deny?: string }>}
 */
export async function askGuard($, copies, event) {
  const path = absolutePath(await $.env.get('PATH'));
  if (!path) {
    sayOnce($, NO_NODE);
    return {};
  }
  let stdin;
  try {
    stdin = JSON.stringify(event);
  } catch {
    return {};
  }
  for (const copy of copies) {
    let ran;
    try {
      ran = await $.process.run(verifiedRun(copy), { stdin, timeoutMs: GUARD_TIMEOUT_MS, env: { PATH: path } });
    } catch {
      // It did not start, or ran past the clock: which one, only PATH says.
      if (!(await hasNode($, path))) {
        sayOnce($, NO_NODE);
        return {};
      }
      return unanswered(event);
    }
    if (ran.exitCode === 2) return { deny: denyText(ran.stderr ?? '') || UNSAID };
    if (ran.exitCode !== UNVERIFIED_EXIT) return ran.exitCode === 0 ? {} : unanswered(event);
    // Not the bytes this install rendered: the next copy answers.
    if (copy.project) sayOnce($, unrecordedAt(copy.path));
  }
  sayOnce($, NO_SCRIPT);
  return {};
}

/** The handoff print's wall clock: the guard sweeps before it prints. */
export const HANDOFF_TIMEOUT_MS = 5000;

/**
 * The text of the rendered guard's SessionStart print: `hookSpecificOutput.
 * additionalContext` when stdout is one JSON document carrying it as a string;
 * else stdout trimmed as it is (a script rendered before 1.8.0 prints plain text).
 * @param {string} stdout
 * @returns {string}
 */
function printedText(stdout) {
  const text = String(stdout ?? '');
  try {
    const context = JSON.parse(text)?.hookSpecificOutput?.additionalContext;
    if (typeof context === 'string') return context;
  } catch {
    // Not JSON: a pre-1.8.0 script's plain print.
  }
  return text.trim();
}

/**
 * Runs the copies in order as Claude Code's SessionStart hook on `clear`, each
 * through the loader (`node` looked up in PATH's absolute entries) under
 * HANDOFF_TIMEOUT_MS; a copy whose bytes are not its recorded ones
 * (UNVERIFIED_EXIT) hands over to the next. The first that runs answers: the
 * text it prints (printedText) on exit 0, else ''. '' too with no absolute PATH
 * entry, on a run that does not start or outlasts the clock, and when no copy
 * ran. Never throws.
 * @param {any} $ the engine interface
 * @param {GuardCopy[]} copies findGuardScript's answer
 * @param {string | undefined} cwd the session's directory, absolute
 * @returns {Promise<string>}
 */
export async function printHandoff($, copies, cwd) {
  try {
    const path = absolutePath(await $.env.get('PATH'));
    if (!path) return '';
    const stdin = JSON.stringify({ hook_event_name: 'SessionStart', source: 'clear', cwd });
    for (const copy of copies) {
      const ran = await $.process.run(verifiedRun(copy), { stdin, timeoutMs: HANDOFF_TIMEOUT_MS, env: { PATH: path } });
      if (ran.exitCode !== UNVERIFIED_EXIT) return ran.exitCode === 0 ? printedText(ran.stdout) : '';
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * The touched record the script's SubagentStop writes for a stopped agent,
 * relative to the agent's cwd: `.omelette/reports/touched-<role>-<id first 8>.md`;
 * none when the role or the id could not be part of a file name.
 * @param {unknown} agentType
 * @param {unknown} agentId
 * @returns {string | undefined}
 */
export function touchedPath(agentType, agentId) {
  if (typeof agentType !== 'string' || !PLAIN.test(agentType) || typeof agentId !== 'string' || !PLAIN.test(agentId)) return undefined;
  return `.omelette/reports/touched-${agentType}-${agentId.slice(0, 8)}.md`;
}

/** A touched record's line that names an interpreter, not a file (the guard's SubagentStop, 1.16.0). */
const INLINE_NOTE = /^- \(.+ ran inline code: files it wrote are not listed — compare git status\)$/;

/**
 * The pane's line for a touched record: `touched: <path> — <n> files`, `n`
 * the record's `- ` lines (one per path the agent wrote) — an interpreter's
 * line (INLINE_NOTE, 1.16.0) names a program, not a file, and is not counted.
 * @param {string} path
 * @param {string} record the record's text
 * @returns {string}
 */
export function touchedLine(path, record) {
  const files = String(record).split('\n').filter((line) => line.startsWith('- ') && !INLINE_NOTE.test(line)).length;
  return `touched: ${path} — ${files} ${files === 1 ? 'file' : 'files'}`;
}
