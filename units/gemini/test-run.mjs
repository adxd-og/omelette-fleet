/**
 * omelette-fleet :: units/gemini/test-run.mjs
 * The ground `gemini_test` stands on: the disposable copy Neon writes its tests
 * in, with the session's patch committed, and the scratch home agy runs under.
 *
 * THE RUN — core/clone.mjs's prepareClone under
 * `<OS temp>/omelette-gemini-test/run-*` (0700, the operator's), four dirs:
 * `clone/` (a HEAD-only clone of the work tree, the patch applied and committed
 * on top), `tmp/`, `home/` (agy's scratch HOME) and `out/` (the fresh `.git`
 * copy the diff is taken against; nothing sandboxed reads or writes it), and
 * the run's owner record beside them (core/runs.mjs). Never under the fleet
 * home: the profiles deny it.
 *
 * WHY THE TOP — `cwd` must be the top of its work tree: the patch (`git diff
 * HEAD`), the `deps` entries and the test command all name paths from one root,
 * the top's, and a cwd below it would make each of them mean something else in
 * the clone. A cwd that is not the top, or no work tree at all, is refused
 * before anything is made.
 *
 * THE ISOLATED GIT — every git call on the work tree and in the clone runs with
 * core's CLONE_CONFIG and env: no system or global config, no hook, no
 * fsmonitor, no LFS filter. The patch is applied with `git apply --index` (git's
 * own checks hold: no write beyond a committed symlink) and committed as
 * omelette-fleet with `--no-verify`, before the `.git` copy into `out/`, so
 * Neon's diff is taken against the patched tree. A patch that does not apply, or
 * applies and changes nothing, removes the run dir and is refused naming the
 * work tree's HEAD.
 *
 * THE SCRATCH HOME — `home/` holds `Library/Keychains`, a link to the
 * operator's, and nothing else: agy signs in with a read of the Keychains and
 * the exec of /usr/bin/security, and needs nothing else of the home (measured
 * 2026-11-24 on agy 1.5.16); its state, conversations and settings stay in the
 * run, and the operator's agy state is never read or written.
 *
 * DEPS — the project's installed-dependency directories (`node_modules`,
 * `.venv`), named by the call and checked before any run dir exists: each a
 * directory inside the work tree (no link followed, none resolving outside it),
 * no glob character, none being or holding `.git` or `.omelette`, holding no
 * tracked file and ignored by git whole (the operator's global excludes count),
 * no two overlapping, each on the runs root's volume. Each is copied into the
 * clone at the same place by `cp -Rc` (APFS clones: no data duplicated; off the
 * volume `cp -c` would copy in full, so that is refused) where the patched tree
 * has nothing at it and only real directories above it, left out of the diff by
 * testDiff by path whatever the clone's `.gitignore` says (the out-dir `.git`'s
 * `info/exclude` too, for speed), and a
 * venv's console scripts — the plain `#!` form and pip's `/bin/sh` form — are
 * made to name the copy's interpreter, not the work tree's, which profile B
 * denies (relocateVenv). Nothing else of the work tree enters the copy.
 *
 * PROFILE B — the test command runs once per round under units/mistral/repro.sb
 * as the server read it at start (REPRO_PROFILE, handed with -p), nothing
 * appended (profileBArgs,
 * runTestCommand): no network, writes only the clone and the run's tmp, no
 * read of the operator's home but the adapter's node, the work tree, the fleet
 * home, the out dir and every other run denied, nor of the temp places and the
 * shared ones (TMPREAD, readEnv) but the run's own;
 * HOME and TMPDIR are the run's tmp, PATH the unit's own (testPath), both streams
 * go to `tmp/round-<n>.log` (node aborts at start on a stdout the profile denies
 * reading, and it denies `out/`), copied by the unit to `out/round-<n>.log`
 * after the run and removed from tmp, the group is killed when the command exits, a time
 * limit ends a run, and the model gets the last 16 KB, made safe to show.
 * The test program (resolveProgram), its PATH directories (programNeeds) and
 * its reach (toolchainReach) are computed once per run, before the first test
 * run; runTestCommand pins them at that run and refuses values that differ
 * from the first run's, and a program in the copy whose real path or bytes
 * changed — from the second round on a dependency copy is the command's to
 * write.
 *
 * DROP — workspace config paths removed from the clone whole, as Mistral drops
 * `.vibe`. Empty: settings files planted at seven candidate paths granted agy
 * nothing (G0, 2026-11-24, agy 1.5.16). What agy does run from a workspace, its
 * hooks, MCP servers and plugins, leaves the clone file by file (AGY_RUNS).
 *
 * Zero deps.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, closeSync, constants as fsConstants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, posix } from 'node:path';
import { AGENT_CONFIG_DIRS, CLONE_CONFIG, NO_TRANSPORT, changedPaths, cloneDiff, cloneGitEnv, gitBaseEnv, gitRun, ignoreRules, ignoredPast, prepareClone, removeRun, runsRootAt, untrackedPast } from '../../core/clone.mjs';
import { INVISIBLE_CHARS } from '../../core/log.mjs';
import { NODEUP_NONE, SANDBOX_EXEC, SHARED_DENIED, USER_TEMP_AREA, deniedPlace, nodeEnv, nodeUp, readDenied, readEnv, regexLiteral, sandboxPath, tempReadRoot } from '../../core/seatbelt.mjs';
import { locateBin } from '../../core/unit.mjs';
import { REPRO_PROFILE } from '../mistral/profile.mjs';

export { AGENT_CONFIG_DIRS } from '../../core/clone.mjs';

/** The name of gemini_test's runs root under the OS temp dir. */
export const TEST_RUNS = 'omelette-gemini-test';

/** The one parent of every gemini_test run: `<OS temp>/omelette-gemini-test`, 0700, the operator's. */
export const testRunsRoot = () => runsRootAt(TEST_RUNS, 'gemini');

/** Workspace config paths dropped from the clone whole: none, for no settings file there granted agy anything (agy 1.5.16). What agy runs from a workspace is AGY_RUNS. */
export const DROP = [];

/**
 * What agy runs unasked, before the prompt, from the top of its git tree: a hook's command, an MCP server's, a plugin's
 * hook (measured on agy 1.6.2, 2026-12-23; not from `.gemini` or `.antigravity`). They leave the copy with the links
 * (prepareClone's `agentFiles`): agy runs under profile A, the network open and its sign-in readable.
 */
export const AGY_RUNS = { dirs: ['.agents', '.agent', '_agents', '_agent'], names: ['hooks.json', 'mcp_config.json', 'plugins'] };

const MB = 1024 * 1024;
/** The largest patch prepareTestRun takes. */
const PATCH_MAX = 16 * MB;

/** The last non-empty line of a child's stderr, or a fallback. */
function lastLine(r, fallback) {
  const lines = (r.stderr ? r.stderr.toString() : '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : (r.error && r.error.message) || fallback;
}

/** `cwd`'s work tree top, which must be `cwd` itself (resolved); otherwise the refusal, naming the top or git's words. */
function workTreeTop(cwd) {
  const r = spawnSync('git', [...CLONE_CONFIG, '-C', cwd, 'rev-parse', '--show-toplevel'], { env: cloneGitEnv(), timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] });
  const top = r.status === 0 ? r.stdout.toString().trim() : lastLine(r, `exit ${r.status}`);
  let real = null;
  try { real = realpathSync(cwd); } catch { /* refused below */ }
  if (r.status !== 0 || top !== real) {
    throw new Error(`gemini: ${cwd} is not the top of its git work tree (${top}) — gemini_test clones the top; pass it as cwd`);
  }
  return top;
}

/** `patch` is an absolute path to a regular file (lstat: a link is not followed) of 1 byte to 16 MB. */
function checkPatch(patch) {
  const refused = () => new Error(`gemini: "patch" must be an absolute path to a regular file (got ${JSON.stringify(patch)})`);
  if (typeof patch !== 'string' || !isAbsolute(patch)) throw refused();
  let st;
  try { st = lstatSync(patch); } catch { throw refused(); }
  if (!st.isFile()) throw refused();
  if (st.size === 0) throw new Error(`gemini: the patch ${patch} is empty`);
  if (st.size > PATCH_MAX) throw new Error(`gemini: the patch ${patch} is larger than 16 MB`);
}

/**
 * gemini_test's run: a HEAD-only clone of the work tree at `cwd` (its top) with
 * the session's `patch` applied and committed, the run's `tmp/`, a scratch
 * `home/` holding only `Library/Keychains` linked to `<home>/Library/Keychains`,
 * and `out/`. After the patch, the links under an agent's config name and the
 * files agy runs unasked (AGY_RUNS) are taken out of the clone. `home` is the operator's resolved home. Each refusal comes before
 * anything is made; one after the run dir exists removes it first. `kept`
 * (`gemini.testKeep`) goes into the run's owner record (core/runs.mjs).
 * @param {{cwd: string, patch: string, home: string, log?: (line: string) => void, kept?: boolean}} o
 * @returns {{runDir: string, clone: string, tmp: string, home: string, out: string, top: string, head: string, ids: Record<string, {dev: number, ino: number}>, links: string[], agentFiles: string[], deps: []}}
 *   `head` is the work tree's short HEAD (the patch commit's parent); `ids` covers clone, tmp and home (assertRun); `links` and `agentFiles` are what was taken out (core's takenOutLine); `deps` is empty until copyDeps
 */
export function prepareTestRun({ cwd, patch, home, log = () => {}, kept = false }) {
  const top = workTreeTop(cwd);
  checkPatch(patch);
  let head = null;
  const setup = ({ clone, env, config, head: at }) => {
    head = at;
    const git = (args) => spawnSync('git', [...config, '-C', clone, ...args], { env, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] });
    const applied = git(['apply', '--index', '--whitespace=nowarn', '--', patch]);
    if (applied.error || applied.status !== 0) throw new Error(`gemini: the patch does not apply to HEAD ${at}: ${lastLine(applied, `exit ${applied.status}`)}`);
    // `--quiet` exits 0 when the index matches HEAD: the patch applied and changed nothing.
    const staged = git(['diff', '--cached', '--quiet', '--no-ext-diff', '--no-textconv']);
    if (staged.status === 0) throw new Error(`gemini: the patch changes nothing at HEAD ${at}`);
    gitRun([...config, '-C', clone,
      '-c', 'user.name=omelette-fleet', '-c', 'user.email=gemini-test@omelette.invalid', '-c', 'commit.gpgsign=false',
      'commit', '-q', '--no-verify', '-m', 'gemini_test: the patch under test'], { env, timeout: 60_000 });
  };
  const run = prepareClone({ cwd: top, log, unit: 'gemini', tool: 'gemini_test', root: testRunsRoot, drop: DROP, agentFiles: AGY_RUNS, dirs: ['tmp', 'home', 'out'], setup, kept });
  try {
    mkdirSync(join(run.home, 'Library'), { mode: 0o700 });
    symlinkSync(join(home, 'Library', 'Keychains'), join(run.home, 'Library', 'Keychains'));
  } catch (e) {
    removeRun(run.runDir, { log, tool: 'gemini_test' });
    throw e;
  }
  return { runDir: run.runDir, clone: run.clone, tmp: run.tmp, home: run.home, out: run.out, top: run.top, head, ids: run.ids, links: run.links, agentFiles: run.agentFiles, deps: [] };
}

