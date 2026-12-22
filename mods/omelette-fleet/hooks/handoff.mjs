/**
 * omelette-fleet :: mods/omelette-fleet/hooks/handoff.mjs
 * The handoff in the mod (1.8.0): the marker the rendered guard leads its
 * SessionStart print with (an entry it leads is the settings hook's copy, and
 * the mod then adds none of its own), whether a ledger's last handoff is
 * fresh, and the open ledgers the compaction gate reads. Nothing here writes.
 *
 * `$` is always spelled `$.noun.method(...)` literally: the engine scans the
 * source and refuses a call it did not see.
 */
import { projectDirs, sessionRoot, trimmed } from './project.mjs';

/** The guard's HANDOFF_MARKER, the same literal: a node test renders the guard and compares its first printed line. */
export const HANDOFF_MARKER = '--- omelette-fleet · read before continuing ---';

/** How far a heading's HH:MM may lie from now, either way, and still be fresh: 30 minutes before; ahead of now (a clock skew), the same bound. */
export const FRESH_MS = 30 * 60 * 1000;

/** THE HANDOFF HEADING, as the guard's print reads it (`^##[ \t]+handoff\b`, any case), a line at a time. */
const HANDOFF_HEADING = /^##[ \t]+handoff\b/i;

/**
 * The heading's stamp: `## Handoff (2026-11-03 — title)` or a date and a time,
 * `H:MM` or `HH:MM` after blanks or one `T` (`2026-11-03 14:05`,
 * `2026-11-03T14:05`), then optionally `:SS` and `.` with digits, read past,
 * then optionally `Z` for a time in UTC (`2026-11-03T14:05:30.552Z`).
 */
const STAMP = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4})-(\d{2})-(\d{2})(?:(?:[ \t]+|T)(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z)?)?(?![\d:])/i;
/** What follows the date of a heading STAMP read as dated-only when a time was meant: blanks or one `T`, then digits and a colon. */
const TIME_MEANT = /^(?:[ \t]+|T)\d+:/i;

/** Where a ledger line ends: the guard's HANDOFF_LINE_BREAK. */
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;

/**
 * Whether the last handoff heading anywhere in `text` is fresh at `now`. A
 * heading with a date alone is fresh for that local date. A heading with a
 * time (STAMP's forms; seconds and their fraction are read past) is fresh when
 * its date and time lie within FRESH_MS of `now` (before it, or ahead by a
 * skew of at most as much) read as the machine's local time or read as UTC;
 * with `Z` after the time, read as UTC only. The date goes with the time's
 * reading, so a UTC stamp just past local midnight counts on its UTC day. A
 * date and time that name no instant (month 13, the 31st of November, hour 24)
 * are stale, and so is a date followed by digits and a colon that are not such
 * a time (`14:055`, `14:5`, `14:05:3`). No heading, or a last heading with no
 * date, is stale. The mod reads a ledger whole, under `$.fs.read`'s 4 MiB bound: a
 * longer one is never read and is stale (openLedgers hands it on with no text).
 * @param {string} text the ledger
 * @param {number} now milliseconds since the epoch
 * @returns {boolean}
 */
