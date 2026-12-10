// scripts/check-doc-links.mjs — what test/check-doc-links.test.mjs leaves open: link forms (title,
// angle brackets, percent-encoding, root-relative), non-markdown targets, fences of every kind,
// closing hashes, unicode slugs, several links on one line, CRLF, the CLI's own exit codes, and
// the script run through a symlink. Fixtures are written here; no test reads the real docs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDocLinks } from '../scripts/check-doc-links.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check-doc-links.mjs');
const BASE = mkdtempSync(join(tmpdir(), 'doc-links-tester-'));
after(() => rmSync(BASE, { recursive: true, force: true }));

let n = 0;
/** A fixture root from `{ 'README.md': text, 'docs/A.md': text, ... }`; returns its path. */
function fixture(files) {
  const root = join(BASE, `r${(n += 1)}`);
  mkdirSync(root, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
/** `file:line link reason` for every break of a fixture. */
const breaksOf = (files) => checkDocLinks(fixture(files)).breaks.map((b) => `${b.file}:${b.line} ${b.link} ${b.reason}`);
const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 5000 });

test('a title, angle brackets, percent-encoding, a query string and a root-relative path are read as the link they are', () => {
  const found = breaksOf({
    'README.md': [
      '[t](docs/A.md "a title") [t](docs/A.md#x \'a title\') [t](docs/A.md (a title))',
      '[t](<docs/a b.md>) [t](<docs/a b.md#x>) [t](docs/a%20b.md#x)',
      '[t](docs/A.md?plain=1#x) [t](/docs/A.md#x)',
      '[t](docs/NOPE.md "a title") [t](<docs/no pe.md>) [t](docs/no%20pe.md) [t](/docs/NOPE.md)',
    ].join('\n') + '\n',
    'docs/A.md': '# X\n',
    'docs/a b.md': '# X\n',
  });
  assert.deepEqual(found, [
    'README.md:4 docs/NOPE.md no such file',
    'README.md:4 docs/no pe.md no such file',
    'README.md:4 docs/no%20pe.md no such file',
    'README.md:4 /docs/NOPE.md no such file',
  ]);
});

test('a link text that holds a code span, a nested bracket or an image is still a link', () => {
  const found = breaksOf({
    'README.md': [
      '[`code`](docs/N1.md) [a [b] c](docs/N2.md) [![badge](docs/pic.png)](docs/N3.md)',
      '``[double](docs/N4.md)`` and `[single](docs/N5.md)`',
    ].join('\n') + '\n',
    'docs/pic.png': 'x',
  });
  assert.deepEqual(found, [
    'README.md:1 docs/N1.md no such file',
    'README.md:1 docs/N2.md no such file',
    'README.md:1 docs/N3.md no such file',
  ]);
});

test('a fragment on a target that is not markdown is not looked up, and an empty link or fragment is no break', () => {
  assert.deepEqual(breaksOf({
    'README.md': '[t](docs/code.txt#L10) [t](docs/pic.png#x) [t]() [t](#) [t](docs/A.md#) [t](docs/gone.txt#L1)\n',
    'docs/code.txt': 'x',
    'docs/pic.png': 'x',
    'docs/A.md': '# X\n',
  }), ['README.md:1 docs/gone.txt#L1 no such file']);
});

test('a heading or an <a id> inside a fenced block of any kind yields no anchor, and the heading after the fence does', () => {
  const found = breaksOf({
    'README.md': [
      '[t](docs/A.md#in-backticks) [t](docs/A.md#in-tildes) [t](docs/A.md#in-long) [t](docs/A.md#fenced-id)',
      '[t](docs/A.md#inner-fence) [t](docs/A.md#after-all-fences)',
    ].join('\n') + '\n',
    'docs/A.md': [
      '# A',
      '```',
      '# in backticks',
      '<a id="fenced-id"></a>',
      '```',
      '~~~',
      '# in tildes',
      '~~~',
      '````',
      '```',
      '# inner fence',
      '```',
      '# in long',
      '````',
      '# After all fences',
    ].join('\n') + '\n',
  });
  assert.deepEqual(found, [
    'README.md:1 docs/A.md#in-backticks no such anchor',
    'README.md:1 docs/A.md#in-tildes no such anchor',
    'README.md:1 docs/A.md#in-long no such anchor',
    'README.md:1 docs/A.md#fenced-id no such anchor',
    'README.md:2 docs/A.md#inner-fence no such anchor',
  ]);
});

test('a link inside a ~~~ fence or a fence longer than three backticks is not a link; the line after the fence is', () => {
  assert.deepEqual(breaksOf({
    'README.md': [
      '~~~',
      '[t](docs/N1.md)',
      '~~~',
      '````md',
      '```',
      '[t](docs/N2.md)',
      '```',
      '````',
      '[t](docs/N3.md)',
    ].join('\n') + '\n',
  }), ['README.md:9 docs/N3.md no such file']);
});

