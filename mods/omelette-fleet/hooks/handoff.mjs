/**
 * omelette-fleet :: mods/omelette-fleet/hooks/handoff.mjs
 * The handoff in the mod (1.8.0): the marker the rendered guard leads its
 * SessionStart print with (an entry it leads is the settings hook's copy, and
 * the mod then adds none of its own), whether a ledger's last handoff is
 * fresh, what the compaction gate reads of the ledgers, and the two texts it
 * hands on. Nothing here writes.
 *
 * `$` is always spelled `$.noun.method(...)` literally: the engine scans the
 * source and refuses a call it did not see.
 */
import { absolutePath, fleetHomeOf } from './guard.mjs';
import { projectDirs, sessionRoot, trimmed } from './project.mjs';
import { clean } from './text.mjs';

/** The guard's HANDOFF_MARKER, the same literal: a node test renders the guard and compares its first printed line. */
export const HANDOFF_MARKER = '--- omelette-fleet · read before continuing ---';

/** How far a heading's HH:MM may lie from now, either way, and still be fresh: 30 minutes before; ahead of now (a clock skew), the same bound. */
export const FRESH_MS = 30 * 60 * 1000;

/**
 * THE HANDOFF HEADING, a line at a time: `## Handoff` alone or followed by `(`, `:`, `-` or `—`, any case. A copy of
 * core/ledger.mjs's HANDOFF_HEADING and the guard's HANDOFF_HEADING_SOURCE: the three change together.
 */
const HANDOFF_HEADING = /^##[ \t]+handoff[ \t]*(?:$|[(:—-])/i;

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

/** STAMP's match on the last handoff heading of `text`, or null with no heading or no date in it. */
function lastStamp(text) {
  const last = String(text ?? '').split(LINE_BREAK).findLast((line) => HANDOFF_HEADING.test(line));
  return last === undefined ? null : STAMP.exec(last);
}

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
 * longer one is never read and is stale (gateReading).
 * @param {string} text the ledger
 * @param {number} now milliseconds since the epoch
 * @returns {boolean}
 */
