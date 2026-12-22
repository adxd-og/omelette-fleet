/**
 * omelette-fleet :: units/mistral/home.mjs
 * The two Vibe homes the unit runs under — `<fleet home>/vibe/review/` and
 * `<fleet home>/vibe/repro/` — rendered from units/mistral/models.js. The
 * adapter points `VIBE_HOME` at one per run; the operator's `~/.vibe` is never
 * read or written.
 *
 * Each home holds:
 *   config.toml  the policy block (telemetry, update checks, auto-update,
 *                subagents, MCP, connectors off; `outside_workdir = "deny"`;
 *                the review home only: `enable_auto_approve = false` — on Vibe
 *                3.2.1 the auto-approve mode overrode the deny, and with the
 *                key a `--agent auto-approve` run ends as a usage error before
 *                any model call, which is why the repro home, run under that
 *                flag, cannot carry it),
 *                `active_model` = the catalog head, the catalog as Vibe
 *                `models` entries — every alias (`active_model` too) the unit's
 *                id behind VIBE_ALIAS_PREFIX (vibeAlias): on Vibe 3.2.1 a plain
 *                id that is also one of Vibe's model names is dropped or
 *                replaced by Vibe's own entry — session logging off (`[session_logging]
 *                enabled = false`: Vibe would otherwise keep every session —
 *                the caller's prompt and what the model read — under this
 *                home's logs/), and `[tools.bash] shell` = this home's
 *                shell.sh. Without the `models` list Vibe silently runs its own
 *                default (spec, probe 5).
 *   shell.sh     the shell every `bash` command runs through. It opens
 *                `#!/bin/bash -p`: bash reads no `BASH_ENV`, honours no
 *                `SHELLOPTS` and imports no function from its environment, so
 *                nothing it inherits changes what reaches `sandbox-exec` (spec D).
 *                It answers Vibe's
 *                login-env probe (`<shell> -lc '…mistralai-vibe-login-env-<id>…;
 *                exec env -0'`) with the probe's marker, then its own
 *                environment through `env -0` — Vibe keeps what follows the
 *                last marker, so the capture succeeds — and no login shell
 *                runs: nothing the operator's .zprofile / .zshrc exports
 *                reaches the model's shell. Review then runs
 *                plain bash; repro runs bash under `sandbox-exec -f repro.sb`,
 *                the clone, the run's tmp and the fleet home read per run from
 *                OMELETTE_REPRO_CLONE / OMELETTE_REPRO_TMP / OMELETTE_FLEET_HOME
 *                (one wrapper serves every clone), the run's output dir from
 *                OMELETTE_REPRO_OUT, the parent of every run from
 *                OMELETTE_REPRO_RUNS, the run's own dir from
 *                OMELETTE_REPRO_RUN, the OS temp root, regex-escaped, from
 *                OMELETTE_REPRO_TMPROOT, the reviewed work tree's top from
 *                OMELETTE_REPRO_SRC, the regex of what the profile re-allows
 *                of the adapter's node from OMELETTE_REPRO_NODE and the regex
 *                of the directories from HOME down to it from
 *                OMELETTE_REPRO_NODEUP, the part of the OS temp root the
 *                profile denies reading from OMELETTE_REPRO_TMPREAD and the
 *                regex of the directories from the outermost denied place
 *                down to the run and down to the node prefix's
 *                lib/node_modules (metadata only, none listable) from
 *                OMELETTE_REPRO_RUNUP. PATH is OMELETTE_REPRO_PATH (the
 *                adapter's node, then the server's entries the profile
 *                reads), or stays as it was when that is unset or empty: it
 *                guards nothing. Any of the others or
 *                HOME unset or empty stops
 *                the wrapper before sandbox-exec (`${…:?}`): an empty HOME or
 *                SRC would hand the profile `(subpath "")` in place of the
 *                home's or the work tree's read-deny. The profile gets the real
 *                HOME; the sandboxed bash gets the run's tmp as its HOME, so
 *                git, node and python3 find no operator config to trip on.
 *   repro.sb     repro only: units/mistral/repro.sb as the server read it at
 *                start (profile.mjs, REPRO_PROFILE), byte for byte — the probe
 *                skeleton with no read of HOME — the adapter's node (NODE:
 *                its prefix's bin, npm and corepack, never the prefix whole;
 *                the binary alone when the prefix is the home or holds it)
 *                excepted — the work tree (SRC) or the fleet home
 *                (FLEET), which OMELETTE_HOME may move out of `$HOME`; no read
 *                of other programs' temp files or of the shared places — the OS
 *                temp root (TMPREAD; on the per-user layout its parent), every
 *                per-user temp area `/private/var/folders/<a>/<b>` by a static
 *                regex whatever the temp root, `/private/tmp`,
 *                `/private/var/tmp`, `/Volumes`, `/Users/Shared` — but what
 *                NODE and NODEUP re-allow, the directories from the outermost
 *                of them down to the run and to the node prefix's
 *                lib/node_modules stat-able (RUNUP), none listable; no other
 *                terminal; no hand-off to a process outside
 *                the profile (Apple events, open / osascript / launchctl /
 *                automator / security / pbpaste / pbcopy, LaunchServices,
 *                launchd job creation, a preference write); no signal and no
 *                process info outside its sandbox; the run's output dir (OUT)
 *                neither readable nor writable; every `omelette-*` under the OS
 *                temp root (TMPROOT) and every run under RUNS denied, RUNS and
 *                the run's own dir (RUN) stat-able but not listable, the run's
 *                own clone and tmp re-allowed last — Seatbelt's last matching
 *                rule wins, so a command never reaches a sibling run or another
 *                unit's temp dir — and no file flag (uchg, uappnd) set there, so
 *                the run can always be removed; the clone and tmp directories
 *                themselves never unlinked, renamed or replaced, and nothing
 *                written under the clone's `.vibe`, nor created or written under
 *                an agent's config directory (core/clone.mjs, AGENT_CONFIG_DIRS). The file's header lists it.
 *
 * Rendering is `ensureHome`: before every spawn, in the order config, profile, wrapper, a file whose bytes differ (a
 * changed catalog, a new package version in the marker) is rewritten through
 * an O_EXCL temporary name and a rename; a symlink anywhere on the way is
 * refused, never followed. Whenever it rendered a file it also writes
 * `rendered.json` = { version, at } beside them (0600, same path): doctor reads
 * it, because Vibe rewrites config.toml on every run and drops the marker line.
 * It also removes `auth_mechanism.json`, Vibe's own file, on every call
 * (dropAuthPin).
 *
 * Zero deps.
 */