/**
 * The run's directory removed, clone and all, by removeRun with no `clear`:
 * for a run in which no model-written program has run (after that, removal
 * happens under a kernel profile). When the one recursive pass fails (a
 * directory a copied dependency holds 0555, which rm cannot empty), `fix` makes
 * what is under the run's `clone`, `tmp` and `home` removable — `/bin/chmod -R
 * u+rwX` on those three paths, no shell, `PATH=/usr/bin:/bin` its only variable, 60 s, errors ignored; `chmod -R`
 * follows no link, so the scratch home's Keychains link is not followed — and
 * the removal is tried once more.
 * What still stands after it is one line to `log`, naming the run.
 * @param {{runDir: string}} run prepareTestRun's result
 * @param {{log?: (line: string) => void}} [o]
 * @returns {boolean} true when the run dir is gone
 */
export function discardRun(run, { log = () => {} } = {}) {
  const fix = () => {
    try {
      execFileSync('/bin/chmod', ['-R', 'u+rwX', join(run.runDir, 'clone'), join(run.runDir, 'tmp'), join(run.runDir, 'home')], { env: { PATH: '/usr/bin:/bin' }, timeout: 60_000, stdio: 'ignore' });
    } catch { /* what chmod could not reach, the second pass reports */ }
  };
  return removeRun(run.runDir, { log, dirs: ['clone', 'tmp', 'home'], fix, tool: 'gemini_test' });
}

/** The bound on each git call of copyFiles: its list is a help to the model, not worth a round's time. */
const FILES_MS = 5_000;

/**
 * The files git tracks in the copy before any round, in git's order, relative to it: `changed`, those the patch commit
 * changed, and `rest`; `touched` is every path that commit changed, a deleted one too. Read off the out-dir `.git`: what
 * prepareClone took out is in neither list, nor is a submodule, which is no file.
 * @param {{clone: string, out: string}} run prepareTestRun's result
 * @returns {{changed: string[], rest: string[], touched: string[]}}
 */
export function copyFiles(run) {
  const git = (...args) => gitRun([...CLONE_CONFIG, '--git-dir', join(run.out, 'git'), ...args], { cwd: run.clone, env: cloneGitEnv(), timeout: FILES_MS })
    .text.split('\0').filter(Boolean);
  const files = git('ls-files', '--stage', '-z').filter((e) => !e.startsWith('160000 ')).map((e) => e.slice(e.indexOf('\t') + 1));
  const touched = git('diff-tree', '-r', '-z', '--name-only', '--no-renames', 'HEAD^', 'HEAD');
  const inPatch = new Set(touched);
  return { changed: files.filter((p) => inPatch.has(p)), rest: files.filter((p) => !inPatch.has(p)), touched };
}

/**
 * The run's diff: what the model wrote in the clone, taken by core's cloneDiff
 * against the out-dir `.git` with the run's scratch index (`<out>/diff.index`),
 * every copied dependency left out by path whatever the clone's `.gitignore`
 * says. The tool takes the run's diff and names only through testDiff and
 * testChangedPaths.
 * @param {{clone: string, out: string, deps: {rel: string}[]}} run prepareTestRun's result, after copyDeps
 * @param {{deadline?: number}} [o] every git call ends by it (core's callBound); one already reached starts none
 * @returns {string}
 */
export function testDiff(run, { deadline } = {}) {
  return cloneDiff(run.clone, join(run.out, 'git'), { keepKey: 'gemini.testKeep', indexFile: join(run.out, 'diff.index'), exclude: run.deps.map((d) => d.rel), deadline });
}

/**
 * The paths the model changed in the clone (core's changedPaths): against the
 * out-dir `.git`, with the run's scratch index, every copied dependency left out
 * by path whatever the clone's `.gitignore` says — testDiff's names. The tool
 * takes the run's diff and names only through testDiff and testChangedPaths.
 * @param {{clone: string, out: string, deps: {rel: string}[]}} run prepareTestRun's result, after copyDeps
 * @param {{deadline?: number}} [o] every git call ends by it (core's callBound); one already reached starts none
 * @returns {string[]}
 */
export function testChangedPaths(run, { deadline } = {}) {
  return changedPaths(run.clone, join(run.out, 'git'), { indexFile: join(run.out, 'diff.index'), exclude: run.deps.map((d) => d.rel), deadline });
}

/** The base names, in lower case, of the files that decide what the diff shows: a case-insensitive volume reads `.GITIGNORE` as `.gitignore`. */
const GUARD_NAMES = ['.gitignore', '.gitattributes'];

/**
 * The ignore and attributes files the model changed in the clone, for the
 * answer's notice: the paths, relative to the clone, sorted and without
 * duplicates, whose base name in lower case is `.gitignore` or
 * `.gitattributes`, among testChangedPaths' names or untracked in the clone
 * whatever any ignore rule says (core's untrackedPast, with the run's scratch
 * index and its copied dependencies left out). Why the second set: a
 * `.gitignore` the model writes can ignore itself, and then it is in no changed
 * name, nor is anything it hides. An untracked one is left out when a directory
 * above it in the clone is itself ignored (core's ignoreRules: the directory's
 * own rule, so `x/.gitignore` holding `*` does not count for `x`) by a rule
 * whose source is an ignore file inside the clone, tracked at HEAD (a file
 * outside the dependency copies that untrackedPast does not list) and not
 * among testChangedPaths' names — `.pytest_cache/.gitignore`
 * under a committed `.pytest_cache/` rule hides nothing; testIgnored names its
 * directory.
 * @param {{clone: string, out: string, deps: {rel: string}[]}} run prepareTestRun's result, after copyDeps
 * @param {{deadline?: number}} [o] every git call ends by it (core's callBound); one already reached starts none
 * @returns {string[]}
 */
export function testGuards(run, { deadline } = {}) {
  const gitDir = join(run.out, 'git');
  const indexFile = join(run.out, 'diff.index');
  const isGuard = (p) => GUARD_NAMES.includes(p.split('/').pop().toLowerCase());
  const exclude = run.deps.map((d) => d.rel);
  const others = untrackedPast(run.clone, gitDir, { indexFile, exclude, deadline });
  const untracked = others.filter(isGuard);
  const changed = testChangedPaths(run, { deadline });
  // An untracked guard under a directory a rule of HEAD's ignores whole hides nothing the diff would show.
  const ancestors = (p) => { const a = []; for (let d = posix.dirname(p); d !== '.'; d = posix.dirname(d)) a.push(d); return a; };
  const dirs = [...new Set(untracked.flatMap(ancestors))];
  const rules = ignoreRules(run.clone, gitDir, { indexFile, paths: dirs, deadline });
  // Tracked at HEAD: a file of the clone outside every dependency copy that is not untracked (the scratch index is HEAD's).
  const untrackedAll = new Set(others);
  const tracked = (s) => !isAbsolute(s) && posix.normalize(s) === s && s !== '..' && !s.startsWith('../')
    && !exclude.some((e) => s === e || s.startsWith(`${e}/`)) && !untrackedAll.has(s) && !changed.includes(s)
    && !!lstatOrNull(join(run.clone, s))?.isFile();
  const hiding = new Set(dirs.filter((d) => rules.has(d) && tracked(rules.get(d).source)));
  const kept = untracked.filter((p) => !ancestors(p).some((d) => hiding.has(d)));
  return [...new Set([...changed.filter(isGuard), ...kept])].sort();
}

/**
 * What the run left in the clone that git's ignore rules ignore, so in no diff
 * line and no changed name (core's ignoredPast, with the run's scratch index
 * and its copied dependencies left out): a file the project's own `.gitignore`
 * ignores (`test/node_modules/<dep>`, `.env`) can decide a round's exit code.
 * Relative to the clone, a directory ignored whole as one entry ending in `/`.
 * @param {{clone: string, out: string, deps: {rel: string}[]}} run prepareTestRun's result, after copyDeps
 * @param {{deadline?: number}} [o] every git call ends by it (core's callBound); one already reached starts none
 * @returns {string[]}
 */
export function testIgnored(run, { deadline } = {}) {
  return ignoredPast(run.clone, join(run.out, 'git'), { indexFile: join(run.out, 'diff.index'), exclude: run.deps.map((d) => d.rel), deadline });
}

/** The most a venv console script may weigh for relocateVenv to rewrite it. */
const SCRIPT_MAX = 64 * 1024;

/**
 * git with no system config but the operator's global one, so his `core.excludesFile` counts in «ignored»: HOME and
 * XDG_CONFIG_HOME, where git finds that config, are on the allowlist. Like the unit's other git it starts from
 * core/clone.mjs's gitBaseEnv: the allowlist with PATH's absolute entries, no GIT_* name of the server's environment
 * and no billing key — and has no transport (NO_TRANSPORT).
 */
const excludesEnv = () => ({ ...gitBaseEnv(), GIT_CONFIG_NOSYSTEM: '1', ...NO_TRANSPORT });

/** `p`'s lstat, or null when nothing stands there. */
function lstatOrNull(p) {
  try { return lstatSync(p); } catch { return null; }
}

/** The most entries walkCopy reads in one walk: a dependency tree holds several hundred thousand. */
export const WALK_MAX = 1_000_000;

/**
 * A depth-first walk of the directory `root`, no link followed (readdir's own
 * types; a link is an entry, never entered): the first entry, relative to
 * `root`, for which `match(name, path, dirent)` is true, as `{ hit }`; or `{
 * tooMany: true }` once more than `max` entries were read; or `{ unreadable }`,
 * the directory it could not list; `{}` when none matched. One synchronous
 * pass, no child process; it changes nothing it walks.
 * @returns {{hit?: string, tooMany?: true, unreadable?: string}}
 */
export function walkCopy(root, match, { max = WALK_MAX } = {}) {
  const stack = [''];
  let seen = 0;
  while (stack.length) {
    const rel = stack.pop();
    let entries;
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { return { unreadable: rel || '.' }; }
    for (const d of entries) {
      if (++seen > max) return { tooMany: true };
      const path = rel ? `${rel}/${d.name}` : d.name;
      if (match(d.name, path, d)) return { hit: path };
      if (d.isDirectory()) stack.push(path);
    }
  }
  return {};
}