test('closing hashes of an ATX heading are not part of its slug; a # glued to the text is', () => {
  assert.deepEqual(breaksOf({
    'README.md': '[t](docs/A.md#closed) [t](docs/A.md#closed-) [t](docs/A.md#c) [t](docs/A.md#spaced)\n',
    'docs/A.md': '## Closed ##\n\n# C#\n\n###   Spaced   ###   \n',
  }), ['README.md:1 docs/A.md#closed- no such anchor']);
});

test('slugs keep unicode letters, digits and underscores, drop punctuation, and a percent-encoded fragment is decoded', () => {
  assert.deepEqual(breaksOf({
    'README.md': [
      '[t](docs/A.md#ünïcode-straße) [t](docs/A.md#привет-мир) [t](docs/A.md#%C3%BCn%C3%AFcode-stra%C3%9Fe)',
      '[t](docs/A.md#snake_case-v12) [t](docs/A.md#ab-c-d) [t](docs/A.md#step-3-do-it)',
    ].join('\n') + '\n',
    'docs/A.md': [
      '# Ünïcode Straße',
      '# Привет мир',
      '# snake_case v1.2',
      '# A/B (C), D.',
      '# Step 3: do it!',
    ].join('\n') + '\n',
  }), []);
});

test('three headings of one text are reached as text, text-1 and text-2, however their markup differs', () => {
  assert.deepEqual(breaksOf({
    'README.md': '[t](docs/A.md#notes) [t](docs/A.md#notes-1) [t](docs/A.md#notes-2) [t](docs/A.md#notes-3)\n',
    'docs/A.md': '## Notes\n\n## *Notes*\n\n## `Notes`\n',
  }), ['README.md:1 docs/A.md#notes-3 no such anchor']);
});

test('a bare #fragment in a docs file is looked up in that file, not in README.md', () => {
  assert.deepEqual(breaksOf({
    'README.md': '# Readme heading\n\n[t](#readme-heading)\n',
    'docs/A.md': '# A heading\n\n[t](#a-heading) [t](#readme-heading)\n',
  }), ['docs/A.md:3 #readme-heading no such anchor']);
});

test('several links on a line are all reported on that line, CRLF files count lines like LF files, and files sort README then docs', () => {
  assert.deepEqual(breaksOf({
    'README.md': '# R\r\n\r\n[a](docs/N1.md) text [b](docs/N2.md#x) text [c](docs/N3.md)\r\n',
    'docs/B.md': '[t](N5.md)\n\n\n[t](N4.md)\n',
    'docs/A.md': '```\r\nx\r\n```\r\n[t](N6.md)\r\n',
  }), [
    'README.md:3 docs/N1.md no such file',
    'README.md:3 docs/N2.md#x no such file',
    'README.md:3 docs/N3.md no such file',
    'docs/A.md:4 N6.md no such file',
    'docs/B.md:1 N5.md no such file',
    'docs/B.md:4 N4.md no such file',
  ]);
});

test('every way out of the root is "outside the root", the target existing or not, an anchor on it or not', () => {
  const root = fixture({
    'README.md': [
      '[t](../outside.md#h) [t](docs/../../outside.md) [t](/../outside.md) [t](%2e%2e/outside.md)',
      '[t](../repo-sibling/a.md) [t](docs/..%2f..%2foutside.md) [t](docs/../README.md#x)',
    ].join('\n') + '\n',
    'docs/A.md': '[t](../../outside.md) [t](../README.md)\n',
  });
  writeFileSync(join(root, '..', 'outside.md'), '# H\n');
  mkdirSync(join(root, '..', 'repo-sibling'), { recursive: true });
  writeFileSync(join(root, '..', 'repo-sibling', 'a.md'), '# A\n');
  const found = checkDocLinks(root).breaks.map((b) => `${b.file}:${b.line} ${b.link} ${b.reason}`);
  assert.deepEqual(found, [
    'README.md:1 ../outside.md#h outside the root',
    'README.md:1 docs/../../outside.md outside the root',
    'README.md:1 /../outside.md outside the root',
    'README.md:1 %2e%2e/outside.md outside the root',
    'README.md:2 ../repo-sibling/a.md outside the root',
    'README.md:2 docs/..%2f..%2foutside.md outside the root',
    'README.md:2 docs/../README.md#x no such anchor',
    'docs/A.md:1 ../../outside.md outside the root',
  ]);
});

