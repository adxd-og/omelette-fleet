// cannot-start, Task 5 tester (spec git show 376fc0a:docs/superpowers/specs/2026-11-28-cannot-start-design.md, C): relocateVenv over
// input classes the implementer's rows leave out. The judges are the two real readers of a rewritten script: the
// kernel and /bin/sh (a fake interpreter that says how it was run), and python3 -W error when one is on the machine.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { locateBin } from '../core/unit.mjs';
import { relocateVenv } from '../units/gemini/test-run.mjs';

const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'tester-c5-')));
after(() => rmSync(BASE, { recursive: true, force: true }));
let n = 0;
const BODY = 'import sys\nsys.exit(0)\n';
const shForm = (exe, args = '') => `#!/bin/sh\n'''exec' ${exe.includes(' ') ? `"${exe}"` : exe}${args} "$0" "$@"\n' '''\n`;

function fakeVenv(dir, scripts) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  for (const [name, text] of Object.entries(scripts)) {
    writeFileSync(join(dir, 'bin', name), text);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  return dir;
}
/**
 * The copy's "interpreter", which prints its arguments: run as the copy's interpreter it says `<args> <the script's
 * path>`, and it can only run when the path the script names is exactly its own. On macOS a link to /bin/echo, a real
 * binary (macOS will not run a script as the interpreter of a #! line). Elsewhere a /bin/sh script that prints the same:
 * Linux runs one as an interpreter, and its /bin/echo may be a multi-call binary that refuses any name but `echo`
 * (uutils on GitHub's Ubuntu runner: "Requested utility `python` does not match executable name").
 */
function interpreter(dir, name = 'python') {
  const p = join(dir, 'bin', name);
  if (process.platform === 'darwin') return symlinkSync('/bin/echo', p);
  writeFileSync(p, '#!/bin/sh\nprintf \'%s\\n\' "$*"\n');
  chmodSync(p, 0o755);
}
const PYTHON = (() => {
  const p = locateBin('python3');
  if (!p) return null;
  if (p === '/usr/bin/python3' && process.platform === 'darwin' && spawnSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 5_000 }).status !== 0) return null;
  return p;
})();
const COMPILE = 'import sys\nwith open(sys.argv[1], "rb") as f:\n    src = f.read()\ncompile(src, sys.argv[1], "exec")\n';
const compiles = (file) => spawnSync(PYTHON, ['-W', 'error', '-c', COMPILE, file], { encoding: 'utf8', timeout: 5_000 });
const run = (file, cwd, args = []) => spawnSync(file, args, { encoding: 'utf8', timeout: 5_000, cwd });

// Every special character alone, doubled, tripled, next to each other, and each structure (substitution, expansion).
const NAMES = [
  '$', '$$', '$(touch PWN)', '$(', ')', '${PATH}', '$@', '$\'x\'', '$"x"',
  '`', '``', '`touch PWN`', '`touch PWN',
  '\\', '\\\\', '\\"', '\\$', '\\`', '\\\'', '\\n', 'a\\',
  '"', '""', '"a', 'a"',
  '\'', '\'\'', '\'\'\'', '\'\'\'\'', '\'\'\'\'\'\'', '\'$\'', '$\'', '\'$', '\'`', '\'"', '"\'', '\'\\',
  '\'\'\'; touch PWN; \'\'\'', '"; touch PWN; "', '$\'\'\'$', '`\'\'\'`', '\\"$`\'',
  'a\tb', 'a\nb', 'a\n\'\'\'\nb', '\n', 'a\\\nb', ' ', 'a ',
  '%s', '*', '[a]', '~', '!', ';', '&', '|', '<>', '-n',
  'é"é', 'é\'\'\'é', 'é $é',
];

