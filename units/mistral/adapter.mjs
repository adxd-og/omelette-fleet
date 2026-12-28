/**
 * omelette-fleet :: units/mistral/adapter.mjs
 * Mistral's Vibe CLI as a fleet unit — `mistral_security_review`,
 * `mistral_security_repro` and `mistral_models`. Every call is one headless
 * `vibe` run on the operator's plan, signed in through the browser (the login
 * lives in the Keychain).
 *
 * READ-ONLY POSTURE (review) — policy, not a kernel, the same class as
 * Gemini's: `--enabled-tools read_file` and nothing else (no shell, no web, no
 * write tool), and the home's `outside_workdir = "deny"`, held by
 * `--approval-policy ask` — on Vibe 3.2.1 `--agent auto-approve` overrode the
 * deny, and the review home's `enable_auto_approve = false` forbids that mode.
 * Under `ask` a write needs an approval a headless run cannot give, so «no
 * write» does not rest on `--enabled-tools` alone; `read_file` is
 * always-allowed by its own default.
 * The model reads what the operator can read under `--workdir`; the answer is
 * the only way out. Never passed: `-p` (the brief goes through
 * `--prompt-file`, a file this unit owns, 0600, `wx` — no argv limit, nothing
 * of it in `ps`), any `--dangerously-*` flag, any flag Vibe documents as
 * bypassing its policy. `--trust` trusts the workdir for this one invocation,
 * which a headless run in an untrusted folder requires.
 *
 * REPRO POSTURE — a kernel under every shell command, behind its own gate
 * (`OMELETTE_ALLOW_REPRO`, never `OMELETTE_ALLOW_WRITE`): a HEAD-only clone
 * under `<OS temp>/omelette-mistral-repro/`, Vibe given bash only there, every
 * bash command run by the repro home's wrapper under Seatbelt (repro.sb), the
 * clone's diff appended by the adapter under its own heading, nothing applied.
 * A run that changed the clone and ended with no final text, or on a backend
 * failure, returns that diff as a partial answer whose first line says how the
 * run ended; with the clone unchanged it is the error it would be for review.
 * No read_file or grep: they run in Vibe's own process, outside the kernel, and
 * read_file follows a symlink out of the workdir despite `outside_workdir =
 * "deny"` (probe 2026-11-06) — one a bash command may plant in the clone.
 * Never retried. The clone, the gate and the diff: units/mistral/repro.mjs.
 * After its removal, the owner record of a run that still stands says the call ended, kept or not
 * (core/runs.mjs's endRun); core/runs.mjs's sweepRuns over the runs root — the
 * `run-*` a dead server left, and every `review-*` spool older than a day — is
 * started, never awaited, at the repro tool's first call in the server's life
 * (past the gate and the platform) and after every call of it ends; the review
 * tool starts the same pass at its own first call and after each, the repro
 * gate open or not (without sandbox-exec a pass removes the spools alone).
 *
 * HOMES — `VIBE_HOME` is `<fleet home>/vibe/review/`, rendered by
 * units/mistral/home.mjs before every spawn (the policy block, the catalog as
 * Vibe `models`, session logging off, `[tools.bash] shell` = that home's
 * shell.sh); the operator's `~/.vibe` is never read or written. THE HOME KEEPS
 * NO SESSION: with Vibe's session log on, one run left its whole session — the
 * caller's prompt and every file the model read — under
 * `<home>/logs/session/unified/` (2026-11-06, Vibe 3.1.0), a second copy of
 * the reviewed code outliving the call. `[session_logging] enabled = false`
 * stops it. Vibe rotates its own vibe.log; capVibeLogs trims sessions, for a
 * home whose logging switch did not hold. `HOME`, `VIBE_HOME`, `TMPDIR` and
 * `OMELETTE_FLEET_HOME` reach the child through `extraEnv`, each
 * `realpathSync`'d: Seatbelt (the repro wrapper) matches resolved paths, and
 * `/var/folders/…` is not `/private/var/folders/…`.
 *
 * LOGIN-ENV PROBE — at start Vibe runs `<shell> -lc '…mistralai-vibe-login-env…;
 * exec env -0'` and adopts that output as the environment of every later tool
 * command. A login shell would source the operator's .zprofile / .zshrc and
 * re-admit every key the allowlist and the billing scrub just removed, so the
 * home's shell.sh answers the probe with its own environment and never starts
 * one (home.mjs). Review hands Vibe no `bash` tool at all; its wrapper refuses
 * any command that reaches it.
 *
 * FALLBACK REFUSAL — a home without the plan's catalog makes Vibe run
 * `mistral-medium-3.5` (priced) in place of the requested alias with one notice
 * line (spec, probe 5). After the run the adapter checks `export.json`
 * `config.active_model` — probe 5's fallback left it `""`, which is refused —
 * and withholds the answer when it is not the home's alias of the requested id
 * (vibeAlias, home.mjs; the plain id would be Vibe's own entry); it then checks
 * that the run carried the unit's policy (`outside_workdir`, MCP, connectors,
 * `tools.bash.shell` = the home's wrapper, and for review `enable_auto_approve`
 * = false), the proof that `VIBE_HOME` was honoured, and the tool list the
 * argv passed (`enabled_tools` = the profile's list, refused with its own
 * text). A project `.vibe/` in the reviewed tree would override that
 * policy before the run (Vibe ranks a project config over its home), so review
 * refuses such a `cwd` before any spawn; repro drops it from its clone. Both
 * refusals are deterministic: no retry. A session record (`<output dir>/session/meta.json`, whose
 * `config.model_name` is the vendor name Vibe sent) is a second source when
 * present — on Vibe 3.1.0 the journal's assistant entries carry no model — but
 * the homes turn session logging off, which also keeps `session/` out of the
 * output dir: in the unit's own runs the check rests on export.json alone.
 *
 * OUTPUT — `--output text`: stdout is the final assistant message, the answer.
 * `--output-dir` (the call's spool tmp) receives `export.json` — outcome,
 * stop reason, usage, `cost_usd`, steps, the effective config — and, with
 * session logging off in the home, nothing else: no `session/`, so neither
 * the spool tmp nor the home keeps the prompt or what the model read beyond
 * the call. `export.json` is the record of the run: missing or unparsable, the
 * call fails naming the file and what is wrong with it, never the spool, which
 * is gone by then; otherwise it is kept, byte for byte, under
 * `<fleet home>/results/mistral/exports/` (the newest `resultsKeep`), and the
 * answer's footer names it and the model id that ran. The spool tmp is removed
 * after the call. A hard kill (the run outlived its own `--time-limit`) is
 * never re-run.
 * `--time-limit` sits 15 s inside `timeoutS`, so Vibe stops itself (exit 3,
 * `outcome: deadline`) and still writes its answer and export before the
 * fleet's hard kill: a partial answer marked `deadline`, never re-run. Exit 3
 * on `--max-price` / `--max-turns` is not a deadline: it is marked `exited`.
 *
 * BILLING — `MISTRAL_API_KEY` is deleted from the child env (riskEnv, and
 * core/spawn.mjs's BILLING_ENV for every unit): the unit runs on the plan
 * through the Keychain login, never on a per-token key, and
 * OMELETTE_ENV_PASSTHROUGH cannot re-admit it; a priced row's runs draw on the
 * plan's monthly Vibe allowance. `cost_usd` is Vibe's estimate at the prices
 * the home renders (cached input at its own rate where the row has one,
 * models.js), printed as `est.`; the console's Usage page is the bill.
 * `--max-price` (config `maxPrice` for review, `reproMaxPrice` for repro, both
 * $10 by default) is Vibe's stop for a runaway run on a priced row, not a
 * bill: Vibe starts no further completion once its estimate reaches it.
 *
 * AUTH — a signed-out run prints nothing on stdout and a login hint on stderr;
 * the runtime turns that into the operator action below (never a retry). A run
 * Vibe did not start for a missing MISTRAL_API_KEY gets the same action.
 */
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { KEY_SCHEMA } from '../../core/config.mjs';
import { defineUnit } from '../../core/unit.mjs';
import { releaseWorkDir, takeWorkDir } from '../../core/spawn.mjs';
import { makeCatalog } from '../../core/catalog.mjs';
import { checkCwd } from '../../core/cwd.mjs';
import { partialMark, withPartial } from '../../core/partial.mjs';
import { readRegularFile } from '../../core/status.mjs';
import { INVISIBLE_CHARS } from '../../core/log.mjs';
import { endRun, sweepRuns } from '../../core/runs.mjs';
import { ensureHome, resolveAlias, vibeAlias } from './home.mjs';
import { EFFORTS, GUIDE, MISTRAL_MODELS } from './models.js';
import {
  REPRO_RUNS, appendPatch, assertNodeReach, assertRun, clearRun, cloneDiff, fixModes, neutraliseModelText, nodeEnv, outsideLinks, pathEnv, prepareClone, printedPath, profileCheck, profileRefusal, readEnv, regexLiteral, removeRun, reproAllowed, reproSupported, runsRoot, takenOutLine,
} from './repro.mjs';

