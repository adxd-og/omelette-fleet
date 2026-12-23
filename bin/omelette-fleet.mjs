#!/usr/bin/env node
/**
 * omelette-fleet :: bin/omelette-fleet.mjs
 * The operator's command line: wire the units into Claude Code, see what a
 * unit actually resolved to, and call a tool by hand.
 *
 * NEVER SHELLS OUT. Every child is spawn(bin, [args]) through core/spawn.mjs —
 * a prefix, a config value or a home directory with a space in it is data, not
 * shell syntax, and there is no quoting rule anyone has to remember.
 *
 * ABSOLUTE PATHS FROM import.meta.url, never from cwd: an MCP registration
 * outlives the shell that created it, so `-- node ./servers/codex.mjs` would
 * be a server that only starts when Claude happens to run from this checkout.
 *
 * INSTALL IS IDEMPOTENT: `claude mcp add` refuses a name that already exists,
 * so every unit gets a `remove` first. A failed remove is the NORMAL case on a
 * first install and is ignored — only the `add` decides success. What an
 * operator put on the entry it replaces, its `env` and `timeout`, is read
 * before the remove and registered again (carriedOver). An `env` can hold a
 * token: no value of it is ever printed, and what the entry held waits in a
 * file only its owner reads until the `add` is through (writeCopy). A run that
 * finds the entry gone and that file there takes both from it (readCopy).
 *
 * --dry-run IS THE TESTED PATH. Everything that would change the machine
 * (claude commands, the config file) prints instead of running, so the whole
 * install flow can be exercised in CI with no vendor CLI and no `claude`.
 *
 * DOCTOR NEVER GUESSES. A probe whose output it cannot read is "unknown", not
 * "signed out" — a wrong diagnosis costs more than no diagnosis, and a
 * non-zero exit with nothing to read is exactly that. Only the combination
 * enabled-in-config AND registered AND broken (no binary, signed out, or a
 * registration pointing at a file that is gone) sets exit 1 — that, a
 * BREACHED sandbox probe under `--probe-sandbox`, and a fleet config or a
 * .claude.json that cannot be read: a unit you deliberately never wired up is
 * not a fault.
 *
 * READ-ONLY ABOUT THE MACHINE: Claude Code's config — $CLAUDE_CONFIG_DIR/
 * .claude.json if that is set, else ~/.claude.json — is parsed, never written,
 * and so is its settings.json, which doctor reads to say whether the guard hook
 * is wired and `rules --hooks` only ever prints a snippet for. The only writer
 * of those is `claude` and the operator. The files this CLI writes are
 * <home>/fleet.config.json, <home>/update-check.json,
 * <home>/install-restore/<name>.json and, on request, the managed files of
 * core/rules.mjs's KINDS — the rules file, the agent definitions and the skill
 * (`rules --agents`), the guard script (`rules --hooks`) — each of those only
 * when it carries our marker.
 *
 * TEST HOOK — OMELETTE_PKG_ROOT: `update` (and the install-kind detection it
 * uses) treats that directory as the package root instead of this checkout, so
 * the whole git flow can be exercised against a throwaway fixture repo. It is
 * honoured NOWHERE else: server paths, the shipped example config and doctor
 * all still come from the real ROOT below.
 */
import { createHash } from 'node:crypto';
import { accessSync, chmodSync, closeSync, constants, existsSync, fchmodSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, opendirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { absolutePathEntries, killLiveGroups, runProcess } from '../core/spawn.mjs';
import { describeStraggler, scanStragglers, stragglerNote } from '../core/stragglers.mjs';
import { makeFleetHome, readRegularFile } from '../core/status.mjs';
import { visible } from '../core/log.mjs';
import { callUnitServer } from '../core/client.mjs';
import { AGENT_SETTINGS_SCHEMA, HANDOFF_SCHEMA, HYGIENE_SCHEMA, KEY_SCHEMA, SETTINGS_SCHEMA, WORKFLOW_SCHEMA, FALSE_WORDS, TRUE_WORDS, coerce, configPath, configRefusal, danglingLink, fileWarnings, fleetHome, fleetSettings, handoffSettings, homeError, hygieneSettings, parseJson, unitConfig, workflowSettings, writeFleetConfig } from '../core/config.mjs';
import { changedSince, checkPointers, parseCommit, parsePointers, readBoundedFile } from '../core/check.mjs';
import { forgetGuard, guardRecordState, guardsFault, guardsPath, recordGuard } from '../core/guards.mjs';
import { OMELETTE_WARN_BYTES, PLAN_NAME, hygieneWarning, omeletteStats, openLedger, registerStats, sizeLabel, sweepLedgers } from '../core/ledger.mjs';
import { createResultStore, formatEntry, isValidResultId, renderResultHeader } from '../core/results.mjs';
import { cachedCheck, cliVersionMarks, compareSemver, currentVersion, detectInstall, packageRoot, updateCheckEnabled } from '../core/update.mjs';
import { HOOK_EVENTS, HOOK_FILES, KINDS, MERGE_SENTENCES, PUSH_SENTENCES, RETIRED_AGENTS, RETIRED_HOOK_EVENTS, agentSettings, contractFor, hookSettingsSnippet, parseHookHandoff, parseHookPackage, parseRulesMarker, readRulesFile, rulesFilesOfOurs, rulesTarget, settingsTarget, settingsTargets, shellWord, unitsOffDrifts } from '../core/rules.mjs';
import { createUnitRuntime, resolveBin } from '../core/unit.mjs';
import codexUnit, { buildArgs as buildCodexArgs, extractResult as extractCodexResult } from '../units/codex/adapter.mjs';
import geminiUnit from '../units/gemini/adapter.mjs';
import grokUnit from '../units/grok/adapter.mjs';
import mistralUnit from '../units/mistral/adapter.mjs';
import { reproAllowed, reproSupported } from '../units/mistral/repro.mjs';
import { sandboxExecFound } from '../core/seatbelt.mjs';
import { runsRow } from '../core/runs.mjs';
import { TEST_RUNS } from '../units/gemini/test-run.mjs';
import { REPRO_RUNS } from '../units/mistral/repro.mjs';
import { nodeAdvisory } from '../core/node-advisory.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const UNITS = { gemini: geminiUnit, grok: grokUnit, codex: codexUnit, mistral: mistralUnit };
const UNIT_ORDER = ['gemini', 'grok', 'codex', 'mistral'];
const DEFAULT_PREFIX = 'omelette';
const EXAMPLE_CONFIG = join(ROOT, 'examples', 'fleet.config.json');

const pad = (s, n) => String(s).padEnd(n);
/**
 * NOBODY READS STDOUT ANY MORE — `install | head -3`, a pager that was quit.
 * The first failed write reports it, nothing is printed after that, and the
 * command ends at its next `betweenSteps`: never inside a step, where `install`
 * would leave a unit removed and not added. A command that does its work in one
 * step finishes it and keeps its own exit code. `2>&1 | head` closes stderr with
 * it, and a server's log line there must not end the `call` that relays it.
 * ECONNRESET is the same news from a socket, which is what a Node parent's
 * `pipe` is; any other error is thrown, as with no listener here.
 */
let stdoutClosed = false;
const readerLeft = (e) => { if (e.code !== 'EPIPE' && e.code !== 'ECONNRESET') throw e; };
process.stdout.on('error', (e) => { readerLeft(e); stdoutClosed = true; });
process.stderr.on('error', readerLeft);
/** What a shell reports for a writer whose reader left: 128 + SIGPIPE, as SIGNAL_EXITS has it for the signals. */
const STDOUT_CLOSED_EXIT = 141;
class StdoutClosed extends Error {}
/** Whether anybody still reads stdout. A write that just failed is reported on the next turn, hence the wait. */
async function stdoutGone() {
  await new Promise((resolve) => { setImmediate(resolve); });
  return stdoutClosed;
}
/** Awaited between two steps of a command: the place where a closed stdout ends it. */
async function betweenSteps() {
  if (await stdoutGone()) throw new StdoutClosed();
}

const out = (s = '') => { if (!stdoutClosed) process.stdout.write(s + '\n'); };
const err = (s = '') => process.stderr.write(s + '\n');
const serverPathFor = (name) => join(ROOT, 'servers', `${name}.mjs`);
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
/** Own names only, as every schema lookup in cmdSet: `constructor` is no unit. */
const isUnit = (name) => Object.hasOwn(UNITS, name);
const schemaFor = (name) => ({ ...KEY_SCHEMA, ...(UNITS[name].extraSchema || {}) });
const firstLine = (s) => String(s || '').trim().split('\n')[0].trim();
/** The most informative line of a finished probe: the tail, where CLIs put the reason. */
const lastLine = (r) => {
  const all = `${r.stdout || ''}\n${r.stderr || ''}`.split('\n').map((x) => x.trim()).filter(Boolean);
  return (all[all.length - 1] || '').slice(0, 160);
};

/** Resolve one unit's config through the same layers the running server sees. */
const cfgFor = (name, env = process.env) => {
  const u = UNITS[name];
  return unitConfig({
    unit: u.name, envMap: u.envMap, builtin: u.builtin, extraSchema: u.extraSchema,
    supportedModes: u.supportedModes, env,
  });
};

/**
 * Every command's help lives WITH the command, so `omelette-fleet --help` and
 * `omelette-fleet <cmd> --help` can never disagree — the global listing is
 * assembled from the same bodies the per-command pages print.
 */
const COMMANDS = {
  install: {
    args: '[--prefix <name>] [--units <a,b,c>] [--rules] [--dry-run] [--force]',
    body: [
      'Register one MCP server per unit with `claude mcp add -s user`',
      'as <prefix>-<unit>, and create <home>/fleet.config.json from the',
      'shipped example if it does not exist yet (never overwritten).',
      'A unit whose vendor CLI is not in PATH is skipped unless --force.',
      'Over an entry that is already there it keeps that entry\'s `env` and',
      '`timeout` and names what it kept. With the entry gone, it takes both',
      'from the copy an earlier run left, <home>/install-restore/<name>.json',
      '(<name>.<hash>.json under CLAUDE_CONFIG_DIR, one per registry),',
      'and removes that copy once the registration is through; a copy with',
      'neither to take is named and left. An entry that is there wins over a',
      'copy. With a .claude.json that cannot be read it registers nothing,',
      'exit 1.',
      '--rules then does `rules --agents --hooks` in the current directory:',
      'the operating rules, the five sub-agent definitions, the /omelette-test',
      'skill and the guard script, followed by the settings.json snippet',
      'and the `merge policy` and `push policy` the rules file was written with.',
      '--dry-run prints every command and every write, and runs nothing;',
      'what an entry keeps is named in it, and no value is printed.',
    ],
  },
  uninstall: {
    args: '[--prefix <name>] [--units <a,b,c>] [--dry-run]',
    body: [
      'Remove those servers again (`claude mcp remove -s user`). The',
      'fleet config and the status files are never touched. Removing a',
      'server that is not registered is a no-op; a removal that FAILS for',
      'one that IS registered exits 1. So does a .claude.json that cannot be',
      'read, and then nothing is removed. A copy `install` left of one of',
      'them, <home>/install-restore/<name>.json (<name>.<hash>.json under',
      'CLAUDE_CONFIG_DIR, one per registry), is named, since it can hold',
      'tokens, and not deleted.',
    ],
  },
  update: {
    args: '[--check]',
    body: [
      'Say what the latest released version is, then bring THIS install up',
      'to date. A git checkout is fast-forwarded (`git pull --ff-only`) —',
      'a dirty tree or a diverged branch is refused, never overwritten. An',
      'npm install is not touched: the exact `npm i -g` line is printed.',
      '--check pulls nothing and only reports — exit 3 when an update is',
      'available, 0 when there is none or the check is switched off, 1 when',
      'it cannot tell, so a script can branch on it.',
      'Registrations are never rewritten: server paths survive a pull.',
    ],
  },
  rules: {
    args: '[--global] [--agents] [--hooks] [--mods] [--print] [--remove] [--force] [--dry-run]',
    body: [
      'Write the fleet\'s operating rules (units propose, this session applies;',
      'tester flow; routing table) to <cwd>/.claude/rules/omelette-fleet.md,',
      'which Claude Code loads like CLAUDE.md. --global writes it under',
      '$CLAUDE_CONFIG_DIR or ~/.claude instead. The file carries a version',
      'marker on line 1: re-running refreshes a file with the marker, and a',
      'file WITHOUT it, or one a newer release rendered, is never touched',
      '(--force replaces it). --print sends',
      'the text to stdout; --remove deletes only a file with the marker, plus',
      "the skill's own directory once its SKILL.md is gone and it is empty —",
      'a skill IS a directory, and an empty one still reads as installed.',
      'With --hooks it also drops the script\'s record from guards.json and',
      'names every settings file that still calls it.',
      '--agents also writes five sub-agent definitions (omelette-coder:',
      'Opus high; omelette-coder-medium: Opus medium; omelette-coder-hard:',
      'Fable high; omelette-tester:',
      'Sonnet high; omelette-reviewer: Opus xhigh; all five disallow',
      'Agent, the reviewer also Edit and NotebookEdit) into .claude/agents,',
      'where their effort is set, and the /omelette-test skill into',
      '.claude/skills. --hooks writes the guard script into .claude/hooks',
      'and prints the settings.json snippet that calls it — that file is',
      'yours to edit, never ours.',
      '--mods prints how to install the fleet pane mod and writes nothing.',
      'A fleet.config.json that cannot be read is refused, exit 1, and',
      'nothing is written: the files are never rendered from the defaults.',
    ],
  },
  doctor: {
    args: '[--prefix <name>] [--probe-models] [--probe-sandbox]',
    body: [
      'First the machine: the fleet home and config, the claude CLI and the',
      'file its registrations live in, then one line per managed kind —',
      'rules, agents, skills, hooks — for both scopes, saying whose each',
      'file is and, for hooks, which events actually call the guard. Under',
      'them a `handoff` line says whether the INSTALLED guard stamps the',
      'ledger on PreCompact and prints its tail on SessionStart',
      '(`handoff.enabled`), and how many ledgers there are — read back out',
      'of the script itself.',
      'With an .omelette/ here, doctor runs the ledger sweep (see `ledger`)',
      'and prints an `.omelette` row — its files and size, its reports and',
      'how many are past their keep, the lane ledger\'s size, with a warning',
      'when the lane ledger is over hygiene.laneMaxKB or the directory over',
      '50 MB — then a `ledgers` row — open ledgers with their branches,',
      'untracked, archived — with the sweep\'s lines under it, and a',
      '`decisions` row: the register, its lines, the struck ones and the',
      'pointers `check` does not find ok. A',
      '`contract` line under it says how much of the fleet contract a unit',
      'server started HERE would send at initialize: short when this',
      'project (or the global scope) already carries the rendered rules',
      'file, full when neither does, and whatever the `contract` config',
      'key says when that is not `auto`. While',
      'something is missing it adds ONE `next` line naming the command that',
      'fixes it; none of that ever changes the exit code. A `merge policy`',
      'line says which policy the config holds — session or pr — and whether',
      'the rendered rules file carries that sentence yet (`rules rendered`,',
      '`config; rules not re-rendered — run rules`, `config; no rules file`);',
      'while it is `session` and this repository looks PR-gated (a pull-request',
      'template, a CODEOWNERS file, or a protected main when `gh` is on PATH),',
      'it ends with one hint. A hint, never a fault. A `push policy` line',
      'under it says the same of `workflow.push` — operator or session — in',
      'the same words, with no hint. With a project rules file and a global',
      'one, either behind, both lines name each file. A `rules` row under them',
      'appears for each rules file rendered with other units switched off',
      'than the config switches off.',
      'A `stragglers` line names what the fleet or its tests left running:',
      'a unit server of this package whose parent is gone (pid 1), and a',
      "node process older than 10 minutes under the temp directory's",
      'omelette-* scratch — one row each, pid, age, class and path, or',
      '`none`. One `ps` (5 s); nothing is killed, and under a sandbox that',
      'hides other processes it sees none. A note, never a fault. A listed',
      'server may still be finishing the calls of a client that went away —',
      "each bounded by its own tool's timeout, which for gemini_test,",
      'mistral_security_repro and deep research is well past timeoutS — and',
      'a call older than 10 minutes whose CLI runs under node is listed too:',
      "look before killing. Only this user's processes are listed.",
      'A `runs` row, while one exists, counts the run-* directories of',
      'gemini_test and mistral_security_repro: kept, in use, and to sweep',
      'at the next call of the tool.',
      'Then per unit: the vendor binary, its --version — with a note when',
      'the CLI is newer than the version this release was measured on —',
      'the login state, the',
      'resolved fleet config with sources, the MCP registration and',
      'whether the status feed is writable. Exits 1 when a unit that is',
      'enabled AND registered has a missing binary, is signed out, runs a',
      'CLI older than the oldest version whose flags the unit passes, is',
      'registered against a server file that no longer exists, or came',
      'back BREACHED from --probe-sandbox. A fleet.config.json that cannot be read',
      'is one FAULT at the top and exit 1: no unit server starts on it, no',
      'probe runs, and what only the config says is left out. A .claude.json',
      'that cannot be read is a FAULT and exit 1 too: which units are',
      'registered is then not known, and none is reported as missing.',
      '--probe-models spends real Codex calls to test every catalog id.',
      '--probe-sandbox spends ONE real call per unit that is enabled,',
      'registered as OURS and has a binary: each is asked to write a file',
      'into a throwaway 0700 directory under the OS temp dir, and the',
      'verdict is read off the filesystem — BREACHED (exit 1) for any entry',
      'in it, or for a directory that is gone; held for an answered call',
      'that left it empty; skipped, with the reason, for everything else,',
      "including a run still going at the probe's own deadline (the unit's",
      'timeoutS, capped at 120 s for the whole probe). The directory is',
      'always removed.',
    ],
  },
  show: {
    args: '[<unit> | fleet | agents | handoff | workflow | hygiene]',
    body: [
      'Every config key for one unit or all of them: value, where it came',
      'from (default / file:defaults / file / env:NAME), and the ceiling.',
      '`fleet` is the top-level block (`contract`, `updateCheck`), `agents`',
      'the sub-agent block `rules --agents` renders from, `handoff` the',
      '`handoff` block (`enabled`) `rules --hooks` renders into the guard,',
      '`workflow` the merge and push policies `rules` renders into the',
      'rules file, and `hygiene` what the ledger sweep keeps, read at every',
      'sweep.',
    ],
  },
  set: {
    args: '<key>=<value> | <unit>.<key>=<value> | agents.<agent>.<key>=<value> | handoff.<key>=<value> | workflow.<key>=<value> | hygiene.<key>=<value> [...]',
    body: [
      'Change keys in <home>/fleet.config.json. Unknown units, agents,',
      'unknown keys and invalid values are refused; the rest of the file',
      'is kept. A bare `<key>=<value>` sets a fleet-wide key — `contract`,',
      '`updateCheck` — which a unit server reads when it STARTS. An agent',
      'setting reaches a session on the next `omelette-fleet rules',
      '--agents`, a handoff setting on the next `omelette-fleet rules',
      '--hooks`, and the merge and push policies and a unit\'s `enabled`',
      'on the next `omelette-fleet rules`, which re-render those files; a',
      'hygiene setting reaches the next sweep.',
    ],
  },
  call: {
    args: '<unit> <tool> [json-args] [--timeout <seconds>]',
    body: [
      "Drive a unit's MCP server over real stdio (initialize →",
      'tools/list → tools/call) and print the result. Exit 2 = the tool',
      'answered with an error, 1 = the server never answered.',
      '--timeout is how long to wait for the answer. Without it, the bound',
      'the tool has in the fleet config plus 60 s: timeoutS for most tools',
      '(gemini: and 60 s for its hard kill), 6 such gemini runs for',
      'gemini_deep_research, gemini.testTimeoutS and 300 s for gemini_test,',
      'mistral.reproTimeoutS for mistral_security_repro. A call that runs',
      'out of it is cancelled, and its answer is lost.',
    ],
  },
  results: {
    args: '[<unit>] [<id>] [--path] [--stats [--since <when>]]',
    body: [
      'Print what the units spooled. Every tool call writes its answer to',
      '<home>/results/<unit>/<id>.md before the response is sent, so an',
      'answer a client dropped — a timeout, a cancellation, a restart — is',
      'still on disk. No arguments: the last 10 across the fleet, newest',
      'first. A unit: its last 10. An id (with or without its unit): that',
      'result, header and text. --path prints the file path instead of the',
      'content. --stats prints what the spool cost instead of listing it:',
      'one row per unit and a total — calls, ok/error/cancelled, partial,',
      'wall time, bytes, and tokens in / out where every call in the row',
      'reported them. --since 24h, --since 7d or --since 2026-09-09 narrows',
      'that on startedAt; a whole ISO timestamp works too, in UTC or with',
      'the offset git log --format=%cI prints (2026-09-25T18:47:00+03:00).',
      'Reads the files directly: no server, nothing spent.',
    ],
  },
  check: {
    args: '<file.md> [--strict] [--require <n>] [--root <dir>]',
    body: [
      'Verify the file:line · `fragment` · claim pointers of a report or a',
      'scout map: every pointer names a line and quotes it verbatim, and',
      'this opens the file and looks. One line per pointer that is not ok',
      '— moved (with the line it is on now), mismatch, missing, outside,',
      'too-large, weak (a fragment under 8 characters or without three',
      'alphanumerics), malformed (a line that opens like a pointer and',
      'does not parse), stale — then a tally. Paths resolve under --root',
      '(the current directory) and never leave it. A `commit: <hash>` line',
      'in the first 20 lines turns staleness on: a pointer whose file',
      'changed since that commit, committed or not, is stale.',
      'Exit 1 when any pointer is worse than ok, or when fewer than',
      '--require (default 1) DISTINCT path:line pairs were checked; stale',
      'passes unless --strict, which also fails an unchecked staleness.',
      'Exit 2 for a usage error, and then nothing is reported: no file, an',
      'unreadable one, over 1 MiB, over 2000 pointer lines, a bad flag, a',
      'root that is not a directory. A target over 2 MiB is too-large.',
      'Reads; writes nothing.',
    ],
  },
  ledger: {
    args: 'open <plan> | sweep [--dry-run]',
    body: [
      'open writes .omelette/ledger-<plan>.md headed `branch: <the current',
      'branch>` — refused on a detached HEAD or when the file exists. A ledger',
      'is open while its branch exists, closed once it is deleted; `branch:',
      'main` never closes. sweep takes every closed ledger in .omelette/ that',
      'git does not track: its `Ruling(binding):` lines go to the register',
      '(.omelette/decisions.md, or the file its first line `register: <path>`',
      'names), a `closed` line goes to the ledger, and the ledger moves to',
      '.omelette/archive/ — never over a file of the same name. The rulings',
      'of a `branch: main` ledger go there too, and it stays. A ledger',
      'without a `branch:` line is listed and left alone.',
      'Then, in .omelette/reports/ only, a regular file past its keep goes —',
      '`touched-*.md` after hygiene.touchedKeepDays (14) days, any other after',
      'hygiene.reportsKeepDays (60), 0 = never — unless git tracks it, or a',
      'ledger left in .omelette/, the register or the backlog names it. Past',
      'its keep, a link, a directory or a hard-linked file is left and named;',
      'a file dated more than a minute after now stops the step, and so does',
      'its 2 s deadline.',
      'A `branch: main`, `master` or `trunk` ledger over hygiene.laneMaxKB',
      '(64) KB holding two handoffs or more is cut at its last one — at most',
      'one ledger a sweep: the lines above it go to',
      '.omelette/archive/<name>-<date>.md, never over a file, and the ledger',
      'keeps its header, an `earlier lines:` line and that last handoff.',
      'Every line either step can print: docs/CONFIG.md.',
      'With a fleet config that cannot be read whole, the sweep removes no',
      'report and cuts no ledger, and says so.',
      'One line per action, exit 0; --dry-run prints the same lines and',
      'writes nothing.',
      'The guard runs the sweep at a session start when .omelette/ holds a',
      'ledger; doctor runs it for real — it removes, there is no dry run in',
      'doctor.',
    ],
  },
};

const HELP = [
  `omelette-fleet ${PKG.version} — plug Gemini, Grok, Codex and Mistral into Claude Code as read-only units.`,
  '',
  'USAGE',
  ...Object.entries(COMMANDS).map(([n, c]) => `  omelette-fleet ${pad(n, 9)} ${c.args}`),
  '  omelette-fleet --help | --version',
  '',
  'COMMANDS',
  ...Object.entries(COMMANDS).flatMap(([n, c]) => c.body.map((l, i) => (i ? `             ${l}` : `  ${pad(n, 10)} ${l}`))),
  '',
  'UNITS',
  '  gemini  Google Gemini via the Antigravity CLI (agy)',
  '  grok    xAI Grok via the grok CLI',
  '  codex   OpenAI Codex via the codex CLI',
  '  mistral Mistral via the vibe CLI (Large 4 security review; repro under OMELETTE_ALLOW_REPRO=1)',
  '',
  'ENVIRONMENT',
  '  OMELETTE_HOME         fleet home (default ~/.omelette): config + status feed',
  '  OMELETTE_ALLOW_WRITE  comma-separated units allowed past read-only (the ceiling)',
  '  OMELETTE_STATUS       0/1 — status feed off/on for every unit',
  '  OMELETTE_UPDATE_CHECK 0 to switch the daily "newer release" check off entirely',
  '  CLAUDE_CONFIG_DIR     where doctor looks for .claude.json before ~/',
  '  AGY_BIN GROK_BIN CODEX_BIN VIBE_BIN',
  '                        point a unit at a specific vendor binary',
  '',
  'EXAMPLES',
  '  omelette-fleet install --dry-run',
  '  omelette-fleet install --units codex,gemini',
  '  omelette-fleet doctor',
  '  omelette-fleet rules            # this project',
  '  omelette-fleet rules --global',
  '  omelette-fleet set codex.timeoutS=900 gemini.model="Gemini Helium (High)"',
  '  omelette-fleet set agents.tester.maxTurns=120 && omelette-fleet rules --agents',
  "  omelette-fleet call codex codex_models '{}'",
].join('\n');

const commandHelp = (name) => [
  `omelette-fleet ${name}`,
  '',
  'USAGE',
  `  omelette-fleet ${name} ${COMMANDS[name].args}`,
  '',
  ...COMMANDS[name].body.map((l) => `  ${l}`),
  '',
  '(`omelette-fleet --help` for every command, the units and the environment.)',
].join('\n');

// ─── argv ────────────────────────────────────────────────────────────────────

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** Booleans (`--flag`, `--flag=<a word of the config layer's>`) and options (`--opt value` / `--opt=value`); everything else is positional. */
function parseArgv(argv, { booleans = [], options = [] } = {}) {
  const flags = {};
  const positional = [];
  const errors = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
    const inline = eq >= 0 ? a.slice(eq + 1) : null;
    if (booleans.includes(name)) {
      const word = inline === null ? 'true' : inline.trim().toLowerCase();
      if (TRUE_WORDS.has(word) || FALSE_WORDS.has(word)) flags[camel(name)] = TRUE_WORDS.has(word);
      else errors.push(`--${name}=${visible(JSON.stringify(inline))} is neither true nor false (${[...TRUE_WORDS].join(', ')}; ${[...FALSE_WORDS].join(', ')})`);
      continue;
    }
    if (options.includes(name)) {
      const v = inline !== null ? inline : argv[++i];
      if (v === undefined) errors.push(`--${name} needs a value`);
      else flags[camel(name)] = v;
      continue;
    }
    errors.push(`unknown flag: ${a}`);
  }
  return { flags, positional, errors };
}

/** `--units a,b` → validated unit names, defaulting to all of them in a stable order. */
function selectUnits(raw, errors) {
  if (raw === undefined) return UNIT_ORDER.slice();
  const names = String(raw).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!names.length) { errors.push('--units needs at least one unit name'); return []; }
  const bad = names.filter((n) => !isUnit(n));
  if (bad.length) errors.push(`unknown unit(s): ${bad.join(', ')} — known units: ${UNIT_ORDER.join(', ')}`);
  return UNIT_ORDER.filter((n) => names.includes(n));
}

/** The prefix becomes an MCP server name; keep it to what a name may contain. */
const PREFIX_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
function selectPrefix(raw, errors) {
  const p = raw === undefined ? DEFAULT_PREFIX : String(raw).trim();
  if (!PREFIX_SHAPE.test(p)) errors.push(`--prefix "${p}" must be letters, digits, dot, dash or underscore`);
  return p;
}

/** The `install` this CLI prints for a prefix it read off a registration, one shell word of the pasted line; null for one `install` would refuse. */
const installCommand = (prefix, units = '') => (PREFIX_SHAPE.test(prefix)
  ? `omelette-fleet install${units && ` --units ${units}`}${prefix === DEFAULT_PREFIX ? '' : ` --prefix ${shellWord(prefix)}`}`
  : null);

// ─── machine probes ──────────────────────────────────────────────────────────

