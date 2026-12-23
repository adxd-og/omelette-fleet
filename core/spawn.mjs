/**
 * omelette-fleet :: core/spawn.mjs
 * One headless vendor-CLI run, bounded in every direction:
 *   - own process group (`detached`) so a wall-clock timeout can SIGKILL the
 *     whole tree, not just the top process
 *     (the same kill answers a cancelled request when one is passed a `signal`),
 *     and the call settles at most KILL_SETTLE_MS after that kill, whatever
 *     still holds its pipes (1.15.1);
 *   - stdout kept to a tail cap (a runaway model cannot exhaust memory), the
 *     result carrying `capped: true` when the cap actually dropped characters —
 *     a TAIL cap drops the BEGINNING, so a parser reading a stream from the top
 *     is looking at a fragment and has to be told rather than left to guess;
 *   - stderr kept to a short tail for error messages;
 *   - the child env built from an ALLOWLIST, not inherited (see below);
 *   - billing-risk env vars deleted from the child env (see units/*: an API
 *     key reaching a CLI silently switches it from subscription to metered API);
 *   - ENOENT surfaced as an actionable "install X" message, never a stack — or,
 *     when it is the run's directory that is missing, as that directory's name;
 *   - every live group listed in this process, so a server that is told to
 *     stop (SIGTERM/SIGHUP/SIGINT, see core/jsonrpc.mjs `serve`) can kill them all
 *     with `killLiveGroups()` instead of leaving them to run unbounded — and
 *     every throwaway work directory a call takes (`takeWorkDir`), which the
 *     same server removes with `removeWorkDirs()` (1.14.7).
 *
 * Never rejects on a non-zero exit — the unit's own parser decides what an
 * exit code means for that CLI. Rejects only when the process could not run.
 *
 * THE ENV ALLOWLIST — a vendor CLI runs a model that can execute read-only
 * shell commands, so ANY variable the child can see is readable by the model.
 * Inheriting the MCP server's environment therefore hands a review run the
 * operator's GH_TOKEN, cloud credentials and every other secret that happens
 * to sit in the shell. The child env is built from scratch instead:
 *   1. ALLOWED_ENV — the exact names below: what a CLI needs to find its
 *      binary and home, speak the right language, resolve a proxy and trust
 *      the right CAs. None of them is meant to carry a credential — but a
 *      proxy URL can (`http://user:pass@proxy`), and it is passed AS IS,
 *      userinfo included, because the CLI needs that exact URL to reach its
 *      API (docs/SECURITY.md, "The environment allowlist").
 *   2. the unit's `envPassthrough` (adapter-declared exact names; `PREFIX_*`
 *      patterns are accepted from `OMELETTE_ENV_PASSTHROUGH` alone) — the vendor's own knobs.
 *   3. OMELETTE_ENV_PASSTHROUGH — comma-separated names/patterns, the
 *      operator's fleet-wide escape hatch when a CLI needs one more variable.
 *   4. THEN the billing scrub (a vendor prefix pattern can otherwise re-admit
 *      the API key the unit deletes on purpose) and the scrub of every other
 *      vendor's credential (VENDOR_CREDENTIALS), and only then `extra`, the
 *      adapter's own additions (e.g. GROK_WEB_FETCH=1), which always apply.
 * A variable that is absent from the parent env is absent from the child —
 * empty strings are NOT synthesized, because "set but empty" means something
 * different from "unset" to several CLIs.
 *
 * PATH GOES OVER WITH ITS ABSOLUTE ENTRIES ONLY, in their order. A vendor CLI
 * that is a script (`#!/usr/bin/env node`) has its interpreter looked up in the
 * CHILD's PATH, from the directory the call runs in — where an empty, `.` or
 * relative entry finds whatever a caller planted (the premise of S17, which
 * core/unit.mjs's locateBin answers for the CLI itself). With no absolute entry
 * left the child gets no PATH at all, never an empty one: an empty PATH is
 * itself a search of the current directory.
 *
 * `inheritEnv: true` OPTS OUT of all of the above: the child gets the parent
 * environment — no allowlist, no passthrough, no billing scrub (only
 * `extraEnv` still applies on top) — with ONE thing removed: PATH's relative
 * and empty entries, by the same rule as above. Those children (the `gh`
 * probe, `runGit` and `runClaude` in bin/omelette-fleet.mjs) run with a cwd
 * inside a repository, where a relative entry (`bin`) finds that repository's
 * own files. FOR THE OPERATOR'S OWN TOOLS ONLY — e.g.
 * `claude mcp add` from bin/omelette-fleet.mjs, which must see
 * CLAUDE_CONFIG_DIR and the version-manager variables that decide WHERE the
 * registration lands and which node runs it. NEVER for a vendor CLI: there is
 * no model reading the environment in `claude mcp add`, and there always is
 * one in `codex exec`.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { delimiter, isAbsolute } from 'node:path';
import { makeLog } from './log.mjs';

export const OUTPUT_CAP = 400000;
export const STDERR_CAP = 8192;
/** The tail of a stderr that was cut, from its first whole line, or word where nothing follows the cut one: a cut path is one nobody knows for the home's (1.19.0). */
function wholeLines(tail) {
  const lines = tail.slice(tail.indexOf('\n') + 1);
  if (tail.includes('\n') && lines.trim()) return lines;
  const at = tail.search(/\s/);
  return at < 0 ? '' : tail.slice(at + 1);
}
/** settle 'exit': how long the pipes get to close after the child's own exit before they are destroyed (1.14.7). */
export const SETTLE_PIPE_WAIT_MS = 1000;
/** settle 'close': how long the pipes get to close after the hard kill or the abort before they are destroyed (1.15.1). */
export const KILL_SETTLE_MS = 5000;