import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { fleetHome } from '../../core/config.mjs';
import { VERSION } from '../../core/update.mjs';
import { MISTRAL_MODELS } from './models.js';
import { REPRO_PROFILE } from './profile.mjs';

const PROFILES = ['review', 'repro'];

/** The policy lines of both homes: the probe-6 home's, less `show_greeting` (retired in Vibe 3.2, «with no effect»). */
const POLICY = [
  'enable_telemetry = false',
  'enable_update_checks = false',
  'enable_auto_update = false',
  'enable_subagents = false',
  'enable_mcp = false',
  'enable_connectors = false',
  'outside_workdir = "deny"',
];

/** The review home's own policy line: no auto-approve mode, so no flag can override the outside-workdir deny. */
const REVIEW_POLICY = ['enable_auto_approve = false'];

/**
 * Vibe's own session log, off in both homes (SessionLoggingConfig.enabled,
 * default true). On, one run left its whole session — the prompt, the files the
 * model read — under `<home>/logs/session/unified/<session id>/` (2026-11-06,
 * Vibe 3.1.0). Off, nothing lands there; it also takes the `session/` copy out
 * of `--output-dir`, so the fallback check rests on export.json alone.
 */
const SESSION_LOGGING_OFF = ['[session_logging]', 'enabled = false'];