/**
 * The call's `deps` entries checked against the work tree's top, before any run
 * dir exists; each refusal opens `gemini: deps entry <the entry, JSON>`. An
 * entry must be a relative path inside the work tree (a string, not empty, not
 * absolute, not `.`, no `..` component, no control character); no glob
 * character (`*`, `?`, `[`, `]`, `\`): it is named literally; no component
 * named `.git` or `.omelette` and no such direct child (lstat); a directory
 * (lstat: a link is not followed) whose real path is the top's real path joined
 * with it — one reached through a linked parent is refused, as `is reached
 * through a link` when the link stays in the tree and `resolves outside the
 * work tree` when it leaves it; no entry of either name at any depth in it (walkCopy, no link
 * followed, a link of that name included; at most `walkMax` entries, past which,
 * or at a directory it cannot read, it is refused); holding no file git
 * tracks; ignored by git whole (`check-ignore` of
 * `<entry>/`, the operator's global excludes counted); overlapping no other
 * entry; at or under no directory of AGENT_CONFIG_DIRS (by device and inode);
 * on the volume of `root`, the runs root (`devOf`), so `cp -c` clones
 * instead of copying.
 * @param {{top: string, deps: unknown[], root: string, devOf?: (p: string) => number}} o
 * @returns {string[]} the entries normalised, no trailing `/`, in the order given
 */
export function checkDeps({ top, deps, root, devOf = (p) => statSync(p).dev, walkMax = WALK_MAX }) {
  const realTop = realpathSync(top);
  const accepted = [];
  for (const entry of deps) {
    const refused = (tail) => new Error(`gemini: deps entry ${JSON.stringify(entry)} ${tail}`);
    if (typeof entry !== 'string' || entry === '' || isAbsolute(entry) || /[\u0000-\u001f\u007f]/.test(entry) || entry.split('/').includes('..')) {
      throw refused('must be a relative path inside the work tree');
    }
    const rel = posix.normalize(entry).replace(/\/+$/, '');
    if (rel === '.' || rel === '') throw refused('must be a relative path inside the work tree');
    // The entry becomes an exclude line: a glob in it would hide more than the copy (`te*` hides `test/`).
    if (/[*?[\]\\]/.test(rel)) throw refused('holds a glob character (* ? [ ] \\) — name the directory literally');
    const abs = join(realTop, rel);
    // Compared without case: on a case-insensitive volume `.GIT` is the work tree's `.git`.
    const reserved = (name) => ['.git', '.omelette'].includes(name.toLowerCase());
    if (rel.split('/').some(reserved) || lstatOrNull(join(abs, '.git')) || lstatOrNull(join(abs, '.omelette'))) {
      throw refused('is or holds .git or .omelette');
    }
    // The copy comes after prepareClone took the links and agy's own files out of these: by dev and inode, as there.
    const [first] = rel.split('/');
    const at = lstatOrNull(join(realTop, first));
    if (at && AGENT_CONFIG_DIRS.some((name) => { const own = lstatOrNull(join(realTop, name)); return own && own.dev === at.dev && own.ino === at.ino; })) {
      throw refused(`is or lies under an agent's config directory (${AGENT_CONFIG_DIRS.join(', ')}) — an agent run there would take it for its own setup`);
    }
    const st = lstatOrNull(abs);
    if (!st || !st.isDirectory()) throw refused('is not a directory (a symlink is not followed)');
    const real = realpathSync(abs);
    // A parent directory that is a link: one that stays in the tree is named as a link, one that leaves it as outside.
    if (real !== abs) throw refused(within(real, realTop) ? 'is reached through a link — name the directory itself' : 'resolves outside the work tree');
    const found = walkCopy(abs, (name) => reserved(name), { max: walkMax });
    if (found.tooMany) throw refused(`holds more than ${walkMax} entries — gemini_test walks at most that many looking for .git or .omelette`);
    if (found.unreadable !== undefined) throw refused(`cannot be walked: ${JSON.stringify(posix.join(rel, found.unreadable))} is not readable`);
    if (found.hit !== undefined) throw refused(`holds .git or .omelette at ${JSON.stringify(posix.join(rel, found.hit))}`);
    if (gitRun([...CLONE_CONFIG, '-C', realTop, 'ls-files', '-z', '--', rel], { env: cloneGitEnv() }).text !== '') {
      throw refused('holds tracked files — only a directory git ignores whole is copied');
    }
    const ignored = spawnSync('git', [...CLONE_CONFIG, '-C', realTop, 'check-ignore', '-q', '--', `${rel}/`], { env: excludesEnv(), timeout: 60_000, stdio: 'ignore' });
    if (ignored.status !== 0) throw refused('is not ignored by git — only a directory git ignores whole is copied');
    const other = accepted.find((a) => a === rel || rel.startsWith(`${a}/`) || a.startsWith(`${rel}/`));
    if (other !== undefined) throw new Error(`gemini: deps entries ${JSON.stringify(other)} and ${JSON.stringify(rel)} overlap`);
    if (devOf(abs) !== devOf(root)) {
      throw refused(`is on another volume than ${root} — a copy-on-write clone (cp -c) is not possible; gemini_test copies dependencies within one volume only`);
    }
    accepted.push(rel);
  }
  return accepted;
}

/**
 * Each of checkDeps' entries copied from the work tree into the run's clone at
 * the same place. The clone is HEAD plus the patch, so the patch decides what
 * stands there: each directory from the clone down to the copy's parent must be
 * absent (then made, one level at a time, 0755) or, by lstat, a real directory,
 * and the copy's own path absent by lstat — a link, a file or a directory there
 * is refused, never written through or into. Then `/bin/cp -Rc` (`PATH=/usr/bin:/bin` its only variable; APFS clones,
 * links copied as links; no shell, 120 s), `/<entry>/` appended to the out-dir
 * `.git`'s `info/exclude` (the ordinary case's fast path; testDiff leaves the
 * copy out whatever the clone's ignore files say), and a venv's console scripts
 * relocated (relocateVenv) when `<copy>/pyvenv.cfg` exists. Sets `run.deps` to
 * `[{ rel, copy, chain }]`, `chain` the lstat `{ path, dev, ino }` of each
 * directory from the clone down to the copy (the clone itself not included, the
 * copy last). Any failure — a refusal, a failed or timed-out `cp`, a failed
 * relocation — removes the run (discardRun) and rethrows.
 * @param {{runDir: string, clone: string, top: string, out: string}} run prepareTestRun's result
 * @param {string[]} deps checkDeps' result
 */
export function copyDeps(run, deps, { log = () => {} } = {}) {
  // Once per run: a second call would drop the first one's entries from run.deps, which the diff and the profile read.
  if (run.deps && run.deps.length) throw new Error('gemini: copyDeps already ran for this run');
  run.deps = [];
  try {
    for (const rel of deps) {
      const q = JSON.stringify(rel);
      const src = join(run.top, rel);
      const copy = join(run.clone, rel);
      const parts = rel.split('/');
      for (let i = 1; i < parts.length; i++) {
        const at = parts.slice(0, i).join('/');
        const st = lstatOrNull(join(run.clone, at));
        if (!st) mkdirSync(join(run.clone, at), { mode: 0o755 });
        else if (!st.isDirectory()) throw new Error(`gemini: deps entry ${q} cannot be copied: ${JSON.stringify(at)} is not a directory in the patched tree (HEAD plus the patch)`);
      }
      if (lstatOrNull(copy)) throw new Error(`gemini: deps entry ${q} cannot be copied: it already exists in the patched tree (HEAD plus the patch) — a dependency directory is one git ignores whole`);
      const t0 = Date.now();
      try {
        execFileSync('/bin/cp', ['-Rc', src, copy], { env: { PATH: '/usr/bin:/bin' }, timeout: 120_000, stdio: ['ignore', 'ignore', 'pipe'] });
      } catch (e) {
        if (e && e.code === 'ETIMEDOUT') throw new Error(`gemini: copying deps entry ${q} did not finish in 120 s`);
        throw new Error(`gemini: copying deps entry ${q} failed: ${lastLine(e, e.message)}`);
      }
      const info = join(run.out, 'git', 'info');
      mkdirSync(info, { recursive: true });
      // A leading blank line: whatever the file ended with, the pattern stands on its own line.
      appendFileSync(join(info, 'exclude'), `\n/${rel}/\n`);
      const venv = existsSync(join(copy, 'pyvenv.cfg'));
      const relocated = venv ? relocateVenv(copy, src) : 0;
      const chain = parts.map((_, i) => {
        const path = join(run.clone, ...parts.slice(0, i + 1));
        const st = lstatSync(path);
        return { path, dev: st.dev, ino: st.ino };
      });
      run.deps.push({ rel, copy, chain });
      const venvNote = relocated ? `, ${relocated} venv script(s) relocated` : venv ? ', a venv with no script relocated — its scripts may name another spelling of its path' : '';
      log(`gemini_test: deps entry ${q} copied (cp -c) in ${((Date.now() - t0) / 1000).toFixed(1)} s${venvNote}`);
    }
  } catch (e) {
    discardRun(run, { log });
    throw e;
  }
}

/** pip's bound on a plain `#!` line on macOS (distlib's max_shebang_length), its newline counted. */
const SHEBANG_MAX = 512;
/** distlib's /bin/sh form: its opening up to the interpreter, the arguments it passes on, its third line. */
const SH_OPEN = "#!/bin/sh\n'''exec' ";
const SH_ARGS = ' "$0" "$@"';
const SH_CLOSE = "\n' '''";
/**
 * What a plain `#!` line cannot carry in its interpreter's path: the kernel ends it at a newline, splits it at a blank
 * and, on macOS, ends it at a `#` too (run 2026-12-05: ENOENT for the path cut there). ASCII only — the text is latin1.
 */
