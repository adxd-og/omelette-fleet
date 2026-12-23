/**
 * omelette-fleet :: test/hooks-fence-1.16.0.test.mjs
 * 1.16.0 T6 (spec .omelette/specs/2026-12-13-guard-pass-design.md): the reviewer's fence refuses a path holding a NUL
 * or a `..` component before any resolution, and — on the operator's word (backlog line 163) — a Bash write that
 * lands inside the project and is not the report. Driven through the rendered guard: the events of a table share one
 * process (fixtures/guard-batch.mjs), and the read budget's row starts a guard of its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { HOOK_FILES, renderHookFile } from '../core/rules.mjs';
import { guardBatch } from './fixtures/guard-batch.mjs';

const FENCE = 'omelette-reviewer writes nothing but .omelette/reports/<name>-review.md';
const BASH_CURATED = (file) => `${file} is appended to, never rewritten; to replace it on purpose, move it first`;

const guardPath = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'omelette-fence116-guard-'));
  const path = join(dir, 'omelette-guard.mjs');
  writeFileSync(path, renderHookFile(HOOK_FILES[0], '1.2.3'));
  return path;
})();

/**
 * A project `proj` in a directory of its own, holding .omelette/reports/, the backlog and src/a.js; a directory
 * outside it; `lnk` a link from the project to it, and `.omelette/reports/back` a link from reports/ to src/.
 */
function project() {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fence116-'))), 'proj');
  mkdirSync(join(dir, '.omelette', 'reports'), { recursive: true });
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src', 'a.js'), 'a\n');
  writeFileSync(join(dir, '.omelette', 'backlog.md'), '# backlog\n');
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fence116-out-')));
  symlinkSync(outside, join(dir, 'lnk'));
  symlinkSync(join(dir, 'src'), join(dir, '.omelette', 'reports', 'back'));
  return { dir, outside };
}

const eventOf = (cwd, { agent = 'omelette-reviewer', tool = 'Bash', input }) =>
  ({ hook_event_name: 'PreToolUse', tool_name: tool, cwd, tool_input: input, ...(agent ? { agent_type: agent } : {}) });
/** The answers to `calls` from `cwd`, in their order; a call's `agent` is the reviewer unless it names one, null the main thread. */
const fire = (cwd, calls) => guardBatch(guardPath, calls.map((call) => eventOf(cwd, call)), { cwd }).map((r) => ({ code: r.status, err: r.stderr.trim() }));
/** Each path or command beside its answer. */
const write = (cwd, paths, agent) => fire(cwd, paths.map((file_path) => ({ agent, tool: 'Write', input: { file_path, content: 'x' } }))).map((r, i) => [paths[i], r]);
const bash = (cwd, commands, agent) => fire(cwd, commands.map((command) => ({ agent, input: { command } }))).map((r, i) => [commands[i], r]);

test('fence: a path holding a NUL or a `..` component is refused for the reviewer before it is resolved', () => {
  const { dir } = project();
  for (const [path, r] of write(dir, [
    `${dir}/lnk/../.omelette/reports/x-review.md`,
    '.omelette/reports/sub/../x-review.md',
    '.omelette/reports/../reports/x-review.md',
    `${dir}/.omelette/reports/x\u0000-review.md`,
  ])) {
    assert.equal(r.code, 2, `${JSON.stringify(path)}: ${r.err}`);
    assert.equal(r.err, FENCE);
  }
  const [notebook] = fire(dir, [{ tool: 'NotebookEdit', input: { notebook_path: '.omelette/reports/../reports/x-review.md' } }]);
  assert.equal(notebook.code, 2, notebook.err);
  assert.equal(notebook.err, FENCE);
  for (const [path, r] of write(dir, ['.omelette/reports/x-review.md', `${dir}/.omelette/reports/x-review.md`, '.omelette/reports/x..y-review.md'])) {
    assert.equal(r.code, 0, path);
  }
  for (const agent of [null, 'omelette-coder']) for (const [path, r] of write(dir, ['src/../src/b.js'], agent)) assert.equal(r.code, 0, `${agent ?? 'main thread'}: ${path}`);
});