export const catalog = makeCatalog({
  models: MISTRAL_MODELS,
  efforts: EFFORTS,
  guide: GUIDE,
  title: 'MISTRAL MODEL CATALOG',
  vendorDefaultNote: 'omit `model` for the fleet default, mistral-large-4-0-3 — the unit runs Vibe under its own home, never ~/.vibe; `effort` moves within the model\'s family',
});

/**
 * The only tool a review run hands Vibe: on 3.2 it reads a file and lists a directory; there is no search tool outside
 * bash. buildArgs and the export's echo (`config.enabled_tools`, extractResult) both read it.
 */
export const REVIEW_TOOLS = Object.freeze(['read_file']);
/**
 * The only tool a repro run hands Vibe: its read_file runs in Vibe's own process, outside the sandbox, and follows
 * links out of the clone. The export's echo is checked against it too.
 */
export const REPRO_TOOLS = Object.freeze(['bash']);

export const REVIEW_PREFIX =
  'You are a read-only security reviewer. You have one tool, read_file, inside the directory you are pointed at: ' +
  'on a file it returns the file, on a directory it lists it — start from the directory itself. There is no search ' +
  'tool, no shell, no web and no write tool; other tools you may see listed are refused when called. ' +
  'Do NOT try to modify files, run commands, deploy, or ' +
  'publish. For each finding say what an attacker gains, in four parts — location · scenario · consequence · how ' +
  'to confirm — with the location as a path:line pointer relative to the working directory. Answer in plain text, ' +
  'findings only, no praise, and end with a `total: <n> findings` line.\n\n';

export const REPRO_PREFIX =
  'You are a security reviewer who reproduces. The directory you are in is a disposable clone of the repository\'s ' +
  'HEAD; nothing you change here reaches the real tree. Confirm each finding by running it. You have bash only: ' +
  'read with cat and grep; every command runs under a kernel sandbox that refuses the network, writes outside this ' +
  'clone and its temp dir, and reads of the operator\'s home and of the work tree this clone was taken from. ' +
  'Propose a fix by editing the files in place, but at the top of the clone .gemini, .agents, .agent, _agents, _agent, ' +
  '.antigravity and .vibe cannot be written: describe a fix there instead of making it — the adapter appends the diff of ' +
  'the clone to your answer, so do not paste a patch yourself. Never git commit, never push, never reach the ' +
  'network (it is refused anyway). For each finding say what an attacker gains, in four parts — location · ' +
  'scenario · consequence · how to confirm (the command you ran and what it printed) — with the location as a ' +
  'path:line pointer relative to the working directory. Answer in plain text, findings only, no praise, and end ' +
  'with a `total: <n> findings` line.\n\n';

const REPRO_CLOSED = 'Error: mistral_security_repro is closed — set OMELETTE_ALLOW_REPRO=1 on the unit\'s registration to let the model execute code in a disposable clone (OMELETTE_ALLOW_WRITE does not open it)';

const AUTH_RE = /not logged in|sign in|login required|\b401\b/i;
const AUTH_HELP = 'run `vibe` once in a terminal and sign in through the browser; the login lives in the Keychain';

/** `value` is an array holding exactly the members of `list`, as many as it has. */
const sameList = (value, list) => Array.isArray(value) && value.length === list.length && list.every((t) => value.includes(t));

/**
 * The `vibe` argv (spec §1), one `--enabled-tools` per tool in `tools` order;
 * `model` is the unit's id and `--model` carries its Vibe alias (vibeAlias,
 * home.mjs). The review profile must be handed exactly REVIEW_TOOLS — an
 * extra or repeated tool is refused by name, no list or an empty one too (it
 * would enable nothing and leave Vibe its defaults) — and runs under
 * `--approval-policy ask`, which holds the home's outside-workdir deny and
 * leaves a write needing an approval no headless run can give; repro keeps
 * `--agent auto-approve` — its boundary is the kernel profile under every bash
 * command.
 */
export function buildArgs({ profile, workdir, model, tools, maxTurns, maxPrice, timeLimitS, outDir, promptFile }) {
  if (profile !== 'review' && profile !== 'repro') throw new Error(`mistral: unknown profile "${profile}" (review | repro)`);
  if (profile === 'review') {
    const list = Array.isArray(tools) ? tools : [];
    const extra = list.filter((t, i) => !REVIEW_TOOLS.includes(t) || list.indexOf(t) !== i);
    if (extra.length) throw new Error(`mistral: the review profile runs ${REVIEW_TOOLS.join(' and ')} only — refusing ${extra.join(', ')}`);
    if (!sameList(list, REVIEW_TOOLS)) throw new Error(`mistral: the review profile runs ${REVIEW_TOOLS.join(' and ')} only — got no tool list`);
  }
  const approval = profile === 'review' ? ['--approval-policy', 'ask'] : ['--agent', 'auto-approve'];
  return [
    '--workdir', workdir, '--trust', ...approval,
    ...tools.flatMap((t) => ['--enabled-tools', t]),
    '--model', vibeAlias(model),
    '--max-turns', String(maxTurns), '--max-price', String(maxPrice), '--time-limit', String(timeLimitS),
    '--output', 'text', '--output-dir', outDir, '--prompt-file', promptFile,
  ];
}

/**
 * `<outDir>/export.json`, parsed. Never follows a link at the leaf, and a
 * parse failure says only that — a JSON error quotes the bytes it choked on.
 * The reason names the file, never `outDir`: the call removes it.
 * @returns {{ok:true, export:object, raw:string}|{ok:false, reason:string}}
 */
export function readExport(outDir) {
  const path = join(outDir, 'export.json');
  let raw;
  try {
    raw = readRegularFile(path);
  } catch (e) {
    return { ok: false, reason: e && e.code === 'ENOENT' ? 'Vibe wrote no export.json' : `export.json could not be read (${(e && e.code) || 'unknown error'})` };
  }
  if (raw === null) return { ok: false, reason: 'export.json is not a regular file' };
  let exp;
  try { exp = JSON.parse(raw); } catch { return { ok: false, reason: 'export.json is not valid JSON' }; }
  if (!exp || typeof exp !== 'object' || Array.isArray(exp)) return { ok: false, reason: 'export.json is not a JSON object' };
  return { ok: true, export: exp, raw };
}

/**
 * The model the session record names: `<outDir>/session/meta.json` (Vibe's
 * `journal_dir`) when its `session_id` is `sessionId` — `config.model_name`,
 * else `config.active_model`. Null when there is no such record.
 * @returns {{model:string}|null}
 */
