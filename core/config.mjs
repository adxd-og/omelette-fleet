/**
 * omelette-fleet :: core/config.mjs
 * The fleet configuration layer and the write-mode CEILING.
 *
 * FILE: <home>/fleet.config.json, home = $OMELETTE_HOME or ~/.omelette.
 *   { "version": 1,
 *     "updateCheck": true,
 *     "contract": "auto",
 *     "agents": { "coder": { model, effort }, "coderMedium": { model, effort },
 *                 "coderHard": { model, effort },
 *                 "tester": { model, effort, maxTurns }, "reviewer": { model, effort } },
 *     "handoff": { enabled },
 *     "workflow": { merge, push },
 *     "hygiene": { touchedKeepDays, reportsKeepDays, laneMaxKB },
 *     "defaults": { ...keys applied to every unit... },
 *     "units": { "<unit>": { enabled, mode, model, effort, timeoutS, maxTurns,
 *                            outputCap, webSearch, status, cancel, ... } } }
 *
 * RESOLUTION, per key: built-in default → file `defaults` → file `units.<unit>`
 * → environment variable (the unit's legacy env names, e.g. GROK_TIMEOUT_S).
 * Env wins on purpose — it is the machine-local override and the escape
 * hatch — and `sources` records where every value came from so a shadowed
 * config value is visible instead of mysterious.
 *
 * READ PER CALL: the file is stat'ed on every resolution (parsed again only
 * when it is another file, or its size or mtime changed), so a toggle takes
 * effect on the next tool call without restarting the session. A file that breaks under a RUNNING server is a
 * WARNING, never an exception: the last good parse stays in force. With no good
 * parse to keep — a server's start, a call that would run the unit, `rules`,
 * `doctor` — a file that cannot be read is refused (configRefusal): nobody knows
 * what it says, and the built-in defaults would switch a disabled unit back on.
 * Only a path with nothing at it, and no dangling link on the way to it, is an
 * absent file, and runs on the defaults. An OMELETTE_HOME that is not absolute is
 * refused the same way: it would name another file in every directory.
 *
 * THE CEILING — the one rule that keeps a config file from being a foot-gun:
 * the config ALONE opens no writing and no tool that runs code (what a run may
 * read has a key of its own, gemini.allowRead: SECURITY). Any `mode` wider than
 * `read-only` takes effect ONLY if the machine's environment also lists the
 * unit in OMELETTE_ALLOW_WRITE (comma-separated), which lives in the MCP
 * server's env block — outside every project, unwritable by a read-only unit.
 * Otherwise the bridge warns on stderr and stays read-only. A unit that does
 * not implement a mode (supportedModes[mode] falsy) refuses it explicitly.
 * ORION_ALLOW_GEMINI_MUTATE=1 is honoured as a legacy alias for `gemini`.
 */