const BLANK = /[ \t\n\r\v\f#]/;
/**
 * Each character special to sh inside double quotes, or to Python inside the ''' string that lines 2–3 also are:
 * `\` and `"` backslash-escaped (both valid Python escapes); `$` and the backtick closed out of the double quotes into
 * single ones (`\$` is an invalid Python escape: a SyntaxWarning, an error under -W error); `'` closed out and
 * backslash-escaped, so no run of three can end Python's string.
 */
const SH_ESCAPES = { '\\': '\\\\', '"': '\\"', $: `"'$'"`, '`': `"'\`'"`, "'": `"\\'"` };
const SH_SPECIAL = /[\\"$`']/g;
/** `s` as one double-quoted word sh leaves inert and Python reads under -W error. */
const scriptWord = (s) => `"${s.replace(SH_SPECIAL, (c) => SH_ESCAPES[c])}"`;

/**
 * The interpreter a venv script runs, when the script is in one of pip's two
 * forms and names an interpreter under `srcBin` (`<src>/bin/`, latin1): `{ name,
 * args, words, rest }` — the interpreter's name under bin, whatever follows it on
 * its line (interpreter arguments), `words` true when those came from a plain
 * `#!` line (macOS's kernel splits them at blanks and evaluates nothing), and the
 * file from the end of the form's last line on, its newline included. Else null.
 * The plain form is `#!<src>/bin/…`.
 * The /bin/sh form is distlib's: `#!/bin/sh`, then `'''exec' <exe><args> "$0"
 * "$@"` with `<exe>` double-quoted when it holds a space (nothing escaped), then
 * `' '''` alone on its line.
 */
function venvScript(t, srcBin) {
  const split = (s) => {
    const cut = s.search(/[ \t]/);
    return cut < 0 ? { name: s, args: '' } : { name: s.slice(0, cut), args: s.slice(cut) };
  };
  if (t.startsWith(`#!${srcBin}`)) {
    const eol = t.indexOf('\n');
    const line = eol < 0 ? t : t.slice(0, eol);
    return { ...split(line.slice(2 + srcBin.length)), words: true, rest: eol < 0 ? '' : t.slice(eol) };
  }
  if (!t.startsWith(SH_OPEN)) return null;
  const eol = t.indexOf('\n', SH_OPEN.length);
  if (eol < 0) return null;
  const line = t.slice(SH_OPEN.length, eol);
  if (!line.endsWith(SH_ARGS)) return null;
  const word = line.slice(0, -SH_ARGS.length);
  let found;
  if (word.startsWith(`"${srcBin}`)) {
    const close = word.indexOf('"', 1 + srcBin.length);
    if (close < 0) return null;
    found = { name: word.slice(1 + srcBin.length, close), args: word.slice(close + 1) };
  } else if (word.startsWith(srcBin)) {
    found = split(word.slice(srcBin.length));
  } else {
    return null;
  }
  const end = eol + SH_CLOSE.length;
  if (t.slice(eol, end) !== SH_CLOSE || (end < t.length && t[end] !== '\n')) return null;
  return found.name ? { ...found, rest: t.slice(end) } : null;
}

/**
 * The script written back for the copy (`copyBin`, `<copy>/bin/`, latin1): the
 * plain `#!<copy>/bin/<name><args>` line when that path holds no blank and no
 * `#` (BLANK) and the line, its newline counted, fits SHEBANG_MAX bytes, its
 * arguments as read; else the /bin/sh form with the path as scriptWord writes it,
 * and the arguments of a plain line (`words`) split at blanks into words, each as
 * scriptWord writes it, so what the kernel passed as data stays data — a /bin/sh
 * source's arguments, shell text already, kept as they were. `args`, `words` and
 * `rest` as venvScript read them.
 */
function venvShebang(copyBin, { name, args, words, rest }) {
  const exe = `${copyBin}${name}`;
  const plain = `#!${exe}${args}`;
  if (!BLANK.test(exe) && plain.length + 1 <= SHEBANG_MAX) return `${plain}${rest}`;
  const shArgs = words ? args.split(/[ \t]+/).filter(Boolean).map((word) => ` ${scriptWord(word)}`).join('') : args;
  return `${SH_OPEN}${scriptWord(exe)}${shArgs}${SH_ARGS}${SH_CLOSE}${rest}`;
}

/**
 * A copied venv's console scripts made to run the copy's interpreter: each
 * regular file directly under `<copy>/bin` (lstat: a link is left as it is), at
 * most 64 KB, in one of the two forms pip writes (venvScript) — the plain
 * `#!<src>/bin/<name>` line, or the /bin/sh form whose second line execs
 * `<src>/bin/<name>`, quoted or not — is written back in the form the COPY's
 * path needs (venvShebang): the plain line when `<copy>/bin/<name>` holds no
 * blank, no `#` and the line fits 512 bytes, else the /bin/sh form with the path
 * double-quoted and escaped. `<name>` and the rest of the file are kept byte for
 * byte (read as latin1: one character a byte, so lengths are bytes and nothing is
 * re-encoded), the mode too; the interpreter arguments are kept so in the plain
 * form, and in the /bin/sh form the words of a plain line are each written as
 * scriptWord writes them, a /bin/sh source's arguments kept as they were. A
 * script in neither form, and a `bin` that is not a directory (a link included),
 * are left alone. Untouched, `.venv/bin/pytest` would name the work tree's
 * interpreter, which profile B denies.
 * @returns {number} how many scripts were rewritten, both forms counted
 */
export function relocateVenv(copy, src) {
  const bin = join(copy, 'bin');
  const st = lstatOrNull(bin);
  if (!st || !st.isDirectory()) return 0;
  const srcBin = Buffer.from(`${src}/bin/`).toString('latin1');
  const copyBin = Buffer.from(`${copy}/bin/`).toString('latin1');
  let count = 0;
  for (const name of readdirSync(bin)) {
    const p = join(bin, name);
    const f = lstatSync(p);
    if (!f.isFile() || f.size > SCRIPT_MAX) continue;
    const script = venvScript(readFileSync(p).toString('latin1'), srcBin);
    if (!script) continue;
    const mode = f.mode & 0o7777;
    if (!(mode & 0o200)) chmodSync(p, mode | 0o200);
    writeFileSync(p, Buffer.from(venvShebang(copyBin, script), 'latin1'));
    chmodSync(p, mode);
    count++;
  }
  return count;
}

/**
 * sandbox-exec's arguments for profile B over this run: a `-D` for every param
 * repro.sb reads, then `-p` and the profile's text as the server read it when
 * its modules loaded (REPRO_PROFILE, units/mistral/profile.mjs) — no file is
 * named, so an update on disk cannot change the profile under a running
 * server, and the parameters below and the text that reads them are of one
 * age. Every path is resolved (Seatbelt matches real paths; a spelling through
 * a link would deny nothing): CLONE, TMP, OUT and RUN from the run (a clone or
 * tmp already gone by the path it had: a removal still runs over the other), RUNS the
 * run dir's parent, HOME the operator's, FLEET the fleet home, SRC the work
 * tree's top, TMPROOT the OS temp root as a regex literal; NODE and NODEUP are
 * `reach`'s regexes (`{ node, up }`); TMPREAD and RUNUP are core's readEnv for
 * this run: the part of the temp root repro.sb denies reading, and the
 * directories stat-able down to the run and down to the lib/node_modules of
 * the prefix of the node this server runs on (readEnv's default) — the node of
 * toolchainReach's default `base`; a `reach` built on another base does not
 * move this chain.
 * @param {{clone: string, tmp: string, out: string, runDir: string, top: string}} run
 * @param {{home: string, fleet: string, reach: {node: string, up: string}}} o
 * @returns {string[]}
 */
export function profileBArgs(run, { home, fleet, reach }) {
  const tmproot = realpathSync(tmpdir());
  const runDir = realpathSync(run.runDir);
  const read = readEnv({ tmproot, run: runDir });
  const real = (dir) => (lstatOrNull(dir) ? realpathSync(dir) : join(realpathSync(dirname(dir)), basename(dir)));
  const params = [
    ['CLONE', real(run.clone)],
    ['TMP', real(run.tmp)],
    ['HOME', realpathSync(home)],
    ['FLEET', realpathSync(fleet)],
    ['OUT', realpathSync(run.out)],
    ['RUNS', realpathSync(dirname(run.runDir))],
    ['RUN', runDir],
    ['TMPROOT', regexLiteral(tmproot)],
    ['SRC', realpathSync(run.top)],
    ['NODE', reach.node],
    ['NODEUP', reach.up],
    ['TMPREAD', read.OMELETTE_REPRO_TMPREAD],
    ['RUNUP', read.OMELETTE_REPRO_RUNUP],
  ];
  return [...params.flatMap(([k, v]) => ['-D', `${k}=${v}`]), '-p', REPRO_PROFILE];
}

/**
 * An inherited PATH without its entries under a place the test profile denies
 * reading (core's deniedPlace: the temp read root, `/private/tmp`,
 * `/private/var/tmp`, `/Volumes`, `/Users/Shared`, any per-user temp area), by spelling or by real path
 * — under repro.sb a same-named file there shadows the one after it and fails
 * `Operation not permitted`, and a spelling through a link there ends node's
 * search with EPERM (spec C). The lookup of a bare program name uses it, so the
 * program the test command runs is one the profile reads. An entry that is not
 * absolute, or does not resolve, is kept as given: locateBin reads absolute
 * entries only. An entry whose real path is under the real `home` is kept
 * whatever place the home lies under — the reach re-allows what the program
 * needs there — when its spelling is in the home (given or resolved) or in no
 * denied place; one that resolves out of the home is the rule's like any other.
 * @returns {string}
 */
export function pathWithoutDenied(inherited, { tmproot = realpathSync(tmpdir()), home = null } = {}) {
  const under = (p) => deniedPlace(p, tmproot) !== null;
  // An entry in the home is the reach's business (nvm's npm), also where the home itself lies under a denied place.
  let realHome = home;
  try { if (home !== null) realHome = realpathSync(home); } catch { /* the spelling alone */ }
  const spelledInHome = (p) => home !== null && (within(p, home) || within(p, realHome));
  return String(inherited ?? '').split(':').filter((entry) => {
    if (!entry || !isAbsolute(entry)) return true;
    let real;
    let own; // its own name in its real directory: `/tmp/<link>` is `/private/tmp/<link>`, wherever that link leads
    try { [real, own] = [realpathSync(entry), join(realpathSync(dirname(entry)), basename(entry))]; } catch { return !under(entry); }
    const spelledUnder = under(entry) || (under(own) && !spelledInHome(own));
    if (home !== null && within(real, realHome) && (spelledInHome(entry) || !spelledUnder)) return true;
    return !spelledUnder && !under(real);
  }).join(':');
}

/**
 * The test command's PATH (the session's ruling on T7's probe, 2026-11-25),
 * by core's sandboxPath: the program's own directory; each of `extra` as given
 * — programDirs' resolved directories the program needs (node's `bin` for
 * nvm's npm), taken even under the home: the reach re-allows them; the entries
 * of `inherited` that lie neither under the home nor in a place the test
 * profile denies reading, `denied` (the work tree, the fleet home) among them;
 * then `/usr/bin` and `/bin`. Nothing else under the home is searched.
 * @param {{program: string, home: string, inherited?: string, extra?: string[], tmproot?: string, denied?: string[]}} o `program` the absolute path the runner executes
 * @returns {string}
 */
export function testPath({ program, home, inherited, extra = [], tmproot, denied }) {
  return sandboxPath({ dirs: [dirname(program), ...extra], home, inherited, tmproot, denied });
}

const INVISIBLE_ALL = new RegExp(INVISIBLE_CHARS.source, 'gu');
/** An OSC sequence (a title, a hyperlink), ended by BEL or ST. */
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
/** A CSI sequence (colour, cursor). */
const CSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;

/**
 * A command's output made safe to show: CRLF and lone CR become LF (a CR-only
 * line cannot overwrite what was printed before it), ANSI OSC and CSI sequences
 * removed, then every INVISIBLE_CHARS character but LF and TAB (control
 * characters, a stray ESC, bidi and zero-width characters).
 */
export function safeOutput(s) {
  return String(s)
    .replace(/\r\n?/g, '\n')
    .replace(OSC, '')
    .replace(CSI, '')
    .replace(INVISIBLE_ALL, (c) => (c === '\n' || c === '\t' ? c : ''));
}

/**
 * The last `bytes` bytes of the file at `path`, a UTF-8 character cut at the
 * start dropped, through safeOutput.
 */
export function readTail(path, bytes = 16384) {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) {
      const r = readSync(fd, buf, got, len - got, size - len + got);
      if (r === 0) break;
      got += r;
    }
    let start = 0;
    // Continuation bytes (10xxxxxx) at the cut belong to a character whose lead was cut off.
    if (size > len) while (start < got && (buf[start] & 0xc0) === 0x80) start++;
    return safeOutput(buf.subarray(start, got).toString('utf8'));
  } finally { closeSync(fd); }
}

