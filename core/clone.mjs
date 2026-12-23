/**
 * omelette-fleet :: core/clone.mjs
 * A disposable HEAD-only clone of a work tree for a unit whose model runs
 * commands: the runs root, the clone, the check that its directories are still
 * the ones made, the diff of what the run changed, the removal, and the model's
 * text made unable to pass for the lines the unit appends after it.
 *
 * Used by Mistral's `mistral_security_repro` (units/mistral/repro.mjs
 * re-exports it under its own names and messages) and Gemini's `gemini_test`
 * (units/gemini/test-run.mjs, its own runs root). What is a unit's own comes
 * in as an argument: the error prefix (`unit`), the runs root (`root`, from
 * runsRootAt), the paths dropped from the clone (`drop`), the run's directories
 * beside the clone (`dirs`), the config key the diff's truncation line names,
 * the heading the diff goes under, and the lines only the unit writes.
 *
 * THE CLONE — `git clone --no-hardlinks --depth 1 file://<work tree>` into
 * `<root>/run-*` /clone, HEAD only: uncommitted work, `.env` and ignored files
 * are not in it, and its `origin` and reflog are removed, so the clone does not
 * name the work tree. Every git run on the work tree or for the clone reads no
 * system or global config and runs no hook, fsmonitor or LFS smudge
 * (CLONE_CONFIG): a filter or hook the operator's global config names would
 * otherwise run, unsandboxed, on the cloned repo's content. The clone holds LFS
 * pointers, not content.
 *
 * NO LINK UNDER AN AGENT'S CONFIG NAME stands in the clone (AGENT_CONFIG_DIRS): the profiles refuse a write under those
 * names by the path it lands on, so a link the repository commits there would let one through. takeOut removes them, and
 * for `gemini_test` the files agy runs unasked, before the `.git` copy, so no diff shows it.
 *
 * THE REVIEWED REPOSITORY'S OWN CONFIG names programs too, and the unit's git
 * runs outside every sandbox, so none of its calls may start one (audit 3,
 * measured on git 2.38.1 and 2.54.0). The calls that read that config —
 * `rev-parse`, `config --list`, `ls-files`, `check-ignore`, and upload-pack on
 * the clone's source side — start none under CLONE_CONFIG, NO_TRANSPORT and
 * UPLOAD_PACK. `git status` runs its filters and no longer reads it: the
 * question it answers is put to a git dir of the unit's own (uncommitted, below).
 *
 * GIT'S ENVIRONMENT is the allowlist's (gitBaseEnv), not the server's: PATH
 * with its absolute entries only, no `GIT_*` name, no billing key.
 *
 * THE DIFF — taken outside the sandbox, against a copy of the clone's fresh
 * `.git` kept in the run's `out` dir, never against the clone's own `.git`: the
 * model can write that one, and a `core.fsmonitor` or filter planted in it
 * would run as the operator the moment the unit called git there. A repository
 * the model nests in the clone is the same door: it is never entered
 * (submodules off, its paths left out and named), and the diff is at most
 * DIFF_CAP bytes, so a big one never costs the answer.
 *
 * Zero deps.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { INVISIBLE_CHARS } from './log.mjs';
import { OWNER_FILE, OWNER_TEMP, writeOwner } from './runs.mjs';
import { buildChildEnv } from './spawn.mjs';

const MB = 1024 * 1024;
/** The most of the clone's diff an answer carries; the rest is the clone's, kept with the unit's keep key. */
export const DIFF_CAP = MB;
/**
 * What every git of a unit starts from, built out of `env` (the server's): core/spawn.mjs's allowlist as buildChildEnv
 * builds it for any child — the allowlisted names, the operator's OMELETTE_ENV_PASSTHROUGH, no billing key and no
 * vendor credential — so nothing else of the server's environment reaches git or what git starts. PATH keeps its
 * absolute entries only (none left: no PATH at all): `git` is looked up on it, the diff's git stands in the clone the
 * model wrote and the other calls wherever the server stands, and a relative or empty entry is a search of that
 * directory (audit 3: `node_modules/.bin/git` in the clone ran, outside the sandbox). And no name that starts with
 * GIT_ — every one, not a list, so the next variable git learns goes too, a passthrough pattern or not (1.14.7: a
 * GIT_CONFIG_COUNT pair defined a clean filter a foreign repository's .gitattributes named, and git ran it in the
 * diff, outside every sandbox — measured on git 2.38.1 and 2.54.0; GIT_DIR, GIT_INDEX_FILE or GIT_ATTRIBUTES_FILE
 * would point it elsewhere).
 */
export const gitBaseEnv = (env = process.env) => {
  const out = buildChildEnv({ env });
  for (const name of Object.keys(out)) if (name.startsWith('GIT_')) delete out[name];
  return out;
};
/**
 * No transport for the unit's git: an empty GIT_ALLOW_PROTOCOL allows none and beats every `protocol.*` of a config.
 * In a partial clone a call that only reads can miss an object, and git then fetches it from the promisor remote the
 * reviewed repository names, starting its `uploadpack`: `check-ignore` did for a sparse checkout's `.gitignore`,
 * `ls-files` for a tree of a sparse index (measured on git 2.38.1 and 2.54.0).
 */
