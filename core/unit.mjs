/**
 * omelette-fleet :: core/unit.mjs
 * The adapter contract and the generic tool runtime.
 *
 * A unit is ONE vendor CLI exposed as ONE MCP server. The adapter declares
 * what is vendor-specific; this module does everything that is not:
 *   config resolution + the write ceiling   (core/config.mjs)
 *   model / effort validation                (core/catalog.mjs)
 *   the git/deploy intent gate               (MUTATE_RE, per tool; it refuses unless the unit's mode is read-only)
 *   status feed start/end                    (core/status.mjs)
 *   bounded spawn with the env allowlist + billing scrub + auth check (core/spawn.mjs)
 *   JSON-RPC                                 (core/jsonrpc.mjs)
 *
 * defineUnit({
 *   name: 'codex',                       // [a-z][a-z0-9-]*; also the config key and status unit
 *   label: 'Codex',                      // human name in error messages
 *   instructions: 'This unit: Codex …',  // one line appended to the fleet contract in initialize.instructions
 *   bin: { env: 'CODEX_BIN', default: 'codex' },
 *   riskEnv: ['OPENAI_API_KEY'],  // deleted from every child env
 *   envPassthrough: ['CODEX_HOME'], // exact names added to core/spawn.mjs's ALLOWED_ENV for this unit's children; no patterns
 *   envMap: { model: 'CODEX_DEFAULT_MODEL', timeoutS: 'CODEX_TIMEOUT_S' },   // legacy env overrides
 *   builtin: { timeoutS: 600 },          // unit defaults for config keys
 *   extraSchema: { imageMaxTurns: { type: 'posint', default: 8 } },        // unit-only config keys
 *   supportedModes: { 'read-only': true, 'workspace-write': true|null },   // null = refuse that level
 *   auth: { detect: (stderr) => bool, help: 'run `codex login`' },         // checked on empty-stdout runs only
 *   pairedEffort: true,                  // optional boolean, default false: see EFFORT below
 *   runsAs: ({ model, modelFrom, effort, effortFrom }) => ({ model, effort }), // optional: see EFFORT below
 *   measured: '0.166.0',                 // the vendor CLI version this release was live-gated on (docs/MEASUREMENTS.md)
 *   floor: { version, need },            // optional: the oldest CLI whose flags the unit passes, and what it needs it for
 *   catalog: makeCatalog({...}),
 *   tools: [{ name, description, inputSchema, kind, mutateGate?, modelKey?, offCatalog?, run(args, ctx) }],
 * })
 *
 * tool.modelKey: the config key a call that names no model takes its model
 * from (default 'model'); it must be one of the unit's config keys (KEY_SCHEMA
 * or the unit's extraSchema); validated against the catalog as `model` is, and
 * never shown in tools/list.
 *
 * tool.offCatalog: what a call runs on when that configured model is not in the
 * catalog, for the warning, where it is not what the unit's other tools run on;
 * '' for a tool that refuses such a call itself: then nothing is warned. Never
 * shown in tools/list.
 *
 * tool.kind: research | review | image | pipeline | catalog | local. `catalog`
 * tools never spawn and are answered by the runtime from the unit's catalog;
 * `local` tools never spawn either but DO get `run(args, ctx)` with a reduced
 * ctx (`cfg, mode, log, catalog, home`, plus a `usedModel` that does nothing —
 * there is no record for a report to reach — and no `spawn`, no `retry`), and like a
 * catalog read they are answered in-process, never tracked by the status feed
 * and never written to the result spool. The runtime appends one `local` tool
 * of its own to every unit — `<unit>_result`, which hands back an answer the
 * client dropped — unless the adapter already declares that name.
 * Every other kind gets `run(args, ctx)` with ctx = { cfg, mode, model, effort,
 * effortFrom, modelFrom, spawn, retry, log, catalog, home, signal, usedModel }
 * and returns a string or { text, usage?, isError?, partial? }.
 * EFFORT: `ctx.effort` is the call's `effort`, else the configured one (the
 * built-in included) when the catalog lists it, else ''. An `image` tool of any
 * unit gets none at all, a call's own `effort` included, because it sends none.
 * A unit that declares
 * `pairedEffort: true` (codex) resolves it differently, in order: the call's;
 * else one the OPERATOR configured (file or env — not the built-in); else the
 * catalog pairing of the model the run resolves to (the explicit or configured
 * model, else the catalog head; `catalog.pairedEffort`); else the unit's
 * built-in, a configured value the catalog refuses included.
 * It is resolved before the status feed's `start`, so the feed, the spooled
 * record and `ctx.effort` agree on what was sent. `ctx.effortFrom` names the
 * step that decided: 'call' | 'config' | 'pairing' | 'builtin' | ''.
 * The MODEL of such a unit is resolved the same way for the feed and the
 * record — the explicit or configured model, else the catalog head, which is
 * what its adapter pins — while `ctx.model` stays the explicit or configured
 * one ('' when nothing named a model). Any other unit's unnamed model stays
 * `null` in the feed: the vendor's own default.
 * A unit whose ids carry their level (mistral) may run another id, at another
 * level, than the two the runtime resolved. It declares `runsAs`, a pure
 * function of them and of where each came from (`modelFrom` is 'call' |
 * 'config', the built-in included, | ''), which answers the pair the run will
 * have: the feed and the record carry that pair, `ctx` still the resolved one.
 * It is not asked about a model or an effort the catalog refuses: that call
 * runs nothing and is filed under what it asked.
 * `ctx.spawn({ args, cwd?, stdinText?, extraEnv?, hardKillMs?, outputCap?, killGroupOnExit?, outFd?, wrap? })`
 * resolves to core/spawn.mjs's result — `{ stdout, stderr, code, signal,
 * killed, capped }`. Both bounds come from the unit's config (`timeoutS`,
 * `outputCap`) unless the call passes its own. `capped: true` means the tail
 * cap dropped the BEGINNING of stdout: the adapter's parser is reading a
 * fragment and must say so rather than pass it off as a whole answer.
 * `wrap(exe, args)` puts a command in front of the CLI (gemini_test runs agy
 * under `sandbox-exec`); `outFd` sends both streams to a file.
 * `partial: true` marks an answer whose text carries an incompleteness marker
 * — one rule, core/partial.mjs: a hard kill, a cap, a cancel, a non-zero exit,
 * an early stop, a missing `turn.completed`, a deep-research stage or gather
 * that did not finish: still a success, still `isError: false`, and the
 * flag travels to the status feed's `end()` extra next to `usage`. Both reach
 * the spooled record as well: `usage` is filed on it verbatim, and
 * core/results.mjs writes its `usage:` header line only for a reported
 * input/output pair — a vendor that said nothing leaves no line, not a zero.
 * `ctx.signal` is an AbortSignal when the unit's `cancel` is `kill` and the
 * request was cancelled-capable, and `undefined` otherwise: a pipeline checks
 * it between stages so a cancelled request stops spending spawns. Under
 * `cancel: finish` nothing is passed down and the run ends normally.
 * `isError: true` is how an adapter reports a REFUSAL it handled itself
 * (missing prompt, bad cwd, bad imagePath): the text is the error, MCP is told
 * so, and the status feed records "error" — a run that returns `Error: ...`
 * text without the flag would be reported to the caller as a success.
 * `ctx.usedModel(id)` is how an adapter says which model it ACTUALLY asked the
 * vendor for when the runtime named none — codex pins the catalog head because
 * `--ignore-user-config` means the operator's own default never applies. It is
 * a report, not a setting: `ctx.model` does not change, the status feed does
 * not change, and the only thing it reaches is the `model:` line of the
 * spooled result, which would otherwise be empty for exactly the runs whose
 * model nobody could name afterwards. The first non-empty string wins and
 * every later call is ignored, so a retried run cannot file two answers about
 * one call; anything that is not a non-empty string is not a report; and it is
 * never checked against the catalog, because what the CLI was told is the fact
 * worth filing. A `local` tool gets a no-op of the same name: it produces no
 * record, and an adapter helper shared with a spawn tool must not have to ask.
 */
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, isAbsolute, resolve as resolvePath } from 'node:path';
import { serve } from './jsonrpc.mjs';
import { contractFor, unitInstructions } from './rules.mjs';
import { stopSweeps } from './runs.mjs';
import { killLiveGroups, removeWorkDirs, runProcess } from './spawn.mjs';
import { createStatus, previewText } from './status.mjs';
import { KEY_SCHEMA, MAX_TIMER_MS, configRefusal, unitConfig } from './config.mjs';
import { createResultStore, formatEntry, isValidResultId, otherWriterLine, renderResult } from './results.mjs';
import { makeLog, makeOnceLog } from './log.mjs';
import { VERSION, announceUpdate } from './update.mjs';