export function lastHandoffFresh(text, now) {
  const last = String(text ?? '').split(LINE_BREAK).findLast((line) => HANDOFF_HEADING.test(line));
  const stamp = last === undefined ? null : STAMP.exec(last);
  if (!stamp) return false;
  const [year, month, day] = [stamp[1], stamp[2], stamp[3]].map(Number);
  if (stamp[4] === undefined) {
    if (TIME_MEANT.test(last.slice(stamp[0].length))) return false;
    const today = new Date(now);
    return year === today.getFullYear() && month === today.getMonth() + 1 && day === today.getDate();
  }
  const [hours, minutes] = [Number(stamp[4]), Number(stamp[5])];
  const utc = new Date(Date.UTC(year, month - 1, day, hours, minutes));
  if (hours > 23 || minutes > 59 || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return false;
  const readings = stamp[6] === undefined ? [utc.getTime(), new Date(year, month - 1, day, hours, minutes).getTime()] : [utc.getTime()];
  return readings.some((at) => Math.abs(now - at) <= FRESH_MS);
}

/** A ledger's file name, as core/ledger.mjs LEDGER_FILE reads it. */
const LEDGER_FILE = /^ledger-.+\.md$/;

/** The files that make an `.omelette/` a project's for the handoff print: a ledger, the backlog or the register. One that holds reports alone does not. */
const PROJECT_FILE = /^(?:ledger-.+|backlog|decisions)\.md$/;

/** The `branch:` header, as core/ledger.mjs parseLedgerHeader reads it: the first line of the first HEADER_LINES that starts with `branch:`. */
const HEADER_LINES = 20;
const HEADER = /^branch:[ \t]*(\S+)[ \t]*$/;

/** A branch name the gate hands git; any other name is a closed ledger, and nothing reaches git. */
const BRANCH = /^[\w./-]{1,128}$/;

/** core/ledger.mjs STANDING_BRANCHES: open, never asked of git. */
const STANDING = new Set(['main', 'master', 'trunk']);

/** `$.fs.read` rejects a file over 4 MiB. */
const READ_MAX = 4 * 1024 * 1024;

/** One git run's wall clock, the guard's GIT_TIMEOUT_MS. */
const GIT_TIMEOUT_MS = 2000;

/**
 * What every git the mod runs in a project carries (1.16.0), against the programs the repository's own config may name
 * for a read: the list points `core.hooksPath` at /dev/null, sets `core.fsmonitor` false, blanks `filter.lfs.smudge`
 * and `filter.lfs.process` and sets `filter.lfs.required` false. It blanks no clean filter: any `filter.<name>.clean`,
 * `filter.lfs.clean` included, given a path by `.gitattributes`, may still run where a git reads the work tree (the
 * guard's stamp, `git status`). The entries of core/clone.mjs's CLONE_CONFIG that apply to a
 * read, repeated (the mod imports nothing from the package); its twin in the guard: hooks/omelette-guard.mjs's
 * GIT_READ_CONFIG.
 */
const GIT_READ_CONFIG = [
  '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
  '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false',
];

/**
 * The branch a ledger's header names: `null` with no `branch:` line in its
 * first HEADER_LINES lines (headerless), else the name the line carries ('' for
 * a line that does not hold one name).
 * @param {string} text
 * @returns {string | null}
 */
function headerBranch(text) {
  const line = text.split(/\r?\n/).slice(0, HEADER_LINES).find((one) => one.startsWith('branch:'));
  if (line === undefined) return null;
  return HEADER.exec(line)?.[1] ?? '';
}

/**
 * Whether a ledger naming `branch` is open: headerless or standing, yes;
 * a name git could not be handed, no; else `git show-ref --verify --quiet
 * refs/heads/<branch>` exits 0 (one run, 2 s, GIT_READ_CONFIG before the
 * subcommand; a run that fails is not open).
 * @param {any} $ the engine interface
 * @param {string} cwd
 * @param {string | null} branch
 * @returns {Promise<boolean>}
 */
async function isOpen($, cwd, branch) {
  if (branch === null || STANDING.has(branch)) return true;
  if (!BRANCH.test(branch)) return false;
  try {
    const ran = await $.process.run(['git', ...GIT_READ_CONFIG, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd, timeoutMs: GIT_TIMEOUT_MS });
    return ran.exitCode === 0;
  } catch {
    return false;
  }
}

/**
 * Where a session in `cwd` may keep ledgers, nearest first: the directories
 * from the cwd upward, then from the session's root (projectDirs), a HOME the
 * session stands in included.
 */
async function ledgerDirs($, cwd) {
  return projectDirs($, [cwd, await sessionRoot($)], { withHome: true });
}

/** The regular files of `root`'s `.omelette/` whose name `names` matches: a link or a directory is not one, and a listing that fails holds none. */
async function omeletteFiles($, root, names) {
  const entries = await $.fs.list(`${trimmed(root)}/.omelette`).catch(() => []);
  return entries.filter((entry) => entry.kind === 'file' && !entry.isLink && names.test(entry.name));
}

/**
 * The nearest of a session's directories (ledgerDirs) whose `.omelette/` holds
 * a file `names` matches (omeletteFiles), with those files; none when no
 * directory does.
 */
async function nearestHolding($, cwd, names) {
  for (const root of await ledgerDirs($, cwd)) {
    const files = await omeletteFiles($, root, names);
    if (files.length > 0) return { root, files };
  }
  return undefined;
}

/**
 * The project a session in `cwd` has its handoff printed for: the nearest of
 * its directories whose `.omelette/` holds a PROJECT_FILE, or none.
 * @param {any} $ the engine interface
 * @param {string | undefined} cwd the session's directory, absolute
 * @returns {Promise<string | undefined>}
 */
export async function ledgerProject($, cwd) {
  return (await nearestHolding($, cwd, PROJECT_FILE))?.root;
}

/**
 * The open ledgers of the one project the compaction gate reads: the nearest of
 * the session's directories whose `.omelette/` holds a ledger, open or closed (a
 * backlog or a register alone is passed over, unlike for the print). Each is
 * read whole and kept while its header says open. A ledger over READ_MAX cannot
 * be read: its header unknown, it counts as open and comes with no text, so it
 * is stale. A ledger whose read fails is skipped.
 * @param {any} $ the engine interface
 * @param {string | undefined} cwd the session's directory, absolute
 * @returns {Promise<{ name: string, mtimeMs: number, text: string }[]>}
 */
export async function openLedgers($, cwd) {
  const project = await nearestHolding($, cwd, LEDGER_FILE);
  if (!project) return [];
  const open = [];
  for (const { name, mtimeMs, size } of project.files) {
    if (size > READ_MAX) {
      open.push({ name, mtimeMs, text: '' });
      continue;
    }
    let text;
    try {
      text = String(await $.fs.read(`${trimmed(project.root)}/.omelette/${name}`));
    } catch {
      continue;
    }
    if (await isOpen($, project.root, headerBranch(text))) open.push({ name, mtimeMs, text });
  }
  return open;
}

/**
 * Whether the compaction gate has a handoff to ask for: the project it reads
 * (openLedgers) has open ledgers, and none of them a fresh last handoff.
 * @param {any} $ the engine interface
 * @param {string | undefined} cwd the session's directory, absolute
 * @param {number} now milliseconds since the epoch
 * @returns {Promise<boolean>}
 */
export async function lacksHandoff($, cwd, now) {
  const ledgers = await openLedgers($, cwd);
  return ledgers.length > 0 && !ledgers.some((ledger) => lastHandoffFresh(ledger.text, now));
}