export const NO_TRANSPORT = { GIT_ALLOW_PROTOCOL: '' };
/** The unit's own git reads no system or global config, only the repository's, and has no transport. */
export const isolatedGitEnv = () => ({ ...gitBaseEnv(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...NO_TRANSPORT });
/**
 * Git's default excludes file is read whatever GIT_CONFIG_GLOBAL says: `$XDG_CONFIG_HOME/git/ignore`, or
 * `~/.config/git/ignore`. The operator's `*.log` there took a new `new.log` out of the diff (measured on git 2.38.1 and
 * 2.54.0); naming the file is the one way to leave it unread.
 */
const NO_EXCLUDES_FILE = ['-c', 'core.excludesFile=/dev/null'];
/**
 * Git's default attributes file is read the same way: `$XDG_CONFIG_HOME/git/attributes`, or `~/.config/git/attributes`.
 * The operator's `*.log -diff` there hid a changed log as «Binary files differ», and his `*.txt text` put a change
 * nobody made to a CRLF file into the diff (measured on git 2.38.1).
 */
const NO_ATTRIBUTES_FILE = ['-c', 'core.attributesFile=/dev/null'];
/**
 * Every git call of the unit's diff: no fsmonitor, no repository nested in the clone is ever entered, no excludes
 * file of the operator's decides what is untracked or ignored — the clone's own ignore files and the out-dir `.git`'s
 * `info/exclude` do — and no attributes file of his how a file is compared or shown.
 */
const DIFF_CONFIG = [
  '-c', 'core.fsmonitor=false', '-c', 'diff.ignoreSubmodules=all', '-c', 'submodule.recurse=false',
  '-c', 'status.submoduleSummary=false', '-c', 'protocol.allow=never', ...NO_EXCLUDES_FILE, ...NO_ATTRIBUTES_FILE,
];
/** The env of every git call on the work tree and for the clone: isolated, and git-lfs smudges nothing. */
export const cloneGitEnv = () => ({ ...isolatedGitEnv(), GIT_LFS_SKIP_SMUDGE: '1' });
/**
 * Every git call on the work tree: no hook, no fsmonitor, no
 * LFS filter, and no automatic maintenance — since git 2.47 a commit starts a
 * detached `git maintenance run --auto` that goes on working in the clone's
 * `.git` after the command returned (measured on git 2.54.0, 2026-11-25): the
 * copy of that `.git` into the run's out dir met entries vanishing under it,
 * and no git process may be left in a clone the model is about to write.
 */
const WORK_TREE_CONFIG = [
  '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
  '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false',
  '-c', 'gc.auto=0', '-c', 'maintenance.auto=false',
];
/**
 * Every git call for the clone: WORK_TREE_CONFIG, and the operator's own attributes file unread. `uncommitted` runs
 * without that last part: it answers for the operator's own tree, by his git's rules.
 */
export const CLONE_CONFIG = [...WORK_TREE_CONFIG, ...NO_ATTRIBUTES_FILE];
/**
 * What `git clone` runs on its source side, the reviewed repository: git's own upload-pack, allowed no transport at
 * all, as NO_TRANSPORT (the clone's own git is allowed `file`, and would hand that on). Git hands
 * this string to `/bin/sh` with the quoted path after it, as it does its default. Why: when the reviewed repository
 * is a partial clone missing an object of its HEAD, upload-pack fetches it from the promisor remote that repository's
 * config names — and on git 2.38.1 that ran the remote's `uploadpack`, an `ext::` URL and `core.sshCommand`, each a
 * program of the repository's choosing (measured; no `-c` of the unit's reaches that side, and git 2.38.1 does not
 * know GIT_NO_LAZY_FETCH). Git 2.54.0's upload-pack refuses the fetch itself. Such a clone fails either way: the
 * object is not there.
 */
const UPLOAD_PACK = 'GIT_ALLOW_PROTOCOL= git-upload-pack';

/**
 * One git command, no shell: `{ text, truncated }`. With `cap`, stdout is read
 * up to the cap plus a margin and cut at the last line end within the cap —
 * `truncated` then — never an error. Otherwise a non-zero exit throws, naming
 * the command and git's last words. Without `env` it runs under isolatedGitEnv,
 * never under the server's environment.
 */
export function gitRun(args, { timeout = 60_000, cwd, env = isolatedGitEnv(), input, cap = 0 } = {}) {
  const r = spawnSync('git', args, { cwd, env, input, timeout, maxBuffer: cap ? cap + 64 * 1024 : 64 * MB });
  const overflow = cap > 0 && !!r.error && r.error.code === 'ENOBUFS';
  if (!overflow && (r.error || r.status !== 0)) {
    const err = r.stderr ? r.stderr.toString().trim() : '';
    const e = new Error(`git ${args.join(' ')}: ${err ? err.split('\n').slice(-2).join(' ') : (r.error && r.error.message) || `exit ${r.status}`}`);
    // The spawn's own code (ETIMEDOUT at `timeout`), which the message loses when git wrote to stderr first.
    if (r.error && r.error.code) e.code = r.error.code;
    throw e;
  }
  const out = r.stdout;
  if (!cap || out.length <= cap) return { text: out.toString(), truncated: false };
  const end = out.lastIndexOf(0x0a, cap - 1);
  return { text: out.subarray(0, end >= 0 ? end + 1 : cap).toString(), truncated: true };
}
const git = (args, o) => gitRun(args, o).text;

/** `<clone>/<p>/.git` is there, whatever it is — lstat, no link followed at the leaf. */
function holdsGit(clone, p) {
  try { lstatSync(join(clone, p, '.git')); return true; } catch { return false; }
}

/**
 * An untracked path the diff must not touch: its own name is `.git`, or it
 * is, or sits under, a directory of the clone holding a `.git` entry — a
 * repository the model nested there, whose config git would honour inside it.
 */
function inNestedRepo(clone, path) {
  const p = path.replace(/\/+$/, '');
  if (basename(p) === '.git') return true;
  for (let d = path.endsWith('/') ? p : dirname(p); d && d !== '.'; d = dirname(d)) {
    if (holdsGit(clone, d)) return true;
  }
  return false;
}

/** The most repositories one `uncommitted` reads: the work tree's own, and those nested in it as gitlinks at any depth. */
const NESTED_MAX = 64;
/**
 * The repository's own settings that decide how git compares a work tree with its index. None names a program, and
 * each value is carried only as letters and digits: the one part of a reviewed repository's config `uncommitted` keeps.
 * Without `sparsecheckout` a changed file that lies outside a sparse checkout stays skipped and reads as clean.
 */
const COMPARED_BY = /^core\.(filemode|symlinks|ignorecase|precomposeunicode|trustctime|checkstat|autocrlf|eol|sparsecheckout)$/;

/**
 * Whether the work tree at `top` (its top) holds anything its HEAD does not: what `git status --porcelain` would
 * list, asked without that repository's config. A status in the repository itself runs the clean or process filter
 * its `.git/config` defines — also one reached through `include.path`, `includeIf` or `config.worktree`, named by
 * `.gitattributes` or `.git/info/attributes` — on every tracked file whose stat data went stale, and starts a status
 * inside every repository nested as a gitlink, under that one's config: programs of the repository's choosing,
 * outside every sandbox (measured on git 2.38.1 and 2.54.0).
 *
 * So the status runs on a git dir of the unit's own, made under `scratch` and removed again: its HEAD is the
 * repository's commit, its config says the object format and nothing else, and it is handed the repository's index
 * (GIT_INDEX_FILE, never written: --no-optional-locks) and objects (GIT_OBJECT_DIRECTORY). No filter, hook or
 * promisor remote is defined there, so `.gitattributes` names drivers that do not exist. The repository's
 * `info/exclude` still counts (linked into the git dir); the operator's own excludes file does not (NO_EXCLUDES_FILE).
 * A gitlink is compared by its HEAD, in process (`--ignore-submodules=dirty`: git starts no child), and each one that
 * is checked out is then read the same way, NESTED_MAX repositories at most.
 *
 * It errs towards «uncommitted»: a file under a filter the repository's config defines, or under an attribute of its
 * `info/attributes`, can read as changed once its stat data is stale, a moved gitlink counts whatever `.gitmodules` says,
 * and whatever git cannot answer throws — the caller takes a throw as uncommitted.
 * @returns {boolean}
 */
function uncommitted(top, scratch, env, left = { repos: NESTED_MAX }) {
  if (left.repos-- <= 0) throw new Error(`more than ${NESTED_MAX} repositories in the work tree, its own included`);
  const own = [...WORK_TREE_CONFIG, '-C', top];
  // One line each, in the order asked; a path with a line end in it makes more, and is refused with the rest.
  const at = git([...own, 'rev-parse', '--git-path', 'index', '--git-path', 'objects', '--git-path', 'info/exclude', '--show-object-format', 'HEAD'], { env }).split('\n');
  const [format, head] = at.slice(3);
  if (at.length !== 6 || !/^sha(1|256)$/.test(format) || !/^[0-9a-f]{40,64}$/.test(head)) {
    throw new Error('git rev-parse did not name the index, the objects, the excludes, the object format and HEAD');
  }
  const [index, objects, exclude] = at.slice(0, 3).map((p) => resolve(top, p));
  const compared = git([...own, 'config', '--list', '-z'], { env }).split('\0').flatMap((pair) => {
    const cut = pair.indexOf('\n');
    const [name, value] = cut < 0 ? [pair, 'true'] : [pair.slice(0, cut), pair.slice(cut + 1)];
    return COMPARED_BY.test(name) && /^[A-Za-z0-9]+$/.test(value) ? ['-c', `${name}=${value}`] : [];
  });
  const gitDir = mkdtempSync(join(scratch, 'state-'));
  try {
    for (const d of ['refs', 'objects', 'info']) mkdirSync(join(gitDir, d));
    writeFileSync(join(gitDir, 'HEAD'), `${head}\n`);
    writeFileSync(join(gitDir, 'config'), `[core]\n\trepositoryformatversion = ${format === 'sha1' ? '0' : `1\n[extensions]\n\tobjectformat = ${format}`}\n`);
    symlinkSync(exclude, join(gitDir, 'info', 'exclude'));
    // Its own walk of the work tree: an untracked cache the repository's index carries is not believed.
    const base = ['--git-dir', gitDir, '--work-tree', top, '--no-optional-locks', '--literal-pathspecs', ...WORK_TREE_CONFIG, ...compared, ...NO_EXCLUDES_FILE, '-c', 'core.untrackedCache=false'];
    const opts = { cwd: top, env: { ...env, GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: objects } };
    if (git([...base, 'status', '--porcelain', '--ignore-submodules=dirty'], opts) !== '') return true;
    const gitlinks = git([...base, 'ls-files', '--stage', '-z'], opts).split('\0').filter((e) => e.startsWith('160000 ')).map((e) => e.slice(e.indexOf('\t') + 1));
    return gitlinks.some((p) => holdsGit(top, p) && uncommitted(join(top, p), scratch, env, left));
  } finally {
    rmSync(gitDir, { recursive: true, force: true });
  }
}

/** A path on one line: JSON-quoted when it holds a control character (a newline would forge a diff line). */
export const oneLine = (p) => (/[\u0000-\u001f\u007f]/.test(p) ? JSON.stringify(p) : p);

/**
 * The agents' workspace-level config directories, at the top of a clone: no profile lets a command write under one, and
 * no link stands at or under one (takeOut). Profile A's deny is built from this list; units/mistral/repro.sb (profile B)
 * is a static file and names each one itself (test/gemini-test-kernel.test.mjs holds the two together). agy 1.6.2 runs
 * what it finds in the four `agent` names unasked (measured 2026-12-23).
 */
export const AGENT_CONFIG_DIRS = ['.gemini', '.agents', '.agent', '_agents', '_agent', '.antigravity'];

/**
 * The entries of the directory `dir` that its volume opens under one of `names`, in the spelling they have on the disk:
 * compared by device and inode (lstat), since a case-insensitive volume opens `.AGENTS` as `.agents`.
 */
function entriesNamed(dir, names) {
  const idOf = (name) => {
    const st = lstatSync(join(dir, name), { bigint: true, throwIfNoEntry: false });
    return st && `${st.dev}:${st.ino}`;
  };
  const ids = new Set(names.map(idOf).filter(Boolean));
  return ids.size ? readdirSync(dir, { withFileTypes: true }).filter((d) => ids.has(idOf(d.name))) : [];
}

/**
 * Takes out of the fresh clone, the tree and the index both, every symbolic link that is one of AGENT_CONFIG_DIRS at its
 * top or lies under one, and, with `agentFiles` (`{ dirs, names }`), every entry of `names` directly under one of `dirs`
 * at its top, a directory whole. No link is followed: a link is unlinked, a directory is entered only when lstat says it
 * is one. Runs before any command has, so nothing moves under it. The index loses exactly the entries whose file this
 * removal took (gone from the disk after it and not before): on a case-insensitive volume two of them can be one link. A
 * clone with nothing to take out is not touched.
 * @returns {{links: string[], agentFiles: string[]}} the paths taken out, relative to the clone, each list sorted; a
 *   link inside a directory that went whole is not named
 */
function takeOut(clone, { env, config, agentFiles }) {
  const linksUnder = (rel, entry) => {
    if (entry.isSymbolicLink()) return [rel];
    return entry.isDirectory() ? readdirSync(join(clone, rel), { withFileTypes: true }).flatMap((d) => linksUnder(`${rel}/${d.name}`, d)) : [];
  };
  const files = !agentFiles ? [] : entriesNamed(clone, agentFiles.dirs).filter((d) => d.isDirectory()).flatMap((dir) => entriesNamed(join(clone, dir.name), agentFiles.names)
    .filter((d) => !d.isSymbolicLink()).map((d) => `${dir.name}/${d.name}`)).sort();
  const links = entriesNamed(clone, AGENT_CONFIG_DIRS).flatMap((d) => linksUnder(d.name, d)).filter((p) => !underAny(p, files)).sort();
  if (!links.length && !files.length) return { links, agentFiles: files };
  const missing = () => git([...config, '-C', clone, 'diff-files', '--name-only', '-z', '--diff-filter=D', '--ignore-submodules=dirty'], { env }).split('\0').filter(Boolean);
  const before = new Set(missing());
  for (const p of links) unlinkSync(join(clone, p));
  for (const p of files) rmSync(join(clone, p), { recursive: true });
  const entries = missing().filter((p) => !before.has(p));
  if (entries.length) git([...config, '--literal-pathspecs', '-C', clone, 'rm', '-q', '--cached', '--pathspec-from-file=-', '--pathspec-file-nul'], { env, input: entries.join('\0') });
  return { links, agentFiles: files };
}

/** The most paths takenOutLine names, and the most characters (code points) of each. */
const TAKEN_MAX = 5;
const TAKEN_NAME_MAX = 200;
/** INVISIBLE_CHARS, and the letters and marks Unicode says print as nothing (a Hangul filler, a variation selector). */
const UNSEEN = String.raw`${INVISIBLE_CHARS.source}|\p{Default_Ignorable_Code_Point}`;
export const UNSEEN_ANY = new RegExp(UNSEEN, 'u');
export const UNSEEN_ALL = new RegExp(UNSEEN, 'gu');

/**
 * A path of the repository's as one of the unit's own lines prints it: cut at TAKEN_NAME_MAX, and in quotes unless it is
 * letters, digits, spaces and `._@+/-` only, its quotes and backslashes escaped and each control or invisible character
 * written as `\uXXXX`.
 */
export function printedPath(p) {
  const chars = [...String(p)];
  const s = chars.length > TAKEN_NAME_MAX ? `${chars.slice(0, TAKEN_NAME_MAX).join('')}\u{2026}` : String(p);
  if (/^[\p{L}\p{M}\p{N}._@+/ \u{2026}-]+$/u.test(s) && !UNSEEN_ANY.test(s)) return s;
  const hex = (c) => [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('');
  return `"${s.replace(/[\\"]/g, (c) => `\\${c}`).replace(UNSEEN_ALL, hex)}"`;
}

/** What takenOutLine's line opens with, a regex source: a unit marks a model's line of that shape as model-written. */
export const TAKEN_OUT_LINE = String.raw`taken out of the copy before the run`;

/**
 * The answer's line on what prepareClone took out of the clone ('' when nothing): the count, at most TAKEN_MAX of the
 * paths (printedPath), and what they are. A finding about one of them cannot be reproduced in the clone.
 * @param {{links: string[], agentFiles: string[]}} run prepareClone's result
 */
export function takenOutLine({ links, agentFiles }) {
  const all = [...links, ...agentFiles];
  if (!all.length) return '';
  const more = all.length > TAKEN_MAX ? ` \u{2026} and ${all.length - TAKEN_MAX} more` : '';
  const what = [...(links.length ? ["links at or under an agent's config name"] : []), ...(agentFiles.length ? ['hook, MCP and plugin files agy runs unasked'] : [])];
  return `_(taken out of the copy before the run, ${all.length} in all: ${all.slice(0, TAKEN_MAX).map(printedPath).join(', ')}${more} \u{2014} ${what.join('; ')})_`;
}

/**
 * A unit's one parent of every run (`run-*`): `<OS temp>/<name>`, created 0700
 * when absent. Already there, it must be a real directory of this user's — a
 * symlink, a file or another user's directory is refused, the refusal opening
 * with `<unit>:` — and a drifted mode is put back to 0700.
 * @returns {string} the parent's path (unresolved: the caller resolves it)
 */
export function runsRootAt(name, unit) {
  const root = join(tmpdir(), name);
  try { mkdirSync(root, { mode: 0o700 }); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
  const st = lstatSync(root);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${unit}: ${root} is not a directory — remove it`);
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) {
    throw new Error(`${unit}: ${root} belongs to uid ${st.uid}, not this user — remove it`);
  }
  if ((st.mode & 0o777) !== 0o700) chmodSync(root, 0o700);
  return root;
}

/**
 * The run's directories and a HEAD-only clone of the work tree at `cwd`:
 * `runDir` (mkdtemp `run-*` under `root`, resolved while `root` may not be —
 * `root` is the runs root or a function returning it, called after the
 * work-tree check), `clone`, one key per entry of `dirs` (each
 * `<runDir>/<dir>`, 0700, made before the clone; `out` is made and keyed
 * whether or not `dirs` names it — the `.git` copy the diff is taken against
 * goes there), the clone's short `head`, `dirty` — the work tree had
 * uncommitted changes, or git could not say (uncommitted: it errs towards
 * true, and a state it cannot read is one `log` line) — `ids`, the lstat
 * `{ dev, ino }` of the clone and of
 * every dir but `out` (assertRun), `top`, the work tree's top, `prefix`, `cwd`
 * relative to it ('' at the top), and `links` and `agentFiles`, what takeOut
 * removed after `setup` and before the `.git` copy, so that no diff shows it
 * (`agentFiles` as an argument is takeOut's `{ dirs, names }`, the caller's
 * constants; without it only links go). Each entry
 * of `dirs` is a plain name (`[a-z][a-z0-9-]*`) and no key of the result, or
 * prepareClone throws before anything else. The clone keeps no remote and no
 * reflog; each path of `drop` — literal relative paths, the caller's
 * constants (git reads them as pathspecs, the removal as plain paths) — is
 * removed from it and from its index; then `setup({ clone, env, config, head })`
 * runs, before the `.git` copy, so what it commits is in the copy the diff is
 * taken against. `setup` runs git with `[...config, '-C', clone, …]` and
 * `env` (config is CLONE_CONFIG, env the clone's git env) and sets its own
 * commit identity; `head` is the clone's short HEAD read just before the call
 * (the work tree's commit), while the result's `head` is read after `setup`,
 * so it names a commit `setup` made. `setup` must be synchronous: one that
 * returns a promise is refused (the run dir removed).
 * Throws, before making anything, when `cwd` is not inside a git work tree (the
 * refusal opening with `<unit>:`); any later failure removes the run dir.
 * `tool` is the calling tool's name (`gemini_test`, `mistral_security_repro`),
 * which the refusal and the log line name; a call that names none is refused
 * before anything else.
 * The run's owner record (core/runs.mjs's writeOwner: this server's pid,
 * `tool`, the time, `kept` — the tool's keep key — and not ended) is written
 * right after the mkdtemp, before anything else in the run dir.
 */
export function prepareClone({ cwd, log = () => {}, unit, tool, root, drop = [], agentFiles = null, dirs = ['tmp', 'out'], setup = null, kept = false }) {
  if (typeof tool !== 'string' || !tool) throw new Error('prepareClone: tool must name the calling tool (gemini_test, mistral_security_repro)');
  if (!Array.isArray(dirs)) throw new Error('prepareClone: dirs must be an array of directory names');
  for (const d of dirs) {
    if (!/^[a-z][a-z0-9-]*$/.test(d) || ['clone', 'head', 'dirty', 'ids', 'top', 'prefix', 'links'].includes(d)) {
      throw new Error(`prepareClone: dirs entry ${JSON.stringify(d)} is not a plain directory name, or collides with a key of the result`);
    }
  }
  const runDirs = dirs.includes('out') ? dirs : [...dirs, 'out'];
  const env = cloneGitEnv();
  let inside;
  try {
    inside = execFileSync('git', [...CLONE_CONFIG, '-C', cwd, 'rev-parse', '--is-inside-work-tree'], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 2000, env }).toString().trim();
  } catch (e) {
    inside = (e && e.stderr && e.stderr.toString().trim().split('\n')[0]) || (e && e.code) || 'failed';
  }
  if (inside !== 'true') {
    throw new Error(`${unit}: ${cwd} is not a git work tree (git rev-parse --is-inside-work-tree: ${inside}) — ${tool} clones its HEAD, so it needs one`);
  }
  const top = git([...CLONE_CONFIG, '-C', cwd, 'rev-parse', '--show-toplevel'], { env }).trim();
  const prefix = git([...CLONE_CONFIG, '-C', cwd, 'rev-parse', '--show-prefix'], { env }).replace(/\/?\n$/, '');
  // `root` as a function is called only now: a refused cwd has made nothing, and its refusal comes before the runs root's own.
  const runDir = realpathSync(mkdtempSync(join(typeof root === 'function' ? root() : root, 'run-')));
  try {
    // Who owns the run, before anything else is in it: a pass of another server's never takes a run whose owner lives.
    writeOwner(runDir, { tool, kept });
    const clone = join(runDir, 'clone');
    const made = Object.fromEntries(runDirs.map((d) => [d, join(runDir, d)]));
    for (const p of Object.values(made)) mkdirSync(p, { mode: 0o700 });
    // Asked before the clone is taken, in OUT, where its scratch git dir is gone again before any command runs.
    let dirty = true;
    try { dirty = uncommitted(top, made.out, env); } catch (e) {
      log(`${tool} could not read the state of the work tree ${top} — taken as uncommitted changes: ${(e && e.message) || e}`);
    }
    // git URL-decodes a file:// URL: a literal % in the path is sent as %25.
    git([...CLONE_CONFIG, 'clone', '--no-hardlinks', '--depth', '1', '--quiet', '--upload-pack', UPLOAD_PACK, `file://${top.replace(/%/g, '%25')}`, clone], { env: { ...env, GIT_ALLOW_PROTOCOL: 'file' }, timeout: 300_000 });
    // No remote and no reflog: either would name the work tree to a command in the clone — and the remote's section goes with it, UPLOAD_PACK included.
    git([...CLONE_CONFIG, '-C', clone, 'remote', 'remove', 'origin'], { env });
    rmSync(join(clone, '.git', 'logs'), { recursive: true, force: true });
    for (const p of drop) rmSync(join(clone, p), { recursive: true, force: true });
    // The drop is the unit's, not the model's: out of the index too, so it is never proposed as a patch.
    if (drop.length) git([...CLONE_CONFIG, '-C', clone, 'rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...drop], { env });
    if (setup) {
      const head = git([...CLONE_CONFIG, '-C', clone, 'rev-parse', '--short', 'HEAD'], { env }).trim();
      const r = setup({ clone, env, config: [...CLONE_CONFIG], head });
      if (r && typeof r.then === 'function') {
        r.then(null, () => {});
        throw new Error('prepareClone: setup must be synchronous — it returned a promise');
      }
    }
    // After setup, so what a patch adds goes too; before the .git copy, so the removal is in no diff.
    const taken = takeOut(clone, { env, config: CLONE_CONFIG, agentFiles });
    // The diff is taken against this copy of the fresh .git, in OUT, which no sandboxed command can read or write.
    cpSync(join(clone, '.git'), join(runDir, 'out', 'git'), { recursive: true });
    const head = git([...CLONE_CONFIG, '-C', clone, 'rev-parse', '--short', 'HEAD'], { env }).trim();
    const idOf = (p) => { const st = lstatSync(p); return { dev: st.dev, ino: st.ino }; };
    const ids = { clone: idOf(clone), ...Object.fromEntries(dirs.filter((d) => d !== 'out').map((d) => [d, idOf(made[d])])) };
    log(`${tool} clone of ${top} at ${head}${dirty ? ' (the work tree had uncommitted changes, not in the clone)' : ''}: ${clone} — LFS files are pointers, not content`);
    return { runDir, clone, ...made, head, dirty, ids, top, prefix, ...taken };
  } catch (e) {
    removeRun(runDir, { log, tool });
    throw e;
  }
}

/**
 * Every directory `run.ids` names (the clone, and each of prepareClone's dirs
 * but `out`) is still the one prepareClone made: lstat'ed (a link is a link), a
 * directory with the recorded `dev` and `ino`. Otherwise throws `message` — the
 * unit's git and chmod would run on whatever now stands at that path.
 * @param {{ids: Record<string, {dev: number, ino: number}>}} run prepareClone's result: a path under each key of `ids`
 * @param {string} message
 */
export function assertRun(run, message) {
  const same = (p, id) => {
    try {
      const st = lstatSync(p);
      return st.isDirectory() && st.dev === id.dev && st.ino === id.ino;
    } catch { return false; }
  };
  for (const [key, id] of Object.entries(run.ids)) {
    if (!same(run[key], id)) throw new Error(message);
  }
}

/**
 * A git call's bound in the diff: 60 s, or what is left before `deadline` (ms since the epoch) when that is less. A
 * deadline already reached starts no git: it throws, code ETIMEDOUT, as a call killed at its bound does. No deadline:
 * 60 s, as before.
 */
function callBound(deadline) {
  if (deadline === undefined || deadline === null) return 60_000;
  const left = deadline - Date.now();
  if (left <= 0) throw Object.assign(new Error('git: the deadline after the budget passed before the call'), { code: 'ETIMEDOUT' });
  return Math.min(60_000, left);
}

/**
 * What the run changed in the clone, as one `git diff` ('' when nothing):
 * the tracked files, and the untracked ones as new files (intent-to-add), a
 * symlink as its target path, never the bytes behind it. A repository the
 * model nested in the clone is not diffed: one `(nested repository <path> not
 * diffed)` line each, first, the path JSON-quoted when it holds a control
 * character. Past DIFF_CAP bytes the diff is cut at a line end and its last
 * line says so, naming `keepKey`. With `indexFile`, every git call of the diff
 * uses that index (GIT_INDEX_FILE) instead of the git dir's own: a scratch
 * path (absolute, outside the clone) core overwrites with a fresh copy of the
 * git dir's index before each diff, so the git dir's own index stays pristine
 * and one path serves every diff of a run. A run passes it on every diff or on
 * none: a diff without it writes its intent-to-add entries into the git dir's
 * own index. `exclude` names directories relative to the clone (no leading or
 * trailing `/`): an untracked path that is one of them or lies under one of
 * them is dropped before the intent-to-add and never enters the diff, whatever
 * any ignore file in the clone says (the model can write `.gitignore`).
 * `deadline`, when given, bounds every git call it makes (callBound).
 *
 * This runs outside the sandbox, so it reads nothing the model could have
 * written but the work tree itself: the git dir is `gitDir`, the copy
 * prepareClone kept in OUT — never the clone's own `.git`, where a planted
 * `core.fsmonitor` or filter would run here, unsandboxed — no system or
 * global config applies (no external diff, textconv or filter driver), and
 * submodules and nested repositories are never entered.
 */
export function cloneDiff(clone, gitDir = join(dirname(clone), 'out', 'git'), { keepKey = 'mistral.reproKeep', indexFile, exclude = [], deadline } = {}) {
  const { base, opts, nested } = markUntracked(clone, gitDir, { indexFile, exclude, deadline });
  const diff = gitRun([...base, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=all'], { ...opts, cap: DIFF_CAP, timeout: callBound(deadline) });
  const lines = [
    ...nested.map((p) => `(nested repository ${oneLine(p.replace(/\/+$/, ''))} not diffed)\n`),
    diff.text,
    ...(diff.truncated ? [`… diff truncated at 1 MB — set ${keepKey}=true to inspect the clone\n`] : []),
  ];
  return lines.join('');
}

/**
 * The paths the run changed in the clone, relative to it: what cloneDiff
 * diffs, as names — `git diff --name-only -z --no-renames` (a rename is both its
 * old and its new name) with cloneDiff's base args and env, after the same
 * preparation (`indexFile` seeded, untracked files under `exclude` dropped,
 * the rest marked intent-to-add). A repository the model nested in the clone
 * is not a name here: cloneDiff names it on its own line.
 * `deadline`, when given, bounds every git call it makes (callBound).
 * @returns {string[]}
 */
export function changedPaths(clone, gitDir, { indexFile, exclude = [], deadline } = {}) {
  const { base, opts } = markUntracked(clone, gitDir, { indexFile, exclude, deadline });
  return git([...base, 'diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all'], { ...opts, timeout: callBound(deadline) }).split('\0').filter(Boolean);
}

/**
 * Every untracked path in the clone, relative to it, **whatever any ignore rule
 * says**: `git ls-files --others -z` with cloneDiff's base args, env and
 * `indexFile` handling, without `--exclude-standard`, dropping only the paths
 * at or under an `exclude` directory. Why no ignore rule: a `.gitignore` the
 * model writes can ignore itself and everything else, so a listing that
 * honours it misses the very file that hides the rest from the diff.
 * `deadline`, when given, bounds every git call it makes (callBound).
 * @returns {string[]}
 */
export function untrackedPast(clone, gitDir, { indexFile, exclude = [], deadline } = {}) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  return git([...base, 'ls-files', '--others', '-z'], { ...opts, timeout: callBound(deadline) }).split('\0').filter((p) => p && !underAny(p, exclude));
}

/**
 * The untracked paths in the clone that git's ignore rules ignore, relative to
 * it: `git ls-files --others --ignored --exclude-standard --directory -z` with
 * cloneDiff's base args, env and `indexFile` handling — a directory ignored
 * whole is one entry ending in `/`, and an entry under another directory entry
 * is dropped. An entry at or under an `exclude` directory is left out; an
 * ignored directory that holds one is listed by what else it holds (its
 * entries read without following a link, a directory ending in `/`), so an
 * excluded directory is never named through its parent.
 * `deadline`, when given, bounds every git call it makes (callBound).
 * @returns {string[]}
 */
export function ignoredPast(clone, gitDir, { indexFile, exclude = [], deadline } = {}) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const listed = git([...base, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], { ...opts, timeout: callBound(deadline) }).split('\0').filter(Boolean);
  const holds = (dir) => exclude.some((e) => e.startsWith(`${dir}/`));
  const around = (dir) => readdirSync(join(clone, dir), { withFileTypes: true }).flatMap((d) => {
    const rel = `${dir}/${d.name}`;
    if (underAny(rel, exclude)) return [];
    if (holds(rel)) return around(rel);
    return [d.isDirectory() ? `${rel}/` : rel];
  });
  const entries = listed.flatMap((e) => {
    const p = e.replace(/\/+$/, '');
    if (underAny(p, exclude)) return [];
    return e.endsWith('/') && holds(p) ? around(p) : [e];
  });
  const dirs = entries.filter((e) => e.endsWith('/'));
  return entries.filter((e) => !dirs.some((d) => d !== e && e.startsWith(d)));
}

/**
 * The ignore rule that decides each of `paths` (relative to the clone, read
 * as they stand: a directory is lstat'ed as one), with cloneDiff's base args,
 * env and `indexFile` handling: `git check-ignore -v -z --stdin`, the index
 * consulted (a path git tracks, or a directory holding a tracked file, is not
 * ignored). A path whose deciding pattern is a negation (`!…`) is not ignored.
 * check-ignore refuses `--literal-pathspecs`, so each path goes in as `./<path>`:
 * a name opening with `:` is never read as pathspec magic.
 * `deadline`, when given, bounds every git call it makes (callBound).
 * @returns {Map<string, {source: string, pattern: string}>} the ignored paths only
 */
export function ignoreRules(clone, gitDir, { indexFile, paths, deadline }) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const rules = new Map();
  if (!paths.length) return rules;
  const args = [...base.filter((a) => a !== '--literal-pathspecs'), 'check-ignore', '-v', '-z', '--stdin'];
  const r = spawnSync('git', args, { ...opts, input: paths.map((p) => `./${p}`).join('\0'), timeout: callBound(deadline), maxBuffer: 64 * MB });
  // Exit 1: none of the paths is ignored.
  if (r.error || (r.status !== 0 && r.status !== 1)) {
    const err = r.stderr ? r.stderr.toString().trim() : '';
    const e = new Error(`git ${args.join(' ')}: ${err ? err.split('\n').slice(-2).join(' ') : (r.error && r.error.message) || `exit ${r.status}`}`);
    if (r.error && r.error.code) e.code = r.error.code;
    throw e;
  }
  const f = r.stdout.toString().split('\0');
  for (let i = 0; i + 3 < f.length; i += 4) {
    const [source, , pattern, path] = f.slice(i, i + 4);
    if (source && !pattern.startsWith('!')) rules.set(path.replace(/^\.\//, ''), { source, pattern });
  }
  return rules;
}

/** `p` is one of the `exclude` directories or lies under one. */
const underAny = (p, exclude) => exclude.some((e) => p === e || p.startsWith(e + '/'));

/**
 * The base args and options of every git call of the diff: `indexFile`, when
 * given, checked and seeded from the git dir's index.
 */
function diffSetup(clone, gitDir, indexFile) {
  const base = ['--git-dir', gitDir, '--work-tree', clone, '--literal-pathspecs', ...DIFF_CONFIG];
  const env = isolatedGitEnv();
  if (indexFile !== undefined) {
    if (typeof indexFile !== 'string' || !isAbsolute(indexFile)) throw new Error(`cloneDiff: indexFile must be an absolute path (got ${JSON.stringify(indexFile)})`);
    const at = resolve(indexFile);
    const root = resolve(clone);
    if (at === root || at.startsWith(root + sep)) throw new Error('cloneDiff: indexFile must lie outside the clone — the clone is the model\'s to write');
    if (at === resolve(gitDir, 'index')) throw new Error('cloneDiff: indexFile must not be the git dir\'s own index');
    // The scratch path is core's own: a lock a killed git left beside it, or a link standing at it, goes before the fresh copy.
    for (const p of [indexFile, `${indexFile}.lock`]) rmSync(p, { force: true });
    copyFileSync(join(gitDir, 'index'), indexFile);
    env.GIT_INDEX_FILE = indexFile;
  }
  return { base, opts: { cwd: clone, env } };
}

/**
 * What cloneDiff and changedPaths do before their diff: `indexFile` checked and
 * seeded from the git dir's index, the untracked files listed, those under an
 * `exclude` directory dropped, a nested repository's set aside (returned as
 * `nested`), the rest marked intent-to-add.
 */
function markUntracked(clone, gitDir, { indexFile, exclude, deadline }) {
  const { base, opts } = diffSetup(clone, gitDir, indexFile);
  const untracked = git([...base, 'ls-files', '--others', '--exclude-standard', '-z'], { ...opts, timeout: callBound(deadline) }).split('\0').filter((p) => p && !underAny(p, exclude));
  const nested = untracked.filter((p) => inNestedRepo(clone, p));
  const plain = untracked.filter((p) => !nested.includes(p));
  if (plain.length) git([...base, 'add', '--intent-to-add', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opts, input: plain.join('\0'), timeout: callBound(deadline) });
  return { base, opts, nested };
}

/** `p` gone, never followed: rmdir, or unlink when a link or a file stands there; absent is gone. Throws otherwise (a directory not empty). */
function removeEntry(p) {
  try { rmdirSync(p); } catch (e) {
    if (e && e.code === 'ENOENT') return;
    if (e && e.code === 'ENOTDIR') { unlinkSync(p); return; }
    throw e;
  }
}

/**
 * The run dir once its `dirs` are emptied: each of `dirs` only when empty, then OUT (no command can write it)
 * recursively — last, so a second attempt still has what its profiles read there (gemini_test's profile A file, the
 * out dir profile B resolves) — then the owner record and the run dir, which must be empty.
 */
function removeEmptied(runDir, dirs) {
  for (const d of dirs) removeEntry(join(runDir, d));
  rmSync(join(runDir, 'out'), { recursive: true, force: true });
  removeEntry(join(runDir, OWNER_TEMP));
  removeEntry(join(runDir, OWNER_FILE));
  removeEntry(runDir);
}

/**
 * The run's directory, clone and all; never throws. A run a model command
 * touched passes `clear` (the unit's removal of the contents of `dirs`, under
 * its sandbox): the unit's code itself removes only the `dirs` once empty,
 * then OUT and the owner record — it never walks a directory a command could
 * still write. When that
 * fails (a directory the model left mode 000, which rm cannot enter), `fix`
 * runs and the removal is tried once more; what still stands is one log line.
 * Without `clear` (no command ran: prepareClone's own failure) the run dir is
 * removed in one recursive pass.
 * `tool`, the calling tool's name, opens that line; without one the line opens
 * `run dir not removed:`.
 * @param {string} runDir
 * @param {{log?: (line: string) => void, fix?: (() => void) | null, clear?: (() => void) | null, dirs?: string[], tool?: string}} [opts]
 * @returns {boolean} true when the directory is gone
 */
export function removeRun(runDir, { log = () => {}, fix = null, clear = null, dirs = ['clone', 'tmp'], tool = '' } = {}) {
  const remove = clear ? () => { clear(); removeEmptied(runDir, dirs); } : () => rmSync(runDir, { recursive: true, force: true });
  try { remove(); return true; } catch { /* fixed, then once more */ }
  if (fix) fix();
  try {
    remove();
    return true;
  } catch (e) {
    log(`${tool ? `${tool} ` : ''}run dir not removed: ${runDir} — ${(e && e.message) || e}`);
    return false;
  }
}

const MODEL_WRITTEN = '> (model-written, not the adapter\'s) ';

/**
 * A run of what a line may open with that a reader does not see, or sees as
 * blank: an ANSI CSI or OSC sequence (7- or 8-bit), a Unicode space separator,
 * U+2028, U+2029, a format character (zero-width, bidi, BOM, word joiner…), or
 * a C0, DEL or C1 control other than LF. Sticky: matched at a line's start.
 */
const LEADING_UNSEEN = /(?:(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|(?:\u001b\]|\u009d)[^\u0007\u001b\u009c\n]*(?:\u0007|\u001b\\|\u009c)|[\p{Zs}\u{2028}\u{2029}\p{Cf}\u0000-\u0009\u000b-\u001f\u007f-\u009f])+/uy;

/**
 * `text` with the model-written prefix put at the start of every line that
 * opens with a LEADING_UNSEEN run holding more than spaces and tabs and, past
 * that run, matches `source` (a regex source anchored with `^`, read with
 * `flags` within that line and the next: a setext underline is the most it
 * looks ahead). Line starts are those of a multiline `^`. The pass after the
 * plain replace, so a line with no such run comes out exactly as that left it.
 */
function markUnseenLed(text, source, flags) {
  const re = new RegExp(source, `${flags}y`);
  let out = '';
  let last = 0;
  let covered = 0;
  for (let pos = 0; pos < text.length; pos++) {
    if (pos > 0 && !'\n\r\u{2028}\u{2029}'.includes(text[pos - 1])) continue;
    if (pos < covered) continue;
    LEADING_UNSEEN.lastIndex = pos;
    const lead = LEADING_UNSEEN.exec(text);
    if (!lead || /^[ \t]*$/.test(lead[0])) continue;
    const from = pos + lead[0].length;
    const eol = text.indexOf('\n', from);
    const next = eol < 0 ? -1 : text.indexOf('\n', eol + 1);
    re.lastIndex = 0;
    if (!re.test(text.slice(from, next < 0 ? text.length : next))) continue;
    out += text.slice(last, pos) + MODEL_WRITTEN;
    last = pos;
    covered = pos + lead[0].length;
  }
  return out + text.slice(last);
}

/** `text` with every match of `source` (read per line with `flags`) marked model-written, also behind a LEADING_UNSEEN run. */
function markLines(text, source, flags) {
  return markUnseenLed(text.replace(new RegExp(source, `g${flags}`), (l) => MODEL_WRITTEN + l), source, flags);
}

/**
 * `text` with every heading of `headingName` (a regex source: the unit's
 * heading as a model may write it) marked model-written: ATX at any level, an
 * HTML `<h1>`–`<h6>`, or setext (a line opening with the name over a line of
 * `=` or `-`); any case, indent or spacing, and behind any run of invisible,
 * format, space or control characters or ANSI sequences (LEADING_UNSEEN).
 */
export function demoteHeadings(text, headingName) {
  const atx = String.raw`^[ \t]*(?:#+[ \t]*|<h[1-6](?:[ \t][^>\n]*)?>[ \t]*)${headingName}`;
  const setext = String.raw`^[ \t]*${headingName}[^\n]*(?=\n[ \t]{0,3}(?:=+|-+)[ \t]*$)`;
  return markLines(markLines(text, atx, 'im'), setext, 'im');
}

/** The longest run of `char` (a backtick or a tilde) in `text`. */
export const longestRun = (text, char) => (text.match(char === '`' ? /`+/g : /~+/g) || []).reduce((m, run) => Math.max(m, run.length), 0);

/**
 * The code fence a markdown reader still has open at the end of `text`, as `{ char }`, or null: a fence line is three
 * or more backticks or tildes after at most three spaces (a backtick one with no backtick behind it); the open fence
 * closes on a line of the same character, at least as long, with nothing else on it.
 */
function openFence(text) {
  let open = null;
  for (const line of text.split('\n')) {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!m) continue;
    const [char, length, rest] = [m[1][0], m[1].length, m[2]];
    if (!open) { if (char === '~' || !rest.includes('`')) open = { char, length }; }
    else if (char === open.char && length >= open.length && !rest.trim()) open = null;
  }
  return open;
}

/**
 * The model's answer made unable to pass for the unit's lines: its line ends
 * made LF (a CR alone ends a line for a renderer), then a line matching
 * `adapterLines` (a regex source, read per line: the lines only the unit
 * writes, its partial markers among them) and a heading of `headingName`
 * (demoteHeadings) get the model-written prefix at the line's start, also
 * when the line opens with a run of invisible, format, space or control
 * characters or ANSI sequences (LEADING_UNSEEN), and a code fence the answer
 * left open (backticks or tildes) is closed by one of its character, one
 * longer than the longest run of it in the answer, so nothing the unit
 * appends after it lands inside the model's block.
 */
export function neutraliseModelText(text, { headingName, adapterLines }) {
  const plain = String(text).replace(/\r\n?/g, '\n');
  const own = demoteHeadings(markLines(plain, adapterLines, 'm'), headingName);
  const open = openFence(own);
  return open ? `${own}\n${open.char.repeat(Math.max(3, longestRun(own, open.char) + 1))}` : own;
}

/**
 * The answer with the clone's diff appended under the unit's `heading`, or
 * the `unchanged` line when there is none. A heading of `headingName` already
 * in `text` is the model's: it is demoted on its own line, so the unit's is
 * the one heading left. The fence is longer than any backtick run in the
 * answer or the diff.
 */
export function appendDiff(text, diff, { heading, headingName, unchanged }) {
  const own = demoteHeadings(text, headingName);
  if (!diff) return `${own}\n\n${unchanged}`;
  const fence = '`'.repeat(Math.max(3, longestRun(`${own}\n${diff}`, '`') + 1));
  return `${own}\n\n${heading}\n\n${fence}diff\n${diff.replace(/\n$/, '')}\n${fence}`;
}
