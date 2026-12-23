/**
 * omelette-fleet :: units/gemini/adapter.mjs
 * Google Gemini via the Antigravity CLI (`agy`) as a fleet unit — five tools:
 * `gemini_research`, `gemini_image`, `gemini_models`, `gemini_deep_research`,
 * `gemini_test`.
 * Each call spawns `agy -p` headless on the operator's Antigravity (OAuth)
 * subscription. The vendor-specific knowledge below was moved verbatim from
 * the standalone gemini-agy bridge (2026-06 → 2026-09); the plumbing it used
 * to carry itself now lives in core/.
 *
 * OUTPUT — every spawn runs with `--output-format json`, so a turn's outcome is
 * read from an explicit `status` field instead of guessed from how much text
 * came back. Guessing is what let the sibling grok bridge return narration as
 * if it were an answer. A notice before or after the envelope does not hide it
 * (parseAgyResult); stdout with no envelope falls open to the raw text (runAgy).
 * A non-zero exit or a non-SUCCESS status that STILL produced text keeps the
 * text under a visible marker (`[gemini: CLI exited N — treat the answer as
 * partial]`); only a text-less failure throws.
 *
 * OUTPUT CAP — core/spawn.mjs keeps only the LAST `outputCap` characters of
 * stdout (config `outputCap`, fleet default 400 000). agy prints ONE JSON
 * envelope, so a cap that bites almost always leaves a front-truncated object
 * that parseAgyResult rejects — and the raw-stdout fail-open, which exists for a
 * CLI that printed plain text, would then hand back the middle of an envelope as
 * the answer. A capped run whose envelope no longer parses therefore THROWS and
 * names `gemini.outputCap`; isDeterministic skips the retry, because the same
 * run hits the same cap and is paid for twice. The one capped run that still
 * parses is the one whose dropped front was a preamble the envelope survived
 * intact: it comes back with the capped marker and partial: true. A hard kill is
 * answered first, as everywhere else, with both markers on the salvaged text.
 *
 * CANCELLATION — the same SIGKILL answers a cancelled request (`cancel: kill`),
 * and core/spawn.mjs tells the two apart with `cancelled: true`. The salvage is
 * identical; only the wording changes, because neither bound was reached and
 * "raise gemini.timeoutS" would send the operator after a limit that held.
 *
 * READ-ONLY POSTURE — the unit runs agy with no kernel sandbox; its `--mode`
 * is a permission policy. Every spawn passes ONE session settings object; one
 * that is not accept-edits (sessionSettings): `--settings
 * {"agentMode":"","toolPermission":"request-review",
 * "allowNonWorkspaceAccess":false,"permissions":{"allow":[]}}`. It pins every
 * setting of the operator's that was found to widen a run.
 *   THE MODE, agy's Default, since agy 1.5.7's changelog made Auto — file
 * edits and "safe" shell commands approved — the default for headless runs
 * (measured on 1.5.8: without the pin a shell command no allow rule named ran,
 * with it the command is auto-denied).
 *   TWO SWITCHES THAT GRANT WITHOUT A RULE, at agy's defaults. Measured
 * 2026-12-22, agy 1.6.2, under an empty allow list: a saved `toolPermission:
 * "always-proceed"` ran a shell command and read a file outside the run's
 * directory, a saved `allowNonWorkspaceAccess: true` read that file; with both
 * pinned neither happened, and `read_file(*)` still read it.
 *   THE ALLOW LIST, the unit's own (pinnedAllow): empty, or `read_file(*)`
 * alone under `gemini.allowRead`. It replaces the operator's
 * `permissions.allow` in ~/.gemini/antigravity-cli/settings.json for the
 * session, so none of their allow rules reaches a research run (measured
 * 2026-12-22, agy 1.6.2: a `command(mkdir)` rule of theirs ran the command
 * under the mode pin alone and was refused under this object; `search_web` runs
 * under an empty list). Their `permissions.deny` is not named in it and still
 * holds (same day: a denied file was refused under `read_file(*)`).
 *   An agy that does not know `--settings` fails the spawn on the unknown
 * flag: the failure is closed (agy 1.5.8 answers an unknown flag with exit 2,
 * the error on stderr and an empty stdout — measured 2026-11-13; an older
 * build is assumed to do the same). In Default mode any tool that would prompt
 * is auto-denied headless (and the reason lands on stderr — surfaced here as a
 * loud error, see the "produced no output" branch; agy's advice there names
 * the operator's settings.json, and ownListNote says what holds instead).
 * Git/deploy intent is rejected before spawn where the mode is workspace-write
 * (mutateGate, gemini_research alone; in read-only mode the prompt goes on),
 * and every read-only research prompt opens with NO_GIT_PREFIX; an
 * accept-edits research run has EDIT_PREFIX, the image run IMAGE_PREFIX.
 *   AN ACCEPT-EDITS SPAWN (gemini_image, workspace-write research) passes
 * `--mode accept-edits` and the same settings less `agentMode`, the allow list
 * always empty (EDIT_SETTINGS). agy approves the edits inside the cwd by
 * itself. Why the pins (measured 2026-12-22, agy 1.6.2, with no settings
 * passed): a saved `always-proceed` ran a command, a saved
 * `allowNonWorkspaceAccess` wrote outside the cwd; with neither, both were
 * refused.
 *   A WORKSPACE'S OWN HOOKS, MCP SERVERS AND PLUGINS are no setting: agy runs
 * their commands unasked, before the prompt, from four directory names in the
 * `cwd` and every directory up to the git top (measured 2026-12-23, agy 1.6.2),
 * and no flag ignores them. A run whose directory is within reach of one is
 * refused before the spawn (agyRunsUnasked), the unit's own temp directory too.
 *   DOCUMENTED LIMITATION: this posture is agy's PERMISSION POLICY, not a
 *   kernel. The permission-shaped flags agy accepts are `--mode accept-edits|plan`,
 *   `--dangerously-skip-permissions` (never passed) and
 *   `--disable-slash-commands` (checked against agy 1.1.25's own --help,
 *   2026-09-03), and, read off agy 1.5.8's --help on 2026-11-13, `--mode
 *   auto` (never passed), `--sandbox` ("terminal restrictions"; never passed,
 *   not evaluated) and `--settings` (the object above). Nothing here is the
 *   equivalent of Codex's kernel sandbox.
 *   `--disable-slash-commands` IS passed on every spawn: without it, prompt
 *   text containing `/something` gets slash-command and skill expansion in
 *   print mode — a prompt-injection path into agy's own command surface, for
 *   a feature no headless run needs.
 *   `--mode plan` (agy's read-only planning mode) was evaluated live on
 *   2026-09-03 and NOT adopted: it adds nothing demonstrable over headless
 *   auto-deny — the model reached for the shell `command` tool and was denied
 *   either way. A research-mode flag would REPLACE the mode pin in
 *   sessionSettings, not join it: which of `--mode` and `--settings` wins in
 *   agy is not measured.
 *   workspace-write (fleet ceiling open + mode set) maps to `--mode
 *   accept-edits` for research given a `cwd` (without one the run stays
 *   read-only): file edits are auto-approved by agy's OWN
 *   permission layer, and one outside that cwd is refused at the pinned
 *   defaults (above). That is WEAKER than Codex's kernel sandbox and is documented as such. agy's `skip` / `sandbox` modes
 *   are never used by this unit.
 *   gemini_image always runs with `--mode accept-edits` regardless of mode —
 *   the image tool must save its artifact — and it runs in a TEMP CWD so even
 *   a cwd-relative save lands outside every project; the operator imports the
 *   file by hand. Its prompt carries the same "no terminal commands" hardening
 *   as the research preamble (IMAGE_PREFIX): the first live image call was lost
 *   to the model reaching for the shell `command` tool, which headless agy
 *   auto-denies.
 *   THE ANSWER IS THE BARE PATH, stat-ed, never agy's prose about it: a run
 *   that was capped, hard-killed or cancelled with the file already saved
 *   returns the path ALONE and carries its incompleteness as `partial: true`
 *   into the status feed and the spooled record, and a run with no file on
 *   disk is an error naming the bound that explains it (core/artifact.mjs);
 *   an empty file, or one with a control character in its path, is named there.
 *   THE FILE OUTRANKS THE REFUSAL, as it does for codex_image: agy names the
 *   file itself, so a run that saved one and then said nothing usable — an
 *   interpreter throw, an empty or cut-open answer — is answered by the newest
 *   image in the run's OWN temp directory (newestImage), partial.
 *
 * QUOTA — Antigravity exhaustion is read from the envelope's own error fields
 * (ERROR_FIELDS) on every turn, one agy calls a success included, and from
 * stderr on failed turns only (non-zero exit / empty output / hard-kill). It is
 * never read from the answer: an answer, whole or cut short, can legitimately
 * DISCUSS quotas and must never be misread as an empty bucket — that exact false
 * positive happened once. One stdout is not an answer: what a run that exited
 * non-zero printed with no envelope, in ERROR_TEXT_MAX bytes at most, is its
 * error message, and is read too. A run whose quota ran out with text already
 * produced keeps the text, partial, the empty bucket named under it; a run with
 * no text, or with that message alone, throws. Two callers have no use for such a
 * text and answer the quota error anyway: gemini_image with no file on disk, and
 * a deep-research decomposition, whose every later stage would meet the same
 * empty bucket.
 *
 * REFUSED TOOL CALLS — headless agy denies a tool call no rule allows and lists
 * it in the envelope's `denied_actions`. An answer written after one says so in
 * one line (deniedLine): how many calls, of which kind. It is still an answer:
 * the line is prose, not a partial marker, and sets no flag; under it, when a
 * file read was refused, stands what `gemini.allowRead` would change. An empty research
 * answer carries it too, and so does whatever a deep-research call returns, once,
 * for every stage together.
 *
 * A FAILED SIGN-IN — one spawn, and an error that says to run `agy` and sign in.
 * It is read only where a run has no answer (signInFailed); an answer about
 * signing in is an answer. Whatever else agy said goes with it (besideSignIn).
 *
 * NO ANSWER — the error says why in agy's words (noAnswerError): a refused tool
 * call, wherever on stderr it stands, else the envelope's `error`, else stderr.
 * What it shows has no URL (agy prints an OAuth URL when it asks for a sign-in),
 * no home path and no control character (cliSafe).
 *
 * PROMPT SIZE — the prompt travels as one argv element. On Linux one past
 * LINUX_ARG_MAX bytes is refused before the spawn; elsewhere the spawn is tried,
 * and an E2BIG from the system is answered with the same error (promptTooLong).
 * Neither is retried.
 *
 * MULTIMODAL — agy can read local files INCLUDING IMAGES and PDFs (verified
 * 2026-08-02), under `gemini.allowRead` when they are outside the run's
 * directory. Give the ABSOLUTE path in the prompt and say "view the file
 * directly, no terminal commands", because `command` is auto-denied headless.
 *
 * TIMEOUTS — `--print-timeout <timeoutS>s` is handed to agy; the process-group
 * hard kill sits 60 s above it so agy gets to report its own timeout first
 * (endedAtPrintTimeout: the forms it takes, from agy's changelog). The same run
 * would take as long again, so it is never retried: with text it is a partial
 * answer whose one marker names the time limit, with none an error naming
 * gemini.timeoutS. An empty quota, which can end a run with the same exit 3, is
 * answered first (QUOTA).
 *
 * BILLING — the OAuth subscription is the only billing path this unit accepts;
 * every env var that could flip agy to metered billing is deleted from the
 * child env: the API keys, and the Google Cloud credentials and Vertex switch
 * (RISK_ENV), belt and braces under the exact-name passthrough. The same
 * list holds one reach knob: GOOGLE_EXTERNAL_ACCOUNT_ALLOW_EXECUTABLES, which
 * lets the Google auth libraries launch a credential helper executable.
 * AGY_ADC_AUTH (a login mode) is the operator's choice and passes.
 *
 * EMPTY RESEARCH DIRECTORY — gemini_research with no `cwd`, and every stage of
 * gemini_deep_research (which takes no `cwd`), runs in a fresh empty temp
 * directory created for the call and removed after it, never in the MCP
 * server's own cwd (the operator's project): agy's documented default allows
 * workspace reads under the cwd even with no `read_file` rule (vendor docs;
 * measured 2026-12-22, agy 1.6.2, under the empty list). A caller's `cwd` opts a gemini_research run into that
 * directory. workspace-write needs that `cwd`, as codex_code_review does:
 * without one the run is logged and stays read-only in the empty directory.
 *
 * DEEP RESEARCH — reimplemented in-process as DECOMPOSE → parallel GATHER →
 * SYNTHESIZE over agy one-shots, with the decompose stage shape-locked by
 * --json-schema and a visible banner when it degrades to a single pass.
 * Stage models are picked from the catalog by tier/effort so a generation
 * sweep never leaves a stale id behind (the old bridge hard-coded one and
 * silently ran on agy's default after 3.5 Flash was retired).
 * A cancelled request (cancel: kill) stops the pipeline: the gathers that have
 * not started are skipped, and the synthesis is either never started or killed
 * inside it — either way what comes back is the raw findings under a
 * cancellation note, never an error that loses what was already paid for.
 * A synthesis that fails for any other reason, or answers nothing, ends the same
 * way: the raw findings, partial, under a note that names the reason. One cut
 * short with part of the report written returns that part and the raw findings
 * under it. A gather that answers nothing on its retry too is a failed gather;
 * when every gather failed no synthesis is bought, and the call is an error.
 * The usage is the sum over every run that reported one, failed ones included.
 * The stage ids are REPORTED through ctx.usedModel the moment stageModels
 * resolves and before the first stage spawns, so the spooled result names them
 * whether the run finished, was cancelled or died on the output cap:
 * `<id> (decompose, gather) + <id> (synth)`, collapsed to the single id when an
 * explicit model made every stage the same (deepResearchModel). gemini_research
 * and gemini_image report NOTHING on purpose — agy picks their model and never
 * says which — so those stay filed under `(vendor default)`.
 *
 * TEST — gemini_test (test.mjs, test-run.mjs) is the one tool here under a
 * kernel: agy runs whole under a profile rendered per run (profile A) — writes
 * only in a disposable HEAD clone with the session's patch committed, its tmp
 * and a scratch HOME holding nothing but a link to the operator's Keychains;
 * reads of the operator's home, the work tree, the fleet home and every other
 * run denied; the network open, because agy reaches Google. Neon writes tests
 * with its file tools only (`--mode accept-edits`, settings pinned with no
 * permission granted); the unit runs the call's one test command after each
 * round under Mistral's no-network repro profile (profile B). Its gate is
 * OMELETTE_ALLOW_REPRO, the operator's, on the gemini registration
 * (OMELETTE_ALLOW_WRITE does not open it); macOS only. No `mutateGate`: a
 * tester's brief and patch hold git words legitimately, and Neon runs no
 * command at all, so it can run no git. Never retried.
 */
