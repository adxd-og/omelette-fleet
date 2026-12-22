// scripts/check-doc-links.mjs — relative links and anchors in README.md and docs/*.md, on a
// fixture written here (never the real docs): GitHub's slug rule, what is not a link, and the
// CLI's output and exit codes.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDocLinks, run } from '../scripts/check-doc-links.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check-doc-links.mjs');
const BASE = mkdtempSync(join(tmpdir(), 'doc-links-'));
after(() => rmSync(BASE, { recursive: true, force: true }));

const README = [
  '# Fixture',
  '',
  '[good file](docs/GUIDE.md) ![picture](docs/pic.png)',
  '[missing file](docs/NOPE.md) ![missing picture](docs/gone.png)',
  '[good heading](docs/GUIDE.md#getting-started)',
  '[missing anchor](docs/GUIDE.md#nowhere)',
  '[a id](docs/GUIDE.md#the-spot) [a name](docs/GUIDE.md#old-name)',
  '[angle text](docs/GUIDE.md#the-_result-tool)',
  '[backticks and punctuation](docs/GUIDE.md#omelette-fleet-results---stats-unit--what-it-prints)',
  '[second Notes](docs/GUIDE.md#notes-1) [third Notes](docs/GUIDE.md#notes-2)',
  '[same file](#fixture) [same file, no such heading](#no-such-heading)',
  '[absolute](https://example.com/missing.md) [mail](mailto:nobody@example.com) [protocol-relative](//example.com/missing.md)',
  '[outside the root, though the file is there](../outside.md)',
  '[into a subdirectory](docs/sub/INNER.md#inner)',
  '',
  '```text',
  '[in a fence](docs/FENCED.md)',
  '```',
  '`[in a code span](docs/SPANNED.md)`',
];
const GUIDE = [
  '# Guide',
  '',
  '## Getting started',
  '',
  '<a id="the-spot"></a>',
  'Text with <a name="old-name">an old name</a>.',
  '',
  '## The <unit>_result tool',
  '',
  '## `omelette-fleet results --stats [<unit>]` — **what** [it](GUIDE.md) _prints_!',
  '',
  '## Notes',
  '',
  '## Notes',
  '',
  '[back to a heading README lacks](../README.md#no-heading-here)',
];

const ROOT = join(BASE, 'repo');
mkdirSync(join(ROOT, 'docs', 'sub'), { recursive: true });
writeFileSync(join(ROOT, 'README.md'), README.join('\n') + '\n');
writeFileSync(join(ROOT, 'docs', 'GUIDE.md'), GUIDE.join('\n') + '\n');
writeFileSync(join(ROOT, 'docs', 'pic.png'), 'not really a png\n');
// docs/sub/ is a link target, not a source: its broken link is never reported.
writeFileSync(join(ROOT, 'docs', 'sub', 'INNER.md'), '# Inner\n\n[broken, but docs/sub/ is not read](NOPE.md)\n');
writeFileSync(join(BASE, 'outside.md'), '# Outside\n');

const result = checkDocLinks(ROOT);
const reasonOf = (file, link) => result.breaks.find((b) => b.file === file && b.link === link)?.reason;
const lineOf = (lines, needle) => lines.findIndex((l) => l.includes(needle)) + 1;

test('a link and an image to files that exist are no break', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md'), undefined);
  assert.equal(reasonOf('README.md', 'docs/pic.png'), undefined);
});

test('a link and an image to a missing file are "no such file"', () => {
  assert.equal(reasonOf('README.md', 'docs/NOPE.md'), 'no such file');
  assert.equal(reasonOf('README.md', 'docs/gone.png'), 'no such file');
});

test('a fragment a heading of the target yields is no break', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#getting-started'), undefined);
});

test('a fragment nothing in the target yields is "no such anchor"', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#nowhere'), 'no such anchor');
});

test('<a id> and <a name> are anchors', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#the-spot'), undefined);
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#old-name'), undefined);
});

test('a heading holding <unit> angle text is slugged with the tag dropped', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#the-_result-tool'), undefined);
});

test('a heading with a code span, emphasis, a link and punctuation is slugged from its text', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#omelette-fleet-results---stats-unit--what-it-prints'), undefined);
});

test('a repeated heading is reached with -1, and only as often as it repeats', () => {
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#notes-1'), undefined);
  assert.equal(reasonOf('README.md', 'docs/GUIDE.md#notes-2'), 'no such anchor');
});

test('a bare #fragment is looked up in the file that holds it', () => {
  assert.equal(reasonOf('README.md', '#fixture'), undefined);
  assert.equal(reasonOf('README.md', '#no-such-heading'), 'no such anchor');
});

test('a link inside a fenced block or a code span is not a link', () => {
  assert.deepEqual(result.breaks.filter((b) => /FENCED|SPANNED/.test(b.link)), []);
});