/**
 * The XDG directories the allowlist lets through, taken out of the test command's environment (a spawn leaves out a
 * name whose value is undefined): they name the operator's, which profile B denies, and a runner that follows them
 * fails there. Without them it uses HOME, the run's tmp.
 */
const NO_XDG = { XDG_CONFIG_HOME: undefined, XDG_DATA_HOME: undefined, XDG_CACHE_HOME: undefined };

/**
 * One run of the test command under profile B: `args` (its first word the
 * absolute program) in the clone, through the unit's ctx.spawn — the env
 * allowlist, the billing scrub, the cancel signal and the live-group kill hold —
 * with `sandbox-exec` put in front (wrap), HOME and TMPDIR the run's tmp, no XDG
 * directory of the server's (NO_XDG), PATH testPath's with `pathDirs`
 * (programDirs' result) right after the program's
 * own directory, the process group killed when the command exits, `timeoutMs`
 * its hard kill. Refused before anything is opened or spawned, in this order:
 * a `timeoutMs` that is not a finite number above 0 (undefined would fall back
 * to the unit's own time limit; 0, a negative or NaN start no timer); a `round`
 * that is not a positive integer, or whose `<out>/round-<round>.log` already
 * exists (lstat: a round number runs once per run); a copied dependency
 * replaced (assertDeps, called here so no caller can forget it); a test command
 * other than the run's first (the pin, below); profile B's
 * arguments that cannot be built (profileBArgs resolves the home and the fleet
 * home) — so a refusal leaves no file in tmp/ and `run.sandboxed` as it was. A
 * profile that does not load is not among them: profileBArgs hands the text
 * read at the server's start (REPRO_PROFILE), and sandbox-exec refuses it at
 * the spawn (exit 65; the command does not run).
 * THE PIN — the first call of a run records `run.pin`, frozen: `args`,
 * `pathDirs`, `reach.node`, `reach.up`, and for a program in the copy
 * (`args[0]` spelled under `run.clone`, or resolving into the run dir — another
 * spelling of the clone's path) its real path and its bytes' SHA-256 (null for
 * a program that is neither). The pin is recorded only once the call is past
 * every refusal above, profile B's arguments included, and its live log is
 * open: a first call refused for any reason, or whose log cannot be opened,
 * leaves `run.pin` unset. Every later call must bring the same values
 * (same length, same strings, same order) and a program in the clone must
 * still resolve to that path with those bytes, or it is refused. Why: from the
 * second round on a dependency copy is the test command's to write — profile B
 * lets it write anywhere in the clone — so the program file, its `#!` line and
 * the links around it are model-written; were they resolved again, a rewritten
 * shebang would widen what the kernel allows. The program, PATH and reach are
 * computed once, before any model-written code runs, and nothing derived from
 * the copy afterwards may change them.
 * Both streams go, in the order written, to
 * `<tmp>/round-<round>-<12 random hex>.log` (created `wx+`, 0600, never
 * following a link; a name the model cannot plant ahead of the run, though it
 * writes in tmp/): node aborts at start when its
 * stdout is a file the profile denies reading, and repro.sb denies OUT. After
 * the run the unit copies that file's last 1 MB, through its own descriptor (a
 * path the command replaced is never followed), to `<out>/round-<round>.log`
 * (`wx`, 0600), which is `log`; `tail` is that copy's last 16 KB through safeOutput.
 * The descriptor closed, the live path is removed (removeLive), also after a
 * spawn that throws: the unit's own file of a round's output does not stay in tmp/
 * (what the command itself copied or hard-linked there is the command's).
 * Sets `run.sandboxed` before the spawn: from then on a model-written program
 * has run in the clone. `ms` is the unit's own wall time of the run.
 * @returns {Promise<{code: number|null, signal: string|null, killed: boolean, cancelled: boolean, ms: number, tail: string, log: string}>}
 */
export async function runTestCommand(ctx, run, { args, round, timeoutMs, reach, home, fleet, pathDirs = [] }) {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`gemini: runTestCommand needs a positive timeoutMs (got ${String(timeoutMs)})`);
  }
  // Past 2^31 - 1 ms node's timer clamps to 1 ms and the command would be killed at once.
  if (timeoutMs > 2147483647) throw new Error(`gemini: runTestCommand needs a positive timeoutMs of at most 2147483647 (got ${String(timeoutMs)})`);
  if (!Number.isInteger(round) || round < 1) throw new Error(`gemini: runTestCommand needs a positive whole round number (got ${typeof round === 'string' ? JSON.stringify(round) : String(round)})`);
  const log = join(run.out, `round-${round}.log`);
  if (lstatOrNull(log)) throw new Error(`gemini: round ${round} already ran in this run`);
  assertDeps(run);
  const pin = pinTestCommand(run, { args, pathDirs, reach });
  const sandboxArgs = profileBArgs(run, { home, fleet, reach });
  const live = join(run.tmp, `round-${round}-${randomBytes(6).toString('hex')}.log`);
  const outFd = openSync(live, 'wx+', 0o600);
  // The first call's pin is the run's only once the call is past every refusal and its live log is open.
  if (pin) run.pin = pin;
  let r;
  let ms;
  try {
    run.sandboxed = true;
    const t0 = Date.now();
    r = await ctx.spawn({
      args,
      cwd: run.clone,
      extraEnv: { ...NO_XDG, HOME: run.tmp, TMPDIR: run.tmp, PATH: testPath({ program: args[0], home, extra: pathDirs, denied: [run.top, fleet] }) },
      hardKillMs: timeoutMs,
      killGroupOnExit: true,
      outFd,
      wrap: (_exe, a) => ({ bin: SANDBOX_EXEC, args: [...sandboxArgs, ...a] }),
    });
    ms = Date.now() - t0;
    copyFd(outFd, log);
  } finally {
    closeSync(outFd);
    removeLive(live);
  }
  return { code: r.code, signal: r.signal, killed: r.killed, cancelled: r.cancelled, ms, tail: readTail(log), log };
}

/** The most a pinned program may weigh; past it the first test run is refused rather than hashed before every round. */
const PROGRAM_MAX = 1024 * 1024 * 1024;

/**
 * The size and hex SHA-256 of the regular file at `path`, read through one
 * descriptor opened without blocking and without following a link at the last
 * component. After the first test run a program in a dependency copy is the
 * test command's to replace, and this runs unsandboxed in the server: a FIFO,
 * a device or a directory put there is refused by fstat instead of being read
 * (a FIFO with no writer would never open), and with `size` the file must weigh
 * exactly that — only that many bytes are read, in chunks.
 */
function fileDigest(path, size = null) {
  const fd = openSync(path, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK | fsConstants.O_NOFOLLOW);
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`gemini: the test program ${path} is not a regular file`);
    if (size !== null && st.size !== size) throw new Error('another size');
    if (st.size > PROGRAM_MAX) throw new Error(`gemini: the test program ${path} is larger than 1 GB`);
    const hash = createHash('sha256');
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let left = st.size;
    while (left > 0) {
      const n = readSync(fd, buf, 0, Math.min(buf.length, left), null);
      if (n <= 0) break;
      hash.update(buf.subarray(0, n));
      left -= n;
    }
    if (left !== 0) throw new Error('short read');
    return { size: st.size, sha256: hash.digest('hex') };
  } finally { closeSync(fd); }
}

/** Two lists of strings hold the same strings in the same order. */
const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * runTestCommand's pin. On a run's first call it returns the pin for the
 * caller to record as `run.pin` once the call is past every refusal — the
 * command's `args`, `pathDirs`, `reach.node`, `reach.up` and `program`, frozen;
 * `program` is `{ real, size, sha256 }` of `args[0]` (its real path, its size,
 * its bytes' hex SHA-256 — a regular file of at most 1 GB) when `args[0]` is spelled under `run.clone` (one that does not
 * resolve is refused) or resolves into the run dir (resolved), null for a
 * program that is neither. On a later call it returns null, and the call must
 * bring the same values, and a program in the copy must still resolve to
 * `real` with the same bytes; otherwise it is refused (a file that is gone or
 * unreadable included).
 * @returns {object|null} the first call's pin, unrecorded; null on a later call
 */
function pinTestCommand(run, { args, pathDirs, reach }) {
  if (!run.pin) {
    const spelled = typeof args[0] === 'string' && args[0].startsWith(`${run.clone}/`);
    let real = null;
    try { real = realpathSync(args[0]); } catch (e) { if (spelled) throw e; }
    let program = null;
    if (spelled || (real !== null && within(real, realpathSync(run.runDir)))) program = Object.freeze({ real, ...fileDigest(real) });
    return Object.freeze({ args: Object.freeze([...args]), pathDirs: Object.freeze([...pathDirs]), node: reach.node, up: reach.up, program });
  }
  const pin = run.pin;
  if (!sameList(args, pin.args) || !sameList(pathDirs, pin.pathDirs) || reach.node !== pin.node || reach.up !== pin.up) {
    throw new Error('gemini: the test command, its PATH directories and its reach are fixed at a run\'s first test run');
  }
  if (pin.program === null) return null;
  let same = false;
  try {
    const real = realpathSync(args[0]);
    same = real === pin.program.real && fileDigest(real, pin.program.size).sha256 === pin.program.sha256;
  } catch { /* gone or unreadable: refused below */ }
  if (!same) throw new Error('gemini: the test program in the copy changed since the run\'s first test run — the test command is not run');
  return null;
}

/**
 * The live log's path removed from tmp/, errors ignored: the command may have
 * replaced it with a link or a directory, and rmSync never follows a link.
 */