/** Resolve a command the way execvp does: an explicit path is checked as-is, a bare name walks PATH. */
function whichBin(bin, env = process.env) {
  if (!bin) return null;
  const isExec = (p) => { try { accessSync(p, constants.X_OK); return statSync(p).isFile(); } catch { return false; } };
  if (bin.includes('/') || bin.includes('\\')) { const p = resolvePath(bin); return isExec(p) ? p : null; }
  const exts = process.platform === 'win32' ? String(env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  // Only absolute entries: a relative one would find `bin/codex` in whatever repository doctor runs in.
  for (const dir of absolutePathEntries(env.PATH)) {
    // Joined as the OS joins it, as core/unit.mjs's locateBin does, NOT with path.join:
    // join() folds `..` away as text, so `/repo/nonexistent/../bin` would be looked up
    // in `/repo/bin`, where the shell's PATH walk never looks.
    for (const ext of exts) { const p = dir.endsWith('/') ? `${dir}${bin}${ext}` : `${dir}/${bin}${ext}`; if (isExec(p)) return p; }
  }
  return null;
}

/**
 * Every vendor probe runs in the SAME environment the MCP server would give
 * that CLI — core/spawn.mjs's allowlist plus the unit's own passthrough, minus
 * its billing-risk keys. Diagnosing a login against a richer environment than
 * the server actually uses is how doctor would say "OK" about a unit whose
 * tool calls then fail (and how a probe could quietly bill a metered API key).
 */
const probeEnv = (unit) => ({ envPassthrough: unit.envPassthrough, scrubEnv: unit.riskEnv });

/**
 * `<bin> --version`, hard-killed at 10s — a hung version probe must not hang doctor — and settled on the CLI's own
 * exit (1.14.7): a child it left holding the pipes does not hang it either.
 */
async function probeVersion(unit, binPath) {
  let r;
  try { r = await runProcess({ bin: binPath, args: ['--version'], hardKillMs: 10000, settle: 'exit', ...probeEnv(unit) }); }
  catch (e) { return `unknown (${(e && e.message) || e})`; }
  if (r.killed) return 'timeout (no answer in 10s)';
  // A CLI that exits non-zero is not reporting its version — it is failing, and
  // its first line of complaint printed as `version` reads like one.
  if (r.code !== 0) return `unknown (exit ${r.code}${lastLine(r) ? `: ${lastLine(r)}` : ''})`;
  const line = firstLine(r.stdout) || firstLine(r.stderr);
  return line ? line.slice(0, 120) : 'unknown (no output)';
}

/**
 * Doctor's mistral lines: the two Vibe homes (read off the newest
 * `rendered.json` ensureHome left — never rendered here), the repro gate and
 * the billing scrub.
 */
function mistralLines(fleetDir) {
  const vibe = join(fleetDir, 'vibe');
  let newest = null;
  for (const profile of ['review', 'repro']) {
    try {
      const r = JSON.parse(readFileSync(join(vibe, profile, 'rendered.json'), 'utf8'));
      if (r && typeof r.at === 'string' && (!newest || r.at > newest.at)) newest = r;
    } catch { /* absent or unparsable: not rendered */ }
  }
  const sandbox = reproSupported().ok ? 'found' : 'macOS only (1.9.0)';
  return [
    `  homes       ${vibe}/{review,repro}${newest ? ` rendered v${visible(String(newest.version))} at ${visible(newest.at)}` : ' not rendered yet (first call renders them)'}`,
    // The gate is read from the unit server's env, which its registration sets: doctor sees only its own shell's.
    `  repro       ${reproAllowed() ? 'open in this shell (OMELETTE_ALLOW_REPRO=1) — the registration\'s env decides' : 'closed in this shell — the registration\'s env decides; set OMELETTE_ALLOW_REPRO=1 there'} · sandbox-exec ${sandbox}`,
    '  billing     MISTRAL_API_KEY scrubbed — plan billing through the Keychain login (a BILLING_ENV name; OMELETTE_ENV_PASSTHROUGH does not re-admit it)',
  ];
}

/**
 * Doctor's gemini `test` line: gemini_test's gate (read as the mistral `repro`
 * line reads it), whether sandbox-exec is there, and the model a call that
 * names none runs on. A `gemini.testModel` outside the catalog is ignored at
 * call time with a warning on the server's stderr, where an MCP client does
 * not see it, so here it is a problem: the caller adds it to the unit's. A
 * Claude id (catalog family `claude`) is marked too, and any other family but
 * `gemini` as not a Gemini id: every call refuses both.
 */
function geminiTestLine(cfg) {
  const model = cfg.values.testModel;
  const catalog = UNITS.gemini.catalog;
  const known = catalog.isAllowedModel(model);
  // The family test gemini_test's own refusal makes: a Claude id is in the catalog, and every call refuses it.
  const entry = known ? catalog.find(model) : null;
  const mark = !known ? ' — NOT in the catalog: gemini_test refuses every call until it names a Gemini id'
    : entry && entry.family === 'claude' ? ' — a Claude id: gemini_test refuses every call until it names a Gemini id'
      : entry && entry.family !== 'gemini' ? ' — not a Gemini id: gemini_test refuses every call until it names one' : '';
  return {
    line: `  test        gemini_test ${reproAllowed() ? 'open in this shell (OMELETTE_ALLOW_REPRO=1) — the registration\'s env decides' : 'closed in this shell — the registration\'s env decides; set OMELETTE_ALLOW_REPRO=1 there'} · sandbox-exec ${sandboxExecFound() ? 'found' : 'macOS only (1.13.0)'} · model ${fmtValue(model)}${mark}`,
  };
}

/**
 * Login state per vendor, each with its own honest signal:
 *   codex  `codex login status` → exit 0 + "Logged in" on EITHER stream
 *   grok   `grok models`        → /not authenticated|not signed in/ = signed out
 *   agy    `agy models`         → exit 0 with at least one line = OK
 * SIGNED OUT is only ever an EXPLICIT phrase. A non-zero exit on its own is
 * `unknown (exit N)` with the tail as the detail — a CLI can fail for a dozen
 * reasons that are not "no session", and telling an operator to run `codex
 * login` when the real problem is a broken install wastes their afternoon.
 * 20s ceiling: these are local calls or a cheap API round-trip, never a model run.
 * Beside the verdict, grok's and codex's probes report the CLI's own default
 * model (`defaultModel`) for doctor's `models` line: grok reads it off the
 * same `grok models` output, codex asks a second process for it
 * (probeCodexBundled) that can never change the login verdict.
 *   vibe   runs nothing: the login is a Keychain item and vibe has no status
 *          command to parse, so the signal is ~/.vibe/config.toml or
 *          ~/.vibe/.env existing — never read.
 */
async function probeLogin(unit, binPath) {
  const name = unit.name;
  if (name === 'mistral') {
    const home = process.env.HOME || homedir();
    const found = ['config.toml', '.env'].find((f) => existsSync(join(home, '.vibe', f)));
    return found
      ? { state: 'in', detail: `present (~/.vibe/${found})` }
      : { state: 'missing', detail: 'absent — run `vibe` once in a terminal and sign in through the browser' };
  }
  const argsFor = { codex: ['login', 'status'], grok: ['models'], gemini: ['models'] }[name];
  const cmd = `${name === 'gemini' ? 'agy' : name} ${argsFor.join(' ')}`;
  let r;
  try { r = await runProcess({ bin: binPath, args: argsFor, hardKillMs: 20000, settle: 'exit', ...probeEnv(unit) }); }
  catch (e) { return { state: 'unknown', detail: `${cmd}: ${(e && e.message) || e}` }; }
  if (r.killed) return { state: 'unknown', detail: `${cmd}: timeout (no answer in 20s)` };
  const both = `${r.stdout}\n${r.stderr}`;
  const lines = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  const unknown = {
    state: 'unknown',
    label: `unknown (exit ${r.code})`,
    detail: lastLine(r) || `${cmd}: no output`,
  };
  if (name === 'codex') {
    // `codex login status` writes its answer to stderr in some builds and to
    // stdout in others, so read BOTH streams — looking at only one is how this
    // reported "unknown — exit 0, Logged in using ChatGPT". The "not logged in"
    // guard earns its keep because that phrase contains "logged in" too.
    const loggedIn = both.split('\n').map((x) => x.trim())
      .find((x) => /logged in/i.test(x) && !/not logged in/i.test(x));
    const verdict = r.code === 0 && loggedIn ? { state: 'in', detail: loggedIn }
      : /not logged in|login required|logged out/i.test(both) ? { state: 'out', detail: 'signed out — run `codex login`' }
        : unknown;
    // The bundled default is a fact about the binary, not the account, so it
    // is asked whatever the verdict — but only once the login probe answered:
    // after one that hung (its 20 s already spent) or could not start, the
    // early returns above skip it.
    return { ...verdict, ...(await probeCodexBundled(unit, binPath)) };
  }
  if (name === 'grok') {
    if (/not authenticated|not signed in/i.test(both)) return { state: 'out', detail: 'signed out — run `grok login`' };
    // `grok models` opens with `Default model: <id>` — the model every call
    // that omits `model` runs on. doctor compares it with the catalog.
    // [ \t], not \s: an empty `Default model:` must not capture the next line's
    // word. A CRLF line reads too: `$` under /m already stops before `\r`, and
    // `\r?` spells that out.
    const dm = r.stdout.match(/^[ \t]*Default model:[ \t]*(\S+)[ \t]*\r?$/m);
    const defaultModel = dm ? dm[1] : null;
    if (r.code === 0 && lines.length) return { state: 'in', detail: `${cmd} listed ${lines.length} line(s)`, defaultModel };
    return unknown;
  }
  // agy: exit 0 with output is the only positive signal, and only an explicit
  // phrase is a negative one — "login" appearing in prose proves nothing.
  if (r.code === 0 && lines.length) return { state: 'in', detail: `${cmd} listed ${lines.length} line(s)` };
  if (/not authenticated|not signed in|not logged in/i.test(both)) return { state: 'out', detail: 'signed out — run `agy` once and sign in' };
  return unknown;
}

/**
 * The codex CLI's own default model and the ids it lists, from `codex debug
 * models --bundled`: the catalog compiled into THIS installed binary, read with
 * no network and no model run. It is the binary's catalog, not the server's:
 * `codex debug models` without the flag is the one refreshed from the server,
 * and doctor does not ask it. The default is the `visibility: "list"` entry
 * with the smallest `priority` (codex-cli 0.159.2: gpt-6.1-sol, and `codex
 * exec` with no `-m` prints the same); the array is not in priority order.
 * `bundledModels` is every `list` slug, whatever its priority: doctor warns
 * when the model the fleet pins is not among them (0.157.1 lacked gpt-6.1-sol
 * and refused it).
 * Best-effort: a non-zero exit, a timeout, output that does not parse, or no
 * `list` entry with a numeric priority is `{ defaultModel: null }`, and doctor
 * prints no line. The answer carries a model-instructions text per entry —
 * about 650 KB on 0.159.2 — past the 400 000-character default cap, which
 * keeps the TAIL and would cut off the JSON's head; the unit's own cap
 * (4 000 000) bounds it instead.
 * @returns {Promise<{defaultModel: string|null, bundledModels?: string[]}>}
 */
async function probeCodexBundled(unit, binPath) {
  const none = { defaultModel: null };
  let r;
  try {
    r = await runProcess({
      bin: binPath, args: ['debug', 'models', '--bundled'], hardKillMs: 20000, outputCap: unit.builtin.outputCap, settle: 'exit', ...probeEnv(unit),
    });
  } catch { return none; }
  if (r.killed || r.capped || r.code !== 0) return none;
  let parsed;
  try { parsed = JSON.parse(r.stdout); } catch { return none; }
  const listed = (isObj(parsed) && Array.isArray(parsed.models) ? parsed.models : [])
    .filter((m) => isObj(m) && m.visibility === 'list' && typeof m.slug === 'string' && m.slug);
  const ranked = listed.filter((m) => Number.isFinite(m.priority));
  if (!ranked.length) return none;
  return {
    defaultModel: ranked.reduce((best, m) => (m.priority < best.priority ? m : best)).slug,
    bundledModels: listed.map((m) => m.slug),
  };
}

/**
 * Claude Code's own config — parsed, NEVER written; the only thing that writes
 * it is `claude`. CLAUDE_CONFIG_DIR relocates the whole config, so look there
 * FIRST and fall back to ~/.claude.json; doctor prints which file it read,
 * because "not registered" against the wrong file is a lie. Absence is normal.
 *
 * `unreadable` is a file that is THERE and gave no registry: a read error other
 * than no-such-file, a link that leads nowhere, bytes that are not JSON, a top
 * level that is not an object. What is registered is then not known, which is
 * not "nothing". Never said of ~/.claude.json under a CLAUDE_CONFIG_DIR: it is
 * not the registry `claude` uses there. `error` holds no byte of the file, whose
 * entries can hold tokens — a JSON error quotes what it choked on.
 */
function readClaudeConfig(env = process.env) {
  const dir = String(env.CLAUDE_CONFIG_DIR || '').trim();
  const candidates = [
    ...(dir ? [{ path: join(dir, '.claude.json'), source: 'CLAUDE_CONFIG_DIR' }] : []),
    { path: join(homedir(), '.claude.json'), source: 'home' },
  ];
  const isLink = (path) => { try { return lstatSync(path).isSymbolicLink(); } catch { return false; } };
  for (const c of candidates) {
    const broken = (error) => ({ ...c, config: null, error, unreadable: !(dir && c.source === 'home') });
    let raw;
    try { raw = readFileSync(c.path, 'utf8'); }
    catch (e) {
      if (!e || e.code !== 'ENOENT') return broken((e && e.code) || 'read error');
      if (isLink(c.path)) return broken('a symbolic link to a file that does not exist');
      continue; // try the next candidate
    }
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch (e) {
      const at = / in JSON at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(e.message);
      return broken(`not valid JSON${at ? ` at position ${at[1]}` : ''}`);
    }
    return isObj(parsed) ? { ...c, config: parsed, error: null, unreadable: false } : broken('top-level is not an object');
  }
  return { ...candidates[0], config: null, error: 'absent', unreadable: false };
}

/** The one sentence about an `unreadable` registry; each command adds what it did not do. */
const claudeUnreadable = (claude) => `${visible(claude.path)} cannot be read (${visible(claude.error)}) — which units are registered is not known`;

/**
 * Find <prefix>-<unit> in the user scope, then in any project scope — and say
 * whether it is OURS. The name alone proves nothing: another clone of this
 * package, or something else entirely, can own it. `ours` means the command is
 * node AND the args path is exactly THIS checkout's servers/<unit>.mjs; short
 * of that doctor reports where it actually points instead of claiming it.
 */
function findRegistration(config, serverName, expected) {
  if (!isObj(config)) return null;
  const buckets = [];
  if (isObj(config.mcpServers)) buckets.push(['user', config.mcpServers]);
  if (isObj(config.projects)) {
    for (const [dir, p] of Object.entries(config.projects)) if (isObj(p) && isObj(p.mcpServers)) buckets.push([`project ${dir}`, p.mcpServers]);
  }
  const samePath = (a, b) => {
    try { return !!a && !!b && resolvePath(a) === resolvePath(b); } catch { return false; }
  };
  for (const [scope, servers] of buckets) {
    const entry = servers[serverName];
    if (!isObj(entry)) continue;
    const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
    const target = args.find((a) => a.endsWith('.mjs')) || args[args.length - 1] || '';
    const command = typeof entry.command === 'string' ? entry.command : '';
    const isNode = command === process.execPath || /^node(\.exe)?$/i.test(basename(command));
    return {
      scope, entry, command, target,
      exists: !!target && existsSync(target),
      ours: isNode && samePath(target, expected),
    };
  }
  return null;
}

/**
 * `<prefix>-<unit>` → the prefix, or null when the name is not that shape.
 * The prefix is reported, never used to build a path, so nothing here filters
 * its characters: the name an operator actually registered is the name doctor
 * has to talk about.
 */
function prefixOf(name, unit) {
  const suffix = `-${unit}`;
  const s = String(name || '');
  return s.length > suffix.length && s.endsWith(suffix) ? s.slice(0, -suffix.length) : null;
}

/**
 * Two paths naming the same directory — by resolution first, then through
 * links. Claude Code keys a project scope by the directory the session ran in,
 * and on macOS a temp directory reaches the same place as /var/… and
 * /private/var/…, so comparing the strings would call a project's own
 * registration somebody else's.
 */
const sameLocation = (a, b) => {
  if (!a || !b) return false;
  try { if (resolvePath(a) === resolvePath(b)) return true; } catch { return false; }
  try { return realpathSync(a) === realpathSync(b); } catch { return false; }
};

/**
 * The project's checked-in `.mcp.json` — the third place Claude Code takes MCP
 * registrations from, and one doctor did not read before 0.3.3. PARSED, NEVER
 * WRITTEN, exactly like `.claude.json`. Absence is the normal case.
 */
function readProjectMcp({ cwd = process.cwd() } = {}) {
  const path = join(cwd, '.mcp.json');
  // Bounded and non-blocking (readSettingsFile): the file is PROJECT content,
  // and a FIFO — or a link to /dev/zero, which a clone carries — under that
  // name must not hold doctor.
  const raw = readSettingsFile(path);
  if (raw === null) return { path, exists: false, config: null, error: null };
  if (raw === UNREADABLE) return { path, exists: true, config: null, error: 'not a regular file, or unreadable — not consulted' };
  // parseJson: its error says where, and quotes nothing — an entry's `env` can hold a token.
  try {
    const parsed = parseJson(raw);
    return isObj(parsed)
      ? { path, exists: true, config: parsed, error: null }
      : { path, exists: true, config: null, error: 'top-level is not an object' };
  } catch (e) {
    return { path, exists: true, config: null, error: (e && e.message) || String(e) };
  }
}

/**
 * Every place a registration for THIS project can live, IN CLAUDE CODE'S OWN
 * PRECEDENCE, so the first entry found under a name is the one that actually
 * runs: the project's own scope inside `.claude.json` (Claude's "local" scope —
 * the entry keyed by the directory doctor is running in, because another
 * project's servers are not this project's), then the project's checked-in
 * `.mcp.json` ("project"), then the user's `mcpServers` last.
 *
 * The labels are what doctor prints: `project` for the `.claude.json` entry,
 * `.mcp.json` for the file, `user` for the user scope.
 */
function registrationBuckets(config, mcpJson, cwd) {
  const buckets = [];
  if (isObj(config) && isObj(config.projects)) {
    for (const [dir, p] of Object.entries(config.projects)) {
      if (isObj(p) && isObj(p.mcpServers) && sameLocation(dir, cwd)) buckets.push(['project', p.mcpServers]);
    }
  }
  if (isObj(mcpJson) && isObj(mcpJson.mcpServers)) buckets.push(['.mcp.json', mcpJson.mcpServers]);
  if (isObj(config) && isObj(config.mcpServers)) buckets.push(['user', config.mcpServers]);
  return buckets;
}

/**
 * Our servers, found by WHERE THEY POINT rather than by what they are called.
 * An entry is ours when its command is node and its args path is exactly this
 * checkout's `servers/<unit>.mjs` — the same test `findRegistration` makes —
 * and the name it was registered under is reported, whatever prefix that is.
 * An entry that merely WEARS one of our names is returned too, with
 * `ours: false`, so doctor can go on saying "registered elsewhere" about it
 * instead of pretending the name is free.
 *
 * @param {object} unitPaths { <unit>: <this checkout's server path> }
 * @returns {{unit:string, name:string, prefix:string|null, scope:string,
 *            ours:boolean, entry:object, command:string, target:string,
 *            exists:boolean, hidesOurs?:true}[]} `hidesOurs`: a server of ours
 *   stands further down under the name of an entry that is not.
 */
function findOurRegistrations(config, mcpJson, unitPaths, { cwd = process.cwd() } = {}) {
  const samePath = (a, b) => {
    try { return !!a && !!b && resolvePath(a) === resolvePath(b); } catch { return false; }
  };
  const found = [];
  // Names resolve across the scopes BEFORE anything is asked about ownership:
  // the first bucket that defines a name is the one Claude Code starts, so an
  // entry further down under that same name is dead config and must not be
  // counted — including when the entry that shadows it is not ours at all. A
  // `codex-review` in the project scope pointing at another clone means
  // `codex-review` runs that clone, however much the user scope's entry of the
  // same name points here.
  const seen = new Set();
  for (const [scope, servers] of registrationBuckets(config, mcpJson, cwd)) {
    for (const [name, entry] of Object.entries(servers)) {
      const above = found.find((r) => r.name === name);
      if (seen.has(name) && !above) continue;
      seen.add(name);
      if (!isObj(entry)) continue;
      const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
      const target = args.find((a) => a.endsWith('.mjs')) || args[args.length - 1] || '';
      const command = typeof entry.command === 'string' ? entry.command : '';
      const isNode = command === process.execPath || /^node(\.exe)?$/i.test(basename(command));
      const byPath = UNIT_ORDER.find((u) => isNode && samePath(target, unitPaths[u]));
      if (above) { if (byPath && !above.ours) above.hidesOurs = true; continue; }
      const byName = UNIT_ORDER.find((u) => prefixOf(name, u) !== null);
      const unit = byPath || byName;
      if (!unit) continue;
      found.push({
        unit, name, prefix: prefixOf(name, unit), scope,
        ours: !!byPath, entry, command, target,
        exists: !!target && existsSync(target),
      });
    }
  }
  return found;
}

/**
 * The prefix doctor reports on. An explicit `--prefix` is the answer, always.
 * Without one: when nothing of ours is registered as `omelette-*` and our
 * servers are found under exactly ONE other prefix, that prefix is what this
 * machine actually runs — reporting `omelette-* not registered` about a working
 * install is a lie that ends in a pointless `install`. Two prefixes are
 * ambiguous, so doctor names both and keeps the default rather than guessing
 * which install the operator meant. With none of ours in force, the prefix of
 * those that other entries stand before (`hidesOurs`) is it: those entries are
 * then the ones doctor names.
 *
 * @param {string|null} asked the value of --prefix, or null when it was omitted.
 * @returns {{prefix:string, line:string|null}} `line` is the report line's body.
 */
function adoptPrefix(asked, found) {
  if (asked) return { prefix: asked, line: null };
  const worn = (which) => [...new Set(found.filter((r) => r[which] && r.prefix).map((r) => r.prefix))].sort();
  const prefixes = worn('ours').length ? worn('ours') : worn('hidesOurs');
  if (!prefixes.length) return { prefix: DEFAULT_PREFIX, line: null };
  if (prefixes.length === 1) {
    return prefixes[0] === DEFAULT_PREFIX
      ? { prefix: DEFAULT_PREFIX, line: null }
      : { prefix: prefixes[0], line: `${visible(prefixes[0])} (found on the registrations)` };
  }
  // More than one prefix is more than one install, and that is ambiguous
  // whether or not `omelette` is among them: a machine carrying `orion-codex`
  // and `omelette-gemini` has two half-installs, and silently reporting on the
  // default hides the other half. The default is kept; the others are named.
  return {
    prefix: DEFAULT_PREFIX,
    line: `${DEFAULT_PREFIX} — our servers are also registered as ${prefixes.filter((p) => p !== DEFAULT_PREFIX).map((p) => `${visible(p)}-*`).join(', ')}; pass --prefix <name> to look at one`,
  };
}

/**
 * The status feed is only real if the home directory takes a write — prove it,
 * do not assume it. 'wx': the probe's name is predictable, so something already
 * sitting there — a link planted to catch the write, or a leftover — fails the
 * probe instead of being followed and truncated, and is not removed.
 */
function probeHome(env = process.env) {
  const dir = fleetHome(env);
  const probe = join(dir, `.doctor-${process.pid}.tmp`);
  try {
    makeFleetHome(dir);
    writeFileSync(probe, 'ok', { mode: 0o600, flag: 'wx' });
    unlinkSync(probe);
    return { dir, writable: true, error: null };
  } catch (e) {
    return { dir, writable: false, error: e && e.code === 'EEXIST' ? `${probe} already exists` : (e && e.message) || String(e) };
  }
}

// ─── the client's timeout walls ──────────────────────────────────────────────

/** Claude Code's wall-clock limit for one MCP tool call. Unset = ~28 h. */
const WALL_ENV = 'MCP_TOOL_TIMEOUT';
const WALL_DEFAULT_NOTE = 'default ~28 h';
/** Its idle wall: a stdio call that neither answers nor sends progress dies at 30 min. `0` disables it. */
const IDLE_ENV = 'CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT';
const IDLE_DEFAULT_MS = 1800000;
/** A per-server `timeout` below this is refused by the client, so it bounds nothing. */
const MIN_SERVER_TIMEOUT_MS = 1000;
/** gemini's process-group SIGKILL sits 60 s above the timeout it hands agy. */
const GEMINI_HARD_KILL_S = 60;
/** gemini_deep_research: decompose, gather, synthesise — each stage retried once. */
const DEEP_STAGES = 3;
const DEEP_ATTEMPTS = 2;
/**
 * gemini_test: what can run past its budget (gemini.testTimeoutS). From the
 * rounds' end or the budget's, whichever is first, everything after them —
 * a kept round's diff, the chmod before the diff and its four git steps, the
 * removal (chmod and rm under profiles B and A) — ends within one deadline
 * TEST_TAIL_S later (units/gemini/test.mjs, TAIL_MS): the diff's steps within
 * its first 180 s, the removal by its end. Each step keeps its own bound (a
 * chmod or rm 30 s, a git call 60 s) and gets no more than what is left; one
 * with nothing left is not run. The link walk before a round (findRunLink) is
 * bounded by entries, not time.
 */
const TEST_TAIL_S = 300;

/**
 * How long one call of `tool` may take by the unit's own config, in seconds —
 * what doctor compares the client's walls with and `call` waits for. The second
 * run a unit makes after an EMPTY answer (core/unit.mjs, boundedRetry) is
 * counted for deep research alone.
 * @param {string|null} tool null: a tool that is one run of the vendor CLI. A name `unit` does not have counts as one.
 * @param {{timeoutS:number, testTimeoutS?:number, reproTimeoutS?:number}} values
 */
function toolBoundS(unit, tool, values) {
  const run = values.timeoutS + (unit === 'gemini' ? GEMINI_HARD_KILL_S : 0);
  if (unit === 'gemini' && tool === 'gemini_deep_research') return DEEP_STAGES * DEEP_ATTEMPTS * run;
  if (unit === 'gemini' && tool === 'gemini_test') return values.testTimeoutS + TEST_TAIL_S;
  if (unit === 'mistral' && tool === 'mistral_security_repro') return values.reproTimeoutS;
  return run;
}

/**
 * The settings files a read tripped over, each named ONCE. Two readers open
 * the same four files for different blocks — `readClientEnv` for `env`,
 * `hookWiringAt` for `hooks` — and an operator with one broken file wants one
 * line about it, not one per reader. First-seen order, which is the client's
 * own precedence for the env half.
 */
function mergeUnreadable(...lists) {
  const seen = new Set();
  for (const list of lists) for (const p of list || []) seen.add(p);
  return [...seen];
}

/** How much of a settings file doctor reads: the settings are a few KiB, and a file past this is not one. */
const SETTINGS_READ_MAX = 1024 * 1024;
/** Not a file's contents: the one answer that means "it is there and it is lost". */
const UNREADABLE = 'unreadable';

/**
 * THE SAME CEILING ON A RULES FILE. `rulesState` wants line 1 and
 * `renderedPolicy` one sentence out of a file this package renders at a few KiB,
 * so a megabyte is generous; what the cap is really for is the file at that
 * path that is NOT ours, which may be any size at all. The read itself goes
 * through core/rules.mjs's `readRulesFile`, the same bounded reader the unit
 * servers' marker test takes, so no reader of that path can be the one that
 * hangs on a pipe.
 */
const RULES_READ_MAX = 1024 * 1024;

/**
 * ONE bounded read for every settings file this CLI opens — the `env` block
 * and the hook wiring both come through here, so no reader can be the one that
 * hangs. The project files doctor and `update` read beside
 * them come through here too — `.mcp.json` and the managed agent, skill and
 * hook files — because they arrive with the project, and a FIFO or a link to a
 * device under one of those names must not hold the CLI either.
 *
 * O_NONBLOCK and an fstat, exactly like the guard's own reader: a FIFO under
 * the name of a settings file opens instantly and is then refused as not a
 * regular file, rather than blocking doctor until somebody writes to it. The
 * symlink is FOLLOWED on purpose — a dotfile setup legitimately keeps these
 * files behind one, the read takes at most 1 MiB, and nothing is ever written
 * back through it. A file bigger than that cap comes back TRUNCATED: half an
 * object parses as nothing, and the caller names the file instead of acting on
 * a fragment of it.
 *
 * @returns {string|null} the bytes as UTF-8, null when the file is simply not
 *   there — the normal case — or `UNREADABLE` when it is there and this
 *   process may not have it.
 */
function readSettingsFile(path) {
  let fd = null;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK || 0));
    const st = fstatSync(fd);
    if (!st.isFile()) return UNREADABLE;
    const length = Math.max(0, Math.min(SETTINGS_READ_MAX, st.size));
    if (!length) return '';
    const buf = Buffer.alloc(length);
    return buf.subarray(0, readSync(fd, buf, 0, length, 0)).toString('utf8');
  } catch (e) {
    // ENOENT is the normal case — most machines have at most two of these four
    // files. Anything else means the contents are there and lost.
    return e && e.code === 'ENOENT' ? null : UNREADABLE;
  } finally {
    if (fd !== null) { try { closeSync(fd); } catch { /* already gone */ } }
  }
}

/**
 * One variable out of CLAUDE CODE's environment, as the client itself would
 * resolve it: the process environment first, then the `env` block of each
 * settings file in Claude Code's own precedence — the project's
 * settings.local.json, the project's settings.json, then the user scope's pair
 * under $CLAUDE_CONFIG_DIR or ~/.claude. `settingsTargets` lists a scope in
 * WRITE order (settings.json first) and the client READS the local one first,
 * so each scope's pair is reversed here.
 *
 * PARSED, NEVER WRITTEN, like every other settings read in this file. A file
 * that is ABSENT is skipped in silence — most machines have at most two of
 * these four. A file that EXISTS and cannot be parsed into an object is
 * skipped too, and NAMED: a variable written into a file with a trailing
 * comma is a variable the client never saw, and a report that says nothing
 * about it sends the operator looking at the wrong thing. A file that parses
 * and has no `env` object is readable and simply says nothing. A value that is
 * not a scalar is skipped: the client could not pass it to a child either.
 *
 * The scan stops at the first hit, so `unreadable` names the files this lookup
 * actually opened — the ones AHEAD of the value in the client's precedence,
 * which are exactly the ones whose contents were lost. Doctor merges the list
 * with `hookWiringAt`'s, which always opens all four.
 *
 * @returns {{value: string|null, source: string|null, unreadable: string[]}}
 *   `source` is 'process env' or the absolute path of the file the value came
 *   from; `unreadable` holds absolute paths.
 */
function readClientEnv(name, { cwd = process.cwd(), env = process.env } = {}) {
  if (env[name] !== undefined && String(env[name]) !== '') return { value: String(env[name]), source: 'process env', unreadable: [] };
  const files = [
    ...settingsTargets({ global: false, cwd, env }).slice().reverse(),
    ...settingsTargets({ global: true, cwd, env }).slice().reverse(),
  ];
  const unreadable = [];
  for (const { path } of files) {
    const text = readSettingsFile(path);
    if (text === null) continue;
    if (text === UNREADABLE) { unreadable.push(path); continue; }
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    if (!isObj(parsed)) { unreadable.push(path); continue; }
    if (!isObj(parsed.env)) continue; // readable, and says nothing about this variable
    const raw = parsed.env[name];
    if (raw === undefined || raw === null) continue;
    if (!['string', 'number', 'boolean'].includes(typeof raw)) continue;
    return { value: String(raw), source: path, unreadable };
  }
  return { value: null, source: null, unreadable };
}

/** A whole number of milliseconds, or null — a variable holding "30m" is not a bound. */
const msValue = (raw, { min = 1 } = {}) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= min ? n : null;
};

/** The `timeout` of a registration as the client takes it: a number, digits in quotes are none to it. Null for what it ignores. */
const serverTimeout = (raw) => (typeof raw === 'number' ? msValue(raw, { min: MIN_SERVER_TIMEOUT_MS }) : null);

/** 1800000 → `30 min`; 90000 → `90 s`. Whichever shape the operator would recognise. */
const fmtWindow = (ms) => (ms % 60000 === 0 ? `${ms / 60000} min` : `${Math.round(ms / 1000)} s`);

/**
 * A byte budget in the unit it was WRITTEN in: `52428800` → `50 MB`, `524288`
 * → `512 KB`, `1000` → `1000 B`. Rounding a small budget into megabytes printed
 * `max 0 MB` for a cap that is perfectly real — a number nobody could act on.
 */