test('the CLI: exit 0 and the counts for a clean root, exit 2 and the usage on stderr for two roots or a root with nothing to read', () => {
  const clean = fixture({ 'README.md': '# R\n\n[t](docs/A.md#a)\n', 'docs/A.md': '# A\n' });
  const ok = cli(clean);
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, 'check-doc-links: 2 files, 1 link, 0 broken\n');
  assert.equal(ok.stderr, '');

  const two = cli(clean, clean);
  assert.equal(two.status, 2);
  assert.equal(two.stdout, '');
  assert.match(two.stderr, /usage: node scripts\/check-doc-links\.mjs \[root\]/);

  const nothing = cli(join(BASE, 'does-not-exist'));
  assert.equal(nothing.status, 2);
  assert.equal(nothing.stdout, '');
  assert.match(nothing.stderr, /usage: node scripts\/check-doc-links\.mjs \[root\]/);
});

test('a root with only docs/ is read; a root with only README.md is read', () => {
  assert.deepEqual(breaksOf({ 'docs/A.md': '[t](N.md)\n' }), ['docs/A.md:1 N.md no such file']);
  assert.deepEqual(breaksOf({ 'README.md': '[t](N.md)\n' }), ['README.md:1 N.md no such file']);
});

// The release gate may reach the script through a symlinked path (a symlinked checkout, a linked
// script): the gate has to run then too, never print nothing and exit 0.
test('run through a symlink to the script (or through a symlinked directory), the CLI still checks and exits 1 on a break', () => {
  const real = join(BASE, 'real', 'scripts');
  mkdirSync(real, { recursive: true });
  copyFileSync(SCRIPT, join(real, 'check-doc-links.mjs'));
  symlinkSync(join(real, 'check-doc-links.mjs'), join(BASE, 'linked-script.mjs'));
  symlinkSync(join(BASE, 'real'), join(BASE, 'linked-dir'));
  const broken = fixture({ 'README.md': '[t](docs/NOPE.md)\n' });
  for (const entry of [join(BASE, 'linked-script.mjs'), join(BASE, 'linked-dir', 'scripts', 'check-doc-links.mjs')]) {
    const r = spawnSync(process.execPath, [entry, broken], { encoding: 'utf8', timeout: 5000 });
    assert.equal(r.status, 1, `${entry}: ${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /README\.md:1 · docs\/NOPE\.md · no such file\n/);
  }
});

test('a link inside a double-backtick code span that holds a backtick is not a link', () => {
  assert.deepEqual(breaksOf({
    'README.md': [
      '`` a ` [t](docs/N2.md) `` and [t](docs/N3.md)',
    ].join('\n') + '\n',
  }), ['README.md:1 docs/N3.md no such file']);
});

test('a heading of a CRLF file is an anchor, an <a id> in single quotes is one, a code span\'s and an indented "heading" are not', () => {
  assert.deepEqual(breaksOf({
    'README.md': '[t](docs/A.md#crlf-heading) [t](docs/A.md#single) [t](docs/A.md#in-span) [t](docs/A.md#indented) [t](docs/A.md#four)\n',
    'docs/A.md': "# CRLF heading\r\n\r\n<a id='single'></a>\r\n\r\n`<a id=\"in-span\">`\r\n\r\n    # Indented\r\n\r\n   # Four\r\n",
  }), [
    'README.md:1 docs/A.md#in-span no such anchor',
    'README.md:1 docs/A.md#indented no such anchor',
  ]);
});

test('a malformed percent escape and a directory named like a markdown file do not crash the check', () => {
  const root = fixture({
    'README.md': '[t](docs/100%25.md) [t](docs/100%.md) [t](docs/dir.md#x) [t](docs/100%.md#x)\n',
    'docs/100%.md': '# X\n',
    'docs/dir.md/keep': '',
  });
  const found = checkDocLinks(root).breaks.map((b) => `${b.file}:${b.line} ${b.link} ${b.reason}`);
  assert.deepEqual(found, []);
});

test('three backticks and text on one line are a code span, not a fence; a fence line with an info string does not close a fence', () => {
  assert.deepEqual(breaksOf({
    'README.md': '```x``` is inline\n[t](docs/N1.md)\n[t](docs/A.md#not-closed) [t](docs/A.md#closed)\n',
    'docs/A.md': '# A\n```\n```js\n# Not closed\n```\n# Closed\n',
  }), ['README.md:2 docs/N1.md no such file', 'README.md:3 docs/A.md#not-closed no such anchor']);
});

test('the CLI reads a root that holds only docs/, and reports its breaks with exit 1', () => {
  const r = cli(fixture({ 'docs/A.md': '[t](N.md)\n' }));
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'docs/A.md:1 · N.md · no such file\ncheck-doc-links: 1 file, 1 link, 1 broken\n');
});

// Imported where there is no script path (node -e, stdin), the module only exports: it runs nothing.
test('imported from node -e, the module prints nothing and leaves the exit code alone', () => {
  const r = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(SCRIPT)}).then((m) => console.log(typeof m.checkDocLinks))`], { encoding: 'utf8', timeout: 5000 });
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, 'function\n');
  assert.equal(r.status, 0);
});