function removeLive(live) {
  try { rmSync(live, { recursive: true, force: true }); } catch { /* left for the run's cleanup */ }
}

/** The most of a round's output the unit keeps in `out/`: the command can grow its live log by path (a sparse truncate) to any size. */
const LOG_KEEP = 1024 * 1024;

/**
 * The last LOG_KEEP bytes of the file open at `fd`, as large as it was when the copy began, written to a new file
 * at `to` (`wx`, 0600), after one line naming what was cut when anything was.
 */
function copyFd(fd, to) {
  const size = fstatSync(fd).size;
  const from = Math.max(0, size - LOG_KEEP);
  const outFd = openSync(to, 'wx', 0o600);
  try {
    if (from > 0) writeSync(outFd, `[omelette-fleet: the first ${from} bytes of this output cut; the last ${LOG_KEEP} kept]\n`);
    const buf = Buffer.alloc(Math.min(LOG_KEEP, size - from));
    for (let at = from; at < size;) {
      const got = readSync(fd, buf, 0, Math.min(buf.length, size - at), at);
      if (got === 0) break;
      writeSync(outFd, buf, 0, got);
      at += got;
    }
  } finally { closeSync(outFd); }
}

/** A program name on gemini.testPrograms: a word, never a path. */
const PROGRAM_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
/** A control character (C0, DEL, C1), refused in a test command word. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * The config value `gemini.testPrograms` as a list: split on `,`, trimmed,
 * empties dropped; each a program name, never a path or a word with a space.
 * @returns {string[]}
 */
export function parsePrograms(value) {
  const list = String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const p of list) {
    if (!PROGRAM_NAME.test(p)) throw new Error(`gemini: gemini.testPrograms holds ${JSON.stringify(p)}, not a program name`);
  }
  return list;
}

/**
 * The call's `testCommand`: an argv array of 1 to 64 strings, each 1 to 4096
 * characters with no control character (C0, DEL or C1). Every word is read by
 * index: a hole is not a string. No shell ever reads it.
 * @returns {string[]} a dense copy
 */
export function checkTestCommand(argv) {
  const refused = () => new Error('gemini: "testCommand" must be an argv array of 1 to 64 strings with no control characters');
  if (!Array.isArray(argv) || argv.length < 1 || argv.length > 64) throw refused();
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const w = argv[i];
    if (typeof w !== 'string' || w.length < 1 || w.length > 4096 || CONTROL.test(w)) throw refused();
    words.push(w);
  }
  return words;
}

/** `p` is `dir` or under it (both resolved). */
const within = (p, dir) => p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`);

/**
 * The absolute program the test command runs, from its first word — a file
 * Neon cannot write either way:
 *   - a word with no `/` must be on `programs` (gemini.testPrograms) and is
 *     found by locateBin in the absolute PATH entries of `env` only, returned
 *     resolved; one that resolves to `run.top` or under it (both resolved) is
 *     refused — profile B denies the work tree, so a PATH entry inside the
 *     project (`node_modules/.bin` put there by a shell hook) would end as an
 *     exit 126 with the work tree's path in the output the model reads;
 *   - a word with `/` must be relative, with no `..` component, strictly under a
 *     `deps` entry (checkDeps' names), a file in the clone, and resolve either
 *     inside that dependency's copy or outside the run dir (a link to a system
 *     interpreter); returned as `<clone>/<word>`, normalised.
 * Called once per run, before the first test run; runTestCommand refuses values that differ from the first run's.
 * @param {{word: string, programs: string[], deps: string[], run: {runDir: string, clone: string, top: string}, env?: object}} o
 * @returns {string}
 */
export function resolveProgram({ word, programs, deps, run, env = process.env }) {
  const q = JSON.stringify(word);
  if (!word.includes('/')) {
    if (!programs.includes(word)) {
      throw new Error(`gemini: ${q} is not on gemini.testPrograms (${programs.join(', ')}) — name a program on it, add one with omelette-fleet set gemini.testPrograms=…, or name a path under a deps entry`);
    }
    const found = locateBin(word, env);
    if (!found) throw new Error(`gemini: ${q} is not found in PATH`);
    const real = realpathSync(found);
    if (within(real, realpathSync(run.top))) {
      throw new Error(`gemini: ${q} resolves into the work tree (${JSON.stringify(real)}) — the test command cannot read the work tree; name a program outside it, or a path under a deps entry`);
    }
    return real;
  }
  const notUnder = () => new Error(`gemini: ${q} is not under a deps entry — a program in the copy outside the dependencies is a file the model can write`);
  if (isAbsolute(word) || word.split('/').includes('..')) throw notUnder();
  const rel = posix.normalize(word).replace(/\/+$/, '');
  const dep = deps.find((d) => rel.startsWith(`${d}/`));
  if (dep === undefined) throw notUnder();
  const program = join(run.clone, rel);
  let real;
  try {
    real = realpathSync(program);
    if (!statSync(real).isFile()) throw new Error('not a file');
  } catch { throw new Error(`gemini: ${q} is not a file in the copy`); }
  // A link in the dependency that names the work tree itself (an absolute link an installer left): profile B denies it.
  if (within(real, realpathSync(run.top))) {
    throw new Error(`gemini: ${q} resolves into the work tree (${JSON.stringify(real)}) — the test command cannot read the work tree; name a program outside it, or a path under a deps entry`);
  }
  if (!within(real, realpathSync(join(run.clone, dep))) && within(real, realpathSync(run.runDir))) {
    throw new Error(`gemini: ${q} resolves into the copy outside its dependency directory`);
  }
  return program;
}

/**
 * The interpreter a script's `#!` line names: the path as written, or for
 * `/usr/bin/env <name>` (`-S` allowed) the program locateBin finds for `<name>`
 * in `env`'s absolute PATH entries — pass the test command's own PATH
 * (testPath), which is where env will look. One level: the interpreter's own
 * `#!` is not read. Null for no `#!`, a relative interpreter, an env with any
 * other option or an assignment, or a name not found.
 * @returns {string|null}
 */
export function shebangOf(path, { env = process.env } = {}) {
  let head;
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(512);
    head = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).toString('utf8');
  } finally { closeSync(fd); }
  if (!head.startsWith('#!')) return null;
  const words = head.slice(2).split('\n')[0].trim().split(/[ \t]+/).filter(Boolean);
  const interp = words[0];
  if (!interp || !isAbsolute(interp)) return null;
  if (interp !== '/usr/bin/env') return interp;
  let i = 1;
  if (words[i] === '-S') i++;
  const name = words[i];
  if (!name || name.startsWith('-') || name.includes('=') || name.includes('/')) return null;
  return locateBin(name, env);
}

/** The alternation inside a nodeReach / nodeUp regex of the given shape, or null when it has no path (`^$`). */
function alternation(re, close) {
  if (re === NODEUP_NONE) return null;
  if (!re.startsWith('^(') || !re.endsWith(close)) throw new Error(`gemini: a reach regex of an unknown shape: ${re}`);
  return re.slice(2, -close.length);
}

/**
 * What profile B re-allows under the home (NODE, NODEUP) for the test
 * command's toolchain: `base` (nodeEnv's pair — the adapter's node, repro.sb's
 * own reach) widened by each of `binaries` that resolves under `home`. For a
 * binary `b` (resolved), its prefix is the parent of its directory when that
 * directory is named `bin`, else its directory:
 *   - a prefix that is the home or an ancestor of it: the binary alone;
 *   - a prefix holding `bin/node`: nodeReach's three paths (`bin`,
 *     `lib/node_modules/npm`, `lib/node_modules/corepack`);
 *   - a prefix that is a direct child of the home (`~/.cargo`, `~/miniconda3`):
 *     its `bin` and `lib` only, or the binary alone when it sits in no `bin` —
 *     never the whole directory, which holds credentials and data
 *     (`~/.cargo/credentials.toml`, `~/.local/share`); narrower than the plan's
 *     «re-allowed whole» (the session's ruling on T8, 2026-11-25);
 *   - any other prefix (`~/.pyenv/versions/3.12.1`, uv's
 *     `~/.local/share/uv/python/cpython-…`): the prefix whole.
 * A binary that does not resolve, or resolves outside the home, adds nothing;
 * one that resolves under `/Volumes` or `/Users/Shared`, which profile B denies
 * reading, is refused — the one place every binary of the test command passes —
 * and so is one outside the home in any other place core's deniedPlace names
 * (the temp read root, `/private/tmp`, `/private/var/tmp`, any per-user temp area), but for one in
 * `copy` (this run's copy, which the profile re-allows after its deny: a runner
 * named through `deps`) and one the base NODE regex matches (the server's own
 * node prefix, re-allowed by NODE) (spec C).
 * The directories from the home down to each allowed path's parent are
 * stat-able (nodeUp). `binaries`: the program, its shebang interpreter (one
 * level) and, for each copied venv, `realpath(<copy>/bin/python)`. The tool
 * computes `program` (resolveProgram), then programNeeds, and passes its
 * `interpreter` here and its `dirs` to runTestCommand as `pathDirs`: one lookup,
 * so the interpreter re-allowed is the one the PATH will find.
 * Called once per run, before the first test run; runTestCommand refuses values that differ from the first run's.
 * @param {{home: string, binaries: string[], base?: {OMELETTE_REPRO_NODE: string, OMELETTE_REPRO_NODEUP: string}, copy?: string|null, tmproot?: string}} o
 * @returns {{node: string, up: string}} `node` one `^(…)(/|$)` regex, `up` one `^(…)$` regex (NODEUP_NONE when empty)
 */
