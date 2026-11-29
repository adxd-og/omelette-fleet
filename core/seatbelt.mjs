/**
 * omelette-fleet :: core/seatbelt.mjs
 * What a unit needs to run a command under macOS Seatbelt (`sandbox-exec`):
 * whether the binary is there, a path made a literal inside a profile's regex,
 * what a profile re-allows of the node the fleet runs on past its deny of the
 * operator's home, and the temp and shared places a profile denies reading
 * with the directories that stay stat-able on the way down to a run.
 *
 * Used by Mistral's repro (units/mistral/repro.mjs re-exports it; the profile
 * is units/mistral/repro.sb, handed these values by the wrapper of
 * units/mistral/home.mjs) and by gemini_test (units/gemini/test-run.mjs, which
 * runs its test command under the same profile). The profiles stay with their
 * units: this module renders none.
 *
 * Zero deps.
 */
import { accessSync, constants, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, sep } from 'node:path';

/** The Seatbelt front end a unit runs a command under a profile with. */
export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

/** macOS with an executable `sandbox-exec` at `sandboxExec`. */
export function sandboxExecFound({ platform = process.platform, sandboxExec = SANDBOX_EXEC } = {}) {
  if (platform !== 'darwin') return false;
  try {
    accessSync(sandboxExec, constants.X_OK);
    return true;
  } catch { return false; }
}

/**
 * `s` as a regex matching it literally: its metacharacters escaped. The repro
 * profile uses TMPROOT only inside a regex, so a `.` or a `+` in the OS temp
 * root must not widen or break the deny built from it.
 */
export const regexLiteral = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** NODEUP when the node's prefix is not under the home: a regex no path matches. */
export const NODEUP_NONE = '^$';

/**
 * The directories from `home` (itself included) down to the parent of `node` (the prefix the profile re-allows,
 * or the binary alone), as the one anchored regex the profile allows metadata on (NODEUP): node lstats every
 * component of its script's path, so npm under `~/.nvm` needs each of them stat-able. Never listable, and nothing
 * beside them. NODEUP_NONE when `node` is not under `home`. Both paths come resolved.
 */
export function nodeUp({ home, node }) {
  if (!node.startsWith(home === sep ? sep : home + sep)) return NODEUP_NONE;
  const chain = [];
  for (let d = dirname(node); ; d = dirname(d)) {
    chain.unshift(d);
    if (d === home || d === dirname(d)) break;
  }
  return `^(${chain.map(regexLiteral).join('|')})$`;
}

/**
 * What the repro profile re-allows of the node the adapter runs on, past its HOME deny, as two anchored regexes:
 * `node` (NODE: these paths and everything under them) and `up` (NODEUP: nodeUp's chain, metadata only).
 *   - A prefix outside the home: the whole prefix; nothing in the home.
 *   - A prefix under the home (`~/.nvm/versions/node/v20`): its `bin`, `lib/node_modules/npm` and
 *     `lib/node_modules/corepack` only, so the operator's other global packages stay unreadable, and the directories
 *     from the home down to `lib/node_modules` stat-able, which node walks to npm's script.
 *   - A prefix that is the home or an ancestor of it (a node in `~/bin`): the binary alone.
 * All three paths come resolved.
 */
export function nodeReach({ home, prefix, binary }) {
  const subpaths = (paths) => `^(${paths.map(regexLiteral).join('|')})(/|$)`;
  const covers = home === prefix || home.startsWith(prefix === sep ? sep : prefix + sep);
  if (covers) return { node: subpaths([binary]), up: nodeUp({ home, node: binary }) };
  if (!prefix.startsWith(home === sep ? sep : home + sep)) return { node: subpaths([prefix]), up: NODEUP_NONE };
  const modules = join(prefix, 'lib', 'node_modules');
  return { node: subpaths([join(prefix, 'bin'), join(modules, 'npm'), join(modules, 'corepack')]), up: nodeUp({ home, node: join(modules, 'npm') }) };
}

/**
 * The wrapper's OMELETTE_REPRO_NODE and OMELETTE_REPRO_NODEUP for the node at `prefix` (`binary` its executable,
 * both resolved; by default the node this process runs on), as Mistral's reproOnce hands them on (nodeReach).
 */