import { accessSync, closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { OUTPUT_CAP, endingOf, releaseWorkDir, takeWorkDir } from '../../core/spawn.mjs';
// agy has no cwd flag of its own, so a caller's `cwd` reaches the run as the
// SPAWN cwd alone — validated the way every other tool in the fleet does it.
import { checkCwd } from '../../core/cwd.mjs';
import { KEY_SCHEMA } from '../../core/config.mjs';
import { defineUnit } from '../../core/unit.mjs';
import { makeCatalog } from '../../core/catalog.mjs';
import { artifactMiss, extractImagePath, newestImage, unfinishedRun } from '../../core/artifact.mjs';
import { partialMark, withPartial } from '../../core/partial.mjs';
import { GEMINI_MODELS, GUIDE, slugOf } from './models.js';
import { HARD_KILL_GRACE_MS, OWN_LIST, errorFieldsOf, holdsSignInUrl, isMessage, parseAgyResult, part, reasonOf, refusalAt, refusalShown, saysExhausted, saysRefused, saysSignIn } from './agy.mjs';
import { cliSafe, runGeminiTest, statusShown } from './test.mjs';
import { AGY_RUNS, safeOutput } from './test-run.mjs';

export const catalog = makeCatalog({
  models: GEMINI_MODELS,
  guide: GUIDE,
  title: 'AGY MODEL CATALOG',
  vendorDefaultNote: 'omit `model` for the fleet default, else agy\'s own default',
});

/**
 * Billing-risk env vars — any of these reaching agy can take it off the OAuth
 * subscription: an API key to metered API-key billing, and a Google Cloud
 * credential (a service-account key, the path of an ADC file) with the Vertex
 * switch to metered Vertex billing. Since 1.5.0 the passthrough is exact names
 * (PASSTHROUGH) and admits none of them; they stay named here because the
 * operator's OMELETTE_ENV_PASSTHROUGH may still carry a GOOGLE_* pattern, and
 * the scrub runs after it.
 */
const RISK_ENV = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_CREDENTIALS',
  'GOOGLE_GENAI_USE_VERTEXAI',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  // A reach knob, not a billing one: at 1 the Google auth libraries may launch
  // a credential helper executable named in a credential config.
  'GOOGLE_EXTERNAL_ACCOUNT_ALLOW_EXECUTABLES',
];

// "no terminal commands" is not decoration: headless agy auto-denies the shell
// `command` tool, and a model that reaches for curl to open a page ends the
// run with no output (seen live 2026-09-03 on a web-research prompt).
const NO_GIT_PREFIX =
  'You are a read-only research assistant. Work from what this prompt gives you ' +
  'and the files it names; use web search when the question needs it — no tool ' +
  'here opens one exact page. Do NOT run terminal commands, they are unavailable. ' +
  'Do NOT run git, deploy, publish, or modify project files. Answer in plain text.\n\n';

/** The preamble of an accept-edits research run, which may do what NO_GIT_PREFIX forbids: edit files. */
const EDIT_PREFIX =
  'You may edit files inside your working directory and nowhere else. Do NOT run ' +
  'terminal commands, they are unavailable. Do NOT run git, deploy or publish. ' +
  'Say which files you changed. Answer in plain text.\n\n';

// Same lesson as NO_GIT_PREFIX, learned on the image path (live, 2026-09-03):
// the first gemini_image call died with `a tool required the "command"
// permission that headless mode cannot prompt for` — the model reached for the
// shell instead of its own image tool — and only succeeded on the retry, whose
// prompt spelled out that the shell is not available. The instruction is part
// of the prompt now rather than a thing a retry gets lucky with.
const IMAGE_PREFIX =
  'Use ONLY your built-in image generation tool and save the image directly ' +
  'with it. Do NOT run terminal commands — they are unavailable. Generate an ' +
  'image from the description below and save it to a file, then print the ' +
  'absolute path to the saved file.\n\nDescription: ';

/** The one allow rule a research run can be given: agy reads any file its user can. `gemini.allowRead` adds it. */
const READ_ANY_FILE = 'read_file(*)';

/** The allow list of a read-only research run, whole: the unit's own, never a rule of the operator's. */
const pinnedAllow = (cfg) => (cfg.allowRead === true ? [READ_ANY_FILE] : []);

/**
 * The `--settings` object of a spawn that is not accept-edits. agy keeps it for the session only and never saves it,
 * and it replaces the keys it names in the operator's settings.json, so each setting that can widen a run is named.
 * `"agentMode": ""` is agy's own spelling of the Default mode (its changelog, 1.5.7, which made Auto the default of a
 * session with no saved mode, `-p` included).
 */
const sessionSettings = (allow) => JSON.stringify({ agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { allow } });

/**
 * The `--settings` of an accept-edits spawn: the same pins with no allow rule at all, `gemini.allowRead` or not, and no
 * `agentMode`: `--mode` names the mode, and a saved `"agentMode":"auto"` did not outrank it under this pin (2026-12-23, agy 1.6.2).
 */
const EDIT_SETTINGS = JSON.stringify({ toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { allow: [] } });

/** Is there an entry at `p`, a link wherever it points included? What cannot be looked at counts: only "no such entry" is an absence. */
function entryAt(p) {
  try { lstatSync(p); return true; } catch (e) { return e.code !== 'ENOENT' && e.code !== 'ENOTDIR'; }
}