test('every special character, alone and combined, in the copy path: sh execs exactly the copy\'s interpreter, nothing is evaluated, Python reads it under -W error', { timeout: 120_000 }, () => {
  const bad = [];
  for (const name of NAMES) {
    for (const space of ['', ' ']) {
      const src = join(BASE, `src${space}${++n}`, '.venv');
      // Each first run of a new file costs ~150 ms here (macOS), so a blank-free path runs its /bin/sh source only.
      const scripts = { pip2: shForm(`${src}/bin/python`) + BODY };
      if (space) scripts.pip = `#!${src}/bin/python\n${BODY}`;
      const copy = fakeVenv(join(BASE, `c${n}${space}`, name), scripts);
      interpreter(copy);
      const cwd = join(BASE, `cwd${n}`);
      mkdirSync(cwd);
      if (relocateVenv(copy, src) !== Object.keys(scripts).length) { bad.push(`${JSON.stringify(copy)}: count`); continue; }
      for (const script of Object.keys(scripts)) {
        const file = join(copy, 'bin', script);
        const r = run(file, cwd);
        if (r.status !== 0 || r.stdout !== `${file}\n`) bad.push(`${JSON.stringify(file)}: status ${r.status} out ${JSON.stringify(r.stdout)} err ${JSON.stringify(r.stderr)}`);
        if (PYTHON && readFileSync(file, 'latin1').startsWith('#!/bin/sh\n')) {
          const py = compiles(file);
          if (py.status !== 0) bad.push(`${JSON.stringify(file)}: python ${py.stderr.trim().split('\n').pop()}`);
        }
      }
      if (existsSync(join(cwd, 'PWN'))) bad.push(`${JSON.stringify(copy)}: EVALUATED (PWN created)`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the 512-byte bound counts the interpreter arguments: the plain line is kept at 512 with them, the /bin/sh form written at 513, and each runs the copy\'s interpreter', { timeout: 15_000 }, () => {
  const src = join(BASE, `bsrc${++n}`, '.venv');
  /** A copy whose `#!<copy>/bin/python -Z\n` is `total` bytes. */
  const made = (total) => {
    const base = join(BASE, `b${n}`);
    let dir = base;
    let need = total - `#!${base}/bin/python -Z\n`.length;
    while (need > 0) { const len = need - 1 <= 200 ? need - 1 : (need - 201 === 1 ? 199 : 200); dir = join(dir, 'x'.repeat(len)); need -= len + 1; }
    assert.ok(need === 0, `need ${need}`);
    assert.equal(`#!${dir}/bin/python -Z\n`.length, total);
    return fakeVenv(dir, { tool: `#!${src}/bin/python -Z\n${BODY}` });
  };
  for (const total of [512, 513]) {
    const copy = made(total);
    interpreter(copy);
    assert.equal(relocateVenv(copy, src), 1);
    const text = readFileSync(join(copy, 'bin', 'tool'), 'latin1');
    const plain = text.startsWith(`#!${copy}/bin/python -Z\n`);
    assert.equal(plain, total === 512, `form at ${total}: ${text.slice(0, 40)}`);
    // Linux's kernel reads 255 bytes of a #! line, not 512: the exec of the plain line is macOS's.
    if (total === 512 && process.platform !== 'darwin') continue;
    const r = run(join(copy, 'bin', 'tool'), BASE);
    assert.equal(r.stdout, `-Z ${join(copy, 'bin', 'tool')}\n`, `${total}: ${r.stderr}`);
  }
});

test('the 512-byte bound is counted in bytes, not characters: a copy path of multi-byte letters is plain at 512 bytes of line and /bin/sh form at 513', { timeout: 15_000 }, () => {
  const src = join(BASE, `usrc${++n}`, '.venv');
  /** A copy whose `#!<copy>/bin/python\n` is `total` UTF-8 bytes, some components of two-byte letters. */
  const made = (total) => {
    const base = join(BASE, `u${n}`);
    let dir = base;
    let need = total - Buffer.byteLength(`#!${base}/bin/python\n`);
    // Each component: 60 two-byte letters (120 bytes), a tail of ASCII, and its separator, landing on the byte.
    while (need > 0) {
      const wide = need > 130 ? 60 : 0;
      const len = Math.min(need - 1 - wide * 2, 100);
      dir = join(dir, `${'é'.repeat(wide)}${'x'.repeat(len)}`);
      need -= wide * 2 + len + 1;
    }
    assert.equal(need, 0);
    assert.equal(Buffer.byteLength(`#!${dir}/bin/python\n`), total);
    return fakeVenv(dir, { tool: `#!${src}/bin/python\n${BODY}` });
  };
  for (const total of [512, 513]) {
    const copy = made(total);
    assert.ok(`#!${copy}/bin/python\n`.length < total, 'the path holds multi-byte letters');
    interpreter(copy);
    assert.equal(relocateVenv(copy, src), 1);
    const text = readFileSync(join(copy, 'bin', 'tool'), 'utf8');
    assert.equal(text.startsWith(`#!${copy}/bin/python\n`), total === 512, `form at ${total}`);
    assert.equal(text.startsWith('#!/bin/sh\n'), total === 513, `form at ${total}`);
    if (total === 512 && process.platform !== 'darwin') continue;
    const r = run(join(copy, 'bin', 'tool'), BASE);
    assert.equal(r.stdout, `${join(copy, 'bin', 'tool')}\n`, `${total}: ${r.error ?? r.stderr}`);
  }
});

test('a source script ALMOST in the /bin/sh form, or naming something that merely shares the prefix, is left byte for byte and not counted', { timeout: 10_000 }, () => {
  const src = join(BASE, `nsrc ${++n}`, '.venv');
  const q = `"${src}/bin/python"`;
  const head = `#!/bin/sh\n'''exec' ${q} "$0" "$@"\n`;
  const scripts = {
    crlf: `#!/bin/sh\r\n'''exec' ${q} "$0" "$@"\r\n' '''\r\n${BODY}`,
    crlfline2: `#!/bin/sh\n'''exec' ${q} "$0" "$@"\r\n' '''\n${BODY}`,
    closeTrail: `${head}' ''' \n${BODY}`,
    closeMore: `${head}' ''''\n${BODY}`,
    closeBare: `${head}' ''x\n${BODY}`,
    noThird: `${head}${BODY}`,
    eofSecond: `#!/bin/sh\n'''exec' ${q} "$0" "$@"`,
    sibling: `#!/bin/sh\n'''exec' "${src}/bin-evil/python" "$0" "$@"\n' '''\n${BODY}`,
    sibling2: `#!/bin/sh\n'''exec' "${src}2/bin/python" "$0" "$@"\n' '''\n${BODY}`,
    siblingUnq: `#!/bin/sh\n'''exec' ${src}-x/bin/python "$0" "$@"\n' '''\n${BODY}`,
    siblingPlain: `#!${src}/bin-evil/python\n${BODY}`,
    siblingPlain2: `#!${src}2/bin/python\n${BODY}`,
    emptyName: `#!/bin/sh\n'''exec' "${src}/bin/" "$0" "$@"\n' '''\n${BODY}`,
    unterminated: `#!/bin/sh\n'''exec' "${src}/bin/python "$0" "$@"\n' '''\n${BODY}`,
    noArgsTail: `#!/bin/sh\n'''exec' ${q} "$0"\n' '''\n${BODY}`,
    leadingSpace: ` #!${src}/bin/python\n${BODY}`,
    shebangOnly: `#!/bin/sh\n`,
    otherOpen: `#!/bin/bash\n'''exec' ${q} "$0" "$@"\n' '''\n${BODY}`,
    openGap: `#!/bin/sh \n'''exec' ${q} "$0" "$@"\n' '''\n${BODY}`,
    fewerQuotes: `#!/bin/sh\n''exec' ${q} "$0" "$@"\n' '''\n${BODY}`,
  };
  const copy = fakeVenv(join(BASE, `ncopy ${n}`, '.venv'), scripts);
  assert.equal(relocateVenv(copy, src), 0);
  for (const [name, text] of Object.entries(scripts)) assert.equal(readFileSync(join(copy, 'bin', name), 'latin1'), text, name);
});

test('non-ASCII bytes in either path: the script runs the copy\'s interpreter, bytes kept, from both forms', { timeout: 10_000 }, () => {
  const src = join(BASE, `ünï ${++n} é`, '.venv');
  const copy = fakeVenv(join(BASE, `日本 ${n} ñ`, '.venv'), {
    a: `#!${src}/bin/python\n${BODY}`,
    b: `#!/bin/sh\n'''exec' "${src}/bin/python" "$0" "$@"\n' '''\n${BODY}é\n`,
  });
  interpreter(copy);
  assert.equal(relocateVenv(copy, src), 2);
  for (const s of ['a', 'b']) {
    const f = join(copy, 'bin', s);
    const r = run(f, BASE);
    assert.equal(r.stdout, `${f}\n`, r.stderr);
    if (PYTHON) assert.equal(compiles(f).status, 0);
  }
  assert.ok(readFileSync(join(copy, 'bin', 'b')).toString('utf8').endsWith(`${BODY}é\n`), 'the body keeps its UTF-8 bytes');
});

test('the rewrite keeps the rest of the file and the mode: a body with CRLF, NUL and a high byte, a script with no final newline, an 0o4755 / 0o555 mode', { timeout: 10_000 }, () => {
  const src = join(BASE, `ksrc${++n}`, '.venv');
  const body = 'x\r\n\0\xff\xfe\n\' \'\'\'\nlast';
  const copy = fakeVenv(join(BASE, `kcopy ${n}`, '.venv'), {
    a: Buffer.from(`#!${src}/bin/python\n${body}`, 'latin1'),
    b: Buffer.from(`#!/bin/sh\n'''exec' "${src}/bin/python" "$0" "$@"\n' '''\n${body}`, 'latin1'),
    c: `#!/bin/sh\n'''exec' "${src}/bin/python" "$0" "$@"\n' '''`,
    d: `#!${src}/bin/python`,
  });
  chmodSync(join(copy, 'bin', 'b'), 0o555);
  assert.equal(relocateVenv(copy, src), 4);
  const q = (s) => `"${copy}/bin/python"`;
  assert.equal(readFileSync(join(copy, 'bin', 'a'), 'latin1'), `#!/bin/sh\n'''exec' ${q()} "$0" "$@"\n' '''\n${body}`);
  assert.equal(readFileSync(join(copy, 'bin', 'b'), 'latin1'), `#!/bin/sh\n'''exec' ${q()} "$0" "$@"\n' '''\n${body}`);
  assert.equal(readFileSync(join(copy, 'bin', 'c'), 'latin1'), `#!/bin/sh\n'''exec' ${q()} "$0" "$@"\n' '''`);
  assert.equal(readFileSync(join(copy, 'bin', 'd'), 'latin1'), `#!/bin/sh\n'''exec' ${q()} "$0" "$@"\n' '''`);
  assert.equal(statSync(join(copy, 'bin', 'b')).mode & 0o7777, 0o555);
  assert.equal(statSync(join(copy, 'bin', 'a')).mode & 0o7777, 0o755);
});

test('a path holding a # (macOS\'s kernel ends a #! line there): the script still runs the copy\'s interpreter', { timeout: 10_000 }, () => {
  const src = join(BASE, `hsrc${++n}`, '.venv');
  for (const name of ['#', 'a#b', 'x#']) {
    const copy = fakeVenv(join(BASE, `h${n}`, name), { tool: `#!${src}/bin/python\n${BODY}` });
    interpreter(copy);
    assert.equal(relocateVenv(copy, src), 1);
    const f = join(copy, 'bin', 'tool');
    const r = run(f, BASE);
    assert.equal(r.stdout, `${f}\n`, `${name}: ${r.error ?? r.stderr}; the script opens ${JSON.stringify(readFileSync(f, 'latin1').slice(-40, -15))}`);
  }
});

test('a copy path holding a CR, a vertical tab or a form feed is whitespace: the /bin/sh form is written, and it runs the copy\'s interpreter', { timeout: 10_000 }, () => {
  const src = join(BASE, `wsrc${++n}`, '.venv');
  for (const [label, ch] of [['CR', '\r'], ['VT', '\v'], ['FF', '\f']]) {
    const copy = fakeVenv(join(BASE, `w${n}`, `a${ch}b`), { tool: `#!${src}/bin/python\n${BODY}` });
    interpreter(copy);
    assert.equal(relocateVenv(copy, src), 1);
    const f = join(copy, 'bin', 'tool');
    assert.ok(readFileSync(f, 'latin1').startsWith('#!/bin/sh\n'), `${label}: no plain line for a path with whitespace`);
    const r = run(f, BASE);
    assert.equal(r.stdout, `${f}\n`, `${label}: ${r.error ?? r.stderr}`);
  }
});

test('whatever follows the interpreter on its line starts at a tab as at a space, in both forms: name, tab and arguments kept byte for byte', { timeout: 10_000 }, () => {
  const src = join(BASE, `tsrc${++n}`, '.venv');
  const copy = fakeVenv(join(BASE, `t${n}`, '.venv'), {
    plain: `#!${src}/bin/python\t-Z\n${BODY}`,
    unq: `#!/bin/sh\n'''exec' ${src}/bin/python\t-Z "$0" "$@"\n' '''\n${BODY}`,
  });
  interpreter(copy);
  assert.equal(relocateVenv(copy, src), 2);
  assert.equal(readFileSync(join(copy, 'bin', 'plain'), 'latin1'), `#!${copy}/bin/python\t-Z\n${BODY}`);
  assert.equal(readFileSync(join(copy, 'bin', 'unq'), 'latin1'), `#!${copy}/bin/python\t-Z\n${BODY}`);
  const r = run(join(copy, 'bin', 'plain'), BASE);
  assert.equal(r.stdout, `-Z ${join(copy, 'bin', 'plain')}\n`, r.error ?? r.stderr);
});

test('every mode a script has is kept: 0444, 0500, 0750, and a setuid 04755, in both forms', { timeout: 10_000 }, () => {
  const src = join(BASE, `msrc${++n}`, '.venv');
  const modes = [0o444, 0o500, 0o750, 0o4755];
  const scripts = {};
  for (const m of modes) {
    scripts[`p${m.toString(8)}`] = `#!${src}/bin/python\n${BODY}`;
    scripts[`s${m.toString(8)}`] = shForm(`${src}/bin/python`) + BODY;
  }
  for (const copyName of [`m${n}`, `m ${n}`]) {
    const copy = fakeVenv(join(BASE, copyName, '.venv'), scripts);
    for (const [name] of Object.entries(scripts)) chmodSync(join(copy, 'bin', name), parseInt(name.slice(1), 8));
    assert.equal(relocateVenv(copy, src), modes.length * 2);
    for (const name of Object.keys(scripts)) {
      assert.equal(statSync(join(copy, 'bin', name)).mode & 0o7777, parseInt(name.slice(1), 8), `${copyName}/${name}`);
      assert.ok(readFileSync(join(copy, 'bin', name), 'latin1').includes(`${copy}/bin/python`), name);
    }
  }
});