test('fence (backlog 163): a reviewer\'s Bash write inside the project is refused; outside it, under /dev/, or the report passes', () => {
  const { dir, outside } = project();
  const rows = [
    ['echo x > src/a.js', 2, FENCE],
    ['echo x >> notes.md', 2, FENCE],
    ['echo x | tee src/b.js', 2, FENCE],
    ['rm src/a.js', 2, FENCE],
    ['cd src && echo x > a.js', 2, FENCE],
    ['cd "$D" && echo x > a.js', 2, FENCE],
    ['echo x > .omelette/reports/x.md', 2, FENCE],
    ['echo x >> .omelette/backlog.md', 2, FENCE],
    ['echo x > .omelette/backlog.md', 2, BASH_CURATED('.omelette/backlog.md')],
    [`echo x > ${join(outside, 'a.txt')}`, 0, ''],
    [`npm test > ${join(outside, 'out.txt')} 2>&1`, 0, ''],
    [`cd ${outside} && echo x > a.txt`, 0, ''],
    ['echo x > /dev/null 2>/dev/null', 0, ''],
    ['echo x > .omelette/reports/x-review.md', 0, ''],
    ['cd .omelette/reports && echo x > x-review.md', 0, ''],
    ['cat src/a.js', 0, ''],
    ['git status', 0, ''],
  ];
  for (const [i, [command, r]] of bash(dir, rows.map(([c]) => c)).entries()) {
    const [, code, err] = rows[i];
    assert.equal(r.code, code, `${command}: ${r.err}`);
    assert.equal(r.err, err, command);
  }
  for (const agent of [null, 'omelette-coder', 'omelette-tester']) {
    for (const [command, r] of bash(dir, ['echo x > src/a.js'], agent)) assert.equal(r.code, 0, `the fence is the reviewer's alone: ${agent ?? 'main thread'}: ${command}`);
  }
});

test('fence (backlog 163): the project is the one the cwd names and its realpath — a linked cwd does not open it', () => {
  const { dir } = project();
  const via = join(realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fence116-via-'))), 'proj');
  symlinkSync(dir, via);
  for (const [command, r] of bash(via, [`echo x > ${join(dir, 'src', 'a.js')}`, `echo x > ${join(via, 'src', 'a.js')}`, 'echo x > src/a.js'])) {
    assert.equal(r.code, 2, `${command} from the linked cwd: ${r.err}`);
    assert.equal(r.err, FENCE);
  }
});

// Where a reviewer's Bash write lands, read as the curated rules read it (probed in bash 3.2.57 and zsh 5.9 alike): a
// glob by what it expands to — `echo x > <parent>/<proj>?/src/a.js` writes the project's src/a.js from outside it; a
// `find .. -delete` or an `rm -rf` of a directory the project lies in removes the project's files; and the kernel
// follows a link before a `..`, so `.omelette/reports/back/../x-review.md` with back -> src writes the project's own
// x-review.md, not the report.
test('fence: a reviewer\'s Bash write lands where the shell puts it — a glob from outside, a removal of an ancestor, a `..` after a link', () => {
  const { dir, outside } = project();
  unlinkSync(join(dir, '.omelette', 'backlog.md')); // the curated rule would answer `rm -rf <parent>` first
  const globbed = join(dirname(dir), `${basename(dir).slice(0, -1)}?`);
  for (const [command, r] of bash(dir, [
    `echo x > ${join(globbed, 'src', 'a.js')}`,
    `rm ${join(globbed, 'src', 'a.js')}`,
    'find .. -name a.js -delete',
    `rm -rf ${dirname(dir)}`,
    'echo x > .omelette/reports/back/../x-review.md',
    'echo x > .omelette/reports/../reports/x-review.md',
  ])) {
    assert.equal(r.code, 2, `${command}: ${r.err}`);
    assert.equal(r.err, FENCE, command);
  }
  for (const [command, r] of bash(dir, [
    `echo x > ${join(outside, '*.txt')}`,
    `find ${outside} -name '*.tmp' -delete`,
    `rm -rf ${join(outside, 'sub')}`,
    'echo x > ../out.txt',
  ])) {
    assert.equal(r.code, 0, `${command}: ${r.err}`);
  }
});

// Appends only, so the curated rule walks nothing and the fence's expansions are the first: each `<wide>/*/x<k>` reads
// the 1024 directories of `wide` (a walk's cap), and the 65th distinct word passes the event's 65536.
test('fence: a reviewer\'s Bash write whose globs spend the event\'s read budget is refused, never let through', () => {
  const { dir } = project();
  const wide = realpathSync(mkdtempSync(join(tmpdir(), 'omelette-fence116-wide-')));
  for (let k = 0; k < 1024; k++) mkdirSync(join(wide, `d${k}`));
  const command = Array.from({ length: 70 }, (_, k) => `echo x >> ${join(wide, '*', `x${k}`)}`).join('; ');
  const r = spawnSync(process.execPath, [guardPath], { input: JSON.stringify(eventOf(dir, { input: { command } })), encoding: 'utf8', cwd: dir, timeout: 30000 });
  assert.equal(r.signal, null, 'the guard hung');
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr.trim(), "omelette-reviewer: too much to read — the command's globs, recursive writes and finds would read over 65536 directories; split it");
});