/** Exact env names every child may see. Extend per unit with `envPassthrough`, not here. */
export const ALLOWED_ENV = [
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM',
  'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TZ',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS',
];

/**
 * The group leaders this process started, as ChildProcess objects. Each run's
 * child is a group leader (`detached: true` below), so the leader's pid names
 * the whole group, and the group id outlives the leader for as long as the
 * group has members — a grandchild of the same group is still reached by
 * `-pid` after the leader has exited. An entry goes when its call settles or
 * errors, when its group is signalled, and at the leader's `exit` when its
 * group is already empty.
 *
 * WHAT THE PROBE KNOWS. `kill(-pid, 0)` tells "group exists" from "group
 * gone", not ours from a stranger's. The exit-time deletion closes the
 * empty-group case: a group that is empty when its leader exits is forgotten
 * before its id can be handed out again. The window left is accepted: a
 * same-group member dies after the leader while a process of ANOTHER group
 * still holds our pipes (so `close` has not come), and a stranger takes the
 * id in between. docs/MEASUREMENTS.md ("Unit processes after the server is
 * gone") found nothing left in a group after a normal run.
 */
const LIVE = new Set();

/** Does process group `pgid` still have a member? Any error counts as no. */
const groupExists = (pgid) => {
  try { process.kill(-pgid, 0); return true; } catch { return false; }
};

/**
 * SIGKILL every listed group that still has a member — whether or not its
 * leader has exited — and forget them all. For a process that is going away:
 * a server told to stop kills what it started, since its own hard-kill timers
 * die with it. Never throws; returns how many groups the signal reached.
 */
export function killLiveGroups() {
  let n = 0;
  for (const child of LIVE) {
    if (!groupExists(child.pid)) continue; // gone: forgotten below, never signalled
    try { process.kill(-child.pid, 'SIGKILL'); n++; } catch { /* gone in between */ }
  }
  LIVE.clear();
  return n;
}

/** How many groups are listed as live (tests). */
export const liveGroupCount = () => LIVE.size;

/**
 * THE WORK DIRECTORIES of the calls running now (1.14.7): a unit's throwaway directory — a research run's without a
 * `cwd`, deep research's, an image run's, Mistral's review spool — taken through takeWorkDir and listed here until
 * its call releases it. A server told to stop removes what is left (removeWorkDirs, after killLiveGroups): a call's
 * `finally` never runs once the server has exited. A directory the caller passed is never taken here, and neither is
 * a `run-*`: removing one needs its profile.
 */
const WORK_DIRS = new Set();