export function readJournal({ outDir, sessionId }) {
  let meta;
  try {
    const text = readRegularFile(join(outDir, 'session', 'meta.json'));
    if (text === null) return null;
    meta = JSON.parse(text);
  } catch {
    return null;
  }
  if (!meta || typeof meta !== 'object' || !sessionId || meta.session_id !== sessionId) return null;
  const config = (meta.config && typeof meta.config === 'object') ? meta.config : {};
  const model = [config.model_name, config.active_model].find((v) => typeof v === 'string' && v);
  return model ? { model } : null;
}

/** A directory of ours on the way to the exports: created 0700 when absent, refused when it is a symlink or not a directory. */
function exportDir(d) {
  try { mkdirSync(d, { mode: 0o700 }); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
  const st = lstatSync(d);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`mistral: ${d} is ${st.isSymbolicLink() ? 'a symlink' : 'not a directory'} — the export is not kept`);
  }
}

const EXPORT_NAME_RE = /^(\d{8}T\d{6}Z)-(\d+)-(\d+)\.export\.json$/;
let exportSeq = 0;

/**
 * Keep a run's raw `export.json` at
 * `<home>/results/mistral/exports/<ISO basic time>-<pid>-<seq>.export.json`
 * (`wx`, 0600; every directory on the way lstatted, as core/results.mjs does),
 * then unlink the oldest beyond `keep`. Throws, naming the path, on a link.
 * @returns {string} the kept file's path
 */
export function writeExport({ home, exportJson, keep = 50 }) {
  const dirs = [join(home, 'results'), join(home, 'results', 'mistral'), join(home, 'results', 'mistral', 'exports')];
  for (const d of dirs) exportDir(d);
  const dir = dirs[2];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const path = join(dir, `${stamp}-${process.pid}-${++exportSeq}.export.json`);
  const fd = openSync(path, 'wx', 0o600);
  try { writeFileSync(fd, exportJson); } finally { closeSync(fd); }
  const rows = [];
  for (const name of readdirSync(dir)) {
    const m = EXPORT_NAME_RE.exec(name);
    if (!m) continue;
    try { if (!lstatSync(join(dir, name)).isFile()) continue; } catch { continue; }
    rows.push({ name, stamp: m[1], pid: Number(m[2]), seq: Number(m[3]) });
  }
  // Newest first: the time, then the pid and the per-process sequence.
  rows.sort((a, b) => (a.stamp === b.stamp ? (b.pid - a.pid) || (b.seq - a.seq) : (a.stamp < b.stamp ? 1 : -1)));
  for (const r of rows.slice(Math.max(1, keep))) {
    try { unlinkSync(join(dir, r.name)); } catch { /* another server got there first */ }
  }
  return path;
}

/** What Vibe's text must not carry into a message, the footer or a log line: every character core/log.mjs calls invisible. */
const UNSAFE_TEXT = new RegExp(INVISIBLE_CHARS.source, 'gu');
/** The most of Vibe's text one value prints. */
const VIBE_TEXT_MAX = 200;
const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code) => code >= 0xdc00 && code <= 0xdfff;

/**
 * A value taken from Vibe — the export, the session record, its stderr — as text for a refusal, the footer or a log
 * line (spec amendment 2): a string as it is, anything else as its JSON, never through its own `toString` (JSON can
 * carry `{"toString":"x"}`, on which `String()` throws), and `non-text value` when it has none (absent, a cycle); the
 * unsafe characters become spaces, and the result is cut to VIBE_TEXT_MAX characters — its head, or with `tail` its
 * end — never between the halves of a surrogate pair. The model's answer is not this function's:
 * neutraliseModelText (repro.mjs) has it.
 */
function vibeText(value, { tail = false } = {}) {
  if (value === undefined) return 'absent';
  let text = value;
  if (typeof text !== 'string') {
    try { text = JSON.stringify(value); } catch { text = undefined; }
    if (typeof text !== 'string') text = 'non-text value';
  }
  text = text.replace(UNSAFE_TEXT, ' ');
  if (text.length <= VIBE_TEXT_MAX) return text;
  if (tail) {
    text = text.slice(-VIBE_TEXT_MAX);
    return isLowSurrogate(text.charCodeAt(0)) ? text.slice(1) : text;
  }
  text = text.slice(0, VIBE_TEXT_MAX);
  return isHighSurrogate(text.charCodeAt(text.length - 1)) ? text.slice(0, -1) : text;
}

/** A count from the export (`steps`, the cost, the tokens): a finite number as it is, anything else through vibeText. */
const vibeCount = (value) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : vibeText(value));

/** How a run ended, as `exit=` prints it: its code, or the signal it died on, which leaves it none. */
const exitOf = (res) => (res.code === null && res.signal ? `signal ${res.signal}` : String(res.code));

/** How the backend-failure refusal opens: isDeterministic knows it by this before it reads its never-re-run list. */
const BACKEND_FAILED = "mistral: Vibe's backend failed";

/** An export `warnings` entry whose message is a string opening `opening` and whose source is a non-empty string. */
const warningOf = (w, opening) => !!w && typeof w === 'object' && typeof w.message === 'string'
  && w.message.startsWith(opening) && typeof w.source === 'string' && w.source !== '';

/** A denied tool call (Vibe 3.2's export `warnings`): the policy working — counted into the footer, never refused. */
const isDeniedCall = (w) => warningOf(w, 'Tool call denied:');

/** An absolute path, as the export's `source` and the wrapper spell one: a string opening `/`. */
const isPath = (v) => typeof v === 'string' && v.startsWith('/');

/**
 * The unit's own Vibe home — the directory of the home's wrapper — normalised lexically (`.` and `..` resolved, no
 * filesystem call), or null when the caller passed no absolute wrapper: then no path lies outside it.
 */
const homeOf = (wrapper) => (isPath(wrapper) ? resolve(dirname(wrapper)) : null);

/** `path` (absolute) is `home` or lies below it, both normalised lexically: `<home>-x/f` is not below `<home>`. */
function underHome(path, home) {
  const rel = relative(home, path);
  return rel === '' || !(rel === '..' || rel.startsWith(`..${sep}`));
}

/**
 * A warning about a file that is not the unit's (spec amendment 3): not a denied tool call, a string message, and a
 * source that is an absolute path outside the unit's own Vibe home, whatever the message says — on 3.2.1 «Failed to
 * load: …» for a `SKILL.md` Vibe cannot parse, «Model invocation disabled: …» for a skill's `agents/openai.yaml`
 * it cannot, under the reviewed tree's `.agents/skills/` or the operator's `~/.agents/skills`. Not one of the unit's
 * settings — those reach Vibe through its argv and its home: counted into the footer, never refused, or one file in a
 * tree could turn the review off. A source under the home (its config, its wrapper) is not this kind.
 */
const isFileWarning = (w, homes) => homes.length > 0 && !!w && typeof w === 'object' && !isDeniedCall(w)
  && typeof w.message === 'string' && isPath(w.source) && !homes.some((home) => underHome(w.source, home));

/**
 * The first entry of an export's `warnings` that is neither a denied tool
 * call nor a warning about a file outside `home` — the whole value when
 * `warnings` is present and not an array — or null when there is none (an
 * absent `warnings` is no warning).
 * @returns {{entry:unknown}|null}
 */
function unknownWarning(warnings, homes) {
  if (warnings === undefined) return null;
  if (!Array.isArray(warnings)) return { entry: warnings };
  const i = warnings.findIndex((w) => !isDeniedCall(w) && !isFileWarning(w, homes));
  return i === -1 ? null : { entry: warnings[i] };
}