/**
 * What every alias a home renders opens with (spec amendment E). On Vibe 3.2.1
 * the plain id `mistral-large-4-0-3` was taken for a name of Vibe's own and
 * dropped (the default call ended `Unknown model`), and `glm-5-3`,
 * `zai-glm-5-3-flash` and `mistral-medium-3.5` were replaced by Vibe's own
 * entries of that name, with Vibe's settings. No alias behind the prefix is
 * one of Vibe's names.
 */
export const VIBE_ALIAS_PREFIX = 'omelette-';

/**
 * The Vibe alias of a unit model id: what the home renders as `alias` and
 * `active_model`, what `--model` carries and what the export echoes back. The
 * tools, the catalog, the footer and the spool keep the plain id.
 */
export const vibeAlias = (id) => `${VIBE_ALIAS_PREFIX}${id}`;

/**
 * The unit id of the same family at `effort`, else `modelId` unchanged (the
 * caller logs the miss).
 */
export function resolveAlias(modelId, effort) {
  const from = MISTRAL_MODELS.find((m) => m.id === modelId);
  if (!from || !effort) return modelId;
  const to = MISTRAL_MODELS.find((m) => m.family === from.family && m.effort === effort);
  return to ? to.id : modelId;
}

/** A TOML basic string. JSON's escapes are TOML's, except DEL, which TOML wants escaped. */
const tomlString = (s) => JSON.stringify(String(s)).replaceAll('\u007f', '\\u007F');
const tomlFloat = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
/** A single-quoted bash word. */
const shWord = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;

const homeDir = (home, profile) => join(home, 'vibe', profile);

function checkProfile(profile) {
  if (!PROFILES.includes(profile)) throw new Error(`mistral: unknown Vibe home profile "${profile}" (${PROFILES.join(' | ')})`);
}

/** The home's config.toml. */
export function renderVibeConfig({ models, profile, home, version }) {
  checkProfile(profile);
  const entry = (m) => {
    const keys = [
      `name = ${tomlString(m.vendorName)}`,
      'provider = "mistral"',
      `alias = ${tomlString(vibeAlias(m.id))}`,
      `display_name = ${tomlString(m.label)}`,
      `temperature = ${tomlFloat(m.temperature)}`,
    ];
    if (m.thinking !== 'off') keys.push(`thinking = ${tomlString(m.thinking)}`);
    keys.push(`input_price = ${tomlFloat(m.priceIn)}`, `output_price = ${tomlFloat(m.priceOut)}`);
    // Unset, Vibe bills cached tokens at input_price, and `--max-price` stops a mostly-cached run early (models.js header).
    if (typeof m.priceCached === 'number') keys.push(`cached_input_price = ${tomlFloat(m.priceCached)}`);
    if (m.autoCompactThreshold) keys.push(`auto_compact_threshold = ${m.autoCompactThreshold}`);
    return `  { ${keys.join(', ')} },`;
  };
  return [
    `# omelette-fleet mistral/${profile} home v${version} — rendered from units/mistral/models.js; edits are overwritten`,
    `active_model = ${tomlString(vibeAlias(models[0].id))}`,
    ...POLICY,
    ...(profile === 'review' ? REVIEW_POLICY : []),
    'models = [',
    ...models.map(entry),
    ']',
    '',
    ...SESSION_LOGGING_OFF,
    '',
    '[tools.bash]',
    `shell = ${tomlString(join(homeDir(home, profile), 'shell.sh'))}`,
    '',
  ].join('\n');
}