/** Does the `plugins` entry at `p` hold a plugin, which is a directory? A link, or a directory that cannot be read, counts; a manifest or a `.DS_Store` does not. */
function holdsPlugins(p) {
  if (!entryAt(p)) return false;
  try { return lstatSync(p).isSymbolicLink() || readdirSync(p, { withFileTypes: true }).some((e) => !e.isFile()); } catch (e) { return e.code !== 'ENOTDIR'; }
}

/**
 * Does agy stop at this `.git` on its way up? It stopped at a file, whatever was in it, and at a repository; it went
 * past an empty directory and a link to nowhere (measured 2026-12-23, agy 1.6.2), as git itself does.
 */
function isGitTop(git) {
  try {
    if (statSync(git).isFile()) return true;
    for (const name of ['objects', 'refs']) {
      if (!statSync(join(git, name)).isDirectory()) return false;
      // As git asks: a directory it may not search is no repository's.
      accessSync(join(git, name), constants.X_OK);
    }
    return isHead(join(git, 'HEAD')) && !topElsewhere(git);
  } catch { return false; }
}

/**
 * May git take another directory for the top than the one this `.git` lies in: by a `commondir`, or by a config that
 * sets a worktree (run on both gits, 2026-12-23: the repository above, and `core.worktree`'s directory)? What agy does
 * there was not measured, so the walk goes on; so it does where the config includes a file, which git does not read for
 * its top, and where it cannot be read whole. The word in a branch's name or a URL sets nothing.
 */
function topElsewhere(git) {
  if (entryAt(join(git, 'commondir'))) return true;
  const config = join(git, 'config');
  if (!entryAt(config)) return false;
  const text = startOf(config, CONFIG_READ);
  return text === null || text.length >= CONFIG_READ || SETS_WORKTREE.test(text);
}
const SETS_WORKTREE = /(?:^|\])[ \t]*worktree\w*[ \t\r]*(?:=|$|[#;])|\[[ \t]*include/im;
const CONFIG_READ = 65536;

/** The first `n` bytes of the regular file at `path`, a character each; null for anything else. Opened without waiting: a named pipe there would hold the whole server. */
function startOf(path, n) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    if (!fstatSync(fd).isFile()) return null;
    const buf = Buffer.alloc(n);
    return buf.subarray(0, readSync(fd, buf, 0, n, 0)).toString('latin1');
  } finally { closeSync(fd); }
}

/**
 * Is the file at `path` a repository's HEAD to git (run on 2.38.1 and 2.54, 2026-12-23)? A link by what it names, never
 * by what lies there; a file by its first 255 bytes, `ref:`, git's own four blanks and `refs/`, or a hash. What git
 * would not take is no HEAD: the walk goes on, and a hooks file above is found.
 */
function isHead(path) {
  if (lstatSync(path).isSymbolicLink()) return readlinkSync(path).startsWith('refs/');
  return /^(?:ref:[ \t\r\n]*refs\/|[0-9a-fA-F]{40})/.test(startOf(path, 255) ?? '');
}

/**
 * The directories agy reads its agent config from in a run started in `cwd`: up to the git top, or `cwd` alone. With no
 * git top, up to the highest `.git` that is not clearly one: agy may know better.
 */
function agyReach(cwd) {
  const dirs = [];
  let reach = 1;
  // By real path, the run's parents are those of the directory a link points at; the native call, because the other
  // takes `link/..` for the directory the link is in and the kernel for the one above its target.
  for (let dir = realpathSync.native(cwd); ; dir = dirname(dir)) {
    dirs.push(dir);
    const git = join(dir, '.git');
    if (entryAt(git)) {
      if (isGitTop(git)) return dirs;
      reach = dirs.length;
    }
    if (dirname(dir) === dir) return dirs.slice(0, reach);
  }
}

/**
 * The first entry agy would run commands from unasked, before the prompt, in a run started in `cwd`, or '' when there
 * is none: a hooks file, an MCP file or a plugin (AGY_RUNS; docs/SECURITY.md, Threat model).
 */
function agyRunsUnasked(cwd) {
  for (const dir of agyReach(cwd)) {
    for (const name of AGY_RUNS.dirs) {
      const found = AGY_RUNS.names.find((entry) => (entry === 'plugins' ? holdsPlugins : entryAt)(join(dir, name, entry)));
      if (found) return join(dir, name, found);
    }
  }
  return '';
}

// What a run is read by (parseAgyResult, errorFieldsOf, saysExhausted, saysSignIn, HARD_KILL_GRACE_MS) lives in agy.mjs, shared with gemini_test (test.mjs).
export { parseAgyResult };

/**
 * The most bytes a prompt may have ON LINUX, which refuses to start a process (E2BIG) when ONE argument passes
 * MAX_ARG_STRLEN — 32 pages, execve(2) — 131072 bytes at 4 KiB a page, the smallest page Linux uses, the terminating
 * NUL included. No other platform is held to it: macOS bounds only the whole command line with its environment (about
 * 1 MB), so what fits is not known before the spawn and the system's own E2BIG is the answer there.
 */
const LINUX_ARG_MAX = 32 * 4096 - 1;

/** A start directory agy would run a project's commands from. isDeterministic knows it by "would run it unasked". */
const unaskedAt = (at) =>
  new Error(`${at} is within reach of the directory this run starts in: agy would run it unasked, before the prompt and with no sandbox. Nothing was started — remove it, or start elsewhere ("cwd", or TMPDIR for a run without one)`);

/** A prompt no process can be started with. isDeterministic knows it by its first words. */
const promptTooLong = (size, why) =>
  new Error(`the prompt is too long: ${size} bytes with the unit's own preamble, and ${why} — shorten it or split the task`);

/**
 * Did agy end this run itself, at the `--print-timeout` it was handed? By its changelog that is exit 3 with
 * `[agy] print timeout` on stderr (1.5.0) or an envelope with `finished_reason: print_timeout` (1.4.11); an older agy
 * said `status: TIMEOUT`. Exit 3 alone is not one: an empty quota shares it.
 */
const endedAtPrintTimeout = (parsed, { code, stderr }) => (code === 3 && /\[agy\] print timeout/.test(stderr))
  || (!!parsed && (parsed.finished_reason === 'print_timeout' || parsed.status === 'TIMEOUT'));

/**
 * The kind of every tool call agy refused, one per entry of `denied_actions`: an entry that is a string, or the first
 * of an object's `tool`, `name` and `action` (the shapes gemini_test reads) that holds text, cut to its leading name —
 * `command(ls …)` is `command`, and no argument, path or line break of the model's gets into the unit's own line.
 */
function deniedKinds(list) {
  if (!Array.isArray(list)) return [];
  return list.map((d) => {
    const fields = d && typeof d === 'object' ? [d.tool, d.name, d.action] : [d];
    const named = fields.map((v) => (typeof v === 'string' ? v.trim() : '')).find(Boolean) || '';
    return (/^\w[\w.:-]{0,79}/.exec(named) || ['unnamed'])[0];
  });
}

/** What there is to do about a file read refused under `allow`, the list of a run that is not accept-edits. */
const readFileAdvice = (allow) => (allow.includes(READ_ANY_FILE)
  ? 'gemini.allowRead is on already, and a deny rule in settings.json still holds'
  : 'set gemini.allowRead=true in the fleet config to let it read local files');

/**
 * The one line an answer carries when tool calls were refused on the way to it, or '' when none was; with the run's
 * `allow` list, a second line when a file read was among them.
 */
function deniedLine(kinds, allow) {
  if (!kinds.length) return '';
  const counts = new Map();
  for (const k of kinds) counts.set(k, (counts.get(k) || 0) + 1);
  const names = [...counts].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)).join(', ');
  const advice = allow && counts.has('read_file') ? `\n_(${OWN_LIST}; ${readFileAdvice(allow)})_` : '';
  return `_(${kinds.length} tool call${kinds.length > 1 ? 's were' : ' was'} refused in this run: ${names})_${advice}`;
}

/** What core/unit.mjs answers for an empty text, spelled here for the one empty answer that has a line to carry. */
const EMPTY_RESPONSE = '(empty response from Gemini)';

/** A research answer with that line under it; an empty one that was refused nothing stays empty. */
const withDenied = (r, allow) => (r.denied.length ? `${r.text || EMPTY_RESPONSE}\n\n${deniedLine(r.denied, allow)}` : r.text);

/** The most characters an error shows of a refusal's line, of the envelope's error, and of the rest of stderr. */
const STDERR_SHOWN = 500;

/** What an error shows of agy's stderr, `safe` (cliSafe's): the last line that names a refusal, wherever it stands (refusalShown), then the tail of the others. */
function stderrShown(safe) {
  const lines = safe.split('\n');
  const found = refusalAt(lines);
  if (found < 0) return part(safe, -STDERR_SHOWN);
  const [refusal] = lines.splice(found, 1);
  return [refusalShown(refusal.trim(), STDERR_SHOWN), part(lines.join('\n').trim(), -STDERR_SHOWN)].filter(Boolean).join('\n');
}

/**
 * What follows agy's stderr in an error when it says a tool call was refused, or advises an allow-rule in
 * settings.json: a run under the unit's own list (`allow`) does not use the operator's. '' for any other stderr, and
 * when the caller names no list. An accept-edits run is not told of `gemini.allowRead`: it does not take that rule.
 */