export const TOOL_KINDS = new Set(['research', 'review', 'image', 'pipeline', 'catalog', 'local']);

/** How often a running call reports progress to a client that asked for it. */
export const PROGRESS_EVERY_MS = 30000;

/**
 * The id one spawn-tool call is filed under: sortable, unique within a process,
 * and INDEPENDENT of the status feed (which is off in plenty of installs). It
 * is what a caller quotes to fetch a result the client dropped.
 */
export function makeResultId(seq, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return `${stamp}-${process.pid}-${seq}`;
}

/**
 * Git/deploy/publish intent stays with the manager — units are research and
 * review peers. A `mutateGate` tool refuses a prompt that matches, before the
 * spawn, unless the RESOLVED mode (after the write ceiling) is exactly
 * `read-only`: then the prompt goes on and one log line names the words.
 */
export const MUTATE_RE = /\bgit\s+(push|commit|merge|rebase|reset|tag)\b|\bnpm\s+publish\b|\bdeploy\b/i;

/**
 * The `model:` a result is filed under when nobody named one. Grok and gemini
 * hand the choice to their CLI and never learn the id it took, so an empty
 * header line was the honest-but-useless answer; this is the honest one.
 */
export const VENDOR_DEFAULT_MODEL = '(vendor default)';

export function defineUnit(spec) {
  const where = `defineUnit(${(spec && spec.name) || '?'})`;
  if (!spec || typeof spec !== 'object') throw new Error(`${where}: spec must be an object`);
  for (const k of ['name', 'bin', 'tools', 'catalog']) if (spec[k] === undefined) throw new Error(`${where}: missing "${k}"`);
  if (!/^[a-z][a-z0-9-]*$/.test(spec.name)) throw new Error(`${where}: name must match [a-z][a-z0-9-]*`);
  if (!Array.isArray(spec.tools) || !spec.tools.length) throw new Error(`${where}: tools must be a non-empty array`);
  const names = new Set();
  for (const t of spec.tools) {
    if (!t || !t.name || !t.description || !t.inputSchema) throw new Error(`${where}: every tool needs name, description, inputSchema`);
    if (names.has(t.name)) throw new Error(`${where}: duplicate tool "${t.name}"`);
    names.add(t.name);
    if (!TOOL_KINDS.has(t.kind)) throw new Error(`${where}: tool "${t.name}" has unknown kind "${t.kind}"`);
    if (t.kind !== 'catalog' && typeof t.run !== 'function') throw new Error(`${where}: tool "${t.name}" needs run()`);
    if (t.modelKey !== undefined && typeof t.modelKey !== 'string') throw new Error(`${where}: tool "${t.name}" has a modelKey that is not a string`);
    if (t.modelKey !== undefined && !Object.hasOwn(KEY_SCHEMA, t.modelKey) && !Object.hasOwn(spec.extraSchema || {}, t.modelKey)) throw new Error(`${where}: tool "${t.name}" has a modelKey "${t.modelKey}" that is no config key of the unit`);
    if (t.offCatalog !== undefined && typeof t.offCatalog !== 'string') throw new Error(`${where}: tool "${t.name}" has an offCatalog that is not a string`);
  }
  if (typeof spec.catalog.isAllowedModel !== 'function') throw new Error(`${where}: catalog must come from makeCatalog()`);
  // envPassthrough is exact names (1.5.0): a pattern admits whatever the vendor
  // adds next, so patterns are the operator's, through OMELETTE_ENV_PASSTHROUGH.
  if (spec.envPassthrough !== undefined) {
    if (!Array.isArray(spec.envPassthrough)) throw new Error(`${where}: envPassthrough must be an array`);
    for (const n of spec.envPassthrough) {
      if (typeof n !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) {
        throw new Error(`${where}: envPassthrough holds a pattern "${n}" — exact names only; a pattern belongs in OMELETTE_ENV_PASSTHROUGH`);
      }
    }
  }
  // riskEnv was billingRiskEnv through 1.4.0 and an alias through 1.5.0.
  if (spec.billingRiskEnv !== undefined) throw new Error(`${where}: billingRiskEnv was renamed riskEnv in 1.5.0`);
  if (spec.pairedEffort !== undefined && typeof spec.pairedEffort !== 'boolean') throw new Error(`${where}: pairedEffort must be a boolean`);
  const rest = spec;
  return {
    // The package's own version (core/update.mjs reads package.json once at
    // load): `initialize` must not keep reporting a number that was frozen into
    // this file at some earlier release. An adapter may still override it.
    version: VERSION,
    label: spec.name,
    instructions: '',
    serverName: `omelette-${spec.name}`,
    riskEnv: [],
    envPassthrough: [],
    envMap: {},
    builtin: {},
    extraSchema: {},
    supportedModes: { 'read-only': true, 'workspace-write': null },
    auth: null,
    pairedEffort: false,
    measured: null,
    floor: null,
    ...rest,
    bin: typeof spec.bin === 'string' ? { env: null, default: spec.bin } : spec.bin,
  };
}