/** Each row `[command, code]` as the reviewer from `cwd`: exit `code`, and the fence's sentence on a refusal. */
function fenceRows(cwd, rows) {
  for (const [i, [command, r]] of bash(cwd, rows.map(([c]) => c)).entries()) {
    const [, code] = rows[i];
    assert.equal(r.code, code, `${command}: ${r.err}`);
    assert.equal(r.err, code === 2 ? FENCE : '', command);
  }
}

// F1 (probed in bash 3.2.57 and zsh 5.9, 2026-12-14): zsh reads `>>&`, `>&|`, `>>&|`, `&>>!`, … whole, and each writes a
// file whatever the word (`>>&-` appends to a file `-`), where bash 3.2 calls them syntax errors; bash reads `>>!` and
// `>&!` as `>>` or `>&` and a word opening with `!` (`echo x >>! f` appends `x f` to a file `!` in the cwd), where zsh
// writes f. Either shell's target is the reviewer's write. A duplication, `|&`, a process substitution and a `!` word
// name no file: read as a write, each would land in the project here.
test('fence: zsh\'s longer redirections and bash\'s reading of `>>!` and `>&!` each write their target; a duplication, `|&` and a `!` word write nothing', () => {
  const { dir, outside } = project();
  const o = join(outside, 'o.txt');
  fenceRows(dir, [
    ['echo x 2>>&|src/a.js', 2], ['echo x 1>&|src/a.js', 2], ['echo x &>>!src/a.js', 2], ['echo x >>&-', 2],
    [`cd ${outside} && echo x >&! ${dir}/src/a.js`, 2], [`cd ${outside} && echo x >>!${dir}/src/a.js`, 2], // zsh's target
    [`echo x >>! ${o}`, 2], [`echo x >&! ${o}`, 2], [`echo x 1>>! ${o}`, 2], //                               bash's `!`, in the project
    [`echo x >>& ${o}`, 0], [`echo x >&| ${o}`, 0], [`echo x &>>| ${o}`, 0], [`echo x &>>! ${o}`, 0], [`cd ${outside} && echo x >>! ${o}`, 0],
    ['echo x 2>&1', 0], ['echo x 2>&1|cat', 0], ['echo x >&-', 0], ['cat <&3', 0], ['echo x |& cat', 0], ['echo x 2>&1 |& cat', 0],
    ['true & false', 0], ['true && false', 0], ['echo x > >(cat)', 0], ['echo x >(cat)', 0], ['! true', 0], ['echo hi!', 0], ['[ ! -f x ]', 0],
    [`echo x &> ${o}`, 0], [`echo x >| ${o}`, 0],
  ]);
});

