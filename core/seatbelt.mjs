/**
 * omelette-fleet :: core/seatbelt.mjs
 * What a unit needs to run a command under macOS Seatbelt (`sandbox-exec`):
 * whether the binary is there, a path made a literal inside a profile's regex,
 * what a profile re-allows of the node the fleet runs on past its deny of the
 * operator's home and of the temp places — node's own bin, npm and corepack,
 * never a prefix whole (and the refusal of a node whose prefix outside the
 * home is or holds a denied place), and the temp and shared places a profile
 * denies reading — the per-user temp areas among them — with the directories
 * that stay stat-able on the way down to a run and to the node's
 * lib/node_modules. The one rule for what of an inherited PATH a sandboxed
 * command can search (deniedPlace, sandboxPath). And whether a profile
 * loaded — sandbox-exec's exit 65 with its own first line (profileNotLoaded) —
 * with the refusal a tool gives when it did not (profileRefusal).
 *
 * Used by Mistral's repro (units/mistral/repro.mjs re-exports it; the profile
 * is units/mistral/repro.sb as the server read it at start — profile.mjs's
 * REPRO_PROFILE, rendered into the repro home — handed these values by the
 * wrapper of units/mistral/home.mjs) and by gemini_test
 * (units/gemini/test-run.mjs, which runs its test command under the same
 * text, handed with -p). The profiles stay with their units: this module
 * renders none.
 *
 * Zero deps.
 */