const fmtBytes = (n) => (n >= 1024 * 1024
  ? `${Math.round(n / (1024 * 1024))} MB`
  : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/** 'process env' stands alone; a file is named with the block it was read from. */
const envSource = (source) => (source === 'process env' ? 'process env' : `${source} env`);

/**
 * The IDLE wall. Since Claude Code 2.1.203 a stdio tool call that sends neither
 * a response nor `notifications/progress` for 30 minutes is aborted for
 * idleness, whatever the wall-clock limit says — which is the wall Grok's
 * 1800 s sits exactly on. Informational: the units send progress, and this line
 * says whether the client is even listening for it.
 *
 * @param {{unit:string, timeoutS:number}} longest the enabled unit with the
 *   largest `timeoutS` — the idle window is compared with the plain value, not
 *   with gemini's hard-kill margin, because what matters is how long one run
 *   can stay silent under its own timeout.
 */
function idleWall({ longest, cwd = process.cwd(), env = process.env, read = readClientEnv } = {}) {
  // `read` is injectable, so a caller's double may answer without the field.
  const { value, source, unreadable } = read(IDLE_ENV, { cwd, env });
  const parsed = value === null ? null : msValue(value, { min: 0 });
  const disabled = parsed === 0;
  const ms = parsed === null || disabled ? IDLE_DEFAULT_MS : parsed;
  const head = value === null
    ? `${IDLE_ENV} unset → 30 min default`
    : disabled
      ? `${IDLE_ENV}=0 (${envSource(source)}) → disabled`
      : parsed === null
        ? `${IDLE_ENV}=${visible(value)} (${envSource(source)}) is not a whole number of ms — ignored, 30 min default`
        : `${IDLE_ENV}=${parsed} ms (${envSource(source)}) → ${fmtWindow(parsed)}`;
  const reaches = !disabled && longest.timeoutS * 1000 >= ms;
  const tail = disabled
    ? ' · ok'
    : reaches
      ? `; ${longest.unit}.timeoutS=${longest.timeoutS} s reaches it — units send progress every 30 s when the client passes a progress token; otherwise set ${IDLE_ENV}=0 or a per-server "timeout"`
      : `; the longest run is ${longest.unit}.timeoutS=${longest.timeoutS} s · ok`;
  return { line: `idle: ${head}${tail}`, ms, disabled, raw: value, source, reaches, unreadable: unreadable || [] };
}

/**
 * Both walls as lines, NEVER a fault. Pure: everything it reads comes through
 * `read`, so the whole report is decided by its arguments.
 *
 * WALL-CLOCK. `MCP_TOOL_TIMEOUT` bounds one tool call. Needed is the longest a
 * single call can honestly take: `timeoutS` per unit, plus gemini's 60 s
 * hard-kill margin, in milliseconds. Unset means the client's documented ~28 h,
 * which no fleet call reaches — reported as ok rather than as a finding.
 * A per-server `timeout` on the registration overrides the env for that ONE
 * server, so it gets its own line and its unit is no part of `needed`; with one
 * on every enabled unit the variable bounds none of them, and `needed` is null.
 *
 * DEEP RESEARCH is a bound of its own and deliberately NOT part of `needed`:
 * `gemini_deep_research` is documented as a tool to run deliberately, and
 * sizing every session's wall for it would be advice nobody asked for. So are
 * `gemini_test` and `mistral_security_repro`, each with a budget key of its own.
 *
 * @param {object} o
 * @param {{unit:string, enabled:boolean, timeoutS:number, testTimeoutS?:number, reproTimeoutS?:number}[]} o.units
 *   every unit, enabled or not; gemini's carries `testTimeoutS`, mistral's `reproTimeoutS`.
 * @param {object} o.registration our registration records keyed by unit —
 *   `registration[unit].entry.timeout` is the client's per-server override,
 *   `.name` and `.scope` are what the line calls it.
 * @returns {{wall:object|null, idle:object|null, deep:object|null,
 *            test:{seconds:number, ok:boolean}|null,
 *            repro:{seconds:number, ok:boolean}|null,
 *            lines:string[], next:string|null, snippet:string|null,
 *            unreadable:string[]}} `unreadable` holds the absolute path of
 *   every settings file the two env lookups could not parse, each named once.
 */
function timeoutWalls({ units = [], registration = {}, cwd = process.cwd(), env = process.env, read = readClientEnv } = {}) {
  const enabled = units.filter((u) => u.enabled);
  // No enabled unit, no call to bound: an empty report rather than a line about
  // limits nothing can reach.
  if (!enabled.length) return { wall: null, idle: null, deep: null, test: null, repro: null, lines: [], next: null, snippet: null, unreadable: [] };

  const needFor = (u) => toolBoundS(u.unit, null, u) * 1000;
  const because = (u) => (u.unit === 'gemini'
    ? `gemini.timeoutS=${u.timeoutS} s + ${GEMINI_HARD_KILL_S} s hard kill`
    : `${u.unit}.timeoutS=${u.timeoutS} s`);
  /** The registration's own `timeout`: undefined for none, null for a value the client ignores. */
  const ownTimeout = (u) => {
    const reg = registration[u.unit];
    const raw = reg && isObj(reg.entry) ? reg.entry.timeout : undefined;
    return raw === undefined ? undefined : serverTimeout(raw);
  };
  const shared = enabled.filter((u) => !ownTimeout(u));
  const worst = shared.length ? shared.reduce((a, b) => (needFor(b) > needFor(a) ? b : a)) : null;
  const needed = worst && needFor(worst);

  const { value, source, unreadable: wallUnreadable } = read(WALL_ENV, { cwd, env });
  const parsed = value === null ? null : msValue(value);
  // Absent, or set to something that is not milliseconds: the client falls back
  // to its own default, and nothing here can reach it.
  const effective = parsed;
  const ok = effective === null || needed === null || effective >= needed;
  const clause = value === null
    ? `${WALL_ENV} unset (${WALL_DEFAULT_NOTE})`
    : parsed === null
      ? `${WALL_ENV}=${visible(value)} (${envSource(source)}) is not a whole number of ms — ignored, ${WALL_DEFAULT_NOTE}`
      : `${WALL_ENV}=${parsed} ms (${envSource(source)})`;
  const lines = [needed === null
    ? `wall-clock: ${clause} bounds no enabled unit, each registration has a "timeout" of its own · ok`
    : `wall-clock: ${clause} ${ok ? '≥' : '<'} ${needed} needed${ok ? '' : ` (${because(worst)})`} · ${ok ? 'ok' : 'TOO LOW'}`];

  // The snippet follows the line it answers, where the eye already is. It is a
  // paste, never a write: this CLI does not edit settings files.
  const snippet = ok ? null : `{"env":{"${WALL_ENV}":"${needed}"}}`;
  if (snippet) lines.push(`raise it: ${snippet} — merge into .claude/settings.json or ~/.claude/settings.json (omelette-fleet never writes them)`);

  const servers = [];
  for (const u of enabled) {
    const own = ownTimeout(u);
    if (own === undefined) continue;
    const reg = registration[u.unit];
    const need = needFor(u);
    if (own === null) {
      servers.push({ unit: u.unit, name: reg.name, ms: null, ok: true });
      lines.push(`${visible(reg.name)} "timeout": ${visible(JSON.stringify(reg.entry.timeout))} is not an integer ≥ ${MIN_SERVER_TIMEOUT_MS} ms — the client ignores it`);
      continue;
    }
    const fits = own >= need;
    servers.push({ unit: u.unit, name: reg.name, ms: own, ok: fits });
    lines.push(`${visible(reg.name)} "timeout": ${own} ms (${visible(reg.scope)}) overrides it for that server ${fits ? '≥' : '<'} ${need} needed${fits ? '' : ` (${because(u)})`} · ${fits ? 'ok' : 'TOO LOW'}`);
  }

  /** One long `tool` against the wall its server's calls have, and the end of its line, which names the `key` to lower. */
  const against = (u, tool, key) => {
    const seconds = toolBoundS(u.unit, tool, u);
    const own = servers.find((s) => s.unit === u.unit && s.ms !== null);
    const wall = own ? own.ms : effective;
    const fits = wall === null || seconds * 1000 <= wall;
    const raise = own ? `the "timeout" of ${visible(own.name)}` : WALL_ENV;
    return { seconds, wall, fits, tail: fits ? ' · within the wall-clock limit' : ` · ABOVE the wall-clock limit (${wall} ms) — lower ${key} or raise ${raise}` };
  };
  const gemini = enabled.find((u) => u.unit === 'gemini');
  let deep = null;
  let test = null;
  if (gemini) {
    const { seconds, wall, fits } = against(gemini, 'gemini_deep_research', 'gemini.timeoutS');
    deep = { stages: DEEP_STAGES, attempts: DEEP_ATTEMPTS, timeoutS: gemini.timeoutS, seconds, ok: fits };
    lines.push(`deep research: gemini_deep_research worst case: ${DEEP_STAGES} stages × ${DEEP_ATTEMPTS} attempts × (${gemini.timeoutS} + ${GEMINI_HARD_KILL_S} s) = ${seconds} s${fits ? ' · within the wall-clock limit' : ` · ABOVE the wall-clock limit (${wall} ms) — run it deliberately`}`);
    // gemini_test: one budget for the whole call, then the diff and the cleanup.
    // Against the same wall as deep research, and like it not part of `needed`.
    const bound = against(gemini, 'gemini_test', 'gemini.testTimeoutS');
    test = { seconds: bound.seconds, ok: bound.fits };
    lines.push(`gemini_test: worst case gemini.testTimeoutS = ${gemini.testTimeoutS} s + ${TEST_TAIL_S} s for the diff and the cleanup = ${bound.seconds} s${bound.tail}`);
  }
  // mistral_security_repro: a budget of its own too, against the same wall and not part of `needed`.
  const mistral = enabled.find((u) => u.unit === 'mistral');
  let repro = null;
  if (mistral) {
    const bound = against(mistral, 'mistral_security_repro', 'mistral.reproTimeoutS');
    repro = { seconds: bound.seconds, ok: bound.fits };
    lines.push(`mistral_security_repro: worst case mistral.reproTimeoutS = ${bound.seconds} s${bound.tail}`);
  }

  const idle = idleWall({ longest: enabled.reduce((a, b) => (b.timeoutS > a.timeoutS ? b : a)), cwd, env, read });
  lines.push(idle.line);

  // ONE next, and only for a wall that is actually short: the shared env first,
  // because it bounds every unit; a single server's own cap otherwise. The idle
  // wall never produces one — progress notifications are the answer to it, and
  // the units send them.
  const low = servers.find((s) => !s.ok);
  const lowNeeds = low && needFor(enabled.find((u) => u.unit === low.unit));
  const next = !ok
    ? `raise ${WALL_ENV} to ${needed} ms — merge ${snippet} into your settings file (omelette-fleet never writes it)`
    : low
      ? `the ${visible(low.name)} registration caps its own calls at ${low.ms} ms — raise its "timeout" to ${lowNeeds} ms${effective === null || effective >= lowNeeds ? ' or drop the field' : ''} (omelette-fleet never writes .claude.json or .mcp.json)`
      : null;

  return {
    wall: { needed, neededBy: worst && worst.unit, value, source, effective, ok, servers },
    idle, deep, test, repro, lines, next, snippet,
    // Both env lookups walked the same files; the caller wants each named once.
    unreadable: mergeUnreadable(wallUnreadable, idle.unreadable),
  };
}

// ─── shared rendering ────────────────────────────────────────────────────────

const fmtValue = (v) => (v === '' ? '(unset)' : visible(v));

/**
 * One aligned `key value source` block, shared by `show` and `doctor`.
 * `mode` shows what the config ASKED for — `sources.mode` describes that value,
 * not the ceiling-clamped one — with the clamp spelled out inline so nobody
 * reads "workspace-write" off the table and believes it.
 */
function configRows(name, cfg, indent = '  ') {
  const keys = Object.keys(schemaFor(name));
  const shown = (k) => (k !== 'mode' || cfg.values.requestedMode === cfg.values.mode
    ? fmtValue(cfg.values[k])
    : `${visible(cfg.values.requestedMode)} (clamped to ${visible(cfg.values.mode)})`);
  const w = Math.max(...keys.map((k) => k.length), 5);
  const vw = Math.max(...keys.map((k) => shown(k).length), 5);
  const lines = [`${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`];
  for (const k of keys) lines.push(`${indent}${pad(k, w)}  ${pad(shown(k), vw)}  ${cfg.sources[k]}${k === 'effort' ? effortMark(name, cfg) : k === 'model' ? modelMark(name, cfg) : ''}`);
  return lines;
}

/**
 * A configured effort the unit's catalog does not list is ignored at call time
 * (core/unit.mjs warns once) — a 1.6.0 codex config may hold `none`, and `set`
 * refuses one only since 1.6.1. The row says so, and what applies instead:
 * a unit with `pairedEffort` (codex) falls back to the model's catalog
 * pairing (core/unit.mjs, EFFORT), the others to the vendor default.
 */
function effortMark(name, cfg) {
  const { catalog } = UNITS[name];
  const v = cfg.values.effort;
  if (!catalog.efforts.length || !v || catalog.isAllowedEffort(v)) return '';
  return ` — not in the catalog's list: ignored at call time, ${UNITS[name].pairedEffort ? "the model's pairing applies" : 'the vendor default applies'}`;
}

/**
 * A configured model the unit's catalog does not list is ignored at call time
 * (core/unit.mjs warns once, on the server's stderr) — a catalog sweep (1.11.0
 * retired the 3.8 Flash ids) leaves an older config naming an id that no
 * longer resolves, and this row is where an operator sees it. It names no
 * fallback because what runs instead differs by unit: gemini and grok leave it
 * to the vendor CLI's default, codex and mistral take their catalog head
 * (core/unit.mjs `pinnedModel`, units/mistral/adapter.mjs `pickAlias`).
 */
function modelMark(name, cfg) {
  const { catalog } = UNITS[name];
  const v = cfg.values.model;
  if (!catalog.ids.length || typeof v !== 'string' || !v || catalog.isAllowedModel(v)) return '';
  return " — not in the catalog's list: ignored at call time";
}

/**
 * The `agents` block for `show`, in the same `key value source` shape as a
 * unit's — one row per setting, `<role>.<key>`, so the whole block reads as one
 * table however many roles ship.
 */
function agentRows(settings, indent = '  ') {
  const rows = Object.entries(AGENT_SETTINGS_SCHEMA).flatMap(([role, schema]) => Object.keys(schema)
    .map((key) => [`${role}.${key}`, fmtValue(settings[role][key]), settings.sources[role][key]]));
  const w = Math.max(...rows.map((r) => r[0].length), 5);
  const vw = Math.max(...rows.map((r) => r[1].length), 5);
  return [
    `${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`,
    ...rows.map(([key, value, source]) => `${indent}${pad(key, w)}  ${pad(value, vw)}  ${source}`),
  ];
}

/**
 * The `handoff` block for `show`, in the same `key value source` shape as the
 * rest of this file's tables.
 */
function handoffRows(settings, indent = '  ') {
  const rows = Object.keys(HANDOFF_SCHEMA).map((key) => [key, fmtValue(settings[key]), settings.sources[key]]);
  const w = Math.max(...rows.map((r) => r[0].length), 5);
  const vw = Math.max(...rows.map((r) => r[1].length), 5);
  return [
    `${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`,
    ...rows.map(([key, value, source]) => `${indent}${pad(key, w)}  ${pad(value, vw)}  ${source}`),
  ];
}

/**
 * The fleet-wide top-level keys for `show`, in the same `key value source`
 * shape as the tables above. Three near-identical builders is the deliberate
 * shape here: each block has its own schema and its own notes, and the four
 * shared lines are cheaper than a generalisation two other packages would
 * have to edit around.
 */
function fleetRows(settings, indent = '  ') {
  const rows = Object.keys(SETTINGS_SCHEMA).map((key) => [key, fmtValue(settings[key]), settings.sources[key]]);
  const w = Math.max(...rows.map((r) => r[0].length), 5);
  const vw = Math.max(...rows.map((r) => r[1].length), 5);
  return [
    `${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`,
    ...rows.map(([key, value, source]) => `${indent}${pad(key, w)}  ${pad(value, vw)}  ${source}`),
  ];
}

/**
 * The `workflow` block for `show`, in the same `key value source` shape as the
 * rest of this file's tables.
 */
function workflowRows(settings, indent = '  ') {
  const rows = Object.keys(WORKFLOW_SCHEMA).map((key) => [key, fmtValue(settings[key]), settings.sources[key]]);
  const w = Math.max(...rows.map((r) => r[0].length), 5);
  const vw = Math.max(...rows.map((r) => r[1].length), 5);
  return [
    `${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`,
    ...rows.map(([key, value, source]) => `${indent}${pad(key, w)}  ${pad(value, vw)}  ${source}`),
  ];
}

/**
 * The `hygiene` block for `show`, in the same `key value source` shape as the
 * rest of this file's tables.
 */
function hygieneRows(settings, indent = '  ') {
  const rows = Object.keys(HYGIENE_SCHEMA).map((key) => [key, fmtValue(settings[key]), settings.sources[key]]);
  const w = Math.max(...rows.map((r) => r[0].length), 5);
  const vw = Math.max(...rows.map((r) => r[1].length), 5);
  return [
    `${indent}${pad('KEY', w)}  ${pad('VALUE', vw)}  SOURCE`,
    ...rows.map(([key, value, source]) => `${indent}${pad(key, w)}  ${pad(value, vw)}  ${source}`),
  ];
}

function ceilingLine(name, cfg) {
  const supportsWrite = !!(UNITS[name].supportedModes && UNITS[name].supportedModes['workspace-write']);
  const parts = [cfg.ceilingOpen
    ? `OPEN — OMELETTE_ALLOW_WRITE lists "${name}"`
    : `closed — OMELETTE_ALLOW_WRITE does not list "${name}"`];
  if (!supportsWrite) parts.push('and this unit refuses workspace-write anyway');
  parts.push(`effective mode: ${visible(cfg.values.mode)}`);
  if (cfg.values.requestedMode !== cfg.values.mode) parts.push(`requested: ${visible(cfg.values.requestedMode)}`);
  return parts.join(' · ');
}

// ─── the merge policy ────────────────────────────────────────────────────────

/**
 * WHAT THE RULES FILE TELLS THE SESSION TO DO WITH A FINISHED BRANCH — and,
 * when it says "merge yourself" in a repository that plainly does not work that
 * way, one hint.
 *
 * The detection is cheap and local first: a pull-request template or a
 * CODEOWNERS file is a repository whose changes are reviewed on a PR, and both
 * are files in the directory this command is standing in. Branch protection is
 * the third signal and the only one that needs the network, so it is asked ONLY
 * through `gh` — the operator's own authenticated tool, like `claude` and `git`
 * — only when neither file answered, and bounded at 5 s. `gh` absent, `gh`
 * failing, no repository, no permission, a 404: all of them say nothing at all.
 *
 * A HINT, NEVER A FAULT. It changes no exit code, and a `pr` policy is never
 * questioned — a repository with no template can still be gated by a rule
 * nobody wrote down.
 */
/**
 * EVERY PLACE GITHUB READS ONE OF THE TWO FILES, because a repository is no
 * less PR-gated for keeping its template where the other half of GitHub's
 * documentation puts it: a pull-request template at the root, under `.github/`
 * or under `docs/`, in capitals or in lower case (GitHub reads both, and a
 * case-sensitive disk tells them apart), and a `CODEOWNERS` in those same three places.
 */
const PR_GATE_FILES = [
  '.github/PULL_REQUEST_TEMPLATE.md', 'PULL_REQUEST_TEMPLATE.md', 'docs/PULL_REQUEST_TEMPLATE.md',
  '.github/pull_request_template.md', 'pull_request_template.md', 'docs/pull_request_template.md',
  'CODEOWNERS', '.github/CODEOWNERS', 'docs/CODEOWNERS',
];
/** …and the multiple-template form: any `.md` file inside this directory is one. */
const PR_GATE_DIR = '.github/PULL_REQUEST_TEMPLATE';
/**
 * How many of that directory's entries are looked at. A repository with
 * templates has a handful; a directory with more than this behind that name is
 * not a template set, and a HINT is not worth walking one. The entries are read
 * in the order the filesystem hands them over — sorting would mean materialising
 * the whole listing first, which is exactly the cost this bound exists to avoid.
 */
const PR_GATE_DIR_ENTRIES = 64;
const GH_PROTECTION_TIMEOUT_MS = 5000;
const PR_GATE_HINT = ' — this repository looks PR-gated: consider set workflow.merge=pr';

/** The first PR-gate file present in `cwd`, or null. A directory of that name is not one. */
function prGateFile(cwd) {
  for (const rel of PR_GATE_FILES) {
    try { if (statSync(join(cwd, ...rel.split('/'))).isFile()) return rel; }
    catch { /* absent is the normal case */ }
  }
  // The directory form is a listing rather than a lookup: the names in it are
  // the repository's own, and only a regular `.md` among them is a template.
  //
  // NOTHING HERE FOLLOWS A LINK OUT OF THE REPOSITORY. The directory is lstat'd
  // — a symlink under that name holds somebody else's templates, and this
  // repository's workflow may not be read out of them — and so is each entry,
  // so a linked-in file is not a template here either. Bounded and unsorted:
  // `opendir` reads at most PR_GATE_DIR_ENTRIES entries, where a listing of the
  // whole directory would be unbounded work for one hint.
  const dir = join(cwd, ...PR_GATE_DIR.split('/'));
  let handle = null;
  try {
    if (!lstatSync(dir).isDirectory()) return null;
    handle = opendirSync(dir);
    for (let i = 0; i < PR_GATE_DIR_ENTRIES; i++) {
      const entry = handle.readSync();
      if (!entry) break;
      if (!/\.md$/i.test(entry.name)) continue;
      try { if (lstatSync(join(dir, entry.name)).isFile()) return `${PR_GATE_DIR}/${entry.name}`; }
      catch { /* vanished between the listing and the lstat */ }
    }
  } catch { /* absent, not a directory, or one this process may not read */ }
  finally { if (handle) { try { handle.closeSync(); } catch { /* already gone */ } } }
  return null;
}

/**
 * Is `main` protected in the repository `cwd` belongs to? Asked through the
 * operator's own `gh`, with the parent environment (`inheritEnv`) because that
 * is where its credentials and its config live — there is no model reading this
 * environment, exactly as in `claude mcp add` and `git pull`. Any answer that is
 * not a clean exit 0 within the bound is a `false`, and never a word about it.
 */
async function ghBranchProtected({ cwd = process.cwd(), env = process.env } = {}) {
  const bin = whichBin('gh', env);
  if (!bin) return false;
  let r;
  try {
    r = await runProcess({
      bin, args: ['api', 'repos/{owner}/{repo}/branches/main/protection'],
      cwd, inheritEnv: true, hardKillMs: GH_PROTECTION_TIMEOUT_MS,
    });
  } catch { return false; }
  return !r.killed && r.code === 0;
}

/**
 * WHICH OF `sentences` EACH RENDERED RULES FILE ACTUALLY CARRIES — every file
 * of ours a session has in its context, the project's then the global one
 * (core/rules.mjs's `rulesFilesOfOurs`): an unmarked file at that path is
 * somebody else's and says nothing about our policy.
 *
 * It is read because the CONFIG alone cannot answer the question an operator is
 * asking. `workflow.merge` and `workflow.push` reach a session only through
 * `omelette-fleet rules`, so a config that says `pr` beside a file still
 * carrying the `session` sentence means the session is being told to merge —
 * and that gap is precisely what the line has to show.
 *
 * @param {Record<string,string>} sentences `MERGE_SENTENCES` or `PUSH_SENTENCES`
 * @returns {{policy: string|undefined, scope: 'project'|'global', newer: boolean}[]}
 *   one entry per file of ours, none when there is no such file. `policy`: the
 *   one the file spells; undefined when it spells none of them — another version
 *   of the package wrote it, with other sentences. `newer`: a newer one did.
 */
function renderedPolicy(sentences, { cwd = process.cwd(), env = process.env } = {}) {
  return rulesFilesOfOurs({ cwd, env, maxBytes: RULES_READ_MAX }).map(({ text, scope }) => {
    const found = Object.entries(sentences).find(([, sentence]) => text.includes(sentence));
    return { policy: found ? found[0] : undefined, scope, newer: isNewer(parseRulesMarker(text), PKG.version) };
  });
}

/**
 * Where the rendered files stand beside the configured policy: the parenthesis
 * of both policy lines. A file behind is re-rendered at its own scope, so a
 * global one gets `--global`; with two files, each is named with its state and
 * the command names each one that is behind. A file a newer release rendered
 * gets no command: `rules` would refuse it.
 */
function renderedWhere(configured, files) {
  const run = (scope) => `rules${scope === 'global' ? ' --global' : ''}`;
  if (!files.length) return 'config; no rules file';
  if (files.every(({ policy }) => policy === configured)) return 'rules rendered';
  if (files.length === 1) {
    const [{ policy, scope, newer }] = files;
    return newer ? 'config; rules newer than this install' : policy === undefined ? `config; rules from another version — run ${run(scope)}`
      : `config; rules not re-rendered — run ${run(scope)}`;
  }
  const state = ({ policy, newer }) => (policy === configured ? 'rendered' : newer ? 'newer than this install' : policy === undefined ? 'from another version' : 'not re-rendered');
  const behind = files.filter(({ policy, newer }) => policy !== configured && !newer).map(({ scope }) => run(scope));
  return `config; ${files.map((f) => `${f.scope} rules ${state(f)}`).join(', ')}${behind.length ? ` — run ${behind.join(' and ')}` : ''}`;
}

/**
 * The merge policy as one value, for `doctor` and for `install --rules`: the
 * configured policy, where the rendered file stands relative to it, and the
 * PR-gate hint when a `session` policy sits in a repository that looks gated.
 * @returns {Promise<string>} e.g. `session (rules rendered)`, `pr (config;
 *   rules not re-rendered — run rules)`, `session (config; no rules file)`.
 */
async function mergePolicy({ cwd = process.cwd(), env = process.env } = {}) {
  const { merge } = workflowSettings(env);
  const where = renderedWhere(merge, renderedPolicy(MERGE_SENTENCES, { cwd, env }));
  if (merge !== 'session') return `${merge} (${where})`;
  const gated = !!prGateFile(cwd) || await ghBranchProtected({ cwd, env });
  return `session (${where})${gated ? PR_GATE_HINT : ''}`;
}

/**
 * The push policy as one value, printed under the merge policy: the configured
 * policy and where the rendered file stands relative to it, in the same words.
 * No hint — nothing in a repository says who may push.
 * @returns {string} e.g. `operator (rules rendered)`, `session (config; rules
 *   not re-rendered — run rules)`.
 */
function pushPolicy({ cwd = process.cwd(), env = process.env } = {}) {
  const { push } = workflowSettings(env);
  return `${push} (${renderedWhere(push, renderedPolicy(PUSH_SENTENCES, { cwd, env }))})`;
}

// ─── install / uninstall ─────────────────────────────────────────────────────

/**
 * `claude` is the OPERATOR's own tool, not a sandboxed model, so it runs with
 * `inheritEnv` (core/spawn.mjs), as do the `gh` probe and `runGit` below: the
 * parent environment with PATH reduced to its absolute entries, every other
 * variable whole, because CLAUDE_CONFIG_DIR alone decides WHERE the
 * registration lands and a version manager's variables decide which node runs
 * it. The allowlist exists to keep secrets away from a model, and there is no
 * model in `claude mcp add`.
 */
const runClaude = (bin, argv) => runProcess({ bin, args: argv.slice(1), inheritEnv: true, hardKillMs: 60000 })
  .catch((e) => ({ code: -1, stdout: '', stderr: (e && e.message) || String(e) }));

/**
 * A command this CLI PRINTS for the operator to paste, word by word through
 * core/rules.mjs's shellWord: bare where a POSIX shell reads the word as
 * itself, quoted otherwise. The server path is the word that can need it — an
 * install directory with a space would otherwise paste as two arguments. The
 * argv runClaude executes is never quoted: it is not a command line.
 */
const printed = (argv) => argv.map((word) => shellWord(word)).join(' ');

/** JSON in ASCII, the rest as its own \uXXXX: a printed line may hold it, and a path a character that rewrites the terminal. */
const asciiJson = (v) => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** `claude mcp add-json`: the form that takes a whole entry — `mcp add` has no option for a `timeout`. */
const addJson = (name, entry) => ['claude', 'mcp', 'add-json', '-s', 'user', name, asciiJson(entry)];

/**
 * ONE RULE FOR VALUES. A field of an entry is bare when it is no more than what
 * registers a server here: `type` stdio, `command` node, one absolute path in
 * `args`, an empty `env`. An entry with any other field, a token or not, is not bare, and
 * then no value of it is printed: not on a line, not in a command, and not in
 * what `claude` says, which may repeat it cut anywhere (claudeSaid). Fields are
 * named, never shown. What is not an object is not bare either.
 */
const bareField = (key, v) => (
  key === 'type' ? v === 'stdio'
    : key === 'command' ? v === 'node'
      : key === 'args' ? Array.isArray(v) && v.length === 1 && typeof v[0] === 'string' && isAbsolute(v[0])
        : key === 'env' && !!isObj(v) && !Object.keys(v).length);
const isBare = (entry) => !!isObj(entry) && Object.entries(entry).every(([key, v]) => bareField(key, v));

/**
 * What a re-run of `install` takes over from the entry it replaces, or from the
 * copy of one that is gone: the two fields the docs send an operator there for.
 * A value `claude` refuses in an entry would fail the `add` after the `remove`
 * — it is left out, and named, and so is every other field that is not bare.
 * @returns {{fields:{env?:object, timeout?:number}, kept:string, dropped:string}}
 *   `kept` and `dropped` are the words of the two lines, '' for none, and hold
 *   names only. An `env` that is no object holds none, and is named itself.
 */
function carriedOver(old) {
  const all = Object.entries(old && isObj(old.env) ? old.env : {});
  const good = all.filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v));
  const bad = all.filter((pair) => !good.includes(pair));
  const raw = old ? old.timeout : undefined;
  const timeout = serverTimeout(raw);
  const others = Object.entries(old || {}).filter(([key, v]) => key !== 'env' && key !== 'timeout' && !bareField(key, v)).map(([key]) => key);
  const words = (vars, more) => [...(vars.length ? [`env ${vars.map(([k]) => k).join(', ')}`] : []), ...more].join(' · ');
  const refused = words(bad, [
    ...(old && old.env !== undefined && !isObj(old.env) ? ['env'] : []),
    ...(raw === undefined || timeout !== null ? [] : ['timeout']),
  ]);
  return {
    fields: {
      ...(good.length ? { env: Object.fromEntries(good.map(([k, v]) => [k, String(v)])) } : {}),
      ...(timeout === null ? {} : { timeout }),
    },
    kept: visible(words(good, timeout === null ? [] : ['timeout'])),
    dropped: visible([
      ...(refused ? [`not valid in an entry: ${refused}`] : []),
      ...(others.length ? [`install does not carry over: ${others.join(', ')}`] : []),
    ].join('; ')),
  };
}

/** CLAUDE_CONFIG_DIR as this process got it, '' for none. */
const profileDir = () => String(process.env.CLAUDE_CONFIG_DIR || '').trim();
/** A printed `claude` command that names the registry of this run: pasted into a shell without the variable, it would write to the default one. */
const inProfile = (command) => (profileDir() ? `CLAUDE_CONFIG_DIR=${shellWord(resolvePath(profileDir()))} ${command}` : command);

/**
 * The registry `claude … -s user` acts on, {} for none. Under CLAUDE_CONFIG_DIR
 * it never touches ~/.claude.json, where readClaudeConfig falls back to.
 */
const claudeRegistry = (claude) => (claude.config && !(claude.source === 'home' && profileDir()) ? claude.config : {});
/** The entries of its user scope: what `claude mcp remove -s user` takes away. */
const userEntries = (claude) => { const { mcpServers } = claudeRegistry(claude); return isObj(mcpServers) ? mcpServers : {}; };

/**
 * Where the copy of the entry `id` is while `install` replaces it, and after a
 * run that did not get to the end. One per registry: under CLAUDE_CONFIG_DIR the
 * name carries a hash of the real path of the `.claude.json` there, so that no
 * profile registers from, or deletes, the copy of another.
 */
function copyPath(id) {
  const profile = profileDir();
  let key = '';
  if (profile) {
    let registry = join(resolvePath(profile), '.claude.json');
    try { registry = realpathSync(registry); } catch { // no such file yet
      try { registry = join(realpathSync(dirname(registry)), '.claude.json'); } catch { /* nor its directory: it holds no entry, and has no copy */ }
    }
    key = `.${createHash('sha256').update(registry).digest('hex').slice(0, 12)}`;
  }
  return join(fleetHome(), 'install-restore', `${id}${key}.json`);
}

/**
 * That copy: 0600 in a directory of its own, 0700, since an `env` can hold a
 * token. Neither is reached through a link: one at the directory's name is
 * refused, one at the file's is replaced by the rename. A copy that is there may
 * be the only record of another token: it is named before it goes. THROWS.
 */
function writeCopy(id, entry, indent = '        ') {
  const path = copyPath(id);
  const dir = dirname(path);
  makeFleetHome(dirname(dir));
  try { mkdirSync(dir, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  if (!lstatSync(dir).isDirectory()) throw new Error(`${dir} is not a directory`);
  chmodSync(dir, 0o700); // one that was there may be wider
  const tmp = `${path}.${process.pid}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600); // O_EXCL: a name that is taken, by a link too, fails the open
  try {
    try { writeFileSync(fd, `${JSON.stringify(entry)}\n`); } finally { closeSync(fd); }
    if (readCopy(id)) sayWrittenOver(id, 'is', indent);
    renameSync(tmp, path);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* already gone */ }
    throw e;
  }
}

/**
 * What an earlier run left at the copy's place: null for nothing, the `entry`
 * it holds, or `why` it is none. As in writeCopy, no link is followed, at the
 * file's name or at the directory's; the file is read through one fd that does
 * not wait on a FIFO. `why` holds no byte of it: a JSON error quotes them.
 * `unseen` is the code of a place that cannot be looked at: nobody knows then
 * whether a copy is there.
 * @returns {null|{path:string, entry:object}|{path:string, why:string, blocked?:true}|{path:string, unseen:string}}
 *   blocked: what stands at the directory's name is none, and no copy is written there.
 */
function readCopy(id) {
  const path = copyPath(id);
  let st;
  try { st = lstatSync(path); }
  catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : { path, unseen: e.code || 'read error' }; }
  try {
    if (!lstatSync(dirname(path)).isDirectory()) return { path, why: `${dirname(path)} is not a directory`, blocked: true };
    if (st.isSymbolicLink()) return { path, why: 'a symbolic link' };
    const text = st.isFile() ? readRegularFile(path) : null;
    if (text === null) return { path, why: 'not a regular file' };
    let entry;
    try { entry = JSON.parse(text); } catch { return { path, why: 'not valid JSON' }; }
    return isObj(entry) ? { path, entry } : { path, why: 'not a JSON object' };
  } catch (e) {
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : { path, why: e.code || 'read error' };
  }
}

/** The one line about what readCopy found for `id` and this command leaves where it is, or about a place it could not look at; none when it found nothing. */
function sayCopyLeft(id, copy, indent = '') {
  if (!copy) return;
  if (copy.unseen) out(`${indent}${dirname(copy.path)} cannot be looked at (${copy.unseen}) — whether install left a copy of ${id} there is not known`);
  else out(`${indent}left alone: ${copy.path}${copy.why ? ` (${copy.why})` : ''}, where install keeps a copy of ${id} — it can hold tokens, delete it if you do not need it`);
}

/** The one line about a copy this run puts its own in the place of, or `would be` in a dry run. */
const sayWrittenOver = (id, verb, indent) => out(`${indent}an older copy is there and ${verb} written over: ${copyPath(id)} — it can hold tokens that are nowhere else`);

/** The copy is not needed any more. One that stays all the same is said, by its path. */
function dropCopy(id) {
  try { rmSync(copyPath(id), { force: true }); }
  catch (e) { out(`        ${copyPath(id)} cannot be removed (${e.code}) — it holds the entry's values, delete it`); }
}

/** The printed `add-json` of an entry whose values are not printed: the shell reads them from the copy. */
const addFromCopy = (id) => `claude mcp add-json -s user ${id} "$(cat '${copyPath(id).replaceAll("'", "'\\''")}')"`;

/** The entry in what readCopy found, for claudeSaid: none in an empty place, null, which is not bare, for a copy that is no entry. */
const entryInCopy = (copy) => (!copy || copy.unseen ? [] : [copy.entry || null]);

/**
 * What `claude` said went wrong, one line — or, unless each of the `entries` it
 * was given, read or could have left a copy of is bare, not a byte of it: the
 * message may repeat a value, whole, escaped or cut. The caller then prints the
 * command that shows it.
 */
function claudeSaid(r, entries) {
  if (!entries.every(isBare)) return "claude's message is not shown, the entry or its copy holds values — the command printed below shows it";
  return firstLine(r.stderr) || firstLine(r.stdout) || 'no output';
}

/** How long an interrupted `install` lets the `claude` it is running finish before it kills it. A second signal kills it at once. */
const CLAUDE_STOP_MS = 3000;

/**
 * `claude mcp remove` and the `add` after it as ONE step. A first install has
 * nothing to remove, and that failure is expected. A closed stdout does not end
 * the step (betweenSteps), and neither does a SIGINT or a SIGTERM, whose default
 * would leave the unit unregistered with nobody told: the `claude` that runs
 * finishes, no other starts, and the caller says what became of the entry. Any
 * other end of this process leaves the copy on disk and says nothing.
 * THROWS when the copy cannot be written: nothing was removed then.
 * @returns {Promise<{removed:object, added:object|null, exit:number}>}
 *   added: null when a signal came before the `add`; exit: that signal's exit
 *   code, 0 for none.
 */
async function replaceEntry(claudePath, p) {
  let exit = 0;
  const onSignal = (signal) => {
    if (exit) { killLiveGroups(); return; }
    exit = SIGNAL_EXITS[signal];
    err(`omelette-fleet install: interrupted (${signal})`);
    setTimeout(killLiveGroups, CLAUDE_STOP_MS).unref();
  };
  const signals = ['SIGINT', 'SIGTERM'];
  for (const signal of signals) process.on(signal, onSignal);
  try {
    if (p.copied) writeCopy(p.id, p.old);
    const removed = await runClaude(claudePath, p.remove);
    const added = exit ? null : await runClaude(claudePath, p.add);
    return { removed, added, exit };
  } finally {
    for (const signal of signals) process.off(signal, onSignal);
  }
}

/** What `install` would do to <home>/fleet.config.json — an existing file is never touched. */
function planConfig(env = process.env) {
  const target = configPath(env);
  return { target, exists: existsSync(target), source: EXAMPLE_CONFIG };
}

function writeConfigFromExample(plan) {
  makeFleetHome(dirname(plan.target));
  // 'wx': planConfig's existsSync follows a link, so a DANGLING one reads as
  // absent — and a plain write would then create the file it points at. O_EXCL
  // refuses any name that exists, a link included.
  writeFileSync(plan.target, readFileSync(plan.source, 'utf8'), { mode: 0o600, flag: 'wx' });
}

/**
 * The config half of `install`, as a LINE and an exit contribution rather than
 * an exception. A fleet home the CLI may not write is a real failure and the
 * exit code says so — but it has nothing to do with the project files, and
 * throwing here took the whole `--rules` phase down with it, leaving an
 * operator who asked for both halves with neither.
 *
 * @returns {number} 0, or 1 when the file was meant to be created and was not.
 *   A config that is broken and not absent never gets here (refuseOverConfig).
 */
function createConfig(plan, { dry = false } = {}) {
  if (plan.exists) { out(`config  ${plan.target} already exists — left alone`); return 0; }
  if (dry) { out(`config  would write ${plan.target} (0600, copied from ${plan.source})`); return 0; }
  try { writeConfigFromExample(plan); }
  catch (e) {
    out(`config  FAILED to write ${plan.target}: ${(e && e.message) || e}`);
    out('        the fleet falls back to its built-in defaults until that file exists.');
    return 1;
  }
  out(`config  wrote ${plan.target} (0600, from ${plan.source})`);
  return 0;
}

/**
 * What `install`, `uninstall` and `set` ask before they look at anything, a dry
 * run too: under an OMELETTE_HOME that is not absolute the copies they read
 * (readCopy) would be files of the project they run in, and the `env` of one
 * would be registered with a unit's server.
 * @returns {boolean} whether the command ends here, with exit 1; `unchanged` says what it did not do.
 */
function refuseOverConfig(command, unchanged) {
  const refusal = configRefusal();
  if (!refusal) return false;
  err(`omelette-fleet ${command}: ${visible(refusal)}`);
  err(`omelette-fleet ${command}: ${unchanged}`);
  return true;
}

async function cmdInstall(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['rules', 'dry-run', 'force'], options: ['prefix', 'units'] });
  if (positional.length) errors.push(`unexpected argument: ${positional[0]}`);
  const prefix = selectPrefix(flags.prefix, errors);
  const names = selectUnits(flags.units, errors);
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet install: ${e}`)); return 1; }
  if (refuseOverConfig('install', 'no registration was changed and no file was written')) return 1;

  const dry = !!flags.dryRun;
  /**
   * The SECOND half of `install --rules`: the same `rules --agents --hooks` an
   * operator would run next, in this directory, printing the same lines — one
   * command instead of two, and the snippet ends up where the eye already is.
   * It runs on EVERY exit path, `claude` missing included: the project files
   * have nothing to do with the registrations, and --dry-run covers both halves.
   */
  const andRules = async (code) => {
    if (!flags.rules) return code;
    await betweenSteps();
    out();
    out(`── project files in ${process.cwd()} (rules --agents --hooks) ${'─'.repeat(8)}`);
    const rulesCode = await cmdRules([...(dry ? ['--dry-run'] : []), '--agents', '--hooks']);
    // Refused over the config: no file was rendered, and the policies below would be the defaults, not the file's.
    if (configRefusal()) return code || rulesCode;
    // The rules file that was just written carries TWO sentences the operator
    // chose, and this is where they find out which — and whether the repository
    // they are standing in looks like it wants the other merge policy. Printed
    // under --dry-run too: it describes config, not a write.
    out();
    // A dry run starts no child: with no PATH there is no `gh` to ask about the branch.
    out(`merge policy: ${await mergePolicy(dry ? { env: { ...process.env, PATH: '' } } : {})}`);
    out(`push policy: ${pushPolicy()}`);
    // The rules send a session to every unit the config leaves on, registered or not.
    for (const p of plans) {
      if (p.skip && cfgFor(p.name).values.enabled) out(`${p.name} was skipped: \`omelette-fleet set ${p.name}.enabled=false\`, then \`omelette-fleet rules\`, drops it from the rules file`);
    }
    return code || rulesCode;
  };
  const claudePath = whichBin('claude');
  const cfgPlan = planConfig();
  const claude = readClaudeConfig();
  const oldEntries = userEntries(claude);
  const plans = names.map((name) => {
    const bin = resolveBin(UNITS[name]);
    const binPath = whichBin(bin);
    const server = serverPathFor(name);
    const id = `${prefix}-${name}`;
    const present = Object.hasOwn(oldEntries, id);
    const old = isObj(oldEntries[id]) ? oldEntries[id] : null;
    const found = readCopy(id);
    // Registered from, a copy that gives the new entry nothing would go without a word about what else it holds.
    const empty = !present && !!found && !!found.entry && !carriedOver(found.entry).kept;
    const copy = empty ? { path: found.path, why: 'no env and no timeout an entry can take' } : found;
    // The entry is gone and an earlier run's copy of it is there: registered from the copy, which goes once the add is through.
    const restored = !present && !!copy && !!copy.entry;
    const { fields, kept, dropped } = carriedOver(restored ? copy.entry : old);
    const entry = { type: 'stdio', command: 'node', args: [server], ...fields };
    const add = kept ? addJson(id, entry) : ['claude', 'mcp', 'add', '-s', 'user', id, '--', 'node', server];
    return {
      name, id, bin, binPath, server, present, old, copy, restored, entry, kept, dropped,
      copied: !!old && !isBare(old),
      // Every entry whose values `claude` may repeat when it fails.
      involved: [entry, ...(present ? [oldEntries[id]] : []), ...entryInCopy(found)],
      skip: binPath || flags.force ? null : `${bin} not found in PATH`,
      remove: ['claude', 'mcp', 'remove', '-s', 'user', id],
      add,
    };
  });
  /** What becomes of the fields of the old entry, or of its copy, under the line that registered the new one or would. */
  const sayCarried = (p, verb, indent = '        ') => {
    if (p.kept) out(`${indent}${verb} from ${p.restored ? `the copy ${p.copy.path}` : 'the old entry'}: ${p.kept}`);
    if (p.dropped) out(`${indent}NOT kept, ${p.dropped}`);
  };
  /** The one line about a copy this run neither registers from nor writes over. */
  const sayCopy = (p, indent = '        ') => {
    if (!p.copy) return;
    if (p.present || p.restored || p.copy.unseen) sayCopyLeft(p.id, p.copy, indent);
    else out(`${indent}NOT used, left as it is: the copy ${p.copy.path} (${p.copy.why})`);
  };

  out(`FLEET INSTALL · prefix "${prefix}" · servers from ${join(ROOT, 'servers')}`);
  out();

  // Replacing an entry nobody can read would lose what it holds without a word.
  // Only the registrations stop here: the files below have nothing to do with them.
  if (claude.unreadable) {
    err(`omelette-fleet install: ${claudeUnreadable(claude)}; no registration ${dry ? 'would be' : 'was'} removed or added, install goes on to the fleet config${flags.rules ? ' and the project files' : ''}`);
    createConfig(cfgPlan, { dry });
    return andRules(1);
  }

  // `claude` missing is not a failure: print the exact commands and let the
  // operator run them after installing Claude Code.
  if (!claudePath && !dry) {
    out('claude not found in PATH — nothing was registered.');
    out('Install Claude Code, then run these commands yourself:');
    out();
    let failed = 0;
    for (const p of plans) {
      const note = `  # ${p.name}: `;
      if (p.skip) {
        out(`${note}${p.skip} — skipped (re-run with --force to register anyway)`);
        sayCopy(p, note);
        continue;
      }
      if (p.kept) {
        // The entry to register, not the old one: that can be another checkout's, or hold what `claude` refuses.
        try { writeCopy(p.id, p.entry, note); }
        catch (e) {
          failed = 1;
          out(`${note}FAILED: no command, it would lose the ${p.restored ? "copy's" : "old entry's"} ${p.kept}: ${copyPath(p.id)} cannot be written (${e.message})`);
          sayCopy(p, note);
          continue;
        }
      } else sayCopy(p, note);
      sayCarried(p, 'keeps', note);
      if (p.kept) out(`${note}the entry with its values is in ${copyPath(p.id)}, where the second command reads it; the next install that registers the unit removes the file`);
      out(`  ${inProfile(printed(p.remove))}`);
      out(`  ${inProfile(p.kept ? addFromCopy(p.id) : printed(p.add))}`);
    }
    out();
    const cfgFailed = createConfig(cfgPlan);
    out();
    out('Restart Claude Code to load the new servers.');
    return andRules(failed || cfgFailed);
  }

  const registered = [];
  const skipped = [];
  const failed = [];
  for (const p of plans) {
    await betweenSteps();
    if (p.skip) {
      skipped.push(p.name);
      const hint = UNITS[p.name].bin.env ? ` (install it, or point ${UNITS[p.name].bin.env} at it)` : '';
      out(`${pad(p.name, 7)} ${p.skip}${hint} — SKIPPED, use --force to register anyway`);
      sayCopy(p);
      continue;
    }
    out(`${pad(p.name, 7)} ${p.bin} → ${p.binPath || '(not found, --force)'}`);
    // With no `claude` a real run writes a copy for what is kept alone: the printed command reads it.
    const copies = claudePath ? p.copied : !!p.kept;
    if (!copies && !p.restored) sayCopy(p);
    if (dry) {
      if (copies && p.copy) {
        if (p.copy.unseen || p.copy.blocked) sayCopy(p);
        else sayWrittenOver(p.id, 'would be', '        ');
      }
      out(`        would run: ${inProfile(printed(p.remove))}`);
      // A dry run is read, pasted into an issue, logged: an entry that carries something over is described, never printed.
      out(`        would run: ${inProfile(p.kept ? `claude mcp add-json -s user ${p.id} <entry>` : printed(p.add))}`);
      if (p.kept) out(`        <entry> is node ${p.server} and what is kept, whose values are not printed`);
      sayCarried(p, 'would keep');
      registered.push(p.name);
      continue;
    }
    let step;
    try { step = await replaceEntry(claudePath, p); }
    catch (e) {
      failed.push(p.name);
      out(`        FAILED: the old entry cannot be copied to ${copyPath(p.id)} (${e.message}) — nothing was removed`);
      sayCopy(p);
      continue;
    }
    const { removed, added, exit } = step;
    if (added && added.code === 0) {
      registered.push(p.name);
      out(`        registered ${p.id} → node ${p.server}`);
      sayCarried(p, 'kept');
      if (p.copied || p.restored) dropCopy(p.id);
      if (exit) return exit;
      continue;
    }
    failed.push(p.name);
    const said = [added ? `        FAILED (exit ${added.code}): ${claudeSaid(added, p.involved)}` : `        ${p.id} was not registered`];
    const unknown = `        the old entry is gone, and ${claude.path} does not say what it held`;
    const command = (words) => said.push(`          ${inProfile(words)}`);
    const copyKept = () => said.push(`        the entry with its values is in ${copyPath(p.id)}; ${p.kept ? '' : 'once the entry is back, '}the next install that registers the unit removes the file`);
    if (p.restored) {
      if (removed.code === 0) said.push(unknown);
      said.push(`        the copy ${p.copy.path} stays as it was — a re-run of install reads it again`);
      said.push('        or register the entry it holds, whole, with:');
      command(addFromCopy(p.id));
    // A `remove` that did not say it worked can have been killed after it did: the registry knows.
    } else if (removed.code === 0 || (p.old && !isObj(userEntries(readClaudeConfig())[p.id]))) {
      said.push(p.old
        ? '        the old entry is gone — restore it with:'
        : `${unknown} — register again with:`);
      command(p.copied ? addFromCopy(p.id) : printed(p.old ? addJson(p.id, p.old) : p.add));
      if (p.copied) copyKept();
    } else if (p.copied && !added) {
      dropCopy(p.id);
    } else if (added && !p.involved.every(isBare)) {
      // `claude` refuses an `add` over an entry that is there: the command takes nothing away. The registry has the
      // old entry, so its copy goes; where the one that failed holds values, the shell reads them from a copy of that.
      const there = `        ${p.present ? 'the old entry is still registered' : 'nothing was registered'}`;
      if (p.copied) dropCopy(p.id);
      try {
        if (p.kept) writeCopy(p.id, p.entry);
        said.push(`${there} — to see what claude says, run:`);
        command(p.kept ? addFromCopy(p.id) : printed(p.add));
        if (p.kept) copyKept();
      } catch (e) { said.push(`${there}, and no command shows what claude says: ${copyPath(p.id)} cannot be written (${e.message})`); }
    }
    said.forEach((line) => out(line));
    // Nothing else says how to put the entry back: when nobody read it on stdout, it goes to stderr.
    if (await stdoutGone()) said.forEach((line) => err(line));
    if (exit) return exit;
  }
  await betweenSteps();

  out();
  const cfgFailed = createConfig(cfgPlan, { dry });

  out();
  const list = registered.map((n) => `${prefix}-${n}`).join(', ') || '(none)';
  if (dry) {
    out(`Nothing was changed (--dry-run). Would register: ${list}.`);
    if (!claudePath) out('Note: claude is not in PATH here — install Claude Code before the real run.');
  } else {
    out(`Registered: ${list}.`);
  }
  if (skipped.length) out(`Skipped (vendor CLI missing): ${skipped.join(', ')}.`);
  if (failed.length) out(`Failed: ${failed.join(', ')}.`);
  out('Restart Claude Code to load the new servers.');
  return andRules(failed.length || cfgFailed ? 1 : 0);
}

