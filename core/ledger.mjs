/**
 * omelette-fleet :: core/ledger.mjs
 * The 1.7.3 ledger lifecycle in one place: a ledger's `branch:` header, its
 * state through `git ls-files` and `git show-ref --verify` (foreign, open,
 * closed, standing, untracked), and `ledger open`. The CLI imports this module statically; the guard loads
 * it with one dynamic import. It writes only under the project's `.omelette/`
 * and to the decisions register.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, futimesSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync,
  unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { gitChildEnv, readBoundedFile } from './check.mjs';
import { fleetHome, hygieneSettings } from './config.mjs';
import { visible } from './log.mjs';

export const LEDGER_FILE = /^ledger-(.+)\.md$/;
export const HEADER_LINES = 20;
export const HEADER_READ_BYTES = 8192;
export const GIT_TIMEOUT_MS = 2000;
export const PLAN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** A ledger whose header names one of these is standing: never asked of git, never closed. */
export const STANDING_BRANCHES = Object.freeze(['main', 'master', 'trunk']);

const HEADER = /^branch:[ \t]*(\S+)[ \t]*$/;
const BRANCH = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*\.lock$)[A-Za-z0-9._\/-]+(?<![\/.])$/;

/**
 * The branch a ledger names: the first line among the first HEADER_LINES that
 * starts with `branch:` decides, and only a name git could hold is accepted.
 * @returns {string|null}
 */
export function parseLedgerHeader(text) {
  const lines = String(text ?? '').split(/\r?\n/).slice(0, HEADER_LINES);
  const line = lines.find((l) => l.startsWith('branch:'));
  if (line === undefined) return null;
  const m = HEADER.exec(line);
  return m && BRANCH.test(m[1]) ? m[1] : null;
}

/** What git may write on stdout: every name a repository tracks under `.omelette/`; past it the call counts as failed. */
const GIT_STDOUT_MAX = 64 * 1024 * 1024;

/** One git call, no shell, in check's git environment and the C locale (its messages are read), under a wall clock. */
function runGit(projectDir, args, { env = process.env, timeoutMs = GIT_TIMEOUT_MS, stdout = 'ignore' } = {}) {
  return spawnSync('git', ['--no-optional-locks', ...args], {
    cwd: projectDir,
    env: { ...gitChildEnv(env), LC_ALL: 'C' },
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: GIT_STDOUT_MAX,
    stdio: ['ignore', stdout, 'pipe'],
    encoding: 'utf8',
    windowsHide: true,
  });
}

/** 'no-git' or 'timeout' when the call itself failed, else null. */
const gitFailure = (r) => {
  if (r.error && r.error.code === 'ENOENT') return 'no-git';
  if (r.error && r.error.code === 'ENOBUFS') return null; // killed for its output, not for its time
  if ((r.error && r.error.code === 'ETIMEDOUT') || r.signal === 'SIGKILL') return 'timeout';
  return null;
};

/** How much of git's own words a line shows, in characters. */
const GIT_SAID_SHOWN = 200;