function ownListNote(stderr, allow, acceptEdits) {
  if (!allow || !saysRefused(stderr)) return '';
  const own = ` — ${OWN_LIST}`;
  // The refused tool, not a word of its argument: `command(cat read_file.txt)` is no file read.
  if (acceptEdits || !/"read_file\\?" permission|\(e\.g\. read_file\(/.test(stderr)) return own;
  return `${own}; ${readFileAdvice(allow)}`;
}

/**
 * The error of a run with no answer: `lead`, the unit's words for how it ended, then why (reasonOf's `why`): the
 * refusal with ownListNote's advice, else the envelope's error, else the tail of stderr. For isDeterministic, which may
 * not go by what this message shows: `refused`, read off all reasonOf was given, marks a refusal; `unitWords` is all it reads of an error
 * that quotes the envelope: a word of agy's there («permission», «not found») stops no retry.
 */
function noAnswerError(lead, why, allow, acceptEdits) {
  if (why.refusal) return Object.assign(new Error(`${lead}: ${stderrShown(why.refusal)}${ownListNote(why.refusal, allow, acceptEdits)}`), { refused: true });
  const said = [part(why.envelope, STDERR_SHOWN), stderrShown(why.stderr)].filter(Boolean).join('\n') || '(no stderr)';
  return Object.assign(new Error(`${lead}: ${said}`), why.envelope ? { unitWords: lead } : {});
}

/** A sign-in that failed. isDeterministic knows it by its first words. */
const SIGN_IN_FAILED = 'agy asked for a sign-in — run `agy` once and sign in, then call again';

/**
 * Did this run end because agy is not signed in? WHERE the words stand tells it from an answer about signing in: only
 * a run with no answer can be one, its envelope empty or, with none, its stdout short enough to be a message. There
 * agy's phrase, or a sign-in URL, on stderr or in the envelope's error fields is agy's own; so is the phrase, or a URL
 * of Google's sign-in host, on the stdout of a run that exited non-zero. A stdout from a clean exit must open a line with the phrase and hold the URL
 * too, and nothing on stderr outweighs it. A run that was refused a tool call had signed in.
 */
function signInFailed({ stdout, stderr, code }, parsed, { answer, short, refused }) {
  if (refused || (parsed ? answer : !short)) return false;
  if (!parsed && answer && code === 0) return /^\W*authentication required/im.test(stdout) && holdsSignInUrl(stdout);
  const own = `${stderr}\n${errorFieldsOf(parsed)}`;
  return saysSignIn(own) || holdsSignInUrl(own) || (!parsed && (saysSignIn(stdout) || holdsSignInUrl(stdout, { ownHost: true })));
}

/** What agy said beside the sign-in message, `safe` (cliSafe's): no line that holds its phrase, and none that is a URL alone. */
const besideSignIn = (safe) => safe.split('\n').filter((l) => !saysSignIn(l) && /[\p{L}\p{N}]/u.test(l.replaceAll('<url removed>', ''))).join('\n').trim();

/** The tokens an envelope reports, or null: `input` and `output`, null for a side it leaves out. */
const usageOf = (parsed) => (parsed && parsed.usage ? { input: parsed.usage.input_tokens ?? null, output: parsed.usage.output_tokens ?? null } : null);

/** Adds up the usage of several runs, in the shape one run has: a side no run reported stays null, and `total()` is null when no run reported either. */
function usageSum() {
  const sum = { input: null, output: null };
  return {
    add(usage) {
      for (const k of Object.keys(sum)) if (usage && Number.isFinite(usage[k])) sum[k] = (sum[k] ?? 0) + usage[k];
    },
    total: () => (sum.input === null && sum.output === null ? null : sum),
  };
}

/** An envelope's `structured_output` as text; '' when it holds nothing. */
const structuredText = (v) => (v && (typeof v !== 'object' || Object.keys(v).length > 0) ? JSON.stringify(v) : '');

/**
 * Interpret one finished agy run. Exported for tests.
 * @param {{stdout:string, stderr:string, code:number|null, killed:boolean, capped?:boolean, cancelled?:boolean}} res
 * @param {{timeoutS:number, capped?:boolean, outputCap?:number, claude?:boolean, allow?:string[], acceptEdits?:boolean}} o
 *   claude marks a run on a Claude id, so an empty bucket is named as Claude's.
 *   allow is the allow list the run was pinned to, acceptEdits whether it was an accept-edits run (ownListNote).
 *   unlocated takes the run's own directory out of a text, where it is a throwaway one (unlocatedFrom).
 *   capped defaults to the run's own flag; outputCap is the tail cap the run was
 *   spawned under and is quoted in the messages, because raising it is the fix.
 * @returns {{text:string, structured:*, usage:*, status:string, denied:string[], partial?:boolean, exhausted?:string}}
 *   denied: the kinds of the tool calls agy refused (deniedKinds); the text does not mention them.
 *   exhausted: the quota error a run with no text throws, on a run that kept its text (always partial); absent on every other.
 */
export function interpretAgy(res, { timeoutS, capped = res.capped, outputCap = OUTPUT_CAP, claude = false, allow, acceptEdits = false, unlocated = String }) {
  const { stdout: out, code, killed } = res;
  // Before the home is cut out of it and before any cut in length: either would leave a part of the directory's name.
  const errBuf = unlocated(res.stderr ?? '');
  const parsed = parseAgyResult(out);
  const why = reasonOf(parsed, errBuf, (s) => cliSafe(unlocated(s)));
  // `response` is the answer with agy's own envelope stripped, or, where it is
  // empty, what `--json-schema` asked for; raw stdout is the fallback for a
  // payload that was not JSON at all.
  const answer = parsed ? String(parsed.response ?? '').trim() || structuredText(parsed.structured_output) : out.trim();
  const status = parsed && typeof parsed.status === 'string' ? parsed.status : '';
  const result = {
    text: answer,
    structured: parsed ? parsed.structured_output ?? null : null,
    usage: usageOf(parsed),
    status: status || 'SUCCESS',
    denied: deniedKinds(parsed && parsed.denied_actions),
  };
  // THE TAIL CAP DROPS THE BEGINNING of stdout, so a capped run is never a whole
  // answer: every path out of here that returns text marks it and flags it partial.
  const capMarker = partialMark('gemini', 'capped', { outputCap });
  const cap = (r) => (capped ? withPartial(r, capMarker) : r);
  // agy prints ONE envelope. Capped and it no longer parses means the answer was
  // cut open and `answer` is the raw fail-open fragment — never an answer.
  const fragmentOnly = !!capped && !parsed;
  // Success path first: exit 0 + a non-empty answer + not hard-killed + agy
  // itself reporting success, in its error fields too — the answer is never
  // scanned for exhaustion (answers ABOUT quotas must not be misread as an empty
  // bucket), and neither is the stderr of a turn that succeeded.
  const emptyBucket = saysExhausted(errorFieldsOf(parsed));
  const timedOut = endedAtPrintTimeout(parsed, res);
  // A stdout with no envelope that is no longer than a message.
  const short = !parsed && !capped && isMessage(out);
  // Before the clean path, which takes a plain text for an answer; a cancelled run and an empty quota say so themselves.
  if (!res.cancelled && !emptyBucket && !saysExhausted(errBuf) && signInFailed(res, parsed, { answer, short, refused: result.denied.length > 0 || saysRefused(why.refusal, { strict: true }) })) {
    // The sign may not be the reason: what else agy said, in the envelope's error and on stderr, goes with it.
    const [envelope, stderr] = [errorFieldsOf(parsed, ['error', 'finished_reason']), errBuf].map((s) => besideSignIn(cliSafe(unlocated(s))));
    const more = [part(envelope, STDERR_SHOWN), part(stderr, -STDERR_SHOWN)].filter(Boolean).join('\n');
    throw new Error(more ? `${SIGN_IN_FAILED}; agy said: ${more}` : SIGN_IN_FAILED);
  }
  if (code === 0 && answer && !killed && !fragmentOnly && !emptyBucket && !timedOut && (!status || status === 'SUCCESS')) {
    return cap(result);
  }
  // A short stdout with no envelope, from a run that exited non-zero, is agy's
  // error message. A capped one may be the end of an answer.
  const ownMessage = !!code && short;
  const quotaMessage = ownMessage && saysExhausted(out);
  const noAnswer = !answer || quotaMessage || (timedOut && ownMessage);
  // Failed turn — now the exhaustion patterns disambiguate the CAUSE. With text
  // in hand the empty bucket is a line under it, above the markers every path
  // below adds; with none, or with the message alone, it is the error.
  if (emptyBucket || quotaMessage || saysExhausted(errBuf)) {
    // A Claude run draws on Antigravity's separate Claude bucket, not Gemini's.
    // Both messages keep "quota exhausted" so isDeterministic skips the retry.
    const exhausted = claude
      ? 'Claude quota exhausted — Antigravity\'s Claude bucket is empty (separate from Gemini\'s, and small); try after it resets.'
      : 'Gemini quota exhausted — the Antigravity bucket is empty; try after the window resets.';
    if (noAnswer || fragmentOnly) throw new Error(exhausted);
    result.text = `${answer}\n\n_(${exhausted})_`;
    result.exhausted = exhausted;
  }
  // A hard kill discards nothing it had already produced: `answer` came out of
  // the same envelope reading the clean path uses, so it is returned marked.
  // The kill is answered FIRST, cap or no cap — the salvage is the older promise
  // — and a fragment is the one thing never salvaged here.
  if (killed) {
    const after = timeoutS + HARD_KILL_GRACE_MS / 1000;
    // The same SIGKILL ends a cancelled request; `cancelled` says which it was,
    // and a client that stopped the run is not a timeoutS to raise.
    const killMarker = res.cancelled
      ? partialMark('gemini', 'cancelled')
      : partialMark('gemini', 'killed', { after });
    if (answer && !fragmentOnly) return cap(withPartial(result, killMarker));
    // A cancelled run has no answer because the caller asked for none: neither
    // bound was reached, so neither is named.
    if (res.cancelled) throw new Error('agy cancelled by the client');
    if (capped) throw new Error(`agy hard-killed after ${after}s and output exceeded the ${outputCap} char cap — raise gemini.timeoutS or gemini.outputCap in the fleet config`);
    throw new Error(`agy hard-killed after ${after}s (raise gemini.timeoutS in the fleet config)`);
  }
  // agy ended the run at its own bound: one cause, one marker — its status and its exit code only say it again.
  if (timedOut) {
    if (fragmentOnly) throw new Error(`agy reached its own print timeout of ${timeoutS}s and output exceeded the ${outputCap} char cap — raise gemini.timeoutS or gemini.outputCap in the fleet config`);
    if (noAnswer) throw new Error(`agy run ended with no answer at its own print timeout of ${timeoutS}s (raise gemini.timeoutS in the fleet config)`);
    return cap(withPartial(result, partialMark('gemini', 'deadline', { limit: timeoutS })));
  }
  if (fragmentOnly) {
    throw new Error(`agy output exceeded the ${outputCap} char cap and the answer envelope was lost — raise gemini.outputCap or narrow the task`);
  }
  if (code !== 0 && !answer) throw noAnswerError(endingOf('agy', res), why, allow, acceptEdits);
  // agy says the run did not finish cleanly (status) and/or the CLI exited
  // non-zero with text. Partial text is often the useful part, so keep it —
  // but never let the caller read it as a whole answer. Both are markers with
  // a flag; the status note gets its own kind so an exit-0 ERROR is never
  // labelled "CLI exited 0". The cap marker goes last, as it always has.
  let r = result;
  if (status && status !== 'SUCCESS') {
    if (!answer) throw noAnswerError(`agy run ended with no answer (status=${statusShown(status)})`, why, allow, acceptEdits);
    r = withPartial(r, partialMark('gemini', 'status', { status: statusShown(status) }));
  }
  if (code !== 0 && answer) r = withPartial(r, partialMark('gemini', 'exited', res));
  // Exit 0 and SUCCESS, with the empty bucket in an error field: neither marker
  // above says the text is partial, so this one does, by the reason.
  if (r === result && result.exhausted) r = withPartial(r, partialMark('gemini', 'status', { status: 'quota exhausted' }));
  if (r !== result) return cap(r);
  // Exit 0 with NO output but a talkative stderr: agy "succeeded" without
  // producing anything, and the cause (typically a headless permission
  // auto-deny: 'a tool required the "read_url" permission...') is sitting on
  // stderr, or in the envelope's `error`. Surface it — a blank that reads as a
  // model shrug cost a real debugging session (2026-08-02).
  if (!answer && (cliSafe(errBuf).trim() || (parsed && parsed.error))) throw noAnswerError('agy produced no output', why, allow, acceptEdits);
  // Pre-existing tolerance kept: non-zero exit with SOME output resolves the
  // partial answer; exit 0 with silent empty output resolves '' (retry handles
  // it) — there is no text for a marker to attach to on that last path.
  return result;
}

/**
 * Deterministic failures a retry cannot fix — including the cap (the same run
 * hits the same cap), a run that was refused a tool call (noAnswerError marks
 * it), a run agy ended at its own print timeout (it is as long
 * the second time), a prompt refused for its size, a failed sign-in,
 * and a run the client cancelled (nobody is waiting for it). Of any other error
 * that quotes agy's envelope only the unit's own words count (noAnswerError).
 */
const isDeterministic = (e) => !!(e && e.refused) || /quota exhausted|permission|hard-killed|own print timeout|not found in PATH|output exceeded|prompt is too long|would run it unasked|asked for a sign-in|cancelled by the client/i.test((e && (e.unitWords ?? e.message)) || '');

/**
 * One agy one-shot through the runtime. The error of a run that ended with no
 * answer carries `denied`, the kinds of the tool calls agy refused in it.
 * @param {{prompt:string, model?:string, acceptEdits?:boolean, schema?:object, cwd?:string, unlocated?:(s:string)=>string, onUsage?:(usage:object|null)=>void}} a
 *   onUsage is called once per run that ended, with the tokens it reported, whether it answered or not.
 */
async function runAgyRaw(ctx, { prompt, model, acceptEdits = false, schema, cwd, unlocated, onUsage = () => {} }) {
  const timeoutS = ctx.cfg.timeoutS;
  const size = Buffer.byteLength(prompt, 'utf8');
  if (process.platform === 'linux' && size > LINUX_ARG_MAX) {
    throw promptTooLong(size, `Linux takes at most ${LINUX_ARG_MAX} in one argument`);
  }
  // Every start directory, a fresh one under the temp directory too: a shared /tmp takes a `.git` and a hooks file from
  // any user of the machine.
  const unasked = agyRunsUnasked(cwd || process.cwd());
  if (unasked) throw unaskedAt(unasked);
  const args = [
    '-p', prompt, '--output-format', 'json', '--print-timeout', `${timeoutS}s`,
    // No headless run needs slash-command / skill expansion of prompt text,
    // and leaving it on makes the prompt an injection path (see header).
    '--disable-slash-commands',
  ];
  // agy receives the entry's slug, never the fleet's id (models.js, header): the log below keeps the id.
  if (typeof model === 'string' && model.trim()) args.push('--model', slugOf(model.trim()));
  // THE PIN: every spawn carries its mode (agy's Default, or accept-edits), agy's default permissions and the unit's own
  // allow list for this session, so neither agy's default (Auto since 1.5.7) nor the operator's settings decide what
  // runs; see header.
  const allow = acceptEdits ? [] : pinnedAllow(ctx.cfg);
  if (acceptEdits) args.push('--mode', 'accept-edits', '--settings', EDIT_SETTINGS);
  else args.push('--settings', sessionSettings(allow));
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  ctx.log(`agy spawn · model=${model || '(agy default)'} · acceptEdits=${acceptEdits} · schema=${schema ? 'yes' : 'no'} · cwd=${cwd || '(process cwd)'}`);
  let res;
  try {
    res = await ctx.spawn({ args, cwd, hardKillMs: timeoutS * 1000 + HARD_KILL_GRACE_MS });
  } catch (e) {
    if (/\bE2BIG\b/.test((e && e.message) || '')) throw promptTooLong(size, 'the operating system refused the argument list (E2BIG)');
    throw e;
  }
  const entry = typeof model === 'string' && model.trim() ? ctx.catalog.find(model.trim()) : null;
  const parsed = parseAgyResult(res.stdout);
  onUsage(usageOf(parsed));
  let r;
  try {
    r = interpretAgy(res, { timeoutS, outputCap: ctx.cfg.outputCap, claude: !!entry && entry.family === 'claude', allow, acceptEdits, unlocated });
  } catch (e) {
    e.denied = deniedKinds(parsed && parsed.denied_actions);
    throw e;
  }
  if (r.usage) ctx.log(`agy done · status=${r.status} · tokens in=${r.usage.input ?? '?'} out=${r.usage.output ?? '?'}`);
  return { out: r, res };
}

/**
 * What takes `cwd`, a throwaway directory of the unit's, out of agy's words: an error with no answer does not send the
 * caller to a directory that is gone. By real path first, because the other spelling can end it.
 */
function unlocatedFrom(cwd) {
  const dirs = [realpathSync(cwd), cwd];
  return (s) => dirs.reduce((t, d) => t.replaceAll(`file://${d}`, d).replaceAll(d, '<run directory>'), s);
}

/** The answer alone — what research and every deep-research stage needs. */
const runAgy = async (ctx, a) => (await runAgyRaw(ctx, a)).out;

const runAgyWithRetry = (ctx, a) => ctx.retry(() => runAgy(ctx, a), { skipIf: isDeterministic });

// --- deep research (decompose -> parallel gather -> synthesize) --------------

const SUBQUESTIONS_SCHEMA = {
  type: 'object',
  properties: { subquestions: { type: 'array', items: { type: 'string' } } },
  required: ['subquestions'],
};

/** Extract the first JSON array of strings from model output, fail-soft (fallback for an agy build that drops --json-schema). */
export function parseSubquestions(text, cap) {
  try {
    const m = /\[[\s\S]*?\]/.exec(text);
    if (!m) return null;
    const arr = JSON.parse(m[0]);
    if (!Array.isArray(arr)) return null;
    const qs = arr.filter((q) => typeof q === 'string' && q.trim()).map((q) => q.trim());
    return qs.length ? qs.slice(0, cap) : null;
  } catch {
    return null;
  }
}

/** Stage models by catalog shape, not by id — survives generation sweeps. */
export function stageModels(cat, explicit) {
  if (explicit) return { decompose: explicit, gather: explicit, synth: explicit };
  const balancedGemini = (effort) => cat.models.find((m) => m.family === 'gemini' && m.tier === 'balanced' && m.effort === effort);
  const medium = balancedGemini('Medium') || balancedGemini('High');
  const high = balancedGemini('High') || medium;
  return { decompose: medium && medium.id, gather: medium && medium.id, synth: high && high.id };
}

/**
 * The `model:` one deep-research call is filed under, for core/unit.mjs's
 * `ctx.usedModel`. `stageModels` hands decompose and gather the SAME id by
 * construction, so the composite names that one and the synthesis id —
 * `<id> (decompose, gather) + <id> (synth)` — and collapses to the id alone
 * when the two are the same, which is every explicit `model` and any catalog
 * offering a single balanced entry. An id is a non-empty string and nothing
 * else: a catalog that offers no balanced Gemini entry produces no report, and no
 * report leaves the result filed under `(vendor default)`, exactly as it was
 * before this existed. Exported for tests.
 */
export function deepResearchModel(stage) {
  const id = (v) => (typeof v === 'string' ? v.trim() : '');
  const gather = id(stage && stage.gather) || id(stage && stage.decompose);
  const synth = id(stage && stage.synth) || gather;
  if (!gather || synth === gather) return gather || synth;
  return `${gather} (decompose, gather) + ${synth} (synth)`;
}

/** The synthesis produced NOTHING: it was never started, or killed with an empty hand. */
const CANCELLED_NOTE =
  '> **Cancelled — the synthesis stage did not run.** What follows is the raw ' +
  'per-sub-question findings, unsynthesised.\n\n';

/**
 * …and the other one: the synthesis DID run and was cut open mid-report, so
 * saying it never ran would misdescribe the fragment printed under the findings.
 */
const CANCELLED_MID_SYNTH_NOTE =
  '> **Cancelled — the synthesis stage was cancelled before it finished.** What ' +
  'follows is the raw per-sub-question findings; the partial synthesis, as far as ' +
  'it got, is appended after them.\n\n';

/** The synthesis failed or answered nothing, and nobody cancelled it: the reason, on one line of the note. */
const synthesisFailedNote = (reason) =>
  '> **The synthesis stage failed.** What follows is the raw per-sub-question ' +
  `findings, unsynthesised.\n> Reason: ${reason.replace(/\s+/g, ' ').trim()}\n\n`;

/** The synthesis came back partial, and not by a cancel: the markers its text ends on say why. */
const PARTIAL_SYNTHESIS_NOTE =
  '> **The synthesis stage came back partial.** What follows is the report as far ' +
  'as it got, with the reason at its end, and under it the raw per-sub-question ' +
  'findings, unsynthesised.\n\n';

/** Between two findings, and between the findings and a piece of the report. */
const RULE = '\n\n---\n\n';

/** Why a stage whose run ended cleanly with no text, and whose retry did too, counts as failed. */
const NO_TEXT = 'agy returned no text, after one retry';

/** Printed verbatim when decomposition failed and the "deep" run is one shallow pass. */
const DEGRADED_BANNER =
  '> **Degraded run — decomposition failed.** What follows is a SINGLE-PASS answer to '
  + 'the original question, not a multi-source deep-research report. Treat its coverage '
  + 'accordingly.';

/**
 * DECOMPOSE → parallel GATHER → SYNTHESIZE, each stage one agy one-shot — so
 * each stage can come back `partial` (a hard kill whose text was salvaged, an
 * output-capped envelope). A report synthesized out of partial stages is a
 * partial report: the count is stated under the title and the flag travels out
 * with it, because a reader who cannot see the stages cannot see the gap.
 * A gather that THREW, or answered nothing on its retry too, ran and produced
 * nothing: it is counted as a FAILED gather, named in the `gathers failed`
 * header with its sub-question, and makes the report partial — the synthesis
 * was written over a hole, and a reader who cannot see the stages cannot see
 * the hole.
 * A cancelled run has no synthesis to speak of — the stage is never started,
 * killed with nothing printed, or killed after a fragment — so all three come
 * back as the FINDINGS, partial, with any fragment appended under a marker.
 * The findings are what was paid for; a half-written report is not a report.
 * A synthesis that failed on its own, or answered nothing, comes back the same
 * way, under the headers a report would carry and a note that names the reason.
 * When every gather failed there is nothing to synthesize: the stage is not
 * started, and the call throws the count and the first reason.
 * One cut short with text in hand comes back as that text, the findings under it.
 * Whatever is returned opens with the headers that apply to it, the last of them
 * the one line counting the tool calls refused in every stage.
 * `onUsage` is told what every run of every stage reported (runAgyRaw).
 * @returns {Promise<{text:string, partial:boolean}>}
 */
async function runDeepResearch(ctx, { question, maxSubquestions, model, cwd, onUsage }) {
  const cap = Math.min(5, Math.max(1, Number(maxSubquestions) || 3));
  const stage = stageModels(ctx.catalog, model);
  // Filed BEFORE the first stage spawns, so a run that is cancelled or capped
  // on its way through is still recorded under the models it ASKED for — the
  // only models anyone could name afterwards. An explicit or configured id
  // outranks this report in core/unit.mjs's finish(), and an empty one is not
  // a report at all.
  ctx.usedModel(deepResearchModel(stage));
  // `ctx.signal` exists only under `cancel: kill` (core/unit.mjs). A cancelled
  // request buys nothing by starting another stage: the spawn would be
  // SIGKILLed the moment it started, on quota the operator already spent.
  const cancelled = () => !!(ctx.signal && ctx.signal.aborted);
  const unlocated = unlocatedFrom(cwd);

  const decompose = await runAgyWithRetry(ctx, {
    prompt:
      NO_GIT_PREFIX +
      `Decompose the following research question into at most ${cap} focused, ` +
      'independently-researchable sub-questions, as a JSON object ' +
      `{"subquestions": [...]}.\n\nQuestion: ${question}`,
    model: stage.decompose,
    schema: SUBQUESTIONS_SCHEMA,
    cwd,
    unlocated,
    onUsage,
  });
  // Every later stage draws on the same bucket: the text this one kept buys nothing.
  if (decompose.exhausted) throw new Error(decompose.exhausted);

  const fromSchema = decompose.structured && Array.isArray(decompose.structured.subquestions)
    ? decompose.structured.subquestions.filter((q) => typeof q === 'string' && q.trim()).map((q) => q.trim()).slice(0, cap)
    : null;
  let subs = fromSchema && fromSchema.length ? fromSchema : parseSubquestions(decompose.text, cap);

  // Falling back to the bare question turns "deep research" into ONE shallow
  // pass. That used to happen silently; it is now carried out to the caller.
  let degraded = false;
  if (!subs || !subs.length) { subs = [question]; degraded = true; }

  // Indexed by sub-question, so the header names them in the order they were
  // asked, not the order their failures landed (a retried gather fails later).
  const failedGathers = [];
  const failedReasons = [];
  // The kinds of the tool calls refused, by stage: decompose, one entry per sub-question, the synthesis.
  const denied = [decompose.denied];
  const findings = await Promise.all(subs.map(async (sq, i) => {
    if (cancelled()) return { text: `### Sub-question ${i + 1}: ${sq}\n\n_(cancelled before this sub-question ran)_`, partial: false };
    try {
      const r = await runAgyWithRetry(ctx, {
        prompt:
          NO_GIT_PREFIX +
          'Research this question using web search grounding. Cite sources with ' +
          `URLs. Be thorough but concise.\n\nQuestion: ${sq}`,
        model: stage.gather,
        cwd,
        unlocated,
        onUsage,
      });
      denied[i + 1] = r.denied;
      if (!r.text) throw new Error(NO_TEXT);
      return { text: `### Sub-question ${i + 1}: ${sq}\n\n${r.text}`, refused: deniedLine(r.denied), partial: !!r.partial };
    } catch (e) {
      if (e && e.denied) denied[i + 1] = e.denied;
      // Brackets become parentheses: a sub-question can never close the marker early, nor open a fake one.
      failedGathers[i] = sq.slice(0, 80).replace(/[\[\]]/g, (c) => (c === '[' ? '(' : ')'));
      failedReasons[i] = String((e && e.message) || e);
      return { text: `### Sub-question ${i + 1}: ${sq}\n\n_(gather failed: ${failedReasons[i]})_`, partial: false };
    }
  }));

  const rawFindings = findings.map((f) => f.text).join(RULE);
  // What stands above any text returned from here on: the headers that apply, then the refusals of every stage
  // (`flat` skips the hole of a stage that never ran).
  const head = (...headers) => [...headers, deniedLine(denied.flat(), pinnedAllow(ctx.cfg))].filter(Boolean).map((h) => `${h}\n\n`).join('');

  if (cancelled()) {
    ctx.log('deep research · cancelled — the synthesis stage was not started');
    // A report that never reached synthesis is partial whatever its stages did.
    return withPartial({ text: head() + CANCELLED_NOTE + rawFindings }, partialMark('gemini', 'cancelled'));
  }

  const failedNamed = failedGathers.filter(Boolean);
  if (failedNamed.length === subs.length) {
    throw new Error(`deep research found nothing: ${failedNamed.length} of ${subs.length} gathers failed, so no synthesis was started — ${failedReasons[0].replace(/\s+/g, ' ').trim()}`);
  }
  const gathersMarked = failedNamed.length ? partialMark('gemini', 'gathers', { n: failedNamed.length, m: subs.length, subs: failedNamed.join('; ') }) : null;

  // The findings without their synthesis. The marker is the `status` kind: the
  // pipeline is what ended early, and its status is the stage that failed.
  const unsynthesised = (reason) => {
    ctx.log(`deep research · the synthesis failed — the findings are returned unsynthesised (${reason})`);
    return withPartial(
      { text: head(degraded && DEGRADED_BANNER, gathersMarked) + synthesisFailedNote(reason) + rawFindings },
      partialMark('gemini', 'status', { status: 'synthesis failed' }),
    );
  };

  // The synthesis reads what each gather was refused beside its finding; a caller handed the raw findings has the
  // one line above them all.
  const forSynthesis = findings.map((f) => (f.refused ? `${f.text}\n\n${f.refused}` : f.text)).join(RULE);
  let synth;
  try {
    synth = await runAgyWithRetry(ctx, {
      prompt:
        NO_GIT_PREFIX +
        'Synthesize the research findings below into a markdown report with the ' +
        'sections: Summary, Findings, Sources, Gaps & Confidence. Merge duplicate ' +
        'sources, flag contradictions, and be explicit about uncertainty.\n\n' +
        `Original question: ${question}\n\n${forSynthesis}`,
      model: stage.synth,
      cwd,
      unlocated,
      onUsage,
    });
    denied[subs.length + 1] = synth.denied;
  } catch (e) {
    if (e && e.denied) denied[subs.length + 1] = e.denied;
    // The cancel can land INSIDE the synthesis: the SIGKILL leaves that stage
    // with no text of its own, and letting the error out would throw away every
    // gather the operator already paid for. Same salvage as the pre-synthesis
    // return above — the findings, unsynthesised, under the same note. Any other
    // failure keeps them too, under a note of its own.
    const why = String((e && e.message) || e);
    if (!cancelled() && !/cancelled by the client|^cancelled$/i.test(why)) return unsynthesised(why);
    ctx.log('deep research · cancelled during synthesis — the findings are returned unsynthesised');
    return withPartial({ text: head() + CANCELLED_NOTE + rawFindings }, partialMark('gemini', 'cancelled'));
  }

  // A cancel that lands MID-SYNTHESIS while agy had already printed something
  // never reaches the catch above: interpretAgy salvages that fragment as a
  // partial answer and returns normally. Returning it alone would hand back
  // half a report and silently drop every finding behind it — so the findings
  // come back the same way they do on the other two cancellation paths, with
  // the fragment kept under a marker saying what it is.
  if (cancelled()) {
    ctx.log('deep research · cancelled mid-synthesis — the findings are returned with the partial synthesis');
    // The note follows the FRAGMENT, not the path: a salvage that came back
    // empty-handed is a run whose synthesis produced nothing, and that is what
    // CANCELLED_NOTE says.
    const fragment = synth.text ? `${RULE}[gemini: partial synthesis, cancelled]\n\n${synth.text}` : '';
    const report = {
      text: head() + (fragment ? CANCELLED_MID_SYNTH_NOTE : CANCELLED_NOTE) + rawFindings + fragment,
    };
    // A fragment the kill salvaged already ends on interpretAgy's cancel
    // marker: a second one would say nothing new. Any other marker (a gather's
    // cap or hard kill) does not say the run was cancelled, so it gets one.
    const cancelMark = partialMark('gemini', 'cancelled');
    return report.text.endsWith(cancelMark) ? { ...report, partial: true } : withPartial(report, cancelMark);
  }

  if (!synth.text) return unsynthesised(NO_TEXT);

  // The stages that RAN: decompose, one per sub-question, synthesis. A gather
  // that failed is counted here (it ran, it was paid for), never in the partial
  // count, and named in the `gathers failed` header instead.
  const stages = [!!decompose.partial, ...findings.map((f) => f.partial), !!synth.partial];
  const partialCount = stages.filter(Boolean).length;
  // The headers go ABOVE the synthesis, so withPartial (which appends) is not
  // used here: the flag is set by hand, from the markers the head carries.
  const stagesMarked = partialCount ? partialMark('gemini', 'stages', { n: partialCount, m: stages.length }) : null;
  // A partial synthesis is not the whole report: the findings it was written from stand under it.
  const report = synth.partial ? PARTIAL_SYNTHESIS_NOTE + synth.text + RULE + rawFindings : synth.text;
  return { text: head(degraded && DEGRADED_BANNER, stagesMarked, gathersMarked) + report, partial: !!(stagesMarked || gathersMarked) };
}

// --- tool table ---------------------------------------------------------------

// A Claude id is named per call, never spent by default: the configured
// gemini.model reaches ctx.model only when the call names none. Returns the
// refusal result, or null when the call may proceed.
function configuredClaudeRefusal(ctx, args) {
  const named = typeof args.model === 'string' ? args.model.trim() : '';
  const configured = !named && ctx.model ? ctx.catalog.find(ctx.model) : null;
  if (!configured || configured.family !== 'claude') return null;
  return { text: 'Error: a Claude id is named per call, not configured as `gemini.model` ("' + ctx.model + '" is the configured default): Antigravity\'s Claude quota is small and separate, and a default would spend it on every call. Name the model in this call to use it once, or clear the default: `omelette-fleet set gemini.model=`, or unset the legacy `AGY_DEFAULT_MODEL` env override if that is where it comes from.', isError: true };
}

const MODEL_PROP = {
  type: 'string',
  enum: catalog.modelEnum(),
  description:
    'Optional. Pick a model per the cheat-sheet below; OMIT to use the fleet default ' +
    '(`gemini.model` in the fleet config, else the tool\'s own default: agy\'s for gemini_research and gemini_image, the balanced Gemini stages for gemini_deep_research — a configured Claude id is refused here; Claude is named per call, where the tool takes it). ' +
    'Must be an exact id (call gemini_models for the full guide). ' + GUIDE,
};

/**
 * EXACT NAMES THE CHILD MAY SEE (1.5.0), from agy 1.2.11's documentation:
 * AGY_ADC_AUTH is the operator's choice to sign in with application-default
 * credentials from the default credential file; the six AGY_CLI_* names are
 * display and update preferences. GOOGLE_APPLICATION_CREDENTIALS (an arbitrary
 * credential path) and GOOGLE_EXTERNAL_ACCOUNT_ALLOW_EXECUTABLES (a credential
 * helper) stay scrubbed; GOOGLE_GEMINI_BASE_URL and every other endpoint name
 * is class C and absent.
 */
const PASSTHROUGH = [
  'AGY_ADC_AUTH',
  'AGY_CLI_DISABLE_AUTO_UPDATE', 'AGY_CLI_HIDE_LOGO', 'AGY_CLI_HIDE_ACCOUNT_INFO',
  'AGY_CLI_DISABLE_LATEX', 'AGY_CLI_DISABLE_ESCAPE_SEQUENCE_OPTIMIZATIONS', 'AGY_CLI_CMD_OUTPUT_PERCENTAGE',
];

export default defineUnit({
  name: 'gemini',
  label: 'Gemini',
  instructions: 'This unit: Gemini via the Antigravity CLI (agy). Web-grounded research (gemini_research), multi-source deep research (gemini_deep_research — about 5 CLI runs and minutes per call, use deliberately), multimodal reads of local images and PDFs (absolute path, and say "view the file directly, no terminal commands" — shell tools are auto-denied — a file outside `cwd` needs `gemini.allowRead=true` in the fleet config; its cost: SECURITY), image generation. The weakest sandbox in the fleet: its read-only posture is a permission policy, not a kernel — except gemini_test, a second tester behind OMELETTE_ALLOW_REPRO=1 on macOS, where agy runs whole under a kernel profile in a disposable copy and the unit runs the tests under another.',
  bin: { env: 'AGY_BIN', default: 'agy' },
  // The agy version this release's live gate ran on (docs/MEASUREMENTS.md, the vendor CLI matrix; a test compares the
  // two), and the oldest whose flags every research spawn passes: doctor notes a newer agy, and makes an older one a problem.
  measured: '1.6.2',
  // 1.5.14 is the oldest agy the pinned settings were seen on, not the first that knows them.
  floor: { version: '1.5.14', need: 'the session settings (--settings) every research spawn passes' },
  riskEnv: RISK_ENV,
  // exact names (PASSTHROUGH above); the scrub runs after the passthrough.
  envPassthrough: PASSTHROUGH,
  envMap: { model: 'AGY_DEFAULT_MODEL', timeoutS: 'AGY_TIMEOUT_S' },
  builtin: { timeoutS: 300 },
  // allowRead: whether a research run may read local files (pinnedAllow). The rest are gemini_test's: its model
  // (separate from `model`), whether a run is kept, the limit of one test run and of the whole call, and the program
  // names a test command may start with.
  extraSchema: {
    allowRead: { type: 'boolean', default: false },
    testModel: { type: 'string', default: 'Gemini 4 Neon (High)' },
    testKeep: { type: 'boolean', default: false },
    testRunTimeoutS: { type: 'posint', max: KEY_SCHEMA.timeoutS.max, default: 300 },
    testTimeoutS: { type: 'posint', max: KEY_SCHEMA.timeoutS.max, default: 1500 },
    testPrograms: { type: 'string', default: 'node,npm,npx,pnpm,yarn,python3' },
  },
  supportedModes: { 'read-only': true, 'workspace-write': true },
  catalog,
  tools: [
    {
      name: 'gemini_research',
      kind: 'research',
      mutateGate: true,
      description:
        'Delegate a research / Q&A / summarization task to Gemini (via the local agy CLI). ' +
        'READ-ONLY: Gemini must not edit files, run git, or mutate the repo. Returns ' +
        "Gemini's plain-text answer. Use for web-style research, fact synthesis, " +
        'reading & summarizing, or a second-opinion analysis — NOT for code changes. ' +
        'Web access is search-grounded: no tool that opens one exact page (agy 1.6.2, 2026-12-22). ' +
        'The run happens where `cwd` points when you give one, else in a fresh ' +
        'empty directory. ' +
        'MULTIMODAL: Gemini can read local files INCLUDING IMAGES and PDFs — give the ' +
        'ABSOLUTE path in the prompt and say "view the file directly, no terminal ' +
        'commands" (works on screenshots, UI mocks and docs) ' +
        '(one outside `cwd` needs `gemini.allowRead=true` in the fleet config; its cost: SECURITY). ' +
        'Optionally choose a model with `model` (omit for the default). ' + GUIDE,
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'The research question or task for Gemini.' },
          cwd: {
            type: 'string',
            description:
              'Optional ABSOLUTE path to the directory the run happens in (must ' +
              'exist; used as the spawn cwd — agy takes no cwd flag). Defaults to a ' +
              'fresh empty directory: pass a path only when the run should see a workspace.',
          },
          model: MODEL_PROP,
        },
        required: ['prompt'],
      },
      async run(args, ctx) {
        const prompt = String(args.prompt || '').trim();
        if (!prompt) return { text: 'Error: "prompt" is required.', isError: true };
        const refused = configuredClaudeRefusal(ctx, args);
        if (refused) return refused;
        const c = checkCwd(args.cwd);
        if (c.error) return { text: c.error, isError: true };
        // workspace-write only with an explicit directory to scope it to — the
        // throwaway directory is no place for edits (codex_code_review's rule).
        const acceptEdits = ctx.mode === 'workspace-write' && !!c.cwd;
        if (ctx.mode === 'workspace-write' && !c.cwd) ctx.log('workspace-write requested without cwd — running read-only');
        // No `cwd`: a fresh empty directory for this call, never the MCP
        // server's own cwd (the operator's project) — see the header.
        const cwd = c.cwd || takeWorkDir(join(tmpdir(), 'omelette-gemini-research-'));
        const a = { prompt: (acceptEdits ? EDIT_PREFIX : NO_GIT_PREFIX) + prompt, model: ctx.model, acceptEdits, cwd, ...(c.cwd ? {} : { unlocated: unlocatedFrom(cwd) }) };
        try {
          // Never re-issue a run that may have written something: an accept-edits
          // run that came back empty may still have made its edits. Codex's
          // codex_code_review follows the same rule.
          const r = acceptEdits ? await runAgy(ctx, a) : await runAgyWithRetry(ctx, a);
          return { text: withDenied(r, acceptEdits ? undefined : pinnedAllow(ctx.cfg)), usage: r.usage, ...(r.partial ? { partial: true } : {}) };
        } finally {
          if (!c.cwd) releaseWorkDir(cwd);
        }
      },
    },
    {
      name: 'gemini_image',
      kind: 'image',
      description:
        'Ask Gemini (via the local agy CLI) to generate an image from a text description. ' +
        'Returns the absolute path to the saved image file — the run happens in a ' +
        'throwaway temp directory, OUTSIDE every project, so copy the file where ' +
        'you need it. The answer is the bare path and nothing else: a run that was ' +
        'capped, killed or cancelled with the file already saved returns that path ' +
        'and is flagged partial in the status feed, and a run with no file on disk ' +
        'is an error. Use ONLY for image generation. Optionally choose a model ' +
        'with `model` (omit for the default).',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'The image description.' },
          model: MODEL_PROP,
        },
        required: ['prompt'],
      },
      async run(args, ctx) {
        const prompt = String(args.prompt || '').trim();
        if (!prompt) return { text: 'Error: "prompt" is required.', isError: true };
        const refused = configuredClaudeRefusal(ctx, args);
        if (refused) return refused;
        // accept-edits + the MCP server's process cwd would mean a cwd-relative
        // save lands inside whatever project the server was started from. Give
        // the run its own temp directory instead, created before the spawn.
        const cwd = takeWorkDir(join(tmpdir(), 'omelette-gemini-image-'));
        const since = Date.now();
        ctx.log(`gemini_image · temp cwd=${cwd}`);
        // The run's OWN directory, read after the fact: whatever agy said (or
        // did not get to say), a file it saved there is the artifact this tool
        // promised — the same "the file outranks the refusal" rule codex_image
        // has, with a scan instead of a fixed name, because agy chooses it.
        const faults = [];
        const saved = () => newestImage(cwd, since, faults);
        const unlocated = unlocatedFrom(cwd);
        let out;
        let res;
        try {
          ({ out, res } = await runAgyRaw(ctx, {
            prompt: IMAGE_PREFIX + prompt,
            model: ctx.model,
            acceptEdits: true,
            cwd,
            unlocated,
          }));
        } catch (e) {
          // interpretAgy refused the run — a kill with nothing salvaged, an
          // envelope the cap cut open, a cancel. Partial, because the run did
          // not finish; and with no file, the refusal is the answer, naming
          // the bound it already names.
          const file = saved();
          if (!file) throw new Error([(e && e.message) || String(e), ...faults.slice(0, 1)].map(unlocated).join(' — '));
          ctx.log(`gemini_image · artifact=${file} (the run itself failed: ${(e && e.message) || e})`);
          return { text: file, partial: true };
        } finally {
          // A directory that holds anything — the artifact, or a file the model saved under another name — is the
          // caller's from here on: released by one rmdir, which leaves it (core/spawn.mjs). An empty one holds nothing
          // to return and is removed. A server stopped while the run ran removed it with the run.
          releaseWorkDir(cwd, { ifEmpty: true });
        }
        // THE BARE PATH IS THE CONTRACT: the caller stats what comes back, so
        // agy's prose — and any marker interpretAgy appended to it — stops
        // here, and a path the model asserts but never wrote is not an
        // artifact, which is what extractImagePath's stat is for.
        const artifact = extractImagePath(out.text, '', since, faults);
        if (!artifact) {
          // An answer with no artifact in it is not the end of the story
          // either: an empty or unsalvageable one is exactly the run that
          // saved the file and never got to name it.
          const file = saved();
          if (file) {
            ctx.log(`gemini_image · artifact=${file} (the run named none)`);
            return { text: file, usage: out.usage, partial: true };
          }
          // The empty bucket is why there is no image, whatever the run said before it.
          if (out.exhausted) throw new Error(out.exhausted);
          const miss = artifactMiss('gemini', res, {
            outputCap: ctx.cfg.outputCap,
            // agy's process-group kill sits 60 s above the timeout it is
            // handed, and that sum is the number every other gemini message
            // quotes — an operator raising `timeoutS` moves both.
            timeoutS: ctx.cfg.timeoutS + HARD_KILL_GRACE_MS / 1000,
          });
          const why = [...faults.slice(0, 1).map(unlocated), miss].filter(Boolean).join('; ');
          return {
            text: `Error: gemini_image finished without a saved image on disk${why ? ` (${why})` : ''}. Raw output: `
              + part(unlocated(safeOutput(out.text || '(empty)')), -1000),
            isError: true,
          };
        }
        ctx.log(`gemini_image · artifact=${artifact}`);
        // A run agy itself called unfinished — a non-SUCCESS status, a non-zero
        // exit — carries that in `partial`, because the marker interpretAgy put
        // on the text is exactly what the bare-path contract drops. So does one
        // whose other image was empty: this file may be an earlier draft.
        const partial = !!out.partial || faults.length > 0 || unfinishedRun(res) || (!!out.status && out.status !== 'SUCCESS');
        return { text: artifact, usage: out.usage, ...(partial ? { partial: true } : {}) };
      },
    },
    {
      name: 'gemini_models',
      kind: 'catalog',
      description:
        'List the Gemini/Claude models you can pass as `model` to gemini_research / ' +
        'gemini_image / gemini_deep_research / gemini_test, with a "which model for what" cheat-sheet (speed/cost/strengths ' +
        'and when to avoid each). No arguments. Call this first if unsure which model ' +
        'to pick. Claude Opus 5.5 and Sonnet 5.5 (High and Medium) are listed too: Antigravity\'s separate, small Claude quota — one named call per question, never a sweep, refused by gemini_deep_research and gemini_test.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'gemini_deep_research',
      kind: 'pipeline',
      offCatalog: 'deep research\'s per-stage defaults',
      description:
        'Run a MULTI-SOURCE deep-research pass on Gemini (via the local agy CLI) and ' +
        'return a synthesized markdown report. Pipeline: decompose the question into ' +
        'focused sub-questions, research them IN PARALLEL with grounded web search, ' +
        'then synthesize a report with Summary / Findings / Sources / Gaps-Confidence. ' +
        'HONEST scope: a single decompose->gather->synthesize pass, not iterative, and ' +
        'sources are ASSERTED BY THE MODEL — verify before relying on them. READ-ONLY. ' +
        'This is a LONG call: up to 7 agy runs, more with retries; a heavy model takes longer than 3–10 minutes. QUOTA COST: ' +
        'decompose + one gather per sub-question (3 by default) + synthesize — a modest multiplier; ' +
        'use deliberately rather than as the default research mode. ' +
        'Every stage runs in a fresh empty directory and reads no local files (under `gemini.allowRead` it can read what gemini_research can). ' +
        'Optionally choose a model with `model` (omit for the per-stage defaults). ' +
        'Claude ids are refused here — small separate quota, about five runs per call; use gemini_research for a single Claude read. ' + GUIDE,
      inputSchema: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'The research question to investigate in depth.' },
          maxSubquestions: { type: 'number', description: 'Optional cap on sub-questions (1-5; default 3).' },
          model: MODEL_PROP,
        },
        required: ['question'],
      },
      async run(args, ctx) {
        const question = String(args.question || '').trim();
        if (!question) return { text: 'Error: "question" is required.', isError: true };
        // ctx.model is the explicit `model` argument, else the configured one —
        // the id stageModels would hand every stage. Refused before any spawn.
        const asked = ctx.model || '';
        const entry = asked ? ctx.catalog.find(asked) : null;
        if (entry && entry.family === 'claude') {
          return { text: 'Error: gemini_deep_research does not run on a Claude model ("' + asked + '"): a deep-research call is about five agy runs, and Antigravity\'s Claude quota is small and separate. Ask gemini_research with that model for one question, or name a Helium id — a configured Claude `gemini.model` applies whenever `model` is omitted.', isError: true };
        }
        // One empty directory for every stage of this call (see the header).
        const cwd = takeWorkDir(join(tmpdir(), 'omelette-gemini-research-'));
        const spent = usageSum();
        let r;
        try {
          r = await runDeepResearch(ctx, { question, maxSubquestions: args.maxSubquestions, model: ctx.model || undefined, cwd, onUsage: spent.add });
        } catch (e) {
          // core/unit.mjs words a throw the same way; returned instead, the error carries what the failed runs cost.
          return { text: `Gemini error: ${(e && e.message) || e}`, isError: true, usage: spent.total() };
        } finally {
          releaseWorkDir(cwd);
        }
        // A report standing on a partial stage is partial: the flag reaches the
        // status feed next to the count line the text already carries.
        return { text: r.text, usage: spent.total(), ...(r.partial ? { partial: true } : {}) };
      },
    },
    {
      name: 'gemini_test',
      kind: 'pipeline',
      modelKey: 'testModel',
      // The call is refused, naming the key (test.mjs).
      offCatalog: '',
      description:
        'A SECOND TESTER on Gemini (default Gemini 4 Neon (High), `gemini.testModel`). The unit makes a disposable ' +
        'HEAD-only clone of `cwd` (uncommitted and ignored files are not in it), applies and commits `patch` there, and ' +
        'copies in the `deps` directories (copy-on-write). Neon writes tests with its file tools only and runs nothing: ' +
        'agy runs whole under a macOS kernel profile that lets it write only in the copy, its tmp and a scratch home, ' +
        'with the network open. After each round the unit runs `testCommand` itself in the copy under a kernel profile ' +
        'with no network and no home, and hands Neon the output, for at most `rounds` rounds. The answer, in order: one ' +
        'line per round with the test command\'s exit code and wall time as the unit measured them, with the last 40 ' +
        'lines of its output; Neon\'s last message; the files changed outside the test directories; the diff under ' +
        '`## proposed tests (not applied)`. Nothing is applied to your tree. Never retried. macOS only; closed unless ' +
        'the gemini registration sets OMELETTE_ALLOW_REPRO=1 (OMELETTE_ALLOW_WRITE does not open it). A call lasts up ' +
        'to `gemini.testTimeoutS` (default 1500 s): read the answer with gemini_result when the call was relayed.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'The brief: the task, the spec path in the copy, what to test.' },
          cwd: { type: 'string', description: 'ABSOLUTE path of the top of the git work tree; its HEAD is cloned.' },
          patch: { type: 'string', description: 'ABSOLUTE path of the patch under test: `git diff HEAD` after `git add -N` of new files. A patch that does not apply is an error before any spawn.' },
          testCommand: {
            type: 'array',
            items: { type: 'string' },
            description: 'The one command the unit runs, as an argv array (no shell): its first word a name on gemini.testPrograms (node, npm, npx, pnpm, yarn, python3 by default) or a path under a `deps` entry (".venv/bin/pytest"), which must be a regular file of at most 1 GB.',
          },
          deps: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional: installed-dependency directories relative to cwd (["node_modules"], [".venv"]), each a directory git ignores whole; copied into the copy, read-only to Neon.',
          },
          rounds: { type: 'integer', minimum: 1, maximum: 5, description: 'Optional: write-then-run rounds at most (1-5; default 3).' },
          model: {
            ...MODEL_PROP,
            description: 'Optional. OMIT for `gemini.testModel` (default Gemini 4 Neon (High)), not `gemini.model`. Gemini ids only: Claude ids are refused here. Must be an exact id (call gemini_models for the guide).',
          },
        },
        required: ['prompt', 'cwd', 'patch', 'testCommand'],
      },
      // No ctx.retry: a second run would execute the model's tests again.
      run: (args, ctx) => runGeminiTest(args, ctx),
    },
  ],
});