export function nodeEnv({ home, prefix = realpathSync(dirname(dirname(process.execPath))), binary = realpathSync(process.execPath) }) {
  const { node, up } = nodeReach({ home, prefix, binary });
  return { OMELETTE_REPRO_NODE: node, OMELETTE_REPRO_NODEUP: up };
}

/** The shared places no profile reads: a mounted volume, and the directory every user of the Mac can write. */
export const SHARED_DENIED = ['/Volumes', '/Users/Shared'];

/**
 * The part of the OS temp root (resolved) the profiles deny reading: macOS's
 * per-user temp dir (`/private/var/folders/<a>/<b>/T`) by its parent, which
 * also holds the user's cache dirs (`C`, `0`); any other temp root itself.
 */
export function tempReadRoot(tmproot) {
  return /^\/private\/var\/folders\/[^/]+\/[^/]+\/T$/.test(tmproot) ? dirname(tmproot) : tmproot;
}

/** Every place the profiles deny reading, for the OS temp root `tmproot` (resolved): tempReadRoot's, `/private/tmp`, `/private/var/tmp`, `/Volumes`, `/Users/Shared`. */
export const readDenied = (tmproot) => [tempReadRoot(tmproot), '/private/tmp', '/private/var/tmp', ...SHARED_DENIED];

/**
 * A path at or under a per-user temp area, `/private/var/folders/<a>/<b>`, where every launchd-started program keeps
 * its temp files (`T`) and caches (`C`): repro.sb denies reading every one of them by this same pattern, a static rule,
 * whatever the temp root — a server started with another TMPDIR leaves TMPREAD elsewhere.
 */
const USER_TEMP_AREA = /^\/private\/var\/folders\/[^/]+\/[^/]+(\/|$)/;

/** RUNUP when the run lies under no denied place: a regex no path matches. */
export const RUNUP_NONE = '^$';

/**
 * The directories from the outermost of readDenied(`tmproot`) or per-user temp area (USER_TEMP_AREA, from its
 * `/private/var/folders/<a>/<b>`) that holds `run` down to `run` itself, and for each path of `also` the same chain
 * down to that path, as the one anchored regex the repro profile allows metadata on (RUNUP): node and git lstat every
 * component on their way to the clone, and node every component of its script's path, and the profile denies reading
 * those places. `run`'s chain first, then each of `also`'s, no directory twice. Never listable, and nothing beside
 * them: no sibling run, no other program's temp dir. RUNUP_NONE when no denied place holds any of them. Every path
 * comes resolved; one that is not absolute throws.
 */
export function runUp({ tmproot, run, also = [] }) {
  for (const [name, path] of [['tmproot', tmproot], ['run', run], ...also.map((p, i) => [`also[${i}]`, p])]) {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error(`seatbelt: runUp needs an absolute ${name} (got ${JSON.stringify(path)})`);
  }
  const denied = readDenied(tmproot);
  const under = (dir) => USER_TEMP_AREA.test(dir) || denied.some((place) => dir === place || dir.startsWith(place.endsWith(sep) ? place : place + sep));
  const chain = [];
  for (const end of [run, ...also]) {
    const down = [];
    for (let dir = end; ; dir = dirname(dir)) {
      if (under(dir)) down.unshift(dir);
      if (dir === dirname(dir)) break;
    }
    for (const dir of down) if (!chain.includes(dir)) chain.push(dir);
  }
  return chain.length ? `^(${chain.map(regexLiteral).join('|')})$` : RUNUP_NONE;
}

/**
 * The wrapper's OMELETTE_REPRO_TMPREAD and OMELETTE_REPRO_RUNUP for a run at `run` under the OS temp root `tmproot`
 * and the node at `prefix` (all resolved; by default the node this process runs on, as nodeEnv's): the part of the
 * temp root the profile denies reading, a path (tempReadRoot), and the directories that stay stat-able down to the
 * run and down to the parent of the node's prefix (the prefix itself is NODE's), a regex (runUp).
 */
export function readEnv({ tmproot, run, prefix = realpathSync(dirname(dirname(process.execPath))) }) {
  return { OMELETTE_REPRO_TMPREAD: tempReadRoot(tmproot), OMELETTE_REPRO_RUNUP: runUp({ tmproot, run, also: [dirname(prefix)] }) };
}