/** `mkdtempSync(prefix)`, listed as live until releaseWorkDir: the path. Throws as mkdtempSync does. */
export function takeWorkDir(prefix) {
  const dir = mkdtempSync(prefix);
  WORK_DIRS.add(dir);
  return dir;
}

/**
 * The call is done with `dir`: no longer listed, and removed (recursive, force).
 * With `ifEmpty`, one rmdir: a directory holding anything (an image run's artifact) is left to the caller, never thrown
 * over. Only a directory takeWorkDir listed is removed: one it never listed (a caller's `cwd` passed by mistake) and a
 * second release of the same one are left alone. Never throws: every caller releases in a `finally`, where a throw
 * would replace the run's answer or its own error. A recursive removal that fails is one `log` line, the path and the
 * error's code, and what still stands is left there.
 */
export function releaseWorkDir(dir, { ifEmpty = false, log = makeLog('omelette-fleet') } = {}) {
  if (!WORK_DIRS.delete(dir)) return;
  if (ifEmpty) {
    try { rmdirSync(dir); } catch { /* holds something, or cannot be removed: left to the caller */ }
    return;
  }
  try { rmSync(dir, { recursive: true, force: true }); } catch (e) { log(`work dir not removed: ${dir} — ${(e && e.code) || e}`); }
}

/**
 * Remove every listed work directory, each in its own try, and forget them all — for a process going away. Never
 * throws; returns how many were removed.
 */
export function removeWorkDirs() {
  let n = 0;
  for (const dir of WORK_DIRS) {
    try { rmSync(dir, { recursive: true, force: true }); n++; } catch { /* left: the second release's sweep */ }
  }
  WORK_DIRS.clear();
  return n;
}

/** How a run of `cli` that was not killed ended, for its error: the exit code, or the signal that ended it from outside. */
export const endingOf = (cli, { code, signal }) => (code === null && signal ? `${cli} was ended by ${signal}` : `${cli} exited ${code}`);

/** Fleet-wide operator extension of the allowlist. */
export const ENV_PASSTHROUGH_VAR = 'OMELETTE_ENV_PASSTHROUGH';

/**
 * Every vendor's riskEnv, scrubbed from EVERY unit's child. OMELETTE_ENV_PASSTHROUGH
 * applies fleet-wide, so a `CODEX_*` pattern meant for Codex would otherwise hand
 * CODEX_API_KEY to Grok and Gemini, whose own lists do not name it. A copy, not an
 * import (core never depends on units): a vendor adds a key, its adapter names it,
 * and this union is updated at the next release — test/billing-scrub-1.7.2.test.mjs
 * fails the suite until it is.
 */
export const BILLING_ENV = [
  // units/codex/adapter.mjs `riskEnv`
  'OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_EXEC_SERVER_URL',
  // units/grok/adapter.mjs `RISK_ENV`
  'XAI_API_KEY', 'GROK_CODE_XAI_API_KEY', 'GROK_WEB_FETCH_ALLOW_LOCAL', 'GROK_MEMORY',
  'GROK_FOLDER_TRUST', 'GROK_AUTH_PROVIDER_COMMAND', 'GROK_WEB_FETCH_PROXY',
  'GROK_TRACE_UPLOAD_URL', 'GROK_TRACE_UPLOAD_BUCKET', 'GROK_TRACE_UPLOAD_ENDPOINT_URL',
  'GROK_TRACE_UPLOAD_CREDENTIALS_FILE', 'GROK_CLAUDE_HOOKS_ENABLED', 'GROK_CURSOR_HOOKS_ENABLED',
  // units/gemini/adapter.mjs `RISK_ENV`
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'GEMINI_API_KEY', 'GOOGLE_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_CREDENTIALS', 'GOOGLE_GENAI_USE_VERTEXAI',
  'GOOGLE_GENERATIVE_AI_API_KEY', 'GOOGLE_EXTERNAL_ACCOUNT_ALLOW_EXECUTABLES',
  // units/mistral/adapter.mjs `riskEnv`
  'MISTRAL_API_KEY',
];