/**
 * Turn a finished run and its export into `{ text, usage, partial?, footer }`,
 * or throw a refusal: a run Vibe did not start (no `config`, Vibe's own line
 * in `error.message`: a usage error such as an unknown model), the fallback
 * (export or session record names another model), the policy echo (the run
 * did not carry the home's policy, the home's wrapper as the bash shell and
 * the profile's tool list as `enabled_tools` included, and for review the home's
 * `enable_auto_approve = false`), a warning the unit does not know (an export
 * warning that is neither a denied tool call nor about a file outside the
 * unit's home, the directory of `wrapper`: a setting the unit passed may have
 * been ignored), a backend failure
 * (`outcome: infrastructure_failure` or `error.code: backend_error`, the one
 * refusal review retries), then an empty answer. Those last two passed every
 * check, so their error carries `unfinished`: the same result for what the run
 * did leave (its text, if any, the footer, at least one marker) and `ended`,
 * the line saying how it ended — reproOnce returns it when the clone changed.
 * Denied tool calls and
 * warnings about files outside the home are counted into the footer
 * (`denied=<n>`, `file-warnings=<n>`). `text` is
 * the answer, the footer after a blank line, then any marker
 * (core/partial.mjs). Pure; exported for tests and the repro profile.
 * @param {{stdout:string, code:number|null, killed:boolean, capped?:boolean, cancelled?:boolean}} res
 * @param {object} exp the parsed export.json
 * @param {{requested:string, profile?:'review'|'repro', timeoutS:number, wrapper:string,
 *          journal?:{model:string}|null, exportPath?:string, outputCap?:number}} o
 */
export function extractResult(res, exp, { requested, profile = 'review', timeoutS, wrapper = '', realHome = '', ownDirs = [], journal = null, exportPath = '', outputCap } = {}) {
  const hasConfig = !!exp.config && typeof exp.config === 'object';
  const config = hasConfig ? exp.config : {};
  const error = exp.error && typeof exp.error === 'object' ? exp.error : {};
  // Vibe refused to start (a usage error — an unknown model, an unavailable approval policy): no config, its own line.
  if (!hasConfig && typeof error.message === 'string' && error.message) {
    // The key is scrubbed by design, so a run that misses it is a sign-in problem: say what to do about that.
    const help = error.message.includes('Missing MISTRAL_API_KEY') ? ` — ${AUTH_HELP}` : '';
    throw new Error(`mistral: Vibe did not start the run (${vibeText(error.message)}) — outcome=${vibeText(exp.outcome)}${help}`);
  }
  const vendorName = (catalog.find(requested) || {}).vendorName;
  // The home's own entry: the requested id behind the prefix. The plain id would be Vibe's own entry of that name.
  const alias = vibeAlias(requested);
  const active = config.active_model;
  // The session record names the alias (`active_model`) or the vendor name Vibe sent (`model_name`).
  const journalOff = !!journal && journal.model !== alias && journal.model !== vendorName;
  if (active !== alias || journalOff) {
    // The model the refusal names: the export's when it names one other than the alias; else the session record's —
    // probe 5's export named no model at all, and the session record then says which one ran.
    const named = typeof active === 'string' && active && active !== alias ? { model: active }
      : journalOff ? { model: journal.model } : null;
    // The plain id, from either source: Vibe resolved its own entry of that name, not the home's alias (amendment E's
    // collision; amendment 3 for the session record).
    if (named && named.model === requested) {
      throw new Error(`mistral: Vibe ran its own model entry ${requested} instead of the home's alias for it — the home's models list is stale or the alias is unknown; the answer is withheld`);
    }
    const ran = named ? vibeText(named.model) : 'a model export.json does not name';
    throw new Error(`mistral: Vibe ran ${ran} instead of the requested ${requested} — the home's models list is stale or the alias is unknown; the answer is withheld`);
  }
  const shell = config.tools && config.tools.bash ? config.tools.bash.shell : undefined;
  const policy = [
    ['outside_workdir', config.outside_workdir, 'deny'],
    ['enable_mcp', config.enable_mcp, false],
    ['enable_connectors', config.enable_connectors, false],
    ['tools.bash.shell', shell, wrapper],
    // The tool list Vibe ran with, as it echoes it: the profile's list exactly, no more, no fewer.
    ['enabled_tools', config.enabled_tools, profile === 'repro' ? REPRO_TOOLS : REVIEW_TOOLS],
  ];
  // The review home forbids auto-approve, the mode that overrode the outside-workdir deny on Vibe 3.2.1; the repro
  // home cannot carry the key (its `--agent auto-approve` would be a usage error).
  if (profile === 'review') policy.push(['enable_auto_approve', config.enable_auto_approve, false]);
  for (const [key, value, want] of policy) {
    if (Array.isArray(want) ? !sameList(value, want) : value !== want) {
      // The tool list reaches Vibe through the argv, not the home: its echo does not say the home was ignored.
      if (key === 'enabled_tools') {
        throw new Error(`mistral: the run did not carry the unit's tool list (enabled_tools=${vibeText(value)}) — Vibe ran with other tools than the unit passed; the installed Vibe may be newer than this unit knows`);
      }
      throw new Error(`mistral: the run did not carry the unit's policy (${key}=${vibeText(value)}) — VIBE_HOME was not honoured`);
    }
  }
  // After the start check, which refuses a usage error's export (`config: null`) first: that message stays its own.
  // The home as the wrapper spells it and, when the caller resolved it, as the file system does: Vibe is handed the
  // resolved VIBE_HOME and names its own files by that spelling.
  // …and the run's own directory (the prompt file, the output dir, TMPDIR): the unit passed those too.
  const homes = [homeOf(wrapper), isPath(realHome) ? resolve(realHome) : null, ...ownDirs.filter(isPath).map((d) => resolve(d))].filter(Boolean);
  const unknown = unknownWarning(exp.warnings, homes);
  if (unknown) {
    const { entry } = unknown;
    const what = entry && typeof entry === 'object' && typeof entry.message === 'string' ? vibeText(entry.message) : 'a warning with no message';
    throw new Error(`mistral: Vibe reported a warning this unit does not know (${what}) — the answer is withheld; a setting the unit passed may have been ignored, and the installed Vibe may be newer than this unit knows`);
  }
  const warnings = Array.isArray(exp.warnings) ? exp.warnings : [];
  const denied = warnings.filter(isDeniedCall).length;
  const fileWarnings = warnings.filter((w) => isFileWarning(w, homes)).length;

  const answer = String(res.stdout || '').trim();
  const cost = exp.cost_usd; // Number(null) is 0: a missing estimate must not print as $0.00
  // The unit id that ran, after an effort's move.
  const footer = `_(vibe: model=${requested} · outcome=${vibeText(exp.outcome)} · steps=${vibeCount(exp.steps)} · est. $${Number.isFinite(cost) ? cost.toFixed(2) : '?'}${denied ? ` · denied=${denied}` : ''}${fileWarnings ? ` · file-warnings=${fileWarnings}` : ''} · export=${exportPath || '(not kept)'})_`;
  const u = exp.usage && typeof exp.usage === 'object' ? exp.usage : null;
  const usage = u ? { input: u.input_tokens ?? null, output: u.output_tokens ?? null, cachedInput: u.cached_input_tokens ?? null, reasoning: null } : null;
  let r = { text: answer ? `${answer}\n\n${footer}` : footer, usage, footer };
  // Repro's limits come from reproTimeoutS: its markers say which key to raise.
  const key = profile === 'repro' ? { key: 'reproTimeoutS' } : {};
  if (res.cancelled) r = withPartial(r, partialMark('mistral', 'cancelled'));
  else if (res.killed) r = withPartial(r, partialMark('mistral', 'killed', { after: timeoutS ?? '?', ...key }));
  else if (exp.outcome === 'deadline') {
    r = withPartial(r, partialMark('mistral', 'deadline', { limit: timeoutS - 15, ...key }));
  } else if (res.code !== 0) r = withPartial(r, partialMark('mistral', 'exited', res));
  if (res.capped) r = withPartial(r, partialMark('mistral', 'capped', { outputCap }));

  const refusal = (message, how, status) => {
    const kept = r.partial ? r : withPartial(r, partialMark('mistral', 'status', { status }));
    const ended = `_(vibe: the run ended ${how} — outcome=${vibeText(exp.outcome)}, exit=${exitOf(res)}; what it changed in the clone is below)_`;
    return Object.assign(new Error(message), { unfinished: { ...kept, ended } });
  };
  // Vibe's backend, not the run, failed: review runs it once more (isDeterministic knows it by BACKEND_FAILED, before
  // its list); repro never does.
  if (exp.outcome === 'infrastructure_failure' || error.code === 'backend_error') {
    const why = vibeText(error.message || exp.outcome);
    throw refusal(`${BACKEND_FAILED} (${why}) — ${profile === 'repro' ? 'not retried: a repro run is never re-run' : 'retried'}`, `on a backend failure (${why})`, 'backend failure');
  }
  if (!answer) throw refusal(`mistral: produced no answer (outcome=${vibeText(exp.outcome)}, exit=${exitOf(res)})`, 'with no final text', 'no final text');
  return r;
}