/** Why a call that gave no answer gave none; `detail` is the first line git wrote on stderr, when it wrote one. */
function gitError(r) {
  const failure = gitFailure(r);
  if (failure) return { error: failure };
  // git's words for no repository here or above; a `.git` that points nowhere is a repository git cannot read (`not a git repository: <path>`).
  if (/not a git repository \(or any/i.test(r.stderr || '')) return { error: 'not-a-repo' };
  const said = String(r.stderr || '').split(/\r?\n/).find((l) => l.trim());
  return said ? { error: 'git-failed', detail: Array.from(visible(said.trim())).slice(0, GIT_SAID_SHOWN).join('') } : { error: 'git-failed' };
}

/**
 * Whether `refs/heads/<branch>` exists in the repository at projectDir.
 * @returns {{exists:boolean}|{error:'no-git'|'not-a-repo'|'timeout'|'git-failed', detail?:string}}
 */
export function branchExists(projectDir, branch, { env = process.env, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  const r = runGit(projectDir, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { env, timeoutMs });
  if (r.status === 0) return { exists: true };
  if (r.status === 1) return { exists: false };
  return gitError(r);
}

/** The branch HEAD names, born or not; null when HEAD is detached or names something else. */
function headBranch(projectDir, opts) {
  const r = runGit(projectDir, ['symbolic-ref', '--quiet', 'HEAD'], { ...opts, stdout: 'pipe' });
  if (r.status === 1) return { branch: null };
  if (r.status !== 0) return gitError(r);
  const m = /^refs\/heads\/(.+)$/.exec(String(r.stdout || '').trim());
  return { branch: m ? m[1] : null };
}

/**
 * Whether a ledger's branch is there, asked of git: its ref exists, or HEAD
 * names it — a branch with no commit yet has no ref. HEAD is read once, and
 * only for a branch without a ref; after the first failure (`failure`, one
 * known beforehand) git is not asked again.
 * @returns {(branch:string) => {exists:boolean}|{error:string, command:string, detail?:string}}
 */
function branchAsker(projectDir, opts, failure = null) {
  let head = null;
  return (branch) => {
    if (failure) return failure;
    const found = branchExists(projectDir, branch, opts);
    if (found.error) return (failure = { ...found, command: 'show-ref' });
    if (found.exists) return found;
    head ??= headBranch(projectDir, opts);
    if (head.error) return (failure = { ...head, command: 'symbolic-ref' });
    return { exists: head.branch === branch };
  };
}

/**
 * A name as two of them are compared: NFC, in one case — a name in another case is the same name. Through upper case
 * first, which a case-insensitive volume folds by too: it opens `deci\u017fions.md` (a long s) as `decisions.md`.
 */
const fold = (s) => String(s).normalize('NFC').toUpperCase().toLowerCase();

/**
 * The names git tracks under one pathspec, relative to projectDir and folded:
 * one `git ls-files`, fsmonitor off, because reading the index would run the
 * program it names.
 */
function lsFiles(projectDir, pathspec, opts) {
  const r = runGit(projectDir, ['-c', 'core.fsmonitor=false', 'ls-files', '-z', '--', pathspec], { ...opts, stdout: 'pipe' });
  if (r.status !== 0) return { ...gitError(r), command: 'ls-files' };
  return { names: new Set(String(r.stdout).split('\0').filter(Boolean).map(fold)) };
}

/**
 * What git tracks under the project's `.omelette/` — the repository's files,
 * not the session's (ask through isTracked). The pathspec ignores case, because
 * a repository's `.Omelette/` is this directory on a filesystem that ignores
 * it. An ignored or untracked `.omelette/` answers with no name.
 * @returns {{names:Set<string>}|{error:'no-git'|'not-a-repo'|'timeout'|'git-failed', command:'ls-files', detail?:string}}
 */
export function trackedNames(projectDir, { env = process.env, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  return lsFiles(projectDir, ':(icase).omelette', { env, timeoutMs });
}

/**
 * Whether `rel` (`.omelette/backlog.md`) is tracked, itself or through a
 * directory above it — a submodule is one entry. false when trackedNames failed.
 */
export function isTracked(tracked, rel) {
  if (!tracked || !tracked.names) return false;
  const parts = fold(rel).split('/');
  return parts.some((_, i) => tracked.names.has(parts.slice(0, i + 1).join('/')));
}

/** Whether `dir` is the fleet home itself, by real path; a last component not there yet is compared by its name. */
function isFleetHome(dir, env) {
  const real = (path) => {
    try { return realpathSync(path); } catch { return join(realpathSync(dirname(path)), basename(path)); }
  };
  try {
    return real(dir) === real(fleetHome(env));
  } catch {
    return false;
  }
}

/** classifyLedger through `ask` (branchAsker); a ledger `tracked` holds is the repository's, neither read nor asked about. */
function classify(projectDir, name, ask, tracked) {
  const m = LEDGER_FILE.exec(String(name));
  if (!m) return null;
  const path = join(projectDir, '.omelette', name);
  try {
    if (!lstatSync(path).isFile()) return null;
  } catch {
    return null;
  }
  const plan = m[1];
  if (isTracked(tracked, `.omelette/${name}`)) return { name, plan, state: 'foreign' };
  const text = readBoundedFile(path, HEADER_READ_BYTES);
  if (text === null) return null;
  const branch = parseLedgerHeader(text);
  if (branch === null) return { name, plan, state: 'untracked' };
  if (STANDING_BRANCHES.includes(branch)) return { name, plan, state: 'standing', branch };
  const found = ask(branch);
  if (found.error) return { name, plan, state: 'unknown', branch, error: found.error };
  return { name, plan, state: found.exists ? 'open' : 'closed', branch };
}

/**
 * A ledger's state: `untracked` without a header, `standing` on one of
 * STANDING_BRANCHES, `open` while its branch exists or is the one HEAD names,
 * `closed` once it is gone, `unknown` (with the git error) when git cannot say.
 * null for a name that is not a ledger file or a path that is not a regular
 * file. Whether git tracks the file is not asked here: listLedgers does.
 */
export function classifyLedger(projectDir, name, { env = process.env, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  return classify(projectDir, name, branchAsker(projectDir, { env, timeoutMs }), null);
}

/**
 * Every ledger in `.omelette/`, sorted by name, classified: one git tracks is
 * `foreign`, the repository's, whatever its header says. After the first git
 * error — of the question what is tracked too, whose answer is `tracked` — no
 * later ledger asks git again; `failure` is that error with its command, set
 * once a ledger needed the answer. `archived` counts the ledger names in
 * `.omelette/archive/` (names only, never contents).
 */
export function listLedgers(projectDir, { env = process.env, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  const dir = join(projectDir, '.omelette');
  const notDir = { ledgers: [], archived: 0, error: 'not-a-directory' };
  let st;
  try {
    st = lstatSync(dir);
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ledgers: [], archived: 0, error: null, absent: true };
    return notDir;
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return notDir;
  // The fleet home (`~/.omelette` by default) is the operator's config
  // directory, not a project's: a doctor or a session started in $HOME finds
  // it under the same name and must not read or sweep it.
  if (isFleetHome(dir, env)) return { ledgers: [], archived: 0, error: null, absent: true };
  let names;
  try {
    names = readdirSync(dir).filter((n) => LEDGER_FILE.test(n)).sort();
  } catch {
    return notDir;
  }
  const tracked = trackedNames(projectDir, { env, timeoutMs });
  const askGit = branchAsker(projectDir, { env, timeoutMs }, tracked.error ? tracked : null);
  let failure = null;
  const ask = (branch) => {
    const found = askGit(branch);
    if (found.error) failure = found;
    return found;
  };
  const ledgers = names.map((name) => classify(projectDir, name, ask, tracked)).filter(Boolean);
  let archived = 0;
  try {
    const archive = join(dir, 'archive');
    const a = lstatSync(archive);
    if (a.isDirectory() && !a.isSymbolicLink()) archived = readdirSync(archive).filter((n) => LEDGER_FILE.test(n)).length;
  } catch { /* no archive */ }
  return { ledgers, archived, error: failure ? failure.error : null, failure, tracked };
}

/**
 * `ledger open <plan>`: create `.omelette/ledger-<plan>.md` with the header of
 * the current branch. Never overwrites; refuses a detached HEAD, and a plan
 * whose ledger is already in `.omelette/archive/` (the sweep could never move
 * this one there), and the fleet home, which is no project's `.omelette`.
 * @returns {{rel:string, branch:string}|{error:string}}
 */
export function openLedger(projectDir, plan, { env = process.env, timeoutMs = GIT_TIMEOUT_MS } = {}) {
  if (typeof plan !== 'string' || !PLAN_NAME.test(plan)) {
    return { error: `plan name "${visible(plan)}" must start with a letter or digit and hold only letters, digits, ".", "_" or "-"` };
  }
  const dir = join(projectDir, '.omelette');
  if (isFleetHome(dir, env)) return { error: ".omelette here is the fleet home, not a project's — run it in the project" };
  // The full ref, not `--short`: with a tag of the same name, `--short` prints
  // `heads/<branch>`, a name no branch has, and the ledger would read as closed.
  const r = runGit(projectDir, ['symbolic-ref', '--quiet', 'HEAD'], { env, timeoutMs, stdout: 'pipe' });
  const failure = gitFailure(r);
  if (failure === 'no-git') return { error: 'git not found on PATH' };
  if (failure === 'timeout') return { error: `git symbolic-ref did not answer within ${timeoutMs / 1000} s` };
  if (r.status === 1) return { error: "HEAD is detached — check out the plan's branch first" };
  if (r.status === 128 && /not a git repository/i.test(r.stderr || '')) return { error: 'not inside a git repository' };
  if (r.status !== 0) return { error: 'git symbolic-ref failed' };
  const ref = String(r.stdout || '').trim();
  if (!ref.startsWith('refs/heads/')) return { error: 'HEAD is not on a branch under refs/heads/' };
  const branch = ref.slice('refs/heads/'.length);
  if (!BRANCH.test(branch)) return { error: `branch "${visible(branch)}" cannot be written as a ledger header` };

  const notDir = { error: '.omelette is not a directory of this project' };
  try {
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) return notDir;
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return notDir;
    try { mkdirSync(dir); } catch { return notDir; }
  }

  const rel = `.omelette/ledger-${plan}.md`;
  try {
    lstatSync(join(dir, 'archive', `ledger-${plan}.md`)); // any type: the sweep's link() would collide with it
    return { error: `${rel} would collide with .omelette/archive/ledger-${plan}.md once closed — pick another plan name` };
  } catch { /* nothing archived under this name */ }
  let fd;
  try {
    fd = openSync(join(dir, `ledger-${plan}.md`), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  } catch (e) {
    if (e && e.code === 'EEXIST') return { error: `${rel} exists` };
    return { error: `${rel} could not be created (${(e && e.code) || 'error'})` };
  }
  try {
    writeSync(fd, `# ledger ${plan}\nbranch: ${branch}\n\n`);
  } finally {
    closeSync(fd);
  }
  return { rel, branch };
}

export const BINDING = 'Ruling(binding):';
export const REGISTER_DEFAULT = '.omelette/decisions.md';

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/**
 * Which of `lines` belong to a fenced block, its two delimiters included. A
 * fence is closed by the same character at least as long; one nothing closes
 * hides nothing, itself read as text. hooks/omelette-guard.mjs holds a copy,
 * one file that imports nothing for its print: the two change together.
 * @returns {boolean[]}
 */
function fencedLines(lines) {
  const fenced = new Array(lines.length).fill(false);
  const marks = lines.map((line) => FENCE.exec(line));
  // A line with anything but blanks behind its run opens a fence (```bash) and closes none.
  const closes = (i, mark, length) => marks[i]?.[1][0] === mark && marks[i][1].length >= length && !lines[i].slice(marks[i][0].length).trim();
  // The longest run that closes, of each character, from a line on: an opener nothing below can close is passed without a look at every line.
  const longest = { '`': [], '~': [] };
  for (const [mark, runs] of Object.entries(longest)) {
    runs[lines.length] = 0;
    for (let i = lines.length - 1; i >= 0; i--) runs[i] = Math.max(runs[i + 1], closes(i, mark, 1) ? marks[i][1].length : 0);
  }
  for (let i = 0; i < lines.length; i++) {
    if (!marks[i]) continue;
    const [opening, run] = marks[i];
    // A backtick after a run of them makes the line an inline span.
    if (run[0] === '`' && lines[i].includes('`', opening.length)) continue;
    if (longest[run[0]][i + 1] < run.length) continue;
    let end = i + 1;
    while (!closes(end, run[0], run.length)) end++;
    fenced.fill(true, i, end + 1);
    i = end;
  }
  return fenced;
}

const LINE_DATE = /^[ \t]*(?:[-*+][ \t]+)?(\d{4}-\d{2}-\d{2})\b/;
const TRAILING_POINTER = /[ \t]+·[ \t]+(`?)([^\s`:]+):(\d+)\1[ \t]+·[ \t]+`([^`]+)`[ \t]*$/;
/** The same pointer written BEFORE the marker: `<path>:<line> · `<fragment>` · ` right up to it, opening a word. */
const LEADING_POINTER = /(?<![^ \t])(`?)([^\s`:]+):(\d+)\1[ \t]+·[ \t]+`([^`]+)`[ \t]+·[ \t]+$/;

/** A line that withdraws the ruling right above it: `Superseded by:` after an indent, a bullet, a date and a time, each optional. */
const WITHDRAWS = /^[ \t]*(?:[-*][ \t]+)?(?:\d{4}-\d{2}-\d{2}[ \t]+)?(?:\d{2}:\d{2}[ \t]+)?superseded by:/i;

/**
 * The binding rulings of a ledger: every line outside fenced code that holds
 * the marker not quoted inline, from the marker to the end of the line, with
 * the date the line opens with (or null) and, only when the text right before
 * the marker ends in one, the pointer written there. A ruling whose next line
 * that is not blank withdraws it (WITHDRAWS, not in a fence) is left out; a
 * withdrawal further down is not seen.
 * @returns {Array<{ruling:string, date:string|null, pointer?:{path:string, line:string, fragment:string}}>}
 */
export function harvestBindings(text) {
  const out = [];
  const lines = String(text ?? '').split(/\r?\n/);
  const fenced = fencedLines(lines);
  // For each line, whether the next one that is not blank withdraws it.
  const withdrawn = new Array(lines.length).fill(false);
  for (let i = lines.length - 2; i >= 0; i--) withdrawn[i] = lines[i + 1].trim() ? !fenced[i + 1] && WITHDRAWS.test(lines[i + 1]) : withdrawn[i + 1];
  for (const [i, line] of lines.entries()) {
    if (fenced[i] || withdrawn[i]) continue;
    let at = line.indexOf(BINDING);
    while (at > 0 && line[at - 1] === '`') at = line.indexOf(BINDING, at + 1);
    if (at < 0) continue;
    const d = LINE_DATE.exec(line);
    const binding = { ruling: line.slice(at).trimEnd(), date: d ? d[1] : null };
    const lead = LEADING_POINTER.exec(line.slice(0, at));
    if (lead) binding.pointer = { path: lead[2], line: lead[3], fragment: lead[4] };
    out.push(binding);
  }
  return out;
}

/**
 * The register line of one binding ruling. A trailing pointer moves to the
 * front in check's grammar, and so does a leading one (harvestBindings'
 * `pointer`) when there is no trailing one; the text is written to a file,
 * never escaped.
 */
export function registerLine({ ruling, date, plan, pointer }) {
  const m = TRAILING_POINTER.exec(ruling);
  if (m) return `- ${m[2]}:${m[3]} · \`${m[4]}\` · ${date} · ${plan} · ${ruling.slice(0, m.index)}`;
  if (pointer) return `- ${pointer.path}:${pointer.line} · \`${pointer.fragment}\` · ${date} · ${plan} · ${ruling}`;
  return `- ${date} · ${plan} · ${ruling}`;
}

/** What a register line opens with: its bullet and its pointer, when it has one — to a file, or to a line of a commit (`git show <hash>:<path>:<line>`). */
const REGISTER_HEAD = '^(- (?:(?:git show [0-9a-f]{7,40}:)?[^\\s`:]+:\\d+ · `[^`]+` · )?)';
/** A register line's date and pointer: the date is the one right before ` · <plan> · `, after the pointer. */
const DATE_SEGMENT = new RegExp(`${REGISTER_HEAD}\\d{4}-\\d{2}-\\d{2} · `);
/** The `~~` that strikes a register line from its pointer or its date on. */
const STRUCK_LINE = new RegExp(`${REGISTER_HEAD}~~`);
/** The `~~` that opens a strike over the whole ruling after its marker, with or without a strike's words behind it. */
const STRUCK_RULING = /(Ruling\(binding\): *)~~(?=[^~]+(?:~[^~]+)*~~(?:\s*$|[^\p{L}\p{N}]*superseded by))/iu;
const JOINS = /[\s.,;:·•…—–→\-([{~*_|`]/;

/** …and an arrow, which the end of a ruling may be as well (`=>`). */
const ARROWS = /[\s.,;:·•…—–→\-([{~*_|`=>⇒⟶➔➜]/;

/** `text` without its end: a full stop, or what joins a strike to the ruling before it. A sign that says something stays: `C++`, `10%`, `~/`. */
function unjoined(text, joins = JOINS) {
  let end = text.length;
  while (end && joins.test(text[end - 1])) end--;
  return text.slice(0, end);
}

/**
 * The rulings a `superseded by` may strike, by the `text` before it. Behind a `~~` that closes a strike, with only signs
 * after it, what stands before the `~~`. With none, where the ruling ends is not told: the text without its joiners, and
 * without an arrow too — both, since a ruling may end in one. A strike's signs are looked for in 64 characters.
 */
function beforeStrike(text) {
  const tail = text.slice(-64);
  const close = tail.lastIndexOf('~~');
  if (close >= 0 && !/[\p{L}\p{N}]/u.test(tail.slice(close))) return [unjoined(text.slice(0, text.length - tail.length + close))];
  const [whole, short] = [unjoined(text), unjoined(text, ARROWS)];
  return short.length < whole.length ? [whole, short] : [whole]; // one key once: a set compares two equal ones whole
}

/** A register line without the `~~` that strikes it: the one that opens the line, or the one right before the marker or right after it. The one that closes it stays. */
function withoutTildes(line) {
  const text = line.replace(STRUCK_LINE, '$1').replace(STRUCK_RULING, '$1');
  const at = text.indexOf(BINDING);
  return at >= 2 && text.startsWith('~~', at - 2) ? text.slice(0, at - 2) + text.slice(at) : text;
}

/**
 * What two register lines are the same ruling by. `whole` is the line without
 * its date and pointer, so a ruling restated undated (it takes the sweep's
 * day), restated without its pointer in a handoff block, or swept again on
 * another day is held once; the first copy harvested, the dated log line, keeps
 * the pointer. `struck` is what stands before each `superseded by` in it: the
 * ruling, if those words are a strike and not the ruling's own. A `~~` that
 * opens the line, or stands right before the marker, or right after it over the
 * whole ruling, strikes the line and is no part of the key (`unjoined` drops
 * the one that closes it); a `~~` among the ruling's own words is.
 */
function rulingKeys(line) {
  const text = withoutTildes(line).replace(DATE_SEGMENT, '- ');
  return { whole: unjoined(text), struck: Array.from(text.matchAll(/superseded by/gi)).flatMap((m) => beforeStrike(text.slice(0, m.index))) };
}

/**
 * The rulings a register's text holds. A line is held when the register has it
 * whole, or struck, or has the ruling it strikes: two rulings that only share
 * the words before a `superseded by` of their own are two.
 */
function heldRulings(text) {
  const whole = new Set();
  const struck = new Set();
  const held = {
    has(line) {
      const keys = rulingKeys(line);
      return whole.has(keys.whole) || struck.has(keys.whole) || keys.struck.some((k) => whole.has(k));
    },
    add(line) {
      const keys = rulingKeys(line);
      whole.add(keys.whole);
      for (const k of keys.struck) struck.add(k);
    },
  };
  for (const line of text.split(/\r?\n/)) held.add(line);
  return held;
}

/** A moment's local day, `YYYY-MM-DD`: what an undated ruling and an undated handoff are dated by. */
const localDay = (at) => [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

/** Whether `dir`, or an ancestor of it below `root`, is the project's `<name>` directory (dev+ino, not spelling). */
function underProjectDir(projectDir, root, dir, name) {
  let git;
  try {
    git = lstatSync(join(projectDir, name));
  } catch {
    return false;
  }
  if (!git.isDirectory()) return false;
  let at = dir;
  for (let i = 0; i < 64; i++) {
    let st;
    try {
      st = lstatSync(at);
    } catch {
      return false;
    }
    if (st.dev === git.dev && st.ino === git.ino) return true;
    if (at === root) return false;
    const parent = dirname(at);
    if (parent === at) return false;
    at = parent;
  }
  return false;
}

/**
 * Where the register is: `.omelette/decisions.md`, or the file its first line
 * `register: <relative path>` names inside the project (followed once). With
 * `tracked` (trackedNames' answer), a `.omelette/decisions.md` git tracks
 * redirects nothing: a repository does not choose the file our rulings are
 * written to. The file a redirect names may be tracked.
 * @returns {{path:string, rel:string, via:string|null}|{error:string}}
 */
export function readRegisterPath(projectDir, { tracked = null } = {}) {
  const own = join(projectDir, '.omelette', 'decisions.md');
  const fallback = { path: own, rel: REGISTER_DEFAULT, via: null };
  try {
    if (!lstatSync(own).isFile()) return { error: `register: ${REGISTER_DEFAULT} is not a regular file` };
  } catch (e) {
    if (e && e.code === 'ENOENT') return fallback;
    return { error: `register: ${REGISTER_DEFAULT} is unreadable` };
  }
  const text = readBoundedFile(own, 4096);
  if (text === null) return { error: `register: ${REGISTER_DEFAULT} is unreadable` };
  const first = text.split('\n', 1)[0].replace(/^﻿/, '').replace(/\r$/, '');
  const m = /^register:[ \t]*(.*?)[ \t]*$/.exec(first);
  if (!m || isTracked(tracked, REGISTER_DEFAULT)) return fallback;

  const value = m[1];
  const refuse = (reason) => ({ error: `register: ${visible(value) || '(nothing)'} refused (${reason})` });
  if (value === '') return refuse('empty');
  if (/[\x00-\x1f\x7f]/.test(value)) return refuse('control characters');
  if (isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\')) return refuse('absolute path');
  if (value.split(/[\\/]/).includes('..')) return refuse('contains ..');
  const target = resolve(projectDir, value);
  const rel = relative(projectDir, target).split(sep).join('/');
  if (rel === REGISTER_DEFAULT) return refuse('points at itself');
  if (rel === '.git' || rel.startsWith('.git/')) return refuse('inside .git');
  if (rel === '.omelette' || rel.startsWith('.omelette/')) return refuse('inside .omelette');
  let realDir;
  try {
    realDir = realpathSync(dirname(target));
  } catch {
    return refuse('its directory does not exist');
  }
  let realRoot;
  try {
    realRoot = realpathSync(projectDir);
  } catch {
    return refuse('outside the project');
  }
  const up = relative(realRoot, realDir);
  if (!(up === '' || (up !== '..' && !up.startsWith(`..${sep}`) && !isAbsolute(up)))) return refuse('outside the project');
  // `.git` by inode, not by spelling: the target's directory and each of its
  // ancestors up to the project root are compared with the repository's own
  // `.git` — a symlinked directory or another case on a case-insensitive
  // filesystem reaches the same inode under another name.
  if (underProjectDir(projectDir, realRoot, realDir, '.git')) return refuse('inside .git');
  if (underProjectDir(projectDir, realRoot, realDir, '.omelette')) return refuse('inside .omelette');
  // A register is a markdown file: a redirect at `.env` or any other file the
  // project holds would print its tail into the session after a /clear.
  if (!/\.md$/i.test(value)) return refuse('not a .md file');
  let st = null;
  try {
    st = lstatSync(target);
  } catch (e) {
    if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTDIR')) return refuse('not a regular file');
  }
  if (st && st.isSymbolicLink()) return refuse('a symlink');
  if (st && !st.isFile()) return refuse('not a regular file');
  // The same inode under another spelling — a symlinked directory on the way,
  // or another case on a case-insensitive filesystem — is the register itself.
  if (st) {
    try {
      const o = lstatSync(own);
      if (o.dev === st.dev && o.ino === st.ino) return refuse('points at itself');
    } catch {
      return refuse(`${REGISTER_DEFAULT} is unreadable`);
    }
  }
  return { path: target, rel, via: REGISTER_DEFAULT };
}

const REGISTER_READ_MAX = 4 * 1024 * 1024;
const NOFOLLOW = constants.O_NOFOLLOW || 0;
const NONBLOCK = constants.O_NONBLOCK || 0;
const READ_FLAGS = constants.O_RDONLY | NOFOLLOW | NONBLOCK;
const APPEND_FLAGS = constants.O_WRONLY | constants.O_APPEND | NOFOLLOW | NONBLOCK;

/** An Error whose code goes into the line's parenthesis. */
const coded = (code) => Object.assign(new Error(code), { code });
/** readRegular's code for a file past the `room` its caller has left — not an errno, never printed. */
const OVER_ROOM = 'OVER_ROOM';

/**
 * A file read whole through its own fd: lstat, an O_NOFOLLOW | O_NONBLOCK open,
 * fstat on the fd. `single` also asks for one name (nlink 1); a file past
 * `maxBytes` throws EFBIG, one past `room` OVER_ROOM, both before a byte is read. Throws.
 */
function readRegular(path, { maxBytes = Infinity, single = false, room = Infinity } = {}) {
  if (!lstatSync(path).isFile()) throw coded('EINVAL');
  const fd = openSync(path, READ_FLAGS);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || (single && st.nlink !== 1)) throw coded('EINVAL');
    if (st.size > maxBytes) throw coded('EFBIG');
    if (st.size > room) throw coded(OVER_ROOM);
    return { text: readFileSync(fd, 'utf8'), mode: st.mode & 0o777, size: st.size };
  } finally {
    closeSync(fd);
  }
}

/** The register's text; a register not written yet is empty. Throws. */
function readRegister(path) {
  try {
    return readRegular(path, { maxBytes: REGISTER_READ_MAX }).text;
  } catch (e) {
    if (e && e.code === 'ENOENT') return '';
    throw e;
  }
}

/** `text` in one O_APPEND write at the register's end, the file made when there is none; its earlier bytes are never written again. Throws. */
function appendToRegister(path, text) {
  const fd = openSync(path, APPEND_FLAGS | constants.O_CREAT, 0o644);
  try {
    if (!fstatSync(fd).isFile()) throw coded('EINVAL');
    const data = Buffer.from(text, 'utf8');
    if (writeSync(fd, data) !== data.length) throw coded('ENOSPC'); // the next sweep ends the torn line and appends it whole
  } finally {
    closeSync(fd);
  }
}

/**
 * `data` through `<target>.<pid>.<12 hex>.tmp`, opened `wx`, renamed over the
 * target; `sync` flushes the tmp to disk before the rename. `times`, a Stats,
 * gives the tmp its atime and mtime before the rename, so the name never
 * carries a fresh time. Throws.
 */
function replaceFile(target, data, mode, { sync = false, times = null } = {}) {
  const tmp = `${target}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const fd = openSync(tmp, 'wx', mode); // a failed open: the tmp is not ours, nothing to clean
  let open = true;
  try {
    writeFileSync(fd, data);
    if (times) futimesSync(fd, times.atimeMs / 1000, times.mtimeMs / 1000);
    if (sync) fsyncSync(fd);
    closeSync(fd);
    open = false;
    renameSync(tmp, target);
  } catch (e) {
    if (open) { try { closeSync(fd); } catch { /* gone */ } }
    try { unlinkSync(tmp); } catch { /* gone */ }
    throw e;
  }
}

/** One O_APPEND write to a ledger that is a single regular file. Throws. */
function appendToLedger(path, text) {
  const fd = openSync(path, APPEND_FLAGS);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1) throw coded('EINVAL');
    writeFileSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

/** Whether `path` is taken: anything lstat can see, or a name lstat cannot vouch for. */
function taken(path) {
  try {
    lstatSync(path);
    return true;
  } catch (e) {
    return !e || e.code !== 'ENOENT';
  }
}

/** Whether two names are one regular file: what a move leaves between its link and its unlink (inodes as bigints, exact). */
function sameFile(a, b) {
  try {
    const x = lstatSync(a, { bigint: true });
    const y = lstatSync(b, { bigint: true });
    return x.isFile() && y.isFile() && x.nlink > 1n && x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false;
  }
}

/** A git failure (branchAsker's, trackedNames', registerBranch's) in a line's words. */
function gitReason({ error, command, detail }, timeoutMs) {
  if (error === 'no-git') return 'git not found on PATH';
  if (error === 'not-a-repo') return 'not inside a git repository';
  if (error === 'timeout') return `git ${command} did not answer within ${timeoutMs / 1000} s`;
  return `git ${command} failed${detail ? ` (${detail})` : ''}`;
}

/** The line a git failure stops the sweep with. */
const gitLine = (failure, timeoutMs) => `sweep: ${gitReason(failure, timeoutMs)} — nothing swept`;

/**
 * Whether git tracks the register, and then the branch HEAD names (null when
 * detached). `tracked`, trackedNames' answer, holds the register's default
 * place; the file a redirect names is asked about by its real directory, which
 * git knows it under. An untracked register needs no branch, and HEAD is not
 * read for it.
 * @returns {{tracked:boolean, branch?:string|null}|{error:string, command:string, detail?:string}}
 */
function registerBranch(projectDir, register, tracked, opts) {
  if (tracked.error) return { tracked: false }; // not a repository: any other failure has stopped the sweep
  if (register.via === null) {
    if (!isTracked(tracked, register.rel)) return { tracked: false };
  } else {
    let rel = register.rel;
    try {
      rel = relative(realpathSync(projectDir), join(realpathSync(dirname(register.path)), basename(register.path))).split(sep).join('/');
    } catch { /* gone meanwhile: as it is spelled */ }
    const found = lsFiles(projectDir, `:(literal,icase)${rel}`, opts);
    if (found.error) return found;
    if (!found.names.size) return { tracked: false };
  }
  const head = headBranch(projectDir, opts);
  return head.error ? { ...head, command: 'symbolic-ref' } : { tracked: true, branch: head.branch };
}

/** The reports step's one deadline (spec A): past it the step stops and says how many are left. */
export const REPORTS_DEADLINE_MS = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * How far past the sweep's `now` a file's mtime may lie before the step reads
 * the clock as jumped: a record another session writes while this sweep runs
 * is milliseconds ahead of `now`, never a minute.
 */
const FUTURE_SLACK_MS = 60 * 1000;
/** A ledger, the backlog or the register is read at most this far for the names it holds; a longer one stops the step. */
const NAMES_READ_MAX = 4 * 1024 * 1024;
/** What one sweep reads for names, the ledgers, the backlog and the register together; past it the step stops. */
const NAMES_TOTAL_MAX = 16 * 1024 * 1024;
const MIB = 1024 * 1024;
/** A byte bound as the reports line names it: `16 MiB`, or bytes when it is no whole MiB. */
const boundLabel = (bytes) => (bytes % MIB === 0 ? `${bytes / MIB} MiB` : `${bytes} B`);
/** How many left entries the reports line names before it counts the rest. */
const LEFT_SHOWN = 5;
/** How much of a hygiene warning the reports and lane lines show, in characters. */
const WARNING_SHOWN = 200;

/**
 * The first warning `hygiene` carries, made visible and cut to WARNING_SHOWN
 * characters — '' when the settings were read whole. With one, the values are
 * partly the defaults, not what the operator wrote (a 0 for never would read as
 * 60 days, or 64 KB), so neither the reports step nor the lane cut acts on them.
 */
export function hygieneWarning(hygiene) {
  const warning = hygiene && hygiene.warnings && hygiene.warnings[0];
  return warning ? Array.from(visible(warning)).slice(0, WARNING_SHOWN).join('') : '';
}

/** A byte count as the sweep's line and doctor's row print it: `999 B`, `2 KB`, `9.6 MB`. */
export function sizeLabel(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/**
 * Whether the report `name`, modified at `mtimeMs`, is past its keep at
 * `nowMs`: `touched-*.md` by `touchedKeepDays`, any other by
 * `reportsKeepDays`, strictly older; 0 keeps it for ever.
 */
export function isPastKeep(name, mtimeMs, nowMs, hygiene) {
  const days = name.startsWith('touched-') && name.endsWith('.md') ? hygiene.touchedKeepDays : hygiene.reportsKeepDays;
  return days > 0 && nowMs - mtimeMs > days * DAY_MS;
}

/**
 * The text the reports step looks a name up in: every ledger the sweep left
 * in the root (open, standing, untracked, foreign, a closed one a collision
 * held), `.omelette/backlog.md` and the register — with `added`, the lines this
 * sweep gives it, which a dry run has not written — folded; or why one could
 * not be read whole, and the step then removes nothing. A `ledger-*.md` in the root that is neither among
 * `ledgers` nor one the sweep `moved` (unreadable, a link, not a regular file:
 * the listing dropped it) may name a report too, so it stops the step the same way.
 * The files are read in that order, at most `totalMax` bytes together (each
 * file's size taken from its descriptor before it is read), and `late()` — the
 * step's deadline — is asked before each; past either, the step stops too.
 * @returns {{text:string}|{error:string}}
 */
function heldNames(dir, ledgers, moved, register, added, { totalMax, late, seconds }) {
  let unread;
  try {
    const read = new Set(ledgers.map((l) => l.name));
    unread = readdirSync(dir).filter((n) => LEDGER_FILE.test(n) && !read.has(n) && !moved.has(n)).sort();
  } catch (e) {
    return { error: `.omelette could not be listed for its ledgers (${(e && e.code) || 'error'})` };
  }
  if (unread.length) return { error: `${unread.length} ledger file(s) in .omelette could not be read (${visible(unread[0])})` };
  const stopped = { error: `stopped at ${seconds} reading the ledgers for names` };
  const over = (what) => ({ error: `the ledgers${what} hold more than ${boundLabel(totalMax)} to read for names` });
  const texts = [added];
  let total = 0;
  const readNames = (path) => {
    const r = readRegular(path, { maxBytes: NAMES_READ_MAX, room: totalMax - total });
    texts.push(r.text);
    total += r.size;
  };
  for (const l of ledgers) {
    if (late()) return stopped;
    try {
      readNames(join(dir, l.name));
    } catch (e) {
      if (e && e.code === OVER_ROOM) return over(' and the backlog');
      return { error: `${visible(l.name)} could not be read for the names it holds (${(e && e.code) || 'error'})` };
    }
  }
  const others = [['backlog.md', join(dir, 'backlog.md'), ' and the backlog']];
  if (taken(register.path)) others.push([register.rel, register.path, ', the backlog and the register']);
  for (const [label, path, read] of others) {
    if (late()) return stopped;
    try {
      readNames(path);
    } catch (e) {
      if (e && e.code === OVER_ROOM) return over(read);
      if (!e || e.code !== 'ENOENT') return { error: `${visible(label)} could not be read for the names it holds (${(e && e.code) || 'error'})` };
    }
  }
  return { text: fold(texts.join('\n')) };
}

/**
 * Spec A, the reports step, in `.omelette/reports/` only. Pass 1 lstats every
 * entry before anything is removed; a file dated more than FUTURE_SLACK_MS
 * after `now` stops the step there. Pass 2 takes each entry past its keep, in
 * name order: one git tracks (`tracked`) is the repository's, passed over
 * without a word; what is not a single regular file (a link, a directory, a
 * file with another hard link) is left and named; one whose name `names(late,
 * seconds)` holds is kept; any other is removed — unless `.omelette`,
 * `reports/` or the file changed since pass 1. `clock` is read once to start,
 * once before each entry of either pass and, between them, once before each
 * file `names` reads; past `deadlineMs` the step stops. When `hygiene`
 * carries a warning (a fleet config that is not JSON, a bad or unknown key),
 * its values are partly the defaults, not what the operator wrote — a 0 for
 * never would read as 60 days — so once an entry is past those keeps the step
 * removes nothing and names the first warning instead.
 * @returns {string|null} the step's one line, or null when there is nothing to say
 */
function sweepReports(dir, { names, tracked, now, hygiene, dryRun, deadlineMs, clock }) {
  const reports = join(dir, 'reports');
  const unreadable = (e) => `reports: .omelette/reports cannot be read (${(e && e.code) || 'error'}) — nothing removed`;
  // `.omelette` itself again: the ledger step's git calls and moves lie between
  // listLedgers' lstat of it and this one, and `reports` is reached through it.
  let ost;
  try {
    ost = lstatSync(dir);
  } catch (e) {
    return e && e.code === 'ENOENT' ? null : unreadable(e);
  }
  if (ost.isSymbolicLink() || !ost.isDirectory()) return 'reports: .omelette is not a directory of this project — nothing removed';
  let rst;
  try {
    rst = lstatSync(reports);
  } catch (e) {
    return e && e.code === 'ENOENT' ? null : unreadable(e);
  }
  if (rst.isSymbolicLink() || !rst.isDirectory()) return 'reports: .omelette/reports is not a directory (a symlink is refused) — nothing removed';
  let entries;
  try {
    entries = readdirSync(reports).sort();
  } catch (e) {
    return unreadable(e);
  }
  const started = clock();
  const late = () => clock() - started > deadlineMs;
  const seconds = `${deadlineMs / 1000} s`;
  const nowMs = now.getTime();

  // Pass 1, read only: every entry is looked at before anything is removed.
  const seen = [];
  for (let k = 0; k < entries.length; k++) {
    const name = entries[k];
    if (late()) return `reports: stopped at ${seconds} before every file was looked at — ${entries.length - k} not looked at; nothing removed`;
    try {
      seen.push({ name, st: lstatSync(join(reports, name)) });
    } catch { /* gone since the listing */ }
  }
  const ahead = seen.find((e) => e.st.mtimeMs > nowMs + FUTURE_SLACK_MS);
  if (ahead) return `reports: ${visible(ahead.name)} is dated after now — the clock may have jumped; nothing removed`;
  const candidates = seen.filter((e) => isPastKeep(e.name, e.st.mtimeMs, nowMs, hygiene) && !isTracked(tracked, `.omelette/reports/${e.name}`));
  if (!candidates.length) return null;
  const warning = hygieneWarning(hygiene);
  if (warning) return `reports: the hygiene settings could not be read whole (${warning}) — nothing removed`;
  const held = names(late, seconds);
  if (held.error) return `reports: ${held.error} — nothing removed`;

  // Pass 2: each entry past its keep, in name order.
  const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
  let removed = 0;
  let bytes = 0;
  let kept = 0;
  const left = [];
  let stopped = '';
  for (let k = 0; k < candidates.length; k++) {
    if (late()) { stopped = `stopped at ${seconds} — ${candidates.length - k} left`; break; }
    const { name, st } = candidates[k];
    if (!st.isFile() || st.nlink !== 1) { left.push(name); continue; }
    if (held.text.includes(fold(name))) { kept++; continue; }
    if (!dryRun) {
      const path = join(reports, name);
      try {
        const o = lstatSync(dir);
        const d = lstatSync(reports);
        if (o.isSymbolicLink() || !same(o, ost) || d.isSymbolicLink() || !d.isDirectory() || !same(d, rst)) { stopped = 'stopped — .omelette/reports changed under the sweep'; break; }
        const f = lstatSync(path);
        if (!f.isFile() || f.nlink !== 1 || !same(f, st) || f.size !== st.size || f.mtimeMs !== st.mtimeMs) continue;
        unlinkSync(path);
      } catch {
        continue; // gone already — another sweep took it — or not ours to remove
      }
    }
    removed++;
    bytes += st.size;
  }
  if (!removed && !kept && !left.length && !stopped) return null;
  const shown = left.slice(0, LEFT_SHOWN).map((n) => visible(n)).join(', ') + (left.length > LEFT_SHOWN ? `, +${left.length - LEFT_SHOWN} more` : '');
  return `reports: removed ${removed} (${sizeLabel(bytes)}), kept ${kept} named by an open ledger`
    + (left.length ? `; left ${left.length} not single regular files: ${shown}` : '')
    + (stopped ? `; ${stopped}` : '');
}

/** A standing ledger is read for the cut at most this far; a larger one is named and left. */
const LANE_READ_MAX = 16 * 1024 * 1024;
/**
 * A handoff heading, a line at a time: `## Handoff` alone or followed by `(`, `:`, `-` or `—`, any case. Copied in the
 * guard (HANDOFF_HEADING_SOURCE) and in the mod's handoff.mjs (HANDOFF_HEADING): the three change together.
 */
const HANDOFF_HEADING = /^##[ \t]+handoff[ \t]*(?:$|[(:—-])/i;
/** The date a handoff heading opens its parenthesis with — `(2026-12-04 — …)`, `(2026-12-04 14:05 — …)` — as the mod's STAMP reads it. */
const HANDOFF_DATE = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4}-\d{2}-\d{2})(?!\d)/i;
/** Where a ledger line ends for the handoff headings: the guard's HANDOFF_LINE_BREAK. */
const HANDOFF_BREAK = /\r\n|[\n\r\u2028\u2029]/g;

/**
 * Where each handoff heading's line starts in `text`, in order — read the way
 * the guard's lastHandoffBlock reads it: the same line breaks, and a heading
 * inside a fenced block (fencedLines) is text, not a heading.
 * @returns {number[]} string offsets
 */
export function handoffOffsets(text) {
  const starts = [0];
  const lines = [];
  for (const m of text.matchAll(HANDOFF_BREAK)) {
    lines.push(text.slice(starts[starts.length - 1], m.index));
    starts.push(m.index + m[0].length);
  }
  lines.push(text.slice(starts[starts.length - 1]));
  const fenced = fencedLines(lines);
  return starts.filter((_, i) => !fenced[i] && HANDOFF_HEADING.test(lines[i]));
}

/** The archived ledgers newerArchivedHandoff reads at most: the newest by modification time (spec E). */
export const ARCHIVE_LEDGERS_READ = 20;
/** One archived ledger is read at most this far, from its tail: the guard's print reads an open one so (LEDGER_READ_MAX). */
const ARCHIVE_TAIL_MAX = 1024 * 1024;
/**
 * A handoff heading's stamp, in the forms the compaction gate reads (mods/omelette-fleet/hooks/handoff.mjs STAMP): its
 * date; then, after blanks or one `T`, an `H:MM` or `HH:MM`, `:SS` and a fraction read past, a `Z`; then the rest of
 * the line, which holds the title.
 */
const HANDOFF_STAMP = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4}-\d{2}-\d{2})(?:(?:[ \t]+|T)(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z)?)?(?![\d:])(.*)$/i;

/** Is `YYYY-MM-DD` a day of the calendar? `Date` rolls a mistyped one over into another. */
function isDay(date) {
  const [year, month, day] = date.split('-').map(Number);
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

/**
 * A handoff heading's date, time and title — `## Handoff (2026-12-05 21:03 — release out)` reads
 * `{ date: '2026-12-05', time: '21:03', title: 'release out' }` — or null for a heading with no date (as HANDOFF_DATE:
 * a date followed by a digit is none) or with one no calendar holds (`2026-13-01`). `time` is `HH:MM` (`9:05` reads
 * `09:05`, seconds dropped), `Z` after it when the heading has one, null when the heading has none or no clock shows it
 * (`00:93`); the title is what follows the stamp, a leading dash and the
 * closing parenthesis taken off, '' when nothing is left.
 * @returns {{date:string, time:string|null, title:string}|null}
 */
export function handoffStamp(line) {
  const m = HANDOFF_STAMP.exec(String(line ?? ''));
  if (!m || !isDay(m[1])) return null;
  const title = m[5].replace(/^[ \t]*[—–-]+[ \t]*/, '').replace(/[ \t]*\)[ \t]*$/, '').trim();
  const time = m[2] === undefined || Number(m[2]) > 23 || Number(m[3]) > 59 ? null : `${m[2].padStart(2, '0')}:${m[3]}${m[4] ? 'Z' : ''}`;
  return { date: m[1], time, title };
}

/**
 * The instant a handoffStamp names, in milliseconds, for comparing two of them:
 * a time with a `Z` is UTC, one without is local; `missing` (`HH:MM`) stands in
 * for an absent time.
 */
export function stampKey(stamp, missing) {
  const time = stamp.time ?? missing;
  const [year, month, day] = stamp.date.split('-').map(Number);
  const at = [year, month - 1, day, Number(time.slice(0, 2)), Number(time.slice(3, 5))];
  return time.endsWith('Z') ? Date.UTC(...at) : new Date(...at).getTime();
}

/** The last `max` bytes of a regular file as UTF-8, opening on a whole line (the guard's readTail) — or null. */
function readTailText(path, max) {
  try {
    if (!lstatSync(path).isFile()) return null;
    const fd = openSync(path, READ_FLAGS);
    try {
      const st = fstatSync(fd);
      if (!st.isFile()) return null;
      const offset = Math.max(0, st.size - max);
      // One byte early: a tail that opens mid-line drops that line, the newline kept so the next one starts a line.
      const from = offset > 0 ? offset - 1 : 0;
      const length = st.size - from;
      if (!length) return '';
      const buf = Buffer.alloc(length);
      let text = buf.subarray(0, readSync(fd, buf, 0, length, from)).toString('utf8');
      if (offset > 0 && text[0] !== '\n') {
        const nl = text.indexOf('\n');
        text = nl < 0 ? '' : text.slice(nl);
      }
      return text;
    } finally { closeSync(fd); }
  } catch { return null; }
}

/** An archived name laneArchiveName gives, `ledger-<plan>-<YYYY-MM-DD>.md`: the cut ledger's name less `.md` captured. */
const LANE_FRAGMENT = /^(ledger-.+)-\d{4}-\d{2}-\d{2}\.md$/;

/**
 * Whether archive/`name` is a lane cut's fragment: its name is laneArchiveName's for a ledger standing in `dir` now (a
 * regular file whose header names one of STANDING_BRANCHES, the only ledgers cutLane cuts). A closed plan whose own
 * name ends in a date is taken for one only while a standing ledger carries the rest of its name.
 */
function laneFragment(dir, name, standing) {
  const m = LANE_FRAGMENT.exec(name);
  if (!m) return false;
  if (!standing.has(m[1])) {
    const text = readBoundedFile(join(dir, `${m[1]}.md`), HEADER_READ_BYTES);
    standing.set(m[1], text !== null && STANDING_BRANCHES.includes(parseLedgerHeader(text)));
  }
  return standing.get(m[1]);
}

/**
 * Spec E: after a sweep moved a just-merged plan's ledger to `.omelette/archive/`, the start print no longer shows its
 * handoff. This names the latest last handoff among the archived ledgers — `ledger-*.md` directly in archive/, regular
 * files, the newest ARCHIVE_LEDGERS_READ by modification time, each read from its last MiB, its last heading read as
 * handoffOffsets reads it (a fenced one is text) — when it is later than `shown`, the heading of the handoff the print
 * shows: as instants (stampKey), a missing time 00:00 for `shown` and 23:59 for the archived one, a tie counting as later.
 * `shown` null (the print shows none): the latest archived one; an array, the heading of every handoff the print shows:
 * later than each dated one. A lane cut's fragment (laneFragment) is no candidate and is not counted among the
 * ARCHIVE_LEDGERS_READ: it holds the lines above the handoff its standing ledger kept, older by construction, which a
 * same-day heading without a time would read as later. A `shown` with no date (an array with none dated), an archived
 * last heading with no date, `.omelette` or archive/ not a directory by lstat (a link is not followed), the fleet home:
 * nothing. An archived ledger `tracked` (trackedNames' answer) holds is the repository's: not read, no candidate.
 * @param {string} projectDir
 * @param {{shown?: string|string[]|null, tracked?: object|null, env?: object}} [o]
 * @returns {{name:string, date:string, time:string|null, title:string}|null}
 */
export function newerArchivedHandoff(projectDir, { shown = null, tracked = null, env = process.env } = {}) {
  const dir = join(projectDir, '.omelette');
  const archive = join(dir, 'archive');
  for (const d of [dir, archive]) {
    try {
      const st = lstatSync(d);
      if (st.isSymbolicLink() || !st.isDirectory()) return null;
    } catch { return null; }
  }
  if (isFleetHome(dir, env)) return null;
  let names;
  try { names = readdirSync(archive).filter((n) => LEDGER_FILE.test(n)); } catch { return null; }
  const standing = new Map();
  names = names.filter((n) => !isTracked(tracked, `.omelette/archive/${n}`) && !laneFragment(dir, n, standing));
  const files = [];
  for (const name of names) {
    try {
      const st = lstatSync(join(archive, name));
      if (st.isFile()) files.push({ name, mtimeMs: st.mtimeMs });
    } catch { /* gone since the listing */ }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  let best = null;
  for (const { name } of files.slice(0, ARCHIVE_LEDGERS_READ)) {
    const text = readTailText(join(archive, name), ARCHIVE_TAIL_MAX);
    if (!text) continue;
    const at = handoffOffsets(text).pop();
    if (at === undefined) continue;
    const stamp = handoffStamp(text.slice(at).split(/\r\n|[\n\r\u2028\u2029]/, 1)[0]);
    if (!stamp) continue;
    const key = stampKey(stamp, '23:59');
    if (!best || key > best.key) best = { name, ...stamp, key };
  }
  if (!best) return null;
  // Several shown headings (every handoff the print shows): the archived one must be no earlier than each dated one.
  const headings = Array.isArray(shown) ? shown : shown === null ? [] : [shown];
  if (headings.length) {
    const keys = headings.map(handoffStamp).filter(Boolean).map((s) => stampKey(s, '00:00'));
    if (!keys.length || keys.some((k) => best.key < k)) return null;
  }
  return { name: best.name, date: best.date, time: best.time, title: best.title };
}

/** The offset just past the line break that ends the `branch:` line parseLedgerHeader reads, or -1. */
function branchLineEnd(text) {
  const re = /\r?\n/g;
  let start = 0;
  for (let i = 0; i < HEADER_LINES; i++) {
    const m = re.exec(text);
    if (text.slice(start, m ? m.index : text.length).startsWith('branch:')) return m ? m.index + m[0].length : -1;
    if (!m) return -1;
    start = m.index + m[0].length;
  }
  return -1;
}

/** Where a cut ledger's lines go: `ledger-lane.md` cut on a handoff of 2026-12-04 → `ledger-lane-2026-12-04.md`. */
export const laneArchiveName = (name, date) => `${name.replace(/\.md$/, '')}-${date}.md`;

/** A regular file's bytes through its own O_NOFOLLOW | O_NONBLOCK fd, with that fd's fstat. Throws. */
function readBytes(path) {
  if (!lstatSync(path).isFile()) throw coded('EINVAL');
  const fd = openSync(path, READ_FLAGS);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw coded('EINVAL');
    return { buf: readFileSync(fd), st };
  } finally {
    closeSync(fd);
  }
}

/** Whether `.omelette/archive` may be written into: a real directory, or none yet. */
function archiveUsable(archive) {
  try {
    const a = lstatSync(archive);
    return a.isDirectory() && !a.isSymbolicLink();
  } catch (e) {
    return !!e && e.code === 'ENOENT';
  }
}

/**
 * Spec B, one standing ledger. Past `maxKB` KiB and holding two handoff blocks
 * or more, everything above its last handoff heading goes to
 * `.omelette/archive/<name>-<date>.md` (laneArchiveName; the date the heading
 * carries, else the sweep's local day). In order: (1) the archive is created new
 * with O_EXCL — never over a file, never by two sweeps at once — written
 * whole, synced and read back byte for byte; (2) the ledger is read again and
 * must be the same file with the same bytes; (3) it is rewritten as its header
 * up to the `branch:` line, `earlier lines: archive/<file>` and the last
 * handoff with what follows it, through a new file given the original's atime
 * and mtime (a cut is not an event in the ledger: the guard's print orders the
 * open ledgers by mtime where their headings do not decide), synced and renamed over its name; (4)
 * bytes another writer appended to the old file between (2) and (3) are read
 * from the descriptor still open on it and appended to the new one — they are
 * an event, and the append dates the ledger as any append does.
 * A ledger that would be cut is not when `warning` (hygieneWarning) says the
 * settings were not read whole: the line names it, and the limit it would have
 * been cut at may be a default the operator never chose.
 * Nor is one whose text is not `harvested`, what this sweep took the binding
 * rulings from: a ruling written since would go to the archive unregistered.
 * Before any of it, the rewrite must still read its last handoff where the
 * kept part starts (a fence opened in the header lines would hide it from the
 * guard's print), and `.omelette` must still be a directory, not a link. A
 * step that fails removes the archive file this call created and leaves the
 * ledger whole. The sanctioned exception to "curated files are appended to,
 * never rewritten" — the sweep's alone.
 * @returns {{line:string, cut:boolean}|null} null when there is nothing to say
 */
function cutLane(dir, ledger, { harvested, maxKB, now, dryRun, warning }) {
  if (!maxKB) return null;
  const src = join(dir, ledger.name);
  const label = visible(ledger.name);
  const no = (why) => ({ line: `lane: ${label} not cut — ${why}`, cut: false });
  const code = (e) => (e && e.code) || 'error';
  let fd;
  try {
    if (!lstatSync(src).isFile()) return null;
    fd = openSync(src, READ_FLAGS);
  } catch {
    return null;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size <= maxKB * 1024) return null;
    if (!PLAN_NAME.test(ledger.plan)) return no('its name is not a plan name');
    if (st.nlink !== 1) return no('not a single regular file');
    if (st.size > LANE_READ_MAX) return no('over 16 MiB — cut it by hand');
    const buf = readFileSync(fd);
    const text = buf.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(buf)) return no('not valid UTF-8');
    const heads = handoffOffsets(text);
    if (heads.length < 2) return null;
    const changed = 'it changed while it was being cut; the next sweep tries again';
    if (text !== harvested) return no(changed);
    if (warning) return no(`the hygiene settings could not be read whole (${warning})`);
    const at = heads[heads.length - 1];
    const headerEnd = branchLineEnd(text);
    if (headerEnd < 0 || headerEnd > at) return no('its branch: line is not above its last handoff');
    const date = (HANDOFF_DATE.exec(text.slice(at, at + 200)) || [])[1] || localDay(now);
    const file = laneArchiveName(ledger.name, date);
    const rewritten = `${text.slice(0, headerEnd)}\nearlier lines: archive/${file}\n\n${text.slice(at)}`;
    const headsAfter = handoffOffsets(rewritten);
    if (headsAfter[headsAfter.length - 1] !== rewritten.length - (text.length - at)) return no('its last handoff would not read as one after the cut (a fence opens in its header)');
    const archive = join(dir, 'archive');
    const target = join(archive, file);
    const shown = `.omelette/archive/${visible(file)}`;
    const exists = no(`${shown} exists; left in place`);
    // `.omelette` again: the ledger step's git calls and the reports step lie between listLedgers' lstat of it and this cut.
    let ost;
    try { ost = lstatSync(dir); } catch (e) { return no(`.omelette cannot be read (${code(e)})`); }
    if (ost.isSymbolicLink() || !ost.isDirectory()) return no('.omelette is not a directory of this project');
    if (!archiveUsable(archive)) return no('.omelette/archive is not a directory');
    if (taken(target)) return exists;
    const done = { line: `lane: ${label} cut at its last handoff — the lines above it → ${shown}`, cut: true };
    if (dryRun) return done;

    const head = Buffer.from(text.slice(0, at), 'utf8');
    // (1) The archive: new, whole, synced, read back.
    try { mkdirSync(archive); } catch (e) { if (!e || e.code !== 'EEXIST') return no(`.omelette/archive cannot be made (${code(e)})`); }
    if (!archiveUsable(archive)) return no('.omelette/archive is not a directory');
    let afd;
    try {
      afd = openSync(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW | NONBLOCK, 0o644);
    } catch (e) {
      return e && e.code === 'EEXIST' ? exists : no(`${shown} cannot be created (${code(e)})`);
    }
    const drop = (why) => {
      try { unlinkSync(target); } catch { /* gone */ }
      return no(why);
    };
    try {
      writeFileSync(afd, head);
      fsyncSync(afd);
    } catch (e) {
      try { closeSync(afd); } catch { /* gone */ }
      return drop(`${shown} could not be written (${code(e)})`);
    }
    closeSync(afd);
    try {
      if (!readBytes(target).buf.equals(head)) return drop(`${shown} did not read back whole`);
    } catch (e) {
      return drop(`${shown} could not be read back (${code(e)})`);
    }
    // (2) The ledger read again: the same file, the same bytes.
    try {
      const again = readBytes(src);
      if (again.st.dev !== st.dev || again.st.ino !== st.ino || !again.buf.equals(buf)) return drop(changed);
    } catch (e) {
      return drop(`it could not be read again (${code(e)})`);
    }
    // (3) The rewrite: a new file with the original's times, synced, renamed over the name.
    try {
      replaceFile(src, rewritten, st.mode & 0o777, { sync: true, times: st });
    } catch (e) {
      return drop(`it could not be rewritten (${code(e)})`);
    }
    // (4) What another writer appended to the old file meanwhile follows it.
    try {
      const grown = fstatSync(fd).size;
      if (grown > buf.length) {
        const extra = Buffer.alloc(grown - buf.length);
        const n = readSync(fd, extra, 0, extra.length, buf.length);
        appendToLedger(src, extra.subarray(0, n));
      }
    } catch (e) {
      return { line: `${done.line}; bytes appended during the cut were not carried over (${code(e)})`, cut: true };
    }
    return done;
  } finally {
    closeSync(fd);
  }
}

/**
 * `ledger sweep`: every closed root ledger's binding rulings go to the
 * register (dated, with the plan), the ledger gets a `closed` line and moves
 * to `.omelette/archive/`; a standing ledger's rulings go there too, at every
 * sweep and before the cut, and the ledger stays as it is. Into a register git
 * tracks they go only while HEAD is on that ledger's own branch: a line written
 * on another one would be committed there. Until then, or when git cannot say
 * (registerBranch, asked only for a ruling the register lacks), the ledger's
 * line says they wait, nothing of it is written, the ledger is not cut, and the
 * sweep goes on; a closed ledger's rulings wait for no branch. A foreign ledger
 * (git tracks it) is named and left. Every other precondition is settled before
 * the first write — git unable to say what is tracked under `.omelette/` stops
 * the sweep like any other failure of git, for nobody knows then whose the
 * files are; the register never gains a ruling it already holds (heldRulings),
 * so a second run, or one cut short and retried on another day, adds nothing,
 * but two sweeps at one moment may each add it; a move never overwrites, and
 * one cut short after its link is finished. Then the reports
 * step (sweepReports): what `.omelette/reports/` holds past `hygiene`'s keeps
 * goes, unless a ledger left in the root, the backlog or the register names it
 * — one line, or none; then the lane cut (cutLane) of the standing ledgers left
 * in the root whose rulings do not wait, in name order, up to the first one
 * cut: at most one cut a sweep.
 * A stopped ledger step stops the whole sweep. `dryRun` returns the same
 * lines and writes nothing; `hygiene` (both steps'), `deadlineMs`, `clock`
 * and `namesTotalMax` (the reports step's) are what a test hands in. The
 * `tracked` of the result is trackedNames' answer.
 * @returns {{lines:string[], error:string|null, ledgers:object[], archived:number,
 *   register:{path:string, rel:string, via:string|null}|{error:string}|null, tracked?:object}}
 */
export function sweepLedgers(projectDir, { dryRun = false, now = new Date(), env = process.env, timeoutMs = GIT_TIMEOUT_MS, hygiene = hygieneSettings(env), deadlineMs = REPORTS_DEADLINE_MS, clock = Date.now, namesTotalMax = NAMES_TOTAL_MAX } = {}) {
  const listed = listLedgers(projectDir, { env, timeoutMs });
  if (listed.absent) return { lines: [], error: null, ledgers: [], archived: 0, register: readRegisterPath(projectDir), absent: true };
  if (listed.error === 'not-a-directory') {
    const L = 'sweep: .omelette is not a directory of this project — nothing swept';
    return { lines: [L], error: L, ledgers: [], archived: 0, register: null };
  }
  const { tracked } = listed;
  const register = readRegisterPath(projectDir, { tracked });
  const stop = (L) => ({ lines: [L], error: L, ledgers: listed.ledgers, archived: listed.archived, register, tracked });
  if (listed.failure) return stop(gitLine(listed.failure, timeoutMs));
  // Outside a repository nothing is tracked: that is an answer, not a failure.
  if (tracked.error && tracked.error !== 'not-a-repo') return stop(gitLine(tracked, timeoutMs));
  if (register.error) return stop(`${register.error} — nothing swept`);
  const dir = join(projectDir, '.omelette');
  const archive = join(dir, 'archive');
  if (listed.ledgers.some((l) => l.state === 'closed')) {
    let ok = true;
    try {
      ok = lstatSync(archive).isDirectory();
    } catch (e) {
      ok = !!e && e.code === 'ENOENT';
    }
    if (!ok) return stop('sweep: .omelette/archive is not a directory — nothing swept');
  }

  // Phase B, read only: one slot per ledger, in name order; `sources` are the
  // ledgers rulings are taken from, the standing ones and the closed ones to move.
  const slots = [];
  const sources = [];
  const collision = (name) => `collision: ${visible(name)} — .omelette/archive/${visible(name)} exists; left in place`;
  listed.ledgers.forEach((l, i) => {
    const src = join(dir, l.name);
    if (l.state === 'untracked') {
      slots[i] = `untracked: ${visible(l.name)} (no branch: header — add one, or move it to archive/ by hand)`;
      return;
    }
    if (l.state === 'standing') {
      try {
        const { text } = readRegular(src, { maxBytes: LANE_READ_MAX });
        sources.push({ ...l, i, text, rulings: harvestBindings(text) });
      } catch { /* unreadable, or too long for the cut as well: it stays whole, its rulings in it */ }
      return;
    }
    if (l.state !== 'closed') return;
    const dst = join(archive, l.name);
    // A sweep cut short between the link and the unlink: the archive holds this very file.
    const linked = sameFile(src, dst);
    if (!linked && taken(dst)) {
      slots[i] = collision(l.name);
      return;
    }
    let text;
    try {
      ({ text } = readRegular(src, { single: !linked }));
    } catch {
      slots[i] = `skipped: ${visible(l.name)} (closed, but not a single regular file — move it by hand)`;
      return;
    }
    sources.push({ ...l, i, src, dst, linked, text, rulings: harvestBindings(text) });
  });

  // The register lines each source adds: none the register holds, or an earlier one of this batch gave.
  const fresh = [];
  let where = null; // registerBranch's answer, once a standing ledger needs it
  if (sources.some((s) => s.rulings.length)) {
    try {
      const text = readRegister(register.path);
      const held = heldRulings(text);
      for (const s of sources) {
        const added = [];
        for (const b of s.rulings) {
          const line = registerLine({ ...b, date: b.date ?? localDay(now), plan: s.plan });
          if (held.has(line)) continue;
          held.add(line);
          added.push(line);
        }
        s.added = added.length;
        if (s.state === 'standing' && added.length) {
          where ??= registerBranch(projectDir, register, tracked, { env, timeoutMs });
          if (where.error) s.waits = `: ${gitReason(where, timeoutMs)}`;
          else if (where.tracked && where.branch !== s.branch) s.waits = ` for ${visible(s.branch)}: ${visible(register.rel)} is tracked and HEAD is not on that branch`;
        }
        if (!s.waits) fresh.push(...added);
      }
      // Phase C, the writes: the register first, then each closed ledger's closed line and move.
      if (fresh.length && !dryRun) appendToRegister(register.path, `${text && !text.endsWith('\n') ? '\n' : ''}${fresh.join('\n')}\n`);
    } catch (e) {
      return stop(`register: cannot write ${visible(register.rel)} (${(e && e.code) || 'error'}) — nothing swept`);
    }
  }
  const taking = (n) => `${n} binding ruling${n === 1 ? '' : 's'} → `;
  const moved = new Set();
  let archived = listed.archived;
  for (const s of sources) {
    if (s.state === 'standing') {
      if (s.waits) slots[s.i] = `standing: ${visible(s.name)} — ${s.added} binding ruling(s) wait${s.waits}`;
      else if (s.added) slots[s.i] = `standing: ${visible(s.name)} — ${taking(s.added)}${visible(register.rel)}`;
      continue;
    }
    const n = s.rulings.length;
    const head = `closed: ${visible(s.name)} (${visible(s.branch)} gone) — ${taking(n)}${visible(register.rel)}`;
    if (!dryRun) {
      try {
        if (!s.linked) {
          // A retry after a failed move finds the closed line already there: the append is done once.
          const last = s.text.trimEnd().split(/\r?\n/).pop() || '';
          if (!/^closed \S+ by sweep — /.test(last)) {
            appendToLedger(s.src, `${s.text.endsWith('\n') ? '' : '\n'}closed ${now.toISOString()} by sweep — ${taking(n)}${register.rel}\n`);
          }
          try { mkdirSync(archive); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
          linkSync(s.src, s.dst);
        } else if (taken(s.src) && !sameFile(s.src, s.dst)) {
          throw coded('EEXIST'); // no longer the file the archive holds
        }
        // Gone already: another sweep finished this move.
        try { unlinkSync(s.src); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
      } catch (e) {
        slots[s.i] = e && e.code === 'EEXIST' ? collision(s.name) : `${head}; not moved (${(e && e.code) || 'error'})`;
        continue;
      }
    }
    slots[s.i] = `${head}, moved to .omelette/archive/`;
    moved.add(s.name);
    if (!s.linked) archived++; // a linked one is in the archive's count already
  }
  const remaining = listed.ledgers.filter((l) => !moved.has(l.name));
  const lines = slots.filter(Boolean);
  const foreign = listed.ledgers.filter((l) => l.state === 'foreign').map((l) => visible(l.name));
  if (foreign.length) lines.push(`foreign: ${foreign.join(', ')} — tracked by git, so the repository's: not swept (to adopt one: git rm --cached .omelette/<name>)`);
  const names = (late, seconds) => heldNames(dir, remaining, moved, register, fresh.join('\n'), { totalMax: namesTotalMax, late, seconds });
  const reports = sweepReports(dir, { names, tracked, now, hygiene, dryRun, deadlineMs, clock });
  if (reports) lines.push(reports);
  // At most one cut a sweep: each reads, writes, syncs and reads back up to
  // LANE_READ_MAX. A refusal is not the cut; the standing ledgers after the cut
  // one wait for the next sweep. One whose rulings wait keeps them: not cut.
  let cuts = 0;
  const waiting = new Set(sources.filter((s) => s.waits).map((s) => s.name));
  const standing = remaining.filter((l) => l.state === 'standing' && !waiting.has(l.name));
  const texts = new Map(sources.map((s) => [s.name, s.text]));
  for (let k = 0; k < standing.length; k++) {
    const cut = cutLane(dir, standing[k], { harvested: texts.get(standing[k].name), maxKB: hygiene.laneMaxKB, now, dryRun, warning: hygieneWarning(hygiene) });
    if (!cut) continue;
    lines.push(cut.line);
    if (!cut.cut) continue;
    cuts++;
    const left = standing.length - k - 1;
    if (left) lines.push(`lane: ${left} more standing ledger(s) not looked at in this sweep`);
    break;
  }
  return { lines, error: null, ledgers: remaining, archived: archived + cuts, register, tracked };
}

/** doctor warns past this: an `.omelette/` over 50 MB (spec D). */
export const OMELETTE_WARN_BYTES = 50 * 1024 * 1024;

/**
 * Spec D, what doctor says about a project's `.omelette/`: its regular files
 * and their bytes — a walk that follows no link, under the reports step's
 * deadline (`partial` when it stopped) — the regular files in `reports/` and
 * how many of them are past their keep, and the largest standing ledger. The
 * reports and the ledgers git tracks are left out of those, as the sweep leaves
 * them; when git cannot say, none is known to be tracked. null where the sweep
 * would not look: no `.omelette`, one that is a link or not a directory, the
 * fleet home.
 * @returns {null|{files:number, bytes:number, partial:boolean, reports:number, pastKeep:number,
 *   lane:null|{name:string, bytes:number}, laneMaxKB:number}}
 */
export function omeletteStats(projectDir, { now = new Date(), env = process.env, hygiene = hygieneSettings(env), deadlineMs = REPORTS_DEADLINE_MS, clock = Date.now } = {}) {
  const dir = join(projectDir, '.omelette');
  try {
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) return null;
  } catch {
    return null;
  }
  if (isFleetHome(dir, env)) return null;
  const tracked = trackedNames(projectDir, { env });
  const started = clock();
  let files = 0;
  let bytes = 0;
  let partial = false;
  const stack = [dir];
  walk: while (stack.length) {
    const at = stack.pop();
    let names;
    try { names = readdirSync(at); } catch { continue; }
    for (const name of names) {
      if (clock() - started > deadlineMs) { partial = true; break walk; }
      let st;
      try { st = lstatSync(join(at, name)); } catch { continue; }
      if (st.isDirectory()) stack.push(join(at, name));
      else if (st.isFile()) { files++; bytes += st.size; }
    }
  }
  const nowMs = now.getTime();
  let reports = 0;
  let pastKeep = 0;
  const reportsDir = join(dir, 'reports');
  try {
    const r = lstatSync(reportsDir);
    if (r.isDirectory() && !r.isSymbolicLink()) {
      for (const name of readdirSync(reportsDir)) {
        let st;
        try { st = lstatSync(join(reportsDir, name)); } catch { continue; }
        if (!st.isFile() || isTracked(tracked, `.omelette/reports/${name}`)) continue;
        reports++;
        if (isPastKeep(name, st.mtimeMs, nowMs, hygiene)) pastKeep++;
      }
    }
  } catch { /* no reports/ */ }
  let lane = null;
  let ledgerNames = [];
  try { ledgerNames = readdirSync(dir).filter((n) => LEDGER_FILE.test(n)); } catch { /* read above */ }
  for (const name of ledgerNames) {
    const path = join(dir, name);
    let st;
    try { st = lstatSync(path); } catch { continue; }
    if (!st.isFile() || isTracked(tracked, `.omelette/${name}`)) continue;
    const text = readBoundedFile(path, HEADER_READ_BYTES);
    if (text === null || !STANDING_BRANCHES.includes(parseLedgerHeader(text))) continue;
    if (!lane || st.size > lane.bytes) lane = { name, bytes: st.size };
  }
  return { files, bytes, partial, reports, pastKeep, lane, laneMaxKB: hygiene.laneMaxKB };
}

/**
 * What doctor says about a register: `entries` are its `- ` lines, `struck`
 * those that say "superseded by" (any case) or are struck with `~~`, `unstruck`
 * the others, in order.
 * @returns {{entries:number, struck:number, unstruck:string[]}}
 */
export function registerStats(text) {
  const entries = String(text).split(/\r?\n/).filter((l) => l.startsWith('- '));
  const unstruck = entries.filter((l) => !/superseded by/i.test(l) && withoutTildes(l) === l);
  return { entries: entries.length, struck: entries.length - unstruck.length, unstruck };
}