import { closeSync, existsSync, lstatSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { INVISIBLE_CHARS } from './log.mjs';
import { makeFleetHome, readRegularFile } from './status.mjs';
import { SERVER_UNITS } from './stragglers.mjs';

export const CONFIG_VERSION = 1;
export const CONFIG_FILE = 'fleet.config.json';
export const MODES = ['read-only', 'workspace-write'];

/** The longest delay a Node timer holds, in ms: past int32 it becomes 1 ms, and a hard kill fires at once. */
export const MAX_TIMER_MS = 2147483647;

/** Keys every unit understands. Adapters may extend with `extraSchema`. */
export const KEY_SCHEMA = {
  enabled: { type: 'boolean', default: true },
  mode: { type: 'enum', values: MODES, default: 'read-only' },
  model: { type: 'string', default: '' },
  effort: { type: 'string', default: '' },
  timeoutS: { type: 'posint', max: Math.floor(MAX_TIMER_MS / 1000), default: 300 },
  maxTurns: { type: 'posint', default: 30 },
  // The tail cap core/spawn.mjs keeps on one run's stdout. A unit whose answer
  // shares that stream with everything else the CLI prints raises its own
  // built-in (grok: 10 000 000 — thinking deltas ride along with the answer;
  // codex: 4 000 000 — one JSONL line per item of an agentic review).
  outputCap: { type: 'posint', default: 400000 },
  webSearch: { type: 'boolean', default: true },
  status: { type: 'boolean', default: true },
  // The result spool (core/results.mjs): every spawned answer is written to
  // <home>/results/<unit>/<resultId>.md before the response is sent, so a
  // client timeout cannot lose an answer that was already paid for.
  // `resultsKeep` and `resultsMaxBytes` bound the directory PER UNIT.
  results: { type: 'boolean', default: true },
  resultsKeep: { type: 'posint', default: 50 },
  resultsMaxBytes: { type: 'posint', default: 52428800 }, // 50 MB
  // What a client's `notifications/cancelled` does to the run it names.
  // `finish`: the vendor CLI is left to end and the result is recorded — a
  // cancel is usually a client-side timeout, and the run is already paid for.
  // `kill`: every process group the request owns is SIGKILLed at once.
  cancel: { type: 'enum', values: ['finish', 'kill'], default: 'finish' },
};

/** The fleet home, without the slash it may be written with: `mkdir` and `lstat` follow a link named `home/`, and would make the end of a dangling one. */
export function fleetHome(env = process.env) {
  const h = String(env.OMELETTE_HOME || '').trim();
  return h ? h.replace(/(?:\/\.?)+$/, '') || '/' : join(homedir(), '.omelette');
}

export function configPath(env = process.env) {
  return join(fleetHome(env), CONFIG_FILE);
}

/** A plain object — the shape every nested block of this file has to have. */
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** The words read as true: a boolean config value, ORION_ALLOW_GEMINI_MUTATE, and OMELETTE_ALLOW_REPRO (reproAllowed). */
export const TRUE_WORDS = new Set(['1', 'true', 'on', 'yes']);
export const FALSE_WORDS = new Set(['0', 'false', 'off', 'no']);

/** Coerce one raw value against a key spec. Strings are accepted for booleans/ints so env vars work. */
export function coerce(spec, raw) {
  switch (spec.type) {
    case 'boolean': {
      if (typeof raw === 'boolean') return { ok: true, value: raw };
      if (typeof raw === 'string') {
        const s = raw.trim().toLowerCase();
        if (TRUE_WORDS.has(s)) return { ok: true, value: true };
        if (FALSE_WORDS.has(s)) return { ok: true, value: false };
      }
      return { ok: false };
    }
    // A WHOLE number, and a fraction is REFUSED rather than floored: flooring
    // made `0.5` mean the 0 every posint key exists to forbid, and `1.9` mean a
    // 1 the operator never wrote. Both are typos. `posint` starts at 1 and
    // `nonneg` at 0 — the second exists for a key whose zero MEANS something,
    // where a refusal would take the value away instead of validating it.
    // `min`/`max` on the spec bound either one: a value past the range a key
    // can use is a typo, not a preference, and the schema is where that is said.
    case 'posint':
    case 'nonneg': {
      // `Number('')`, `Number(null)`, `Number(false)` and `Number([])` are all
      // 0 — which posint rejects for being below 1 and nonneg would otherwise
      // accept as a value nobody wrote. So the raw has to LOOK like a number
      // before it is read as one.
      if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return { ok: false };
      const n = Number(raw);
      if (!Number.isInteger(n) || n < (spec.type === 'posint' ? 1 : 0)) return { ok: false };
      if (spec.min !== undefined && n < spec.min) return { ok: false };
      if (spec.max !== undefined && n > spec.max) return { ok: false };
      return { ok: true, value: n };
    }
    case 'enum':
      return typeof raw === 'string' && spec.values.includes(raw) ? { ok: true, value: raw } : { ok: false };
    case 'string':
      return typeof raw === 'string' ? { ok: true, value: raw.trim() } : { ok: false };
    // A string that gets RENDERED into a managed file, so it has to be exactly
    // one printable line. A newline in an agent's `model` would close the
    // definition's frontmatter early and push the rest of it —
    // `disallowedTools: Agent` included — into the body, where the harness
    // enforces nothing, in a file whose marker still says it is ours. Blank is
    // out for the same reason: it would ship a `model:` with no value.
    // U+0085, U+2028 and U+2029 are refused with the C0 controls: a YAML
    // reader ends a line on each of them exactly as it does on a newline. The
    // rest of the set (hasFormatChar) is refused because `rules --agents
    // --print` exports the rendered value as it is — escaping it there would
    // change the file — so a C1 control or a bidi override must never become
    // a value at all (1.4.0 D-2).
    case 'line': {
      if (typeof raw !== 'string') return { ok: false };
      const value = raw.trim();
      return value && !hasFormatChar(value) ? { ok: true, value } : { ok: false };
    }
    default:
      return { ok: false };
  }
}

/**
 * True when `value` holds a control, format, bidi or tag character — the set
 * `visible` (core/log.mjs) escapes on output, refused here at the source for a
 * string that is rendered into a managed file.
 */
export function hasFormatChar(value) {
  return INVISIBLE_CHARS.test(String(value));
}

/** `file`: which file the parse is of, and in what state (fileState); null when nothing was read. */
let cache = { path: null, file: null, data: null, error: null, broken: false };

/** What tells one state of one file from another: a link moved to a file of the same mtime is another file. */
const fileState = ({ dev, ino, size, mtimeMs }) => `${dev}:${ino}:${size}:${mtimeMs}`;

/** Is anything at `path`, a dangling link included? A failure to look other than ENOENT is not absence. */
function isThere(path) {
  try { lstatSync(path); return true; } catch (e) { return !e || e.code !== 'ENOENT'; }
}

/**
 * The dangling link that keeps `path` from being reached: `path` itself, or its
 * nearest ancestor that is there. Null when that one resolves.
 */
export function danglingLink(path) {
  let at = path;
  while (!isThere(at)) {
    if (dirname(at) === at) return null;
    at = dirname(at);
  }
  return existsSync(at) ? null : at;
}

/**
 * Is nothing at `path`, and is it only not made yet? A fleet home that is a
 * dangling link, or lies below one, is a home that went away — a moved dotfiles
 * checkout, a link into an unmounted volume — and what its config says is not known.
 */
const isAbsent = (path) => !isThere(path) && danglingLink(path) === null;

/** Why the config at `path`, which is not absent, did not read: a dangling link is named with where it ends, the rest is `e`'s own message. */
function readFailure(path, e) {
  if (e && e.code === 'ENOENT') {
    try {
      const link = danglingLink(path);
      const end = link && linkEnd(link);
      if (end !== link) return `${link === path ? '' : `${link} is `}a symbolic link to ${end}, which does not exist`;
    } catch { /* the link changed meanwhile */ }
  }
  return (e && e.message) || e;
}

/**
 * The offset at which `text`, which JSON.parse refused, stops being JSON: of the
 * first token that cannot stand there, or its length when it only ends too
 * early. Counted here because V8 gives a position for some errors only, and for
 * the others quotes the text around them.
 */
function jsonErrorAt(text) {
  const SPACE = /[ \t\n\r]*/y;
  const SCALAR = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const ESCAPE = /\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/y;
  let at = 0;
  const take = (re) => {
    re.lastIndex = at;
    if (!re.test(text)) return false;
    at = re.lastIndex;
    return true;
  };
  /** Past the string that opens at `at`; false, and `at` left on its quote, when it is not a whole one. */
  const takeString = () => {
    const start = at;
    for (at += 1; at < text.length && text[at] >= ' ';) {
      if (text[at] === '"') { at += 1; return true; }
      if (text[at] !== '\\') at += 1;
      else if (!take(ESCAPE)) break;
    }
    at = start;
    return false;
  };
  const closers = []; // of the blocks open at `at`, innermost last
  let next = 'value'; // or 'key', or 'after' a value; `first`: the block just opened, so it may close here
  let first = false;
  for (;;) {
    take(SPACE);
    const c = text[at];
    if (c === undefined) return at;
    const closer = closers[closers.length - 1];
    if (c === closer && (next === 'after' || first)) {
      closers.pop();
      at += 1;
      next = 'after';
      first = false;
    } else if (next === 'after') {
      if (c !== ',' || !closer) return at;
      at += 1;
      next = closer === '}' ? 'key' : 'value';
    } else if (next === 'key') {
      if (c !== '"' || !takeString()) return at;
      take(SPACE);
      if (text[at] !== ':') return at;
      at += 1;
      next = 'value';
      first = false;
    } else if (c === '{' || c === '[') {
      closers.push(c === '{' ? '}' : ']');
      at += 1;
      next = c === '{' ? 'key' : 'value';
      first = true;
    } else {
      if (!(c === '"' ? takeString() : take(SCALAR))) return at;
      next = 'after';
      first = false;
    }
  }
}

/** JSON.parse whose error says where, and never quotes the text: a config can hold what does not belong in a log. */
export function parseJson(text) {
  try { return JSON.parse(text); } catch {
    const at = jsonErrorAt(text);
    const lines = text.slice(0, at).split('\n');
    throw new Error(`not valid JSON at position ${at} (line ${lines.length}, column ${lines[lines.length - 1].length + 1})`);
  }
}

/** Why OMELETTE_HOME names no fleet home: it is set and not absolute. Null when it is absolute, unset or blank. */
export function homeError(env = process.env) {
  const given = String(env.OMELETTE_HOME || '').trim();
  return !given || isAbsolute(given) ? null
    : `OMELETTE_HOME is ${JSON.stringify(given)}, which is not an absolute path (nothing expands \`~\` in a JSON \`env\` block)`;
}

/**
 * Read the fleet config (cached while its device, inode, size and mtime stand).
 * Never throws. `broken` is true when something is at the path and could not be
 * read as a JSON object — a link that leads nowhere, there or above it, and a
 * directory that cannot be entered included; a newer `version` is an `error` to
 * report and not a broken file. A broken file is read again every time: what mends it (a chmod, a link's target)
 * may leave the mtime. Under an OMELETTE_HOME that is not absolute nothing is
 * read: that is `broken` too, and `cure` says what ends it.
 */
export function loadFleetConfig(env = process.env) {
  const path = configPath(env);
  const noHome = homeError(env);
  if (noHome) return { config: null, path, error: noHome, broken: true, cure: 'it is an absolute path, or unset for ~/.omelette' };
  try {
    const file = fileState(statSync(path));
    if (!cache.broken && cache.path === path && cache.file === file) return { config: cache.data, path, error: cache.error, broken: false };
    // Through one O_NONBLOCK fd that must fstat as a regular file (core/status.mjs):
    // a FIFO at the config's name, or a link to one, would otherwise hold the server's start.
    const text = readRegularFile(path, () => true, { follow: true }); // a symlinked config is the operator's choice (stow, chezmoi); a FIFO at its end is still refused
    if (text === null) throw new Error('not a regular file');
    const parsed = parseJson(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('top-level must be an object');
    const error = typeof parsed.version === 'number' && parsed.version > CONFIG_VERSION
      ? `${path}: version ${parsed.version} is newer than this fleet understands (${CONFIG_VERSION}) — unknown keys will be ignored`
      : null;
    cache = { path, file, data: parsed, error, broken: false };
    return { config: parsed, path, error, broken: false };
  } catch (e) {
    if (isAbsent(path)) {
      cache = { path, file: null, data: null, error: null, broken: false };
      return { config: null, path, error: null, broken: false };
    }
    const error = `${path}: ${readFailure(path, e)}`;
    // keep the last good parse of the SAME file; a different path starts clean
    cache = { path, file: null, data: cache.path === path ? cache.data : null, error, broken: true };
    return { config: cache.data, path, error, broken: true };
  }
}

/** The refusal of one loadFleetConfig answer: null unless the file is broken and this process holds no good parse of it. */
const refusalFor = ({ config, error, broken, cure = 'it is fixed, or removed to run on the built-in defaults' }) => (broken && !config
  ? `fleet config: ${error} — no unit server will start and nothing is rendered until ${cure}`
  : null);

/**
 * Why nothing may start or be rendered from the config file, as one sentence
 * naming the file (or the OMELETTE_HOME that is not absolute) and the reason —
 * or null when it reads, or is absent. Said in the same words by `rules`, `doctor` and `show`, by a unit server's start, and
 * (as `unitConfig`'s `refusal`) by a running one's calls that would run the unit.
 */
export function configRefusal(env = process.env) {
  return refusalFor(loadFleetConfig(env));
}

/**
 * Fleet-wide keys that live at the TOP level of the config file, next to
 * `defaults` and `units` — they describe the fleet itself, not any one unit, so
 * they are resolved here instead of through `unitConfig`.
 */
export const SETTINGS_SCHEMA = {
  updateCheck: { type: 'boolean', default: true },
  // How much of the fleet contract a unit server returns from `initialize`
  // (core/rules.mjs, `contractFor`). `auto` is the whole point of the key: a
  // project that already carries the rendered rules file has every word of
  // the contract in its context by another road, and three servers repeating
  // ~300 tokens of it at every session start is a charge for nothing. `full`
  // and `short` are for an operator who would rather decide than be detected.
  // Read when a unit server STARTS, not per call — like the rules file it
  // detects, it moves on the next session.
  contract: { type: 'enum', values: ['auto', 'full', 'short'], default: 'auto' },
};

/** Claude Code's own effort ladder — what a sub-agent definition's `effort:` accepts. */
const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * The sub-agent definitions `omelette-fleet rules --agents` writes, as config:
 * a nested top-level `agents` block, one entry per shipped role, resolved and
 * rendered into the templates by core/rules.mjs (`agentSettings`,
 * `renderAgentFile`). The schema lives here, beside every other key's, because
 * these are ordinary `coerce` specs and validate exactly like the rest — an
 * invalid value is a warning and the default, never a throw and never a file
 * the harness cannot read.
 *
 * `model` is passed through verbatim (an alias like `opus`, or a full model
 * id, spaces and all), so it is only checked for being one printable line —
 * see the `line` case in `coerce` for why that check is not cosmetic.
 *
 * The defaults are EXACT ids since 1.6.1, not the aliases: on 2026-09-30 a
 * sub-agent spawned on `sonnet` still ran on Sonnet 5 two days after Sonnet 5.5
 * shipped, while `opus` ran on Opus 5.5. The fleet pins its sub-agents' models
 * the way it pins its units' models — a new generation is a release of this
 * package (docs/ORCHESTRATION.md, "Spawning sub-agents: model and effort").
 */
export const AGENT_SETTINGS_SCHEMA = {
  coder: {
    model: { type: 'line', default: 'claude-opus-5-6' },
    effort: { type: 'enum', values: EFFORT_LEVELS, default: 'high' },
  },
  // The coder's own template under a second name (1.3.0): same instructions,
  // its own effort. Medium because on a plan-driven task it built what xhigh
  // built for far less reading (docs/MEASUREMENTS.md, "Coder effort: medium,
  // high, xhigh on one task"). The coder itself runs at high since the ladder of
  // 2026-12-22: six tasks, no more failures than xhigh at 70 % of its cost, and
  // medium first did not pay.
  coderMedium: {
    model: { type: 'line', default: 'claude-opus-5-6' },
    effort: { type: 'enum', values: EFFORT_LEVELS, default: 'medium' },
  },
  // The coder's template under a third name (1.10.0), on Fable 5.2 at high: a
  // named route for the tasks the Opus coder loses rounds on, from the
  // session's own quota, never the default. High because that is where Fable's
  // lead over the coder arrives on the index; xhigh adds nothing on it
  // (docs/MEASUREMENTS.md, "The hard coders: Fable 5.2 by effort on a public
  // index").
  coderHard: {
    model: { type: 'line', default: 'claude-fable-5-2' },
    effort: { type: 'enum', values: EFFORT_LEVELS, default: 'high' },
  },
  // `coderXhard` (the same at xhigh, 1.10.0) was removed in 1.15.0: the ladder
  // ends at hard, then the operator. A block left in a config file warns once
  // and is ignored (core/rules.mjs, RETIRED_AGENTS).

  // High, not xhigh (1.6.1): on one task's diff a directed second pass at high
  // found more than one xhigh pass at about half the cost, and the template
  // carries that pass (docs/MEASUREMENTS.md, "The tester's effort, a second pass
  // and an advisor"). 80 turns: a two-pass high run took 42.
  tester: {
    model: { type: 'line', default: 'claude-sonnet-5-6' },
    effort: { type: 'enum', values: EFFORT_LEVELS, default: 'high' },
    maxTurns: { type: 'posint', default: 80 },
  },
  // The clean-context reviewer (1.3.0): one review of one thing. Opus at xhigh
  // by default — review is judgement, the thing a release pays for.
  reviewer: {
    model: { type: 'line', default: 'claude-opus-5-6' },
    effort: { type: 'enum', values: EFFORT_LEVELS, default: 'xhigh' },
  },
};

/**
 * THE LEDGER HOOKS, as config. `enabled` switches the guard's PreCompact stamp
 * and SessionStart print (the git guard is not affected); `rules --hooks`
 * renders it into the guard as a JSON literal, and `doctor` reads it back out of
 * the installed script. `threshold`, `contextWindow` and `compactSummary` were
 * removed in 1.5.0 with the estimator, and warn as unknown keys.
 */
export const HANDOFF_SCHEMA = {
  enabled: { type: 'boolean', default: true },
};

/**
 * The config file's top-level settings, validated, with where every value came
 * from — the same contract `agentSettings` and `handoffSettings` have, because
 * `show` prints all three tables in one shape. Never throws: a malformed file
 * or an invalid value is a warning and the built-in default stays in force,
 * exactly as it does for a unit's keys.
 * @returns {{updateCheck:boolean, contract:string, sources:object,
 *            warnings:string[], configPath:string}}
 */
export function fleetSettings(env = process.env) {
  const { config, error, path } = loadFleetConfig(env);
  const warnings = [];
  if (error) warnings.push(`fleet config: ${error}`);
  const src = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const values = {};
  const sources = {};
  for (const [key, spec] of Object.entries(SETTINGS_SCHEMA)) {
    values[key] = spec.default;
    sources[key] = 'default';
    if (src[key] === undefined) continue;
    const c = coerce(spec, src[key]);
    if (c.ok) { values[key] = c.value; sources[key] = 'file'; }
    else warnings.push(`fleet config: ${key} = ${JSON.stringify(src[key])} is invalid — ignored`);
  }
  return { ...values, sources, warnings, configPath: path };
}

/**
 * The `handoff` block, validated, with where every value came from — the same
 * contract `agentSettings` has and for the same reason: an invalid value is a
 * WARNING and the built-in default, never a throw, because the alternative is
 * `rules --hooks` refusing to write the guard a session needs.
 *
 * @returns {{enabled:boolean, sources:object, warnings:string[], configPath:string}}
 */
export function handoffSettings(env = process.env) {
  const { config, error, path } = loadFleetConfig(env);
  const warnings = [];
  if (error) warnings.push(`fleet config: ${error}`);

  const raw = isObj(config) ? config.handoff : undefined;
  if (raw !== undefined && !isObj(raw)) warnings.push('fleet config: handoff is not an object — ignored');
  const block = isObj(raw) ? raw : {};

  const values = {};
  const sources = {};
  for (const [key, spec] of Object.entries(HANDOFF_SCHEMA)) {
    values[key] = spec.default;
    sources[key] = 'default';
    if (block[key] === undefined) continue;
    const c = coerce(spec, block[key]);
    if (c.ok) { values[key] = c.value; sources[key] = 'file'; }
    else warnings.push(`fleet config: handoff.${key} = ${JSON.stringify(block[key])} is invalid — ignored`);
  }
  for (const key of Object.keys(block)) {
    if (!Object.hasOwn(HANDOFF_SCHEMA, key)) warnings.push(`fleet config: handoff.${key} is not a known key — ignored`);
  }
  return { ...values, sources, warnings, configPath: path };
}

/**
 * THE MERGE POLICY, as config: a fourth top-level block, beside `agents` and
 * `handoff` and for the same reason — it configures a managed FILE rather than
 * a unit, and nothing reads it at call time. `omelette-fleet rules` renders
 * `merge` into the one sentence of the rules file that says how a finished
 * feature branch reaches main (core/rules.mjs, `MERGE_SENTENCES`), so a team
 * whose main is gated by pull requests ships rules that say so instead of rules
 * telling the session to merge.
 *
 * Two keys, two values each, and no third: for `merge`, `session` is this
 * package's own flow and `pr` is the other one; `push` picks the sentence after
 * the merge one (`PUSH_SENTENCES`), who pushes and tags — `operator`, the
 * default, keeps them on the operator's word, `session` delegates them. This
 * block decides what the rules SAY; it opens no pull request, merges and pushes
 * nothing, and nothing in the fleet acts on it.
 */
export const WORKFLOW_SCHEMA = {
  merge: { type: 'enum', values: ['session', 'pr'], default: 'session' },
  push: { type: 'enum', values: ['operator', 'session'], default: 'operator' },
};

/**
 * The `workflow` block, validated, with where every value came from — the same
 * contract `handoffSettings` has and never fatal for the same reason: an invalid
 * value is a WARNING and the built-in default, because the alternative is
 * `omelette-fleet rules` refusing to write the rules file a session needs.
 *
 * @returns {{merge:string, push:string, sources:object, warnings:string[], configPath:string}}
 */
export function workflowSettings(env = process.env) {
  const { config, error, path } = loadFleetConfig(env);
  const warnings = [];
  if (error) warnings.push(`fleet config: ${error}`);

  const raw = isObj(config) ? config.workflow : undefined;
  if (raw !== undefined && !isObj(raw)) warnings.push('fleet config: workflow is not an object — ignored');
  const block = isObj(raw) ? raw : {};

  const values = {};
  const sources = {};
  for (const [key, spec] of Object.entries(WORKFLOW_SCHEMA)) {
    values[key] = spec.default;
    sources[key] = 'default';
    if (block[key] === undefined) continue;
    const c = coerce(spec, block[key]);
    if (c.ok) { values[key] = c.value; sources[key] = 'file'; }
    else warnings.push(`fleet config: workflow.${key} = ${JSON.stringify(block[key])} is invalid — ignored`);
  }
  for (const key of Object.keys(block)) {
    if (!Object.hasOwn(WORKFLOW_SCHEMA, key)) warnings.push(`fleet config: workflow.${key} is not a known key — ignored`);
  }
  return { ...values, sources, warnings, configPath: path };
}

/**
 * THE SWEEP'S HOUSEKEEPING, as config: a fifth top-level block, beside
 * `handoff` and `workflow`. Nothing renders it: `ledger sweep` — and the
 * guard's and doctor's runs of it — read it at every run (core/ledger.mjs,
 * sweepLedgers), so a change reaches the next sweep with nothing to re-render.
 * Whole numbers from 0, and 0 is never: `touchedKeepDays` and
 * `reportsKeepDays` are the days a file in `.omelette/reports/` is kept
 * (`touched-*.md`, any other), `laneMaxKB` the size past which a standing
 * ledger holding two handoffs or more is cut at its last one.
 */
export const HYGIENE_SCHEMA = {
  touchedKeepDays: { type: 'nonneg', default: 14 },
  reportsKeepDays: { type: 'nonneg', default: 60 },
  laneMaxKB: { type: 'nonneg', default: 64 },
};

/**
 * The `hygiene` block, validated, with where every value came from — the same
 * contract `workflowSettings` has and never fatal for the same reason: the
 * sweep runs at every session start, and a typo in this block is a warning and
 * the built-in default, never a sweep that stops.
 *
 * @returns {{touchedKeepDays:number, reportsKeepDays:number, laneMaxKB:number, sources:object, warnings:string[], configPath:string}}
 */
export function hygieneSettings(env = process.env) {
  const { config, error, path } = loadFleetConfig(env);
  const warnings = [];
  if (error) warnings.push(`fleet config: ${error}`);

  const raw = isObj(config) ? config.hygiene : undefined;
  if (raw !== undefined && !isObj(raw)) warnings.push('fleet config: hygiene is not an object — ignored');
  const block = isObj(raw) ? raw : {};

  const values = {};
  const sources = {};
  for (const [key, spec] of Object.entries(HYGIENE_SCHEMA)) {
    values[key] = spec.default;
    sources[key] = 'default';
    if (block[key] === undefined) continue;
    const c = coerce(spec, block[key]);
    if (c.ok) { values[key] = c.value; sources[key] = 'file'; }
    else warnings.push(`fleet config: hygiene.${key} = ${JSON.stringify(block[key])} is invalid — ignored`);
  }
  for (const key of Object.keys(block)) {
    if (!Object.hasOwn(HYGIENE_SCHEMA, key)) warnings.push(`fleet config: hygiene.${key} is not a known key — ignored`);
  }
  return { ...values, sources, warnings, configPath: path };
}

/** Every name the top level of the file may hold. */
const TOP_LEVEL_KEYS = new Set(['version', ...Object.keys(SETTINGS_SCHEMA), 'agents', 'handoff', 'workflow', 'hygiene', 'defaults', 'units']);

/**
 * The mistakes no resolver meets by looking its own names up: a top-level key
 * nothing reads, `defaults` or `units` of the wrong shape, a unit that does not
 * exist, a unit's entry that is not an object. `unit` is the one being resolved,
 * known whether or not the fleet ships it.
 */
function shapeWarnings(config, unit) {
  if (!isObj(config)) return [];
  const warnings = [];
  for (const key of Object.keys(config)) {
    if (!TOP_LEVEL_KEYS.has(key)) warnings.push(`fleet config: ${key} is not a known key — ignored`);
  }
  for (const block of ['defaults', 'units']) {
    if (config[block] !== undefined && !isObj(config[block])) warnings.push(`fleet config: ${block} is not an object — ignored`);
  }
  for (const [name, entry] of Object.entries(isObj(config.units) ? config.units : {})) {
    if (name !== unit && !SERVER_UNITS.includes(name)) warnings.push(`fleet config: units.${name} is not a known unit — ignored (known units: ${SERVER_UNITS.join(', ')})`);
    else if (!isObj(entry)) warnings.push(`fleet config: units.${name} is not an object — ignored (a unit is switched off with { "enabled": false })`);
  }
  return warnings;
}

/**
 * What is wrong with the file as a whole: the error of reading it, and those
 * mistakes. Every resolver carries the first line in its `warnings` and
 * `unitConfig` the rest, so a unit server logs them; a report that covers several
 * blocks prints this list once and leaves its lines out of each block's own.
 */
export function fileWarnings(env = process.env) {
  const { config, error } = loadFleetConfig(env);
  return [...(error ? [`fleet config: ${error}`] : []), ...shapeWarnings(config)];
}

/** The upper bound a refused number is past, for its warning; '' when that is not why it was refused. */
const pastMax = (spec, raw) => (spec.max !== undefined && Number(raw) > spec.max ? ` (the most it can be is ${spec.max})` : '');

/** Units the machine environment allows past read-only. */
export function allowWriteUnits(env = process.env) {
  const set = new Set(
    String(env.OMELETTE_ALLOW_WRITE || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  );
  if (TRUE_WORDS.has(String(env.ORION_ALLOW_GEMINI_MUTATE || '').trim().toLowerCase())) set.add('gemini');
  return set;
}

/** The repro gate: `OMELETTE_ALLOW_REPRO` in the true words; `OMELETTE_ALLOW_WRITE` is not consulted. */
export function reproAllowed(env = process.env) {
  return TRUE_WORDS.has(String(env.OMELETTE_ALLOW_REPRO || '').trim().toLowerCase());
}

/**
 * Apply the ceiling to a requested mode.
 * @param {{unit:string, requested:string, supported:object, env?:object}} o
 *   supported: { 'read-only': true, 'workspace-write': true|null } — null/false = the unit refuses that level.
 */
export function effectiveMode({ unit, requested, supported, env = process.env }) {
  const warnings = [];
  let mode = requested || 'read-only';
  const ceilingOpen = allowWriteUnits(env).has(String(unit).toLowerCase());
  if (mode !== 'read-only') {
    if (!supported || !supported[mode]) {
      warnings.push(`mode "${mode}" is not supported by unit "${unit}" — staying read-only`);
      mode = 'read-only';
    } else if (!ceilingOpen) {
      warnings.push(`mode "${mode}" requested for "${unit}" but OMELETTE_ALLOW_WRITE does not list it — ceiling closed, staying read-only`);
      mode = 'read-only';
    }
  }
  return { mode, ceilingOpen, warnings };
}

/**
 * Resolve one unit's effective configuration.
 * @param {{unit:string, envMap?:object, builtin?:object, extraSchema?:object,
 *          supportedModes?:object, env?:object}} o
 *   envMap: { key: 'ENV_NAME' } — the unit's legacy env overrides.
 *   builtin: the unit's own defaults for schema keys (override KEY_SCHEMA defaults).
 * @returns {{unit, values, sources, warnings, refusal, ceilingOpen, configPath, home}}
 *   refusal: configRefusal's sentence when `values` are the defaults only because the file cannot be read, else null.
 */
export function unitConfig({ unit, envMap = {}, builtin = {}, extraSchema = {}, supportedModes, env = process.env }) {
  const schema = { ...KEY_SCHEMA, ...extraSchema };
  const values = {};
  const sources = {};
  const warnings = [];
  const loaded = loadFleetConfig(env);
  const { config, error, path } = loaded;
  if (error) warnings.push(`fleet config: ${error}`);
  warnings.push(...shapeWarnings(config, unit));

  const fileDefaults = config && isObj(config.defaults) ? config.defaults : {};
  const fileUnit = config && isObj(config.units) && isObj(config.units[unit]) ? config.units[unit] : {};

  // A typo in `defaults` is just as silent as one in `units.<unit>`, and it
  // disappoints harder: the operator expects it to apply to the WHOLE fleet.
  // (extraSchema is per unit, so a key valid for another unit warns here.)
  for (const key of Object.keys(fileDefaults)) {
    if (!Object.hasOwn(schema, key)) warnings.push(`fleet config: defaults.${key} is not a known key — ignored`);
  }
  for (const key of Object.keys(fileUnit)) {
    if (!Object.hasOwn(schema, key)) warnings.push(`fleet config: units.${unit}.${key} is not a known key — ignored`);
  }

  for (const [key, spec] of Object.entries(schema)) {
    values[key] = Object.hasOwn(builtin, key) ? builtin[key] : spec.default;
    sources[key] = 'default';
    for (const [layer, obj] of [['file:defaults', fileDefaults], ['file', fileUnit]]) {
      if (obj[key] === undefined) continue;
      const c = coerce(spec, obj[key]);
      if (c.ok) { values[key] = c.value; sources[key] = layer; }
      else warnings.push(`fleet config (${layer}): ${unit}.${key} = ${JSON.stringify(obj[key])} is invalid — ignored${pastMax(spec, obj[key])}`);
    }
    const envName = envMap[key];
    if (envName && env[envName] !== undefined && String(env[envName]) !== '') {
      const c = coerce(spec, env[envName]);
      if (c.ok) { values[key] = c.value; sources[key] = `env:${envName}`; }
      else warnings.push(`env ${envName} = ${JSON.stringify(env[envName])} is invalid — ignored${pastMax(spec, env[envName])}`);
    }
  }

  // Fleet-wide env switches (not per unit).
  if (env.OMELETTE_STATUS !== undefined && String(env.OMELETTE_STATUS) !== '') {
    const c = coerce(schema.status, env.OMELETTE_STATUS);
    if (c.ok) { values.status = c.value; sources.status = 'env:OMELETTE_STATUS'; }
  }

  const em = effectiveMode({ unit, requested: values.mode, supported: supportedModes, env });
  warnings.push(...em.warnings);
  return {
    unit,
    values: { ...values, requestedMode: values.mode, mode: em.mode },
    sources,
    warnings,
    refusal: refusalFor(loaded),
    ceilingOpen: em.ceilingOpen,
    configPath: path,
    home: fleetHome(env),
  };
}

/**
 * Where a write to `path` lands: `path` itself, or the file the symlink at that
 * name ends at, whether or not it exists yet. A relative link counts from the
 * real directory it lies in, as the OS reads it.
 */
function linkEnd(path) {
  let at = path;
  for (let hops = 0; hops < 40; hops++) {
    let to;
    try { to = readlinkSync(at); } catch { return at; } // not a link, or nothing there
    at = isAbsolute(to) ? to : `${realpathSync(dirname(at))}/${to}`;
  }
  throw new Error(`cannot write ${path}: too many levels of symbolic links`);
}

/**
 * Atomic write of the whole config (0600). Returns the path. A symlinked config
 * is a dotfile manager's, read through on purpose (loadFleetConfig), so it is
 * written through too: the file it ends at is replaced, and the link stays.
 *
 * The temporary name is predictable (one process, one pid), so it is created
 * with O_EXCL ('wx'), as bin/omelette-fleet.mjs's syncManagedFile creates its
 * own: a link planted there to catch the write — or a leftover — fails the open
 * instead of being followed, truncated and renamed into place. A file this call
 * did not create is not removed.
 */
export function writeFleetConfig(config, env = process.env) {
  const path = configPath(env);
  makeFleetHome(fleetHome(env));
  const target = linkEnd(path);
  const tmp = `${target}.${process.pid}.tmp`;
  let fd;
  try { fd = openSync(tmp, 'wx', 0o600); }
  catch (e) {
    if (e && e.code === 'EEXIST') throw new Error(`cannot write ${path}: temporary file ${tmp} already exists`);
    throw e;
  }
  try {
    try { writeFileSync(fd, `${JSON.stringify({ version: CONFIG_VERSION, ...config }, null, 2)}\n`); }
    finally { closeSync(fd); }
    renameSync(tmp, target);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* already gone */ }
    throw e;
  }
  cache = { path: null, file: null, data: null, error: null, broken: false };
  return path;
}
