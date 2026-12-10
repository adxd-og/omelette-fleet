// cannot-start, fix round tester (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, C, «Written back»):
// the interpreter arguments of a script are kept as read in the form they came in, and the words of a PLAIN `#!`
// line written back in the /bin/sh form are each written as the path is. The judges are the script's two readers: /bin/sh
// (the words the interpreter receives) and python3 -W error (compile), and, on macOS, the kernel reading the ORIGINAL.
// The interpreter is a link to /usr/bin/printf, a real binary (a #! interpreter cannot be a script on macOS), given
// `%s\n` as its first word: it prints each word it receives on a line of its own, the script's path last.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { locateBin } from '../core/unit.mjs';
import { relocateVenv } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-cfix-')));
after(() => rmSync(BASE, { recursive: true, force: true }));
const DARWIN = process.platform === 'darwin';
const PRINTF = '/usr/bin/printf';
const HAS_PRINTF = existsSync(PRINTF);
let n = 0;
const BODY = 'import sys\nsys.exit(0)\n';
/** The words after the interpreter, as the spec reads a plain line: split at blanks and tabs, nothing else. */
const wordsOf = (args) => args.split(/[ \t]+/).filter(Boolean);

function venvAt(dir, scripts) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  symlinkSync(PRINTF, join(dir, 'bin', 'printf'));
  for (const [name, text] of Object.entries(scripts)) {
    writeFileSync(join(dir, 'bin', name), Buffer.from(text, 'latin1'));
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  return dir;
}
const PYTHON = (() => {
  const p = locateBin('python3');
  if (!p) return null;
  if (p === '/usr/bin/python3' && DARWIN && spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 5_000 }).status !== 0) return null;
  return p;
})();
const COMPILE = 'import sys\nwith open(sys.argv[1], "rb") as f:\n    src = f.read()\ncompile(src, sys.argv[1], "exec")\n';
const compiles = (file) => spawnSync(PYTHON, ['-W', 'error', '-c', COMPILE, file], { encoding: 'utf8', timeout: 5_000 });
/** What the interpreter printed, without the script's own path (the last line). */
const printed = (r) => {
  const lines = r.stdout.toString('latin1').split('\n');
  assert.equal(lines.pop(), '', 'output ends at a newline');
  lines.pop();
  return lines;
};
const SKIP = { skip: !HAS_PRINTF };

// Each: the text after the interpreter's name on the source's plain line (starts at a blank or is empty).
const CASES = {
  'no arguments': '',
  'one': ' -E',
  'runs of blanks and tabs between and after, a trailing blank': '  -E \t\t -s   \t',
  'a tab straight after the name': '\t-E',
  'a quote of each kind, a backtick, a backslash, a dollar, a run of three quotes of either kind': ' a"b c\'d e`f g\\h i$j k\'\'\'l m"""n',
  'words that are shell syntax when bare': ' ; && | >f <f * ? [a] ~ {a,b} $(touch PWN) ! $0 $@ ${x} $((1+1)) \\$x',
  'words of only quotes': ' "" \'\' " \' ` \\ $ """ \'\'\' \\" "\\"" \'"\'',
  'a carriage return at the line\'s end (a CRLF script)': ' -E\r',
  'a carriage return after a blank': ' -E \r',
  // UTF-8 bytes, as read as latin1; a no-break space (C2 A0) is no blank to the kernel nor to the split
  'non-ASCII bytes': ` ${Buffer.from('é ü\u00a0x', 'utf8').toString('latin1')}`,
};

test('a plain line\'s arguments, the copy needing the /bin/sh form: the interpreter receives the words the kernel gives it from the original, nothing is evaluated, Python reads the script under -W error', { ...SKIP, timeout: 90_000 }, () => {
  const bad = [];
  for (const [label, args] of Object.entries(CASES)) {
    const id = ++n;
    const src = join(BASE, `src${id}`, '.venv');
    const copy = join(BASE, `copy ${id}`, '.venv');
    const text = `#!${src}/bin/printf %s\\n${args}\n${BODY}`;
    venvAt(src, { pip: text });
    venvAt(copy, { pip: text });
    const cwd = join(copy, 'bin'); // holds files: a bare * would glob to them
    const expected = wordsOf(args);
    if (relocateVenv(copy, src) !== 1) { bad.push(`${label}: count`); continue; }
    const file = join(copy, 'bin', 'pip');
    if (!readFileSync(file, 'latin1').startsWith('#!/bin/sh\n')) bad.push(`${label}: not the /bin/sh form`);
    const r = spawnSync('/bin/sh', [file], { timeout: 5_000, cwd });
    const got = printed(r);
    if (r.status !== 0 || JSON.stringify(got) !== JSON.stringify(expected)) bad.push(`${label}: status ${r.status}, words ${JSON.stringify(got)}, wanted ${JSON.stringify(expected)}, err ${r.stderr}`);
    if (r.stdout.toString('latin1').split('\n').at(-2) !== file) bad.push(`${label}: $0 is not the script's path`);
    if (DARWIN) {
      // The property: the words the original run directly gets from the kernel are the words the rewritten script passes.
      const o = spawnSync(join(src, 'bin', 'pip'), [], { timeout: 5_000, cwd });
      if (o.status !== 0 || JSON.stringify(printed(o)) !== JSON.stringify(got)) bad.push(`${label}: original ${o.status} ${JSON.stringify(printed(o))} vs rewritten ${JSON.stringify(got)}`);
    }
    if (PYTHON) {
      const py = compiles(file);
      if (py.status !== 0) bad.push(`${label}: python ${py.stderr.trim().split('\n').pop()}`);
    }
    for (const made of ['PWN', 'f']) if (existsSync(join(cwd, made))) bad.push(`${label}: ${made} was created in cwd`);
  }
  assert.deepEqual(bad, []);
});