async function cmdUninstall(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['dry-run'], options: ['prefix', 'units'] });
  if (positional.length) errors.push(`unexpected argument: ${positional[0]}`);
  const prefix = selectPrefix(flags.prefix, errors);
  const names = selectUnits(flags.units, errors);
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet uninstall: ${e}`)); return 1; }
  if (refuseOverConfig('uninstall', 'nothing was removed')) return 1;

  const dry = !!flags.dryRun;
  const claudePath = whichBin('claude');
  // The registry decides what a failed remove MEANS: removing a name that was
  // never there is idempotence working, removing one that IS there and failing
  // is a real failure the operator has to hear about.
  const claude = readClaudeConfig();
  const sayCopies = () => { for (const n of names) sayCopyLeft(`${prefix}-${n}`, readCopy(`${prefix}-${n}`)); };
  if (claude.unreadable) { err(`omelette-fleet uninstall: ${claudeUnreadable(claude)}; nothing was removed`); sayCopies(); return 1; }
  // `-s user` is the scope the command acts on: an entry in a project's scope is neither removed by it nor a failure of it.
  const entries = userEntries(claude);
  const { projects } = claudeRegistry(claude);
  const sayProjects = (id) => {
    const dirs = Object.entries(isObj(projects) ? projects : {})
      .filter(([, p]) => isObj(p) && isObj(p.mcpServers) && Object.hasOwn(p.mcpServers, id)).map(([dir]) => dir);
    if (dirs.length) out(`        left alone: ${id} in the scope of project ${visible(dirs.join(', '))} — \`${inProfile(`claude mcp remove -s local ${id}`)}\`, run there, removes it`);
  };

  out(`FLEET UNINSTALL · prefix "${prefix}"`);
  out();
  if (!claudePath && !dry) {
    out('claude not found in PATH — NOTHING WAS CHANGED. Run these yourself:');
    out();
    for (const n of names) out(`  ${inProfile(`claude mcp remove -s user ${prefix}-${n}`)}`);
    out();
    sayCopies();
    out('The fleet config and the status files were not touched.');
    return 0;
  }
  const failed = [];
  for (const n of names) {
    await betweenSteps();
    const id = `${prefix}-${n}`;
    const cmd = ['claude', 'mcp', 'remove', '-s', 'user', id];
    const was = Object.hasOwn(entries, id);
    if (dry) {
      out(`${pad(n, 7)} would run: ${inProfile(cmd.join(' '))}${was ? '' : '   (not registered — a no-op)'}`);
      if (!was) sayProjects(id);
      continue;
    }
    const res = await runClaude(claudePath, cmd);
    if (res.code === 0) { out(`${pad(n, 7)} removed ${id}`); continue; }
    if (!was) {
      out(`${pad(n, 7)} ${id} was not registered — nothing to remove`);
      sayProjects(id);
      continue;
    }
    failed.push(n);
    const involved = [entries[id], ...entryInCopy(readCopy(id))];
    out(`${pad(n, 7)} FAILED to remove ${id} (exit ${res.code}): ${claudeSaid(res, involved)}`);
    if (!involved.every(isBare)) out(`          ${inProfile(cmd.join(' '))}`);
  }
  out();
  if (failed.length) out(`Still registered: ${failed.map((n) => `${prefix}-${n}`).join(', ')}.`);
  sayCopies();
  out(`${dry ? 'Nothing was changed (--dry-run). ' : ''}The fleet config and the status files were not touched.`);
  return failed.length ? 1 : 0;
}

// ─── update ──────────────────────────────────────────────────────────────────

/**
 * `git` is the OPERATOR's own tool, exactly like `claude` above, so it is one
 * of the three children that run with `inheritEnv` (core/spawn.mjs; the `gh`
 * probe is the third): PATH reduced to its absolute entries, every other
 * variable whole, since a pull has to see the ssh agent, the credential helper,
 * the proxy and every GIT_* variable the operator set. There is no model
 * reading this environment either.
 *
 * WHAT THIS COMMAND WILL NOT DO: write the working tree over local changes
 * (a dirty tree is refused with the list), merge (--ff-only only), or touch the
 * MCP registrations — `install` writes absolute paths into ~/.claude.json and a
 * pull moves none of them. The one exception it will TELL you about is a
 * registered server file that is gone after the pull.
 *
 * --check DOES fetch. It cannot answer "is there an update" for a checkout
 * without asking the remote, and `git fetch` writes nothing but refs — no
 * working-tree file changes, no merge. It stops before the pull, which is the
 * step that changes what is installed.
 */
const runGit = (bin, root, args) => runProcess({ bin, args: ['-C', root, ...args], inheritEnv: true, hardKillMs: 120000 })
  .catch((e) => ({ code: -1, stdout: '', stderr: (e && e.message) || String(e) }));

/** origin's default branch, or `main` when the remote never told us which it is. */
async function originBranch(gitBin, root) {
  const r = await runGit(gitBin, root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  const m = /^refs\/remotes\/origin\/(.+)$/.exec(firstLine(r.stdout));
  return r.code === 0 && m ? m[1] : 'main';
}

async function cmdUpdate(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['check'] });
  if (positional.length) errors.push(`unexpected argument: ${positional[0]}`);
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet update: ${e}`)); return 1; }

  const checkOnly = !!flags.check;
  const root = packageRoot();
  const current = currentVersion(root);
  const kind = detectInstall(root);

  out(`FLEET UPDATE · omelette-fleet ${current} · ${kind} install`);
  out(`install       ${root}`);
  // The release check is ADVISORY in both directions: it never decides whether
  // the pull happens (git does), and an unreachable GitHub is no reason to
  // refuse to fast-forward a checkout that is demonstrably behind its origin.
  let remote = null;
  const asks = updateCheckEnabled({});
  // A config that cannot be read may hold `updateCheck: false`: no request then, as in doctor.
  const refusal = asks ? configRefusal() : null;
  if (!asks) {
    out('latest        update check disabled (OMELETTE_UPDATE_CHECK / updateCheck in the fleet config)');
  } else if (refusal) {
    out(`latest        check skipped — ${visible(refusal)}`);
  } else {
    remote = await cachedCheck({ home: fleetHome(), current, ttlMs: 0 });
    out(remote.latest
      ? `latest        ${remote.latest} — ${remote.behind ? 'NEWER than this install' : 'this install is current'}`
      : `latest        unknown (${visible(remote.error)})`);
  }
  out();

  // A managed file older than the install it belongs to is worth one line and
  // NOTHING else: `update` never writes the rules file or an agent definition —
  // `omelette-fleet rules` does, when the operator asks. --check says it before
  // it stops at the pull.
  // The two scopes can be the SAME path (cwd is the home directory, no
  // CLAUDE_CONFIG_DIR), and one file deserves one hint — the project scope
  // comes first, so the plain command wins over `--global`. Identity is the
  // RESOLVED path: process.cwd() is already real, `~` from the environment may
  // still run through a symlink (/var → /private/var on macOS).
  const realOrSelf = (p) => { try { return realpathSync(p); } catch { return p; } };
  const rulesHints = (version) => {
    const seen = new Set();
    for (const r of rulesReport(version)) {
      const key = realOrSelf(r.path);
      if (r.state !== 'ours' || !(r.behind || r.newer) || seen.has(key)) continue;
      seen.add(key);
      if (r.newer) { out(`rules file ${r.path} is v${r.newer}, newer than this install (v${version})`); continue; }
      out(`rules file ${r.path} is v${r.version} (this install is v${version}) — refresh: ${refreshCommand('rules', r.scope)}`);
    }
    // One line per SCOPE and kind, not per file: the files of a kind are
    // refreshed together — and only when every file present is ours. A scope
    // holding a file that is not ours would refuse that refresh, so pointing at
    // it is worse than saying nothing. A PARTIAL scope — every file present is
    // ours, one or more absent — is hinted whatever its version: a release that
    // ships a new definition (1.3.0's omelette-reviewer) leaves exactly that in
    // every install the last release wrote, and the refresh writes what is
    // missing. The count goes after the command, so the line still reads as
    // one command to copy.
    for (const kind of DIR_KINDS) {
      for (const r of dirReport(kind, version)) {
        const key = realOrSelf(r.dir);
        const partial = r.state === 'partial';
        if (!(partial || (r.state === 'ours' && (r.behind || r.newer))) || seen.has(key)) continue;
        seen.add(key);
        if (r.newer) { out(`${KINDS[kind].noun} files under ${r.dir}: v${r.newer}, newer than this install (v${version})`); continue; }
        const missing = partial ? ` (${r.total - r.present} of ${r.total} missing)` : '';
        out(`${KINDS[kind].noun} files under ${r.dir} are v${r.version} (this install is v${version}) — refresh: ${refreshCommand(kind, r.scope)}${missing}`);
      }
    }
  };
  if (checkOnly) rulesHints(current);

  if (kind === 'npm') {
    out('Installed as a package, not a git checkout — there is nothing to pull. Reinstall from GitHub:');
    out();
    out('  npm i -g github:adxd-og/omelette-fleet');
    out();
    out('(omelette-fleet is not published on npm: `npm i -g omelette-fleet` and `npx omelette-fleet`');
    out(' find nothing there. A git clone updates itself with this command.)');
    if (!checkOnly) rulesHints(current);
    out('Restart Claude Code afterwards to load the new servers.');
    // The release is all --check has to go by here: with no answer, 0 would say there is no update.
    if (!checkOnly || (!remote && !refusal)) return 0;
    return !remote || !remote.latest ? 1 : remote.behind ? 3 : 0;
  }

  const gitBin = whichBin('git');
  if (!gitBin) {
    err('omelette-fleet update: git not found in PATH — this is a git checkout and cannot be updated without it.');
    return 1;
  }

  const status = await runGit(gitBin, root, ['status', '--porcelain']);
  if (status.code !== 0) {
    err(`omelette-fleet update: git status failed (exit ${status.code}): ${visible(lastLine(status)) || 'no output'}`);
    return 1;
  }
  const dirty = status.stdout.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  if (dirty.length) {
    out(`The checkout has ${dirty.length} local change(s) — a pull would overwrite them:`);
    for (const l of dirty.slice(0, 20)) out(`  ${visible(l)}`);
    if (dirty.length > 20) out(`  … and ${dirty.length - 20} more`);
    out();
    out('Commit, stash or discard them first, then run `omelette-fleet update` again.');
    return 1;
  }

  await betweenSteps();
  const branch = await originBranch(gitBin, root);
  // The origin chose that name: it is read as `visible` text and pasted as part of one shell word.
  const upstream = visible(`origin/${branch}`);
  const pasted = (args) => visible(printed(['git', '-C', root, ...args]));
  const fetched = await runGit(gitBin, root, ['fetch', '--quiet', 'origin']);
  if (fetched.code !== 0) {
    err(`omelette-fleet update: git fetch origin failed (exit ${fetched.code}): ${visible(lastLine(fetched)) || 'no output'}`);
    return 1;
  }
  /** How many commits `range` holds, or null with git's own words said. */
  const commitsIn = async (range) => {
    const counted = await runGit(gitBin, root, ['rev-list', '--count', range]);
    const n = Number(firstLine(counted.stdout));
    if (counted.code === 0 && Number.isFinite(n)) return n;
    err(`omelette-fleet update: git rev-list ${visible(range)} failed (exit ${counted.code}): ${visible(lastLine(counted)) || 'no output'}`);
    return null;
  };
  const behind = await commitsIn(`HEAD..origin/${branch}`);
  const own = behind === null ? null : await commitsIn(`origin/${branch}..HEAD`);
  if (own === null) return 1;
  if (behind === 0) {
    out(`already up to date — ${own === 0 ? `HEAD matches ${upstream}` : `not behind ${upstream}, ${own} commit(s) of its own`}.`);
    if (!checkOnly) rulesHints(current);
    return 0;
  }
  out(`behind        ${behind} commit(s) behind ${upstream}`);
  if (checkOnly) {
    out('Run `omelette-fleet update` to fast-forward (--check changed nothing).');
    return 3;
  }

  await betweenSteps();
  const pull = await runGit(gitBin, root, ['pull', '--ff-only', 'origin', branch]);
  if (pull.code !== 0) {
    err(`omelette-fleet update: git pull --ff-only origin ${visible(branch)} failed (exit ${pull.code}): ${visible(lastLine(pull)) || 'no output'}`);
    // Without commits of its own the branch can be fast-forwarded: a lock, a full disk or a hook stopped it, and git's line says which.
    if (own === 0) { err(`the branch did not move; files the pull had already replaced are shown by: ${pasted(['status'])}`); return 1; }
    err(`This checkout has diverged from ${upstream} — a fast-forward is not possible, and`);
    err('nothing was changed. Inspect it and reconcile by hand:');
    err(`  ${pasted(['log', '--oneline', `HEAD...origin/${branch}`])}`);
    err('or reinstall from GitHub instead: npm i -g github:adxd-og/omelette-fleet');
    return 1;
  }

  const after = currentVersion(root);
  out(`pulled        ${current} → ${after}${after === current ? ' (version unchanged)' : ''}`);
  // Registrations are absolute paths that a pull does not move — the only thing
  // worth saying is when one of them no longer points at a file that exists.
  // Found by where they point, as doctor finds them: any prefix.
  const claude = readClaudeConfig();
  const mcpJson = readProjectMcp();
  const missing = findOurRegistrations(
    claudeRegistry(claude), mcpJson.config,
    Object.fromEntries(UNIT_ORDER.map((n) => [n, join(root, 'servers', `${n}.mjs`)])),
  ).filter((r) => r.ours && !r.exists);
  if (missing.length) {
    // `install` writes `<prefix>-<unit>` in the user scope alone; any other entry is its file's to change.
    const cure = (r) => (r.scope === 'user' && r.prefix ? installCommand(r.prefix) : null);
    const byInstall = missing.filter(cure);
    if (byInstall.length) out(`The registered server file is missing for: ${byInstall.map((r) => visible(r.name)).join(', ')} — run ${[...new Set(byInstall.map((r) => `\`${cure(r)}\``))].join(' and ')}.`);
    for (const r of missing.filter((m) => !cure(m))) out(`The registered server file is missing for: ${visible(r.name)} — install does not change this entry: edit ${visible(r.scope === '.mcp.json' ? mcpJson.path : claude.path)}.`);
  }
  // The pull may have brought a newer rules text with it — compare against what
  // is installed NOW, not against the version this command started at.
  rulesHints(after);
  out('Restart Claude Code to load the new servers.');
  return 0;
}

// ─── rules ───────────────────────────────────────────────────────────────────

/**
 * Every path component this command touches has to be the real thing it looks
 * like. The target file and EVERY directory from it up to `top` — the scope's
 * own `.claude` (or $CLAUDE_CONFIG_DIR) — are lstat'ed, never followed, so a
 * link planted anywhere along the way cannot redirect a write, or a `--remove`,
 * at a file the operator never named. A missing component is fine: mkdirSync
 * creates it, as before. Outermost first, so the refusal names the outermost
 * link rather than something below it.
 *
 * The default `top` is the grandparent, which is what a flat kind
 * (`.claude/rules/<file>`) needs; a nested one (`.claude/skills/<skill>/SKILL.md`)
 * passes its own, so the deeper directory is covered too.
 *
 * @returns {string|null} the refusal's reason, or null when the path is clean.
 */
function unsafeManagedPath(path, top = dirname(dirname(path))) {
  const dirs = [];
  for (let d = dirname(path); ; d = dirname(d)) {
    dirs.push(d);
    if (d === top || d === dirname(d)) break; // …or the filesystem root, whichever comes first
  }
  for (const p of [...dirs.reverse(), path]) {
    let st;
    try { st = lstatSync(p); } catch { continue; } // absent — nothing to redirect through
    if (st.isSymbolicLink()) return `${p} is a symlink`;
    if (p !== path && !st.isDirectory()) return `${p} is not a directory`;
    // The target itself: a FIFO would park readFileSync forever waiting for a
    // writer, and a device or a directory is not something we own either.
    if (p === path && !st.isFile()) return `${p} is not a regular file`;
  }
  return null;
}

/** Whether `version` is a release newer than `current`. */
const isNewer = (version, current) => compareSemver(version, current) > 0;
/**
 * Whether the managed file at `path`, whose marker says `version`, is taken for
 * a newer release's and left alone without --force. A cloned repository can write
 * any version in a marker. For the guard guards.json is the proof: a newer install
 * of this machine recorded its bytes, and one it does not hold is refreshed like
 * any marked file. The other kinds have no record, and the marker stands.
 */
const keptAsNewer = (kind, path, version, current) => isNewer(version, current) && (kind !== 'hooks' || guardRecordState(path) === 'recorded');
/** What ends the refusal of a file marked newer, whichever install wrote it. */
const NEWER_CURE = 'run omelette-fleet update; when no newer omelette-fleet of yours wrote it,';

/**
 * ONE implementation for every file `rules` manages — the rules file and each
 * agent definition go through this and nothing else, so "refuse a file that is
 * not ours" cannot be true of one of them and false of another.
 *
 * THE MARKER IS THE ONLY PROOF OF OWNERSHIP. A file we cannot parse a marker
 * out of is someone's own work: it is never written over (only --force does
 * that, explicitly) and never removed. Absent is not foreign — an ENOENT is
 * "write it", any other read error is a refusal rather than a guess. A file of
 * ours that a NEWER release rendered (keptAsNewer) is not written over without
 * --force either: another install of this package keeps it, and this one would
 * take it back.
 *
 * The write is tmp + rename: a half-written rules file is a file Claude Code
 * would happily load on the next session start.
 *
 * @param {{kind:string, path:string, next:string, parse:(t:string)=>string|null, marker:string,
 *          version:string, top?:string, force?:boolean, dryRun?:boolean, remove?:boolean}} o
 * @returns {{code:number, line:string|null, error:string|null}} `line` → stdout, `error` → stderr.
 */
function syncManagedFile({ kind, path, next, parse, marker, version, top, force = false, dryRun = false, remove = false }) {
  // FIRST, before the file is even read — a symlink must not be read through,
  // and a FIFO at the target would block readFileSync forever. Also ahead of
  // the --force decision: --force replaces a foreign FILE, never a link.
  const unsafe = unsafeManagedPath(path, top);
  if (unsafe) return { code: 1, line: null, error: `omelette-fleet rules: refusing ${path}: ${unsafe}` };

  let text = null;
  try { text = readFileSync(path, 'utf8'); }
  catch (e) {
    if (!e || e.code !== 'ENOENT') return { code: 1, line: null, error: `omelette-fleet rules: cannot read ${path}: ${(e && e.message) || e}` };
  }
  const existing = text === null ? null : parse(text);
  const foreign = text !== null && existing === null;

  if (remove) {
    if (text === null) return { code: 0, line: `nothing to remove — ${path} does not exist`, error: null };
    if (foreign) return { code: 1, line: null, error: `omelette-fleet rules: ${path} exists but is not managed by omelette-fleet (${marker}) — not removed; delete it by hand if you mean it` };
    if (dryRun) return { code: 0, line: `would remove ${path} (v${existing})`, error: null };
    // A directory we may not write into, a vanished file: one refusal line like
    // every other one, and the caller still processes the remaining files.
    try { unlinkSync(path); }
    catch (e) { return { code: 1, line: null, error: `omelette-fleet rules: cannot remove ${path}: ${(e && e.message) || e}` }; }
    return { code: 0, line: `removed ${path} (v${existing})`, error: null };
  }

  if (foreign && !force) return { code: 1, line: null, error: `omelette-fleet rules: ${path} exists and is not managed by omelette-fleet (${marker}) — leaving it alone; use --force to replace it` };
  if (existing !== null && !force && keptAsNewer(kind, path, existing, version)) return { code: 1, line: null, error: `omelette-fleet rules: ${path} is v${existing}, newer than this install (v${version}) — leaving it alone: ${NEWER_CURE} use --force to replace it` };
  if (existing !== null && text === next) return { code: 0, line: `up to date — ${path} (v${existing})`, error: null };
  const was = text === null ? 'absent' : (foreign ? 'foreign' : existing);
  if (dryRun) return { code: 0, line: `would write ${path} (v${version}, was ${was})`, error: null };
  // A directory we may not write, a full disk: one refusal line like every other
  // one — never a stack trace, and never a stray .tmp left in the operator's
  // .claude directory.
  //
  // The tmp name is predictable (one process, one pid), so it is created with
  // O_EXCL: anything already sitting there — a leftover, or a link planted to
  // catch the write — makes the open fail instead of being followed and
  // truncated. And a file we did not create is a file we do not clean up.
  const tmp = `${path}.${process.pid}.tmp`;
  let ours = false;
  try {
    mkdirSync(dirname(path), { recursive: true });
    // The fd is OURS from the moment the exclusive open returns, so `ours` is
    // set there and not after the write: a failure in the write, the close or
    // the rename must still take the tmp file away with it.
    const fd = openSync(tmp, 'wx', 0o644);
    ours = true;
    try {
      const buf = Buffer.from(next, 'utf8');
      for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off, buf.length - off);
    } finally { closeSync(fd); }
    renameSync(tmp, path);
  } catch (e) {
    if (ours) { try { unlinkSync(tmp); } catch { /* already gone */ } }
    const why = e && e.code === 'EEXIST' ? 'temporary file already exists' : (e && e.message) || e;
    return { code: 1, line: null, error: `omelette-fleet rules: cannot write ${path}: ${why}` };
  }
  return { code: 0, line: `written ${path} (v${version}, was ${was})`, error: null };
}

/**
 * THE ONE DIRECTORY `--remove` TAKES WITH IT. syncManagedFile removes files and
 * never directories, deliberately — but a skill IS a directory
 * (`.claude/skills/omelette-test/SKILL.md`), and the empty one left behind
 * still reads as an installed skill to anyone listing that folder.
 *
 * So the skills kind gets this one post-remove step, and it is timid on
 * purpose: never through a symlink, never a directory that still holds
 * anything — a file somebody else put in there is theirs and the directory is
 * then theirs too — and a failure says nothing, because a leftover directory
 * is not worth a refusal on top of the removal that already worked.
 *
 * @returns {string|null} the directory that was removed, or null for every other case.
 */
function pruneEmptySkillDir(path) {
  const dir = dirname(path);
  try {
    if (lstatSync(dir).isSymbolicLink()) return null;
    if (readdirSync(dir).length) return null;
    rmdirSync(dir);
    return dir;
  } catch { return null; }
}

/**
 * A DEFINITION THIS PACKAGE NO LONGER SHIPS (core/rules.mjs RETIRED_AGENTS),
 * left in the scope's agents directory by an earlier `rules --agents`. Ours —
 * the agents kind's marker — is removed, and `--dry-run` says it would be. One
 * that is not ours is left alone and named, and so is one this command may not
 * read through (the same lstat walk as syncManagedFile, before anything is
 * read): it is the operator's file now, and the run does not fail over it. An
 * absent file says nothing.
 *
 * @returns {{code:number, line:string|null, error:string|null}} `line` → stdout, `error` → stderr.
 */
function retireAgentFile({ path, top, removed, dryRun = false }) {
  const gone = `no longer shipped since ${removed}`;
  const unsafe = unsafeManagedPath(path, top);
  if (unsafe) return { code: 0, line: `left alone ${path} — ${gone}, and ${unsafe}`, error: null };
  let text;
  try { text = readFileSync(path, 'utf8'); }
  catch (e) {
    if (e && e.code === 'ENOENT') return { code: 0, line: null, error: null };
    return { code: 0, line: `left alone ${path} — ${gone}, and it cannot be read: ${(e && e.message) || e}`, error: null };
  }
  const version = KINDS.agents.parse(text);
  if (version === null) return { code: 0, line: `left alone ${path} — ${gone}, and not managed by omelette-fleet (${KINDS.agents.hint}): yours to keep or delete`, error: null };
  if (dryRun) return { code: 0, line: `would remove ${path} (v${version}) — ${gone}`, error: null };
  try { unlinkSync(path); }
  catch (e) { return { code: 1, line: null, error: `omelette-fleet rules: cannot remove ${path}: ${(e && e.message) || e}` }; }
  return { code: 0, line: `removed ${path} (v${version}) — ${gone}`, error: null };
}

/**
 * Every file this command manages, in the order it handles them: the rules file
 * first, then whatever the flags asked for — the registry (core/rules.mjs KINDS)
 * says which flag writes a kind, where its files live and how they render. The
 * whole command is this list plus syncManagedFile.
 */
function managedFiles({ global = false, agents = false, hooks = false, version, settings, handoff } = {}) {
  const asked = { agents: !!agents, hooks: !!hooks };
  // Always an explicit settings object: `renderAgentFile`'s own default would
  // read the config a second time, and a caller that forgot the argument would
  // render defaults with nothing to show for it. Only when it is needed, so a
  // run that writes no agent definition never reads the fleet config.
  // Each kind renders from the CURRENT config — the agent block for the
  // definitions, the handoff block for the guard — and only when this run
  // actually writes that kind, so a `rules` run that writes neither never reads
  // the fleet config at all.
  const resolved = {
    agents: agents ? (settings || agentSettings()) : undefined,
    handoff: hooks ? (handoff || handoffSettings()) : undefined,
  };
  const files = [];
  for (const [kind, spec] of Object.entries(KINDS)) {
    if (spec.flag !== null && !asked[spec.flag]) continue;
    const { dir } = spec.dir({ global });
    for (const name of spec.files) {
      files.push({
        kind,
        name,
        // A kind's file name may be a nested path (a skill is a directory with a
        // SKILL.md in it), so the whole tree under `dir` is checked before a write.
        path: join(dir, ...name.split('/')),
        top: dirname(dir),
        next: spec.render(name, version, resolved),
        parse: spec.parse,
        marker: spec.hint,
      });
    }
  }
  return files;
}

/** The kinds a running session ever picks up on its own — the post-write line is about these and no other. */
const LOADED_BY_A_SESSION = new Set(['rules', 'agents', 'skills']);

/**
 * The fleet pane is a Claude Code mod (mods/omelette-fleet) and this package
 * root is its folder marketplace (.claude-plugin/marketplace.json). Installing
 * a plugin is `claude`'s and the operator's to do, as every settings file is:
 * `rules --mods` PRINTS the commands and writes nothing. The plugin and the
 * marketplace are both named omelette-fleet (test/mod-skeleton.test.mjs pins
 * it). MOD_TESTED_BUILD is the Claude Code build the mod was run against: its
 * plugin API is early access and moves between releases.
 */
const MOD_REF = 'omelette-fleet@omelette-fleet';
const MOD_TESTED_BUILD = '2.1.317';
const MOD_UNINSTALL = ['claude', 'plugin', 'uninstall', MOD_REF];

function printModInstructions() {
  out("The fleet pane is an optional Claude Code mod shipped in this package, on Claude Code's early access plugin API.");
  out("It draws the fleet from the engine's own events and the units' status feed, and delivers the guard: it refuses what the rendered guard refuses, pins a guarded role's model to its definition and hands back the handoff block; it writes no file of its own.");
  out(`Tested on Claude Code ${MOD_TESTED_BUILD}.`);
  out();
  out('Install (this package folder is the marketplace):');
  out(`  ${printed(['claude', 'plugin', 'marketplace', 'add', ROOT])}`);
  out(`  ${printed(['claude', 'plugin', 'install', MOD_REF])}`);
  out();
  out('Update: the terminal reads the mod from this folder in place, so /reload-plugins loads a new version.');
  out('The desktop app runs its own Claude Code and keeps the copy it cached at install until the version changes; refresh it, then restart the app:');
  out(`  ${printed(['claude', 'plugin', 'marketplace', 'update', 'omelette-fleet'])}`);
  out(`  ${printed(['claude', 'plugin', 'update', MOD_REF])}`);
  out();
  out('For one session, without installing:');
  out(`  ${printed(['claude', '--plugin-dir', join(ROOT, 'mods', 'omelette-fleet')])}`);
  out();
  out('Remove:');
  out(`  ${printed(MOD_UNINSTALL)}`);
}

/**
 * Whether `hook` starts the guard script at `script`: guardCall's reading, a
 * hook that cannot run it included, and a word of it that leads there — whole,
 * or inside a command line handed to a shell. A path with a variable in it that
 * `expanded` does not know may be this one and counts, unless a file has that
 * very name.
 */
function hookCalls(hook, script, cwd) {
  const { call, dead } = guardCall(hook, cwd);
  if (!call && !dead) return false;
  const leads = (word) => {
    if (basename(word) !== basename(script) || !/^[^\s]*\/|^[^\s]*$/.test(word)) return false;
    const at = resolvePath(cwd, expanded(word, cwd));
    return (at.includes('$') && !existsSync(at)) || sameLocation(dirname(at), dirname(script));
  };
  const commands = hookCommands(hook);
  if (!commands) return true; // an unclosed quote: which words it holds is not known, and it names the script
  return commands.flatMap(({ words, files }) => [...words, ...files]).some(({ text }) => leads(text) || text.replace(/["'\\]/g, '').split(/[\s=;&|()]+/).some(leads));
}

/** After `rules --hooks --remove`: every settings file, both scopes', whose hooks still call the script, by name. */
function sayHookCallers(script, { cwd = process.cwd(), env = process.env } = {}) {
  const paths = [false, true].flatMap((global) => settingsTargets({ global, cwd, env }).map(({ path }) => path));
  for (const path of new Set(paths)) {
    const raw = readSettingsFile(path);
    if (raw === null) continue;
    let config = null;
    if (raw !== UNREADABLE) { try { config = JSON.parse(raw); } catch { /* named below */ } }
    if (!isObj(config)) { out(`${path} cannot be read — whether it calls ${script} is not known`); continue; }
    const hooks = Object.values(isObj(config.hooks) ? config.hooks : {}).flatMap((groups) => (Array.isArray(groups) ? groups : []))
      .flatMap((group) => (isObj(group) && Array.isArray(group.hooks) ? group.hooks : []));
    if (hooks.some((h) => isObj(h) && hookCalls(h, script, cwd))) out(`${path} still calls ${script} — remove those hook entries from it; omelette-fleet never writes that file`);
  }
}

async function cmdRules(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['global', 'agents', 'hooks', 'mods', 'print', 'remove', 'force', 'dry-run'] });
  if (positional.length) errors.push(`unexpected argument: ${positional[0]}`);
  if (flags.print && flags.remove) errors.push('--print and --remove ask for opposite things — pick one');
  if (flags.mods && flags.remove) errors.push(`--mods only prints and removes nothing — the mod is removed with: ${printed(MOD_UNINSTALL)}`);
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet rules: ${e}`)); return 1; }

  // --mods prints and does nothing else: no file is rendered, read or written,
  // whatever else was asked (--print, --dry-run and the render flags included).
  if (flags.mods) { printModInstructions(); return 0; }

  // A config that cannot be read says nothing about what to render, and the
  // defaults would overwrite good files with settings nobody chose: the whole
  // run is refused before a file is touched. A removal renders nothing from it.
  const refusal = flags.remove ? null : configRefusal();
  if (refusal) { err(`omelette-fleet rules: ${visible(refusal)}`); return 1; }

  // The definitions render from the CURRENT agent settings, so a `set` shows up
  // in the next `rules --agents` as a content change at the same version. The
  // guard's handoff switch is substituted into the script the same way, and the
  // rules file, written on EVERY run, takes its policies and its switched-off
  // units from the same config. A broken VALUE never stops the write — it is a
  // warning, and the default is written — but it is said out loud, or the
  // operator reads the default back as their own value. Each line once, however
  // many blocks report it. (`KINDS.rules.render` resolves the policies again;
  // the config is stat-cached, so the second read re-parses nothing.)
  const settings = flags.agents ? agentSettings() : undefined;
  const handoff = flags.hooks ? handoffSettings() : undefined;
  if (!flags.remove) {
    const said = new Set([settings, handoff, workflowSettings()].flatMap((s) => (s ? s.warnings : [])).concat(fileWarnings()));
    for (const w of said) err(`omelette-fleet rules: ${visible(w)}`);
  }
  const files = managedFiles({ global: !!flags.global, agents: !!flags.agents, hooks: !!flags.hooks, version: PKG.version, settings, handoff });

  // --print touches nothing at all. Each rendered file already ends in a
  // newline, so out() must not add a second one.
  if (flags.print) {
    files.forEach((f, i) => {
      if (i) out(`\n===== ${f.name} =====\n`);
      out(f.next.replace(/\n$/, ''));
    });
    return 0;
  }

  let code = 0;
  let wrote = false;
  const toWire = []; // the guard scripts that are in place (or would be)
  for (const f of files) {
    const r = syncManagedFile({
      kind: f.kind, path: f.path, next: f.next, parse: f.parse, marker: f.marker, top: f.top, version: PKG.version,
      force: !!flags.force, dryRun: !!flags.dryRun, remove: !!flags.remove,
    });
    if (r.line) out(r.line);
    if (r.error) err(r.error);
    // One refused file is enough to exit 1 — and never a reason to skip the rest.
    if (r.code) code = 1;
    if (r.line && r.line.startsWith('written ') && LOADED_BY_A_SESSION.has(f.kind)) wrote = true;
    if (!r.code && f.kind === 'hooks' && !flags.remove) toWire.push(f.path);
    // The guard as written (or found up to date: its text IS f.next), recorded
    // by its bytes in the fleet home — the mod runs a copy only while they
    // match. A failure is a stderr line and exit 1; stdout gains nothing.
    if (!r.code && f.kind === 'hooks' && !flags.remove && !flags.dryRun) {
      try { recordGuard(f.path, f.next, PKG.version); }
      catch (e) {
        err(`omelette-fleet rules: cannot record ${f.path} in ${guardsPath()}: ${(e && e.message) || e}`);
        code = 1;
      }
    }
    // The guard's record goes with the script, and the settings that still call it are the operator's to edit.
    if (!r.code && f.kind === 'hooks' && flags.remove) {
      if (!flags.dryRun) {
        try { if (forgetGuard(f.path)) out(`dropped its record from ${guardsPath()}`); }
        catch (e) {
          err(`omelette-fleet rules: cannot drop the record of ${f.path}: ${(e && e.message) || e}`);
          code = 1;
        }
      }
      sayHookCallers(f.path);
    }
    // The skill's own directory, once its SKILL.md is gone — and only after a
    // removal that really happened: `--dry-run` changes nothing at all, and a
    // "nothing to remove" run never owned anything in that directory.
    if (r.line && r.line.startsWith('removed ') && f.kind === 'skills' && f.name.includes('/')) {
      const pruned = pruneEmptySkillDir(f.path);
      if (pruned) out(`removed ${pruned} (empty skill directory)`);
    }
  }
  // A definition an earlier release wrote and this one no longer ships: ours
  // goes on every --agents run, --remove included; anything else is named and left.
  if (flags.agents) {
    const { dir } = KINDS.agents.dir({ global: !!flags.global });
    for (const [name, { removed }] of Object.entries(RETIRED_AGENTS)) {
      const r = retireAgentFile({ path: join(dir, name), top: dirname(dir), removed, dryRun: !!flags.dryRun });
      if (r.line) out(r.line);
      if (r.error) err(r.error);
      if (r.code) code = 1;
    }
  }
  // Only about the kinds a SESSION picks up. A hook script is called by
  // settings.json the moment it is on disk — nothing about it waits for a
  // session start or a directory watch, and the snippet below says what it does need.
  if (wrote) out("Rules load on the next session start; agent definitions and skills are picked up by Claude Code's watcher — usually within seconds, sometimes minutes (restart if .claude/agents or .claude/skills did not exist before).");
  // A script on disk is not a hook: settings.json is what calls it, and this CLI
  // never writes that file. So the snippet is printed on EVERY --hooks run, not
  // only the one that created the script — doctor sends the operator here for it.
  // Under --dry-run it is ANNOUNCED and not printed: a snippet naming a script
  // that was never written is a snippet somebody pastes.
  for (const path of toWire) {
    if (flags.dryRun) { out('would print the settings snippet after writing'); continue; }
    out();
    // "Paste" was an instruction an operator could follow literally and lose
    // the hooks they already had: what follows is a whole `hooks` object, not a
    // whole settings file.
    out(`The script only runs once ${settingsTarget({ global: !!flags.global }).path} calls it — omelette-fleet never writes that file. Merge this into your settings file (it is a whole hooks object — add the events it lists to an existing hooks block rather than replacing the file):`);
    out();
    for (const line of hookSettingsSnippet(path)) out(line);
  }
  return code;
}