// F2: a case alias of the project's path reaches it on a case-insensitive volume (macOS by default), and the kernel
// follows a link above a write: both land inside, read where the path lies on disk. A link that is the operand itself
// is what rm and mv act on; on a case-sensitive volume PROJ is another directory.
test('fence: a write through a case alias of the project path or a link above it lands inside; the link itself, the report and another directory do not', () => {
  const { dir, outside } = project();
  unlinkSync(join(dir, '.omelette', 'backlog.md')); // the curated rule would answer a removal of the project first
  const into = join(outside, 'into');
  symlinkSync(join(dir, 'src'), into);
  const rows = [
    [`echo x > ${join(into, 'a.js')}`, 2], [`rm ${join(into, 'a.js')}`, 2], [`cd ${into} && echo x > b.js`, 2],
    [`rm ${into}`, 0], [`rm -rf ${into}`, 0], [`mv ${into} ${join(outside, 'moved')}`, 0],
  ];
  const alias = join(dirname(dir), 'PROJ');
  if (existsSync(join(alias, 'src', 'a.js'))) {
    rows.push(
      [`echo x > ${join(alias, 'src', '*.js')}`, 2], [`rm -rf ${alias}`, 2], [`find ${alias} -name a.js -delete`, 2], [`cd ${alias} && echo x > src/b.js`, 2],
      [`echo x > ${join(alias, '.omelette', 'reports', 'x-review.md')}`, 0],
    );
  } else {
    mkdirSync(join(alias, 'src'), { recursive: true });
    rows.push([`echo x > ${join(alias, 'src', 'a.js')}`, 0], [`rm -rf ${alias}`, 0]);
  }
  fenceRows(dir, rows);
});

// Fix round 2 (run on macOS find: `find src -type d -empty -delete` removes src/empty and leaves the files): a find
// that removes empty directories alone writes no file the curated rule reads, and removes directories in the project:
// the reviewer's write. Outside the project it passes, and for the main thread and the coder it passes.
test('fence: the reviewer\'s find that removes empty directories in the project is refused; outside it, and for anyone else, it passes', () => {
  const { dir, outside } = project();
  mkdirSync(join(dir, 'out'));
  fenceRows(dir, [
    ['find src -type d -empty -delete', 2], ['find . -type d -empty -delete', 2], ['find out -type d -delete', 2],
    ['find .omelette -type d -delete', 2],
    [`find ${outside} -type d -empty -delete`, 0], ['find src -type f -exec cp {} /tmp/ \\;', 0],
  ]);
  for (const agent of [null, 'omelette-coder']) {
    for (const [command, r] of bash(dir, ['find src -type d -empty -delete', 'find .omelette -type d -delete'], agent)) {
      assert.equal(r.code, 0, `${agent ?? 'main thread'}: ${command}: ${r.err}`);
    }
  }
});

// F3, the session's ruling on T6: an mv whose source lies in the project takes the file out of it, as rm does — refused
// for the reviewer when something is there to move; its own report moves as the report check reads either end. The
// curated rule reads mv's destination alone: moving a curated file away stays the way to replace it, for everyone else.
test('fence: the reviewer\'s mv of a file that lies in the project is refused; its report, a name that is not there and cp pass', () => {
  const { dir, outside } = project();
  writeFileSync(join(dir, '.omelette', 'reports', 'other.md'), 'o\n');
  writeFileSync(join(dir, '.omelette', 'reports', 'a-review.md'), 'r\n');
  fenceRows(dir, [
    [`mv -t ${outside} src/a.js`, 2], [`cd src && mv a.js ${outside}/`, 2], [`mv .omelette/reports/other.md ${outside}/`, 2],
    [`mv .omelette/backlog.md ${outside}/`, 2], ['mv src/a.js .omelette/reports/x-review.md', 2], [`mv .omelette/reports/* ${outside}/`, 2],
    ['mv .omelette/reports/a-review.md .omelette/reports/b-review.md', 0], [`mv .omelette/reports/a-review.md ${outside}/`, 0],
    [`mv src/nothere.js ${outside}/`, 0], [`cp src/a.js ${outside}/`, 0], [`mv ${join(outside, 'x')} ${join(outside, 'y')}`, 0],
  ]);
  for (const agent of [null, 'omelette-coder', 'omelette-tester']) {
    for (const [command, r] of bash(dir, [`mv .omelette/backlog.md ${outside}/`, `mv src/a.js ${outside}/`], agent)) {
      assert.equal(r.code, 0, `${agent ?? 'main thread'}: ${command}: ${r.err}`);
    }
  }
});