test('the bound decides the form, not the blank: a copy path with no blank whose line with arguments is 512 bytes keeps them byte for byte, at 513 the /bin/sh form passes each word as data', { ...SKIP, timeout: 20_000 }, () => {
  const args = ' \t-E  $(touch PWN)\t* ">f" \'q\' `x` \\ ';
  const src = join(BASE, `lsrc${++n}`, '.venv');
  /** A copy whose plain line `#!<copy>/bin/printf %s\n<args>` + newline is `total` bytes, its path with no blank. */
  const made = (total) => {
    const lead = join(BASE, `l${n}-${total}`);
    const line = (dir) => `#!${dir}/bin/printf %s\\n${args}\n`;
    const extra = total - line(join(lead, 'x', 'y', '.venv')).length;
    assert.ok(extra >= 0 && extra <= 480, `extra ${extra}`);
    const a = Math.min(extra, 240);
    const dir = join(lead, 'x'.repeat(1 + a), 'y'.repeat(1 + extra - a), '.venv');
    assert.equal(line(dir).length, total);
    return venvAt(dir, { pip: `#!${src}/bin/printf %s\\n${args}\n${BODY}` });
  };
  venvAt(src, {});
  const keep = made(512);
  assert.equal(relocateVenv(keep, src), 1);
  assert.equal(readFileSync(join(keep, 'bin', 'pip'), 'latin1'), `#!${keep}/bin/printf %s\\n${args}\n${BODY}`);
  if (DARWIN) {
    const o = spawnSync(join(keep, 'bin', 'pip'), [], { timeout: 5_000, cwd: join(keep, 'bin') });
    assert.deepEqual(printed(o), ['-E', '$(touch', 'PWN)', '*', '">f"', "'q'", '`x`', '\\'], String(o.error ?? o.stderr));
  }
  const over = made(513);
  assert.equal(relocateVenv(over, src), 1);
  const file = join(over, 'bin', 'pip');
  assert.ok(readFileSync(file, 'latin1').startsWith('#!/bin/sh\n'), 'the /bin/sh form past 512 bytes');
  const r = spawnSync('/bin/sh', [file], { timeout: 5_000, cwd: join(over, 'bin') });
  assert.deepEqual(printed(r), ['-E', '$(touch', 'PWN)', '*', '">f"', "'q'", '`x`', '\\'], String(r.stderr));
  assert.equal(existsSync(join(over, 'bin', 'PWN')), false);
  assert.equal(existsSync(join(over, 'bin', 'f')), false);
  if (PYTHON) assert.equal(compiles(file).status, 0);
});

test('a /bin/sh source\'s arguments reach line 2 as read — shell text, runs of blanks, quotes and $ untouched — whichever way its interpreter was quoted, and the shell reads them as the source meant', { ...SKIP, timeout: 20_000 }, () => {
  const args = `  '%s\\n'\t"a b"  "$X" 'q'  `;
  for (const spaced of [false, true]) {
    const src = join(BASE, `ssrc${spaced ? ' ' : '-'}${++n}`, '.venv');
    const exe = `${src}/bin/printf`;
    const source = `#!/bin/sh\n'''exec' ${spaced ? `"${exe}"` : exe}${args} "$0" "$@"\n' '''\n${BODY}`;
    const copy = venvAt(join(BASE, `scopy ${n}`, '.venv'), { pip: source });
    venvAt(src, {});
    assert.equal(relocateVenv(copy, src), 1);
    const file = join(copy, 'bin', 'pip');
    const text = readFileSync(file, 'latin1');
    assert.equal(text, `#!/bin/sh\n'''exec' "${copy}/bin/printf"${args} "$0" "$@"\n' '''\n${BODY}`, `quoted ${spaced}`);
    const r = spawnSync('/bin/sh', [file], { timeout: 5_000, cwd: join(copy, 'bin'), env: { PATH: process.env.PATH } });
    assert.deepEqual(printed(r), ['a b', '', 'q'], String(r.stderr));
    if (PYTHON) assert.equal(compiles(file).status, 0);
  }
});