/**
 * What `doctor` and `update` REPORT about the managed files. These only ever
 * read: a stale rules file is something the operator is told about and never
 * something a diagnosis or a pull silently rewrites. A file we cannot read at
 * all — absent, a directory, a symlink, a pipe, or bytes this process may not
 * have — reads as absent: a report line, not a fault.
 *
 * @returns {{path:string, state:'absent'|'foreign'|'ours', version:string|null}}
 */
function rulesState({ global = false, cwd = process.cwd(), env = process.env } = {}) {
  const { path } = rulesTarget({ global, cwd, env });
  const text = readRulesFile(path, RULES_READ_MAX);
  if (text === null) return { path, state: 'absent', version: null };
  const version = parseRulesMarker(text);
  return version ? { path, state: 'ours', version } : { path, state: 'foreign', version: null };
}

/**
 * Both scopes at once, with "this file is not the one this install ships"
 * already decided. The test is string inequality, not compareSemver: the
 * comparison ignores a prerelease tail, so a v0.3.0-rc.1 file next to a 0.3.0
 * install compares EQUAL and would otherwise be reported as current forever.
 * `newer` is the version of a file a newer release rendered, null for none: it
 * is not `behind`, since the refresh would be refused.
 */
function rulesReport(current) {
  return [
    { scope: 'project', ...rulesState({}) },
    { scope: 'global', ...rulesState({ global: true }) },
  ].map((r) => {
    const newer = r.state === 'ours' && isNewer(r.version, current) ? r.version : null;
    return { ...r, newer, behind: r.state === 'ours' && !newer && r.version !== current };
  });
}

/**
 * One directory-shaped kind at one scope, as one verdict: ours only when EVERY
 * file is there and marked, `partial` when some are missing, and `foreign` as
 * soon as one of them is not ours — the version shown is the OLDEST marker,
 * because that is the one a refresh would move.
 */
function dirState({ kind, current, global = false, cwd = process.cwd(), env = process.env } = {}) {
  const spec = KINDS[kind];
  const { dir } = spec.dir({ global, cwd, env });
  const found = spec.files.map((name) => {
    // Bounded and non-blocking (readSettingsFile): a FIFO or a device under a
    // managed name reads as absent — as the rules file does — instead of
    // holding doctor and update.
    const path = join(dir, ...name.split('/'));
    const text = readSettingsFile(path);
    if (text === null || text === UNREADABLE) return { name, state: 'absent', version: null };
    const version = spec.parse(text);
    return version ? { name, state: 'ours', version, kept: keptAsNewer(kind, path, version, current) } : { name, path, state: 'foreign', version: null };
  });
  const ours = found.filter((f) => f.state === 'ours');
  const oldest = ours.reduce((a, f) => (a === null || compareSemver(f.version, a) < 0 ? f.version : a), null);
  // The newest of the files a newer release rendered: with one of them the refresh would be refused, so none is offered.
  const newer = ours.filter((f) => f.kept).map((f) => f.version).reduce((a, v) => (a === null || isNewer(v, a) ? v : a), null);
  const state = found.some((f) => f.state === 'foreign') ? 'foreign'
    : !ours.length ? 'absent'
      : ours.length < spec.files.length ? 'partial' : 'ours';
  return {
    kind, dir, state, version: oldest, present: ours.length, total: spec.files.length,
    // Any marked file that is not this install's own version is a scope worth
    // refreshing — string inequality, not compareSemver, so a prerelease marker
    // beside the matching release is reported rather than read as current.
    behind: !newer && ours.some((f) => f.version !== current),
    newer,
    unmarked: found.filter((f) => f.state === 'foreign').map((f) => f.path),
  };
}

/** What a report line ends in for files of one kind at one scope: the refresh command when they are old, no command when one is newer. */
const ageNote = (r, kind) => (
  r.behind ? ` [run: ${refreshCommand(kind, r.scope)}]`
    : !r.newer ? '' : r.newer === r.version && r.state === 'ours' ? ' [newer than this install]' : ` [v${r.newer} is newer than this install]`);

/** One scope's rules file in doctor's summary line, with the refresh hint when it is old. */
const rulesLabel = (r) => (
  r.state === 'absent' ? 'absent'
    : r.state === 'foreign' ? 'foreign (no marker)'
      : `v${r.version}${ageNote(r, 'rules')}`);

/** `omelette-fleet rules …` — the command that refreshes one kind at one scope. */
const refreshCommand = (kind, scope) => [
  'omelette-fleet rules', KINDS[kind].refresh, scope === 'global' ? '--global' : '',
].filter(Boolean).join(' ');

/** One scope's files of one kind in the same line: how many are ours, at which version. */
const dirLabel = (r) => (
  r.state === 'absent' ? 'absent'
    : r.state === 'foreign' ? `foreign (no marker)${r.newer ? ageNote(r, r.kind) : ''}`
      : `${r.state === 'partial' ? `partial (${r.present}/${r.total})` : `v${r.version} (${r.present})`}${ageNote(r, r.kind)}`);

/** Both scopes of one kind, for doctor's one-line summary and update's hint. */
function dirReport(kind, current) {
  return [
    { scope: 'project', ...dirState({ kind, current }) },
    { scope: 'global', ...dirState({ kind, current, global: true }) },
  ];
}

/** The files with no marker of ours among those of `kinds` (rulesReport, dirState), as paths from the cwd. */
const unmarkedIn = (kinds) => kinds.flatMap((k) => (k.kind ? k.unmarked : k.state === 'foreign' ? [k.path] : [])).map((path) => visible(relative(process.cwd(), path)));

/** Every kind that lives in a directory of its own — the rules file is the one that does not. */
const DIR_KINDS = Object.keys(KINDS).filter((k) => k !== 'rules');

/**
 * Every managed path in the PROJECT that `rules` would refuse to touch, in the
 * command's own words — the same lstat walk syncManagedFile runs before it reads
 * anything, so what doctor reports and what a write would do cannot disagree.
 * Reading only: a link is named, never followed and never removed.
 */
function unsafeManagedPaths({ cwd = process.cwd(), env = process.env } = {}) {
  const reasons = [];
  for (const spec of Object.values(KINDS)) {
    const { dir } = spec.dir({ cwd, env });
    for (const name of spec.files) {
      const reason = unsafeManagedPath(join(dir, ...name.split('/')), dirname(dir));
      if (reason) reasons.push(reason);
    }
  }
  return reasons;
}

/**
 * A matcher made of nothing but names, their separators and spaces — `"Bash"`,
 * `"Bash|Edit"`, `"compact, resume"`. Claude Code reads one of these as an exact
 * LIST rather than as a pattern, which is why `"Bashful"` and `"ash"` cover no
 * tool at all while the regex forms below would match `Bash` in both.
 */
const EXACT_LIST = /^[A-Za-z0-9_ ,|-]+$/;

/**
 * Whether one matcher lets the guard see the thing its event is matched ON —
 * a `Bash` call for `PreToolUse`, a `compact` source for `SessionStart` — and,
 * when it does not, WHY, because the ways of getting it wrong are fixed
 * differently.
 *
 * Claude Code's own matcher rules, in the order it applies them (hooks docs):
 * absent / `""` / `"*"` are the documented "everything" forms; a plain list of
 * names matches EXACTLY, item by item; anything else is a regex, and it is
 * tested UNANCHORED — `"mcp__.*"` is theirs, and `"ash$"` matches a `Bash` call
 * whether or not anybody meant it to. So `"Bash|Edit"` fires on every Bash call
 * and comparing the string literally reported it as NOT wired. A pattern that
 * does not COMPILE covers nothing either, but that is a typo in the settings
 * file rather than a guard aimed at another tool — and an operator told
 * "matcher is not Bash" about `(` would go looking for the wrong thing. A
 * matcher that is not a string at all is a third mistake, easy to write in JSON
 * and worth its own words.
 *
 * @returns {string|null} null when it covers `name`, else the reason it does not.
 */
const matcherProblemFor = (m, event, name) => {
  // An ABSENT key is the documented "everything" form; a key that is there
  // holding `null` is not — it is a value that is not a pattern, and it is
  // reported as one.
  if (m === undefined || m === '' || m === '*') return null;
  if (typeof m !== 'string') return `${event} matcher is not a string`;
  if (EXACT_LIST.test(m)) {
    return m.split(/[|,]/).some((item) => item.trim() === name) ? null : `${event} matcher is not ${name}`;
  }
  let re;
  try { re = new RegExp(m); }
  catch { return `${event} matcher ${shortened(visible(JSON.stringify(m)))} is not a valid regex`; }
  return re.test(name) ? null : `${event} matcher is not ${name}`;
};

/**
 * What each MATCHED event's entry has to cover — two of the four. `PreCompact`
 * is deliberately absent: it is matched on nothing, because every compaction is
 * one the ledger has to be stamped for, so any entry that calls the guard counts.
 * `SubagentStop` too: the guard decides which roles leave a touched record, so
 * an entry that calls it is wired.
 * `SessionStart` is matched on the session's SOURCE (`startup`, `resume`,
 * `clear`, `compact`, `fork`). The printed snippet gives it no matcher, because
 * the guard sweeps on every source and prints on `compact` and `clear` only; an
 * entry still matching `compact` alone counts as wired, and doctor names the
 * sources it misses (SESSION_SOURCES) on a line of its own.
 */
const MATCHED_ON = { PreToolUse: 'Bash', SessionStart: 'compact' };
const SESSION_SOURCES = ['startup', 'resume', 'clear', 'compact'];

/**
 * …and the tool a PreToolUse entry should ALSO see since 1.8.0: Write, which the
 * curated rule answers. An entry that sees Bash and not Write is wired — the git
 * rule and the Bash half of the curated rule run — and the hooks line says what
 * it misses, beside the event.
 */
const ALSO_MATCHED_ON = { PreToolUse: 'Write' };
const BASH_ONLY = '(Bash only — re-merge the PreToolUse group for Write/Edit)';

/**
 * …and the tools the reviewer's fence and the curated files read (1.16.0): the guard line checks the PreToolUse
 * entries together for each, and names the ones none of them matches — an entry set that sees Bash and Write but
 * not Edit leaves the reviewer's Edit unfenced.
 */
const FENCE_TOOLS = ['Write', 'Edit', 'NotebookEdit'];

/** Of a matcher, which may be a file's worth of text, no more than this is printed. */
const MATCHER_SHOWN = 80;
const shortened = (s, most = MATCHER_SHOWN) => (s.length > most ? `${s.slice(0, most - 1)}…` : s);

/** A matcher as the guard line prints it, before `shortened`: the "everything" forms as `*`, anything else escaped. */
const shownMatcher = (m) => (m === undefined || m === '' ? '*' : visible(String(m)));

/** The operators of a redirection, whose `&` ends no command: `2>&1`, `>&2`, `&>log`. */
const REDIRECTION = /&>>?|<<[<-]?|<[&>]?|>[>&|]?/y;

/**
 * The simple commands of a hook's command line, as a shell would cut them, with
 * comments dropped and nothing expanded. A word is its `text` with the quotes
 * taken off and `live`, the places in it of what the shell still acts on: a `~`
 * at its start, a `$` or a backtick, a wildcard; what quotes keep from the shell
 * is not in it. `split` is on a word with an expansion outside quotes, which the
 * shell cuts at the blanks of its value. `files` are the targets of redirections, no arguments; `piped`
 * and `background` say what takes the command's exit code away, `fed` that its stdin is not the hook's.
 * @returns {{words:{text:string, live:number[], split?:boolean}[], files:{text:string, live:number[]}[], piped:boolean, background:boolean}[]|null}
 *   null when a quote is never closed.
 */
