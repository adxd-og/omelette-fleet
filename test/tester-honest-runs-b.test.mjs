// honest-runs B (second table, the two deps rows, the copy's path in a test tail), tested from the spec
// git show 376fc0a:docs/superpowers/specs/2026-12-09-honest-runs-design.md, section B, through findRunLink, checkDeps and gemini_test's real
// runtime (no seam but the stub spawn). Only rows the implementer's files do not already hold.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import gemini from '../units/gemini/adapter.mjs';
import { createUnitRuntime } from '../core/unit.mjs';
import { checkDeps, discardRun, findRunLink, prepareTestRun, testRunsRoot } from '../units/gemini/test-run.mjs';

const DARWIN = process.platform === 'darwin';
const REAL_BASE = realpathSync(mkdtempSync(join(tmpdir(), 'neon-test-')));
const BASE = REAL_BASE;
const SAVED_TMPDIR = process.env.TMPDIR;
process.env.TMPDIR = BASE;
const HOMES = DARWIN ? '/private/tmp' : REAL_BASE;
const homesMade = [];
const shut = [];
after(() => {
  if (SAVED_TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = SAVED_TMPDIR;
  for (const d of shut) { try { chmodSync(d, 0o755); } catch { /* gone */ } }
  for (const d of [...homesMade, REAL_BASE]) {
    spawnSync('/bin/chmod', ['-R', 'u+rwX', d], { timeout: 5_000, stdio: 'ignore' });
    rmSync(d, { recursive: true, force: true });
  }
});
const ROW = { timeout: 20_000, skip: !DARWIN };
const GIT_ROW = { timeout: 5_000 };

const ID = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const gitIn = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ...ID }, timeout: 5_000 }).toString();