/** The home's shell.sh. */
export function renderWrapper({ profile, home }) {
  checkProfile(profile);
  const run = profile === 'repro'
    // The unit's PATH, not the server's (core's sandboxPath). It guards nothing, so a run an older server started, which passes none, goes on with the PATH it had.
    ? 'export PATH="${OMELETTE_REPRO_PATH:-$PATH}"\n'
      + 'd="$(/usr/bin/xcode-select -p 2>/dev/null)"; [ -n "$d" ] && [ -d "$d/usr/bin" ] && export PATH="$d/usr/bin:$PATH"\n'
      // The profile gets the real HOME (its words expand before the assignment); bash gets the run's tmp as its HOME.
      + 'HOME="${OMELETTE_REPRO_TMP:?}" exec /usr/bin/sandbox-exec -D CLONE="${OMELETTE_REPRO_CLONE:?}" -D TMP="${OMELETTE_REPRO_TMP:?}" -D HOME="${HOME:?}" '
      + `-D FLEET="\${OMELETTE_FLEET_HOME:?}" -D OUT="\${OMELETTE_REPRO_OUT:?}" -D RUNS="\${OMELETTE_REPRO_RUNS:?}" -D RUN="\${OMELETTE_REPRO_RUN:?}" `
      + `-D TMPROOT="\${OMELETTE_REPRO_TMPROOT:?}" -D SRC="\${OMELETTE_REPRO_SRC:?}" -D NODE="\${OMELETTE_REPRO_NODE:?}" -D NODEUP="\${OMELETTE_REPRO_NODEUP:?}" `
      + `-D TMPREAD="\${OMELETTE_REPRO_TMPREAD:?}" -D RUNUP="\${OMELETTE_REPRO_RUNUP:?}" -f ${shWord(join(homeDir(home, 'repro'), 'repro.sb'))} /bin/bash "$@"`
    // Review has no shell tool by policy (`--enabled-tools read_file`): a
    // command reaching this wrapper is an anomaly, refused, never run unsandboxed.
    : 'echo "omelette-fleet mistral/review: the review profile has no shell — command refused" >&2; exit 126';
  return [
    '#!/bin/bash -p',
    `# omelette-fleet mistral/${profile} shell — rendered by units/mistral/home.mjs; edits are overwritten.`,
    '# Vibe\'s login-env probe gets its marker, then this process\'s own environment: no login shell, no .zshrc exports.',
    'if [ "$1" = "-lc" ] && [[ "$2" == *mistralai-vibe-login-env* ]]; then',
    '  [[ "$2" =~ (mistralai-vibe-login-env-[A-Za-z0-9_-]+) ]] && printf \'%s\' "${BASH_REMATCH[1]}"',
    '  exec /usr/bin/env -0',
    'fi',
    run,
    '',
  ].join('\n');
}

/** A directory of ours: created 0700 when absent, refused when it is a symlink or not a directory. */
function ownDir(path) {
  try { mkdirSync(path, { mode: 0o700 }); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
  const st = lstatSync(path);
  if (st.isSymbolicLink()) throw new Error(`mistral: ${path} is a symlink — refusing to render the Vibe home through it`);
  if (!st.isDirectory()) throw new Error(`mistral: ${path} is not a directory — refusing to render the Vibe home there`);
}

/** The bytes and permission bits at `path`, null when absent; a symlink or anything but a regular file is refused. */
function current(path) {
  let st;
  try { st = lstatSync(path); } catch (e) { if (e && e.code === 'ENOENT') return null; throw e; }
  if (st.isSymbolicLink()) throw new Error(`mistral: ${path} is a symlink — refusing to follow it`);
  if (!st.isFile()) throw new Error(`mistral: ${path} is not a regular file — refusing to replace it`);
  return { bytes: readFileSync(path), mode: st.mode & 0o777 };
}

/** O_EXCL open of `tmp`: `{ fd }`, or `{ exists: true }` when something is already there. */
function openTmp(tmp, mode) {
  try { return { fd: openSync(tmp, 'wx', mode) }; }
  catch (e) { if (e && e.code === 'EEXIST') return { exists: true }; throw e; }
}

/**
 * `<path>.tmp-<pid>` opened O_EXCL at `mode`, then renamed over `path`. A
 * regular file already at the tmp name is a leftover of a run that died between
 * the open and the rename (a pid comes round again): it is removed and the open
 * retried once. A symlink or anything else there is refused, never followed.
 */
function writeThroughTmp(path, bytes, mode) {
  const tmp = `${path}.tmp-${process.pid}`;
  const refuse = () => new Error(`mistral: cannot write ${path}: temporary file ${tmp} already exists`);
  let opened = openTmp(tmp, mode);
  if (opened.exists) {
    let st;
    try { st = lstatSync(tmp); } catch { throw refuse(); }
    if (!st.isFile()) throw refuse();
    unlinkSync(tmp);
    opened = openTmp(tmp, mode);
    if (opened.exists) throw refuse();
  }
  const { fd } = opened;
  try {
    try { for (let off = 0; off < bytes.length;) off += writeSync(fd, bytes, off, bytes.length - off); }
    finally { closeSync(fd); }
    renameSync(tmp, path);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* already gone */ }
    throw e;
  }
}