/**
 * Every vendor's own login credential that its adapter ADMITS by name (its
 * `envPassthrough`), so no scrub list can hold it: through the fleet-wide
 * OMELETTE_ENV_PASSTHROUGH a `CODEX_*` pattern would hand Codex's token to Grok
 * and Gemini. buildChildEnv scrubs each of these from every child whose own
 * `passthrough` does not name it — the unit keeps its own vendor's credential.
 * A copy, not an import, as BILLING_ENV; test/billing-scrub-1.7.2.test.mjs fails
 * the suite when a credential-looking passthrough name is neither here nor a
 * named exception there. Left out: AGY_ADC_AUTH (a boolean switch, `=true`,
 * selecting the ADC login, not a secret), CODEX_HOME and GROK_HOME (state
 * directories: a path, not a secret) and grok's GROK_AUTH_* label and timing
 * preferences (class B).
 */
export const VENDOR_CREDENTIALS = [
  // units/codex/adapter.mjs `PASSTHROUGH`: codex-cli 0.156.1's documented explicit access token
  'CODEX_ACCESS_TOKEN',
];

const matches = (pattern, name) => (pattern.endsWith('*')
  ? name.startsWith(pattern.slice(0, -1))
  : name === pattern);

/**
 * The absolute, non-empty entries of a PATH value, in order. An empty or
 * relative entry is searched in whatever directory the child (or the lookup)
 * happens to stand in — a foreign repository's `bin/` — so it is dropped.
 * @param {string|undefined} path
 * @returns {string[]}
 */
export function absolutePathEntries(path) {
  return String(path || '').split(delimiter).filter((dir) => dir && isAbsolute(dir));
}

/**
 * The parent env for an `inheritEnv` child: every variable, PATH reduced to its
 * absolute entries (see header). Exported for core/client.mjs, which starts a
 * unit server with it. Never mutates `env`.
 */
export function inheritedEnv(env) {
  const out = { ...env };
  if (out.PATH !== undefined) {
    const absolute = absolutePathEntries(out.PATH);
    if (absolute.length) out.PATH = absolute.join(delimiter);
    else delete out.PATH;
  }
  return out;
}

/**
 * Build a child environment from the allowlist. Pure — exported for tests.
 * @param {{env?:object, allow?:string[], passthrough?:string[], scrub?:string[], extra?:object}} o
 *   passthrough: exact names or `PREFIX_*` patterns, added to `allow`; a
 *     VENDOR_CREDENTIALS name survives only when this list names it exactly.
 *   scrub: names deleted AFTER the allowlist (billing keys), in addition to BILLING_ENV.
 *   extra: applied last and unconditionally.
 */
export function buildChildEnv({ env = process.env, allow = ALLOWED_ENV, passthrough = [], scrub = [], extra } = {}) {
  const patterns = [
    ...passthrough,
    ...String(env[ENV_PASSTHROUGH_VAR] || '').split(',').map((s) => s.trim()).filter(Boolean),
  ];
  const out = {};
  for (const name of allow) if (env[name] !== undefined) out[name] = env[name];
  if (patterns.length) {
    for (const name of Object.keys(env)) {
      if (out[name] !== undefined) continue;
      if (patterns.some((p) => matches(p, name))) out[name] = env[name];
    }
  }
  if (out.PATH !== undefined) {
    const absolute = absolutePathEntries(out.PATH);
    if (absolute.length) out.PATH = absolute.join(delimiter);
    else delete out.PATH;
  }
  for (const name of [...BILLING_ENV, ...scrub]) delete out[name];
  // Exact names only: an OMELETTE_ENV_PASSTHROUGH pattern or name never makes another vendor's credential "own".
  for (const name of VENDOR_CREDENTIALS) if (!passthrough.includes(name)) delete out[name];
  return extra ? { ...out, ...extra } : out;
}

/** Nothing stands at `dir`. A directory this process may not look at is not gone. */
const isGone = (dir) => {
  try { statSync(dir); return false; } catch (e) { return !!e && e.code === 'ENOENT'; }
};