let n = 0;
function writeTree(dir, tree) {
  for (const [p, c] of Object.entries(tree)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    if (typeof c === 'object') symlinkSync(c.link, join(dir, p)); else writeFileSync(join(dir, p), c);
  }
  return dir;
}
function workTree(files = {}) {
  const dir = join(REAL_BASE, `w${++n}`);
  mkdirSync(dir);
  gitIn(dir, 'init', '-q');
  writeTree(dir, { 'README.md': 'one\n', ...files });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'one');
  return dir;
}
const OPERATOR = join(REAL_BASE, 'operator');
mkdirSync(join(OPERATOR, 'Library', 'Keychains'), { recursive: true });
function openRun() {
  const work = workTree();
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(REAL_BASE, `p${++n}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  return prepareTestRun({ cwd: work, patch, home: OPERATOR });
}

// ---- findRunLink: the kind beside the link ----

// spec B, second table, row 4: «a landing that cannot be placed, or a stat that fails on the way».
test('findRunLink: a link into a directory that cannot be read, or leading through a missing component before a `..`, is of kind unplaced', GIT_ROW, () => {
  const run = openRun();
  const closed = join(REAL_BASE, `closed${++n}`);
  mkdirSync(join(closed, 'c'), { recursive: true });
  chmodSync(closed, 0);
  shut.push(closed);
  try {
    for (const target of [`${closed}/c`, `${closed}/c/d`, closed, 'missing/../README.md']) {
      symlinkSync(target, join(run.clone, 'lk'));
      assert.deepEqual(findRunLink(run), { link: 'lk', kind: 'unplaced' }, target);
      rmSync(join(run.clone, 'lk'));
    }
    // A closed directory's own file is not a finding, as before.
    writeFileSync(join(REAL_BASE, 'plain'), 'x');
    symlinkSync(join(REAL_BASE, 'plain'), join(run.clone, 'lk'));
    assert.deepEqual(findRunLink(run), {});
  } finally { chmodSync(closed, 0o755); discardRun(run); }
});

// spec B: «findRunLink returns the kind beside the link» — the kind is the returned link's own, whatever else is in the copy.
test('findRunLink: with links of every kind and harmless ones in the copy, the kind returned is the returned link\'s own', GIT_ROW, () => {
  const run = openRun();
  try {
    writeTree(run.clone, {
      'a/fine': { link: '../README.md' }, 'a/sys': { link: '/usr/bin' }, 'z/fine': { link: '../README.md' },
      'b/run': { link: join(run.runDir, 'out') },
      'c/anc': { link: dirname(run.runDir) },
      'd/unp': { link: 'missing/../README.md' },
    });
    const want = { 'b/run': 'run', 'c/anc': 'ancestor', 'd/unp': 'unplaced' };
    if (existsSync('/.vol')) { symlinkSync('/.vol', join(run.clone, 'e-vol')); want['e-vol'] = 'vol'; }
    // Take the findings away one at a time: each time the one returned names its own kind.
    for (let i = Object.keys(want).length; i > 0; i--) {
      const found = findRunLink(run);
      assert.equal(found.kind, want[found.link], JSON.stringify(found));
      rmSync(join(run.clone, found.link));
      delete want[found.link];
    }
    assert.deepEqual(findRunLink(run), {});
  } finally { discardRun(run); }
});

// ---- the refusal and the ending, character for character ----

const NO_DONE = { stdout: JSON.stringify({ status: 'SUCCESS', response: 'wrote a test', conversation_id: 'c-1', usage: { input_tokens: 5, output_tokens: 2 } }), stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
const isAgy = (o) => o.args.includes('--output-format');
const headerOf = (text) => text.split('\n')[0];

let tw = 0;
/**
 * A world over the real gemini unit, ctx.spawn stubbed. `files`: committed in HEAD (a `{ link }` value a symlink).
 * `onAgy(k, o)` runs inside agy's round k, `onTest(k, o)` returns what the test command of round k prints (a string)
 * or does something in its cwd. No seam in ctx.
 */
function world({ files = {}, onAgy = () => {}, onTest = () => '' } = {}) {
  const home = realpathSync(mkdtempSync(join(HOMES, 'neon-test-home-')));
  homesMade.push(home);
  const fleet = join(home, '.omelette');
  mkdirSync(fleet);
  mkdirSync(join(home, 'Library', 'Keychains'), { recursive: true });
  writeFileSync(join(fleet, 'fleet.config.json'), JSON.stringify({ units: { gemini: {} } }));
  const work = workTree(files);
  writeFileSync(join(work, 'README.md'), 'two\n');
  const patch = join(REAL_BASE, `tp${++tw}.patch`);
  writeFileSync(patch, gitIn(work, 'diff', 'HEAD'));
  const spawns = [];
  let k = 0;
  let t = 0;
  const unit = {
    ...gemini,
    tools: gemini.tools.map((tool) => (tool.name === 'gemini_test' ? {
      ...tool,
      run: (a, ctx) => tool.run(a, {
        ...ctx,
        spawn: async (o) => {
          spawns.push(o);
          if (isAgy(o)) {
            ++k;
            mkdirSync(join(o.cwd, 'test'), { recursive: true });
            writeFileSync(join(o.cwd, 'test', `r${k}.test.mjs`), `round ${k}\n`);
            onAgy(k, o);
            return NO_DONE;
          }
          const out = onTest(++t, o);
          if (typeof out === 'string' && out !== '') writeSync(o.outFd, out);
          return { stdout: '', stderr: '', code: 0, signal: null, killed: false, capped: false, cancelled: false };
        },
      }),
    } : tool)),
  };
  const rt = createUnitRuntime(unit, { env: { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: fleet, AGY_BIN: '/usr/bin/true' }, onResult: () => {} });
  const call = (args = {}) => {
    const put = { OMELETTE_ALLOW_REPRO: '1', HOME: home };
    const saved = Object.fromEntries(Object.keys(put).map((key) => [key, process.env[key]]));
    Object.assign(process.env, put);
    return rt.callTool('gemini_test', { prompt: 'test the README change', cwd: work, patch, testCommand: ['node', '--test', 'test/added.test.mjs'], ...args })
      .finally(() => { for (const [key, v] of Object.entries(saved)) { if (v === undefined) delete process.env[key]; else process.env[key] = v; } });
  };
  return { work, call, spawns };
}

const REFUSED_TAIL = ' — HEAD, the patch or a dependency copy holds it; agy is not run';
const KINDS = {
  run: (l) => `a link in the copy leads into the run's directory outside the copy: ${l}`,
  ancestor: (l) => `a link in the copy leads to a directory that holds the run's directory: ${l}`,
  vol: (l) => `a link in the copy leads into /.vol, which reaches any file by its id: ${l}`,
  unplaced: (l) => `a link in the copy leads where the check cannot follow (its target or a parent of it cannot be read): ${l} — remove the link`,
};

// spec B, second table: round 1 «ends — HEAD, the patch or a dependency copy holds it; agy is not run», every kind, a link in HEAD
// named with a quote, a newline and a comma (printed through nameList: JSON-quoted, the control character an escape), and the
// run-kind link as the one the table calls «today's».
test('round 1: each kind of link in HEAD refuses before any spawn in the table\'s words, the link name through nameList', ROW, async () => {
  const NAME = 'q"\nc,d';
  const QUOTED = '"q\\"\\u000ac,d"';
  const refusedFor = async (name, target) => {
    const w = world({ files: { [name]: { link: target } } });
    const r = await w.call();
    assert.equal(r.isError, true, r.text);
    assert.equal(w.spawns.length, 0, 'no spawn');
    return r.text;
  };
  assert.equal(await refusedFor(NAME, '../home'), 'Error: gemini_test: ' + KINDS.run(QUOTED) + REFUSED_TAIL);
  assert.equal(await refusedFor(NAME, '../..'), 'Error: gemini_test: ' + KINDS.ancestor(QUOTED) + REFUSED_TAIL);
  assert.equal(await refusedFor(NAME, 'missing/../README.md'), 'Error: gemini_test: ' + KINDS.unplaced(QUOTED) + REFUSED_TAIL);
  assert.equal(await refusedFor('plain', '../home/.gemini'), 'Error: gemini_test: ' + KINDS.run('plain') + REFUSED_TAIL);
});

// spec B, second table, «a later round's `— agy is not run again`»: every kind, planted by the test command of round 1 (found before
// agy's round 2) and by round 2's (found before round 3); no agy spawn after the finding. The link's name holds a quote and a tab.
test('a later round: each kind of link ends the call in the table\'s words with `— agy is not run again`, quoted name included', ROW, async () => {
  const NAME = 'x"\ty';
  const QUOTED = '"test/x\\"\\u0009y"';
  const cases = [
    ['run', () => '../../home', 1], ['ancestor', (o) => dirname(dirname(o.cwd)), 1], ['unplaced', () => 'missing/../README.md', 1],
    ['run', () => '../../home', 2], ['ancestor', () => '/', 2], ['vol', () => '/.vol', 2], ['unplaced', () => 'missing/../README.md', 2],
  ];
  for (const [kind, target, round] of cases) {
    if (kind === 'vol' && !existsSync('/.vol')) continue;
    const w = world({ onTest: (k, o) => { if (k === round) symlinkSync(target(o), join(o.cwd, 'test', NAME)); } });
    const r = await w.call();
    assert.equal(r.isError, undefined, r.text);
    assert.equal(w.spawns.filter(isAgy).length, round, `${kind}: no agy round after the finding`);
    const want = ` · ended: ${KINDS[kind](QUOTED)} \u{2014} agy is not run again · `;
    assert.ok(headerOf(r.text).includes(want), `${kind} round ${round}: ${headerOf(r.text)}`);
  }
});

// ---- the copy's path in a test tail ----

// spec B, last row: every round's tail is cut by cutCopyPath — followed by `/`, by nothing, after file://, inside brackets — and a
// round with no output stays `_(no output)_`; a name that only starts like the copy's path is no occurrence of it.
test('the copy\'s path is cut from every round\'s test tail; a round with no output stays empty', ROW, async () => {
  const clones = [];
  const w = world({
    onTest: (k, o) => {
      const c = o.cwd;
      clones.push(c);
      if (k === 1) return '';
      if (k === 2) return `at ${c}/test/r2.test.mjs:3:4\nurl file://${c}/test/r2.test.mjs#L5\nurl2 file://${c}/src/a.py#L9\n`;
      return `end ${c}\nend2 (${c})\nsibling ${c}-2/keep\ndeep ${c}/a/b/c.js\n`;
    },
  });
  const r = await w.call();
  assert.equal(r.isError, undefined, r.text);
  assert.equal(clones.length, 3, `three rounds: ${r.text}`);
  const text = r.text;
  const lines = text.split('\n');
  assert.equal(lines[lines.findIndex((l) => l.startsWith('round 1 · ')) + 1], '_(no output)_');
  assert.ok(text.includes('at test/r2.test.mjs:3:4\nurl test/r2.test.mjs#L5\nurl2 src/a.py#L9\n'), text);
  assert.ok(text.includes(`end .\nend2 (.)\nsibling ${clones[2]}-2/keep\ndeep a/b/c.js\n`), text);
  assert.equal(text.replace(`${clones[2]}-2/keep`, '').includes(clones[2]), false, text);
});

// ---- checkDeps through a linked parent ----

const TIME = { timeout: 3_000 };
const check = (top, deps) => checkDeps({ top, deps, root: testRunsRoot() });
const refusal = (entry, tail) => (e) => e.message === `gemini: deps entry ${JSON.stringify(entry)} ${tail}`;
const IN_TREE = 'is reached through a link — name the directory itself';
const OUTSIDE = 'resolves outside the work tree';

// spec B, deps rows: through a link that stays in the tree — the tree's root, two links, a link up and down again, a link whose
// target is ignored and one that is tracked — each is named as a link; one that leaves the tree is unchanged.
test('checkDeps: a parent that is a link resolving inside the tree is named as a link (to the root, through two links, up and back down); one resolving outside says so', TIME, () => {
  const out = join(REAL_BASE, `ext${++n}`);
  mkdirSync(join(out, 'm'), { recursive: true });
  const work = workTree({ '.gitignore': 'node_modules/\nvendor/\n', 'tracked/t.js': '1\n', 'sub/x': 'x\n' });
  // A sibling whose name only starts with the tree's path is outside it.
  mkdirSync(`${work}-sib/m`, { recursive: true });
  writeTree(work, {
    'node_modules/m/i.js': '1\n', 'vendor/v/i.js': '1\n',
    self: { link: '.' }, l1: { link: 'l2' }, l2: { link: 'node_modules' }, 'sub/up': { link: '..' },
    tr: { link: 'tracked' }, abs: { link: join(work, 'vendor') }, ext: { link: out }, 'sub/ext': { link: '../../' + out.split('/').pop() },
    gone: { link: 'nowhere' }, sib: { link: `${work}-sib` },
  });
  // Inside: the same refusal as before (a refusal), in the new words.
  for (const entry of ['self/node_modules', 'self/self/vendor/v', 'l1/m', 'sub/up/node_modules', 'sub/up/sub/up/vendor/v', 'abs/v', 'sub/up/tracked', 'self/node_modules/m']) {
    assert.throws(() => check(work, [entry]), refusal(entry, IN_TREE), entry);
  }
  // Outside: unchanged.
  for (const entry of ['ext/m', 'sub/ext/m', 'sib/m']) assert.throws(() => check(work, [entry]), refusal(entry, OUTSIDE), entry);
  // A missing target is not a directory, and the direct names are still taken.
  assert.throws(() => check(work, ['gone/m']), refusal('gone/m', 'is not a directory (a symlink is not followed)'));
  assert.deepEqual(check(work, ['node_modules/m', 'vendor']), ['node_modules/m', 'vendor']);
});