/**
 * A finished spawn → the answer: the export read (missing or unparsable is an
 * error naming the file), kept (a refused keep is one log line), the
 * session record read (absent is one log line), then extractResult.
 */
function answerFrom(ctx, res, { outDir, requested, profile, timeoutS, wrapper }) {
  const got = readExport(outDir);
  if (!got.ok) {
    if (res.cancelled) throw new Error('mistral cancelled by the client');
    const how = res.killed ? `hard-killed after ${timeoutS}s` : res.code === null && res.signal ? `ended by ${res.signal}` : `exit ${res.code}`;
    // The last of what Vibe wrote, made safe: its own text, not the unit's.
    const tail = vibeText(String(res.stderr || '').trim(), { tail: true });
    throw new Error(`mistral: ${got.reason} (${how}) — the run left no record, so no answer is returned${tail ? `; stderr: ${tail}` : ''}`);
  }
  const exp = got.export;
  let exportPath = '';
  try { exportPath = writeExport({ home: ctx.home, exportJson: got.raw, keep: ctx.cfg.resultsKeep }); }
  catch (e) { ctx.log(`export.json not kept: ${(e && e.message) || e}`); }
  const journal = readJournal({ outDir, sessionId: exp.session_id });
  if (!journal) ctx.log(`no session record under ${join(outDir, 'session')} (session logging is off in the unit's home) — the fallback check rests on export.json alone`);
  const u = exp.usage || {};
  ctx.log(`vibe done · outcome=${vibeText(exp.outcome)} · exit=${exitOf(res)} · steps=${vibeCount(exp.steps)} · est. $${vibeCount(exp.cost_usd)} · tokens in=${vibeCount(u.input_tokens)} (cached ${vibeCount(u.cached_input_tokens)}) out=${vibeCount(u.output_tokens)}`);
  let realHome = '';
  try { realHome = realpathSync(dirname(wrapper)); } catch { /* the wrapper's spelling alone */ }
  const ownDirs = [outDir];
  try { ownDirs.push(realpathSync(outDir)); } catch { /* its given spelling alone */ }
  return extractResult(res, exp, { requested, profile, timeoutS, wrapper, realHome, ownDirs, journal, exportPath, outputCap: ctx.cfg.outputCap });
}

// The refusals (a run Vibe did not start, fallback, policy, the tool list, a
// warning the unit does not know, no answer), a run that left no usable export.json, auth, a missing
// binary, the cap, a hard kill and a cancel: a second run cannot end differently,
// and every one is paid for — a hard kill is a run that outlived its own
// --time-limit, and would again (codex skips it too); a crash that left no
// record is for the operator to read, not a second 25-minute run.
const NEVER_RERUN = /did not start the run|instead of the requested|instead of the home's alias|did not carry the unit's (?:policy|tool list)|reported a warning this unit does not know|produced no answer|left no record|sign in through the browser|not found in PATH|output (?:capped|exceeded)|hard-killed|cancelled by the client/i;
// A backend failure is not on that list whatever Vibe's message in it says («produced no answer» included): it is
// known by its own opening first, and review runs it once more.
const isDeterministic = (e) => {
  const message = String((e && e.message) || '');
  return !message.startsWith(BACKEND_FAILED) && NEVER_RERUN.test(message);
};

/** The id's own name states its level (`glm-5-3-low`, `mistral-medium-3.5-off`); a family's plain id (`glm-5-3`) does not. */
const statesLevel = (id) => id.endsWith(`-${catalog.find(id).effort}`);

/**
 * The effort that may move the model within its family: the call's, or the
 * operator's (file or env) unless the call named an id that states its level —
 * the caller chose that one; a plain id names a family. The built-in effort
 * moves nothing.
 */
const movingEffort = ({ model, modelFrom, effort, effortFrom }) => (
  effortFrom === 'call' || (effortFrom === 'config' && !(modelFrom === 'call' && statesLevel(model))) ? effort : '');

/** The id the run asks for and the level that id carries: what the feed and the record name (core/unit.mjs, `runsAs`). */
function runsAs(o) {
  const model = resolveAlias(o.model || catalog.ids[0], movingEffort(o));
  return { model, effort: catalog.find(model).effort };
}

/**
 * The id the run asks for (runsAs), reported through `usedModel`. A level the
 * family lacks keeps the model, logged.
 */
function pickAlias(ctx) {
  const { model, effort } = runsAs(ctx);
  const asked = movingEffort(ctx);
  if (asked && effort !== asked) ctx.log(`effort ${asked} is not offered by ${model}'s family — running ${model}`);
  ctx.usedModel(model);
  return model;
}

/**
 * The bytes of the regular files under `dir` and the newest mtime of anything
 * in it, `dir` itself included (a session Vibe has just created may hold no
 * file yet); links are not followed.
 */
function scanTree(dir) {
  let newest = 0;
  try { newest = lstatSync(dir).mtimeMs; } catch { return { bytes: 0, newest }; }
  let names = [];
  try { names = readdirSync(dir); } catch { return { bytes: 0, newest }; }
  let bytes = 0;
  for (const name of names) {
    let st;
    try { st = lstatSync(join(dir, name)); } catch { continue; }
    if (st.isDirectory()) {
      const sub = scanTree(join(dir, name));
      bytes += sub.bytes;
      newest = Math.max(newest, sub.newest);
    } else {
      if (st.isFile()) bytes += st.size;
      newest = Math.max(newest, st.mtimeMs);
    }
  }
  return { bytes, newest };
}

/** What `<VIBE_HOME>/logs` may hold before the next spawn. */
export const VIBE_LOGS_CAP = 8 * 1024 * 1024;

/**
 * With session logging on, Vibe copies every session into
 * `<VIBE_HOME>/logs/session/unified/<session id>/` (measured 2026-11-06 on
 * 3.1.0: 132 KB for a one-step run, 16 MB for the 34-step replay). The homes
 * render it off, and Vibe rotates `vibe.log` itself: this trim is for a home
 * whose logging switch did not hold. While `logs/` holds more than `maxBytes`,
 * the oldest session directory goes, whole. Only sessions:
 * `logs/session/plugins/` is Vibe's store of its bundled skills, written once
 * and so the oldest files there — trimming by file age would take it first.
 * A session whose newest entry is younger than `liveS` seconds may belong to a
 * run in flight (another call, the other profile) and is never removed: the
 * caller passes the longest a run can last plus a margin. A link anywhere on
 * the way stops the trim, logged.
 */