/**
 * The executable this unit spawns. A `<UNIT>_BIN` override that CONTAINS A
 * PATH SEPARATOR is a path, and a relative one means the directory the SERVER
 * was started in — so it is made absolute here, and `createUnitRuntime` does it
 * ONCE at unit start. Every tool then spawns the same executable whatever `cwd`
 * a caller asks the run to happen in: the OS resolves a relative command
 * against the CHILD's cwd, so an unresolved override would be a different
 * binary — or none — per call. A bare name is not a path and is left alone
 * here: locateBin finds it in PATH's ABSOLUTE entries.
 */
export function resolveBin(unit, env = process.env) {
  const bin = (unit.bin.env && env[unit.bin.env]) || unit.bin.default;
  return bin && (bin.includes('/') || bin.includes('\\')) ? resolvePath(bin) : bin;
}

/**
 * WHERE A BARE NAME LIVES, decided without the caller's `cwd`. The OS searches
 * PATH for a bare command AFTER the child has moved into its cwd, so an empty
 * or relative entry (`::`, a trailing `:`, `.`, `bin`) is searched in the
 * directory the CALL asked the run to happen in — and a program planted there
 * would run as the operator, before any vendor sandbox exists. So the name is
 * looked up here, in the ABSOLUTE entries of the server's own PATH only, and
 * the absolute path is what every spawn uses. A name with a path separator is
 * already a path (resolveBin made it absolute) and is returned as it is.
 * Native Windows is not supported (README): there the name is left to the OS.
 * @returns {string|null} the executable's absolute path, or null when no
 *   absolute PATH entry holds an executable file of that name
 */