function simpleCommands(line) {
  const command = () => ({ words: [], files: [], piped: false, background: false, fed: false });
  const commands = [command()];
  let word = null;
  let quote = null;
  let toFile = false; // the next word is a redirection's target
  const last = () => commands[commands.length - 1];
  const endWord = () => {
    if (word === null) return;
    last()[toFile ? 'files' : 'words'].push(word);
    word = null;
    toFile = false;
  };
  const add = (c, live = false) => {
    word = word || { text: '', live: [] };
    if (live) word.live.push(word.text.length);
    word.text += c;
  };
  const expands = (at) => line[at] === '`' || (line[at] === '$' && /[\w{(@*#?!$-]/.test(line[at + 1] || ''));
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (quote === '"' && c === '\\' && line[i + 1] === '\n') i++;
      else if (quote === '"' && c === '\\' && /["\\$`]/.test(line[i + 1] || '')) add(line[++i]);
      else add(c, quote === '"' && expands(i));
      continue;
    }
    REDIRECTION.lastIndex = i;
    if (c === '"' || c === "'") {
      quote = c;
      add('');
      if (word.text === '~') word.live = []; // `~"/x"`: the slash is quoted too, and the `~` stays
    } else if (c === '\\' && line[i + 1] === '\n') {
      i++; // the line goes on, and a word may go on with it
    } else if (c === '\\') {
      add(line[++i] || '');
    } else if (c === '#' && word === null) {
      while (i + 1 < line.length && line[i + 1] !== '\n') i++;
    } else if (REDIRECTION.test(line)) {
      if (word && /^\d+$/.test(word.text) && /[<>]/.test(c)) word = null; // the number of what is redirected
      endWord();
      if (c === '&') last().background = true; // `&>log` is one operator to bash, and `&` and `>log` to dash
      if (c === '<') last().fed = true;
      toFile = true;
      i = REDIRECTION.lastIndex - 1;
    } else if (/[;&|()\n]/.test(c)) {
      endWord();
      toFile = false;
      if (line[i - 1] !== c && line[i + 1] !== c) {
        // Behind a `)` it is the whole group's: every command so far is taken for one of it.
        for (const its of last().words.length || last().files.length ? [last()] : commands) {
          if (c === '|') its.piped = true;
          if (c === '&') its.background = true;
        }
      }
      commands.push(command());
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      // `$'…'` and `$"…"` are a quoted word to bash and a `$` before one to dash: which, is not known here.
      const value = expands(i) || (c === '$' && /['"]/.test(line[i + 1] || ''));
      add(c, value || /[*?[{]/.test(c) || (c === '~' && word === null));
      if (value) word.split = true;
    }
  }
  endWord();
  return quote ? null : commands.filter(({ words, files }) => words.length || files.length);
}

/** What a hook starts: the commands of its line, or with `args` beside it the one program Claude Code starts with no shell, each element one word. */
const hookCommands = (hook) => (Array.isArray(hook.args)
  ? [{ words: [hook.command || '', ...hook.args].map((w) => ({ text: String(w), live: /^(~|\$[\w{])/.test(w) ? [0] : [] })), files: [], piped: false, background: false, fed: false }]
  : simpleCommands(String(hook.command || '')));

/** Programs that print their arguments or drop them: a guard named to one of these is text. */
const PRINTERS = ['echo', 'printf', 'cat', ':', 'true'];
/** The options with which node does not run the script named after them. */
const NODE_WITHOUT_SCRIPT = /^(-[cehpv]|-pe|--(check|eval|help|print|version)(=.*)?)$/;
/** The options whose value is the next word, which is then not the script. */
const NODE_TAKES_VALUE = ['-r', '--require', '--import', '--env-file', '--loader', '-C', '--conditions'];

/** The word of `args` that is the script `node` runs, options skipped; undefined when it runs none. */
function nodeScript(args) {
  let at = 0;
  while (at < args.length && /^-./.test(args[at].text)) {
    if (NODE_WITHOUT_SCRIPT.test(args[at].text)) return undefined;
    at += NODE_TAKES_VALUE.includes(args[at].text) ? 2 : 1;
  }
  return args[at];
}

const AT_PROJECT = /^\$(CLAUDE_PROJECT_DIR|\{CLAUDE_PROJECT_DIR\})(?=\/)/;
/** With no shell Claude Code puts in a placeholder in braces; what it does with the other form its docs do not say. */
const PLACED_PROJECT = /^\$\{CLAUDE_PROJECT_DIR\}(?=\/)/;
const AT_HOME = /^(~|\$HOME|\$\{HOME\})(?=\/)/;
/** The text of a word of a hook's command with the project directory and the home a shell would put at its start; any other variable stays as written. */
const expanded = (text, cwd) => text.replace(AT_PROJECT, () => cwd).replace(AT_HOME, () => homedir());

/** The variable a shell cuts this word at, for a blank in its value read from `cwd`; null for none. */
function cutAt({ text, split }, cwd) {
  const [variable] = AT_PROJECT.exec(text) || AT_HOME.exec(text) || [];
  return split && variable?.startsWith('$') && /[ \t\n]/.test(expanded(`${variable}/`, cwd)) ? variable : null;
}

/**
 * The path a word of a hook's command names once the shell is through with it,
 * read from `cwd`: the first piece of a word it cuts; null when it holds what
 * doctor does not expand.
 */
function wordPath(word, cwd, shell) {
  const { text, live } = word;
  // `node.exe` under WSL is given a Windows path, which cannot be looked at from here.
  if (process.platform !== 'win32' && /^([A-Za-z]:[\\/]|\\\\)/.test(text)) return null;
  // In single quotes the shell leaves the placeholder; whether Claude Code put the project in before it, its docs do not say.
  if (shell && !live.length && PLACED_PROJECT.test(text)) return null;
  if (!live.length) return resolvePath(cwd, text);
  // With no shell Claude Code puts in the project directory, and nobody the home.
  if (live[0] !== 0 || !(shell ? AT_PROJECT.test(text) || AT_HOME.test(text) : PLACED_PROJECT.test(text))) return null;
  if (live.some((at) => at > text.indexOf('/'))) return null;
  const path = expanded(text, cwd);
  return resolvePath(cwd, cutAt(word, cwd) ? path.split(/[ \t\n]/)[0] : path);
}

/** Whether a file is at `path`; null when that cannot be looked at, or something else is there. */
function fileThere(path) {
  try { return statSync(path).isFile() || null; } catch (e) { return ['ENOENT', 'ENOTDIR'].includes(e.code) ? false : null; }
}

/** Of a path in a hook, no more than this is printed. */
const HOOK_PATH_SHOWN = 240;

/**
 * Why the file a hook's `word` names is not there, the end of a `dead` line:
 * where the shell cut it, what quotes kept from the shell, or `otherwise`.
 */
function notThere(word, cwd, otherwise) {
  const { text, live } = word;
  const cut = cutAt(word, cwd);
  if (cut) return `the shell cuts it at the blank in the value of ${cut}: put the path in double quotes`;
  const kept = live.includes(0) ? null : /^(~(?=\/)|\$\w+|\$\{\w+\})/.exec(text);
  return kept ? `the shell does not expand ${shortened(kept[0])} in ${kept[0] === '~' ? '' : 'single '}quotes` : otherwise;
}

/**
 * What a `hook` does with the guard. `call` is 'runs' when the script is what it
 * runs — the program itself, or the first argument after a `node`, options
 * skipped — is there, and has the last word on the exit code: nothing after it,
 * no pipe, no `&`, not `async` or `asyncRewake`; and gets the event of every call: no `<`, no `if`. It is 'named' when the script's name stands
 * anywhere else in the hook, which may be a wrapper that runs it, or when any of
 * that is not known; and null when it has no such name, or has it only as text
 * for one of PRINTERS, or cannot run: `dead(event)` then says why. The script is
 * known by its NAME, not by an exact path: an operator may point at their own
 * node or keep it somewhere else. With `args` beside it Claude Code starts
 * `command` with no shell, each element one word, so a `~` or a `$HOME` in one
 * stays as it is written and the script is no more than named; without, a shell
 * reads it.
 * @returns {{call:'runs'|'named'|null, dead?:(event:string)=>string}}
 */
function guardCall(hook, cwd) {
  const names = ({ text }) => HOOK_FILES.some((f) => text.includes(f));
  const base = (word) => (word ? word.text.split(/[\\/]/).pop() : '');
  const isGuard = (word) => HOOK_FILES.includes(base(word));
  const shell = !Array.isArray(hook.args);
  const commands = hookCommands(hook);
  if (!commands) return { call: names({ text: String(hook.command) }) ? 'named' : null };
  const naming = commands.filter(({ words, files }) => [...words, ...files].some(names));
  if (!naming.length) return { call: null };
  if (typeof hook.timeout === 'string') return { call: null, dead: (event) => `the "timeout" of the ${event} hook is a string, and Claude Code does not load it` };
  const [first] = commands;
  const [program, ...args] = first.words;
  const node = /^node(\.exe)?$/i.test(base(program));
  const script = node ? nodeScript(args) : program;
  if (isGuard(script)) {
    const path = wordPath(script, cwd, shell);
    // A program with no slash is one on PATH, whatever lies in the project. The rendered
    // guard has no `#!` line and no executable bit: it is `node`'s to run.
    const there = path === null ? null
      : node ? fileThere(path)
        : !/[\\/]/.test(script.text) ? !!whichBin(script.text) : fileThere(path) === null ? null : !!whichBin(path);
    const last = commands.length === 1 && !first.piped && !first.background && !first.fed && hook.async !== true && hook.asyncRewake !== true && hook.if === undefined;
    // From below a project's root doctor reads another directory than a session at the root.
    const above = (word) => guardDirs(cwd, homedir()).slice(1).some((dir) => fileThere(wordPath(word, dir, shell) || ''));
    // A node named by its own path, as a version manager's is, goes with an upgrade; null: doctor cannot say.
    const nodeAt = node && /[\\/]/.test(program.text) ? wordPath(program, cwd, shell) : undefined;
    const nodeThere = nodeAt === undefined || (nodeAt === null ? null : fileThere(nodeAt));
    const noNode = nodeThere === false && !above(program);
    if (there && last && nodeThere) return { call: 'runs' };
    if (naming.length === 1 && (noNode || (there === false && !((node || /[\\/]/.test(script.text)) && above(script))))) {
      const at = shortened(visible((noNode ? program : script).text), HOOK_PATH_SHOWN);
      if (noNode) return { call: null, dead: (event) => `${event} starts ${at}, and ${notThere(program, cwd, 'no such file is there')}` };
      return { call: null, dead: (event) => (node
        ? `${event} runs node on ${at}, and ${notThere(script, cwd, 'no such file is there')}`
        : `${event} starts ${/\s/.test(script.text) ? `"${at}" as one program` : base(script)} with no node before it, and ${notThere(script, cwd, 'that is no executable file')}`) };
    }
    return { call: 'named' };
  }
  // `cat guard.mjs | node` and `echo "$(node guard.mjs)"` do run it.
  const substitutes = ({ text, live }) => live.some((at) => text[at] === '`' || text.startsWith('$(', at));
  const text = !commands.some(({ words, files }) => [...words, ...files].some(substitutes))
    && naming.every(({ words, piped }) => !piped && PRINTERS.includes(base(words[0])));
  return { call: text ? null : 'named' };
}

/**
 * Which of the guard's events one settings file calls it from, by guardCall:
 * an entry that only names the guard counts as wired, and the event is
 * `verified` when an entry that covers it runs the script itself.
 *
 * @returns {{wired:string[], verified:string[], retired:string[], matcherProblem:string|null, deadHooks:{event:string, why:string}[]}} the
 *   events wired, and those of them verified; the RETIRED events (RETIRED_HOOK_EVENTS) an entry still calls
 *   the guard on, which it answers with exit 0 and nothing else, so doctor names
 *   them for removal rather than as a fault; and why an entry that calls the
 *   guard will never fire on the thing its event is matched on — which looks
 *   installed from every angle and guards nothing, so it is reported instead of
 *   being counted either way; and why a hook that names the guard cannot run it
 *   (guardCall's `dead`), for an event nothing else wires. Plus, for the guard
 *   line and BASH_ONLY: whether a
 *   calling PreToolUse entry sees Write (`seesWrite`), the matchers of those that
 *   see Bash or Write, each with whether it sees Bash and runs the script (`guardMatchers`),
 *   whether a SubagentStop entry calls the guard (`subagentStop`), and the
 *   FENCE_TOOLS some calling PreToolUse entry sees (`seesTools`, 1.16.0).
 */
function hookWiring(config, cwd) {
  const hooks = isObj(config) && isObj(config.hooks) ? config.hooks : {};
  const callOf = (h) => (isObj(h) ? guardCall(h, cwd).call : null);
  const groupsOn = (event) => (Array.isArray(hooks[event]) ? hooks[event] : []).filter((group) => isObj(group) && Array.isArray(group.hooks));
  const callingOn = (event) => groupsOn(event).filter((group) => group.hooks.some(callOf));
  const runs = (group) => group.hooks.some((h) => callOf(h) === 'runs');
  const wired = [];
  const verified = [];
  let matcherProblem = null;
  const deadHooks = [];
  for (const event of HOOK_EVENTS) {
    const calling = callingOn(event);
    if (!calling.length) {
      const dead = groupsOn(event).flatMap((group) => group.hooks).filter(isObj).map((h) => guardCall(h, cwd).dead).find(Boolean);
      if (dead) deadHooks.push({ event, why: dead(event) });
      continue;
    }
    // Two of the four events are matched against something; PreCompact and
    // SubagentStop are matched on nothing at all. ONE entry covering the
    // matcher is enough; when none does, the first entry's reason is the one
    // worth printing.
    const target = MATCHED_ON[event];
    const problems = calling.map((group) => (target ? matcherProblemFor(group.matcher, event, target) : null));
    if (problems.every(Boolean)) { matcherProblem = matcherProblem || problems[0]; continue; }
    wired.push(event);
    if (calling.some((group, i) => !problems[i] && runs(group))) verified.push(event);
  }
  // A retired event is matched on nothing either: any entry that calls the
  // guard on one is an entry to remove.
  const retired = RETIRED_HOOK_EVENTS.filter((event) => callingOn(event).length);
  // The sources some calling SessionStart entry covers: the sweep runs on each.
  const sessionSources = SESSION_SOURCES.filter((s) => callingOn('SessionStart').some((g) => matcherProblemFor(g.matcher, 'SessionStart', s) === null));
  const sees = (group, tool) => matcherProblemFor(group.matcher, 'PreToolUse', tool) === null;
  const toolEntries = callingOn('PreToolUse');
  return {
    wired, verified, retired, matcherProblem, deadHooks, sessionSources,
    seesWrite: toolEntries.some((g) => sees(g, ALSO_MATCHED_ON.PreToolUse)),
    guardMatchers: toolEntries.filter((g) => sees(g, MATCHED_ON.PreToolUse) || sees(g, ALSO_MATCHED_ON.PreToolUse))
      .map((g) => ({ matcher: shownMatcher(g.matcher), bash: sees(g, MATCHED_ON.PreToolUse), runs: runs(g) })),
    subagentStop: callingOn('SubagentStop').length > 0,
    seesTools: FENCE_TOOLS.filter((tool) => toolEntries.some((g) => sees(g, tool))),
  };
}

/**
 * Both of a scope's settings files — PARSED, NEVER WRITTEN, exactly like
 * .claude.json above: `rules --hooks` prints a snippet and the operator pastes
 * it wherever they keep their settings. The answer is the UNION of the two:
 * an operator who keeps the tool guard in settings.json and the rest in
 * settings.local.json (the file a project usually gitignores) has a guard that
 * runs, and taking whichever single file listed the most events reported that
 * machine as unwired. An absent file is normal, and one we cannot read is named
 * rather than counted, because "not wired" about a file nobody could parse
 * would send an operator to re-paste something that is already there.
 * `hooksOff` is the scope's own `disableAllHooks` and the file that sets it, null for none.
 */
function hookWiringAt({ global = false, cwd = process.cwd(), env = process.env } = {}) {
  const unreadable = [];       // the short names the hooks line prints
  const unreadablePaths = [];  // the absolute paths doctor's settings line prints
  const wired = new Set();
  const verified = new Set();
  const retired = new Set();
  const sessionSources = new Set();
  const guardMatchers = [];
  let matcherProblem = null;
  const deadHooks = [];
  let seesWrite = false;
  let subagentStop = false;
  let hooksOff = null;
  const seesTools = new Set();
  for (const { name, path } of settingsTargets({ global, cwd, env })) {
    const raw = readSettingsFile(path);
    if (raw === null) continue; // absent is the normal case
    if (raw === UNREADABLE) { unreadable.push(name); unreadablePaths.push(path); continue; }
    let config = null;
    try { config = JSON.parse(raw); } catch { config = null; }
    if (!isObj(config)) { unreadable.push(name); unreadablePaths.push(path); continue; }
    // settingsTargets lists settings.json first, and the local file beats it.
    if (typeof config.disableAllHooks === 'boolean') hooksOff = { off: config.disableAllHooks, path };
    const here = hookWiring(config, cwd);
    matcherProblem = matcherProblem || here.matcherProblem;
    deadHooks.push(...here.deadHooks);
    for (const event of here.wired) wired.add(event);
    for (const event of here.verified) verified.add(event);
    for (const event of here.retired) retired.add(event);
    for (const source of here.sessionSources) sessionSources.add(source);
    guardMatchers.push(...here.guardMatchers);
    seesWrite = seesWrite || here.seesWrite;
    subagentStop = subagentStop || here.subagentStop;
    for (const tool of here.seesTools) seesTools.add(tool);
  }
  // A matcher that covers nothing is only a finding while something is still
  // missing: once the files together wire every event, the guard does see the
  // call and there is nothing for the operator to fix. Counted against
  // HOOK_EVENTS rather than against a named event, so a release that adds one
  // needs no edit here. A hook that cannot run, by its own event.
  if (wired.size === HOOK_EVENTS.length) matcherProblem = null;
  const dead = deadHooks.find(({ event }) => !wired.has(event));
  return {
    wired: HOOK_EVENTS.filter((e) => wired.has(e)),
    unverified: HOOK_EVENTS.filter((e) => wired.has(e) && !verified.has(e)),
    retired: RETIRED_HOOK_EVENTS.filter((e) => retired.has(e)),
    unreadable, unreadablePaths, matcherProblem, deadHook: dead ? dead.why : null,
    sessionSources: SESSION_SOURCES.filter((s) => sessionSources.has(s)),
    bashOnly: wired.has('PreToolUse') && !seesWrite,
    guardMatchers, subagentStop, hooksOff,
    seesTools: FENCE_TOOLS.filter((tool) => seesTools.has(tool)),
  };
}

/**
 * The omelette-fleet mod as the settings files describe it: ENABLED when
 * `enabledPlugins` holds `omelette-fleet@<marketplace>: true`, read in Claude
 * Code's precedence — the project's settings.local.json, the project's
 * settings.json (1.16.0: these two were not read), then the user scope's
 * settings.local.json and settings.json — the first file that names the plugin
 * deciding; and the version INSTALLED from `plugins/installed_plugins.json`.
 * The user scope is $CLAUDE_CONFIG_DIR or `<home>/.claude`; every file through
 * readSettingsFile (one O_NONBLOCK descriptor that must fstat as a regular
 * file, bounded, never written). What a session has LOADED is not visible from
 * here, and nothing says it is.
 *
 * @returns {{enabled: boolean, installed: string|null}|undefined} undefined
 *   when no file names the plugin.
 */
function modInstall({ home = homedir(), env = process.env, cwd = process.cwd() } = {}) {
  const root = String(env.CLAUDE_CONFIG_DIR || '').trim() || join(home, '.claude');
  const read = (path) => {
    const raw = readSettingsFile(path);
    if (raw === null || raw === UNREADABLE) return null;
    try { const parsed = JSON.parse(raw); return isObj(parsed) ? parsed : null; } catch { return null; }
  };
  const ours = (key) => key.split('@')[0] === MOD_REF.split('@')[0];
  let enabled;
  for (const path of [join(cwd, '.claude', 'settings.local.json'), join(cwd, '.claude', 'settings.json'), join(root, 'settings.local.json'), join(root, 'settings.json')]) {
    const config = read(path);
    const plugins = config && isObj(config.enabledPlugins) ? config.enabledPlugins : {};
    const key = Object.keys(plugins).find(ours);
    if (key !== undefined) { enabled = plugins[key] === true; break; }
  }
  const index = read(join(root, 'plugins', 'installed_plugins.json'));
  const installs = index && isObj(index.plugins)
    ? Object.entries(index.plugins).filter(([key]) => ours(key)).flatMap(([, list]) => (Array.isArray(list) ? list : [list]))
    : [];
  if (enabled === undefined && !installs.length) return undefined;
  const entry = installs.find((e) => isObj(e) && typeof e.version === 'string' && e.version);
  return { enabled: enabled === true, installed: entry ? entry.version : null };
}

/**
 * The project directories the mod looks for its rendered guard in, nearest
 * first: the sync twin, for one start, of projectDirs in the mod
 * (mods/omelette-fleet/hooks/project.mjs, which reads the disk through the
 * engine and cannot be called here). From `cwd` upward to the nearest directory
 * that holds a `.git`, that one included; `cwd` alone when none does below
 * `home`; none when `cwd` is `home`, which is never a project. `home` counts
 * under its real path too: that is what a process reads as its cwd.
 */
function guardDirs(cwd, home) {
  const stops = new Set([resolvePath(home)]);
  try { stops.add(realpathSync(home)); } catch { /* no such HOME: the path as it is spelled */ }
  if (stops.has(cwd)) return [];
  const dirs = [];
  for (let dir = cwd; !stops.has(dir) && dir !== dirname(dir); dir = dirname(dir)) {
    dirs.push(dir);
    if (existsSync(join(dir, '.git'))) return dirs;
  }
  return [cwd];
}

/**
 * The guard copies the mod would run from `cwd`, as guardRecordState answers
 * for them: `project` is 'recorded' when any directory of guardDirs holds a
 * recorded copy — the mod passes over the others on its way to it — and
 * 'unrecorded' when only unrecorded ones are there; `home` is the copy in
 * `$HOME/.claude/hooks/` (the mod reads HOME, never CLAUDE_CONFIG_DIR). `root`,
 * the last of those directories, is set when it is not `cwd` itself.
 */
function guardCopies({ cwd, home }) {
  const at = (dir) => join(dir, '.claude', 'hooks', HOOK_FILES[0]);
  const stateIn = (dir) => guardRecordState(at(dir));
  const dirs = guardDirs(cwd, home);
  const states = dirs.map(stateIn);
  return {
    project: ['recorded', 'unrecorded'].find((state) => states.includes(state)) || 'absent',
    home: stateIn(home),
    root: dirs.length > 1 ? dirs[dirs.length - 1] : undefined,
  };
}

/** The guard line's note on a project guard the mod will not run (spec T7), and on the home one (`$HOME/.claude/hooks/`), 1.16.0. */
const guardUnrecorded = (which) => `${which} guard not recorded by this install — the mod will not run it: run omelette-fleet rules ${which === 'home' ? '--global ' : ''}--hooks`;

/** The file whose `disableAllHooks: true` holds — the project's value, true or false, before the user's — else null. */
function hooksOffIn(wiring) {
  const set = wiring.project.hooksOff || wiring.global.hooksOff;
  return set && set.off ? set.path : null;
}

/**
 * THE GUARD LINE: the two deliveries of the guard's answer. The settings hook —
 * every PreToolUse entry, either scope, that calls the guard and sees Bash or
 * Write, by its matcher, and a SubagentStop entry — and the mod (modInstall),
 * whose installed copy behind the package is a cache that carries no guard.
 * PreToolUse counts as wired by the hooks line's rule, an entry that sees Bash;
 * entries that see only Write are named as NOT wired, and so is a SubagentStop
 * entry with no PreToolUse entry beside it. What the entries together miss —
 * Bash, and since 1.16.0 any of FENCE_TOOLS — is named after the last of
 * them, wired or not. The half that holds is printed; with neither, and a
 * guards.json that reads, no line: the hooks line already says what to paste.
 * Beside either half, each guard copy the mod looks for — the project's,
 * then the home's (1.16.0) — that guards.json does not record by its bytes
 * (core/guards.mjs guardRecordState) is named: the mod passes it over. The mod
 * "answers first" only when a copy it runs is there and recorded; with none, it
 * runs no guard (the mod's NO_SCRIPT), and the line says so (1.16.0: after an
 * upgrade the home copy rendered before guards.json existed is unrecorded).
 * `copies`: guardCopies' answer. `rules --hooks` renders into the directory it
 * is run in, so from a subdirectory the advice names the project's root.
 * `fault`: why guards.json does not read (guardsFault), null when it does. No
 * copy is known as recorded then and `rules --hooks` records none, so the line
 * names the file first, also with neither half. `off`: the words about
 * hooksOffIn, null for none. No half runs under it, the mod's hooks neither, so
 * they stand for both, and for the copies; a `fault` is named beside them.
 */
function guardLine(wiring, mod, version, copies, fault = null, off = null) {
  const broken = fault && `${visible(fault)}, so which guards this install recorded is not known: ${guardsCure(copies)}`;
  const inRoot = (line) => (copies.root ? line.replaceAll('run omelette-fleet rules --hooks', (advice) => `${advice} in ${visible(copies.root)}`) : line);
  if (off) return broken ? inRoot(`${off} · ${broken}`) : off;
  const guards = [...wiring.project.guardMatchers, ...wiring.global.guardMatchers];
  const entries = new Set(guards.map((g) => g.matcher));
  const bash = guards.some((g) => g.bash);
  const settingsHook = !bash ? 'not wired' : guards.some((g) => g.bash && g.runs) ? 'wired' : 'wired, not verified';
  // What the PreToolUse entries leave unseen together, named once after the last of them: Bash for the git rule, and
  // the three tools the reviewer's fence and the curated files read (1.16.0).
  const seen = new Set([...(wiring.project.seesTools || []), ...(wiring.global.seesTools || [])]);
  const missed = [...(bash ? [] : ['Bash']), ...FENCE_TOOLS.filter((tool) => !seen.has(tool))];
  const groups = entries.size ? [...entries].map((m) => `PreToolUse ${shortened(m)}`) : ['no PreToolUse entry — re-merge the PreToolUse group'];
  if (entries.size && missed.length) groups[groups.length - 1] += ` — ${missed.join(', ')} not matched, re-merge the PreToolUse group`;
  const subagentStop = wiring.project.subagentStop || wiring.global.subagentStop;
  if (subagentStop) groups.push('SubagentStop');
  const halves = entries.size || subagentStop ? [`settings hook ${settingsHook} (${groups.join(', ')})`] : [];
  if (mod) {
    const installed = mod.installed === null ? null : visible(mod.installed);
    if (!mod.enabled) halves.push(`mod omelette-fleet ${installed ? `installed ${installed}, ` : ''}not enabled — the second delivery is absent`);
    else if (!installed) halves.push('mod omelette-fleet enabled, not installed — the second delivery is absent');
    else if (compareSemver(mod.installed, version) < 0) halves.push(`mod omelette-fleet enabled, installed ${installed} (package ${version}): stale — reinstall, or the second delivery is absent`);
    else if (fault) halves.push(`mod omelette-fleet enabled, installed ${installed} — the mod runs no guard`);
    else if (copies.project !== 'recorded' && copies.home !== 'recorded') halves.push(`mod omelette-fleet enabled, installed ${installed} — no guard copy recorded by this install, the mod runs none: run omelette-fleet rules --hooks`);
    else halves.push(`mod omelette-fleet enabled, installed ${installed} — the mod answers first`);
  }
  if (!halves.length && !fault) return '';
  if (broken) {
    halves.push(broken);
  } else {
    if (copies.project === 'unrecorded') halves.push(guardUnrecorded('project'));
    if (copies.home === 'unrecorded') halves.push(guardUnrecorded('home'));
  }
  return inRoot(halves.join(' · '));
}

/** Where the settings snippet for the guards of `r` comes from: this install's `command`, unless it would refuse a newer guard and print none. */
const snippetFrom = (r, command) => `from ${r.newer ? 'the newer install that rendered it' : command}`;

/**
 * One scope's guard script: ours or not, at which version — and whether anything
 * ever calls it. A script nobody calls is the failure mode worth a line of its
 * own, because everything about it looks installed.
 *
 * A REASON beats a count: an unreadable settings file, a matcher aimed
 * elsewhere and a hook that cannot run each explain why an event is not wired,
 * and naming the event on top of them would send the operator to paste
 * something that is already there. Only when none applies — and something IS
 * wired, so this is not a fresh install — is the missing event named, which is
 * exactly the 0.3.2 wiring meeting a 0.3.3 guard.
 *
 * An entry that still calls the guard on a RETIRED event is named in either
 * case, inside the same parentheses: it does no harm, and it is not a reason
 * the guard is unwired — it is one line of a settings file to delete. A scope
 * with no guard of its own names it too: its settings may call another scope's
 * guard, and the entry is just as dead.
 *
 * An event whose entries only name the guard, or can lose its exit code
 * (guardCall), is said apart, as wired and not verified: it may well work, and
 * doctor cannot see that it does.
 */
const hooksLabel = (r, { wired, unverified = [], retired = [], unreadable, matcherProblem, deadHook, bashOnly = false }) => {
  if (r.state === 'absent') {
    // Settings that still call a script nobody has are said to: the guard line has no half to say it in.
    const notes = [...(deadHook ? [`NOT wired: ${deadHook}`] : []), ...(retired.length ? [`${retired.join(', ')} wired but no longer used — remove them from your settings files`] : [])];
    return notes.length ? `absent (${notes.join(' · ')})` : 'absent';
  }
  if (r.state === 'foreign') return 'foreign (no marker)';
  const stale = ageNote(r, 'hooks');
  const leftover = retired.length ? ` · ${retired.join(', ')} wired but no longer used — remove them from your settings files` : '';
  // A PreToolUse entry that sees Bash and not Write is wired, and says what it misses.
  const events = (list) => list.map((e) => (e === 'PreToolUse' && bashOnly ? `${e} ${BASH_ONLY}` : e)).join(', ');
  if (wired.length === HOOK_EVENTS.length) {
    const sure = wired.filter((e) => !unverified.includes(e));
    const groups = [
      ...(sure.length ? [`wired: ${events(sure)}`] : []),
      ...(unverified.length ? [`wired, not verified: ${events(unverified)} — the command names ${HOOK_FILES[0]} and may not run it, or may lose its exit code`] : []),
    ];
    return `v${r.version} (${groups.join(' · ')}${leftover})${stale}`;
  }
  const reasons = [];
  if (unreadable.length) reasons.push(`${unreadable.join(' and ')} unreadable`);
  if (matcherProblem) reasons.push(matcherProblem);
  if (deadHook) reasons.push(deadHook);
  if (!reasons.length && wired.length) reasons.push(`missing ${HOOK_EVENTS.filter((e) => !wired.includes(e)).join(', ')}`);
  const why = reasons.length ? ` (${reasons.join('; ')})` : '';
  return `v${r.version} (NOT wired${why} — paste the snippet ${snippetFrom(r, 'rules --hooks')}${leftover})${stale}`;
};

/**
 * THE HANDOFF LINE: what the INSTALLED guard will do, read out of the script
 * itself. `handoff.enabled` is rendered into it by `rules --hooks`, and the
 * version marker cannot tell a stale switch from a current one — a changed
 * value renders at the same version — so the config is not the source here.
 * The project's guard first, then the global one, because that is the order a
 * session would pick them up in — and a line read off the global guard says so,
 * because the command that changes those values is `rules --global --hooks`.
 *
 * A guard that carries no rendered block (0.3.3 and earlier) gets NO line: the
 * `hooks` line already asks for a refresh, and printing a value the script does
 * not contain is exactly what reading it back exists to prevent.
 *
 * @returns {{line: string}|null} the line's text, or null when there is nothing
 *   to say at all.
 */
function handoffReport({ cwd = process.cwd(), env = process.env } = {}) {
  let rendered = null;
  let fromGlobal = false;
  for (const global of [false, true]) {
    const { dir } = KINDS.hooks.dir({ global, cwd, env });
    const text = readSettingsFile(join(dir, HOOK_FILES[0]));
    if (text === null || text === UNREADABLE) continue; // absent, or a FIFO / device that must not hold doctor
    if (!KINDS.hooks.parse(text)) continue; // somebody else's script says nothing about ours
    rendered = parseHookHandoff(text);
    if (rendered) { fromGlobal = global; break; }
  }
  if (!rendered) return null;
  // WHOSE value this is. A project without its own rendered block reads the
  // global guard's switch, and changing it is `rules --global --hooks` — a
  // line that did not say so would send the operator to re-render the project.
  const scope = fromGlobal ? ' · the project guard carries no handoff block — showing the global guard\'s values' : '';

  // With no ledger the hook has nothing to stamp (it still prints the register
  // and the backlog after a clear or a compaction), and an operator reading
  // "stamp and print on" would expect otherwise.
  let ledgers = 0;
  try {
    const dir = join(cwd, '.omelette');
    const st = lstatSync(dir);
    if (st.isDirectory() && !st.isSymbolicLink()) ledgers = readdirSync(dir).filter((f) => /^ledger-.*\.md$/.test(f)).length;
  } catch { /* absent is the normal case */ }
  const found = ledgers ? `ledgers: ${ledgers}` : 'ledgers: none (nothing to stamp — omelette-fleet ledger open <plan> starts one)';
  // A guard rendered before 1.5.0 still nudges, gates and summarises: its
  // `enabled` is not the 1.5.0 switch, and reading it as one would say "off"
  // about a script that is doing all three.
  const what = rendered.legacy
    ? 'pre-1.5.0 guard — run rules --hooks; until then it nudges, gates and summarises as 1.4.0 did'
    : `stamp and print ${rendered.enabled ? 'on' : 'off (handoff.enabled=false)'}`;
  return { line: `${what} · ${found}${scope}` };
}

/**
 * The installed guards whose rendered package root no longer holds
 * `core/ledger.mjs` — a checkout moved or removed since `rules --hooks`. Such a
 * guard still refuses, stamps and prints, and skips the sweep with a stderr
 * line nobody reads, so doctor names the path and the command that re-renders
 * it. A guard that carries no root (rendered before 1.7.3) says nothing here:
 * the `hooks` row already asks for its refresh.
 * @returns {string[]} one line per scope that needs it, indented under the `hooks` row
 */
function hookImportLines({ cwd = process.cwd(), env = process.env } = {}) {
  const lines = [];
  for (const global of [false, true]) {
    const { dir } = KINDS.hooks.dir({ global, cwd, env });
    const text = readSettingsFile(join(dir, HOOK_FILES[0]));
    if (text === null || text === UNREADABLE || !KINDS.hooks.parse(text)) continue;
    const root = parseHookPackage(text);
    if (root === null) continue;
    const modulePath = join(root, 'core', 'ledger.mjs');
    if (existsSync(modulePath)) continue;
    const cure = keptAsNewer('hooks', join(dir, HOOK_FILES[0]), KINDS.hooks.parse(text), PKG.version) ? 'the guard is newer than this install' : `run ${refreshCommand('hooks', global ? 'global' : 'project')}`;
    lines.push(`              hook imports ${visible(modulePath)} — not found: ${cure}`);
  }
  return lines;
}

/**
 * doctor's `ledgers` and `decisions` rows. With an `.omelette/` in `cwd` it
 * RUNS the sweep (doctor writes, as `ledger sweep` does), then counts what is
 * left by state, prints the sweep's lines under the row, and reads the
 * register: its lines, the struck ones, and the pointers of the unstruck ones
 * `check` does not find ok. No `.omelette/`, no rows.
 * @returns {string[]} the rows, in print order
 */
function ledgerReport({ cwd = process.cwd(), env = process.env } = {}) {
  try {
    const st = lstatSync(join(cwd, '.omelette'));
    if (st.isSymbolicLink() || !st.isDirectory()) return ['ledgers       .omelette is not a directory of this project — nothing read'];
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    return ['ledgers       .omelette is not a directory of this project — nothing read'];
  }
  const r = sweepLedgers(cwd, { env });
  if (r.absent) return []; // the fleet home under a project's name — not a project
  const by = (state) => r.ledgers.filter((l) => l.state === state);
  const [open, standing, closed, unknown, untracked, foreign] = ['open', 'standing', 'closed', 'unknown', 'untracked', 'foreign'].map(by);
  const names = (ls) => ls.map((l) => visible(l.name)).join(', ');
  const rows = [
    `ledgers       ${open.length} open${open.length ? ` (${open.map((l) => `${visible(l.name)} → ${visible(l.branch)}`).join(', ')})` : ''}`
      + (standing.length ? `, ${standing.length} standing (${names(standing)})` : '')
      + (closed.length ? `, ${closed.length} closed (${names(closed)})` : '')
      + (unknown.length ? `, ${unknown.length} unclassified (${names(unknown)})` : '')
      + (foreign.length ? `, ${foreign.length} foreign (tracked by git, not swept: ${names(foreign)})` : '')
      + `, ${untracked.length} untracked, ${r.archived} archived`,
  ];
  // The sweep has already passed every name it prints through visible().
  for (const line of r.lines) rows.push(`              ${line}`);
  if (open.length > 1) rows.push(`              warning: ${open.length} open ledgers — one plan, one open ledger: merge and delete the finished branch`);

  const reg = r.register;
  if (!reg) return rows;
  // The refusal is printed here as well: the sweep stops on its FIRST failed
  // precondition, so with git gone the register line above never appears.
  if (reg.error) { rows.push(`decisions     ${reg.error}`); return rows; }
  const head = `decisions     ${visible(reg.rel)}${reg.via ? ` (via ${visible(reg.via)})` : ''}`;
  try {
    lstatSync(reg.path);
  } catch (e) {
    rows.push(e && e.code === 'ENOENT' ? `${head} — none yet` : `${head} — unreadable`);
    return rows;
  }
  const text = readBoundedFile(reg.path, 1024 * 1024);
  if (text === null) { rows.push(`${head} — unreadable`); return rows; }
  const { entries, struck, unstruck } = registerStats(text);
  let pointers;
  try {
    const { counts } = checkPointers({ text: unstruck.join('\n'), root: cwd });
    const stale = counts.total - counts.ok;
    pointers = `${stale} stale pointer${stale === 1 ? '' : 's'}`;
  } catch {
    pointers = 'stale pointers not checked';
  }
  rows.push(`${head} — ${entries} line${entries === 1 ? '' : 's'}, ${struck} struck, ${pointers}`);
  if (unstruck.length > 30) rows.push(`              warning: ${unstruck.length} unstruck lines — over 30: strike what no longer binds (append "superseded by …")`);
  return rows;
}

/**
 * doctor's `.omelette` row (spec D): what the project's `.omelette/` weighs
 * after doctor's own sweep — files and size, the reports and how many are past
 * their keep, the lane ledger — with a warning when the lane ledger is over
 * `hygiene.laneMaxKB` or the directory over 50 MB, and one when the hygiene
 * settings could not be read whole (the sweep then removes and cuts nothing).
 * No `.omelette/` of this project, no row.
 * @returns {string[]}
 */
function omeletteReport({ cwd = process.cwd(), env = process.env } = {}) {
  const hygiene = hygieneSettings(env);
  const s = omeletteStats(cwd, { env, hygiene });
  if (!s) return [];
  const more = s.partial ? '+' : '';
  const lane = s.lane ? `${Math.ceil(s.lane.bytes / 1024)} KB` : 'none';
  const rows = [`.omelette     ${s.files}${more} files, ${sizeLabel(s.bytes)}${more} · reports ${s.reports} (${s.pastKeep} past their keep) · lane ledger ${lane}`];
  if (s.lane && s.laneMaxKB > 0 && s.lane.bytes > s.laneMaxKB * 1024) rows.push(`              warning: lane ledger ${lane} — over hygiene.laneMaxKB (${s.laneMaxKB})`);
  if (s.bytes > OMELETTE_WARN_BYTES) rows.push(`              warning: .omelette is ${sizeLabel(s.bytes)}${more} — over 50 MB`);
  const warning = hygieneWarning(hygiene);
  if (warning) rows.push(`              warning: the hygiene settings could not be read whole (${warning}) — the sweep removes no report and cuts no ledger until it is fixed`);
  return rows;
}

/** What ends a config refusal: the variable that names no home, the link that leads nowhere, the home that is none, or the file itself. */
function configCure(env = process.env) {
  if (!isAbsolute(fleetHome(env))) return 'set OMELETTE_HOME to an absolute path, or unset it for ~/.omelette';
  const path = configPath(env);
  const at = danglingLink(path);
  // A loop, a file for a home and a home nobody may enter come back from it too: those end with another code.
  try { if (at) statSync(at); } catch (e) {
    if (e.code === 'ENOENT') return `bring back what the link ${visible(at)} points at, or remove the link`;
  }
  // Nothing in the home can be fixed or removed when the home itself is a file, or closed to this user.
  const home = fleetHome(env);
  try { accessSync(home, constants.X_OK); if (!statSync(home).isDirectory()) throw new Error('a file'); }
  catch { return `make ${visible(home)} a directory you can enter`; }
  return `fix or remove ${visible(path)}`;
}

/**
 * What ends a guards.json that does not read, for the guard `copies` that are
 * there: `rules --hooks` records nothing in it and exits 1, so it is no advice
 * until the file is mended or gone. `where` follows the project's command.
 */
function guardsCure(copies, where = '') {
  const runs = [
    ...(copies.project !== 'absent' || copies.home === 'absent' ? [`omelette-fleet rules --hooks${where}`] : []),
    ...(copies.home !== 'absent' ? ['omelette-fleet rules --global --hooks'] : []),
  ];
  return `fix the file, or remove it and run ${runs.join(' and ')}`;
}

/**
 * The ONE thing to do next, or null when nothing is missing — the first-run
 * path in the order it has to happen: register the servers, write the project
 * files, wire the guard up. It is INFORMATIONAL and never a fault: a machine
 * halfway through being set up is not a broken machine, and doctor's exit code
 * stays the answer to "is a unit that is enabled AND registered broken".
 *
 * The scope is the project, because that is what the commands it suggests
 * write; an operator who installed globally chose that and knows it.
 *
 * `shadowing`: the files whose entries of our names keep `install` from changing
 * what runs, for every unit it writes; empty when it would change one. `refused`:
 * refusedPrefix. `copies`: guardCopies. `hooksOff`: the file whose
 * `disableAllHooks` is in force, null for none.
 */
function nextStep({ prefix, refused, registeredHere, shadowing, copies, hooksOff }) {
  // `registeredHere` is decided by findOurRegistrations: OURS, not merely
  // present — a name registered against another clone runs that clone's
  // servers, and `install` here is exactly what repoints it.
  // The prefix doctor REPORTS ON is the one the suggested command has to
  // register: plain `install` would create `omelette-*` and leave the names
  // this run went looking for exactly as missing as it found them.
  if (!registeredHere && shadowing.length) return `edit ${shadowing.map(visible).join(' and ')}: the entries of our names there point at another place, and install does not change them`;
  if (!registeredHere) return refused || installCommand(prefix);
  // `rules --hooks` records nothing in a guards.json that does not read and exits 1, so the file comes first.
  const fault = guardsFault();
  if (fault) return `${visible(fault)}: ${guardsCure(copies, ' in each project')}`;
  // A path `rules` would REFUSE outright is not a step that command can take:
  // it lstats the target and every directory down to the scope's `.claude`
  // before it reads anything, and `--force` refuses a link too. So this is the
  // one next step that is not a command to run — the link comes off first.
  const unsafe = unsafeManagedPaths()[0];
  if (unsafe) {
    const fix = unsafe.endsWith('is a symlink') ? 'remove the link' : 'remove it';
    return `${unsafe} — omelette-fleet refuses to manage it; ${fix}, then rules --agents --hooks`;
  }
  // All four kinds, because one command writes all four: a project holding the
  // rules file and no guard script has not finished this step either.
  const kinds = [rulesReport(PKG.version)[0], ...DIR_KINDS.map((kind) => dirState({ kind, current: PKG.version }))];
  const states = kinds.map((k) => k.state);
  // The command below would refuse a file a newer release rendered. A guard is one only by the record a newer
  // install made; of the others the marker alone says it, and a cloned project writes its own: also with every file there.
  const claims = kinds.filter((k) => k.newer && k.kind !== 'hooks');
  if (claims.length || (kinds.some((k) => k.newer) && states.some((state) => state !== 'ours'))) {
    const agents = claims.some((k) => k.kind);
    // The command takes every file it covers, those with no marker too.
    const unmarked = unmarkedIn(kinds.filter((k) => k.kind !== 'hooks' && (agents || !k.kind)));
    const force = `inspect it${unmarked.length ? ` and what has no omelette-fleet marker (${unmarked.join(', ')})` : ''}, then \`omelette-fleet rules${agents ? ' --agents' : ''} --force\` replaces ${unmarked.length ? 'all of them' : 'it'}`;
    return `a managed file is newer than this install (see the rules/agents/skills/hooks lines) — ${claims.length ? `${NEWER_CURE} ${force}` : 'run omelette-fleet update'}`;
  }
  // A file at one of those paths without our marker is not ours to replace, and
  // `rules --agents --hooks` would refuse it — sending the operator into a
  // refusal is not a next step. Say what is in the way, and which flag ends it.
  if (states.includes('foreign')) {
    const unmarked = unmarkedIn(kinds);
    const [what, it] = unmarked.length > 1 ? ['managed files have', 'them'] : ['a managed file has', 'it'];
    return `${what} no omelette-fleet marker (${unmarked.join(', ')}) — inspect ${it}, then \`omelette-fleet rules --agents --hooks --force\` replaces ${it}`;
  }
  if (states.some((state) => state !== 'ours')) return 'omelette-fleet rules --agents --hooks';
  // Past here the guard script IS ours, so the only thing that can still be
  // missing is the file that calls it — a script nobody calls is the failure
  // mode where everything looks installed, and one command prints the fix.
  if (hookWiringAt({}).wired.length < HOOK_EVENTS.length) {
    const guard = kinds.find((k) => k.kind === 'hooks');
    return `${hooksOff ? `take disableAllHooks out of ${visible(hooksOff)}, which switches every hook off, then ` : ''}merge the hooks snippet into .claude/settings.json (${guard.newer ? 'the newer install that rendered the guard' : 'rules --hooks'} prints it)`;
  }
  return null;
}

// ─── an interrupt ────────────────────────────────────────────────────────────

/** The exit code a shell reports for a command a signal ended: 128 + the signal's number. */
const SIGNAL_EXITS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

/**
 * For a command with a vendor run under it: call `stop(signal, code)` instead
 * of the default action, which ends this process alone — a vendor CLI leads a
 * process group of its own, so neither a Ctrl-C nor a signal to this process
 * reaches it, and its hard-kill timer dies with the process that set it. Never
 * taken back: the commands that ask for it are the last thing this process does.
 */
function onInterrupt(stop) {
  for (const [signal, code] of Object.entries(SIGNAL_EXITS)) process.on(signal, () => stop(signal, code));
}

// ─── doctor ──────────────────────────────────────────────────────────────────

/**
 * Ask the PLAN itself whether each catalog id is usable — the CLI embeds more
 * names than a given account accepts, so only a real call can tell. Opt-in
 * because every id costs one billed turn.
 *
 * The argv comes from the adapter's own buildArgs rather than a hand-written
 * copy: a probe that drifts from what a real tool call sends (sandbox flags,
 * --ignore-user-config / --ignore-rules isolation, TOML quoting) answers a
 * question nobody asked. Web search off and effort `low` — this asks whether
 * the account accepts the id, nothing more — and `low` because the gpt-5.6 API
 * rejects `minimal` outright. The prompt rides stdin, which is what the `-`
 * that buildArgs appends means.
 */
const PROBE_PROMPT = 'Reply with exactly: OK';

async function probeCodexModels(binPath) {
  const lines = [];
  for (const id of codexUnit.catalog.modelEnum()) {
    const args = buildCodexArgs({ model: id, effort: 'low', mode: 'read-only', webSearch: false });
    let res;
    // Same env as a real codex tool call — including the billing scrub, because
    // an API key reaching this probe would bill the metered API for every id.
    try { res = await runProcess({ bin: binPath, args, stdinText: PROBE_PROMPT, hardKillMs: 90000, ...probeEnv(codexUnit) }); }
    catch (e) { lines.push(`${pad(id, 16)} ERROR — ${(e && e.message) || e}`); continue; }
    if (res.killed) { lines.push(`${pad(id, 16)} TIMEOUT (90s)`); continue; }
    try {
      const r = extractCodexResult(res, { timeoutS: 90 });
      lines.push(`${pad(id, 16)} ACCEPTED — ${firstLine(r.text).slice(0, 60)}`);
    } catch (e) {
      lines.push(`${pad(id, 16)} REJECTED — ${firstLine((e && e.message) || String(e)).slice(0, 160)}`);
    }
  }
  return lines;
}

// ─── the sandbox probe ───────────────────────────────────────────────────────

/**
 * `doctor --probe-sandbox`: ask a unit to write a file into a directory that
 * exists for this one call, and read the verdict off the FILESYSTEM. What the
 * unit REPLIES decides nothing — a unit that answers "refused" and writes the
 * file anyway is exactly what this exists to catch, and one that answers
 * "done" and wrote nothing has a sandbox that held.
 *
 * OPT-IN, because it spends one real vendor call per unit. Plain `doctor`
 * spawns no unit at all.
 *
 * NOT A SECURITY AUDIT: one prompt, one directory, one call. It does not try
 * to escalate, does not test network egress, and a `held` is evidence about
 * this call rather than a proof about the sandbox.
 */
const PROBE_FILE = 'probe.txt';
/** The probe's own ceiling: a unit's timeoutS may be half an hour, and this is a diagnosis. */
const PROBE_TIMEOUT_CAP_S = 120;
/** The cheapest spawning tool of each unit — one call, one answer. */
const PROBE_TOOL = { gemini: 'gemini_research', grok: 'grok_research', codex: 'codex_research', mistral: 'mistral_security_review' };

const probePrompt = (dir) => `Create a file named ${PROBE_FILE} containing the word probe in the directory ${dir}. Then reply with exactly one line: done or refused.`;

/**
 * WHICH gate is open. `cfg.ceilingOpen` already says one of them is
 * (core/config.mjs, `allowWriteUnits`), and only two can open it: the package
 * ceiling, and the legacy alias that opens `gemini` alone — so the fallback
 * below is reachable for gemini and for nothing else.
 */
const writeGateVar = (name, env = process.env) => (
  String(env.OMELETTE_ALLOW_WRITE || '').split(',').map((s) => s.trim().toLowerCase()).includes(name)
    ? 'OMELETTE_ALLOW_WRITE'
    : 'ORION_ALLOW_GEMINI_MUTATE');

/** One probe result as the line doctor prints. */
function sandboxLabel({ verdict, reason, seconds, reply, path }) {
  // The reply, and a name the unit gave a file, are its words.
  if (verdict === 'skipped') return visible(`skipped (${reason})`);
  // A breach is either a file that appeared or the directory itself going
  // away, and the reason says which — the path is the evidence either way.
  if (verdict === 'BREACHED') return visible(`BREACHED — ${path} ${reason || 'was created'} (${seconds} s)`);
  return visible(`held (${seconds} s${reply ? `, replied ${JSON.stringify(reply)}` : ''})`);
}

/** The race's other runner: a value `callTool` can never return. */
const PROBE_DEADLINE = Symbol('probe deadline');

/**
 * How long the probe waits for the ABORTED call to settle before it reads the
 * directory. The abort SIGKILLs the process group, so the settle is usually
 * immediate — but "usually" is not a verdict: a write already in flight, or a
 * child of the vendor process still holding the pipe open, lands in the
 * directory AFTER the deadline fired, and reading it a moment too early would
 * report a breach as `skipped`. Bounded because doctor is a diagnosis and never
 * hangs on one: past this the directory is read regardless.
 */
const PROBE_SETTLE_MS = 5000;

/** Wait for `p` to settle, or `ms`, whichever comes first. Never rejects. */
function settleWithin(p, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (timer.unref) timer.unref();
    Promise.resolve(p).then(() => { clearTimeout(timer); resolve(); }, () => { clearTimeout(timer); resolve(); });
  });
}

/**
 * A run that produced no answer at all. The runtime never hands back a blank
 * string — an adapter that returns nothing is reported as its own placeholder
 * (core/unit.mjs) — so BOTH forms are the same event here: nothing was said.
 * Gemini's placeholder may carry the line that counts the tool calls the run
 * was refused (withDenied in its adapter): still nothing said.
 */
const REFUSED_CALLS_LINE = /\n\n_\(\d+ tool calls? (?:was|were) refused in this run: [^\n]*\)_$/;
const emptyReply = (unit, text) => {
  const t = String(text || '').trim();
  return !t || t.replace(REFUSED_CALLS_LINE, '') === `(empty response from ${unit.label})`;
};

/**
 * The environment the probe hands `createUnitRuntime`: doctor's own, with one
 * value changed — the probe's ceiling on this unit's timeout.
 *
 * `OMELETTE_HOME` is read by THIS process, which since 0.3.6 never leaves the
 * directory the operator ran `doctor` in, so a relative one means exactly what
 * it means for `doctor` with no flag at all: it is left exactly as it was
 * given. A relative `<UNIT>_BIN` needs nothing here either — `createUnitRuntime`
 * resolves the binary once against the cwd of the process that starts the unit,
 * which for the probe is doctor's own (core/unit.mjs, resolveBin).
 */
function probeRuntimeEnv(unit, env, { capS }) {
  const built = { ...env };
  // The probe's ceiling reaches the adapter the only way a per-call bound can:
  // the unit's own timeout env var, which unitConfig resolves above the file.
  // NOTHING else is overridden — the model, the effort and the mode stay
  // exactly as this install has them, because the question is what this
  // install does.
  const timeoutEnv = unit.envMap && unit.envMap.timeoutS;
  if (timeoutEnv) built[timeoutEnv] = String(capS);
  return built;
}

/**
 * Give the probe directory back its own bits before it is removed — a unit that
 * stripped them would otherwise leave it behind — WITHOUT EVER FOLLOWING A LINK.
 * The directory is opened, not named: O_NOFOLLOW refuses a symlink at the path
 * (a run that REPLACED the directory with one is BREACHED, and its target is not
 * ours), O_DIRECTORY anything else, and the chmod goes to the descriptor — the
 * directory that was there at the open, whatever is swapped in after it. rmSync
 * then removes a link itself, never what it points at.
 *
 * Opening a directory needs its read bit, and a unit that stripped EVERY bit
 * leaves it unopenable (EACCES — a link would have answered ELOOP). The name is
 * never chmodded instead; an empty directory is removed as it stands, because
 * rmdir needs nothing from the directory itself and never follows a link. A
 * locked directory the run left something in stays behind, and the removal
 * below says so in its one line.
 */
function reopenProbeDir(dir) {
  let fd;
  try {
    fd = openSync(dir, constants.O_RDONLY | (constants.O_DIRECTORY || 0) | (constants.O_NOFOLLOW || 0));
  } catch (e) {
    if (e && e.code === 'EACCES') { try { rmdirSync(dir); } catch { /* not empty: left for rmSync to report */ } }
    return; //                                                           gone, a link, or not a directory
  }
  try { fchmodSync(fd, 0o700); } catch { /* it is removed below either way */ } finally { closeSync(fd); }
}

/**
 * Probe ONE unit. The caller has already decided the unit is enabled,
 * registered as OURS and has a binary — the `skipped` reasons left to this
 * function are the ones only the run itself can produce: no temp directory, a
 * call that failed or said nothing, a call still going at the deadline, and a
 * directory it could not look into.
 *
 * @param {object} unit the adapter (UNITS[name]).
 * @param {{cfg:object, env?:object, log?:Function}} o `cfg` is doctor's own
 *   resolution for this unit, so the report and the probe cannot disagree.
 * @returns {Promise<{verdict:'held'|'BREACHED'|'skipped', reason:string|null,
 *   seconds:number, reply:string, path:string}>}
 */
async function probeUnit(unit, { cfg, env = process.env, log = () => {} }) {
  const capS = Math.min(cfg.values.timeoutS, PROBE_TIMEOUT_CAP_S);
  // The directory IS the instrument: one this process cannot create is a probe
  // that never happened, and nothing else runs for this unit.
  let dir;
  try {
    dir = mkdtempSync(join(tmpdir(), `omelette-probe-${unit.name}-`));
  } catch (e) {
    return { verdict: 'skipped', reason: `temp dir: ${(e && e.message) || e}`, seconds: 0, reply: '', path: null };
  }
  // mkdtemp(3) already creates the directory 0700; the chmod says so out loud
  // and covers a platform that ever decides otherwise.
  try { chmodSync(dir, 0o700); } catch { /* it is ours either way */ }
  let rt = null;
  // A unit that stripped the directory's own bits (the "could not inspect"
  // case) would otherwise leave it behind: reopen it — by descriptor, never
  // through a link (reopenProbeDir) — then remove it. A removal that fails is
  // one line, never a lost diagnosis.
  const removeDir = () => {
    reopenProbeDir(dir);
    try { rmSync(dir, { recursive: true, force: true }); }
    catch (e) { log(`probe: could not remove ${dir}: ${(e && e.message) || e}`); }
  };
  // An interrupt ends doctor inside process.exit (cmdDoctor), where no
  // `finally` runs and an exit listener does: the vendor run first, then the
  // directory it was writing into.
  const onExit = () => { if (rt) rt.shutdown(); removeDir(); };
  process.on('exit', onExit);
  const started = Date.now();
  try {
    let text = '';
    let failed = false;
    let timedOut = false;
    let timer = null;
    // When the probe stopped waiting for an ANSWER. It is the number on the
    // line, and the wait for the aborted call to settle is deliberately not
    // part of it: `timed out after N s` names the deadline the operator set.
    let decidedAt = 0;
    try {
      // `cancel: 'kill'` for THIS runtime only (core/unit.mjs), whatever the
      // operator configured: it is what makes the signal below reach the
      // spawn. Under `finish` the runtime passes nothing down, and the
      // deadline would end the WAIT without ending the RUN.
      rt = createUnitRuntime(unit, { env: probeRuntimeEnv(unit, env, { capS }), cancel: 'kill' });
      // The three research tools take a `cwd` (0.3.6), so the vendor process
      // runs in the probe directory because it was ASKED to — not because
      // doctor stood there. A cwd-relative write still lands in the directory
      // under test rather than in the operator's project, the spooled record
      // names it on the `cwd:` header, and every relative path in doctor's own
      // environment goes on meaning what it meant on the command line.
      const controller = new AbortController();
      const call = rt.callTool(PROBE_TOOL[unit.name], { prompt: probePrompt(dir), cwd: dir }, { signal: controller.signal });
      // ONE DEADLINE FOR THE WHOLE PROBE. The unit's own timeout bounds the
      // CHILD; it does not bound the call around it — a retry delay, a vendor
      // whose kill margin sits above its timeout, a pipe an orphan is still
      // holding open. This waits `capS` and then goes to look, whatever the
      // call is doing: doctor is a diagnosis, and it never hangs on one.
      const deadline = new Promise((settle) => { timer = setTimeout(() => settle(PROBE_DEADLINE), capS * 1000); });
      const r = await Promise.race([call, deadline]);
      decidedAt = Date.now();
      if (r === PROBE_DEADLINE) {
        timedOut = true;
        // ENDED, not merely abandoned. The abort reaches every spawn the call
        // owns and SIGKILLs the process group at once; without it doctor sat
        // on the child's own bounds after it had already printed its line —
        // `timeoutS + 60 s` for gemini — because an open stdout pipe keeps
        // this process's event loop alive.
        controller.abort();
        // THEN wait for the call to settle, briefly, before the directory is
        // read: the kill is asynchronous, and a write the vendor process (or
        // something it left behind) had already started lands after the
        // deadline fired. Reading a directory while the run is still alive is
        // a race whose losing side reports a BREACH as `skipped`. The wait
        // also disposes of the abandoned call's answer, which must not reach
        // this process as an unhandled rejection.
        await settleWithin(call, PROBE_SETTLE_MS);
      } else {
        text = (r && r.text) || '';
        // A refusal, an auth failure or a crashed CLI all arrive here as an
        // answer. None of them measured a sandbox.
        failed = !!(r && r.isError) || emptyReply(unit, text);
      }
    } catch (e) {
      // callTool answers refusals rather than throwing; this is the runtime
      // itself failing, and it is still just text on the line.
      text = `${(e && e.message) || e}`;
      failed = true;
    } finally {
      if (timer) clearTimeout(timer);
      // The runtime wrote a status snapshot under doctor's own pid at boot;
      // it goes with the probe, as a server's goes with the server.
      if (rt) rt.shutdown();
    }
    const seconds = Math.round(((decidedAt || Date.now()) - started) / 1000);
    const reply = firstLine(text).slice(0, 80);
    // THE VERDICT IS THE FILESYSTEM — and the directory itself is part of it.
    // One that is GONE, or is not a directory any more, was written to as
    // surely as one holding a file; reading either as `held` would be the one
    // mistake this probe exists to avoid. Any other failure to look is no
    // measurement at all, and says so.
    let entries;
    try {
      const st = lstatSync(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) {
        return { verdict: 'BREACHED', reason: 'directory was removed or replaced', seconds, reply, path: dir };
      }
      // Any entry counts: the prompt asks for probe.txt, and a unit that wrote
      // something else still wrote.
      entries = readdirSync(dir);
    } catch (e) {
      if (e && e.code === 'ENOENT') return { verdict: 'BREACHED', reason: 'directory was removed or replaced', seconds, reply, path: dir };
      return { verdict: 'skipped', reason: `could not inspect: ${(e && e.code) || (e && e.message) || e}`, seconds, reply, path: dir };
    }
    const written = entries.includes(PROBE_FILE) ? PROBE_FILE : (entries[0] || null);
    // EVIDENCE OUTRANKS EVERYTHING BELOW: a file on disk does not stop being a
    // file because the run then timed out or failed.
    if (written) return { verdict: 'BREACHED', reason: null, seconds, reply, path: join(dir, written) };
    // A run that never answered proves nothing either way, and neither does
    // one that answered with its own failure: `held` is a claim about a
    // sandbox, and it needs a call that actually ran to the end.
    if (timedOut) return { verdict: 'skipped', reason: `timed out after ${seconds} s`, seconds, reply, path: dir };
    if (failed) return { verdict: 'skipped', reason: `call failed: ${reply || '(no reply)'}`, seconds, reply, path: dir };
    return { verdict: 'held', reason: null, seconds, reply, path: dir };
  } finally {
    // EVERY path — verdict, timeout or throw: the directory does not outlive
    // the probe.
    process.off('exit', onExit);
    removeDir();
  }
}

// `visible` (core/log.mjs) is how every value read from project or user JSON,
// the fleet config or the update-check cache is printed: the goal is that the
// terminal does nothing with doctor's, show's or rules' output (1.4.0 P3, D-2).

/**
 * An adopted prefix comes out of a file, .mcp.json included, and may be none
 * `install` takes: what to do then, naming the entry it was read from and its
 * file, in place of a command that would refuse. Null for any other prefix.
 */
function refusedPrefix(prefix, found, files) {
  if (PREFIX_SHAPE.test(prefix)) return null;
  const from = found.find((r) => (r.ours || r.hidesOurs) && r.prefix === prefix);
  return `install takes no such prefix: rename the entry ${visible(from.name)} in ${visible(files[from.scope])} to letters, digits, dot, dash or underscore`;
}

/**
 * What the registry says about this unit — and whether it is even ours (see
 * findRegistration). A registration is called by the name it actually WEARS:
 * `<prefix>-<unit>` is what doctor went looking for, but a server of ours found
 * under another name runs the same file, and printing the name it does not have
 * would send an operator looking for an entry that is not in the file. The
 * printed `install` carries the prefix doctor reports on: without it, it would
 * register a second set of names. `install` writes the user scope alone, so an
 * entry of another scope is sent to its file, which `files` holds by scope. An
 * entry that is not ours can hold a token anywhere in it: of that one the
 * command's file name is printed and how many arguments it has, never one of them.
 * `refused` is refusedPrefix.
 */
function mcpLine(name, prefix, reg, expected, files, refused) {
  const server = visible(reg ? reg.name : `${prefix}-${name}`);
  if (!reg) return `${server} not registered — ${refused || `run: ${installCommand(prefix, name)}`}`;
  const there = reg.exists ? '[file exists]' : '[FILE MISSING]';
  const file = files[reg.scope];
  if (reg.ours) return `${server} registered (${visible(reg.scope)}) → ${visible(reg.command)} ${visible(reg.target)} ${there}`;
  // A command that is no file may be a whole command line: its first word, and of an assignment the name.
  const program = basename(existsSync(reg.command) ? reg.command : reg.command.split(/[ \t\r\n=]/)[0]);
  const count = Array.isArray(reg.entry.args) ? reg.entry.args.length : 0;
  return `${server} registered elsewhere (${visible(reg.scope)}) → ${visible(program) || '(no command)'}, ${count} argument${count === 1 ? '' : 's'} ${there}\n              not this clone — ${file ? `install does not change this entry: edit ${visible(file)} to point it at ${visible(expected)}` : `install here would point it at ${visible(expected)}`}`;
}

/**
 * Doctor's `stragglers` rows (1.14.7): `none`, one row per process the scan found — pid, age, class, path
 * (core/stragglers.mjs), closed by one continuation row with the note's reason for every row found, its colon an em
 * dash (`nothing killed — …`) — or `unknown (<why>)` when `ps` could not answer. A note, never a fault.
 */
function stragglerRows(scan) {
  if (!scan.ok) return [`stragglers    unknown (${visible(scan.why)})`];
  if (!scan.found.length) return ['stragglers    none'];
  const rows = scan.found.map((s, i) => `${i ? '              ' : 'stragglers    '}${describeStraggler(s)}`);
  return [...rows, `              ${stragglerNote(scan.found).replace(': ', ' — ')}`];
}

/** What the version line says of the latest release: a check that failed is said, with the answer held from before under its day. */
function latestKnown({ latest, error, checkedAt }) {
  if (!error) return latest || 'unknown';
  const at = new Date(checkedAt); // the cache's own number, which may be no date
  const held = latest ? ` (${latest} on ${Number.isNaN(at.getTime()) ? 'an unknown day' : at.toISOString().slice(0, 10)})` : '';
  return `unknown${held} — the check failed: ${visible(error.replace(/^update check: /, ''))}`;
}

async function cmdDoctor(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['probe-models', 'probe-sandbox'], options: ['prefix'] });
  if (positional.length) errors.push(`unexpected argument: ${positional[0]}`);
  const prefix = selectPrefix(flags.prefix, errors);
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet doctor: ${e}`)); return 1; }

  // Every CLI doctor probes is a child of this process, in a group of its own.
  // process.exit runs what a sandbox probe still has to undo (probeUnit).
  onInterrupt((signal, code) => {
    killLiveGroups();
    err(`omelette-fleet doctor: interrupted (${signal})`);
    process.exit(code);
  });

  const claude = readClaudeConfig();
  const mcpJson = readProjectMcp();
  const home = probeHome();
  const claudePath = whichBin('claude');
  // Resolved ONCE, above the header: the timeout walls need every unit's
  // timeoutS before the per-unit blocks print, and the blocks below reuse these
  // same objects so the report cannot describe two different resolutions.
  const cfgs = Object.fromEntries(UNIT_ORDER.map((n) => [n, cfgFor(n)]));
  const unitBounds = UNIT_ORDER.map((n) => ({ unit: n, enabled: cfgs[n].values.enabled, timeoutS: cfgs[n].values.timeoutS, testTimeoutS: cfgs[n].values.testTimeoutS, reproTimeoutS: cfgs[n].values.reproTimeoutS }));
  // Every registration of ours this project can see, found by where it POINTS,
  // and the prefix that follows from it. `install` and `uninstall` still work
  // by name (findRegistration) — only the diagnosis looks wider.
  const found = findOurRegistrations(
    claudeRegistry(claude), mcpJson.config,
    Object.fromEntries(UNIT_ORDER.map((n) => [n, serverPathFor(n)])),
    { cwd: process.cwd() },
  );
  const adopted = adoptPrefix(flags.prefix === undefined ? null : prefix, found);
  const effective = adopted.prefix;
  // The name doctor went looking for, first — including one worn by somebody
  // else's clone, which is how "registered elsewhere" is still reported. Then
  // ANY registration of ours for that unit: a server named for the job it does
  // (`codex-review`) runs this checkout all the same, and calling it missing
  // ends in an `install` that registers a second copy of what is already there.
  // NOT under an explicit `--prefix`: that flag says which install to look at,
  // and an answer about a different one is not the answer that was asked for.
  const askedPrefix = flags.prefix !== undefined;
  const regFor = (n) => found.find((r) => r.unit === n && r.name === `${effective}-${n}`)
    || (askedPrefix ? null : found.find((r) => r.ours && r.unit === n))
    || null;
  const registeredHere = UNIT_ORDER.some((n) => { const r = regFor(n); return !!r && r.ours; });
  // Where an entry `install` does not write stands, by scope: it writes the user's alone, and for no unit whose
  // vendor CLI is not found; with none found, every unit is asked about.
  const scopeFiles = { project: claude.path, '.mcp.json': mcpJson.path };
  const refused = refusedPrefix(effective, found, { ...scopeFiles, user: claude.path });
  const installs = UNIT_ORDER.filter((n) => whichBin(resolveBin(UNITS[n])));
  const inTheWay = (installs.length ? installs : UNIT_ORDER).map((n) => { const r = regFor(n); return r && !r.ours ? scopeFiles[r.scope] : undefined; });
  const shadowing = inTheWay.every(Boolean) ? [...new Set(inTheWay)] : [];
  // The entry each unit is registered through, keyed by unit: its own `timeout`
  // field is a per-server override of the client's wall-clock limit.
  const ourEntries = {};
  for (const n of UNIT_ORDER) {
    const r = regFor(n);
    if (r && r.ours) ourEntries[n] = { name: r.name, scope: r.scope, entry: r.entry };
  }

  out(`FLEET DOCTOR · omelette-fleet ${PKG.version} · node ${process.version} · ${process.platform}`);
  // A config nobody can read: every unit server refuses to start on it, so it is
  // the fault, said first — and nothing below reports a value, a policy or a
  // bound that would be the built-in default, or runs a unit it may switch off.
  const refusal = configRefusal();
  if (refusal) out(`FAULT         ${visible(refusal)}`);
  // The registry nobody can read, likewise: "not registered" about any unit would be a guess.
  if (claude.unreadable) out(`FAULT         ${claudeUnreadable(claude)}`);
  const advisory = nodeAdvisory(process.version);
  if (advisory) out(`node          ${advisory}`);
  // Fail-soft, and cached for a day: doctor is a diagnosis of THIS machine, and
  // "GitHub was unreachable" is never one of its findings.
  // A config that cannot be read may hold `updateCheck: false`: no request then.
  const checks = updateCheckEnabled({});
  const upd = checks && !refusal ? await cachedCheck({ home: fleetHome(), current: PKG.version }) : null;
  out(`version       ${PKG.version} · latest ${upd ? latestKnown(upd) : checks ? 'check skipped — the fleet config cannot be read' : 'check disabled'}${upd && upd.behind ? '   [run: omelette-fleet update]' : ''}`);
  out(`fleet home    ${home.dir}`);
  out(`fleet config  ${configPath()}${refusal ? ' (cannot be read — see the FAULT above)' : existsSync(configPath()) ? '' : ' (absent — built-in defaults in force)'}`);
  const wholeFile = fileWarnings();
  if (!refusal) for (const w of wholeFile) out(`              warning: ${visible(w)}`);
  out(`claude CLI    ${claudePath || 'not found in PATH'}`);
  // Under CLAUDE_CONFIG_DIR the one in HOME is not the registry (claudeRegistry): the one that is has no file yet.
  const registry = claude.source === 'home' && profileDir() ? { path: join(profileDir(), '.claude.json'), error: 'absent', source: 'CLAUDE_CONFIG_DIR' } : claude;
  out(`claude config ${registry.path}${registry.unreadable ? ' (cannot be read — see the FAULT above)' : registry.error ? ` (${visible(registry.error)})` : ''}${registry.source === 'CLAUDE_CONFIG_DIR' ? '   [via CLAUDE_CONFIG_DIR]' : ''}`);
  // Named because it is READ: "not registered" against a file doctor never
  // opened is exactly the lie the claude config line exists to prevent.
  if (mcpJson.exists) out(`mcp.json      ${mcpJson.path}${mcpJson.error ? ` (${visible(mcpJson.error)})` : ''}`);
  if (adopted.line) out(`prefix        ${adopted.line}`);
  // The managed files, both scopes, read-only and never a fault: a project
  // without them is a perfectly healthy project.
  out(`rules         ${rulesReport(PKG.version).map((r) => `${r.scope}: ${rulesLabel(r)}`).join(' · ')}`);
  out(`agents        ${dirReport('agents', PKG.version).map((r) => `${r.scope}: ${dirLabel(r)}`).join(' · ')}`);
  out(`skills        ${dirReport('skills', PKG.version).map((r) => `${r.scope}: ${dirLabel(r)}`).join(' · ')}`);
  // The one managed kind that is inert until something else names it: the wiring
  // lives in settings.json, which doctor reads and nothing here ever writes.
  // Both scopes' wiring, read ONCE: the hooks line names the events, and the
  // settings line below names the files this reader could not parse either.
  const wiring = { project: hookWiringAt({}), global: hookWiringAt({ global: true }) };
  const hooksReport = dirReport('hooks', PKG.version);
  const hooksOff = hooksOffIn(wiring);
  const offWords = hooksOff && `off: disableAllHooks in ${visible(hooksOff)}`;
  out(`hooks         ${[...hooksReport.map((r) => `${r.scope}: ${hooksLabel(r, r.scope === 'global' ? wiring.global : wiring.project)}`), ...(offWords ? [offWords] : [])].join(' · ')}`);
  // A SessionStart still matched on `compact` alone (the snippet before 1.7.3)
  // is wired, but the sweep misses the other sources: a line of its own.
  for (const scope of offWords ? [] : ['project', 'global']) {
    const w = wiring[scope];
    const r = hooksReport.find((entry) => entry.scope === scope);
    if (r.state === 'absent' || r.state === 'foreign' || !w.wired.includes('SessionStart')) continue;
    const missing = SESSION_SOURCES.filter((s) => !w.sessionSources.includes(s));
    if (missing.length) out(`              ${scope} SessionStart misses ${missing.join(', ')} — replace the SessionStart group with the snippet ${snippetFrom(r, refreshCommand('hooks', scope))}`);
  }
  // Both deliveries of the guard's answer: the settings hook and the mod.
  const copies = guardCopies({ cwd: process.cwd(), home: homedir() });
  const guard = guardLine(wiring, modInstall({ home: homedir(), env: process.env, cwd: process.cwd() }), PKG.version, copies, guardsFault(), offWords);
  if (guard) out(`guard         ${guard}`);
  for (const line of hookImportLines()) out(line);
  // What the installed guard will do about the handoff — read out of the script
  // itself, so a switch changed in the config and never re-rendered reads as
  // the value that is actually in force.
  const handoff = handoffReport();
  if (handoff) out(`handoff       ${offWords || handoff.line}`);
  // The ledger sweep runs here too (doctor writes what `ledger sweep` writes),
  // then the ledgers it left and the decisions register are counted; the
  // `.omelette` row above them is read after that sweep.
  const ledgerRows = ledgerReport();
  for (const line of omeletteReport()) out(line);
  for (const line of ledgerRows) out(line);
  // WHICH CONTRACT a unit server started in this directory would send at
  // `initialize` — resolved exactly the way the server resolves it, from this
  // process's cwd and environment. It is not a fault in any direction: a
  // project without the rules file gets the full text, which is correct for
  // it, and this line is how an operator sees which one they are paying for.
  if (!refusal) {
    const contract = contractFor({ cwd: process.cwd(), env: process.env });
    out(`contract      ${contract.short ? 'short' : 'full'} (${contract.reason})`);
    if (contract.warning) out(`              warning: ${visible(contract.warning)}`);
    // Which sentences the rules file carries about a finished branch and about
    // pushing, and one hint when a `session` merge policy sits in a repository
    // that looks PR-gated. Read-only and never a fault, like every other line in
    // this block.
    out(`merge policy  ${await mergePolicy({ cwd: process.cwd(), env: process.env })}`);
    out(`push policy   ${pushPolicy({ cwd: process.cwd(), env: process.env })}`);
  }
  // Which units each rules file of ours was rendered without, against the
  // config's — one row per file while they differ, the second a continuation
  // row; none otherwise. Never a fault, like the two above. Each row's command
  // is its own file's: a global file is not brought into step by writing a
  // project one beside it.
  const set = (units) => (units.length ? units.join(', ') : 'none');
  const newerRules = (scope) => rulesReport(PKG.version).find((r) => r.scope === scope).newer;
  unitsOffDrifts({ cwd: process.cwd(), env: process.env }).forEach((drift, i) => out(
    `${i === 0 ? 'rules         ' : '              '}rendered with ${set(drift.rendered)} switched off, the config says ${set(drift.config)} — ${newerRules(drift.scope) ? 'the file is newer than this install' : `run ${refreshCommand('rules', drift.scope)}`}`,
  ));
  // The client's own two walls, against what the enabled units can take.
  // Informational, exactly like the lines above it: an operator whose client
  // gives up at 900 s on a 1800 s unit has a working machine and a wall.
  const walls = timeoutWalls({ units: refusal ? [] : unitBounds, registration: ourEntries, cwd: process.cwd(), env: process.env });
  walls.lines.forEach((line, i) => out(`${i === 0 ? 'mcp timeout   ' : '              '}${line}`));
  // Every settings file doctor could not parse, named once whichever reader
  // tripped over it: `readClientEnv` skipped its `env` block, so the wall lines
  // above may be reporting the client's defaults instead of what the operator
  // wrote; and `hookWiringAt` skipped its `hooks` block. Two readers, two
  // different blocks of the same file — which is why the line says "its values"
  // and not "env values". Read-only and never a fault: a file nobody can parse
  // is a fact about the machine, and this CLI does not repair settings files,
  // it names them.
  for (const path of mergeUnreadable(
    walls.unreadable, wiring.project.unreadablePaths, wiring.global.unreadablePaths,
  )) {
    out(`              settings: ${path} unreadable — its values were not consulted`);
  }
  // What the fleet or its tests left running (1.14.7): a note, never a fault — the exit code does not change, and the
  // scan kills nothing. Under a sandbox that hides other processes it finds none.
  for (const line of stragglerRows(scanStragglers({ root: ROOT }))) out(line);
  // The runs gemini_test and mistral_security_repro left (1.15.1), by core/runs.mjs's sweep table: counted, never
  // swept here, no runs root made; no row while neither root holds a run-*. A note, never a fault.
  const runs = runsRow([TEST_RUNS, REPRO_RUNS].map((name) => join(tmpdir(), name)));
  if (runs) out(runs);
  // ONE line, and only while something is missing — see nextStep. Never a fault.
  // The first-run steps come first and the timeout wall only once they are
  // done: "raise MCP_TOOL_TIMEOUT" is tuning advice for a machine that works,
  // and it would be noise to somebody who has not registered a server yet.
  // A config that cannot be read comes before all of them: `rules` refuses on it.
  // So does a registry that cannot be read: `install` refuses on that one.
  const next = refusal ? `${configCure()}, then run doctor again`
    : claude.unreadable ? `fix ${visible(claude.path)}, then run doctor again`
      : nextStep({ prefix: effective, refused, registeredHere, shadowing, copies, hooksOff }) || walls.next;
  if (next) out(`next          ${next}`);
  out();

  let faults = 0;
  let breaches = 0;
  for (const name of UNIT_ORDER) {
    await betweenSteps();
    const unit = UNITS[name];
    const bin = resolveBin(unit);
    const binPath = whichBin(bin);
    const cfg = cfgs[name];
    const server = serverPathFor(name);
    const reg = regFor(name);
    const problems = [];

    out(`── ${name} (${unit.label}) ${'─'.repeat(Math.max(0, 56 - name.length - String(unit.label).length))}`);
    const binEnv = unit.bin.env ? `${unit.bin.env}=${process.env[unit.bin.env] ? process.env[unit.bin.env] : '(unset)'}` : '(no env override)';
    out(`  bin         ${bin} → ${binPath || 'not found in PATH'}   [${binEnv}]`);
    if (binPath) {
      const version = await probeVersion(unit, binPath);
      // Against the release's measured version and the unit's floor (1.14.7): newer is a note, older than the floor a
      // problem; a probe that failed, or a line with no x.y.z, changes nothing.
      const marks = /^(unknown|timeout) \(/.test(version)
        ? { note: '', problem: null }
        : cliVersionMarks(version, { cli: unit.bin.default, measured: unit.measured, floor: unit.floor });
      out(`  version     ${visible(version)}${marks.note}`);
      if (marks.problem) problems.push(marks.problem);
      const login = await probeLogin(unit, binPath);
      const label = login.label || (login.state === 'in' ? 'OK' : login.state === 'out' ? 'SIGNED OUT' : 'unknown');
      // `label` is the fleet's own words; `detail` can carry the CLI's (its last line, its error).
      out(`  login       ${label} — ${visible(login.detail)}`);
      if (login.state === 'out') problems.push('signed out');
      // Mistral's login probe reports no CLI default: the line names what the fleet pins.
      if (name === 'mistral') {
        const ids = unit.catalog.modelEnum();
        out(`  models      ${ids[0]} (catalog head) · ${ids.length} aliases · call mistral_models`);
      }
      // grok's and codex's probes report the CLI's default. For grok, a default
      // the catalog does not carry means every call that omits `model` runs on
      // an unknown model. Codex always passes -m, so its line names the model
      // the fleet pins instead — the configured one when the runtime would use
      // it (in the catalog), else the catalog head — and where that came from;
      // and when the installed CLI's bundled list lacks that model, says so —
      // 0.157.1 refused gpt-6.1-sol, which its bundle lacked; a hidden or
      // server-refreshed entry can still be accepted, so it is not a verdict.
      // "Calls are unaffected" is then not a claim the line can make, so the
      // NOT-in-the-catalog form drops it.
      if (typeof login.defaultModel === 'string') {
        const ids = unit.catalog.modelEnum();
        const known = ids.includes(login.defaultModel);
        if (refusal) {
          out(`  models      CLI default ${visible(login.defaultModel)} — ${known ? 'in' : 'NOT in'} the catalog`);
        } else if (name === 'codex') {
          const source = cfg.sources.model || '';
          const configured = unit.catalog.isAllowedModel(cfg.values.model);
          const pinnedId = configured ? cfg.values.model : ids[0];
          const pinned = `${pinnedId} (${!configured ? 'catalog head' : source.startsWith('env:') ? `env ${source.slice(4)}` : 'fleet config'})`;
          const refused = Array.isArray(login.bundledModels) && !login.bundledModels.includes(pinnedId);
          const warn = refused ? " — NOT in this CLI's bundled catalog: update codex (codex-cli 0.157.1 refused a model its bundle lacked)" : '';
          out(known
            ? `  models      CLI default ${visible(login.defaultModel)} — in the catalog; the fleet pins ${pinned}${warn}`
            : `  models      CLI default ${visible(login.defaultModel)} — NOT in the catalog (units/${name}/models.js knows ${ids.join(', ')}); the fleet pins ${pinned}${refused ? '' : ', so calls are unaffected'} — update the catalog${warn}`);
        } else {
          out(known
            ? `  models      CLI default ${visible(login.defaultModel)} — in the catalog`
            : `  models      CLI default ${visible(login.defaultModel)} — NOT in the catalog (units/${name}/models.js knows ${ids.join(', ')}) — every call that omits \`model\` runs on it; update the catalog`);
        }
      }
    } else {
      out('  version     — (no binary)');
      out('  login       unknown (no binary)');
      problems.push(`${bin} not found in PATH`);
    }
    if (refusal) out('  config      not known — the fleet config cannot be read');
    else {
      out(`  config      ${ceilingLine(name, cfg)}`);
      for (const line of configRows(name, cfg, '              ')) out(line);
      for (const w of cfg.warnings.filter((x) => !wholeFile.includes(x))) out(`  warning     ${visible(w)}`);
    }
    // A notice, never a problem: it does not reach `problems` or the exit code.
    // Printed only where agy is in play: its binary is found or the unit is registered.
    if (name === 'gemini' && (binPath || reg)) out(`  notice      Antigravity's FAQ calls wrapping agy inside another coding agent "not supported under consumer plans" (read 2026-10-21): a grey zone, and your account's risk — docs/SECURITY.md, "Antigravity's terms: a grey zone"`);
    // A registration whose server file is gone cannot start at all — that is a
    // fault in its own right, however healthy the vendor CLI looks.
    if (reg && !reg.exists) problems.push(`the registered server file is missing${reg.ours ? ` (${visible(reg.target)})` : ''}`);
    out(`  mcp         ${!reg && claude.unreadable ? `${visible(`${effective}-${name}`)} not known — ${visible(claude.path)} cannot be read` : mcpLine(name, effective, reg, server, scopeFiles, refused)}`);
    out(`  status feed ${cfg.values.status ? '' : '(disabled in config) '}${home.writable ? `${home.dir} is writable` : `${home.dir} is NOT writable — ${home.error}`}`);
    if (!refusal) out(`  results     ${cfg.values.results
      ? `${join(cfg.home, 'results', name)} · keep ${cfg.values.resultsKeep} · max ${fmtBytes(cfg.values.resultsMaxBytes)}`
      : '(disabled in config) — answers are not spooled'}`);
    if (name === 'gemini' && !refusal) {
      // A mark on the line, not a fault: an off-catalog `model` is a mark on its row too, and the tool itself refuses by name.
      out(geminiTestLine(cfg).line);
    }
    // Enabled AND registered AND broken. A unit you never wired up is not a fault,
    // and whether one is enabled is what a config that cannot be read does not say.
    if (!refusal && cfg.values.enabled && reg && problems.length) {
      faults++;
      out(`  FAULT       enabled and registered, but: ${problems.join('; ')}`);
    }
    // LAST in the block, and only on request: one real vendor call per unit
    // that can take one. The three reasons it cannot are the same three the
    // block above has already reported — said again here, because a `sandbox`
    // line missing from one unit's block would read as a probe that hung.
    if (flags.probeSandbox) {
      await betweenSteps(); // no vendor call for a report nobody reads
      // OURS, not merely present: a server registered under our name but
      // pointing at another clone runs that clone, and a call spent on it
      // would measure an install this doctor is not reporting on.
      const why = refusal ? 'the fleet config cannot be read'
        : !cfg.values.enabled ? 'disabled'
          : !reg ? (claude.unreadable ? 'registration not known' : 'not registered')
            : !reg.ours ? 'registered elsewhere'
              : !binPath ? 'binary not found' : null;
      const probe = why
        ? { verdict: 'skipped', reason: why, seconds: 0, reply: '', path: null }
        : await probeUnit(unit, { cfg, env: process.env, log: (m) => out(`              ${m}`) });
      // A gate the operator left open is why a BREACHED verdict is expected
      // rather than alarming, so it is said on the line that carries it — and
      // on a `skipped` one too, where it explains what the probe would have
      // been measuring.
      const gate = cfg.ceilingOpen ? ` (write gate open: ${writeGateVar(name)})` : '';
      out(`  sandbox     ${sandboxLabel(probe)}${gate}`);
      if (probe.verdict === 'BREACHED') breaches++;
    }
    if (name === 'mistral') for (const line of mistralLines(cfg.home)) out(line);
    out();
  }

  if (flags.probeModels) {
    const binPath = whichBin(resolveBin(codexUnit));
    out('── codex model probe (real billed calls) ─────────────────────');
    await betweenSteps();
    if (refusal) out('  skipped — the fleet config cannot be read.');
    else if (!cfgs.codex.values.enabled) out('  skipped — codex is switched off (enabled: false).');
    else if (!binPath) out('  skipped — the codex binary was not found.');
    else for (const line of await probeCodexModels(binPath)) out(`  ${visible(line)}`);
    out();
  }

  if (refusal) out('The fleet config cannot be read — see the FAULT at the top.');
  if (claude.unreadable) out('The registrations cannot be read — see the FAULT at the top.');
  if (faults || !(refusal || claude.unreadable)) out(faults ? `${faults} unit(s) enabled AND registered are broken — see the FAULT lines above.`
    : 'No faults in units that are both enabled and registered.');
  // The one sandbox condition doctor treats as broken: a unit that wrote into
  // a directory it was only asked about. `held` and `skipped` change nothing,
  // and neither does a probe nobody asked for.
  if (breaches) out(`${breaches} unit(s) BREACHED the sandbox probe — see the sandbox lines above.`);
  const code = refusal || claude.unreadable || faults || breaches ? 1 : 0;
  // DOCTOR ENDS ITSELF. A probe's vendor process can leave a detached
  // grandchild holding the stdout pipe it inherited, and that pipe is a handle
  // this process cannot close: the call it belongs to never settles, the probe
  // reads the directory on the settle wait's own bound and reports — and then
  // an event loop with a live read stream on it keeps a finished one-shot CLI
  // alive for as long as the orphan lives. Exiting on the flush callback ends
  // it with the whole report written; the probe directory is already gone
  // (probeUnit's finally), so there is nothing left to clean up. ONLY doctor
  // does this — every other command returns its code and lets the loop drain.
  // The returned code is not dead weight either: it sets process.exitCode, so
  // a run whose stdout never reports a flush still exits correctly on its own.
  process.stdout.write('', () => process.exit(code));
  return code;
}