/**
 * Remove the home's `auth_mechanism.json`: Vibe 3.2.7 writes the sign-in
 * mechanism it inferred there and keeps to it, so a home pinned to `api_key`
 * fails every run once the operator signs in through the browser (the key is
 * scrubbed from the env). A link is unlinked, never followed; a removal that
 * fails is one log line and the run goes on.
 */
function dropAuthPin(dir, log) {
  const path = join(dir, 'auth_mechanism.json');
  try { unlinkSync(path); } catch (e) {
    if (e && e.code === 'ENOENT') return;
    if (typeof log === 'function') log(`mistral: could not remove ${path} (${(e && e.code) || e})`);
  }
}

/**
 * Render one profile's home under `<home>/vibe/<profile>/`, rewriting only the
 * files whose bytes differ; a file with the right bytes and a looser mode gets
 * its mode back (logged, not counted as rendered). Vibe's pinned sign-in
 * mechanism is removed (dropAuthPin), not counted either. Throws, naming the
 * path, on a symlink anywhere else on the way.
 * @returns {{ dir: string, rendered: boolean }} rendered: some file was written (and rendered.json with it)
 */
export function ensureHome({ home = fleetHome(), profile, models = MISTRAL_MODELS, version = VERSION, log } = {}) {
  checkProfile(profile);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const dir = homeDir(home, profile);
  ownDir(join(home, 'vibe'));
  ownDir(dir);
  dropAuthPin(dir, log);
  const files = [['config.toml', Buffer.from(renderVibeConfig({ models, profile, home, version })), 0o600]];
  // The profile before the wrapper (spec D): a new wrapper never stands beside an old profile, and for one writer an
  // old wrapper beside a new profile fails closed. Two servers of different versions on one home rest on the check.
  if (profile === 'repro') files.push(['repro.sb', Buffer.from(REPRO_PROFILE, 'utf8'), 0o600]);
  files.push(['shell.sh', Buffer.from(renderWrapper({ profile, home })), 0o700]);
  let rendered = false;
  for (const [name, bytes, mode] of files) {
    const path = join(dir, name);
    const have = current(path);
    if (have && have.bytes.equals(bytes)) {
      if (have.mode !== mode) {
        chmodSync(path, mode);
        if (typeof log === 'function') log(`mistral: mode ${mode.toString(8)} restored on ${path}`);
      }
      continue;
    }
    writeThroughTmp(path, bytes, mode);
    rendered = true;
    if (typeof log === 'function') log(`mistral: rendered ${path}`);
  }
  if (rendered) writeThroughTmp(join(dir, 'rendered.json'), Buffer.from(`${JSON.stringify({ version, at: new Date().toISOString() })}\n`), 0o600);
  return { dir, rendered };
}
