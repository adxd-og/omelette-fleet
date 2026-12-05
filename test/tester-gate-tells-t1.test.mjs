/**
 * omelette-fleet :: test/tester-gate-tells-t1.test.mjs
 * gate-tells Task 1 (D, the clock), edges the implementer's rows leave open:
 * the 30-minute bound to the millisecond in the UTC reading (both sides, bare
 * and `Z`), and a minute field of 60, which Date.UTC would roll into the next
 * hour and so read as a valid time. The zone is pinned at run time; a runtime
 * that ignores it skips the row that needs it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastHandoffFresh, FRESH_MS } from '../mods/omelette-fleet/hooks/handoff.mjs';

const head = (stamp) => `# ledger x\nbranch: feat/x\n\n## Handoff (${stamp} — x)\nnext: run npm test\n`;

test('the UTC reading keeps the bound inclusive to the millisecond, behind and ahead, bare and `Z` (Kolkata, where the local reading is 5.5 hours away)', (t) => {
  const was = process.env.TZ;
  process.env.TZ = 'Asia/Kolkata';
  try {
    if (new Date(Date.UTC(2026, 11, 5, 12)).getTimezoneOffset() !== -330) {
      t.skip('this runtime ignores TZ set at run time');
      return;
    }
    const stamped = Date.UTC(2026, 11, 5, 14, 5);
    for (const stamp of ['2026-12-05 14:05', '2026-12-05 14:05Z']) {
      assert.equal(lastHandoffFresh(head(stamp), stamped + FRESH_MS), true, `${stamp}: exactly 30 minutes after`);
      assert.equal(lastHandoffFresh(head(stamp), stamped + FRESH_MS + 1), false, `${stamp}: 1 ms past 30 minutes after`);
      assert.equal(lastHandoffFresh(head(stamp), stamped - FRESH_MS), true, `${stamp}: exactly 30 minutes ahead`);
      assert.equal(lastHandoffFresh(head(stamp), stamped - FRESH_MS - 1), false, `${stamp}: 1 ms past 30 minutes ahead`);
    }
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test('minute 60 names no time: stale in either reading, bare or `Z`, even where Date.UTC would roll it to a minute that is now', () => {
  const now = Date.UTC(2026, 11, 5, 15, 0);
  for (const stamp of ['2026-12-05 14:60', '2026-12-05 14:60Z', '2026-12-05 23:60']) {
    assert.equal(lastHandoffFresh(head(stamp), now), false, stamp);
  }
  assert.equal(lastHandoffFresh(head('2026-12-05 14:60'), new Date(2026, 11, 5, 15, 0).getTime()), false, 'read at local 15:00');
});