export function toolchainReach({ home, binaries, base = nodeEnv({ home }), copy = null, tmproot = realpathSync(tmpdir()) }) {
  const realHome = realpathSync(home);
  const realCopy = copy === null ? null : realpathSync(copy);
  const baseNode = new RegExp(base.OMELETTE_REPRO_NODE);
  const nodeParts = [alternation(base.OMELETTE_REPRO_NODE, ')(/|$)')];
  const upParts = [alternation(base.OMELETTE_REPRO_NODEUP, ')$')].filter((p) => p !== null);
  const allowed = [];
  const add = (paths, upTo) => {
    for (const p of paths) if (!allowed.includes(p)) allowed.push(p);
    const up = alternation(nodeUp({ home: realHome, node: upTo }), ')$');
    if (up !== null && !upParts.includes(up)) upParts.push(up);
  };
  for (const b of binaries) {
    let real;
    try { real = realpathSync(b); } catch { continue; }
    const shared = SHARED_DENIED.find((d) => within(real, d));
    if (shared !== undefined) {
      const where = shared === '/Volumes' ? 'on a mounted volume' : 'under /Users/Shared';
      throw new Error(`gemini: the test command needs ${JSON.stringify(real)}, which lives ${where} — the test profile does not read it; install the toolchain elsewhere`);
    }
    if (real === realHome) continue;
    if (!within(real, realHome)) {
      const place = deniedPlace(real, tmproot);
      if (place !== null && !(realCopy !== null && within(real, realCopy)) && !baseNode.test(real)) {
        throw new Error(`gemini: the test command needs ${JSON.stringify(real)}, which lives under ${place} — the test profile does not read it; install the toolchain elsewhere`);
      }
      continue;
    }
    const dir = dirname(real);
    const inBin = basename(dir) === 'bin';
    const prefix = inBin ? dirname(dir) : dir;
    if (within(realHome, prefix)) add([real], real);
    else if (existsSync(join(prefix, 'bin', 'node'))) {
      const modules = join(prefix, 'lib', 'node_modules');
      add([join(prefix, 'bin'), join(modules, 'npm'), join(modules, 'corepack')], join(modules, 'npm'));
    } else if (dirname(prefix) === realHome) {
      if (inBin) add([dir, join(prefix, 'lib')], dir); else add([real], real);
    } else add([prefix], prefix);
  }
  if (allowed.length) nodeParts.push(allowed.map(regexLiteral).join('|'));
  return {
    node: `^(${nodeParts.join('|')})(/|$)`,
    up: upParts.length ? `^(${upParts.join('|')})$` : NODEUP_NONE,
  };
}

/**
 * The copied dependency directories are still the ones copyDeps made: every
 * `chain` entry (the directories from the clone down to each copy) still lstats
 * as a directory with its recorded dev and ino — a rename of an ancestor and a
 * new directory, or a link, in its place is caught before the program runs.
 * runTestCommand calls it itself before every run; no caller needs to.
 * @param {{deps: {chain: {path: string, dev: number, ino: number}[]}[]}} run
 */
export function assertDeps(run) {
  for (const d of run.deps) {
    for (const c of d.chain) {
      const st = lstatOrNull(c.path);
      if (!st || !st.isDirectory() || st.dev !== c.dev || st.ino !== c.ino) {
        throw new Error('gemini: a dependency directory of the copy was replaced during the run — the test command is not run');
      }
    }
  }
}

/** The most symbolic links linkLanding follows for one link, the kernel's order of magnitude; past it the link is a finding. */
const LINK_HOPS = 40;

/**
 * Where the kernel lands a create through the symbolic link `link` (an
 * absolute path whose directory holds no link): `dir`, the deepest existing
 * directory its resolution reached, and `tail`, whether a component is left
 * after it — or null when it cannot say and the link is to be refused. The
 * link's text is not normalised first: it is taken component by component
 * from the link's real directory (`/` for an absolute text); `.` and an empty
 * component are skipped; `..` is the parent of the real path reached so far;
 * a component that is a link is followed, its own text taken the same way
 * from the real directory it sits in. The first component that does not exist
 * (or cannot be looked up, or follows a non-directory) ends the walk with a
 * tail, and a `..` in the tail is null — the kernel would fail there. A walk
 * that ends on an existing non-directory lands in the directory holding it,
 * with a tail. More than LINK_HOPS links followed is null. Node's JS
 * realpathSync is not used: it takes a `..` after a link textually (the
 * kernel takes it from the link's real parent), and it fails on a dangling
 * link — the usual case, since the file agy would create does not exist yet.
 * `dir` is a spelling, not an identity: the caller compares by dev and inode.
 * Reads only (lstat, readlink).
 * @returns {{dir: string, tail: boolean}|null}
 */
function linkLanding(link) {
  let cur = dirname(link);
  let hops = 0;
  const rest = [];
  const follow = (at) => {
    if (++hops > LINK_HOPS) return false;
    const text = readlinkSync(at);
    if (isAbsolute(text)) cur = '/';
    rest.unshift(...text.split('/'));
    return true;
  };
  try {
    if (!follow(link)) return null;
    while (rest.length) {
      const c = rest.shift();
      if (c === '' || c === '.') continue;
      if (c === '..') { cur = dirname(cur); continue; }
      const next = join(cur, c);
      const st = lstatOrNull(next);
      if (st && st.isSymbolicLink()) {
        if (!follow(next)) return null;
        continue;
      }
      if (!st || !st.isDirectory()) {
        if (rest.includes('..')) return null;
        return { dir: cur, tail: true };
      }
      cur = next;
    }
    return { dir: cur, tail: false };
  } catch {
    return null;
  }
}

/** The most `..` steps up() takes from one directory before it calls the chain unreadable. */
const UP_MAX = 128;

/** `p`'s identity, `<dev>:<ino>` (bigint: an inode past 2^53 stays exact); throws when it cannot be stat'ed. */
function idOf(p) {
  const s = statSync(p, { bigint: true });
  return `${s.dev}:${s.ino}`;
}

/**
 * The identities of `dir`, `dir/..`, `dir/../..` …, each `..` taken by the
 * kernel, until one repeats (the root); null past UP_MAX steps or when a stat
 * fails.
 * @returns {string[]|null}
 */
function up(dir) {
  const ids = [];
  let p = dir;
  try {
    for (let i = 0; i <= UP_MAX; i++) {
      const id = idOf(p);
      if (ids.includes(id)) return ids;
      ids.push(id);
      p = `${p}/..`;
    }
  } catch { /* unreadable: null */ }
  return null;
}

/**
 * A symbolic link in the copy that leads into the run's own directory outside
 * the copy (`cfg -> ../home/.gemini/…`): profile A lets agy write the scratch
 * home, so through such a link an «inside the workspace» path is a write to
 * agy's own settings, which its next round reads. Checked before every agy
 * spawn. The whole copy is walked by walkCopy — its `.git` and every
 * dependency copy included (a test can plant a link in either, and the kernel
 * checks a write by the path it resolves to), no link followed, at most `max`
 * entries; a directory it cannot list stops it (`unreadable`) — it never
 * changes a mode itself: the server's process outside any profile would chmod
 * a path the model controls (the caller makes the copy listable under profile
 * B first). Each link lands where the kernel lands a create through it
 * (linkLanding: the deepest existing directory, and whether a tail is left),
 * and the landing is compared by identity (dev and inode), never by its
 * spelling — `/System/Volumes/Data/private/var/…` is the same directory as
 * `/private/var/…`. The finding and its kind: a link linkLanding cannot place,
 * or a stat that fails on the way (unplaced); a landing in `/.vol` (vol: volfs
 * names a directory by device and inode, and no component under it can be
 * looked up to place it); a landing whose chain of `..` (up) holds the run dir
 * and not the copy, whatever the tail (run); a landing with no tail that is an
 * ancestor of the run dir (ancestor: through it agy's own path reaches
 * `…/run-X/home/…`) — the run dir's `..` chain, plus `/System/Volumes/Data` and
 * its own `..` chain (`/System/Volumes`, `/System`) when that spelling of the
 * run dir is the run dir. Checked in that order. An ancestor with a missing tail, a sibling of
 * the run, a toolchain outside it are not this check's business.
 * @param {{runDir: string, clone: string}} run
 * @returns {{link?: string, kind?: 'run'|'ancestor'|'vol'|'unplaced', tooMany?: true, unreadable?: string}} the link relative to the copy and what it is, or why the walk stopped; `{}` when none
 */
export function findRunLink(run, { max = WALK_MAX } = {}) {
  const clone = realpathSync.native(run.clone);
  const runId = idOf(run.runDir);
  const cloneId = idOf(clone);
  const runUp = up(run.runDir);
  if (runUp === null) throw new Error('gemini: the run directory\'s ancestors could not be read for the link check');
  const above = new Set(runUp.slice(1));
  const DATA = '/System/Volumes/Data';
  let viaData = false;
  try { viaData = idOf(DATA + realpathSync.native(run.runDir)) === runId; } catch { /* no Data volume spelling of the run */ }
  if (viaData) {
    const dataUp = up(DATA);
    if (dataUp === null) throw new Error('gemini: the Data volume\'s ancestors could not be read for the link check');
    for (const id of dataUp) above.add(id);
  }
  let volId = null;
  try { volId = idOf('/.vol'); } catch { /* no volfs here */ }
  const chains = new Map();
  /** The kind of finding `link` is, or null when it is none. */
  const kindOf = (link) => {
    const landing = linkLanding(link);
    if (landing === null) return 'unplaced';
    if (!chains.has(landing.dir)) chains.set(landing.dir, up(landing.dir));
    const chain = chains.get(landing.dir);
    if (chain === null) return 'unplaced';
    if (chain[0] === volId) return 'vol';
    if (chain.includes(runId) && !chain.includes(cloneId)) return 'run';
    return !landing.tail && above.has(chain[0]) ? 'ancestor' : null;
  };
  let kind = null;
  const found = walkCopy(clone, (_name, path, d) => d.isSymbolicLink() && (kind = kindOf(join(clone, path))) !== null, { max });
  return found.hit !== undefined ? { link: found.hit, kind } : found;
}

/**
 * What the program needs beyond its own directory, from one lookup (the
 * session's ruling on T8, 2026-11-25: nvm's npm resolves to
 * `…/lib/node_modules/npm/bin/npm-cli.js`, whose `#!/usr/bin/env node` finds no
 * node in its own directory and exits 127):
 *   - `dirs`, in order, without duplicates or `dirname(program)` itself:
 *     (a) for a bare name, the directory locateBin found it in, resolved (for
 *     nvm's `npm`, node's own `bin`); nothing for a path under a deps entry;
 *     (b) the directory of the program's shebang interpreter, resolved —
 *     looked up by shebangOf on `[dirname(program), (a), env.PATH]`.
 *     Every one resolved: a spelling through a link inside the home stops a
 *     PATH search under the profile.
 *   - `interpreter`: that interpreter, resolved, or null.
 * The tool computes `program` (resolveProgram), then this, and passes `dirs` to
 * runTestCommand as `pathDirs` and `interpreter` to toolchainReach's binaries —
 * so the interpreter re-allowed is the one the PATH will find.
 * Called once per run, before the first test run; runTestCommand refuses values that differ from the first run's.
 * @param {{word: string, program: string, env?: object}} o `word` the command's first word, `program` resolveProgram's result
 * @returns {{dirs: string[], interpreter: string|null}}
 */
export function programNeeds({ word, program, env = process.env }) {
  const own = dirname(program);
  const dirs = [];
  const add = (d) => { if (d !== own && !dirs.includes(d)) dirs.push(d); };
  if (!word.includes('/')) {
    const found = locateBin(word, env);
    if (found) add(realpathSync(dirname(found)));
  }
  const PATH = [own, ...dirs, env.PATH || ''].filter(Boolean).join(':');
  let interpreter = shebangOf(program, { env: { PATH } });
  if (interpreter) {
    try {
      interpreter = realpathSync(interpreter);
      add(dirname(interpreter));
    } catch { interpreter = null; }
  }
  return { dirs, interpreter };
}

