/**
 * Debt plan, task C6 — the rows the tester of the pointer readers adds: the
 * session's rulings on the near-miss grammar that no other row pins.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePointers } from '../core/check.mjs';

const verdicts = (line) => parsePointers(line).map((p) => (p.malformed ? 'malformed' : 'pointer'));

test('parsePointers: a `git show <hash>:<path>:75` citation stays prose, in backticks as much as bare', () => {
  for (const line of [
    '- git show b9d9b6b:docs/a-design.md:75 · `a line of a commit` · claim',
    '- `git show b9d9b6b:docs/a-design.md:75` · `a line of a commit` · claim',
    '`git show b9d9b6b:docs/a-design.md:75` · a line of a commit',
  ]) {
    assert.deepEqual(verdicts(line), [], line);
  }
});

test('parsePointers: a label counts up to 48 characters, with a fragment behind it or without one', () => {
  const label = (n) => `${'n'.repeat(n - 1)}:`;
  for (const rest of ['core/a.mjs:3 · claim', '`core/a.mjs:3` · `frag ment here` · claim']) {
    assert.deepEqual(verdicts(`${label(48)} ${rest}`), ['malformed'], `48: ${rest}`);
    assert.deepEqual(verdicts(`${label(49)} ${rest}`), [], `49: ${rest}`);
  }
});

test('parsePointers: a checkbox or a bold label is enough, with no fragment behind the pointer', () => {
  for (const line of [
    '- [ ] core/a.mjs:3 · a claim and no fragment',
    '[x] `core/a.mjs:3` · a claim and no fragment',
    '- **Location:** `core/a.mjs:3` · a claim and no fragment',
  ]) {
    assert.deepEqual(verdicts(line), ['malformed'], line);
  }
});

test('parsePointers: a table row full of pointer-like marks is read in linear time', () => {
  // Every mark is a candidate (no letter in its path, so none ends the walk): each may look back only so far.
  const row = `|${':1 · '.repeat(20_000)}`;
  const before = process.cpuUsage();
  assert.deepEqual(verdicts(row), []);
  const spent = process.cpuUsage(before);
  assert.ok((spent.user + spent.system) / 1000 < 2000, 'a look back to the start of the line at every mark is quadratic');
});

test('parsePointers: a later cell of a table row is read however long the cells before it are', () => {
  const row = `| ${'a sentence about the finding. '.repeat(40)}| \`core/a.mjs:3\` · \`frag ment here\` | claim |`;
  assert.ok(row.indexOf('core/a.mjs') > 1000);
  assert.deepEqual(verdicts(row), ['malformed']);
});