export function capVibeLogs(vibeHome, { maxBytes = VIBE_LOGS_CAP, liveS, log = () => {} } = {}) {
  if (!Number.isFinite(liveS)) throw new Error('capVibeLogs: liveS (seconds) is required — a session younger than it may be in flight');
  const logs = join(vibeHome, 'logs');
  const unified = join(logs, 'session', 'unified');
  for (const d of [logs, join(logs, 'session'), unified]) {
    let st;
    try { st = lstatSync(d); } catch { return; } // nothing written there yet
    if (st.isSymbolicLink() || !st.isDirectory()) { log(`${d} is not a plain directory — Vibe's logs not trimmed`); return; }
  }
  let total = scanTree(logs).bytes;
  if (total <= maxBytes) return;
  const sessions = [];
  for (const name of readdirSync(unified)) {
    try {
      if (lstatSync(join(unified, name)).isDirectory()) sessions.push({ path: join(unified, name), ...scanTree(join(unified, name)) });
    } catch { /* gone */ }
  }
  const liveSince = Date.now() - liveS * 1000;
  const live = sessions.filter((s) => s.newest >= liveSince).length;
  let removed = 0;
  for (const s of sessions.filter((x) => x.newest < liveSince).sort((a, b) => a.newest - b.newest)) {
    if (total <= maxBytes) break;
    rmSync(s.path, { recursive: true, force: true });
    total -= s.bytes;
    removed++;
  }
  log(`removed ${removed} old session log(s), kept ${live} live, under ${unified} — logs/ now ${total} bytes (cap ${maxBytes})`);
}

/**
 * One review run, in a spool tmp of its own that holds the prompt and receives
 * the output; removed after. The spool is a `review-*` under runsRoot(), so a
 * repro command running meanwhile (the profile's RUNS deny) cannot reach it.
 */
async function reviewOnce(ctx, { prompt, workdir, requested }) {
  const { dir: vibeHome } = ensureHome({ home: ctx.home, profile: 'review', log: ctx.log });
  // A run of either profile lasts at most its timeout: a session younger than the longer one, plus a minute, may be live.
  capVibeLogs(vibeHome, { liveS: Math.max(ctx.cfg.timeoutS, ctx.cfg.reproTimeoutS) + 60, log: ctx.log });
  const outDir = takeWorkDir(join(runsRoot(), 'review-'));
  try {
    const promptFile = join(outDir, 'prompt.md');
    writeFileSync(promptFile, REVIEW_PREFIX + prompt, { flag: 'wx', mode: 0o600 });
    const timeLimitS = ctx.cfg.timeoutS - 15;
    const args = buildArgs({
      profile: 'review', workdir, model: requested, tools: REVIEW_TOOLS,
      maxTurns: ctx.cfg.maxTurns, maxPrice: ctx.cfg.maxPrice, timeLimitS, outDir, promptFile,
    });
    ctx.log(`vibe · profile=review · model=${requested} · tools=${REVIEW_TOOLS.join(',')} · max-turns=${ctx.cfg.maxTurns} · max-price=$${ctx.cfg.maxPrice} · time-limit=${timeLimitS}s · workdir=${workdir}`);
    const res = await ctx.spawn({
      args,
      cwd: workdir,
      extraEnv: { HOME: operatorHome(), VIBE_HOME: realpathSync(vibeHome), TMPDIR: realpathSync(outDir), OMELETTE_FLEET_HOME: realpathSync(ctx.home) },
    });
    return answerFrom(ctx, res, { outDir, requested, profile: 'review', timeoutS: ctx.cfg.timeoutS, wrapper: join(vibeHome, 'shell.sh') });
  } finally {
    releaseWorkDir(outDir, { log: ctx.log });
  }
}

/**
 * One repro run, never retried: a HEAD-only clone of `cwd` under runsRoot(),
 * Vibe in it with bash only, through the repro home's wrapper (Seatbelt under
 * every command); what a command left in the process group is killed when Vibe
 * exits. Before Vibe, `/usr/bin/true` runs once through the wrapper with
 * PATH=/usr/bin:/bin and the run's variables (profileCheck): a profile that does not load refuses the call, and the
 * run goes in one plain removal — nothing sandboxed ran in it. A check that
 * cannot run at all (a throw) is logged and is not a refusal: the call goes on
 * and the real command says what is wrong. The answer — the
 * model's text unable to pass for the adapter's lines (neutraliseModelText) —
 * then the clone's diff under the adapter's own heading, taken once the clone
 * is made the adapter's own again (fixModes); a diff that fails is one line,
 * never the answer's loss. A run that ended without an answer (extractResult's
 * `unfinished`) is answered by its diff, or by its own error when the clone is
 * unchanged. The run's directory goes afterwards unless
 * `reproKeep`, and then the answer's last line names the clone; a removal that
 * fails is a log line.
 */
