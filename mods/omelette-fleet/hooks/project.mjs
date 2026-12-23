/**
 * omelette-fleet :: mods/omelette-fleet/hooks/project.mjs
 * Where the session's project is (1.17.4). A `cd` in the main shell moves
 * `$.session.cwd()` for the calls after it, and a session may start in a
 * subdirectory, so nothing of the project's — the rendered guard, the ledgers,
 * the role definitions — is looked up in that directory alone: each reader
 * walks projectDirs, nearest first. A role's definition and the handoff print
 * are the first directory's that has one; the guard runs the first copy that is
 * still as rendered; the compaction gate reads the ledgers of the nearest that holds one of the session's own.
 * The walk goes up inside the start's own git work tree, below HOME, and
 * nowhere else. The rendered guard's own lookup differs: for what it curates
 * it takes every `.omelette/` from a cwd upward but the fleet home, eight at
 * most, with no stop at a `.git` or at HOME (its projectRoots), and its
 * SessionStart print does not walk — it reads the directory it is told, so the
 * mod tells it the project's.
 *
 * `$` is always spelled `$.noun.method(...)` literally: the engine scans the
 * source and refuses a call it did not see.
 */

/** `dir` without its trailing slashes, so `${trimmed(dir)}/name` has one ('' for `/`). */
export const trimmed = (dir) => dir.replace(/\/+$/, '');

/**
 * The session's project root as the engine keeps it — where the session
 * started, or where `/cd` or a worktree move took it; a shell's `cd` does not
 * move it — or none when the engine has none to give.
 * @param {any} $ the engine interface
 * @returns {Promise<string | undefined>}
 */
export async function sessionRoot($) {
  try {
    return await $.session.root();
  } catch {
    return undefined;
  }
}

/** Whether `dir` holds a `.git`: a clone's directory, or the file of a worktree or a submodule. An answer that fails is no. */
async function holdsGit($, dir) {
  try {
    return await $.fs.exists(`${dir}/.git`);
  } catch {
    return false;
  }
}

/**
 * `start` and the directories above it, nearest first, up to the nearest that
 * holds a `.git`, that one included: its git work tree's. `start` alone when
 * none does below `stop` (HOME) and the root of the disk: a directory above a
 * start in no work tree is not known to be its project's.
 * @param {any} $ the engine interface
 * @param {string} start absolute, trimmed
 * @param {string | undefined} stop absolute, trimmed
 * @returns {Promise<string[]>}
 */
async function workTreeDirs($, start, stop) {
  const dirs = [];
  for (let dir = start; dir !== '' && dir !== stop; dir = dir.slice(0, dir.lastIndexOf('/'))) {
    dirs.push(dir);
    if (await holdsGit($, dir)) return dirs;
  }
  return [start];
}

/**
 * Each of `starts` with the directories above it in its git work tree
 * (workTreeDirs), nearest first and each directory once. A walk stops below
 * HOME, whose own `.claude/` and `.omelette/` are the user's, not a project's,
 * a HOME kept in git included, and a start that is HOME itself is left out:
 * what its reader has of HOME's, it asks for by that name. `withHome` keeps
 * such a start, alone — the ledgers', which a session in HOME has nowhere else.
 * A start that is not an absolute path is left out. Never rejects.
 * @param {any} $ the engine interface
 * @param {readonly (string | undefined)[]} starts
 * @param {{ withHome?: boolean }} [options]
 * @returns {Promise<string[]>}
 */
export async function projectDirs($, starts, { withHome = false } = {}) {
  let home;
  try {
    home = await $.env.get('HOME');
  } catch {
    // No HOME to stop at: a walk ends at the root of the disk.
  }
  const stop = typeof home === 'string' && home.startsWith('/') ? trimmed(home) : undefined;
  const dirs = new Set();
  for (const start of new Set(starts)) {
    if (typeof start !== 'string' || !start.startsWith('/')) continue;
    if (trimmed(start) === stop && !withHome) continue;
    for (const dir of await workTreeDirs($, trimmed(start), stop)) dirs.add(dir || '/');
  }
  return [...dirs];
}