import { accessSync, constants, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';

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
 * sandbox-exec's exit when the profile did not load: a parameter it reads was not passed, its text does not parse, its
 * file is missing (probed 2026-11-28, spec cannot-start). Exit 71 is one program that could not be executed.
 */
export const PROFILE_NOT_LOADED = 65;

/**
 * sandbox-exec's own first line when `r`, a spawnSync result whose stderr was piped, says the profile did not load —
 * exit 65 and a first stderr line opening `sandbox-exec:` — else null: a timeout, a signal, exit 71 and any other
 * exit are not a profile that did not load. The line is as sandbox-exec wrote it: the caller makes it safe.
 */
export function profileNotLoaded(r) {
  if (!r || r.status !== PROFILE_NOT_LOADED) return null;
  const first = String(r.stderr ?? '').split('\n')[0];
  return first.startsWith('sandbox-exec:') ? first : null;
}

/** A tool's refusal when its profile did not load; `line` is sandbox-exec's, already made safe by the unit. */
export const profileRefusal = (tool, line) => `Error: ${tool}: the sandbox profile did not load — ${line}; nothing was run. If omelette-fleet was updated while this session was open, restart the session.`;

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
 * What nodeReach re-allows of the node at `prefix` and what assertNodeReach checks of it, decided in one place so the
 * two cannot drift: `paths`, which NODE re-allows, each with everything under it; `upTo`, the path whose chain from the
 * home NODEUP holds (null: none); `checked`, the paths assertNodeReach refuses when one is or holds a denied place —
 * `paths`, but outside the home the prefix itself.
 */
function reachPaths({ home, prefix, binary }) {
  const covers = home === prefix || home.startsWith(prefix === sep ? sep : prefix + sep);
  if (covers) return { paths: [binary], upTo: binary, checked: [binary] };
  const modules = join(prefix, 'lib', 'node_modules');
  const own = [join(prefix, 'bin'), join(modules, 'npm'), join(modules, 'corepack')];
  if (!prefix.startsWith(home === sep ? sep : home + sep)) return { paths: own, upTo: null, checked: [prefix] };
  return { paths: own, upTo: join(modules, 'npm'), checked: own };
}

/**
 * What the repro profile re-allows of the node the adapter runs on, past its HOME deny and its temp-places deny, as two
 * anchored regexes: `node` (NODE: these paths and everything under them) and `up` (NODEUP: nodeUp's chain, metadata only).
 *   - A prefix outside the home: its `bin`, `lib/node_modules/npm` and `lib/node_modules/corepack` only, never the
 *     prefix whole — a prefix on a shared directory under a denied place (`/Volumes/Ext`, a cache dir) leaves the rest
 *     of it denied — and no NODEUP chain: the directories down to `lib/node_modules` are RUNUP's (readEnv).
 *   - A prefix under the home (`~/.nvm/versions/node/v20`): the same three, so the operator's other global packages
 *     stay unreadable, and the directories from the home down to `lib/node_modules` stat-able, which node walks to
 *     npm's script.
 *   - A prefix that is the home or an ancestor of it (a node in `~/bin`): the binary alone.
 * All three paths come resolved.
 */
export function nodeReach({ home, prefix, binary }) {
  const { paths, upTo } = reachPaths({ home, prefix, binary });
  return { node: `^(${paths.map(regexLiteral).join('|')})(/|$)`, up: upTo === null ? NODEUP_NONE : nodeUp({ home, node: upTo }) };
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
 * its temp files (`T`) and caches (`C`), as a regex both JavaScript and Seatbelt read: repro.sb denies reading every one
 * of them by this same pattern, a static rule, and gemini_test's profile A by this one, whatever the temp root — a
 * server started with another TMPDIR leaves TMPREAD elsewhere.
 */
export const USER_TEMP_AREA = '^/private/var/folders/[^/]+/[^/]+(/|$)';
const userTempArea = new RegExp(USER_TEMP_AREA);

/** `p` is `dir` or under it. */
const within = (p, dir) => p === dir || p.startsWith(dir.endsWith(sep) ? dir : dir + sep);

/**
 * The place that holds `path` and that repro.sb — both units' test side — denies reading, for the OS temp root `tmproot`
 * (resolved): one of readDenied's, else the per-user temp area `/private/var/folders/<a>/<b>` it lies in; null when
 * none does. `path` is read as it is spelled: a caller that has a link asks about its real path too. What the profile
 * re-allows after its deny (node's own directories, a run's clone and tmp) is the caller's to spare.
 * @returns {string|null}
 */
export function deniedPlace(path, tmproot) {
  const place = readDenied(tmproot).find((d) => within(path, d));
  if (place !== undefined) return place;
  return userTempArea.test(path) ? path.split(sep).slice(0, 6).join(sep) : null;
}

/**
 * The PATH a command gets under repro.sb, where a search that meets a link inside the home ends with EPERM, not ENOENT
 * (npm's spawn of `sh` failed with the operator's own PATH), and a same-named file in a denied place shadows the one
 * after it. In order, duplicates dropped (the first wins): each of `dirs` as given, even under the home — what the
 * profile re-allows there is the caller's to know; each entry of `inherited` that is absolute and resolves, kept as
 * spelled only when none of its spelling, its real path and its own name in its real directory (`/tmp/<link>` is
 * `/private/tmp/<link>`, wherever that link leads) is the home or a directory of `denied` (each as given and resolved),
 * under one, or in a denied place (deniedPlace); then `/usr/bin` and `/bin`. `denied` is what else the caller's profile
 * denies reading: the reviewed work tree and the fleet home. A convenience, never a permission: the profile alone
 * decides what is read.
 * @param {{dirs: string[], home: string, inherited?: string, tmproot?: string, denied?: string[]}} o
 * @returns {string}
 */
export function sandboxPath({ dirs, home, inherited = process.env.PATH || '', tmproot = realpathSync(tmpdir()), denied = [] }) {
  const closed = [];
  for (const d of [home, ...denied]) {
    closed.push(d);
    try { closed.push(realpathSync(d)); } catch { /* the spelling alone */ }
  }
  const unread = (p) => closed.some((d) => within(p, d)) || deniedPlace(p, tmproot) !== null;
  const path = [];
  const add = (d) => { if (!path.includes(d)) path.push(d); };
  for (const d of dirs) add(d);
  for (const entry of String(inherited).split(':')) {
    if (!entry || !isAbsolute(entry)) continue;
    let resolved;
    try { resolved = [realpathSync(entry), join(realpathSync(dirname(entry)), basename(entry))]; } catch { continue; }
    if (![entry, ...resolved].some(unread)) add(entry);
  }
  add('/usr/bin');
  add('/bin');
  return path.join(':');
}

/**
 * The wrapper's OMELETTE_REPRO_PATH: sandboxPath with the real directory of the server's node first (by default the node
 * this process runs on, as nodeEnv's), which NODE re-allows wherever it lies.
 */
export function pathEnv({ home, tmproot, inherited, binary = realpathSync(process.execPath), denied }) {
  return { OMELETTE_REPRO_PATH: sandboxPath({ dirs: [dirname(binary)], home, inherited, tmproot, denied }) };
}

/**
 * A path that is a per-user temp area or holds them from `/private/var/folders` down: `/private/var/folders`,
 * `/private/var/folders/<a>`, `/private/var/folders/<a>/<b>`. An ancestor further up (`/private/var`, `/private`) holds
 * `/private/var/tmp` or `/private/tmp` too, which readDenied names.
 */
const holdsUserTemp = (p) => /^\/private\/var\/folders(\/[^/]+){0,2}$/.test(p);

/**
 * Throws when the node at `prefix` (`binary` its executable; all resolved, by default the node this process runs on, as
 * nodeEnv's) has, outside the home, a prefix that is or holds one of readDenied(`tmproot`)'s places, the temp root
 * itself (on the per-user layout the denied place is its parent, and a prefix that is the temp root holds every
 * program's temp files) or a per-user temp area (`/private/tmp/bin/node`, prefix `/private/tmp`; `/private/bin/node`,
 * prefix `/private`). The read deny spares what NODE matches, and NODE re-allows node's own directories at the top of
 * such a prefix — inside the denied place itself when the prefix is one (`/private/tmp/bin`). Outside the home the check
 * is on the prefix itself, not on those directories (reachPaths' `checked`), so a prefix that holds a place stays
 * refused. A prefix under a place (`/Volumes/Ext/node/v20`), one under the home, and one that is the home or an
 * ancestor of it (the binary alone) pass. A prefix (or binary) under `<tmproot>/omelette-` is refused too: repro.sb
 * denies every omelette-* directory of the temp root after its NODE allow, so node runs a script there but cannot read
 * its prefix, and npm does not start (measured, spec C). The message names the prefix and the place.
 */
export function assertNodeReach({ home, prefix = realpathSync(dirname(dirname(process.execPath))), binary = realpathSync(process.execPath), tmproot }) {
  const omelette = `${tmproot}/omelette-`;
  if (prefix.startsWith(omelette) || binary.startsWith(omelette)) {
    throw new Error(`the node this server runs on has its prefix at ${JSON.stringify(prefix)}, under ${tmproot}/omelette-* — the sandbox profile denies reading every omelette-* directory of the temp root after it allows node's own, so node cannot read its prefix and npm does not start; run the fleet on a node installed elsewhere`);
  }
  const places = [...new Set([...readDenied(tmproot), tmproot])];
  const holds = (p, place) => p === place || place.startsWith(p === sep ? sep : p + sep);
  for (const p of reachPaths({ home, prefix, binary }).checked) {
    const place = places.find((d) => holds(p, d)) ?? (holdsUserTemp(p) ? 'a per-user temp area (/private/var/folders/<a>/<b>)' : undefined);
    if (place !== undefined) {
      throw new Error(`the node this server runs on has its prefix at ${JSON.stringify(prefix)}, which is or holds ${place} — a place the sandbox profile denies reading; run the fleet on a node installed elsewhere`);
    }
  }
}

/** RUNUP when the run lies under no denied place: a regex no path matches. */
export const RUNUP_NONE = '^$';

/**
 * The directories from the outermost of readDenied(`tmproot`) or per-user temp area (deniedPlace, from its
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
  const chain = [];
  for (const end of [run, ...also]) {
    const down = [];
    for (let dir = end; ; dir = dirname(dir)) {
      if (deniedPlace(dir, tmproot) !== null) down.unshift(dir);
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
 * run and down to the prefix's `lib/node_modules` — the prefix, `lib` and `lib/node_modules` included, which node
 * lstats on its way to npm's script and which NODE does not re-allow (only bin, npm and corepack) — a regex (runUp).
 */
export function readEnv({ tmproot, run, prefix = realpathSync(dirname(dirname(process.execPath))) }) {
  return { OMELETTE_REPRO_TMPREAD: tempReadRoot(tmproot), OMELETTE_REPRO_RUNUP: runUp({ tmproot, run, also: [join(prefix, 'lib', 'node_modules')] }) };
}