async function reproOnce(ctx, { prompt, cwd, requested }) {
  const { dir: vibeHome } = ensureHome({ home: ctx.home, profile: 'repro', log: ctx.log });
  capVibeLogs(vibeHome, { liveS: Math.max(ctx.cfg.timeoutS, ctx.cfg.reproTimeoutS) + 60, log: ctx.log });
  const keep = ctx.cfg.reproKeep === true;
  const run = prepareClone({ cwd, log: ctx.log, kept: keep });
  const kept = keep ? `\n\n_(clone kept: ${run.clone})_` : '';
  let fix = null;
  let clear = null;
  try {
    const dirtyLine = run.dirty ? `_(the clone is HEAD ${run.head}; uncommitted changes in ${printedPath(cwd)} were not in it)_\n\n` : '';
    // The model is told without the path: the work tree is not its to look for (the profile denies it, SRC).
    const dirtyPrompt = run.dirty ? `_(the clone is HEAD ${run.head}; the work tree had uncommitted changes, which are not in this clone)_\n\n` : '';
    // Vibe stands at the clone's top whatever directory the call named: both are told which it was, without the work tree's path.
    const at = printedPath(run.prefix);
    const atLine = run.prefix ? `_(the clone is the repository's top; the call named its directory ${at}, and the paths below are relative to the top)_\n\n` : '';
    const atPrompt = run.prefix ? `_(this clone is the repository's top; the call named its directory ${at}, so a path in the request may be relative to that directory \u{2014} yours are relative to the top)_\n\n` : '';
    const takenOut = takenOutLine(run);
    const takenLine = takenOut ? `${takenOut}\n\n` : '';
    // The names stay out of the prompt: the repository's author chose them.
    const takenPrompt = takenOut ? "_(the links at or under an agent's config directories, `.agents` and the like, were taken out of this clone before you started; git shows them as deleted)_\n\n" : '';
    const promptFile = join(run.out, 'prompt.md');
    writeFileSync(promptFile, REPRO_PREFIX + dirtyPrompt + atPrompt + takenPrompt + prompt, { flag: 'wx', mode: 0o600 });
    const timeLimitS = ctx.cfg.reproTimeoutS - 15;
    const args = buildArgs({
      profile: 'repro', workdir: run.clone, model: requested, tools: REPRO_TOOLS,
      maxTurns: ctx.cfg.maxTurns, maxPrice: ctx.cfg.reproMaxPrice, timeLimitS, outDir: run.out, promptFile,
    });
    ctx.log(`vibe · profile=repro · model=${requested} · tools=bash · max-turns=${ctx.cfg.maxTurns} · max-price=$${ctx.cfg.reproMaxPrice} · time-limit=${timeLimitS}s · workdir=${run.clone}`);
    // Seatbelt matches resolved paths: every path the wrapper and the profile read is resolved here — HOME too, which
    // the wrapper hands the profile as it stands in Vibe's env (a HOME spelled through a symlink would deny nothing).
    const home = operatorHome();
    const extraEnv = {
      HOME: home,
      ...Object.fromEntries(Object.entries({
        VIBE_HOME: vibeHome,
        TMPDIR: run.tmp,
        OMELETTE_FLEET_HOME: ctx.home,
        OMELETTE_REPRO_CLONE: run.clone,
        OMELETTE_REPRO_TMP: run.tmp,
        OMELETTE_REPRO_OUT: run.out,
        OMELETTE_REPRO_RUNS: runsRoot(),
        OMELETTE_REPRO_RUN: run.runDir,
        OMELETTE_REPRO_SRC: run.top,
      }).map(([k, v]) => [k, realpathSync(v)])),
      // The profile reads TMPROOT only inside a regex: the resolved temp root, its metacharacters escaped.
      OMELETTE_REPRO_TMPROOT: regexLiteral(realpathSync(tmpdir())),
      // What the profile re-allows of the adapter's node past the HOME deny, and the directories stat-able on the way.
      ...nodeEnv({ home }),
      // The part of the temp root the profile denies reading (TMPREAD), and the directories stat-able down to this run and to the lib/node_modules of nodeEnv's node prefix (RUNUP).
      ...readEnv({ tmproot: realpathSync(tmpdir()), run: realpathSync(run.runDir) }),
    };
    // The env of the wrapper's check, chmod -R and rm -rf: PATH and the run's variables, nothing of the server's (spec D),
    // as gemini_test's helpers get — the wrapper reads HOME and OMELETTE_*; MISTRAL_API_KEY then reaches no child of the unit.
    const childEnv = { PATH: '/usr/bin:/bin', ...extraEnv };
    const wrapper = join(vibeHome, 'shell.sh');
    // The profile must load before Vibe spends a turn (spec B). Checked before fix and clear are set: a refusal
    // removes the run in one plain pass — nothing sandboxed has run in it.
    // A check that cannot run at all (a throw) is not a refusal either: it is logged and the real command says what is wrong.
    let notLoaded = null;
    try {
      notLoaded = profileCheck({ wrapper, env: childEnv, spawn: ctx.spawnSync });
    } catch (e) {
      ctx.log(`mistral_security_repro: the profile check could not run: ${vibeText(String(e?.message ?? e))}`);
    }
    if (notLoaded !== null) return { text: `${profileRefusal('mistral_security_repro', vibeText(notLoaded))}${kept}`, isError: true };
    fix = () => fixModes({ wrapper, env: childEnv, paths: [run.clone, run.tmp], log: ctx.log });
    clear = () => clearRun({ wrapper, env: childEnv, paths: [run.clone, run.tmp] });
    // The commands' PATH: the server's own holds entries the profile does not read, and npm's search for `sh` ends at one.
    // Vibe's alone: the helpers above run on childEnv's.
    const commandPath = pathEnv({ home, tmproot: realpathSync(tmpdir()), denied: [run.top, ctx.home] });
    // A process a command backgrounded must not outlive the call and wait for the next run: the kill takes Vibe's group,
    // the variable has Vibe stop what tools.process started in groups of their own (3.2.9 keeps them by default). Not a
    // key of the home: an older Vibe warns about a key it does not know, and that warning withholds the answer.
    const res = await ctx.spawn({ args, cwd: run.clone, extraEnv: { ...extraEnv, ...commandPath, VIBE_HEADLESS_KEEP_PROCESSES: 'false' }, hardKillMs: ctx.cfg.reproTimeoutS * 1000, killGroupOnExit: true });
    // A command that swapped the clone or tmp for a link would point the adapter's chmod and git at the operator's files.
    assertRun(run);
    // Before answerFrom: the real footer and markers come after the model's text, which can pass for none of them.
    let r;
    let unanswered = null;
    try {
      r = answerFrom(ctx, { ...res, stdout: neutraliseModelText(res.stdout) }, { outDir: run.out, requested, profile: 'repro', timeoutS: ctx.cfg.reproTimeoutS, wrapper: join(vibeHome, 'shell.sh') });
    } catch (e) {
      if (!e.unfinished) throw e;
      unanswered = e;
      r = e.unfinished;
    }
    fix();
    let diff = '';
    let lost = '';
    try {
      diff = cloneDiff(run.clone);
    } catch (e) {
      const why = String((e && e.message) || e).trim().split(/\r\n|\r|\n/).pop().slice(-200);
      lost = `diff unavailable: ${why}; set mistral.reproKeep=true to inspect the clone`;
    }
    if (unanswered && lost) throw new Error(`${unanswered.message}; ${lost}`);
    if (unanswered && !diff) throw unanswered;
    const answer = `${unanswered ? `${r.ended}\n\n` : ''}${dirtyLine}${atLine}${takenLine}${r.text}`;
    const text = lost ? `${answer}\n\n_(${lost})_` : appendPatch(answer, diff);
    return { ...r, text: text + kept };
  } catch (e) {
    if (keep) throw new Error(`${(e && e.message) || e}${kept}`);
    throw e;
  } finally {
    try {
      if (!keep) removeRun(run.runDir, { log: ctx.log, fix, clear });
    } finally {
      // The call is over: what its own removal left says so, and so does a kept run, which no pass ever takes. After
      // the removal, never before: a pass another call started must not take a run this call is still removing.
      endRun(run.runDir);
    }
  }
}

/** The tools whose first call in this server's life has started its pass. */
const passStarted = new Set();

/**
 * The runs pass over `<OS temp>/omelette-mistral-repro`, its `review-*` spools included (core/runs.mjs): started,
 * never awaited; the root is named now and never made here. `ctx.sweepRuns` is a test world's seam the runtime never sets.
 */
function startPass(ctx) {
  (ctx.sweepRuns || sweepRuns)({ root: join(tmpdir(), REPRO_RUNS), tool: 'mistral_security_repro', log: ctx.log, reviews: true });
}

/** `call()`, with a pass started before it at `tool`'s first call in this server's life, and after it at every one. */
async function withPass(tool, ctx, call) {
  if (!passStarted.has(tool)) {
    passStarted.add(tool);
    startPass(ctx);
  }
  try {
    return await call();
  } finally {
    startPass(ctx);
  }
}

/** The operator's home, resolved: the HOME Vibe runs with and the repro profile denies, and the one nodeReach keeps clear of. */
function operatorHome() {
  return realpathSync(process.env.HOME || homedir());
}

/** `<dir>/.vibe` is there, whatever it is (a file, a link, a directory) — or cannot be ruled out. */
function projectVibe(dir) {
  try {
    lstatSync(join(dir, '.vibe'));
    return true;
  } catch (e) {
    return !(e && e.code === 'ENOENT');
  }
}

const MODEL_PROP = {
  type: 'string',
  enum: catalog.modelEnum(),
  description:
    'Optional. OMIT to use the fleet default (`mistral.model`, else mistral-large-4-0-3 — Large 4, thinking high). ' +
    'Must be an exact id — call mistral_models for the guide. ' + GUIDE,
};
const EFFORT_PROP = {
  type: 'string',
  enum: catalog.effortEnum(),
  description:
    'Optional thinking level. Effort is baked into the alias: it moves the model within its family ' +
    '(Large 4 low | medium | high; the GLMs and Mistral 5 low | high | max); a level the family lacks keeps the model. ' +
    'OMIT for the fleet default (`mistral.effort`, built-in high).',
};