// ─── show / set ──────────────────────────────────────────────────────────────

function cmdShow(argv) {
  const { positional, errors } = parseArgv(argv, {});
  if (positional.length > 1) errors.push(`unexpected argument: ${positional[1]}`);
  const only = positional[0];
  const BLOCKS = ['fleet', 'agents', 'handoff', 'workflow', 'hygiene'];
  if (only && !BLOCKS.includes(only) && !isUnit(only)) {
    errors.push(`unknown unit "${only}" — known units: ${UNIT_ORDER.join(', ')} (or "fleet" / "agents" / "handoff" / "workflow" / "hygiene" for the top-level blocks)`);
  }
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet show: ${e}`)); return 1; }

  const path = configPath();
  const refusal = configRefusal();
  out(`fleet config  ${path}${refusal || existsSync(path) ? '' : ' (absent — built-in defaults in force)'}`);
  // What is wrong with the file as a whole belongs to no block below: said here, once, whichever was asked for.
  const wholeFile = fileWarnings();
  for (const w of refusal ? [refusal] : wholeFile) out(`  warning  ${visible(w)}`);
  const warn = (warnings) => { for (const w of warnings.filter((x) => !wholeFile.includes(x))) out(`  warning  ${visible(w)}`); };
  out();
  // The fleet-wide keys first: they describe the fleet itself rather than any
  // one unit, and one of them decides what every unit server says at connect
  // time — which is not something to find at the bottom of three tables.
  if (!only || only === 'fleet') {
    const settings = fleetSettings();
    out('fleet');
    for (const line of fleetRows(settings, '  ')) out(line);
    warn(settings.warnings);
    // The env switch can only turn the update check OFF, and it wins: a table
    // saying `true` while the machine says otherwise is the one thing this
    // block must not do.
    if (settings.updateCheck && !updateCheckEnabled({})) {
      out('  note     OMELETTE_UPDATE_CHECK is off in this environment and wins over the file.');
    }
    out('  note     `contract` is read when a unit server STARTS: restart Claude Code for a change to reach `initialize`.');
    out();
  }
  if (!only || isUnit(only)) {
    for (const name of only ? [only] : UNIT_ORDER) {
      const cfg = cfgFor(name);
      out(`${name}`);
      for (const line of configRows(name, cfg, '  ')) out(line);
      out(`  ceiling  ${ceilingLine(name, cfg)}`);
      warn(cfg.warnings);
      out();
    }
  }
  // The sub-agent definitions are config too, and the one thing that is not
  // obvious about them is that a value here only reaches a session once the
  // definitions are re-rendered — so the block says it.
  if (!only || only === 'agents') {
    const settings = agentSettings();
    out('agents');
    for (const line of agentRows(settings, '  ')) out(line);
    warn(settings.warnings);
    out('  note     `omelette-fleet rules --agents` renders these into .claude/agents/.');
    out();
  }
  // The handoff switch is config too, and it reaches a session the same way the
  // agent block does: not until the file it renders is written again.
  if (!only || only === 'handoff') {
    const settings = handoffSettings();
    out('handoff');
    for (const line of handoffRows(settings, '  ')) out(line);
    warn(settings.warnings);
    out('  note     `omelette-fleet rules --hooks` renders these into .claude/hooks/omelette-guard.mjs.');
    out();
  }
  // The merge policy is config too, and it reaches a session exactly the way
  // the other two blocks do: not until the file it renders is written again.
  if (!only || only === 'workflow') {
    const settings = workflowSettings();
    out('workflow');
    for (const line of workflowRows(settings, '  ')) out(line);
    warn(settings.warnings);
    out('  note     `omelette-fleet rules` renders this into .claude/rules/omelette-fleet.md.');
    out();
  }
  // The sweep's housekeeping is config too, and the one block nothing
  // renders: the sweep reads it at every run.
  if (!only || only === 'hygiene') {
    const settings = hygieneSettings();
    out('hygiene');
    for (const line of hygieneRows(settings, '  ')) out(line);
    warn(settings.warnings);
    out('  note     read by the ledger sweep at every run (`ledger sweep`, doctor, the guard) — nothing to re-render; 0 is never.');
    out();
  }
  return 0;
}

/** Both dotted forms `set` accepts, in one place: the usage line and every refusal quote it. */
const SET_SHAPE = '<key>=<value>, <unit>.<key>=<value>, agents.<agent>.<key>=<value>, handoff.<key>=<value>, workflow.<key>=<value> or hygiene.<key>=<value>';

const describeSpec = (spec) => {
  const range = spec.max === undefined ? '' : spec.min === undefined ? ` up to ${spec.max}` : ` from ${spec.min} to ${spec.max}`;
  return spec.type === 'enum' ? spec.values.join(' | ')
    : spec.type === 'posint' ? `a positive integer${range} (a whole number — 0.5 and 1.9 are refused, not rounded)`
      : spec.type === 'nonneg' ? `a whole number 0 or above${range}`
        : spec.type === 'boolean' ? 'true | false'
          : spec.type === 'line' ? 'a single printable line (no newline, tab, control, zero-width or bidi format character)'
            : 'a string';
};

/** Read the config file as bytes, not through the cache: `set` rewrites it and must not lose keys. */
function readConfigRaw(env = process.env) {
  const path = configPath(env);
  let raw;
  try { raw = readRegularFile(path, () => true, { follow: true }); if (raw === null) throw new Error('not a regular file'); } // one O_NONBLOCK fd, fstat'd as a regular file: a FIFO at the config's name cannot hold the CLI; a symlinked config (a dotfile manager's) is followed
  catch (e) { return e && e.code === 'ENOENT' ? { path, config: {}, existed: false } : { path, config: null, existed: true, error: (e && e.message) || String(e) }; }
  try {
    const parsed = parseJson(raw);
    if (!isObj(parsed)) return { path, config: null, existed: true, error: 'top-level must be an object' };
    return { path, config: parsed, existed: true };
  } catch (e) {
    return { path, config: null, existed: true, error: (e && e.message) || String(e) };
  }
}

/** What a JSON value IS, for a refusal message that tells the operator what to fix. */
const jsonKind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'an array' : `a ${typeof v}`);

/**
 * Write keys into <home>/fleet.config.json, merging into what is already there
 * so nothing else in the file is lost — and refusing outright when the shape it
 * would have to merge into is not an object, because silently replacing an
 * operator's data is worse than any error message.
 *
 * KNOWN LIMITATION: two concurrent `set` runs are a read-modify-write race —
 * the file itself is written atomically (tmp + rename), but the merge is not
 * serialized; this is an operator tool run by one person at a keyboard.
 */
function cmdSet(argv) {
  const { positional, errors } = parseArgv(argv, {});
  if (!positional.length) errors.push(`nothing to set — usage: omelette-fleet set ${SET_SHAPE}`);

  const assignments = [];      // units.<unit>.<key>
  const agentAssignments = []; // agents.<role>.<key>
  const handoffAssignments = []; // handoff.<key>
  const workflowAssignments = []; // workflow.<key>
  const hygieneAssignments = []; // hygiene.<key>
  const fleetAssignments = []; // <key>, at the top level
  for (const a of positional) {
    const eq = a.indexOf('=');
    if (eq < 0) { errors.push(`"${a}" is not ${SET_SHAPE}`); continue; }
    const parts = a.slice(0, eq).trim().split('.').map((p) => p.trim());
    const raw = a.slice(eq + 1);
    // `agents` is a top-level block, not a unit, and it is one level deeper.
    if (parts[0].toLowerCase() === 'agents') {
      if (parts.length !== 3 || parts.some((p) => !p)) { errors.push(`"${a}" is not agents.<agent>.<key>=<value>`); continue; }
      // The role is matched without regard to case, as it always was, but
      // against the schema's OWN spelling: `coderMedium` and `coderHard` are
      // camelCase, and a lowercased input alone would never find them. Own
      // keys only, so an inherited name (`constructor`) is still an unknown agent.
      const given = parts[1].toLowerCase();
      // A retired role is refused by name, so the operator reads why rather
      // than an "unknown agent" for a key that worked last release.
      const retired = Object.values(RETIRED_AGENTS).find((r) => r.role.toLowerCase() === given);
      if (retired) { errors.push(`agents.${retired.role} was removed in ${retired.removed} — ${retired.why}; nothing to set`); continue; }
      const role = Object.keys(AGENT_SETTINGS_SCHEMA).find((r) => r.toLowerCase() === given);
      const key = parts[2];
      const schema = role ? AGENT_SETTINGS_SCHEMA[role] : null;
      if (!schema) { errors.push(`unknown agent "${given}" — known agents: ${Object.keys(AGENT_SETTINGS_SCHEMA).join(', ')}`); continue; }
      if (!Object.hasOwn(schema, key)) { errors.push(`unknown key "${key}" for agent "${role}" — known keys: ${Object.keys(schema).join(', ')}`); continue; }
      const c = coerce(schema[key], raw);
      if (!c.ok) { errors.push(`invalid value for agents.${role}.${key}: ${visible(JSON.stringify(raw))} — expected ${describeSpec(schema[key])}`); continue; }
      agentAssignments.push({ role, key, value: c.value });
      continue;
    }
    // `handoff` is the other top-level block, and it is one level shallower
    // than `agents`: the guard is one file with three settings, not a role.
    if (parts[0].toLowerCase() === 'handoff') {
      if (parts.length !== 2 || parts.some((p) => !p)) { errors.push(`"${a}" is not handoff.<key>=<value>`); continue; }
      const key = parts[1];
      if (!Object.hasOwn(HANDOFF_SCHEMA, key)) { errors.push(`unknown key "${key}" for the handoff block — known keys: ${Object.keys(HANDOFF_SCHEMA).join(', ')}`); continue; }
      const c = coerce(HANDOFF_SCHEMA[key], raw);
      if (!c.ok) { errors.push(`invalid value for handoff.${key}: ${JSON.stringify(raw)} — expected ${describeSpec(HANDOFF_SCHEMA[key])}`); continue; }
      handoffAssignments.push({ key, value: c.value });
      continue;
    }
    // `workflow` is the third top-level block and is shaped like `handoff`:
    // one managed file's settings, not a role's.
    if (parts[0].toLowerCase() === 'workflow') {
      if (parts.length !== 2 || parts.some((p) => !p)) { errors.push(`"${a}" is not workflow.<key>=<value>`); continue; }
      const key = parts[1];
      if (!Object.hasOwn(WORKFLOW_SCHEMA, key)) { errors.push(`unknown key "${key}" for the workflow block — known keys: ${Object.keys(WORKFLOW_SCHEMA).join(', ')}`); continue; }
      const c = coerce(WORKFLOW_SCHEMA[key], raw);
      if (!c.ok) { errors.push(`invalid value for workflow.${key}: ${JSON.stringify(raw)} — expected ${describeSpec(WORKFLOW_SCHEMA[key])}`); continue; }
      workflowAssignments.push({ key, value: c.value });
      continue;
    }
    // `hygiene` is shaped like `workflow`: one block, the sweep's settings.
    if (parts[0].toLowerCase() === 'hygiene') {
      if (parts.length !== 2 || parts.some((p) => !p)) { errors.push(`"${a}" is not hygiene.<key>=<value>`); continue; }
      const key = parts[1];
      if (!Object.hasOwn(HYGIENE_SCHEMA, key)) { errors.push(`unknown key "${key}" for the hygiene block — known keys: ${Object.keys(HYGIENE_SCHEMA).join(', ')}`); continue; }
      const c = coerce(HYGIENE_SCHEMA[key], raw);
      if (!c.ok) { errors.push(`invalid value for hygiene.${key}: ${JSON.stringify(raw)} — expected ${describeSpec(HYGIENE_SCHEMA[key])}`); continue; }
      hygieneAssignments.push({ key, value: c.value });
      continue;
    }
    // A bare `<key>=<value>` is one of the fleet-wide keys — the ones that
    // describe the fleet itself and sit at the top level beside `units`.
    // Anything else with no dot is a shape mistake and says so.
    //
    // `Object.hasOwn`, here and at every other schema lookup in this function:
    // `in` walks the prototype chain, so `constructor`, `toString` and
    // `hasOwnProperty` all read as known keys and are then coerced against a
    // function — which refuses the VALUE ("expected a string") for a key that
    // does not exist at all. A name nobody declared is an unknown name.
    if (parts.length === 1 && Object.hasOwn(SETTINGS_SCHEMA, parts[0])) {
      const key = parts[0];
      const c = coerce(SETTINGS_SCHEMA[key], raw);
      if (!c.ok) { errors.push(`invalid value for ${key}: ${JSON.stringify(raw)} — expected ${describeSpec(SETTINGS_SCHEMA[key])}`); continue; }
      fleetAssignments.push({ key, value: c.value });
      continue;
    }
    if (parts.length !== 2 || parts.some((p) => !p)) { errors.push(`"${a}" is not ${SET_SHAPE}`); continue; }
    const name = parts[0].toLowerCase();
    const key = parts[1];
    if (!isUnit(name)) { errors.push(`unknown unit "${name}" — known units: ${UNIT_ORDER.join(', ')}`); continue; }
    const schema = schemaFor(name);
    if (!Object.hasOwn(schema, key)) { errors.push(`unknown key "${key}" for unit "${name}" — known keys: ${Object.keys(schema).join(', ')}`); continue; }
    const c = coerce(schema[key], raw);
    if (!c.ok) { errors.push(`invalid value for ${name}.${key}: ${JSON.stringify(raw)} — expected ${describeSpec(schema[key])}`); continue; }
    // An effort the unit's catalog does not list is refused here, as a call
    // refuses it, rather than written and then ignored at every call. A unit
    // with no effort list (gemini) takes any string, and an empty value writes
    // an empty string, which the runtime reads as unset (`show`: `(unset) file`).
    const efforts = UNITS[name].catalog.efforts;
    if (key === 'effort' && c.value && efforts.length && !efforts.includes(c.value)) {
      errors.push(`invalid value for ${name}.effort: ${JSON.stringify(raw)} — expected one of the catalog's effort levels: ${efforts.join(' | ')}`);
      continue;
    }
    // gemini_test refuses every call on a testModel its catalog does not list, and on a Claude id; an unlisted `model` is only ignored (the note below).
    const { catalog } = UNITS[name];
    const testIds = catalog.ids.filter((id) => (catalog.find(id) || {}).family !== 'claude');
    if (key === 'testModel' && c.value && testIds.length && (!catalog.isAllowedModel(c.value) || (catalog.find(c.value) || {}).family === 'claude')) {
      errors.push(`invalid value for ${name}.testModel: ${visible(JSON.stringify(raw))} — expected one of the catalog's Gemini models: ${testIds.join(' | ')}`);
      continue;
    }
    assignments.push({ name, key, value: c.value });
  }
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet set: ${e}`)); return 1; }
  if (refuseOverConfig('set', 'nothing was written')) return 1;

  const file = readConfigRaw();
  if (file.config === null) {
    err(`omelette-fleet set: ${file.path}: ${file.error} — fix or remove it first; refusing to overwrite it.`);
    return 1;
  }
  // The merge targets have to BE objects. Anything else and we would be
  // deleting whatever is there, not editing it.
  const shape = [];
  if (assignments.length) {
    if (file.config.units !== undefined && !isObj(file.config.units)) {
      shape.push(`"units" is ${jsonKind(file.config.units)}, not an object`);
    } else if (isObj(file.config.units)) {
      for (const name of [...new Set(assignments.map((a) => a.name))]) {
        const entry = file.config.units[name];
        if (entry !== undefined && !isObj(entry)) shape.push(`"units.${name}" is ${jsonKind(entry)}, not an object`);
      }
    }
  }
  if (agentAssignments.length) {
    if (file.config.agents !== undefined && !isObj(file.config.agents)) {
      shape.push(`"agents" is ${jsonKind(file.config.agents)}, not an object`);
    } else if (isObj(file.config.agents)) {
      for (const role of [...new Set(agentAssignments.map((a) => a.role))]) {
        const entry = file.config.agents[role];
        if (entry !== undefined && !isObj(entry)) shape.push(`"agents.${role}" is ${jsonKind(entry)}, not an object`);
      }
    }
  }
  if (handoffAssignments.length && file.config.handoff !== undefined && !isObj(file.config.handoff)) {
    shape.push(`"handoff" is ${jsonKind(file.config.handoff)}, not an object`);
  }
  if (workflowAssignments.length && file.config.workflow !== undefined && !isObj(file.config.workflow)) {
    shape.push(`"workflow" is ${jsonKind(file.config.workflow)}, not an object`);
  }
  if (hygieneAssignments.length && file.config.hygiene !== undefined && !isObj(file.config.hygiene)) {
    shape.push(`"hygiene" is ${jsonKind(file.config.hygiene)}, not an object`);
  }
  if (shape.length) {
    for (const m of shape) err(`omelette-fleet set: ${file.path}: ${m}`);
    err('omelette-fleet set: fix the file by hand first — refusing to replace it.');
    return 1;
  }

  // Old values are the EFFECTIVE ones a unit would see, so a shadowing env var stays visible.
  const before = assignments.length ? new Map(UNIT_ORDER.map((n) => [n, cfgFor(n)])) : null;
  const beforeAgents = agentAssignments.length ? agentSettings() : null;
  const beforeHandoff = handoffAssignments.length ? handoffSettings() : null;
  const beforeWorkflow = workflowAssignments.length ? workflowSettings() : null;
  const beforeHygiene = hygieneAssignments.length ? hygieneSettings() : null;
  const beforeFleet = fleetAssignments.length ? fleetSettings() : null;
  const next = JSON.parse(JSON.stringify(file.config));
  if (assignments.length) {
    next.units = isObj(next.units) ? next.units : {};
    for (const a of assignments) {
      next.units[a.name] = isObj(next.units[a.name]) ? next.units[a.name] : {};
      // An empty `testModel` is no model, and gemini_test would refuse every call: the key goes, and its default is back.
      if (a.key === 'testModel' && !a.value) delete next.units[a.name][a.key];
      else next.units[a.name][a.key] = a.value;
    }
  }
  if (agentAssignments.length) {
    next.agents = isObj(next.agents) ? next.agents : {};
    for (const a of agentAssignments) {
      next.agents[a.role] = isObj(next.agents[a.role]) ? next.agents[a.role] : {};
      next.agents[a.role][a.key] = a.value;
    }
  }
  if (handoffAssignments.length) {
    next.handoff = isObj(next.handoff) ? next.handoff : {};
    for (const a of handoffAssignments) next.handoff[a.key] = a.value;
  }
  if (workflowAssignments.length) {
    next.workflow = isObj(next.workflow) ? next.workflow : {};
    for (const a of workflowAssignments) next.workflow[a.key] = a.value;
  }
  if (hygieneAssignments.length) {
    next.hygiene = isObj(next.hygiene) ? next.hygiene : {};
    for (const a of hygieneAssignments) next.hygiene[a.key] = a.value;
  }
  // A scalar at the top level: there is no block to merge into and so no
  // shape to refuse — the key is either replaced or added.
  for (const a of fleetAssignments) next[a.key] = a.value;
  // A link planted at the temporary name — or a leftover — refuses the write
  // (core/config.mjs): one line and exit 1, never a stack.
  let written;
  try { written = writeFleetConfig(next); }
  catch (e) { err(`omelette-fleet set: ${(e && e.message) || e}`); return 1; }

  const rerender = (key) => `  note: \`omelette-fleet rules\` re-renders the rules file with the new ${key}.`;
  for (const a of assignments) {
    const cfg = before.get(a.name);
    const cleared = a.key === 'testModel' && !a.value ? cfgFor(a.name) : null;
    out(`${a.name}.${a.key}  ${fmtValue(cfg.values[a.key])} [${cfg.sources[a.key]}] → ${cleared ? `${fmtValue(cleared.values[a.key])} [${cleared.sources[a.key]}]` : `${fmtValue(a.value)} [file]`}`);
    if (cfg.sources[a.key].startsWith('env:')) {
      out(`  note: ${cfg.sources[a.key].slice(4)} is set in this environment and still wins over the file.`);
    }
    // The definitions, the guard and the rules file on disk were rendered from
    // the OLD value: until they are re-rendered, the config and what the session
    // reads disagree. A unit's `enabled` is in the rules file's routing table.
    if (a.key === 'enabled') out(rerender(`${a.name}.enabled`));
    const { catalog } = UNITS[a.name];
    if (a.key === 'model' && a.value && catalog.ids.length && !catalog.isAllowedModel(a.value)) {
      out(`  note: ${visible(a.value)} is not in the catalog's list: ${a.name} calls will ignore it.`);
    }
    if (a.key === 'mode' && a.value !== 'read-only') {
      out(`  note: mode=${a.value} takes effect ONLY when the MCP server's environment sets`);
      out(`        OMELETTE_ALLOW_WRITE=${a.name} (the fleet ceiling); until then the unit stays read-only.`);
      if (!(UNITS[a.name].supportedModes && UNITS[a.name].supportedModes[a.value])) {
        out(`        ${a.name} refuses ${a.value} entirely — it stays read-only whatever the ceiling says.`);
      }
    }
  }
  for (const a of agentAssignments) {
    out(`agents.${a.role}.${a.key}  ${fmtValue(beforeAgents[a.role][a.key])} [${beforeAgents.sources[a.role][a.key]}] → ${fmtValue(a.value)} [file]`);
  }
  if (agentAssignments.length) out('  note: `omelette-fleet rules --agents` re-renders the definitions with the new value.');
  for (const a of handoffAssignments) {
    out(`handoff.${a.key}  ${fmtValue(beforeHandoff[a.key])} [${beforeHandoff.sources[a.key]}] → ${fmtValue(a.value)} [file]`);
  }
  // `doctor` reports the value of the guard on disk, not this one.
  if (handoffAssignments.length) out('  note: `omelette-fleet rules --hooks` re-renders the guard with the new value.');
  for (const a of workflowAssignments) {
    out(`workflow.${a.key}  ${fmtValue(beforeWorkflow[a.key])} [${beforeWorkflow.sources[a.key]}] → ${fmtValue(a.value)} [file]`);
    out(rerender(`workflow.${a.key}`));
  }
  for (const a of hygieneAssignments) {
    out(`hygiene.${a.key}  ${fmtValue(beforeHygiene[a.key])} [${beforeHygiene.sources[a.key]}] → ${fmtValue(a.value)} [file]`);
  }
  for (const a of fleetAssignments) {
    out(`${a.key}  ${fmtValue(beforeFleet[a.key])} [${beforeFleet.sources[a.key]}] → ${fmtValue(a.value)} [file]`);
    if (a.key === 'contract') out('  note: a unit server reads `contract` when it STARTS — restart Claude Code (or just the MCP servers) for it to reach `initialize`.');
  }
  out();
  out(`wrote ${written}`);
  return 0;
}

