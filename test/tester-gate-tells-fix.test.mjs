/**
 * omelette-fleet :: test/tester-gate-tells-fix.test.mjs
 * Tester rows for the gate-tells fix round (design D, "The time's forms": a
 * time is HH:MM or H:MM after blanks or one `T`, then optionally `:SS` and a
 * fraction, read past, then optionally `Z`; a date followed by digits and a
 * colon that are no such time names no instant and is stale; a date with no
 * time stays fresh for its local day). What test/mod-handoff-clocks.test.mjs
 * leaves to a wrong implementation, each row kept because a mutant of
 * hooks/handoff.mjs only it kills: the separators (several blanks, a tab, a
 * blank and a `T`), a malformed time after those separators, an hour of three
 * digits, `Z` after an hour of one digit, a heading ended by `)` or by nothing,
 * and a dated-only heading whose title opens with digits and a colon.
 * A row that tells the local reading from the UTC one pins the zone
 * (Africa/Johannesburg, UTC+2, no daylight saving) and skips when the runtime
 * ignores it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastHandoffFresh } from '../mods/omelette-fleet/hooks/handoff.mjs';

const ZONE = ['Africa/Johannesburg', -120];

/** Runs `fn` with the process in ZONE, then puts the zone back; a runtime that ignores a TZ set at run time skips the row. */
function inZone(t, fn) {
  const was = process.env.TZ;
  process.env.TZ = ZONE[0];
  try {
    if (new Date(Date.UTC(2026, 11, 5, 12)).getTimezoneOffset() !== ZONE[1]) {
      t.skip(`this runtime ignores TZ=${ZONE[0]} set at run time: nothing to tell apart`);
      return;
    }
    fn();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}

/** A ledger whose last handoff heading carries `stamp` and then the rest of the line `tail`. */
const head = (stamp, tail = ' — x)') => `# ledger x\nbranch: feat/x\n\n## Handoff (${stamp}${tail}\nnext: run npm test\n`;

/** 14:05 on Dec 5, read by the local clock (UTC+2) it is 12:05 UTC; read as UTC it is 14:05 UTC. */
const BY_LOCAL = Date.UTC(2026, 11, 5, 12, 20);
const BY_UTC = Date.UTC(2026, 11, 5, 14, 20);
const NEITHER = Date.UTC(2026, 11, 5, 21, 0); // 23:00 local, still Dec 5 there
const LOCAL_NOON = new Date(2026, 11, 5, 12, 6).getTime();
const LOCAL_NEXT_DAY = new Date(2026, 11, 6, 12, 6).getTime();

test('a time after several blanks, a tab, a mix of both, or one `T` is a time: fresh in either reading, stale past 30 minutes of both', (t) => {
  inZone(t, () => {
    for (const stamp of ['2026-12-05   14:05', '2026-12-05\t14:05', '2026-12-05 \t 14:05', '2026-12-05T14:05', '2026-12-05t14:05']) {
      assert.equal(lastHandoffFresh(head(stamp), BY_LOCAL), true, `${JSON.stringify(stamp)} by local`);
      assert.equal(lastHandoffFresh(head(stamp), BY_UTC), true, `${JSON.stringify(stamp)} by UTC`);
      assert.equal(lastHandoffFresh(head(stamp), NEITHER), false, `${JSON.stringify(stamp)} far from both`);
    }
  });
});

test('a blank AND a `T` is not "blanks or one T": the heading is dated-only, fresh for its local day whatever the hour', (t) => {
  inZone(t, () => {
    assert.equal(lastHandoffFresh(head('2026-12-05 T14:05'), NEITHER), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 T14:05'), LOCAL_NEXT_DAY), false);
  });
});

test('digits and a colon after several blanks or a tab that are no time are stale, as after one blank: the stale reading does not depend on the separator', (t) => {
  inZone(t, () => {
    for (const stamp of ['2026-12-05  14:055', '2026-12-05\t14:5', '2026-12-05 \t 14:05:3', '2026-12-05   3: the plan']) {
      assert.equal(lastHandoffFresh(head(stamp), BY_LOCAL), false, `${JSON.stringify(stamp)} by local`);
      assert.equal(lastHandoffFresh(head(stamp), BY_UTC), false, `${JSON.stringify(stamp)} by UTC`);
      assert.equal(lastHandoffFresh(head(stamp), LOCAL_NOON), false, `${JSON.stringify(stamp)} on its day`);
    }
  });
});

test('a time glued to more digits, or an hour of three digits, is no time: stale, not the date alone', (t) => {
  inZone(t, () => {
    for (const stamp of ['2026-12-05 14:0530', '2026-12-05 114:05', '2026-12-05 123:45', '2026-12-05T14:055Z']) {
      assert.equal(lastHandoffFresh(head(stamp), BY_LOCAL), false, `${JSON.stringify(stamp)} by local`);
      assert.equal(lastHandoffFresh(head(stamp), BY_UTC), false, `${JSON.stringify(stamp)} by UTC`);
      assert.equal(lastHandoffFresh(head(stamp), LOCAL_NOON), false, `${JSON.stringify(stamp)} on its day`);
    }
  });
});

test('`Z` after an hour of one digit, with and without seconds and a fraction, reads as UTC only', (t) => {
  inZone(t, () => {
    // 9:05Z is 09:05 UTC, which is 11:05 local: fresh at 09:20 UTC, stale at the 07:20 UTC where the bare 9:05 is fresh by local reading.
    assert.equal(lastHandoffFresh(head('2026-12-05 9:05Z'), Date.UTC(2026, 11, 5, 9, 20)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 9:05Z'), Date.UTC(2026, 11, 5, 7, 20)), false);
    assert.equal(lastHandoffFresh(head('2026-12-05T9:05:30.5Z'), Date.UTC(2026, 11, 5, 7, 20)), false);
    assert.equal(lastHandoffFresh(head('2026-12-05T9:05:30.5Z'), Date.UTC(2026, 11, 5, 9, 20)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 9:05'), Date.UTC(2026, 11, 5, 7, 20)), true);
  });
});

test('a heading that ends right after the time, by `)` or by nothing, reads the time all the same', (t) => {
  inZone(t, () => {
    for (const [stamp, tail] of [['2026-12-05 14:05', ')'], ['2026-12-05 14:05', ''], ['2026-12-05T14:05:30', ')'], ['2026-12-05T14:05:30.5', ''], ['2026-12-05 14:05', ' )']]) {
      const label = JSON.stringify(stamp + tail);
      assert.equal(lastHandoffFresh(head(stamp, tail), BY_LOCAL), true, `${label} by local`);
      assert.equal(lastHandoffFresh(head(stamp, tail), BY_UTC), true, `${label} by UTC`);
      assert.equal(lastHandoffFresh(head(stamp, tail), NEITHER), false, `${label} far from both`);
    }
    for (const tail of [')', '', ' — x)']) {
      assert.equal(lastHandoffFresh(head('2026-12-05T14:05:30Z', tail), BY_LOCAL), false, `Z ${JSON.stringify(tail)} by local`);
      assert.equal(lastHandoffFresh(head('2026-12-05T14:05:30Z', tail), BY_UTC), true, `Z ${JSON.stringify(tail)} by UTC`);
    }
  });
});

test('a dated-only heading whose title opens with digits and a colon after the dash stays fresh for its local day, and not past it', (t) => {
  inZone(t, () => {
    for (const title of ['3: the plan', '14:05 the plan', '2: 3: x']) {
      const tail = ` — ${title})`;
      assert.equal(lastHandoffFresh(head('2026-12-05', tail), LOCAL_NOON), true, title);
      assert.equal(lastHandoffFresh(head('2026-12-05', tail), NEITHER), true, `${title} late in the day`);
      assert.equal(lastHandoffFresh(head('2026-12-05', tail), LOCAL_NEXT_DAY), false, `${title} the next day`);
    }
  });
});

test('digits and a colon right after the date, with no dash between, are no time and stale; a colon alone right after the date is stale too', (t) => {
  inZone(t, () => {
    assert.equal(lastHandoffFresh(head('2026-12-05 3', ': the plan)'), LOCAL_NOON), false);
    assert.equal(lastHandoffFresh(head('2026-12-05T3', ': the plan)'), LOCAL_NOON), false);
    assert.equal(lastHandoffFresh(head('2026-12-05', ': the plan)'), LOCAL_NOON), false);
  });
});
