/**
 * omelette-fleet :: test/tester-guard-pass-t6.test.mjs
 * The tester's pass over 1.16.0 T6 (the reviewer's fence, spec .omelette/specs/2026-12-13-guard-pass-design.md) and the
 * `modInstall` rider of T9. Driven through the rendered guard (PreToolUse events on stdin, exit 2 = refused) and through
 * `doctor` under a temporary HOME. Generated inputs, no shell is run: where a form is said to write somewhere, that was
 * probed in /bin/bash 3.2.57 and /bin/zsh 5.9 by the tester, and is the record.
 *
 * Tests titled `DEFECT` encode a form where a shell writes inside the project and the guard answers exit 0 for the
 * reviewer; they fail until the guard reads the form.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';
const BIN = join(import.meta.dirname, '..', 'bin', 'omelette-fleet.mjs');
const PKG_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-t6tester-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/** `<base>/proj` with .omelette/reports/ (holding other.md), src/a.js, notes.md; `<base>/out` beside it. */
function project() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t6tester-')));
  const dir = join(base, 'proj');
  const out = join(base, 'out');
  mkdirSync(join(dir, '.omelette', 'reports'), { recursive: true });
  mkdirSync(join(dir, 'src'));
  mkdirSync(out);
  writeFileSync(join(dir, 'src', 'a.js'), 'a\n');
  writeFileSync(join(dir, 'notes.md'), 'n\n');
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  writeFileSync(join(dir, '.omelette', 'reports', 'other.md'), 'o\n');
  writeFileSync(join(out, 'o.txt'), 'o\n');
  return { base, dir, out };
}

const eventOf = (cwd, { agent = 'omelette-reviewer', tool = 'Bash', input }) =>
  ({ hook_event_name: 'PreToolUse', tool_name: tool, cwd, tool_input: input, ...(agent ? { agent_type: agent } : {}) });
/** Many events from one directory through one process (fixtures/guard-batch.mjs), each answered as fire() does. */
const fireAll = (cwd, calls) => guardBatch(guardPath, calls.map((call) => eventOf(cwd, call)), { cwd }).map((r) => ({ code: r.status, err: r.stderr.trim(), cpuMs: r.cpuMs }));

/** One event through a guard of its own; resolves `{ code, signal, err }`. */
function fire(cwd, call) {
  const event = eventOf(cwd, call);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [guardPath], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('the guard hung')); }, 30000);
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, err: err.trim() }); });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(event));
  });
}
const bash = (cwd, command, agent) => fire(cwd, { agent, input: { command } });

/** Runs `rows` ([command, expected exit]); every failure is collected and reported at once. */
function rows(cwd, list, agent) {
  const wrong = [];
  const answers = fireAll(cwd, list.map(([command]) => ({ agent, input: { command } })));
  for (const [i, [command, code]] of list.entries()) {
    const r = answers[i];
    if (r.code !== code) wrong.push(`${JSON.stringify(command.length > 120 ? `${command.slice(0, 120)}…` : command)}: exit ${r.code}, expected ${code} (${r.err})`);
    else if (code === 2) assert.equal(r.err, FENCE, command);
  }
  assert.deepEqual(wrong, []);
}

// ---------------------------------------------------------------------------------------------------------------------
// T6.1 — a NUL or a `..` component, before any resolution.