/**
 * @param {{bin:string, args:string[], cwd?:string, env?:object, envPassthrough?:string[],
 *          extraEnv?:object, scrubEnv?:string[], inheritEnv?:boolean, hardKillMs?:number,
 *          outputCap?:number, stdinText?:string, notFoundHelp?:string, log?:(m:string)=>void,
 *          signal?:AbortSignal, killGroupOnExit?:boolean, outFd?:number}} o
 *   env is the PARENT environment to select from — never the child env itself.
 *   inheritEnv: hand the parent env over, PATH's relative entries removed (operator tools only, see header).
 *   outputCap: tail-keeping cap on stdout — the unit's `outputCap` config value.
 *   signal: when it aborts, the process GROUP is SIGKILLed exactly as the
 *     hard-kill timeout does, and the result carries `cancelled: true`.
 *   killGroupOnExit: when the child closes, SIGKILL whatever is left in its
 *     group — a process it backgrounded must not outlive the call. Off by
 *     default: only a caller whose child runs a model's commands asks for it.
 *   outFd: an open file descriptor that takes the child's stdout AND stderr, in
 *     the order written; the result's `stdout` and `stderr` are then '' and
 *     `capped` false. The caller owns the descriptor and closes it. With
 *     `outFd` there is no pipe for a straggler to hold open, so the call ends
 *     when the child exits and no longer waits for a process it left behind —
 *     pass `killGroupOnExit` when the child may leave one, or it keeps writing
 *     into the file after the call returned.
 *   settle: 'close' (the default) resolves once the child's pipes have closed — every process holding them gone — or,
 *     once the hard kill or the abort has fired, at the latest `killSettleMs` later, the pipes then destroyed and the
 *     exit log line marked PIPES-HELD (1.15.1); 'exit' (1.14.7) resolves at the latest SETTLE_PIPE_WAIT_MS after the
 *     child's own exit, its pipes then destroyed: a CLI that left a detached child holding them answers when it exits
 *     (doctor's version and login probes). A unit's calls keep 'close': a call's output is its answer, and its group
 *     is killed at the bound anyway.
 *   killSettleMs: that bound after a kill under 'close' — KILL_SETTLE_MS; a test shortens it.
 * @returns {Promise<{stdout:string, stderr:string, code:number|null, signal:string|null,
 *                    killed:boolean, capped:boolean, cancelled:boolean}>}
 *   killed: the hard kill or the abort ended the run. False when the child had already been seen to exit with code 0
 *     before the hard kill, which then met only what it had left on its pipes, it had written something, and the call
 *     was not cancelled: the answer is whole. With nothing written there is no answer to keep whole, and a unit would
 *     buy the same wait again. The exit log line says HARD-KILLED for that one too.
 *   capped: the cap dropped characters, so `stdout` starts mid-stream.
 *   cancelled: the run was killed because the REQUEST was cancelled, not because it ran long.
 */
