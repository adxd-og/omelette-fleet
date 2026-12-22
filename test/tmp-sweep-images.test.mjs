// Tester rows for spec 2026-12-22-audit-fixes Task 4 that test/tmp-sweep.test.mjs leaves unpinned: "never
// swept, whatever its age" (its stale rows are 25 hours old), "starts with" (its names are the prefix and
// six characters), and the other side of the exception — a directory of the same vendor that is not an
// image result still goes. Every row works under a base of its own; the real temp directory is never swept.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweep } from '../scripts/tmp-sweep.mjs';

const B = mkdtempSync(join(tmpdir(), 'tmp-sweep-images-'));
after(() => rmSync(B, { recursive: true, force: true }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Math.floor(Date.now() / 1000) * 1000;

test('the exception is the three image prefixes, at any age, and nothing else of those vendors', () => {
  const root = mkdtempSync(join(B, 'root-'));
  const kept = [
    'omelette-gemini-image-Ab12Cd',
    'omelette-codex-image-Ab12Cd',
    'omelette-grok-image-Ab12Cd',
    'omelette-gemini-image-more-Ab12Cd',
    'omelette-codex-image-more-Ab12Cd',
  ];
  const gone = ['omelette-codex-research-Ab12Cd', 'omelette-gemini-research-Ab12Cd', 'omelette-grok-research-Ab12Cd'];
  for (const name of [...kept, ...gone]) {
    const p = join(root, name);
    mkdirSync(p);
    const t = new Date(NOW - 3650 * DAY);
    utimesSync(p, t, t);
  }
  assert.deepEqual(sweep({ root, now: NOW }).removed.sort(), gone);
  assert.deepEqual(readdirSync(root).sort(), [...kept].sort());
});