test('T6.1: Write, Edit and NotebookEdit — a `..` component anywhere in the path is refused, a name that merely holds two dots is not', async () => {
  const { dir } = project();
  const R = '.omelette/reports';
  const name = basename(dir);
  const refused = [
    `../${name}/${R}/x-review.md`, //             leading, and it lands on the report
    `${R}/../${R}/x-review.md`, //                 middle, and it lands on the report
    `${R}/../reports/x-review.md`,
    `${dir}/${R}/../reports/x-review.md`,
    `${dir}/../${name}/${R}/x-review.md`,
    `${R}/x-review.md/..`, //                      trailing
    `${R}/..`, '..', '../', `${R}/../`,
    `${R}/x\u0000-review.md`, '\u0000', `${dir}/${R}/x-review.md\u0000`,
    '', // no path at all
  ];
  const allowed = [
    `${R}/x-review.md`, `${dir}/${R}/x-review.md`, `./${R}/x-review.md`, `${R}//x-review.md`,
    `${R}/x..y-review.md`, `${R}/x..-review.md`, `${R}/..x-review.md`, `${R}/..-review.md`, // `..` inside a name is no component
  ];
  for (const [tool, key] of [['Write', 'file_path'], ['Edit', 'file_path'], ['NotebookEdit', 'notebook_path']]) {
    const answers = fireAll(dir, [...refused, ...allowed].map((path) => ({ tool, input: { [key]: path, content: 'x' } })));
    for (const [i, path] of refused.entries()) {
      const r = answers[i];
      assert.equal(r.code, 2, `${tool} ${JSON.stringify(path)}: ${r.err}`);
      assert.equal(r.err, FENCE);
    }
    for (const [i, path] of allowed.entries()) {
      const r = answers[refused.length + i];
      assert.equal(r.code, 0, `${tool} ${JSON.stringify(path)}: ${r.err}`);
    }
  }
  // Not the fence's tools or roles: the same spellings pass for the coder, the tester and the main thread.
  for (const agent of [null, 'omelette-coder', 'omelette-tester']) {
    for (const path of ['../proj/src/a.js', `src/../src/b.js`, `${R}/x\u0000-review.md`]) {
      const r = await fire(dir, { agent, tool: 'Write', input: { file_path: path, content: 'x' } });
      assert.notEqual(r.code, 1, 'never exit 1');
      if (!path.includes('\u0000')) assert.equal(r.code, 0, `${agent ?? 'main thread'} ${path}: ${r.err}`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// T6.3 — the reviewer's Bash writes, every writer the curated rule reads × where it lands.

test('T6.3: every writer × every target — inside the project and not the report is refused; outside, /dev/ and the report pass', async () => {
  const { dir, out } = project();
  const name = basename(dir);
  const writers = [
    (t) => `echo x > ${t}`, (t) => `echo x >> ${t}`, (t) => `echo x >| ${t}`, (t) => `echo x &> ${t}`, (t) => `echo x &>> ${t}`,
    (t) => `echo x 2> ${t}`, (t) => `echo x 1>${t}`, (t) => `echo x >${t}`, (t) => `: > ${t}`, (t) => `> ${t}`,
    (t) => `echo x | tee ${t}`, (t) => `echo x | tee -a ${t}`, (t) => `cp a ${t}`, (t) => `mv a ${t}`, (t) => `rm ${t}`, (t) => `rm -f ${t}`,
    (t) => `sed -i s/a/b/ ${t}`, (t) => `sed -i.bak s/a/b/ ${t}`, (t) => `sed -i '' s/a/b/ ${t}`, (t) => `dd if=a of=${t}`,
    (t) => `ln -sf a ${t}`, (t) => `ln -f a ${t}`, (t) => `rsync -a a ${t}`, (t) => `install a ${t}`, (t) => `truncate -s0 ${t}`,
    (t) => `sort -o ${t} a`, (t) => `perl -pi -e 1 ${t}`, (t) => `find ${t} -delete`,
    (t) => `FOO=1 tee ${t} </dev/null`, (t) => `env tee ${t} </dev/null`, (t) => `timeout 5 tee ${t} </dev/null`, (t) => `sudo tee ${t} </dev/null`,
  ];
  const inside = ['src/a.js', `${dir}/src/a.js`, 'src/new.js', 'notes.md', '.omelette/reports/other.md', `../${name}/src/a.js`, `${dir}/../${name}/notes.md`];
  const report = ['.omelette/reports/x-review.md', `${dir}/.omelette/reports/x-review.md`];
  const outside = [`${out}/o.txt`, '../out/o.txt', `${dir}/../out/o.txt`, '/dev/null', join(tmpdir(), 'omelette-t6tester-nothing')];
  const list = [];
  for (const writer of writers) {
    for (const t of inside) list.push([writer(t), 2]);
    for (const t of [...report, ...outside]) list.push([writer(t), 0]);
  }
  await rows(dir, list);
});

test('T6.3: the project root itself and its directories are inside the project — a removal or a copy onto them is refused', async () => {
  const { dir } = project();
  unlinkSync(join(dir, '.omelette', 'backlog.md')); // a curated file under the target would be answered by the curated rule first
  await rows(dir, [
    ['rm -rf .', 2], ['rm -r ./', 2], [`rm -rf ${dir}`, 2], [`rm -rf ${dir}/`, 2], ['rm -rf src', 2], ['rm -rf .omelette/reports', 2], ['rm -rf ../proj', 2],
    ['find . -delete', 2], ['find .omelette/reports -delete', 2], ['find src -name a.js -delete', 2], ['find . -name a.js -exec rm {} \\;', 2],
    ['cp a .', 2], ['mv a .', 2], [`cp a ${dir}`, 2], ['cp a src/', 2], ['rsync -a a/ ./', 2], ['install a .', 2], ['echo x > .', 2],
    ['echo src/a.js | xargs rm', 2], ['echo a | xargs tee src/a.js', 2],
    ['rm -rf ../out', 0], ['cp a ../out', 0], ['find ../out -delete', 0],
  ]);
});

test('T6.3: after a cd — read from every directory the shell may be in; an unknown directory is refused', async () => {
  const { dir, out } = project();
  await rows(dir, [
    // the shell moves into the project's own subdirectory
    ['cd src && echo x > a.js', 2], ['cd src; echo x > a.js', 2], ['cd src || echo x > a.js', 2], ['(cd src && echo x > a.js)', 2],
    ['cd src && cd .. && echo x > notes.md', 2], ['cd .. && cd proj && echo x > notes.md', 2], [`cd ${out} && cd ${dir} && echo x > notes.md`, 2],
    [`cd ${out} && echo x > ../proj/notes.md`, 2], [`cd ../out && echo x > ../proj/notes.md`, 2], [`cd ${out} && echo x > ${dir}/notes.md`, 2],
    // a cd that may fail leaves the shell where it was
    [`cd ${out}; echo x > o.txt`, 2], [`cd ${out}\necho x > o.txt`, 2], [`cd ${out} || echo x > o.txt`, 2], [`(cd ${out}); echo x > o.txt`, 2],
    [`cd ${out} && cd - && echo x > notes.md`, 2], [`cd ${out}; cd -; echo x > notes.md`, 2], [`pushd ${out} >/dev/null; popd >/dev/null; echo x > notes.md`, 2],
    // after cd … && the new directory alone
    [`cd ${out} && echo x > o.txt`, 0], ['cd ../out && echo x > o.txt', 0], [`cd ${out} && echo a && echo x > o.txt`, 0], [`(cd ${out} && echo x > o.txt)`, 0],
    [`cd ${out} && { echo x > o.txt; }`, 0], [`cd "${out}" && echo x > o.txt`, 0], [`cd -- ${out} && echo x > o.txt`, 0], [`cd ${out}/ && echo x > o.txt`, 0],
    [`pushd ${out} && echo x > o.txt`, 0], [`cd ${out} && echo x | tee o.txt`, 0], [`cd ${out} && rm o.txt`, 0], [`cd ${out} && cp a o.txt`, 0],
    // the report from its own directory, and only it
    ['cd .omelette/reports && echo x > x-review.md', 0], ['cd .omelette && echo x > reports/x-review.md', 0],
    ['cd .omelette/reports && echo x > other.md', 2], ['cd .omelette/reports && echo x > ../x-review.md', 2], ['cd .omelette/reports && echo x > notes.md', 2],
    // a directory the guard cannot name: a relative write may land anywhere, an absolute one is read as it is
    ['cd "$d" && echo x > a.js', 2], ['cd $d; echo x > a.js', 2], ['cd "$(dirname $f)" && echo x > a.js', 2],
    [`cd "$d" && echo x > ${out}/o.txt`, 0], [`cd "$d" && echo x > ${dir}/src/a.js`, 2], ['cd "$d" && echo x > /dev/null', 0],
  ]);
});

test('T6.3: the fence is the reviewer\'s alone — the coder, the tester and the main thread write inside the project (unless curated)', async () => {
  const { dir, out } = project();
  const list = [
    ['echo x > src/a.js', 0], ['echo x | tee notes.md', 0], ['rm src/a.js', 0], ['cp a src/', 0], ['sed -i s/a/b/ src/a.js', 0], ['cd src && echo x > a.js', 0],
    [`echo x > ${dir}/src/a.js`, 0], ['find src -delete', 0], ['echo x > .omelette/reports/other.md', 0], [`cd ${out} && echo x > o.txt`, 0],
    ['echo x > .omelette/backlog.md', 2], // a curated file is refused for everyone, with its own sentence
  ];
  for (const agent of [null, 'omelette-coder', 'omelette-coder-medium', 'omelette-coder-hard', 'omelette-tester', 'omelette-reviewer-x']) {
    const answers = fireAll(dir, list.map(([command]) => ({ agent, input: { command } })));
    for (const [i, [command, code]] of list.entries()) {
      const r = answers[i];
      assert.equal(r.code, code, `${agent ?? 'main thread'}: ${command}: ${r.err}`);
      if (code === 2) assert.match(r.err, /backlog\.md is appended to, never rewritten/);
    }
  }
});

test('T6.3: reads and runs a reviewer does stay exit 0', async () => {
  const { dir, out } = project();
  await rows(dir, [
    ['git diff', 0], ['git diff HEAD~1 -- src', 0], ['git log -p | head', 0], ['git log --oneline -20', 0], ['git show HEAD:a', 0], ['git status --short', 0],
    ['git blame src/a.js', 0], ['grep -rn x src', 0], ['grep -rn "foo" . | head -20', 0], ['cat src/a.js', 0], ['cat a > /dev/null', 0], ['cat src/a.js > /dev/null 2>&1', 0],
    ['npm run test:file -- test/x.test.mjs', 0], ['npm test 2>&1 | tail -20', 0], ['node scripts/check-doc-links.mjs', 0], ['node --test test/x.test.mjs', 0],
    ['diff <(git show HEAD:a) a', 0], ['ls | wc -l', 0], ['ls -la 2>&1', 0], ['ls nothere 2>/dev/null', 0], ['ls nothere 2>&1 | head', 0], ['cmd >/dev/null 2>&1', 0],
    ['cmd &>/dev/null', 0], ['echo hi >&2', 0], ['echo hi 1>&2', 0], ['find . -name "*.mjs" | head', 0], ['find . -name "*.mjs" -print', 0],
    ['find src -type f -exec grep -l x {} \\;', 0], ['find . -name "*.mjs" | xargs grep -n foo', 0], ['git ls-files | xargs wc -l', 0],
    ['sed -n 1,20p src/a.js', 0], ['sed s/a/b/ src/a.js', 0], ['sed s/a/b/ src/a.js > /dev/null', 0], ['sort src/a.js | uniq -c', 0], ['sort -u src/a.js', 0],
    ['wc -l src/a.js', 0], ['head -5 src/a.js', 0], ['tail -n 5 src/a.js', 0], ['jq -r .name package.json', 0], ['stat src/a.js', 0],
    ['cd src && ls', 0], ['cd src && git diff', 0], ['cd src; ls', 0], ['cd .. && ls', 0], ['cd "$d" && ls', 0], ['cd "$d" && cat a', 0],
    ['cat <<EOF\nx\nEOF', 0], ['cat <<EOF | head\nx\nEOF', 0], ['echo "it\'s $(date)"', 0], ['for f in src/*; do cat $f; done', 0],
    ['while read l; do echo $l; done < src/a.js', 0], ['# echo x > src/a.js', 0], ['true', 0], ['ps aux | grep node', 0],
    // the reviewer's own scratch, outside the project
    [`git diff > ${out}/review.patch`, 0], ['git diff > ../out/review.patch', 0], [`cd ${out} && git diff > x.patch`, 0], [`diff -u a b > ${out}/x.patch`, 0],
    [`cp src/a.js ${out}/a.js`, 0], [`rm -f ${out}/o.txt`, 0], [`sed -i s/a/b/ ${out}/o.txt`, 0], [`find ${out} -name '*.tmp' -delete`, 0], [`rm -rf ${out}/sub`, 0],
    [`rsync -a src/ ${out}/`, 0], [`tar -cf ${out}/a.tar src`, 0], [`echo x | tee ${out}/t.txt`, 0],
  ]);
});

// ---------------------------------------------------------------------------------------------------------------------
// T6.3 — cost and safety: a refusal or a clean pass, quickly, never a crash.

test('T6.3: a reviewer\'s command of 256 KB, of 2000 writes, of 2000 cds — a refusal or a clean pass inside 2 s, never exit 1', () => {
  const { dir, out } = project();
  const many = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const cases = [
    ['256 KB of blanks, then a write inside', ' '.repeat(1 << 18) + 'echo x > src/a.js', 2],
    ['256 KB argument, then a write inside', `echo ${'a'.repeat(1 << 18)} > src/a.js`, 2],
    ['256 KB argument, no write', `echo ${'a'.repeat(1 << 18)}`, 0],
    ['256 KB path outside', `echo x > ${out}/${'a'.repeat(1 << 18)}`, 0],
    ['2000 writes inside', many(2000, (k) => `echo x > src/f${k}`).join('; '), 2],
    ['2000 writes outside', many(2000, (k) => `echo x > ${out}/f${k}`).join('; '), 0],
    ['2000 writes after cd &&', `cd ${out} && ${many(2000, (k) => `echo x > f${k}`).join(' && ')}`, 0],
    ['2000 writes after cd ;', `cd ${out}; ${many(2000, (k) => `echo x > f${k}`).join('; ')}`, 2],
    ['2000 cds && then a write', `${many(2000, () => `cd ${out}`).join(' && ')} && echo x > o.txt`, 0],
    ['2000 relative cds && then a write', `${many(2000, (k) => `cd d${k}`).join(' && ')} && echo x > o.txt`, 2],
    ['2000 cds ; then a write', `${many(2000, () => `cd ${out}`).join('; ')}; echo x > o.txt`, 2],
    ['2000 cd .. then a write', `${many(2000, () => 'cd ..').join(' && ')} && echo x > o.txt`, 0],
    ['2000 cd-and-write pairs', many(2000, (k) => `cd d${k}; echo x > f${k}`).join('; '), 2],
    ['20 alternative cds then a write', `${many(20, (k) => `cd ${out}/d${k}`).join(' || ')}; echo x > o.txt`, 2],
    ['2000 globs outside', many(2000, (k) => `echo x > ${out}/*/f${k}`).join('; '), 0],
    ['2000 rm -rf outside', many(2000, (k) => `rm -rf ${out}/d${k}`).join('; '), 0],
    ['2000 rm -rf of an ancestor', many(2000, (k) => `rm -rf ${dirname(dir)}/d${k}`).join('; '), 0],
    ['2000 find -delete outside', many(2000, (k) => `find ${out} -name f${k} -delete`).join('; '), 0],
    ['5000 redirects on one command', `echo ${many(5000, (k) => `> ${out}/f${k}`).join(' ')}`, 0],
    ['50000 operands of rm outside', `rm ${many(50000, (k) => `${out}/f${k}`).join(' ')}`, 0],
    ['50000 operands of rm inside', `rm ${many(50000, (k) => `src/f${k}`).join(' ')}`, 2],
    ['nested subshells 3000 deep, write inside', `${'( '.repeat(3000)}echo x > src/a.js${' )'.repeat(3000)}`, 2],
    ['nested braces 3000 deep, write inside', `${'{ '.repeat(3000)}echo x > src/a.js;${' }'.repeat(3000)}`, 2],
    ['nested ifs 1000 deep, write inside', `${'if true; then '.repeat(1000)}echo x > src/a.js;${' fi;'.repeat(1000)}`, 2],
  ];
  for (const [i, r] of fireAll(dir, cases.map(([, command]) => ({ input: { command } }))).entries()) {
    const [what, , code] = cases[i];
    assert.ok(r.code === 0 || r.code === 2, `${what}: exit ${r.code} (${r.err.slice(0, 120)})`);
    assert.equal(r.code, code, `${what}: ${r.err.slice(0, 120)}`);
    // 2 s is the mod's clock, measured here (the slowest case 1.1 s); a shared macOS runner took 3.6–4.7 s on the
    // same code, so the bound is ten times the local time, in the event's CPU time.
    assert.ok(r.cpuMs < 10_000, `${what}: ${r.cpuMs} ms of CPU`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// DEFECTs — forms where a shell writes inside the project and the guard answers exit 0 for the reviewer.

// zsh 5.9 (the Bash tool's shell on this machine): `>>&` appends stdout and stderr, `>&|` / `>&!` and `>>|` clobber and
// append past `noclobber`, `&>>|` likewise. The tokenizer reads `>>` and then a `&` that starts a new command, so no
// target is read; bash 3.2 calls them syntax errors. Probed: each of these changed src/a.js in zsh and in none in bash.
test('DEFECT: the reviewer\'s zsh redirects `>>&`, `>&|`, `>>&|`, `>>|`, `&>>|` into the project are refused', async () => {
  const { dir } = project();
  await rows(dir, [
    ['echo x >>& src/a.js', 2], ['echo x >>&src/a.js', 2], ['echo x >>&| src/a.js', 2], ['echo x >>&! src/a.js', 2], ['echo x >&| src/a.js', 2],
    ['echo x >>| src/a.js', 2], ['echo x &>>| src/a.js', 2], ['echo x 1>>& src/a.js', 2], ['echo x |& cat >>& src/a.js', 2],
    ['echo x >>& /dev/null', 0],
  ]);
});

// The same tokenizer gap, for the curated rule (pre-existing): zsh's `>&|` and `>&!` truncate their target.
test('DEFECT (pre-existing, curated rule): `>&|` and `>&!` truncate a curated file for the coder', async () => {
  const { dir } = project();
  for (const command of ['echo x >&| .omelette/backlog.md', 'echo x >&! .omelette/backlog.md']) {
    const r = await bash(dir, command, 'omelette-coder');
    assert.equal(r.code, 2, `${command}: ${r.err}`);
  }
});

// A path spelled in another case reaches the same directory on a case-insensitive volume (macOS default): the fence reads
// the spelling, the curated rule resolves it (backlog.md through it is refused for both). Skipped on a case-sensitive one.
test('DEFECT: the reviewer\'s write through a case alias of the project path is refused (case-insensitive volumes)', async (t) => {
  const { dir } = project();
  const alias = dir.replace(/proj$/, 'PROJ');
  if (!existsSync(join(alias, 'src', 'a.js'))) return t.skip('a case-sensitive volume');
  await rows(dir, [[`echo x > ${alias}/src/a.js`, 2], [`rm ${alias}/src/a.js`, 2], [`cd ${alias}/src && echo x > a.js`, 2]]);
});

// Moving a project file away removes it from the project (probed: bash and zsh delete src/a.js). The spec's reader is
// `bashWrites`, which gives mv's destination only — the curated rule leaves a curated file's move-away open on purpose
// ("move it first"); the fence inherits that. Spec letter and the operator's intent differ: the orchestrator arbitrates.
test('DEFECT? (spec letter: bashWrites reads the destination): the reviewer\'s `mv` of a project file out of the project is refused', async () => {
  const { dir, out } = project();
  await rows(dir, [[`mv src/a.js ${out}/gone.js`, 2], [`mv src ${out}/gone`, 2], [`mv src/* ${out}/`, 2], [`mv notes.md ${out}/`, 2]]);
});

// ---------------------------------------------------------------------------------------------------------------------
// T6.2 and the T9 `modInstall` rider, through `doctor` under a temporary HOME and a temporary cwd.

function doctorFixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-t6tester-doctor-')));
  const proj = join(home, 'work', 'proj');
  mkdirSync(join(proj, '.claude'), { recursive: true });
  const user = join(home, '.claude');
  mkdirSync(join(user, 'plugins'), { recursive: true });
  const env = { PATH: process.env.PATH, HOME: home, OMELETTE_HOME: home, OMELETTE_UPDATE_CHECK: '0' };
  const run = (args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, encoding: 'utf8', env, timeout: 60000 });
  const written = run(['rules', '--hooks']);
  assert.equal(written.status, 0, written.stderr);
  const lines = written.stdout.split('\n');
  const at = lines.indexOf('{ "hooks": {');
  const snippet = JSON.parse(lines.slice(at, at + 6).join('\n'));
  const command = snippet.hooks.PreToolUse[0].hooks[0].command;
  const group = (matcher) => ({ ...(matcher === undefined ? {} : { matcher }), hooks: [{ type: 'command', command }] });
  const files = { project: join(proj, '.claude', 'settings.json'), local: join(proj, '.claude', 'settings.local.json'), user: join(user, 'settings.json'), userLocal: join(user, 'settings.local.json') };
  const hooks = (pre) => ({ hooks: { ...snippet.hooks, PreToolUse: pre } });
  const put = (file, value) => writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  const doctor = () => run(['doctor']).stdout.split('\n').find((l) => l.startsWith('guard ')) || '';
  const settingsHalf = () => doctor().split(' · ')[0];
  put(join(user, 'plugins', 'installed_plugins.json'), { version: 2, plugins: { 'omelette-fleet@omelette-fleet': [{ scope: 'user', version: PKG_VERSION }] } });
  return { home, proj, files, group, hooks, put, doctor, settingsHalf };
}

test('T6.2: doctor names the fence tools the PreToolUse entries miss, together — Bash only, Write|Edit, regexes, two entries, one per scope', () => {
  const f = doctorFixture();
  const missing = (...tools) => ` — ${tools.join(', ')} not matched, re-merge the PreToolUse group`;
  const real = existsSync(join(process.env.HOME || '/nonexistent', '.omelette', 'guards.json'));
  for (const [groups, line] of [
    [[f.group('Bash')], `settings hook wired (PreToolUse Bash${missing('Write', 'Edit', 'NotebookEdit')}, SubagentStop)`],
    [[f.group('Write|Edit')], `settings hook not wired (PreToolUse Write|Edit${missing('Bash', 'NotebookEdit')}, SubagentStop)`],
    [[f.group('Write|Edit|NotebookEdit|Bash')], 'settings hook wired (PreToolUse Write|Edit|NotebookEdit|Bash, SubagentStop)'],
    [[f.group('*')], 'settings hook wired (PreToolUse *, SubagentStop)'],
    [[f.group('')], 'settings hook wired (PreToolUse *, SubagentStop)'],
    [[f.group()], 'settings hook wired (PreToolUse *, SubagentStop)'],
    [[f.group('.*')], 'settings hook wired (PreToolUse .*, SubagentStop)'],
    [[f.group('^(Bash|Write|Edit|NotebookEdit)$')], 'settings hook wired (PreToolUse ^(Bash|Write|Edit|NotebookEdit)$, SubagentStop)'],
    [[f.group('Bash|Write|Edit|Notebook.*')], 'settings hook wired (PreToolUse Bash|Write|Edit|Notebook.*, SubagentStop)'],
    [[f.group('Bash|Write|Edit|Notebook')], `settings hook wired (PreToolUse Bash|Write|Edit|Notebook${missing('NotebookEdit')}, SubagentStop)`],
    [[f.group('Write.*')], `settings hook not wired (PreToolUse Write.*${missing('Bash', 'Edit', 'NotebookEdit')}, SubagentStop)`],
    [[f.group('Bash|Write'), f.group('Edit|NotebookEdit')], 'settings hook wired (PreToolUse Bash|Write, SubagentStop)'],
    [[f.group('Bash'), f.group('Edit|NotebookEdit')], `settings hook wired (PreToolUse Bash${missing('Write')}, SubagentStop)`],
    [[f.group('Bash|Write|Edit|NotebookEdit'), f.group('Bash')], 'settings hook wired (PreToolUse Bash|Write|Edit|NotebookEdit, PreToolUse Bash, SubagentStop)'],
    [[f.group('bash|write|edit|notebookedit')], 'settings hook not wired (no PreToolUse entry — re-merge the PreToolUse group, SubagentStop)'],
  ]) {
    f.put(f.files.project, f.hooks(groups));
    assert.equal(f.settingsHalf(), `guard         ${line}`, JSON.stringify(groups.map((g) => g.matcher)));
  }
  // The two files of one scope are read together: Bash|Write in one, Edit|NotebookEdit in the other, in either order.
  const together = 'guard         settings hook wired (PreToolUse Bash|Write, SubagentStop)';
  f.put(f.files.project, f.hooks([f.group('Bash|Write')]));
  f.put(f.files.local, f.hooks([f.group('Edit|NotebookEdit')]));
  assert.equal(f.settingsHalf(), together, 'settings.json holds Bash|Write, settings.local.json the rest');
  f.put(f.files.project, f.hooks([f.group('Edit|NotebookEdit')]));
  f.put(f.files.local, f.hooks([f.group('Bash|Write')]));
  assert.equal(f.settingsHalf(), together, 'settings.local.json holds Bash|Write, settings.json the rest');
  f.put(f.files.local, '{}');
  // The two scopes are read together: the project's Bash, the user's Write, Edit and NotebookEdit.
  f.put(f.files.project, f.hooks([f.group('Bash')]));
  f.put(f.files.user, f.hooks([f.group('Write|Edit|NotebookEdit')]));
  assert.equal(f.settingsHalf(), 'guard         settings hook wired (PreToolUse Bash, PreToolUse Write|Edit|NotebookEdit, SubagentStop)');
  assert.equal(existsSync(join(process.env.HOME || '/nonexistent', '.omelette', 'guards.json')), real, 'the operator\'s own fleet home is not touched');
});

test('T9 rider: the mod\'s enabledPlugins — the project\'s local file, the project\'s, the user\'s local, the user\'s; a file that cannot be read falls through; no settings file is written', () => {
  const f = doctorFixture();
  const on = ` · mod omelette-fleet enabled, installed ${PKG_VERSION} — the mod answers first`;
  const off = ` · mod omelette-fleet installed ${PKG_VERSION}, not enabled — the second delivery is absent`;
  const all = f.hooks([f.group('Write|Edit|NotebookEdit|Bash')]);
  const plug = (v, key = 'omelette-fleet@omelette-fleet') => ({ enabledPlugins: { [key]: v } });
  const bytes = () => Object.values(f.files).map((p) => (existsSync(p) ? readFileSync(p, 'utf8') : null));
  const steps = [
    ['no file names it', () => { f.put(f.files.project, all); f.put(f.files.user, {}); }, off],
    ['the user\'s true', () => f.put(f.files.user, plug(true)), on],
    ['the user\'s local false beats the user\'s true', () => f.put(f.files.userLocal, plug(false)), off],
    ['the project\'s false beats the user scope', () => { f.put(f.files.userLocal, {}); f.put(f.files.project, { ...all, ...plug(false) }); }, off],
    ['the project\'s local true beats the project\'s false', () => f.put(f.files.local, plug(true)), on],
    ['a malformed project local file falls through to the project\'s false', () => f.put(f.files.local, '{ bad json'), off],
    ['an empty project local file falls through', () => f.put(f.files.local, ''), off],
    ['a project local array falls through to the project\'s false', () => f.put(f.files.local, '[1,2]'), off],
    ['a project local enabledPlugins that is a list falls through', () => f.put(f.files.local, { enabledPlugins: ['omelette-fleet@omelette-fleet'] }), off],
    ['nothing in the project names it: the user\'s true', () => { f.put(f.files.local, '{}'); f.put(f.files.project, all); }, on],
    ['another plugin in the project falls through', () => f.put(f.files.project, { ...all, ...plug(false, 'other@x') }), on],
    ['a look-alike name is not ours', () => f.put(f.files.local, plug(false, 'omelette-fleet-extra@omelette-fleet')), on],
    ['the plugin under another marketplace is ours', () => f.put(f.files.local, plug(false, 'omelette-fleet@elsewhere')), off],
  ];
  for (const [what, setup, expected] of steps) {
    setup();
    const before = bytes();
    const line = f.doctor();
    assert.ok(line.endsWith(expected), `${what}: ${line}`);
    assert.deepEqual(bytes(), before, `${what}: doctor wrote a settings file`);
  }
});