export function locateBin(bin, env = process.env) {
  if (!bin) return null;
  if (bin.includes('/') || bin.includes('\\') || process.platform === 'win32') return bin;
  for (const dir of String(env.PATH || '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    // Joined as the OS joins it, NOT with path.join: join() folds `..` away as
    // text before any symlink is resolved, so an entry `/opt/link/../bin` would
    // be looked up somewhere the OS itself would never look.
    const p = dir.endsWith('/') ? `${dir}${bin}` : `${dir}/${bin}`;
    try {
      if (!statSync(p).isFile()) continue;
      accessSync(p, constants.X_OK);
      return p;
    } catch { /* not here */ }
  }
  return null;
}

/**
 * One bounded retry on empty output — safe for read-only one-shots. `skipIf(err)`
 * names the deterministic failures a retry cannot fix (auth, quota, permission);
 * a run directory that is gone (core/spawn.mjs, `cwdGone`) is one for every unit.
 * What the first attempt failed with is one `log` line before the wait: both
 * attempts are paid for, and the second one's answer does not mention the first.
 * `signal` (passed only under `cancel: kill`) ends the delay and cancels the
 * second attempt: a request nobody is waiting for buys nothing by trying again.
 * The rejection then says `cancelled`, and the first attempt's error if it had one.
 */
export async function boundedRetry(fn, { skipIf = () => false, delayMs = 1500, signal, log = () => {} } = {}) {
  let firstError = '';
  try {
    const r = await fn();
    if (r && (typeof r === 'string' ? r.trim() : r.text)) return r;
  } catch (e) {
    if ((e && e.cwdGone) || skipIf(e)) throw e;
    firstError = String((e && e.message) || e);
  }
  const stopIfCancelled = () => {
    if (signal && signal.aborted) throw new Error(firstError ? `cancelled — the first attempt failed: ${firstError}` : 'cancelled');
  };
  stopIfCancelled();
  log(`first attempt failed: ${firstError.replace(/\s+/g, ' ').slice(0, 500) || 'an empty answer'} — one more in ${delayMs} ms`);
  await new Promise((resolve) => {
    function done() {
      clearTimeout(t);
      if (signal) signal.removeEventListener('abort', done);
      resolve();
    }
    const t = setTimeout(done, delayMs);
    if (signal) signal.addEventListener('abort', done, { once: true });
  });
  stopIfCancelled();
  return fn();
}

/**
 * The `<unit>_result` answer. With an id: that result's file body. Without
 * one: the newest in full, then a directory of the last ten — which is what a
 * caller who lost an answer to a timeout actually needs, since it does not
 * know the id it never received.
 */
function answerResult(store, args, unitName) {
  const raw = args && args.id;
  const asked = typeof raw === 'string' ? raw.trim() : (raw === undefined || raw === null ? '' : raw);
  if (asked !== '') {
    // Validated BEFORE a path exists: no traversal reaches the filesystem.
    if (!isValidResultId(asked)) {
      return {
        text: `Error: ${JSON.stringify(String(asked).slice(0, 80))} is not a result id — they look like 20260908T142501Z-19312-1. Call ${unitName}_result with no id for the newest.`,
        isError: true,
      };
    }
    const one = store.read(asked);
    if (!one) {
      return { text: `Error: no spooled result "${asked}" for ${unitName} — it may have been pruned. Call ${unitName}_result with no id for the newest.`, isError: true };
    }
    return { text: renderResult({ ...one.header, text: one.text }) };
  }
  const recent = store.list(10);
  const newest = recent.length ? store.read(recent[0].resultId) : null;
  if (!newest) {
    return { text: `Error: the ${unitName} result spool is empty — nothing has been spooled yet, or ${unitName}.results is false in the fleet config.`, isError: true };
  }
  return {
    text: `${otherWriterLine(recent[0].resultId, { unit: unitName, cwd: newest.header.cwd })}${renderResult({ ...newest.header, text: newest.text })}\n\nRecent results:\n${recent.map((e) => formatEntry(e)).join('\n')}`,
  };
}

/**
 * Build the runtime (config, status, callTool) for a unit without touching stdin/stdout.
 * `progressEveryMs` and `onResult` are seams: the first lets a test drive the
 * progress ticker on a fast clock, the second REPLACES the result spool — the
 * default hook writes the record to core/results.mjs, and a caller that passes
 * its own is the only way to see the record a finished call produces.
 * `cancel` is the third and the narrowest: `'kill'` or `'finish'` overrides
 * `cfg.values.cancel` for THIS runtime instance only, and changes nothing for
 * anyone else — the operator's config is not read differently, not rewritten
 * and not reloaded. INTERNAL to `doctor --probe-sandbox`, which owns a
 * deadline of its own and needs the abort it raises to reach the vendor
 * process group: under `finish` the runtime passes no signal down, and the
 * probe would walk away from a child that keeps running on the operator's
 * subscription. Anything else — undefined included — means "whatever the
 * config says", which is what every unit server gets.
 * `bootStatus: false` leaves the first status snapshot to the caller
 * (`status.boot()`): startUnit writes it once its signal handlers are there.
 */
export function createUnitRuntime(unit, { env = process.env, progressEveryMs = PROGRESS_EVERY_MS, onResult = null, cancel = null, bootStatus = true } = {}) {
  const log = makeLog(unit.name);
  const warnOnce = makeOnceLog(log);
  // ONCE, at unit start, in the SERVER's own cwd: a relative override is
  // resolved here or the executable would depend on where each call runs.
  const bin = resolveBin(unit, env);
  // …and a BARE name is looked up once too, in the absolute PATH entries only
  // (locateBin): left to the OS, an empty or relative entry would be searched
  // in the directory each CALL asked the run to happen in.
  let exe = locateBin(bin, env);
  let resultSeq = 0;
  const cfgFor = () => unitConfig({
    unit: unit.name, envMap: unit.envMap, builtin: unit.builtin, extraSchema: unit.extraSchema,
    supportedModes: unit.supportedModes, env,
  });
  const warnConfig = (cfg) => { for (const w of cfg.warnings) warnOnce('config: ' + w); };
  /** One store per resolution: `results*` are ordinary config keys and reload like the rest. */
  const storeFor = (cfg) => createResultStore({
    home: cfg.home,
    unit: unit.name,
    keep: cfg.values.resultsKeep,
    maxBytes: cfg.values.resultsMaxBytes,
    log,
  });
  // Every unit answers `<unit>_result`: a spool nobody can read back is a spool
  // that never repaid the call it saved. Appended here rather than declared per
  // adapter so no unit can forget it — and an adapter that declares its own
  // keeps it.
  const resultToolName = `${unit.name}_result`;
  const resultTool = {
    name: resultToolName,
    kind: 'local',
    description:
      `Fetch a spooled ${unit.label} result — the answer a dropped request, a cancellation or a client restart lost. `
      + 'No id: the newest answer in full, then the last 10, one line each. With an id: that answer. '
      + 'Reads a file this unit already wrote; spends nothing and starts no run.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'A result id like 20260908T142501Z-19312-1 (from a listing, or the status feed\'s resultId). Omit for the newest.',
        },
      },
    },
    run: (args) => answerResult(storeFor(cfgFor()), args, unit.name),
  };
  const allTools = unit.tools.some((t) => t.name === resultToolName) ? unit.tools : [...unit.tools, resultTool];
  // Neither a catalog read nor a `local` tool spawns anything, so neither is
  // tracked by the feed — and neither is spooled.
  const spawnTools = new Set(allTools.filter((t) => t.kind !== 'catalog' && t.kind !== 'local').map((t) => t.name));
  const status = createStatus({
    unit: unit.name,
    spawnTools,
    resolve: () => { const c = cfgFor(); return { dir: c.home, enabled: c.values.status }; },
  });
  if (bootStatus) status.boot();
  // The feed tokens of the calls running now: added when status.start() hands
  // one out, removed in finish(). shutdown() closes whatever is left, so a
  // signal during a call leaves an `end` beside its `start`, never a lone one.
  const openTokens = new Set();
  // Set by shutdown(): a call that is still unwinding when its process was
  // killed (a pipeline between two stages) must not start another one.
  let stopped = false;
  // Retention runs at boot as well as after every write: a `resultsKeep`
  // lowered while this server was down should not wait for the next call.
  const bootCfg = cfgFor();
  if (bootCfg.values.results) storeFor(bootCfg).prune();

  function spawnFor(cfg, { args, cwd, stdinText, extraEnv, hardKillMs, outputCap, killGroupOnExit, outFd, wrap }, signal) {
    if (stopped) return Promise.reject(new Error('the server is shutting down — nothing more is started'));
    // Held to what a timer can hold: a timeout key is refused above it, and an
    // adapter's own sum (gemini's grace on top of `timeoutS`) is not.
    const timeoutMs = Math.min(hardKillMs ?? cfg.values.timeoutS * 1000, MAX_TIMER_MS);
    // Both bounds come from the unit's config unless this call knows better.
    // The config value is a validated posint; a call's is not, and `slice(-0)`
    // keeps the WHOLE string — an adapter passing 0 would silently UNCAP stdout.
    const asked = Number(outputCap ?? cfg.values.outputCap);
    const cap = Number.isFinite(asked) ? Math.max(1, Math.floor(asked)) : cfg.values.outputCap;
    const notFoundHelp = `${bin} not found in PATH — install the ${unit.label} CLI${unit.bin.env ? ` or point ${unit.bin.env} at it` : ''}`;
    // Not found at start: looked for again, absolute entries only, so a CLI
    // installed while the server runs is found at its next call — and a
    // program in the call's cwd never is.
    if (!exe) exe = locateBin(bin, env);
    if (!exe) return Promise.reject(new Error(notFoundHelp));
    // `wrap` is called with the located CLI; what it returns is what runs.
    let cmd;
    try { cmd = wrap ? wrap(exe, args) : { bin: exe, args }; } catch (err) { return Promise.reject(err); }
    if (!cmd || typeof cmd.bin !== 'string' || !Array.isArray(cmd.args)) {
      return Promise.reject(new Error('wrap must return { bin, args }'));
    }
    log(`spawn · bin=${cmd.bin} · argc=${cmd.args.length} · cwd=${cwd || '(process cwd)'} · hard-kill=${Math.round(timeoutMs / 1000)}s · output-cap=${cap}`);
    return runProcess({
      // env is the PARENT env to select from: core/spawn.mjs builds the child
      // from the allowlist + this unit's passthrough, never by inheritance.
      bin: cmd.bin, args: cmd.args, cwd, env, envPassthrough: unit.envPassthrough, extraEnv,
      scrubEnv: unit.riskEnv,
      hardKillMs: timeoutMs, signal, stdinText, outputCap: cap, log,
      notFoundHelp: cmd.bin === exe ? notFoundHelp : `${cmd.bin} not found — the command this tool runs ${exe} under`,
      killGroupOnExit, outFd,
    }).then((res) => {
      // Auth check ONLY on empty-stdout runs: a real answer that merely mentions
      // signing in must never false-positive.
      if (unit.auth && !res.stdout.trim() && unit.auth.detect(res.stderr)) throw new Error(unit.auth.help);
      return res;
    });
  }

  async function callTool(name, args = {}, call = {}) {
    const tool = allTools.find((t) => t.name === name);
    if (!tool) return { text: `Error: unknown tool "${name}".`, isError: true };
    if (tool.kind === 'catalog') return { text: unit.catalog.render() };

    const cfg = cfgFor();
    warnConfig(cfg);

    // A `local` tool is answered right here: no spawn, no status feed entry, no
    // spool. Like a catalog read it still answers while the unit is disabled —
    // what it serves was produced before someone switched the unit off.
    if (tool.kind === 'local') {
      try {
        const r = await tool.run(args, {
          cfg: cfg.values,
          mode: cfg.values.mode,
          log,
          catalog: unit.catalog,
          home: cfg.home,
          // A no-op: there is no record for a report to reach. Present so an
          // adapter helper shared with a spawn tool can call it unconditionally.
          usedModel: () => {},
          // No `signal` either: a tool that never spawns has nothing to cancel.
        });
        const text = typeof r === 'string' ? r : (r && r.text) || '';
        const isError = !!(r && typeof r === 'object' && r.isError);
        return isError
          ? { text, isError: true }
          : { text: text || `(empty response from ${unit.label})` };
      } catch (e) {
        return { text: `${unit.label} error: ${(e && e.message) || e}`, isError: true };
      }
    }

    // A config that broke under a server which never read one: every value here is
    // a default nobody chose, `enabled` and `results` included, so a call that
    // would run the unit ends now — nothing is spawned, nothing is spooled. The two
    // kinds above run nothing, and answer as they do while the unit is switched off.
    if (cfg.refusal) return { text: `Error: ${cfg.refusal}`, isError: true };

    // model: an explicit arg is validated hard; a configured default that is
    // not in the catalog is ignored, with a warning below that names what runs.
    // A tool's `modelKey` names the config key its default comes from.
    let model = typeof args.model === 'string' ? args.model.trim() : '';
    let modelFrom = model ? 'call' : '';
    const key = tool.modelKey || 'model';
    const configuredModel = cfg.values[key];
    let offCatalog = false;
    if (!model && configuredModel) {
      if (unit.catalog.isAllowedModel(configuredModel)) { model = configuredModel; modelFrom = 'config'; }
      else offCatalog = true;
    }
    // The model the run is pinned to. A paired unit's adapter pins the catalog
    // head when nothing names a model (codex: `--ignore-user-config` leaves no
    // vendor default to fall back on), so core names that head here — the
    // feed's start, the record and the argv then agree. `ctx.model` stays
    // `model`, so an adapter still knows nothing named one. Any other unit's
    // unnamed model is the vendor's own choice, and stays unnamed (`null`).
    const pinnedModel = model || (unit.pairedEffort ? unit.catalog.ids[0] || '' : '');
    // effort: see EFFORT in the header. Resolved HERE, before the status feed's
    // `start`, so the feed, the record and ctx.effort name what is sent.
    // An image run sends no effort at all, so it claims none either — not even
    // one a caller passed that the tool's schema never offered.
    const noEffort = tool.kind === 'image';
    let effort = !noEffort && typeof args.effort === 'string' ? args.effort.trim().toLowerCase() : '';
    let effortFrom = effort ? 'call' : '';
    if (!effort && !noEffort && unit.catalog.efforts.length) {
      const configured = cfg.values.effort;
      const allowed = !!configured && unit.catalog.isAllowedEffort(configured);
      if (configured && !allowed) warnOnce(`config: default effort "${configured}" is not in the catalog's list — ignored`);
      const fromBuiltin = cfg.sources.effort === 'default';
      if (!unit.pairedEffort) {
        if (allowed) { effort = configured; effortFrom = fromBuiltin ? 'builtin' : 'config'; }
      } else {
        // The operator's effort, else the model's pairing, else the built-in —
        // the unit's own, which a refused configured value shadows in `values`.
        const paired = unit.catalog.pairedEffort(pinnedModel);
        const builtin = unit.catalog.isAllowedEffort(unit.builtin.effort) ? unit.builtin.effort : '';
        if (allowed && !fromBuiltin) { effort = configured; effortFrom = 'config'; }
        else if (paired) { effort = paired; effortFrom = 'pairing'; }
        else if (builtin) { effort = builtin; effortFrom = 'builtin'; }
      }
    }

    const modelRefused = !!model && !unit.catalog.isAllowedModel(model);
    const effortRefused = !!effort && unit.catalog.efforts.length > 0 && !unit.catalog.isAllowedEffort(effort);
    // What the feed and the record name: the pair the run will have (runsAs, EFFORT in the header).
    const runs = unit.runsAs && !modelRefused && !effortRefused
      ? unit.runsAs({ model, modelFrom, effort, effortFrom })
      : { model: pinnedModel, effort };
    if (offCatalog && tool.offCatalog !== '') {
      // What runs instead: a paired unit and one with `runsAs` pin the catalog
      // head themselves, which an effort may move within its family.
      const head = unit.pairedEffort || unit.runsAs ? unit.catalog.ids[0] : '';
      const moved = head && runs.model && runs.model !== head ? `, moved by the effort to "${runs.model}"` : '';
      warnOnce(`config: default ${key} "${configuredModel}" is not in the catalog — using ${tool.offCatalog || (head ? `the catalog head "${head}"${moved}` : 'the vendor default')}`);
    }

    // What the adapter actually asked the vendor for, when the runtime named
    // nothing. Declared here so `finish()` below closes over it.
    let reportedModel = '';
    const usedModel = (id) => {
      if (reportedModel || typeof id !== 'string') return;
      const trimmed = id.trim();
      if (trimmed) reportedModel = trimmed;
    };

    const promptText = typeof args.prompt === 'string' ? args.prompt : (typeof args.question === 'string' ? args.question : '');
    const resultId = makeResultId(++resultSeq);
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const token = status.start(name, promptText, runs.model, runs.effort, resultId);
    if (token) openTokens.add(token);
    // Progress exists for one reason: a stdio tool call that sends neither a
    // response nor a `notifications/progress` for 30 minutes is aborted for
    // idleness by the client, whatever the wall-clock timeout says. Only for a
    // client that supplied a token, only while the call runs, cleared in
    // finish() — nothing is ever sent after the response.
    let ticker = null;
    if (call.progressToken != null && typeof call.notify === 'function') {
      ticker = setInterval(() => {
        const elapsed = Math.round((Date.now() - t0) / 1000);
        call.notify('notifications/progress', {
          progressToken: call.progressToken,
          progress: elapsed,
          message: `${unit.name} ${name} running · ${elapsed}s`,
        });
      }, progressEveryMs);
      if (ticker.unref) ticker.unref();
    }
    // The ticker also stops on the cancellation, not only on the response:
    // under `cancel: finish` the run is deliberately left to end, and telling a
    // client that has gone away how its abandoned run is doing helps nobody.
    let detachTicker = () => {};
    const clearProgress = () => {
      if (ticker) { clearInterval(ticker); ticker = null; }
      detachTicker();
      detachTicker = () => {};
    };
    if (ticker && call.signal) {
      try {
        call.signal.addEventListener('abort', clearProgress, { once: true });
        detachTicker = () => {
          try { call.signal.removeEventListener('abort', clearProgress); } catch { /* not a real signal */ }
        };
      } catch { /* not a real signal: the ticker still stops in finish() */ }
    }

    // `cancel` decides what a client's cancellation does to this run:
    //   finish — the vendor CLI is left to end; the result is recorded and
    //            marked `detached` (no response is sent: the handler drops it);
    //   kill   — the signal goes down to every spawn and pending retry delay,
    //            and the call ends with the outcome `cancelled`.
    // A runtime built with an explicit `cancel` (doctor's probe, and nothing
    // else) overrides the config for that instance alone; a value that is
    // neither of the two is not an override.
    const cancelMode = cancel === 'kill' || cancel === 'finish' ? cancel : cfg.values.cancel;
    const killSignal = cancelMode === 'kill' && call.signal ? call.signal : undefined;

    // The result spool. `finish()` calls this synchronously, before it returns,
    // so the answer is on disk before serve() can send anything — and before a
    // client that has already timed out is told anything at all. The store is
    // built from the config live at THIS call, so `results*` reload like every
    // other key; an `onResult` handed to createUnitRuntime replaces the spool.
    const recordResult = onResult || ((record) => {
      if (cfg.values.results) storeFor(cfg).write(record);
    });

    const finish = (text, isError = false, extra) => {
      clearProgress();
      // A call the shutdown ended: shutdown() closed its feed entry as
      // `cancelled`, or the feed is off and it had none. It is not closed twice,
      // and nothing is spooled — the server is on its way out.
      const open = openTokens.delete(token);
      if (stopped && !open) return isError ? { text, isError: true } : { text };
      const aborted = !!(call.signal && call.signal.aborted);
      const cancelled = aborted && cancelMode === 'kill';
      const detached = aborted && !cancelled;
      const outcome = cancelled ? 'cancelled' : (isError ? 'error' : 'ok');
      status.end(token, outcome, isError ? text : null, {
        ...(extra || {}), resultId, ...(detached ? { detached: true } : {}),
      });
      // The record is built on EVERY finished spawn-tool call, feed on or off,
      // because the feed is not what keeps an answer: it keeps an event.
      try {
        recordResult({
          resultId,
          tool: name,
          // Never empty: what the caller or the config asked for, else what
          // the adapter says it pinned, else the vendor's own choice, named.
          model: runs.model || reportedModel || VENDOR_DEFAULT_MODEL,
          effort: runs.effort,
          // The tokens the adapter reported — the SAME object the status feed's
          // `end` event carries — or null when the vendor said nothing about
          // them (every image run, a stream that carried no counts). The header
          // writes a line only for a reported pair, so "nothing" is never filed
          // as a zero, and a reader can tell the two apart afterwards.
          usage: (extra && extra.usage) || null,
          startedAt,
          endedAt: new Date().toISOString(),
          durationMs: Date.now() - t0,
          status: outcome,
          partial: !!(extra && extra.partial),
          detached,
          cwd: typeof args.cwd === 'string' ? args.cwd : '',
          promptPreview: previewText(promptText),
          text,
        });
      } catch (e) { log('result hook: ' + ((e && e.message) || e)); }
      return isError ? { text, isError: true } : { text };
    };

    // Below finish() on purpose: a call refused because the unit is switched
    // off is still an answer the caller may have lost, so it is spooled like
    // every other refusal — and, like them, it is an `error` in the feed too.
    if (!cfg.values.enabled) {
      return finish(`Error: unit "${unit.name}" is disabled in the fleet config (${cfg.configPath}).`, true);
    }

    if (modelRefused) {
      return finish(`Error: unknown model "${model}". Allowed: ${unit.catalog.modelEnum().join(', ')}. Call ${unit.name}_models for guidance.`, true);
    }
    if (effortRefused) {
      return finish(`Error: unknown effort "${effort}". Allowed: ${unit.catalog.effortEnum().join(', ')}.`, true);
    }
    if (tool.mutateGate) {
      const m = MUTATE_RE.exec(typeof args.prompt === 'string' ? args.prompt : '');
      if (m) {
        const words = m[0].replace(/\s+/g, ' ');
        if (cfg.values.mode !== 'read-only') return finish(`${unit.label} cannot run git / deploy / publish work ("${words}") — that goes to Claude.`, true);
        log(`prompt names "${words}" — this run is read-only, so it goes on`);
      }
    }

    const ctx = {
      cfg: cfg.values,
      mode: cfg.values.mode,
      model,
      effort,
      effortFrom,
      modelFrom,
      log,
      usedModel,
      catalog: unit.catalog,
      home: cfg.home,
      spawn: (o) => spawnFor(cfg, o, killSignal),
      retry: (fn, opts = {}) => boundedRetry(fn, { ...opts, signal: killSignal, log }),
      // Present under `cancel: kill` only: under `finish` there is nothing for
      // an adapter to observe, because the run is deliberately left to end.
      signal: killSignal,
    };
    try {
      const r = await tool.run(args, ctx);
      const text = typeof r === 'string' ? r : (r && r.text) || '';
      // `partial: true` — a hard-killed run whose captured answer we kept — is a
      // SUCCESS that says so: the status stays "ok" and the marker in the text
      // is what a reader acts on; the feed carries the flag for a supervisor.
      const extra = r && typeof r === 'object' && (r.usage || r.partial)
        ? { ...(r.usage ? { usage: r.usage } : {}), ...(r.partial ? { partial: true } : {}) }
        : undefined;
      // An adapter that refused the call itself says so with isError — otherwise
      // MCP would report "prompt is required" as a successful answer.
      const isError = !!(r && typeof r === 'object' && r.isError);
      return finish(text || `(empty response from ${unit.label})`, isError, extra);
    } catch (e) {
      return finish(`${unit.label} error: ${(e && e.message) || e}`, true);
    }
  }

  // tools/list must show only the public MCP shape.
  const tools = allTools.map(({ run, kind, mutateGate, modelKey, offCatalog, ...pub }) => pub);
  /**
   * The server is going away: no call starts another vendor process from here
   * on; the calls still running end in the feed first,
   * as `cancelled` (no spool record: there is no answer to keep), then the
   * runs sweeper stops (core/runs.mjs's stopSweeps: no further chmod or rm), then the
   * vendor process groups it still runs go (their hard-kill timers die with
   * this process), then the work directories those calls took (their
   * `finally` never runs after the exit: core/spawn.mjs's removeWorkDirs),
   * then this process's status snapshot. Never throws.
   */
  function shutdown() {
    stopped = true;
    for (const token of openTokens) {
      status.end(token, 'cancelled', 'server shut down before the call finished', { resultId: token.resultId });
    }
    openTokens.clear();
    try { stopSweeps(); } catch { /* fail-soft */ }
    try {
      const n = killLiveGroups();
      if (n) log(`shutdown: killed ${n} process group(s)`);
    } catch { /* fail-soft */ }
    try {
      const n = removeWorkDirs();
      if (n) log(`shutdown: removed ${n} work dir(s)`);
    } catch { /* fail-soft */ }
    try { status.dispose(); } catch { /* fail-soft */ }
  }
  return { log, warnConfig, status, callTool, cfgFor, tools, bin, shutdown };
}