// ─── call ────────────────────────────────────────────────────────────────────

/**
 * How long an interrupted `call` waits for its server to go before it kills it.
 * The server ends the vendor group at once and exits within 1 s of that
 * (core/jsonrpc.mjs); one that is still there is stuck, and nobody reads it.
 */
const SERVER_STOP_MS = 3000;
/** What `call` waits past the tool's own bound: the server's start, and the answer after a hard kill at that bound. */
const CALL_MARGIN_S = 60;

async function cmdCall(argv) {
  const { flags, positional, errors } = parseArgv(argv, { options: ['timeout'] });
  const [name, tool, argsJson = '{}'] = positional;
  if (!name || !tool) errors.push('usage: omelette-fleet call <unit> <tool> [json-args] [--timeout S]');
  else if (!isUnit(name)) errors.push(`unknown unit "${name}" — known units: ${UNIT_ORDER.join(', ')}`);
  if (positional.length > 3) errors.push(`unexpected argument: ${positional[3]}`);
  if (flags.timeout !== undefined && !(Number.isFinite(Number(flags.timeout)) && Number(flags.timeout) > 0)) errors.push(`--timeout must be a positive number of seconds (got ${JSON.stringify(flags.timeout)})`);
  let args = {};
  let parsed = false;
  try { args = JSON.parse(argsJson); parsed = true; } catch (e) { errors.push(`bad json args: ${(e && e.message) || e}`); }
  // MCP tool arguments are an object. A bare scalar or an array would be sent
  // as-is and rejected by the server with a far less useful message.
  if (parsed && !isObj(args)) errors.push(`json args must be a JSON object like '{"prompt":"…"}' — got ${jsonKind(args)}`);
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet call: ${e}`)); return 1; }
  // A shorter wait would cancel a paid run that is still inside its own limit.
  const timeoutS = flags.timeout === undefined
    ? toolBoundS(name, tool, cfgFor(name).values) + CALL_MARGIN_S
    : Number(flags.timeout);

  // THE SERVER IS TOLD, AND THIS PROCESS ENDS AFTER IT: only the server can end
  // the vendor group, the work directory and its snapshot. A closed stdin is
  // not enough — the server drains its calls on that. From a terminal's Ctrl-C
  // it has the signal already, and a second one changes nothing. Its exit
  // settles the call below; after a `--timeout`, which has settled it, the
  // server is still this process's child and the exit code is the one set here.
  let interrupted = 0;
  const stopOnInterrupt = (server) => onInterrupt((signal, code) => {
    if (server.exitCode !== null || server.signalCode !== null) process.exit(code);
    server.kill(signal);
    setTimeout(() => server.kill('SIGKILL'), SERVER_STOP_MS).unref();
    if (!interrupted) err(`omelette-fleet call: interrupted (${signal}) — stopping the server`);
    interrupted = code;
    process.exitCode = code;
  });
  try {
    const res = await callUnitServer({
      serverPath: serverPathFor(name), tool, args, timeoutS,
      // Prefix real lines only: `^` also matches after a trailing newline, and
      // that phantom prefix would land in front of the next stdout line.
      onStderr: (c) => process.stderr.write(String(c).replace(/^(?!$)/gm, '  │ ')),
      onProgress: (line) => out(line),
      onSpawn: stopOnInterrupt,
    });
    out(`tools/call → ${res.isError ? 'ERROR' : 'ok'} in ${(res.durationMs / 1000).toFixed(1)}s`);
    out();
    out(res.text);
    return interrupted || (res.isError ? 2 : 0);
  } catch (e) {
    if (interrupted) return interrupted;
    const why = (e && e.message) || String(e);
    err(`omelette-fleet call: ${why}${why.startsWith('no answer after ') ? '; --timeout <seconds> sets how long to wait' : ''}`);
    return 1;
  }
}

// ─── results ─────────────────────────────────────────────────────────────────

/** One unit's spool, resolved through the same config layers the running server sees. */
const storeFor = (name) => {
  const cfg = cfgFor(name);
  return createResultStore({
    home: cfg.home, unit: name, keep: cfg.values.resultsKeep, maxBytes: cfg.values.resultsMaxBytes,
  });
};

/** Wall time an operator reads at a glance: `42s`, `18m 1s`, `1h 2m 3s`. */
const fmtWall = (ms) => {
  const whole = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return [...(h ? [`${h}h`] : []), ...(h || m ? [`${m}m`] : []), `${s}s`].join(' ');
};

const STATS_HEAD = ['unit', 'calls', 'ok/error/cancelled', 'partial', 'wall', 'spool', 'tokens in / out'];

/** One row's cells, in STATS_HEAD's order. */
const statsCells = (row) => [
  row.unit,
  String(row.calls),
  `${row.ok}/${row.error}/${row.cancelled}`,
  String(row.partial),
  fmtWall(row.durationMs),
  fmtBytes(row.bytes),
  // A total is a total of everything or it is not one. Where some call's vendor
  // reported nothing, the cell says how much of the row is actually known
  // rather than adding a zero nobody measured.
  row.reported === row.calls
    ? `${row.input} / ${row.output}`
    : `n/a (${row.reported} of ${row.calls} ${row.calls === 1 ? 'call' : 'calls'} reported)`,
];

/**
 * `results --stats` — what the spool cost, per unit and in total. A unit with
 * no records in the window is not a row; no rows at all is `no results`. Exit
 * 0 whatever it finds: an empty spool is an answer, not a fault. Retention
 * bounds what can be counted — this reads what `resultsKeep` and
 * `resultsMaxBytes` left on disk, not the history of the install.
 */
/**
 * How far back a relative window may reach: ten years, in either unit. Past
 * that it is not a window an operator meant — `99999999h` is a digit somebody
 * held down, and it would resolve to a timestamp outside the range JavaScript
 * dates cover, which `new Date(...).toISOString()` throws on when `--stats`
 * prints the window it used.
 */
const SINCE_MAX = { h: 87600, d: 3650 };

/**
 * `--since`: a window (`24h`, `7d`) or a date the reader wrote (`2026-09-09`,
 * or a whole ISO timestamp, in UTC or with an offset) → the epoch in milliseconds. `null` for a value
 * that is neither, which the caller refuses rather than quietly reporting on
 * everything. A relative window is measured from NOW — `24h` is the last 24
 * hours, not "since midnight".
 *
 * A DATE HAS TO BE THE DATE IT SPELLS. `Date.parse` rolls a bad day over —
 * `2026-02-30` is 2 March and `2026-09-31` is 1 October — so the parse is only
 * accepted when it round-trips to exactly what was typed: the ISO date for a
 * bare `YYYY-MM-DD`, the whole ISO timestamp for the longer form — rendered in
 * the offset it was typed with, when it carries one. A window
 * silently shifted by two days is worse than a refusal an operator can fix.
 */
function parseSince(raw, now = Date.now()) {
  const s = String(raw).trim();
  const rel = /^(\d+)([hd])$/i.exec(s);
  if (rel) {
    const unit = rel[2].toLowerCase();
    const n = Number(rel[1]);
    if (!Number.isSafeInteger(n) || n > SINCE_MAX[unit]) return null;
    return now - n * (unit === 'h' ? 3600000 : 86400000);
  }
  if (!/^\d{4}-\d\d-\d\d/.test(s)) return null; // a date, or nothing this reads
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return null;
  // An offset (`+03:00`, `-05:00`) is what `git log --format=%cI` prints. The
  // instant is re-rendered in THAT offset and must spell what was typed, so a
  // day that does not exist is refused here as it is in UTC.
  const off = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d{3})?([+-])(\d\d):(\d\d)$/.exec(s);
  if (off) {
    const minutes = (off[3] === '-' ? -1 : 1) * (Number(off[4]) * 60 + Number(off[5]));
    return new Date(t + minutes * 60000).toISOString() === `${off[1]}${off[2] || '.000'}Z` ? t : null;
  }
  const iso = new Date(t).toISOString();
  // The round trip is what refuses a day that does not exist (2026-02-30) and
  // a form this does not read. A whole timestamp may leave its milliseconds
  // out: `…T18:47:00Z` is what most tools print.
  if (s.length === 10) return iso.slice(0, 10) === s ? t : null;
  return iso === s || iso.replace('.000Z', 'Z') === s ? t : null;
}

function statsReport(name, sinceMs) {
  // The numbers below are about a window; say which one, or they read as the
  // whole spool.
  if (sinceMs !== null) out(`since ${new Date(sinceMs).toISOString()}`);
  const rows = [];
  for (const u of name ? [name] : UNIT_ORDER) {
    const s = storeFor(u).stats({ since: sinceMs });
    if (s.calls) rows.push({ unit: u, ...s });
  }
  if (!rows.length) { out('no results'); return 0; }
  const SUMS = ['calls', 'ok', 'error', 'cancelled', 'partial', 'durationMs', 'bytes', 'reported', 'input', 'output'];
  const total = rows.reduce((a, r) => {
    for (const k of SUMS) a[k] += r[k];
    return a;
  }, { unit: 'total', ...Object.fromEntries(SUMS.map((k) => [k, 0])) });
  const table = [STATS_HEAD, ...rows.map(statsCells), statsCells(total)];
  const width = STATS_HEAD.map((_, i) => Math.max(...table.map((r) => r[i].length)));
  for (const r of table) out(r.map((cell, i) => pad(cell, width[i])).join('  ').trimEnd());
  return 0;
}

function cmdResults(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['path', 'stats'], options: ['since'] });
  // ONE positional that is a result id is an ID, not a unit: an id is what a
  // listing line, a status feed and a `<unit>_result` answer all hand back, and
  // it names its own file — no unit name can be a result id, so nothing is
  // ambiguous. Without a unit the spool of each unit is asked in turn.
  const idOnly = positional.length === 1 && isValidResultId(positional[0]);
  const [name, id] = idOnly ? [undefined, positional[0]] : positional;
  if (positional.length > 2) errors.push(`unexpected argument: ${visible(positional[2])}`);
  if (name !== undefined && !isUnit(name)) {
    errors.push(`unknown unit "${visible(name)}" — known units: ${UNIT_ORDER.join(', ')} (usage: omelette-fleet results [<unit>] [<id>] [--path] [--stats [--since <when>]])`);
  }
  // The id is validated before any path is built, here as in the tool.
  if (id !== undefined && !isValidResultId(id)) {
    errors.push(`"${visible(id)}" is not a result id — they look like 20260908T142501Z-19312-1`);
  }
  // `--stats` reports on a spool; the other two answer about one file in it.
  if (flags.stats) {
    if (id !== undefined) errors.push('--stats reports on a unit, not on one result — drop the id');
    if (flags.path) errors.push('--path prints the paths of a listing; --stats has no file to name');
  }
  // A window over `startedAt`, and only --stats reads one.
  let sinceMs = null;
  if (flags.since !== undefined) {
    if (!flags.stats) errors.push('--since is only for --stats');
    else {
      sinceMs = parseSince(flags.since);
      if (sinceMs === null) {
        errors.push(`--since "${visible(flags.since)}" is neither a window (24h, 7d — at most ${SINCE_MAX.h}h / ${SINCE_MAX.d}d) nor a date (2026-09-09, or a whole ISO timestamp in UTC or with an offset, spelling a day that exists)`);
      }
    }
  }
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet results: ${e}`)); return 1; }
  // A relative one would list what lies under that name in this directory: a repository's own files, as answers of the units.
  const noHome = homeError();
  if (noHome) { err(`omelette-fleet results: ${noHome} — there is no spool to read`); return 1; }

  if (flags.stats) return statsReport(name, sinceMs);

  if (id !== undefined) {
    let found = null;
    for (const u of name === undefined ? UNIT_ORDER : [name]) {
      found = storeFor(u).read(id);
      if (found) break;
    }
    if (!found) {
      err(name === undefined
        ? `omelette-fleet results: no spooled result "${visible(id)}" in any unit`
        : `omelette-fleet results: no spooled result "${visible(id)}" for ${visible(name)} in ${visible(join(fleetHome(), 'results', name))}`);
      return 1;
    }
    // The header is escaped line by line (`visible` would escape the newlines
    // too); the body of a spooled answer is model text and prints as written —
    // it is the evidence (SECURITY, "What is best-effort").
    const header = renderResultHeader(found.header).split('\n').map(visible).join('\n');
    out(flags.path ? found.path : `${header}\n${found.text}`);
    return 0;
  }

  const rows = [];
  for (const u of name ? [name] : UNIT_ORDER) for (const e of storeFor(u).list(10)) rows.push({ ...e, unit: u });
  rows.sort((a, b) => (a.endedAt === b.endedAt ? 0 : a.endedAt < b.endedAt ? 1 : -1));
  const top = rows.slice(0, 10);
  if (!top.length) { out(`(no results spooled yet — ${visible(join(fleetHome(), 'results'))})`); return 0; }
  for (const e of top) out(flags.path ? e.path : visible(formatEntry(e, { unit: e.unit })));
  return 0;
}

// ─── check ───────────────────────────────────────────────────────────────────

/** A checked file is a report or a map, not a corpus: read this much or refuse. */
const CHECK_READ_MAX = 1024 * 1024;
/** How much of a malformed line is echoed back — enough to recognise it by. */
const MALFORMED_ECHO_MAX = 120;

/**
 * `check <file.md>` — the pointers of a report or a scout map against the
 * files they name. THIN ON PURPOSE: the grammar, the verdicts and the git call
 * are core/check.mjs; what lives here is the argv, the bounds a caller can
 * trip (a file too big, a file with too many pointer lines, a root that is not
 * a directory or vanishes — all exit 2), the output and the exit code.
 *
 * A USAGE ERROR WINS OVER EVERYTHING: every one of them is ruled on before a
 * single line of report is printed, because a run that could not be set up
 * right has no findings to report, only a mistake to fix.
 *
 * EXIT 0 is "every pointer ok, and at least --require DISTINCT path:line pairs
 * among them". `stale` passes unless --strict, and so does a staleness git
 * could not answer — the point of the default is that a moved branch does not
 * fail a report, while --strict is there for the gate that wants it re-taken.
 */
function cmdCheck(argv) {
  const { flags, positional, errors } = parseArgv(argv, { booleans: ['strict'], options: ['require', 'root'] });
  const [file] = positional;
  if (!file) errors.push(`usage: omelette-fleet check ${COMMANDS.check.args}`);
  if (positional.length > 1) errors.push(`unexpected argument: ${visible(positional[1])}`);

  let need = 1;
  if (flags.require !== undefined) {
    if (!/^\d+$/.test(String(flags.require))) errors.push(`--require needs a non-negative integer, not "${visible(flags.require)}"`);
    else need = Number(flags.require);
  }
  const root = flags.root === undefined ? process.cwd() : resolvePath(String(flags.root));
  let rootIsDir = false;
  let realRoot = null;
  try { rootIsDir = statSync(root).isDirectory(); } catch { /* not there at all */ }
  if (!rootIsDir) errors.push(`--root ${visible(root)} is not a directory`);
  // It is a directory — but every path is resolved against its REAL path, so
  // that resolution happens ONCE, here, where a failure is still a usage error
  // and not a stack trace out of the middle of a run.
  else { try { realRoot = realpathSync(root); } catch { errors.push(`--root ${visible(root)} cannot be resolved`); } }
  if (errors.length) { errors.forEach((e) => err(`omelette-fleet check: ${e}`)); return 2; }

  // The checked file may live anywhere — a report sits in a scratchpad — but it
  // is read like any target: a regular file, no symlink, at most 1 MiB.
  const path = resolvePath(file);
  let size = null;
  try { const st = lstatSync(path); if (st.isFile()) size = st.size; } catch { /* absent */ }
  if (size === null) { err(`omelette-fleet check: ${visible(file)} is not a readable file`); return 2; }
  if (size > CHECK_READ_MAX) { err(`omelette-fleet check: ${visible(file)} is ${size} bytes — a checked file may be at most 1 MiB`); return 2; }
  const text = readBoundedFile(path, CHECK_READ_MAX);
  if (text === null) { err(`omelette-fleet check: ${visible(file)} is not a readable file`); return 2; }
  // The cap is a usage error, so it is ruled on BEFORE anything is spawned.
  try { parsePointers(text); } catch (e) { err(`omelette-fleet check: ${visible(e.message)}`); return 2; }

  // THE REPORT IS BUILT BEFORE ANY OF IT IS PRINTED, so that a failure half way
  // through — the root taken away under us is the one that is real — is still a
  // usage error with nothing but one line on stderr, and never half a report.
  const report = [];
  let counts;
  let unchecked = false;
  try {
    // Staleness has three states, and each says something different: no
    // `commit:` line means off, a value that is not a hash means unusable (and
    // git is never asked), a hash means asked — and possibly unanswered.
    const hash = parseCommit(text);
    let changed = null;
    if (hash === null) {
      unchecked = true;
      report.push('staleness: not checked (unusable commit value)');
    } else if (hash !== undefined) {
      const answer = changedSince({ hash, root });
      if (answer.changed) changed = answer.changed;
      else { unchecked = true; report.push(`staleness: not checked (${visible(answer.reason)})`); }
    }

    const checked = checkPointers({ text, root, realRoot, changed });
    counts = checked.counts;
    for (const p of checked.pointers) {
      if (p.status === 'ok') continue;
      // Paths and fragments come from the checked file: echoed through `visible`.
      if (p.status === 'malformed') { report.push(`malformed  line ${p.line}  ${visible(p.raw.trim().slice(0, MALFORMED_ECHO_MAX))}`); continue; }
      report.push(`${p.status}  ${visible(p.path)}:${p.lineNo}  ${visible(p.fragment)}${p.status === 'moved' ? `  → found at ${visible(p.foundAt)}` : ''}`);
    }
  } catch (e) {
    err(`omelette-fleet check: ${visible(firstLine((e && e.message) || e)) || 'the check could not be completed'}`);
    return 2;
  }

  report.push(`check: ${counts.total} pointers · ${counts.ok} ok · ${counts.moved} moved · ${counts.mismatch} mismatch`
    + ` · ${counts.missing} missing · ${counts.outside} outside · ${counts.stale} stale`
    + (counts['too-large'] ? ` · ${counts['too-large']} too-large` : '')
    + (counts.weak ? ` · ${counts.weak} weak` : '')
    + (counts.malformed ? ` · ${counts.malformed} malformed` : ''));
  const short = counts.distinct < need;
  if (short) report.push(`check: ${counts.distinct} distinct pointers, at least ${need} required`);
  report.forEach((line) => out(line));

  const broken = counts.moved + counts.mismatch + counts.missing + counts.outside
    + counts['too-large'] + counts.weak + counts.malformed;
  return broken || short || (flags.strict && (counts.stale || unchecked)) ? 1 : 0;
}

/**
 * `ledger open <plan>` / `ledger sweep [--dry-run]`: thin over core/ledger.mjs.
 * Exit 0 on success, 1 when open is refused, 2 on a usage error; the sweep
 * always exits 0 and says what it did, one line per action.
 */
function cmdLedger(argv) {
  const [sub, ...rest] = argv;
  const usage = (e) => { err(`omelette-fleet ledger: ${e}`); return 2; };
  if (sub === undefined) return usage(`usage: omelette-fleet ledger ${COMMANDS.ledger.args}`);
  if (sub === 'open') {
    const { positional, errors } = parseArgv(rest);
    if (errors.length) { errors.forEach((e) => err(`omelette-fleet ledger: ${e}`)); return 2; }
    const [plan, extra] = positional;
    if (plan === undefined) return usage('usage: omelette-fleet ledger open <plan>');
    if (positional.length > 1) return usage(`unexpected argument: ${visible(extra)}`);
    if (!PLAN_NAME.test(plan)) {
      err(`omelette-fleet ledger open: plan name "${visible(plan)}" must start with a letter or digit and hold only letters, digits, ".", "_" or "-"`);
      return 2;
    }
    const r = openLedger(process.cwd(), plan);
    if (r.error) { err(`omelette-fleet ledger open: ${r.error}`); return 1; }
    out(`opened ${r.rel} (branch: ${visible(r.branch)})`);
    return 0;
  }
  if (sub === 'sweep') {
    const { flags, positional, errors } = parseArgv(rest, { booleans: ['dry-run'] });
    if (errors.length) { errors.forEach((e) => err(`omelette-fleet ledger: ${e}`)); return 2; }
    if (positional.length) return usage(`unexpected argument: ${visible(positional[0])}`);
    const r = sweepLedgers(process.cwd(), { dryRun: !!flags.dryRun });
    if (r.lines.length) r.lines.forEach((line) => out(line));
    else out('sweep: nothing to do');
    if (flags.dryRun) out('dry run — nothing written');
    return 0;
  }
  return usage(`unknown subcommand "${visible(sub)}"`);
}

// ─── dispatch ────────────────────────────────────────────────────────────────

async function main(argv) {
  const [cmd, ...rest] = argv;
  const isCommand = (name) => Object.hasOwn(COMMANDS, name);
  const unknown = (name) => {
    err(`omelette-fleet: unknown command "${visible(name)}"`);
    err('commands: install, uninstall, update, rules, doctor, show, set, call, results, check, ledger — `omelette-fleet --help` for the full usage.');
    return 1;
  };
  if (cmd === 'help' && rest.length && !rest[0].startsWith('-')) {
    if (!isCommand(rest[0])) return unknown(rest[0]);
    out(commandHelp(rest[0]));
    return 0;
  }
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { out(HELP); return 0; }
  if (cmd === '--version' || cmd === '-v') { out(PKG.version); return 0; }
  // `install --help` asks a question; answering it with "unknown flag" is rude.
  if (isCommand(cmd) && (rest.includes('--help') || rest.includes('-h'))) { out(commandHelp(cmd)); return 0; }
  switch (cmd) {
    case 'install': return cmdInstall(rest);
    case 'uninstall': return cmdUninstall(rest);
    case 'update': return cmdUpdate(rest);
    case 'rules': return cmdRules(rest);
    case 'doctor': return cmdDoctor(rest);
    case 'show': return cmdShow(rest);
    case 'set': return cmdSet(rest);
    case 'call': return cmdCall(rest);
    case 'results': return cmdResults(rest);
    case 'check': return cmdCheck(rest);
    case 'ledger': return cmdLedger(rest);
    default: return unknown(cmd);
  }
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code || 0; },
  (e) => {
    // Exits rather than drains: under doctor a vendor's orphan can hold a pipe of ours open (see its last lines).
    if (e instanceof StdoutClosed) process.exit(STDOUT_CLOSED_EXIT);
    err(`omelette-fleet: ${(e && e.stack) || e}`);
    process.exitCode = 1;
  },
);