export function runProcess({
  bin, args, cwd, env = process.env, envPassthrough = [], extraEnv, scrubEnv = [], inheritEnv = false,
  hardKillMs = 0, outputCap = OUTPUT_CAP, stdinText, notFoundHelp, log = () => {}, signal, killGroupOnExit = false, outFd,
  settle = 'close', killSettleMs = KILL_SETTLE_MS,
}) {
  return new Promise((resolve, reject) => {
    const childEnv = inheritEnv
      ? { ...inheritedEnv(env), ...(extraEnv || {}) }
      : buildChildEnv({ env, passthrough: envPassthrough, scrub: scrubEnv, extra: extraEnv });

    let child;
    let runDir;
    try {
      runDir = cwd || process.cwd();
      child = spawn(bin, args, {
        cwd: runDir,
        env: childEnv,
        detached: true,
        stdio: [stdinText != null ? 'pipe' : 'ignore', outFd ?? 'pipe', outFd ?? 'pipe'],
      });
    } catch (err) {
      reject(new Error(`${bin} spawn failed: ${(err && err.message) || err}`));
      return;
    }
    // No pid means the spawn failed (ENOENT and friends arrive as 'error' below).
    // The leader's own exit, once seen: its code and signal, and whether its
    // group still had a member then — a group empty at the exit has an id free
    // for the OS to reuse, another's a moment later. So the entry stays only
    // while the group has a member left (see LIVE).
    let leaderExit = null;
    if (child.pid) {
      LIVE.add(child);
      child.on('exit', (code, sig) => {
        leaderExit = { code, signal: sig, groupStayed: groupExists(child.pid) };
        if (!leaderExit.groupStayed) LIVE.delete(child);
      });
    }

    // THE TAIL, AS A QUEUE. Chunks go into an array with a running total, and
    // the HEAD is dropped while what remains still covers the cap — so what is
    // held is the shortest run of chunks containing the last `outputCap`
    // characters: the cap plus at most one chunk. Concatenating onto a string
    // instead cost a flatten and a full copy of the tail PER CHUNK; 50 MB of
    // 64 KiB chunks under a 4 MB cap moved about 3 GB of string through the
    // heap to keep 4 MB of it. One chunk above the cap is still held — a chunk
    // has to be held to be measured — and that transient is all that is left.
    const chunks = [];
    let total = 0;
    let dropped = false;
    // `slice(-0)` keeps the WHOLE string, so a cap of 0 has always meant "no
    // tail kept back, but say it was capped". Dropping under it would silently
    // change that for a caller nobody has audited, so the queue only drops
    // while there is a cap to drop against.
    const capping = outputCap > 0;
    let errBuf = '';
    let errCut = false;
    let capped = false;
    // With `outFd` both streams go to that file and there is no pipe to read.
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (c) => {
        chunks.push(c);
        total += c.length;
        while (capping && chunks.length > 1 && total - chunks[0].length >= outputCap) {
          total -= chunks.shift().length;
          dropped = true;
        }
      });
      child.stdout.on('error', () => {});
    }
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (c) => { errBuf += c; errCut ||= errBuf.length > STDERR_CAP; errBuf = errBuf.slice(-STDERR_CAP); });
      child.stderr.on('error', () => {});
    }
    if (stdinText != null) {
      child.stdin.on('error', () => {});
      child.stdin.end(stdinText);
    }

    let killed = false;
    // The child had been seen to exit with code 0 when the hard kill fired: it ended by itself (see `killed` above).
    let endedCleanly = false;
    let cancelled = false;
    let settled = false;
    // A process GROUP, not a process: `detached: true` above made this child a
    // group leader precisely so one signal reaches the tree it spawned.
    let groupKilled = false;
    const killGroup = () => {
      groupKilled = true;
      LIVE.delete(child);
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
    };
    // A group is signalled once: SIGKILL reaches every member, so a second signal could only reach a reused id; the
    // entry leaves LIVE with the signal. After the leader's exit the group is signalled only when it had a member at
    // the exit and still has one: an empty one's id was free from then on. The rule settle 'exit' kept first; since
    // 1.15.1 the hard kill and the abort too.
    const mayKillGroup = () => !groupKilled && (!leaderExit || (leaderExit.groupStayed && groupExists(child.pid)));
    const destroyPipes = () => {
      if (child.stdin) child.stdin.destroy();
      if (child.stdout) child.stdout.destroy();
      if (child.stderr) child.stderr.destroy();
    };
    // AFTER A KILL, THE PIPES GET killSettleMs (1.15.1). Under settle 'close' the
    // call waits for its pipes, and a process no kill reaches — one the CLI put
    // in a group of its own — can hold them for ever. So once the hard kill or
    // the abort has fired, `close` has killSettleMs to come; then the pipes are
    // destroyed and the call settles with what was read, the leader's own code
    // and signal when its exit was seen, else none and SIGKILL. Every call is
    // thereby bounded by hardKillMs + killSettleMs.
    let pipeBound = null;
    let pipesHeld = false;
    const hardKill = () => {
      if (!killed) endedCleanly = !!leaderExit && leaderExit.code === 0;
      killed = true;
      if (mayKillGroup()) killGroup();
      if (settle === 'exit' || pipeBound) return;
      pipeBound = setTimeout(() => {
        pipesHeld = true;
        destroyPipes();
        done(leaderExit ? leaderExit.code : null, leaderExit ? leaderExit.signal : 'SIGKILL');
      }, killSettleMs);
      if (pipeBound.unref) pipeBound.unref();
    };
    const timer = hardKillMs > 0
      ? setTimeout(hardKill, hardKillMs)
      : null;
    if (timer && timer.unref) timer.unref();
    // Cancellation is the same hard kill under another name: a request the
    // client abandoned must not leave a vendor CLI running on the operator's
    // subscription. (Only `cancel: kill` passes a signal down here — see
    // core/unit.mjs; `cancel: finish` deliberately lets the run end.)
    const onAbort = () => { cancelled = true; hardKill(); };
    let detachAbort = () => {};
    if (signal) {
      if (signal.aborted) onAbort();
      else {
        signal.addEventListener('abort', onAbort, { once: true });
        // One request can own many spawns (a deep-research pipeline): a listener
        // left behind per spawn would pile up on the same signal.
        detachAbort = () => { try { signal.removeEventListener('abort', onAbort); } catch { /* not a real signal */ } };
      }
    }

    child.on('error', (e) => {
      if (timer) clearTimeout(timer);
      if (pipeBound) clearTimeout(pipeBound);
      detachAbort();
      LIVE.delete(child);
      if (settled) return;
      settled = true;
      if (e && e.code === 'ENOENT') {
        // The OS answers ENOENT for a missing cwd as for a missing binary. `cwdGone`: no retry finds it (boundedRetry).
        if (isGone(runDir)) {
          reject(Object.assign(new Error(`the directory this run starts in is gone: ${runDir}`), { cwdGone: true }));
          return;
        }
        reject(new Error(notFoundHelp || `${bin} not found in PATH`));
        return;
      }
      reject(new Error(`${bin} process error: ${(e && e.message) || e}`));
    });
    // Settled once: on `close` — or, under settle 'exit', at the latest SETTLE_PIPE_WAIT_MS after the child's own
    // `exit`, or under 'close' killSettleMs after a kill, its pipes destroyed first: what a detached grandchild still
    // holds is no longer this call's to wait for.
    let pipeWait = null;
    const done = (code, sig) => {
      if (timer) clearTimeout(timer);
      if (pipeWait) clearTimeout(pipeWait);
      if (pipeBound) clearTimeout(pipeBound);
      detachAbort();
      LIVE.delete(child);
      // The signal reaches what stayed in the leader's group, under the same rule as every kill after its exit
      // (mayKillGroup): a group empty at the exit gets none — at the pipe bound that exit can be hardKillMs old.
      // Once: a `close` that arrives after the settle would signal a group id the system may have handed on.
      if (killGroupOnExit && !settled && mayKillGroup()) killGroup();
      if (settled) return;
      settled = true;
      // `capped` counts characters DROPPED, not slices attempted: output that
      // lands exactly on the cap keeps every character and is not capped.
      capped = dropped || total > outputCap;
      // Joined ONCE, here. The leading excess sits entirely inside the head
      // chunk — the queue kept nothing more than that — so it comes off there
      // and the join produces exactly the tail, with no second copy of it.
      if (capping && total > outputCap) chunks[0] = chunks[0].slice(total - outputCap);
      const out = chunks.join('');
      log(`exit ${bin} · code=${code} · signal=${sig || '-'}${killed ? ' · HARD-KILLED' : ''}${cancelled ? ' · CANCELLED' : ''}${pipesHeld ? ' · PIPES-HELD' : ''}${capped ? ` · OUTPUT-CAPPED at ${outputCap}` : ''}`);
      resolve({ stdout: out, stderr: errCut ? wholeLines(errBuf) : errBuf, code, signal: sig, killed: killed && (cancelled || !endedCleanly || !out.trim()), capped, cancelled });
    };
    if (settle === 'exit') {
      child.on('exit', (code, sig) => {
        if (settled) return;
        pipeWait = setTimeout(() => {
          // What is still in the CLI's group a second after it exited is killed here, as the `close` path's bound
          // would. A child the CLI detached into a group of its own is not reached: it keeps running. The signal goes
          // only to a group that had a member at the exit (an empty one's id was free from then on) and still has one.
          if (mayKillGroup()) killGroup();
          destroyPipes();
          done(code, sig);
        }, SETTLE_PIPE_WAIT_MS);
      });
    }
    child.on('close', done);
  });
}