test('absolute URLs, mailto: and protocol-relative links are skipped', () => {
  assert.deepEqual(result.breaks.filter((b) => /example\.com/.test(b.link)), []);
});

// One root per call, README.md and evals/README.md as given; `file:line link reason` for each break.
let roots = 0;
const breaksIn = (readme, evals) => {
  const root = join(BASE, `html-${(roots += 1)}`);
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(join(root, 'evals'));
  writeFileSync(join(root, 'README.md'), readme.join('\n') + '\n');
  writeFileSync(join(root, 'docs', 'A.md'), '# A\n');
  writeFileSync(join(root, 'docs', 'pic.png'), 'x');
  if (evals) writeFileSync(join(root, 'evals', 'README.md'), evals.join('\n') + '\n');
  return checkDocLinks(root).breaks.map((b) => `${b.file}:${b.line} ${b.link} ${b.reason}`);
};

test('<img src> and <a href> are links by the rules of a markdown link', () => {
  assert.deepEqual(breaksIn([
    '<img src="docs/pic.png" alt="ok"> <a href="docs/A.md#a">ok</a> <a href="#x"></a><a id="x"></a>',
    '<img src="docs/gone.png" alt="x"> <a href="docs/A.md#nowhere">x</a> <a href="../out.md">x</a>',
    '<a href="https://example.com/n.md"><img src="//example.com/n.png"></a> <a href="mailto:a@example.com">x</a>',
    '`<img src="docs/spanned.png">` \\<a href="docs/escaped.md">',
    '```html',
    '<img src="docs/fenced.png">',
    '```',
  ]), [
    'README.md:2 docs/gone.png no such file',
    'README.md:2 docs/A.md#nowhere no such anchor',
    'README.md:2 ../out.md outside the root',
  ]);
});

test('an HTML link is found however its tag is written, and only in its own attribute', () => {
  assert.deepEqual(breaksIn([
    "<IMG alt=\"a > b\" SRC='docs/n1.png'/> <a class=x href=docs/N2.md>x</a>",
    '<img',
    '  alt="over three lines"',
    '  src="docs/n3.png">',
    '',
    '<img alt="src=docs/alt.png" data-src="docs/data.png" src="docs/pic.png"> <abbr href="docs/abbr.md">x</abbr>',
  ]), [
    'README.md:1 docs/n1.png no such file',
    'README.md:1 docs/N2.md no such file',
    'README.md:2 docs/n3.png no such file',
  ]);
});

test('evals/README.md is read too, its links relative to evals/', () => {
  assert.deepEqual(breaksIn(['# R'], ['[ok](../docs/A.md#a) <img src="../docs/pic.png">', '[x](docs/A.md) <img src="charts/gone.svg">']), [
    'evals/README.md:2 docs/A.md no such file',
    'evals/README.md:2 charts/gone.svg no such file',
  ]);
});

test('the CLI prints one sorted file:line · link · reason per break and the counts, and exits 1', () => {
  const r = spawnSync(process.execPath, [SCRIPT, ROOT], { encoding: 'utf8', timeout: 5000 });
  assert.equal(r.stderr, '');
  assert.equal(r.status, 1);
  const at = (needle) => lineOf(README, needle);
  assert.deepEqual(r.stdout.split('\n'), [
    `README.md:${at('docs/NOPE.md')} · docs/NOPE.md · no such file`,
    `README.md:${at('docs/gone.png')} · docs/gone.png · no such file`,
    `README.md:${at('#nowhere')} · docs/GUIDE.md#nowhere · no such anchor`,
    `README.md:${at('#notes-2')} · docs/GUIDE.md#notes-2 · no such anchor`,
    `README.md:${at('#no-such-heading')} · #no-such-heading · no such anchor`,
    `README.md:${at('../outside.md')} · ../outside.md · outside the root`,
    `docs/GUIDE.md:${lineOf(GUIDE, '#no-heading-here')} · ../README.md#no-heading-here · no such anchor`,
    'check-doc-links: 2 files, 18 links, 7 broken',
    '',
  ]);
});

test('run: exit 0 when nothing is broken, 2 for a root with neither README.md nor docs/', () => {
  const clean = join(BASE, 'clean');
  mkdirSync(clean);
  writeFileSync(join(clean, 'README.md'), '# Clean\n\n[self](README.md)\n');
  assert.deepEqual(run([clean]), { code: 0, stdout: 'check-doc-links: 1 file, 1 link, 0 broken\n', stderr: '' });
  const empty = join(BASE, 'empty');
  mkdirSync(empty);
  const r = run([empty]);
  assert.equal(r.code, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /usage: node scripts\/check-doc-links\.mjs \[root\]/);
});