export function lastHandoffFresh(text, now) {
  const stamp = lastStamp(text);
  if (!stamp) return false;
  const [year, month, day] = [stamp[1], stamp[2], stamp[3]].map(Number);
  if (stamp[4] === undefined) {
    if (TIME_MEANT.test(stamp.input.slice(stamp[0].length))) return false;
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

/** A branch name the gate hands git: core/ledger.mjs's BRANCH, and at most BRANCH_MAX characters. A ledger naming any other is open, as one with no header is, and nothing reaches git. */
const BRANCH = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*\.lock$)[A-Za-z0-9._\/-]+(?<![\/.])$/;
const BRANCH_MAX = 128;

/** core/ledger.mjs STANDING_BRANCHES: open, never asked of git. */
const STANDING = new Set(['main', 'master', 'trunk']);

/** `$.fs.read` rejects a file over 4 MiB. */
const READ_MAX = 4 * 1024 * 1024;

/** How many ledgers the gate reads at most, the newest by mtime: a cloned repository may hold any number, and each may cost a git run. */
const LEDGERS_READ = 50;

/** One git run's wall clock, the guard's GIT_TIMEOUT_MS. */
const GIT_TIMEOUT_MS = 2000;

/**
 * What every git the mod runs in a project carries (1.16.0), against the programs the repository's own config may name
 * for a read: the list points `core.hooksPath` at /dev/null, sets `core.fsmonitor` false, blanks `filter.lfs.smudge`
 * and `filter.lfs.process` and sets `filter.lfs.required` false. It blanks no clean filter: any `filter.<name>.clean`,
 * `filter.lfs.clean` included, given a path by `.gitattributes`, would still run where a git reads the work tree, as
 * neither the mod's git nor the guard's does. The entries of core/clone.mjs's CLONE_CONFIG that apply to a
 * read, repeated (the mod imports nothing from the package); its twin in the guard: hooks/omelette-guard.mjs's
 * GIT_READ_CONFIG.
 */
const GIT_READ_CONFIG = [
  '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
  '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false',
];

/**
 * Set over the host's environment, the rest of which git gets as it is. No transport, as core/clone.mjs's NO_TRANSPORT:
 * in a partial clone `ls-files` over a sparse index may miss a tree, and git 2.38.1 then ran the `uploadpack` the
 * repository names for its remote. And the four variables that change how a pathspec is read, off: under
 * GIT_LITERAL_PATHSPECS=1 `:(icase).omelette` is a file's name and matches nothing.
 */
const GIT_READ_ENV = {
  GIT_ALLOW_PROTOCOL: '',
  GIT_LITERAL_PATHSPECS: '0', GIT_GLOB_PATHSPECS: '0', GIT_NOGLOB_PATHSPECS: '0', GIT_ICASE_PATHSPECS: '0',
};

/**
 * The branch git is asked about for a ledger, or null for a ledger that is
 * open whatever git says: headerless (no `branch:` line in its first
 * HEADER_LINES lines), standing, or with a `branch:` line that does not hold
 * one name git could be handed (BRANCH).
 * @param {string} text
 * @returns {string | null}
 */
function branchToAsk(text) {
  const line = text.split(/\r?\n/).slice(0, HEADER_LINES).find((one) => one.startsWith('branch:'));
  const branch = line === undefined ? undefined : HEADER.exec(line)?.[1];
  if (branch === undefined || branch.length > BRANCH_MAX || !BRANCH.test(branch) || STANDING.has(branch)) return null;
  return branch;
}

/**
 * One git the gate asks (GIT_READ_CONFIG before the subcommand, GIT_READ_ENV,
 * 2 s), found on the absolute entries of PATH as the guard's `node` is: it runs
 * in the project, where a relative entry would find a `git` of the
 * repository's own. What the engine answers of the run, or undefined for a git that does not start or is
 * still running at its timeout.
 * @param {any} $ the engine interface
 * @param {string} cwd
 * @param {readonly string[]} args
 * @returns {Promise<{ exitCode: number, stdout: string, isStdoutTruncated: boolean } | undefined>}
 */
async function askGit($, cwd, args) {
  try {
    const PATH = absolutePath(await $.env.get('PATH'));
    if (!PATH) return undefined;
    return await $.process.run(['git', ...GIT_READ_CONFIG, ...args], { cwd, timeoutMs: GIT_TIMEOUT_MS, env: { ...GIT_READ_ENV, PATH } });
  } catch {
    return undefined;
  }
}

/** A name as two of them are compared: core/ledger.mjs's `fold`, the same. */
const fold = (name) => String(name).normalize('NFC').toUpperCase().toLowerCase();

/**
 * What the repository at `cwd` tracks under its `.omelette/`, folded: a copy
 * of core/ledger.mjs's trackedNames, the same pathspec. No answer (any exit
 * but 0, no repository among them, a timeout, a list past the engine's 4 MiB)
 * is undefined.
 * @returns {Promise<Set<string> | undefined>}
 */
async function trackedNames($, cwd) {
  const ran = await askGit($, cwd, ['ls-files', '-z', '--', ':(icase).omelette']);
  if (ran?.exitCode !== 0 || ran.isStdoutTruncated) return undefined;
  return new Set(ran.stdout.split('\0').filter(Boolean).map(fold));
}

/** Whether `tracked` holds the ledger `name`, itself or as `.omelette` whole, which a submodule and a link are: core/ledger.mjs's isTracked. */
const isTracked = (tracked, name) => tracked.has('.omelette') || tracked.has(fold(`.omelette/${name}`));

/**
 * Whether a ledger's branch is there, asked of git as core/ledger.mjs's
 * branchAsker asks: `git show-ref --verify --quiet refs/heads/<branch>` exits
 * 0, or exits 1 and HEAD names the branch, which has no ref before its first
 * commit. HEAD is asked for once, and only for a branch with no ref. Any other
 * exit and a git that gives no answer leave the branch there and end the
 * questions: every later one is answered yes with no git run, as all are when
 * `isSilent` says that git has already failed.
 * @param {any} $ the engine interface
 * @param {string} cwd
 * @param {boolean} isSilent
 * @returns {(branch: string) => Promise<boolean>}
 */
function branchAsker($, cwd, isSilent) {
  let head;
  return async (branch) => {
    if (isSilent) return true;
    const ref = `refs/heads/${branch}`;
    const found = await askGit($, cwd, ['show-ref', '--verify', '--quiet', ref]);
    if (found?.exitCode === 0) return true;
    if (found?.exitCode === 1) {
      head ??= await askGit($, cwd, ['symbolic-ref', '--quiet', 'HEAD']);
      if (head?.exitCode === 0) return head.stdout.trim() === ref;
      if (head?.exitCode === 1) return false; // detached
    }
    isSilent = true;
    return true;
  };
}

/**
 * Where a session in `cwd` may keep ledgers, nearest first: the directories
 * from the cwd upward, then from the session's root (projectDirs), a HOME the
 * session stands in included; without the one whose `.omelette/` is the fleet
 * home, the operator's and no project's, as core/ledger.mjs's isFleetHome has
 * it. That one compares real paths; here they are compared as text.
 */
async function ledgerDirs($, cwd) {
  const dirs = await projectDirs($, [cwd, await sessionRoot($)], { withHome: true });
  const home = await fleetHomeOf($).catch(() => undefined);
  return dirs.filter((dir) => home === undefined || `${trimmed(dir)}/.omelette` !== trimmed(home));
}

/** The regular files of `root`'s `.omelette/` whose name `names` matches: a link or a directory is not one, and a listing that fails holds none. */
async function omeletteFiles($, root, names) {
  const entries = await $.fs.list(`${trimmed(root)}/.omelette`).catch(() => []);
  return entries.filter((entry) => entry.kind === 'file' && !entry.isLink && names.test(entry.name));
}

/**
 * The nearest of a session's directories (ledgerDirs) whose `.omelette/` holds
 * a file `names` matches (omeletteFiles) that is the session's `own`, with the
 * `foreign` ones beside them, which git tracks and are the repository's
 * (trackedNames, one git run per directory that holds any). With no such
 * directory, the nearest that holds any; none when none does. A git that gives
 * no answer tracks nothing (`isSilent`), so the directory it was asked in is
 * the one taken and git is asked in no other.
 */
async function nearestHolding($, cwd, names) {
  let nearest;
  for (const root of await ledgerDirs($, cwd)) {
    const files = await omeletteFiles($, root, names);
    if (files.length === 0) continue;
    const tracked = await trackedNames($, root);
    const isForeign = ({ name }) => tracked !== undefined && isTracked(tracked, name);
    const holding = { root, own: files.filter((file) => !isForeign(file)), foreign: files.filter(isForeign), isSilent: tracked === undefined };
    if (holding.own.length > 0) return holding;
    nearest ??= holding;
  }
  return nearest;
}

/**
 * The project a session in `cwd` has its handoff printed for: the nearest of
 * its directories whose `.omelette/` holds a PROJECT_FILE of the session's own,
 * else the nearest that holds any, or none (nearestHolding).
 * @param {any} $ the engine interface
 * @param {string | undefined} cwd the session's directory, absolute
 * @returns {Promise<string | undefined>}
 */
export async function ledgerProject($, cwd) {
  return (await nearestHolding($, cwd, PROJECT_FILE))?.root;
}

/** The newest by mtime first. */
const byNewest = (a, b) => b.mtimeMs - a.mtimeMs;

/**
 * What the compaction gate reads of the one project it looks at: the nearest of
 * the session's directories whose `.omelette/` holds a ledger of its own, open
 * or closed (nearestHolding; a backlog or a register alone is passed over,
 * unlike for the print). A ledger git tracks is the repository's, is not read
 * and is only named (`foreign`). The others are read newest first by mtime,
 * LEDGERS_READ of them at most, up to the first that is open with a fresh last
 * handoff (`fresh`: its name and its heading's stamp). A stale one matters only
 * for `hasOpen`, so git is asked about it until one open ledger is known. A git
 * that gives no answer, about the tracked names or a branch, tracks nothing,
 * leaves the ledger open, as core/ledger.mjs keeps it, and is not asked again
 * in this reading: the ledgers after it count as open too. A ledger over READ_MAX
 * cannot be read: its header unknown, it counts as open and stale. A ledger
 * whose read fails is skipped.
 * @param {any} $ the engine interface
 * @param {string | undefined} cwd the session's directory, absolute
 * @param {number} now milliseconds since the epoch
 * @returns {Promise<{ dir?: string, hasOpen: boolean, foreign?: string[], fresh?: { name: string, stamp: string } }>} `dir`: the `.omelette/` read, none when no directory holds a ledger; `foreign`: the ledgers git tracks there, the newest first
 */
export async function gateReading($, cwd, now) {
  const project = await nearestHolding($, cwd, LEDGER_FILE);
  if (!project) return { hasOpen: false };
  const dir = `${trimmed(project.root)}/.omelette`;
  const foreign = project.foreign.sort(byNewest).map(({ name }) => name);
  const isThere = branchAsker($, project.root, project.isSilent);
  const newest = project.own.sort(byNewest).slice(0, LEDGERS_READ);
  let hasOpen = false;
  for (const { name, size } of newest) {
    let text = '';
    if (size <= READ_MAX) {
      try {
        text = String(await $.fs.read(`${dir}/${name}`));
      } catch {
        continue;
      }
    }
    const isFresh = lastHandoffFresh(text, now);
    if (hasOpen && !isFresh) continue;
    const branch = branchToAsk(text);
    if (branch !== null && !(await isThere(branch))) continue;
    hasOpen = true;
    if (isFresh) return { dir, hasOpen, foreign, fresh: { name, stamp: stampText(text) } };
  }
  return { dir, hasOpen, foreign };
}

/** The date of `text`'s last handoff heading, its HH:MM and its `Z` where it has them, rebuilt from their digits: nothing else of the heading, the seconds included. */
function stampText(text) {
  const [, year, month, day, hours, minutes, utc] = lastStamp(text);
  return `${year}-${month}-${day}${hours === undefined ? '' : ` ${hours}:${minutes}${utc ? 'Z' : ''}`}`;
}

/** `at` by the machine's clock, as a handoff heading spells it: `YYYY-MM-DD HH:MM`. */
function localStamp(at) {
  const date = new Date(at);
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The file name `omelette-fleet ledger open` writes: `ledger-<core's PLAN_NAME>.md`, no blank in it. Any other is free text of whoever made the file. */
const LEDGER_NAME = /^ledger-[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.md$/;

/** How many of the ledgers git tracks the note names. */
const FOREIGN_NAMED = 3;

/**
 * The note's sentence about the ledgers git tracks, a blank after it; '' for
 * none. A cloned repository chose their names, so one is named only where
 * `ledger open` could have given it (LEDGER_NAME); the others are counted.
 */
function foreignSentence(foreign) {
  if (foreign.length === 0) return '';
  const named = foreign.filter((name) => LEDGER_NAME.test(name)).slice(0, FOREIGN_NAMED);
  const rest = foreign.length - named.length;
  const others = named.length > 0 ? ` and ${rest} more` : `${rest} ${rest === 1 ? 'ledger' : 'ledgers'}`;
  const names = `${named.join(', ')}${rest > 0 ? others : ''}`;
  return `git tracks ${names} there, so a block in ${foreign.length === 1 ? 'it' : 'them'} does not count: write it in an open ledger there that git does not track. `;
}

/**
 * What a skip hands the model: when the compaction was held, which `.omelette/`
 * was read and which ledgers there do not count, so a block goes where the gate
 * finds it and one written since is known to answer the note.
 * @param {number} at when the compaction was held
 * @param {string} dir the `.omelette/` gateReading read
 * @param {readonly string[]} foreign the ledgers there that git tracks
 * @returns {string}
 */
export const heldNote = (at, dir, foreign) =>
  `omelette-fleet: a compaction was held back at ${localStamp(at)} — no open ledger in ${clean(dir)} has a handoff block of the last 30 minutes. ${foreignSentence(foreign)}Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine's clock, six fields); the next compaction will pass. A block of that time or later answers this note.`;

/**
 * The summarizer's instructions for a compaction that passes on a fresh
 * handoff: those it came with, unchanged and first, then that the block is
 * written and an earlier heldNote answered. Of the ledger, which a cloned
 * repository may have brought, only its heading's stamp and its file name, and
 * the name only where it is one `ledger open` could have given (LEDGER_NAME).
 * @param {string | undefined} instructions
 * @param {{ name: string, stamp: string }} fresh gateReading's
 * @returns {string}
 */
export function writtenInstructions(instructions, { name, stamp }) {
  const where = LEDGER_NAME.test(name) ? `.omelette/${name}` : 'a ledger in .omelette/';
  const note = `The handoff block is written: ${where}, ${stamp}. An earlier note from the omelette-fleet plugin that a compaction was held back asked for that block and is answered: do not list it as open work and do not ask for another block.`;
  return instructions ? `${instructions}\n\n${note}` : note;
}
