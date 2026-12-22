/**
 * omelette-fleet :: test/tester-debt-S6.test.mjs
 * Debt S6, the tester: the doc link check reads `<a href>` and `<img src>` in README and docs/ (spec S6.5), so a
 * stray quote in one place must not hide the links after it. test/check-doc-links.test.mjs has no row where quotes
 * pair up across a blank line or a fence.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDocLinks } from '../scripts/check-doc-links.mjs';

const BASE = mkdtempSync(join(tmpdir(), 'omelette-debt-s6-'));
after(() => rmSync(BASE, { recursive: true, force: true }));

let roots = 0;
const breaksIn = (readme) => {
  const root = join(BASE, `r${(roots += 1)}`);
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'README.md'), `${readme.join('\n')}\n`);
  return checkDocLinks(root).breaks.map((b) => `${b.line} ${b.link} ${b.reason}`);
};

// The two stray quotes pair up: read as one text, the first `<a` would run to the last `>` and swallow the image.
const OPENS = '<a title="unclosed>';
const HIDDEN = '<img src="docs/gone.png">';
const CLOSES = 'a 5" disk -->';

test('a stray quote hides no link in a later paragraph', () => {
  assert.deepEqual(breaksIn([OPENS, '', HIDDEN, '', CLOSES]), ['3 docs/gone.png no such file']);
});

test('a stray quote hides no link past a fenced block', () => {
  assert.deepEqual(breaksIn([OPENS, '```', 'x', '```', HIDDEN, '```', 'y', '```', CLOSES]), ['5 docs/gone.png no such file']);
});