/** programNeeds' `dirs`: the resolved directories the program needs on its PATH beside its own. */
export const programDirs = (o) => programNeeds(o).dirs;

/**
 * A path as a Seatbelt string: `"` + `s` with `\` and `"` escaped + `"`. A
 * path holding a control character (C0, DEL or C1) is refused, never rendered.
 */
export function sbString(s) {
  if (typeof s !== 'string') throw new Error(`gemini: a profile A path must be a string (got ${typeof s})`);
  if (CONTROL.test(s)) throw new Error(`gemini: a profile A path holds a control character: ${JSON.stringify(s)}`);
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Profile A — agy whole under the kernel (variant N, G0 2026-11-24): writes
 * only the run's clone, tmp and scratch home (never a copied dependency, never
 * one of the copy's AGENT_CONFIG_DIRS); the operator's home
 * unreadable but `Library/Keychains` (read only), agy's binary and the metadata
 * of the directories down to both; readDenied's places unreadable — the OS
 * temp root, `/private/tmp`, `/private/var/tmp`, `/Volumes` and `/Users/Shared`;
 * for a temp root of macOS's per-user shape
 * (`/private/var/folders/<a>/<b>/T`) its parent instead, which also holds the
 * user's cache directory `C` and `0`, its path and the temp root's re-allowed
 * as metadata literals (measured with the real agy, 2026-11-25: it signs in and
 * works with these denied; its own temp is the run's tmp); every per-user temp
 * area `/private/var/folders/<a>/<b>` by a static rule, as repro.sb, whatever
 * the temp root; the directories of a denied place above the temp root stat-able
 * down to it, never listable; the work tree, the
 * fleet home, every other
 * `omelette-*` temp dir and every other run denied, this run's dirs re-allowed
 * last; no hand-off outside the profile but `/usr/bin/security`, which agy's
 * sign-in runs; the network open. Every path comes resolved, absolute, and goes
 * in through sbString; `deps` are the copies' absolute paths, each strictly
 * under `clone` and normalised. The ancestors in the unlink deny are every
 * directory strictly between the clone and each copy, in order, once each.
 * @param {{clone: string, tmp: string, shome: string, home: string, agyExe: string, src: string, fleet: string, runs: string, run: string, tmproot: string, deps: string[]}} p
 * @returns {string}
 */
export function renderProfileA({ clone, tmp, shome, home, agyExe, src, fleet, runs, run, tmproot, deps }) {
  for (const [k, v] of Object.entries({ clone, tmp, shome, home, agyExe, src, fleet, runs, run, tmproot })) {
    if (typeof v !== 'string' || !isAbsolute(v)) throw new Error(`gemini: profile A needs an absolute ${k} (got ${JSON.stringify(v)})`);
  }
  if (!Array.isArray(deps)) throw new Error('gemini: profile A needs deps as an array of paths');
  const ancestors = [];
  for (const d of deps) {
    if (typeof d !== 'string' || !d.startsWith(`${clone}/`) || d.endsWith('/') || posix.normalize(d) !== d) {
      throw new Error(`gemini: profile A: the dep copy ${JSON.stringify(d)} is not under the clone`);
    }
    const chain = [];
    for (let a = dirname(d); a !== clone; a = dirname(a)) chain.unshift(a);
    for (const a of chain) if (!ancestors.includes(a)) ancestors.push(a);
  }
  const q = sbString;
  const keychains = join(home, 'Library', 'Keychains');
  // The two nodeUp chains in one regex: home down to agy's directory, and down to Library (the Keychains' parent).
  const up = [nodeUp({ home, node: agyExe }), nodeUp({ home, node: keychains })].filter((r) => r !== NODEUP_NONE).map((r) => r.slice(2, -2));
  const temp = tempReadRoot(tmproot);
  // The run lies under the temp root: the directories above that one which a deny takes and the last metadata line does
  // not name. SQLite, which keeps agy's conversations, lstats every component of its file's path: without them round 2
  // finds no conversation (seen with a TMPDIR under /private/tmp, agy 1.6.2, 2026-12-23).
  const down = [];
  for (let d = dirname(tmproot); d !== dirname(d); d = dirname(d)) if (d !== temp && (deniedPlace(d, tmproot) !== null || within(d, home))) down.unshift(d);
  const omelette = `^${regexLiteral(tmproot)}/omelette-`;
  const subpaths = (...ps) => ps.map((p) => `(subpath ${q(p)})`).join(' ');
  const literals = (...ps) => ps.map((p) => `(literal ${q(p)})`).join(' ');
  const lines = [
    '(version 1)',
    '; omelette-fleet gemini_test — profile A: agy whole under the kernel, rendered per run by units/gemini/test-run.mjs.',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* ${subpaths(clone, tmp, shome)} (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/fd/"))`,
    '(deny file-read* (regex #"^/dev/ttys"))',
    '(deny file-write* (regex #"^/dev/ttys"))',
    '; the OS temp root (macOS\'s per-user one with its parent), /private/tmp, /private/var/tmp, /Volumes and /Users/Shared: other programs\' temp files and shared places are not agy\'s to read (it has the network); this run\'s own dirs are re-allowed last',
    `(deny file-read* ${subpaths(...readDenied(tmproot))})`,
    '; every per-user temp area too, whatever the server\'s TMPDIR: launchd-started programs\' temp files and caches',
    `(deny file-read* (regex #"${USER_TEMP_AREA}"))`,
    '; the operator\'s home, whole: agy gets the Keychain for its sign-in and its own binary (Measured 1, 3)',
    `(deny file-read* ${subpaths(home)})`,
    `(allow file-read-metadata (regex ${q(`^(${up.join('|')})$`)}))`,
    `(allow file-read* ${literals(agyExe)})`,
    `(allow file-read* ${subpaths(keychains)})`,
    // Literal directories and their metadata alone, so no file and no listing is opened — wherever the rule stands: a
    // `file-read-metadata` allow survives a later `(deny file-read* …)` (run, macOS 27.3).
    ...(down.length ? [`(allow file-read-metadata ${literals(...down)})`] : []),
    `(deny file-read* ${subpaths(src)})`,
    `(deny file-read* ${subpaths(fleet)})`,
    '; no hand-off outside the profile, as repro.sb — but /usr/bin/security, which agy\'s sign-in runs (Measured 3)',
    '(deny appleevent-send)',
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/bin/launchctl") (literal "/usr/bin/automator") (literal "/usr/bin/pbpaste") (literal "/usr/bin/pbcopy"))',
    '(deny mach-lookup (global-name "com.apple.coreservices.launchservicesd") (global-name "com.apple.lsd.mapdb") (global-name "com.apple.lsd.modifydb"))',
    '(deny mach-lookup (global-name "com.apple.sysmond"))',
    '(deny job-creation)',
    '(deny user-preference-write)',
    '(deny signal)',
    '(allow signal (target same-sandbox))',
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
    '(deny process-info*)',
    '(allow process-info* (target same-sandbox))',
    '; every other omelette-* temp dir and every other run; this run\'s own dirs re-allowed last',
    `(deny file-read* (regex ${q(omelette)}))`,
    `(deny file-write* (regex ${q(omelette)}))`,
    `(deny file-read* ${subpaths(runs)})`,
    `(deny file-write* ${subpaths(runs)})`,
    `(allow file-read-metadata ${literals(...(temp === tmproot ? [] : [temp]), tmproot, runs, run)})`,
    `(allow file-read* ${subpaths(clone, tmp, shome)})`,
    `(allow file-write* ${subpaths(clone, tmp, shome)})`,
    `(deny file-write-flags ${subpaths(clone, tmp, shome)})`,
    `(deny file-write-unlink ${literals(clone, tmp, shome, ...ancestors)})`,
    '; the copied dependencies: read, never written (git ignores them, and the test program may live there)',
    ...deps.map((d) => `(deny file-write* ${subpaths(d)})`),
    '; the agents\' workspace-level config directories in the copy: read, never written — Neon plants no agent config (rules, hooks, plugins) for its own next round (Measured 8)',
    `(deny file-write* ${subpaths(...AGENT_CONFIG_DIRS.map((d) => join(clone, d)))})`,
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * Profile A for this run, once per run: rendered into `<out>/a.sb` (`wx`,
 * 0600) with every path resolved — the run's own from `run.*`, never from
 * testRunsRoot(), `agyExe` the real path of `exe`, the dep copies from
 * `run.deps` — and `{ profile, exe }` (the profile's path, the binary's real
 * path) kept on the run as `run.profileA`; `run.sandboxed` is set once the file
 * is written. A later call on the same run whose `exe` resolves to the same
 * path returns that same object and writes nothing; one whose `exe` resolves
 * elsewhere (an update mid-run) is refused, as is a binary that resolves under
 * `/Volumes` or `/Users/Shared`, which the profile denies. The caller execs the returned
 * `exe`, never the link it found: the profile allows the resolved binary's
 * literal only.
 * @param {{runDir: string, clone: string, tmp: string, home: string, out: string, top: string, deps: {copy: string}[], profileA?: {profile: string, exe: string}}} run
 * @param {string} exe agy's binary as found
 * @param {{home: string, fleet: string}} o the operator's home and the fleet home
 * @returns {{profile: string, exe: string}} the profile's path and agy's resolved binary
 */
export function writeProfileA(run, exe, { home, fleet }) {
  const agyExe = realpathSync(exe);
  const shared = SHARED_DENIED.find((d) => within(agyExe, d));
  if (shared !== undefined) {
    throw new Error(`gemini: agy's binary ${JSON.stringify(agyExe)} lives under ${shared}, which profile A does not read — install agy elsewhere`);
  }
  if (run.profileA) {
    if (agyExe !== run.profileA.exe) {
      throw new Error(`gemini: agy's binary changed during the run (${JSON.stringify(run.profileA.exe)} → ${JSON.stringify(agyExe)}) — the profile allows the first only`);
    }
    return run.profileA;
  }
  const text = renderProfileA({
    clone: realpathSync(run.clone),
    tmp: realpathSync(run.tmp),
    shome: realpathSync(run.home),
    home: realpathSync(home),
    agyExe,
    src: realpathSync(run.top),
    fleet: realpathSync(fleet),
    runs: realpathSync(dirname(run.runDir)),
    run: realpathSync(run.runDir),
    tmproot: realpathSync(tmpdir()),
    deps: run.deps.map((d) => d.copy),
  });
  const profile = join(run.out, 'a.sb');
  writeFileSync(profile, text, { flag: 'wx', mode: 0o600 });
  run.profileA = { profile, exe: agyExe };
  run.sandboxed = true;
  return run.profileA;
}
