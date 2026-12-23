// core/clone.mjs through its first caller, units/mistral/repro.mjs: what the lift into core (1.13.0)
// must keep of the order Mistral's prepareClone always had.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { prepareClone } from '../units/mistral/repro.mjs';
import * as core from '../core/clone.mjs';

test('a cwd that is no git work tree is refused before the runs root is made, and that refusal wins over a broken runs root', () => {
  const real = realpathSync(mkdtempSync(join(tmpdir(), 'clone-order-')));
  const saved = process.env.TMPDIR;
  try {
    process.env.TMPDIR = real;
    const plain = join(real, 'plain');
    mkdirSync(plain);
    const refused = (e) => /^mistral: .*plain is not a git work tree/.test(e.message);
    assert.throws(() => prepareClone({ cwd: plain }), refused);
    assert.deepEqual(readdirSync(real), ['plain'], 'the refusal made nothing under the temp root');
    symlinkSync(plain, join(real, 'omelette-mistral-repro'));
    assert.throws(() => prepareClone({ cwd: plain }), refused);
  } finally {
    if (saved === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = saved;
    rmSync(real, { recursive: true, force: true });
  }
});

// The fix round of T4: four calls a second caller of core/clone.mjs makes naturally, each once silently wrong.
const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const GENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: GENV, timeout: 20_000 }).toString();
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'clone-fix-')));
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'clone-runs-')));
after(() => { rmSync(BASE, { recursive: true, force: true }); rmSync(ROOT, { recursive: true, force: true }); });
let n = 0;
/** A committed repository holding README.md and b.txt. */
function committed() {
  const dir = join(BASE, `repo-${n++}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  writeFileSync(join(dir, 'README.md'), 'one\n');
  writeFileSync(join(dir, 'b.txt'), 'b\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}
const open = (cwd, extra = {}) => core.prepareClone({ cwd, unit: 'gemini', tool: 'gemini_test', root: ROOT, ...extra });
const runs = () => readdirSync(ROOT).filter((e) => e.startsWith('run-'));
const gitDirOf = (run) => join(run.runDir, 'out', 'git');

test('cloneDiff with indexFile: a path that does not exist yet names only what changed', () => {
  const run = open(committed());
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  const d = core.cloneDiff(run.clone, gitDirOf(run), { indexFile: join(BASE, `index-${n++}`) });
  assert.match(d, /^\+\+\+ b\/new\.txt$/m);
  assert.doesNotMatch(d, /b\/README\.md\nnew file/);
  assert.doesNotMatch(d, /b\/b\.txt\nnew file/);
});

test('cloneDiff with indexFile: reused after an untracked file is deleted, the next diff has no phantom deletion', () => {
  const run = open(committed());
  const indexFile = join(BASE, `index-${n++}`);
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  assert.match(core.cloneDiff(run.clone, gitDirOf(run), { indexFile }), /^\+\+\+ b\/new\.txt$/m);
  rmSync(join(run.clone, 'new.txt'));
  const again = core.cloneDiff(run.clone, gitDirOf(run), { indexFile });
  assert.doesNotMatch(again, /deleted file/);
  assert.equal(again, '');
});

test('cloneDiff refuses a relative indexFile and one inside the clone', () => {
  const run = open(committed());
  assert.throws(() => core.cloneDiff(run.clone, gitDirOf(run), { indexFile: 'idx' }), (e) => e.message === 'cloneDiff: indexFile must be an absolute path (got "idx")');
  const inside = 'cloneDiff: indexFile must lie outside the clone — the clone is the model\'s to write';
  assert.throws(() => core.cloneDiff(run.clone, gitDirOf(run), { indexFile: join(run.clone, 'idx') }), (e) => e.message === inside);
  assert.throws(() => core.cloneDiff(run.clone, gitDirOf(run), { indexFile: run.clone }), (e) => e.message === inside);
});

test('prepareClone makes out 0700 whether or not dirs names it', () => {
  const run = open(committed(), { dirs: ['tmp', 'home'] });
  for (const d of ['out', 'home']) {
    assert.equal(run[d], join(run.runDir, d));
    assert.equal(lstatSync(run[d]).mode & 0o777, 0o700, d);
  }
  assert.deepEqual(Object.keys(run.ids), ['clone', 'tmp', 'home']);
});

test('prepareClone refuses a dirs entry that is no plain name or is a key of the result', () => {
  const src = committed();
  const before = runs();
  for (const d of ['head', 'a/b', '..', 'Tmp']) {
    const message = `prepareClone: dirs entry ${JSON.stringify(d)} is not a plain directory name, or collides with a key of the result`;
    assert.throws(() => open(src, { dirs: ['tmp', d] }), (e) => e.message === message, d);
  }
  assert.deepEqual(runs(), before, 'no run is left under the root');
});

test('setup is handed the clone, the env, CLONE_CONFIG and the work tree\'s head; the result\'s head names what it committed', () => {
  const src = committed();
  const seen = {};
  const run = open(src, {
    setup: ({ clone, env, config, head }) => {
      Object.assign(seen, { config, head });
      writeFileSync(join(clone, 'setup.txt'), 'made by setup\n');
      const g = (...a) => execFileSync('git', [...config, '-c', 'user.name=t', '-c', 'user.email=t@t', '-C', clone, ...a], { stdio: 'pipe', env, timeout: 20_000 });
      g('add', 'setup.txt');
      g('commit', '-qm', 'setup');
    },
  });
  assert.equal(seen.head, gitIn(src, 'rev-parse', '--short', 'HEAD').trim());
  assert.deepEqual(seen.config, core.CLONE_CONFIG);
  assert.notEqual(run.head, seen.head);
  assert.equal(run.head, gitIn(run.clone, 'rev-parse', '--short', 'HEAD').trim());
});

test('an async setup is refused and leaves no run', () => {
  const src = committed();
  const before = runs();
  assert.throws(() => open(src, { setup: async () => { throw new Error('late'); } }), /setup must be synchronous/);
  assert.deepEqual(runs(), before);
});

// Debt U5: a copy that could not be made is removed, and what that removal leaves was said nowhere.
test('a copy that failed and cannot be removed is one log line naming the run and the tool', { skip: process.getuid?.() === 0 && 'root removes it' }, () => {
  const logs = [];
  let shut;
  try {
    assert.throws(() => open(committed(), {
      log: (l) => logs.push(l),
      setup: ({ clone }) => {
        shut = join(clone, 'shut');
        mkdirSync(shut);
        writeFileSync(join(shut, 'a.txt'), 'a\n');
        chmodSync(shut, 0o500);
        throw new Error('the patch does not apply');
      },
    }), { message: 'the patch does not apply' });
    assert.equal(logs.length, 1, logs.join('\n'));
    assert.ok(logs[0].startsWith(`gemini_test run dir not removed: ${dirname(dirname(shut))} — `), logs[0]);
  } finally {
    chmodSync(shut, 0o700);
    rmSync(dirname(dirname(shut)), { recursive: true, force: true });
  }
});

test('cloneDiff with indexFile: a lock or a link left at the scratch path neither stops nor redirects the next diff', () => {
  const run = open(committed());
  const indexFile = join(BASE, `index-${n++}`);
  writeFileSync(join(run.clone, 'new.txt'), 'new\n');
  writeFileSync(`${indexFile}.lock`, '');
  assert.match(core.cloneDiff(run.clone, gitDirOf(run), { indexFile }), /^\+\+\+ b\/new\.txt$/m);
  rmSync(indexFile);
  symlinkSync(join(run.clone, 'planted'), indexFile);
  assert.match(core.cloneDiff(run.clone, gitDirOf(run), { indexFile }), /^\+\+\+ b\/new\.txt$/m);
  assert.equal(existsSync(join(run.clone, 'planted')), false, 'nothing was written through the link');
  assert.equal(lstatSync(indexFile).isSymbolicLink(), false);
});

test('cloneDiff refuses the git dir\'s own index and an empty indexFile', () => {
  const run = open(committed());
  const own = 'cloneDiff: indexFile must not be the git dir\'s own index';
  assert.throws(() => core.cloneDiff(run.clone, gitDirOf(run), { indexFile: join(gitDirOf(run), 'index') }), (e) => e.message === own);
  assert.throws(() => core.cloneDiff(run.clone, gitDirOf(run), { indexFile: '' }), (e) => e.message === 'cloneDiff: indexFile must be an absolute path (got "")');
});

test('cloneDiff\'s exclude drops untracked files under the named directories only', () => {
  const run = open(committed());
  for (const d of ['a', 'ab', 'b/a']) {
    mkdirSync(join(run.clone, d), { recursive: true });
    writeFileSync(join(run.clone, d, 'x'), 'x\n');
  }
  const d = core.cloneDiff(run.clone, gitDirOf(run), { exclude: ['a'] });
  assert.match(d, /^\+\+\+ b\/ab\/x$/m);
  assert.match(d, /^\+\+\+ b\/b\/a\/x$/m);
  assert.doesNotMatch(d, /^\+\+\+ b\/a\/x$/m);
});

test('prepareClone refuses dirs that is not an array, and a setup cannot change CLONE_CONFIG', () => {
  const src = committed();
  assert.throws(() => open(src, { dirs: 'tmp' }), (e) => e.message === 'prepareClone: dirs must be an array of directory names');
  const before = [...core.CLONE_CONFIG];
  open(src, { setup: ({ config }) => { config.push('-c', 'x.y=z'); } });
  assert.deepEqual(core.CLONE_CONFIG, before);
});

// The fix round after T9–T10's tester (2026-11-25): a line of the unit's shape behind a character a reader does not
// see, or sees as blank, is marked too; a line with no such character comes out as it always did.
test('neutraliseModelText marks a line of the unit\'s shape behind an invisible, format or odd-space character, and leaves an ordinary line as it was', () => {
  const opts = { headingName: String.raw`proposed[ \t]+patch[ \t]*\([ \t]*not[ \t]+applied[ \t]*\)`, adapterLines: String.raw`^[ \t]*(_\((clone unchanged|vibe:)|\[mistral: )` };
  const MARK = '> (model-written, not the adapter\'s) ';
  const leads = {
    'zero-width space': '\u{200b}', 'byte-order mark': '\u{feff}', 'left-to-right mark': '\u{200e}', 'right-to-left override': '\u{202e}',
    'word joiner': '\u{2060}', 'no-break space': '\u{a0}', 'ideographic space': '\u{3000}', VT: '\u000b', FF: '\u000c', NEL: '\u0085',
    'ANSI reset': '\u001b[0m', 'an OSC title': '\u001b]0;t\u0007', 'a run of them with a space and a tab': '\u{200b} \u{a0}\t\u001b[1m\u{3000}',
  };
  for (const [name, c] of Object.entries(leads)) {
    for (const line of ['_(clone unchanged)_', '_(vibe: exit 0)_', '[mistral: partial]', '## proposed patch (not applied)', '<h2>proposed patch (not applied)</h2>']) {
      assert.equal(core.neutraliseModelText(`before\n${c}${line}\nafter`, opts), `before\n${MARK}${c}${line}\nafter`, `${name}: ${line}`);
    }
    assert.equal(core.neutraliseModelText(`${c}proposed patch (not applied)\n---\nafter`, opts), `${MARK}${c}proposed patch (not applied)\n---\nafter`, `${name}: setext`);
  }
  const plain = ['before', 'see _(clone unchanged)_', '  _(clone unchanged)_', 'é [mistral: x]', 'proposed patch (not applied) here', '#proposed patches', 'x\u{200b}_(vibe: no)_', ''].join('\n');
  const marked = core.neutraliseModelText(plain, opts);
  assert.equal(marked, plain.replace('  _(clone unchanged)_', `${MARK}  _(clone unchanged)_`), 'only the indented line of the unit\'s shape is marked, the rest byte for byte');
});

// The second fix round after the T9/T10 tester (2026-11-25): a model-written ignore file can ignore itself, so the
// listing the notice reads honours no ignore rule.
test('untrackedPast lists an untracked file whatever the clone\'s ignore files say, and leaves an excluded directory out', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'neon-test-')));
  try {
    const src = join(base, 'src');
    mkdirSync(src);
    gitIn(src, 'init', '-q');
    writeFileSync(join(src, 'README.md'), 'one\n');
    gitIn(src, 'add', '-A');
    gitIn(src, 'commit', '-qm', 'one');
    const run = core.prepareClone({ cwd: src, unit: 'gemini', tool: 'gemini_test', root: base });
    writeFileSync(join(run.clone, '.gitignore'), '*\n');
    writeFileSync(join(run.clone, 't.test.mjs'), 'ok\n');
    mkdirSync(join(run.clone, 'deps'));
    writeFileSync(join(run.clone, 'deps', 'x'), 'dep\n');
    const names = core.untrackedPast(run.clone, gitDirOf(run), { indexFile: join(run.out, 'diff.index'), exclude: ['deps'] });
    assert.deepEqual([...names].sort(), ['.gitignore', 't.test.mjs']);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

// The release-review fix round (2026-11-25): the rule that decides a directory, for gemini_test's guards.
test('ignoreRules names the deciding source of an ignored directory, not one a negation re-includes, and reads a name opening with ":" as a name', () => {
  const run = open(committed());
  writeFileSync(join(run.clone, '.gitignore'), 'cache/\n:odd/\nkeep/\n!keep/\n');
  for (const d of ['cache', ':odd', 'keep', 'plain']) mkdirSync(join(run.clone, d));
  const rules = core.ignoreRules(run.clone, gitDirOf(run), { indexFile: join(BASE, `index-${n++}`), paths: ['cache', ':odd', 'keep', 'plain'] });
  assert.deepEqual([...rules.entries()], [['cache', { source: '.gitignore', pattern: 'cache/' }], [':odd', { source: '.gitignore', pattern: ':odd/' }]]);
  assert.equal(core.ignoreRules(run.clone, gitDirOf(run), { paths: [] }).size, 0, 'no path: no git call');
});

// Found on CI (2026-11-25): git 2.47+ starts a detached `git maintenance run --auto` after a commit, older gits a
// `git gc --auto`; it worked in the clone's .git while prepareClone copied it. git's own trace is the evidence.
test('a commit made with CLONE_CONFIG starts no gc and no maintenance, and one made without it starts one', () => {
  const spawned = (config) => {
    const dir = committed();
    writeFileSync(join(dir, 'more.txt'), 'more\n');
    gitIn(dir, 'add', '-A');
    const r = spawnSync('git', [...config, '-C', dir, 'commit', '-qm', 'two'], { env: { ...GENV, GIT_TRACE: '1' }, encoding: 'utf8', timeout: 20_000 });
    assert.equal(r.status, 0, r.stderr);
    return (r.stderr.match(/run_command: git (gc|maintenance)\b/g) || []).length;
  };
  assert.equal(spawned(core.CLONE_CONFIG), 0);
  assert.equal(spawned([]), 1, 'the control: this git starts one without the flags');
});

// honest-runs B: the clone's messages name the tool that called it, never «repro» under gemini_test.
test('prepareClone names the calling tool in its refusal and its log line and refuses a call that names none; removeRun names it when given', () => {
  const plain = join(BASE, `plain-${n++}`);
  mkdirSync(plain);
  assert.throws(() => core.prepareClone({ cwd: plain, unit: 'gemini', root: ROOT }), { message: 'prepareClone: tool must name the calling tool (gemini_test, mistral_security_repro)' });
  assert.throws(() => core.prepareClone({ cwd: plain, unit: 'gemini', tool: 'gemini_test', root: ROOT }),
    (e) => e.message.startsWith(`gemini: ${plain} is not a git work tree (`) && e.message.endsWith(' — gemini_test clones its HEAD, so it needs one'));
  const src = committed();
  const logs = [];
  const run = core.prepareClone({ cwd: src, unit: 'gemini', tool: 'gemini_test', root: ROOT, log: (l) => logs.push(l) });
  assert.ok(logs.some((l) => l.startsWith(`gemini_test clone of ${realpathSync(src)} at `)), logs.join('\n'));
  const removal = [];
  assert.equal(core.removeRun(run.runDir, { log: (l) => removal.push(l), clear: () => {}, tool: 'gemini_test' }), false, 'the clone is not empty');
  assert.ok(removal[0].startsWith(`gemini_test run dir not removed: ${run.runDir} — `), removal[0]);
  assert.equal(core.removeRun(run.runDir), true);
});

// orphans F: the unit's git takes nothing GIT_* from the server's environment — every name, not a list. Audit 3, task H:
// and nothing outside the allowlist (OMELETTE_SERVER_ONLY reached git until then).
test("isolatedGitEnv drops every GIT_* name of the server's environment, the billing keys and what the allowlist does not name, and sets its three; cloneGitEnv adds the LFS one", () => {
  const vars = {
    GIT_DIR: '/elsewhere/.git', GIT_INDEX_FILE: '/elsewhere/index', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'filter.x.clean',
    GIT_CONFIG_VALUE_0: 'touch /elsewhere/x', GIT_CONFIG_PARAMETERS: "'core.pager'='x'", GIT_ATTRIBUTES_FILE: '/elsewhere/attributes',
    GIT_EXEC_PATH: '/elsewhere/libexec', MISTRAL_API_KEY: 'sk-x', OMELETTE_SERVER_ONLY: 'kept',
  };
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  let env;
  let clone;
  try {
    env = core.isolatedGitEnv();
    clone = core.cloneGitEnv();
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.deepEqual(Object.keys(env).filter((k) => k.startsWith('GIT_')).sort(), ['GIT_ALLOW_PROTOCOL', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM']);
  assert.equal(env.GIT_ALLOW_PROTOCOL, '', 'no transport');
  assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
  assert.equal(env.GIT_CONFIG_GLOBAL, '/dev/null');
  assert.equal('MISTRAL_API_KEY' in env, false);
  assert.equal('OMELETTE_SERVER_ONLY' in env, false);
  assert.deepEqual(Object.keys(clone).filter((k) => k.startsWith('GIT_')).sort(), ['GIT_ALLOW_PROTOCOL', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_LFS_SKIP_SMUDGE']);
});

// orphans F, measured on git 2.38.1 and 2.54.0: a clean filter defined through GIT_CONFIG_COUNT for a repository whose
// .gitattributes names it ran in the work tree's status and in the clone's diff, outside every sandbox.
test("a clean filter the server's environment defines through GIT_CONFIG_COUNT runs in neither the work tree's status nor the clone's diff", () => {
  const dir = committed();
  writeFileSync(join(dir, '.gitattributes'), '*.txt filter=x\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'attributes');
  writeFileSync(join(dir, 'b.txt'), 'changed in the work tree\n');
  const marker = join(BASE, `filter-ran-${n++}`);
  const vars = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'filter.x.clean', GIT_CONFIG_VALUE_0: `touch '${marker}'; cat` };
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  try {
    const run = open(dir);
    writeFileSync(join(run.clone, 'b.txt'), 'changed in the clone\n');
    assert.match(core.cloneDiff(run.clone, gitDirOf(run)), /^\+changed in the clone$/m);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.equal(existsSync(marker), false, 'the filter ran');
});

// docs/SECURITY.md: the unit never writes into a project on its own. A plain `git status` refreshes the index and rewrites it.
test("prepareClone leaves the work tree's index byte for byte, also when a tracked file's stat data is stale", () => {
  const dir = committed();
  const later = new Date(Date.now() + 60_000);
  utimesSync(join(dir, 'b.txt'), later, later);
  const index = join(dir, '.git', 'index');
  const before = readFileSync(index);
  const run = open(dir);
  assert.equal(run.dirty, false, 'a stale stat is not a change');
  assert.ok(readFileSync(index).equals(before), "the work tree's .git/index was rewritten");
  assert.deepEqual(readdirSync(join(dir, '.git')).filter((e) => e.endsWith('.lock')), []);
});

// Debt U2: a link under an agent's config name was a way past both profiles' write deny, which matches the path a write
// lands on. The copy holds none, and neither the diff nor the changed names say so.
/** A committed repository of `files`: path → content, or `{ link }`. */
function committedWith(files) {
  const dir = committed();
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p)); else writeFileSync(join(dir, p), c);
  }
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'files');
  return dir;
}
const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
/** The run's diff and names, as a unit takes them. */
const changesOf = (run) => {
  const o = { indexFile: join(run.runDir, 'out', 'diff.index') };
  return { diff: core.cloneDiff(run.clone, gitDirOf(run), o), names: core.changedPaths(run.clone, gitDirOf(run), o) };
};
/** The volume the rows run on reads a name in any case. */
const FOLDS = (() => { writeFileSync(join(BASE, 'fold'), ''); return existsSync(join(BASE, 'FOLD')); })();

test('prepareClone takes every link at or under an agent config name out of the clone, following none, and no diff shows it', () => {
  const outside = join(BASE, `outside-${n++}`);
  mkdirSync(outside);
  writeFileSync(join(outside, 'kept.txt'), 'the operator\'s\n');
  symlinkSync('kept.txt', join(outside, 'inner'));
  const src = committedWith({
    'skills/a.md': 'a\n', 'docs/skills': { link: '../skills' }, '.agents-notes': { link: 'skills' },
    '.agents/rules.md': 'rules\n', '.agents/skills': { link: '../skills' }, '.agents/deep/er/out': { link: outside }, '.agents/gone': { link: 'nowhere' },
    '.gemini': { link: 'skills' }, '.antigravity/[a]*': { link: '../b.txt' }, '.antigravity/a': 'matched by [a]* as a glob\n',
    '.agent': { link: outside }, '_agents/x': { link: '../skills' }, _agent: { link: 'b.txt' },
  });
  const run = open(src);
  assert.deepEqual(run.links, ['.agent', '.agents/deep/er/out', '.agents/gone', '.agents/skills', '.antigravity/[a]*', '.gemini', '_agent', '_agents/x']);
  for (const p of run.links) assert.equal(isLink(join(run.clone, p)), false, p);
  assert.deepEqual(readdirSync(outside).sort(), ['inner', 'kept.txt']);
  assert.equal(isLink(join(src, '.gemini')) && isLink(join(src, '.agents', 'skills')), true, 'the work tree keeps its links');
  assert.equal(readFileSync(join(run.clone, '.agents', 'rules.md'), 'utf8'), 'rules\n');
  assert.equal(readFileSync(join(run.clone, '.antigravity', 'a'), 'utf8'), 'matched by [a]* as a glob\n');
  assert.equal(isLink(join(run.clone, 'docs', 'skills')) && isLink(join(run.clone, '.agents-notes')), true, 'a link elsewhere stays');
  assert.deepEqual(changesOf(run), { diff: '', names: [] });
  // A fix behind the link lands, at the file's own path, and is all the diff holds.
  writeFileSync(join(run.clone, 'skills', 'a.md'), 'fixed\n');
  const { diff, names } = changesOf(run);
  assert.deepEqual(names, ['skills/a.md']);
  assert.deepEqual(diff.match(/^diff --git .*$/gm), ['diff --git a/skills/a.md b/skills/a.md']);
});

test('prepareClone finds a config name the volume reads in another case or fold, and every index entry of the link it removes', { skip: !FOLDS }, () => {
  // U+017F, the long s, folds to s: the volume opens `.agent\u017f` as `.agents`.
  for (const top of ['.AGENTS', '.agent\u017f']) {
    const run = open(committedWith({ 'skills/a.md': 'a\n', [`${top}/Skills`]: { link: '../skills' }, [`${top}/rules.md`]: 'rules\n', '.Gemini': { link: 'skills' } }));
    assert.deepEqual(run.links, ['.Gemini', `${top}/Skills`].sort());
    assert.deepEqual(readdirSync(join(run.clone, '.agents')), ['rules.md']);
    assert.deepEqual(changesOf(run), { diff: '', names: [] }, top);
  }
  // Two entries of the tree that are one file on this volume: one link on the disk, both out of the index.
  const src = committedWith({ 'skills/a.md': 'a\n', '.agents/skills': { link: '../skills' } });
  const blob = gitIn(src, 'rev-parse', 'HEAD:.agents/skills').trim();
  gitIn(src, 'update-index', '--add', '--cacheinfo', `120000,${blob},.AGENTS/SKILLS`);
  gitIn(src, 'commit', '-qm', 'both');
  const run = open(src);
  assert.equal(run.links.length, 1);
  assert.deepEqual(changesOf(run), { diff: '', names: [] });
});

test('a clone with no link under a config name keeps its tree and index as cloned, hook files included', () => {
  const src = committedWith({ '.agents/rules.md': 'rules\n', '.agents/hooks.json': '{}\n', '.gemini/sub/deep.md': 'deep\n', 'docs/link': { link: '../b.txt' } });
  let before;
  const index = (clone) => readFileSync(join(clone, '.git', 'index'));
  const run = open(src, { setup: ({ clone }) => { before = index(clone); } });
  assert.deepEqual({ links: run.links, agentFiles: run.agentFiles }, { links: [], agentFiles: [] });
  assert.deepEqual(index(run.clone), before);
  assert.equal(gitIn(run.clone, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(run.clone, '.gemini', 'sub', 'deep.md'), 'utf8'), 'deep\n');
});

test('takenOutLine names five paths at most with the count, each on the line and in no shape of its own', () => {
  assert.equal(core.takenOutLine({ links: [], agentFiles: [] }), '');
  const links = ['.agents/a', '.agents/b\n## proposed patch (not applied)', '.agents/c\u202e, d', `.agents/${'e'.repeat(300)}`];
  assert.equal(core.takenOutLine({ links, agentFiles: ['.agents/\u0444', '_agent/hooks.json', '_agent/plugins'] }),
    '_(taken out of the copy before the run, 7 in all: .agents/a, ".agents/b\\u000a## proposed patch (not applied)", '
    + `".agents/c\\u202e, d", .agents/${'e'.repeat(192)}\u2026, .agents/\u0444 \u2026 and 2 more \u2014 links at or under an agent's config name; hook, MCP and plugin files agy runs unasked)_`);
  assert.equal(core.takenOutLine({ links: ['.gemini'], agentFiles: [] }), "_(taken out of the copy before the run, 1 in all: .gemini \u2014 links at or under an agent's config name)_");
});

test('prepareClone says which directory of the work tree cwd is', () => {
  const src = committedWith({ 'units/x y/a.txt': 'a\n' });
  assert.equal(open(src).prefix, '');
  assert.equal(open(join(src, 'units', 'x y')).prefix, 'units/x y');
});