export default defineUnit({
  name: 'mistral',
  label: 'Mistral',
  instructions: 'This unit: Mistral via the vibe CLI, Large 4 at thinking high by default. Security review that reads the tree with read_file only (it lists directories; Vibe 3.2 has no search tool outside bash) (mistral_security_review, absolute cwd) and, behind its own gate OMELETTE_ALLOW_REPRO=1, the same brief executed in a disposable clone under a kernel sandbox (mistral_security_repro). Large 4 and GLM-5.3 Flash were $0 in Vibe\'s catalog (read 2026-11-06); GLM-5.3, Medium 3.5 and the Mistral 5 Flash and Nano previews draw on the plan\'s monthly Vibe allowance, and maxPrice / reproMaxPrice ($10 each by default) stop a runaway run on them — Vibe\'s estimate, not a bill; past the allowance, with pay-as-you-go on, a run is billed. Never a sole source: every finding is a candidate until the session has checked it.',
  bin: { env: 'VIBE_BIN', default: 'vibe' },
  // The vibe version this release's live gate ran on (docs/MEASUREMENTS.md; a test compares): doctor notes a newer one.
  measured: '3.2.9',
  floor: { version: '3.1.4', need: 'the approval policy (--approval-policy) every review passes' },
  riskEnv: ['MISTRAL_API_KEY'],
  envPassthrough: [],
  envMap: { model: 'MISTRAL_DEFAULT_MODEL', effort: 'MISTRAL_EFFORT', timeoutS: 'MISTRAL_TIMEOUT_S' },
  builtin: { model: 'mistral-large-4-0-3', effort: 'high', timeoutS: 1500, maxTurns: 150, outputCap: 400000 },
  extraSchema: {
    reproTimeoutS: { type: 'posint', max: KEY_SCHEMA.timeoutS.max, default: 2400 },
    // Dollars, Vibe's estimate: a stop for a runaway run on a priced row, not a bill (GLM-5.3's replay was est. $2.84 at the catalog's rates of its day, $1.88 at the ones rendered now).
    maxPrice: { type: 'posint', default: 10 },
    reproMaxPrice: { type: 'posint', default: 10 },
    reproKeep: { type: 'boolean', default: false },
  },
  supportedModes: { 'read-only': true, 'workspace-write': null },
  auth: { detect: (stderr) => AUTH_RE.test(stderr), help: AUTH_HELP },
  catalog,
  runsAs,
  tools: [
    {
      name: 'mistral_security_review',
      kind: 'review',
      description:
        'Ask Mistral Large 4 (local vibe CLI, the operator\'s plan) for a security review of a directory: what an ' +
        'attacker gains, findings in four parts with path:line pointers. READ-ONLY by policy, not by a kernel: Vibe ' +
        'gets read_file only (it lists directories; Vibe 3.2 has no search tool outside bash) — no shell, no web, no ' +
        'write tool. Its home\'s outside-workdir deny is policy too, held by the approval policy the unit passes ' +
        '(`ask`, under which a write needs an approval a headless run cannot give); the home forbids auto-approve. ' +
        'Vibe\'s read_file follows symlinks, so the tool refuses a ' +
        '`cwd` holding a symlink that resolves outside it; ' +
        'the run can read what the operator\'s user can read under `cwd`, and nothing it reads can leave except in ' +
        'its answer. The answer ends with a footer naming the outcome, the steps, Vibe\'s est. cost (not ' +
        'the bill) and the kept export.json. A run Vibe answered with another model than the one asked is refused, ' +
        'not returned. A run whose export holds a warning the unit does not know is refused too; tool calls Vibe ' +
        'denied and warnings about files outside the unit\'s home are counted in the footer. A run that hit its ' +
        'time limit comes back marked partial. Verify every finding.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'What to review and what to look for.' },
          cwd: {
            type: 'string',
            description: 'Optional ABSOLUTE path to the directory to review (must exist; Vibe\'s --workdir and the spawn cwd). Defaults to the MCP server\'s process cwd.',
          },
          effort: EFFORT_PROP,
          model: MODEL_PROP,
        },
        required: ['prompt'],
      },
      run: (args, ctx) => withPass('mistral_security_review', ctx, async () => {
        const prompt = String(args.prompt || '').trim();
        if (!prompt) return { text: 'Error: "prompt" is required.', isError: true };
        const c = checkCwd(args.cwd);
        if (c.error) return { text: c.error, isError: true };
        // Vibe 3.1.0 refuses --time-limit <= 0 and writes no export: refused here, never clamped.
        if (ctx.cfg.timeoutS <= 15) return { text: `Error: mistral.timeoutS must be above 15 — Vibe's --time-limit is timeoutS − 15 s (configured: ${ctx.cfg.timeoutS})`, isError: true };
        const workdir = c.cwd || process.cwd();
        if (projectVibe(workdir)) {
          return { text: `Error: ${join(workdir, '.vibe')} exists — a project Vibe config would override the unit's policy for this run; remove it, or use mistral_security_repro, which clones HEAD and drops it`, isError: true };
        }
        // Vibe's read_file follows a link out of the workdir: a cwd holding one that resolves outside is refused before any spawn.
        const link = outsideLinks(workdir);
        if (link && link.unchecked) {
          return { text: `Error: the symlinks under ${workdir} could not all be checked (${link.unchecked}) — Vibe's read_file follows a link out of the workdir; review a smaller directory`, isError: true };
        }
        if (link) {
          return { text: `Error: ${link.path} is a symlink to ${link.target}, outside ${workdir} — Vibe's read_file would follow it; remove it, or review a copy without it`, isError: true };
        }
        const requested = pickAlias(ctx);
        return ctx.retry(() => reviewOnce(ctx, { prompt, workdir, requested }), { skipIf: isDeterministic });
      }),
    },
    {
      name: 'mistral_security_repro',
      kind: 'review',
      description:
        'Ask Mistral Large 4 to REPRODUCE its security findings: the same brief as mistral_security_review, executed ' +
        'in a disposable HEAD-only clone of `cwd` (uncommitted changes are not in it, the answer says so; LFS files ' +
        'are pointers, not content; submodules are empty directories in the clone). Vibe gets bash only (its in-process file tools run outside the kernel sandbox and ' +
        'follow symlinks out of the clone, so they are not given); every bash command runs under a macOS kernel ' +
        'sandbox (Seatbelt) that refuses the network, writes outside the clone and its temp dir, and reads of the ' +
        'operator\'s home, your work tree and the fleet home. Closed unless the unit\'s registration sets OMELETTE_ALLOW_REPRO=1 (OMELETTE_ALLOW_WRITE does not ' +
        'open it); macOS only. Nothing is applied to your tree: when the clone changed, the adapter appends its diff ' +
        'under `## proposed patch (not applied)` for you to review. Never retried; a run that hit its time limit ' +
        'comes back marked partial. Verify every finding.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'What to reproduce and what to look for.' },
          cwd: {
            type: 'string',
            description: 'Optional ABSOLUTE path inside the git work tree to reproduce in (its HEAD is cloned). Defaults to the MCP server\'s process cwd.',
          },
          effort: EFFORT_PROP,
          model: MODEL_PROP,
        },
        required: ['prompt'],
      },
      async run(args, ctx) {
        if (!reproAllowed()) return { text: REPRO_CLOSED, isError: true };
        const supported = reproSupported();
        if (!supported.ok) return { text: `Error: ${supported.reason}`, isError: true };
        return withPass('mistral_security_repro', ctx, async () => {
          const prompt = String(args.prompt || '').trim();
          if (!prompt) return { text: 'Error: "prompt" is required.', isError: true };
          const c = checkCwd(args.cwd);
          if (c.error) return { text: c.error, isError: true };
          if (ctx.cfg.reproTimeoutS <= 15) return { text: `Error: mistral.reproTimeoutS must be above 15 — Vibe's --time-limit is reproTimeoutS − 15 s (configured: ${ctx.cfg.reproTimeoutS})`, isError: true };
          // A node prefix outside the home that is or holds a denied place (assertNodeReach): refused before the home is
          // rendered, the clone made or anything spawned.
          try { assertNodeReach({ home: operatorHome(), tmproot: realpathSync(tmpdir()) }); } catch (e) { throw new Error(`mistral: ${e.message}`); }
          const requested = pickAlias(ctx);
          // No ctx.retry: a second run would execute the model's commands again.
          return reproOnce(ctx, { prompt, cwd: c.cwd || process.cwd(), requested });
        });
      },
    },
    {
      name: 'mistral_models',
      kind: 'catalog',
      description:
        'List the Mistral models (the unit\'s ids; Vibe sees each behind a prefix) you can pass as `model` to ' +
        'mistral_security_review, the allowed ' +
        '`effort` levels, the prices, what the plan covers, and a "route to / route AWAY" cheat-sheet. No ' +
        'arguments, no spawn — local catalog read.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
});