/**
 * Start the unit as an MCP stdio server on this process — or, on a config file
 * that cannot be read, say why on stderr and end with exit code 1, before
 * anything is written or served: the defaults would answer for a unit the file
 * may have switched off. A file that breaks later leaves a running server on its
 * last good parse (loadFleetConfig), and one that never had a parse refuses the
 * calls that would run the unit until the file reads or is gone (callTool).
 */
export function startUnit(unit, opts = {}) {
  const refusal = configRefusal(opts.env || process.env);
  if (refusal) {
    makeLog(unit.name)(refusal);
    process.exitCode = 1;
    return null;
  }
  const rt = createUnitRuntime(unit, { ...opts, bootStatus: false });
  const cfg = rt.cfgFor();
  rt.warnConfig(cfg);
  // WHERE THIS SERVER STANDS decides how much contract it sends: Claude Code
  // starts an MCP server in the session's project directory, so a project
  // that carries the rendered rules file already has everything the full
  // contract says — and more — in the same context. Resolved ONCE, here, like
  // `bin`: a rules file written later reaches the next session, which is when
  // the rules file itself starts applying too. The RESOLVED answer goes to the
  // log line and to the instructions — one read of the file, so a rules file
  // that appears or vanishes between them cannot make the two disagree.
  const where = { cwd: process.cwd(), env: opts.env || process.env };
  const contract = contractFor(where);
  if (contract.warning) rt.log(`config: ${contract.warning}`);
  rt.log(
    `up · bin=${rt.bin} · mode=${cfg.values.mode}` +
    `${cfg.values.requestedMode !== cfg.values.mode ? ` (requested ${cfg.values.requestedMode}, ceiling closed)` : ''}` +
    ` · hard-kill=${cfg.values.timeoutS}s · default-model=${cfg.values.model || VENDOR_DEFAULT_MODEL}` +
    ` · contract=${contract.short ? 'short' : 'full'} (${contract.reason})` +
    ` · status=${cfg.values.status ? cfg.home : 'off'} · config=${cfg.configPath}`,
  );
  // "There is a newer fleet" is worth one stderr line and nothing more: the
  // check is fire-and-forget (the server is serving before it answers), capped
  // at 2.5s, cached for a day, and skipped entirely when it is switched off.
  // `.then` only — core/update.mjs guarantees this promise cannot reject, and a
  // rejection here would take down a live MCP server for a version string.
  announceUpdate({
    home: cfg.home,
    current: VERSION,
    env: opts.env || process.env,
    log: rt.log,
  }).then(() => {});
  serve({
    serverInfo: { name: unit.serverName, version: unit.version },
    // The contract resolved above, not a second read of the same file.
    instructions: unitInstructions(unit, { ...where, contract }),
    tools: rt.tools,
    callTool: rt.callTool,
    log: rt.log,
    env: opts.env || process.env,
    onShutdown: () => rt.shutdown(),
  });
  // After `serve` installed the signal handlers: a signal that comes as the
  // snapshot appears still ends in shutdown(), which removes it. No frame has
  // been read yet — stdin's events come after this function returns.
  rt.status.boot();
  return rt;
}
