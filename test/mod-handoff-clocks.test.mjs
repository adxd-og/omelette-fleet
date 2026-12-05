/**
 * omelette-fleet :: test/mod-handoff-clocks.test.mjs
 * gate-tells D, the clock: a handoff heading's `<date> HH:MM` is fresh within
 * 30 minutes of now read as the machine's local time or as UTC, `HH:MMZ` as
 * UTC only, the date going with the time's reading. A row that tells the two
 * readings apart pins the process's zone (a runtime change of process.env.TZ,
 * which Node honours on POSIX since v13; a runtime that ignores it skips the
 * row), so the rows hold on a runner in UTC and on a machine that is not.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastHandoffFresh } from '../mods/omelette-fleet/hooks/handoff.mjs';

/** Zones without daylight saving, each with the offset `getTimezoneOffset` answers in it. */
const KOLKATA = ['Asia/Kolkata', -330];
const JOHANNESBURG = ['Africa/Johannesburg', -120];
const BOGOTA = ['America/Bogota', 300];

/** Runs `fn` with the process in `zone`, then puts the zone back; a runtime that ignores a TZ set at run time skips the row. */
function inZone(t, [zone, offset], fn) {
  const was = process.env.TZ;
  process.env.TZ = zone;
  try {
    if (new Date(Date.UTC(2026, 11, 5, 12)).getTimezoneOffset() !== offset) {
      t.skip(`this runtime ignores TZ=${zone} set at run time: nothing to tell apart`);
      return;
    }
    fn();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}

/** A ledger whose last handoff heading carries `stamp`. */
const head = (stamp) => `# ledger x\nbranch: feat/x\n\n## Handoff (${stamp} — x)\nnext: run npm test\n`;

test('the case the spec opened on: 13:13 written in UTC on a machine two hours ahead is fresh at 15:14 local and stale at 15:44', (t) => {
  inZone(t, JOHANNESBURG, () => {
    assert.equal(lastHandoffFresh(head('2026-12-05 13:13'), Date.UTC(2026, 11, 5, 13, 14)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 13:13'), Date.UTC(2026, 11, 5, 13, 44)), false);
  });
});

test('a time by the machine\'s clock is fresh within 30 minutes and stale past them, east and west of UTC', (t) => {
  for (const zone of [KOLKATA, BOGOTA]) {
    inZone(t, zone, () => {
      assert.equal(lastHandoffFresh(head('2026-12-05 14:05'), new Date(2026, 11, 5, 14, 30).getTime()), true, zone[0]);
      assert.equal(lastHandoffFresh(head('2026-12-05 14:05'), new Date(2026, 11, 5, 14, 40).getTime()), false, zone[0]);
    });
  }
});

test('a time in UTC is fresh within 30 minutes and stale past them, east and west of UTC', (t) => {
  for (const zone of [KOLKATA, BOGOTA]) {
    inZone(t, zone, () => {
      assert.equal(lastHandoffFresh(head('2026-12-05 14:05'), Date.UTC(2026, 11, 5, 14, 30)), true, zone[0]);
      assert.equal(lastHandoffFresh(head('2026-12-05 14:05'), Date.UTC(2026, 11, 5, 14, 40)), false, zone[0]);
    });
  }
});

test('`HH:MMZ` is read as UTC only: fresh by UTC, stale at the same wall time read locally, where the bare time is fresh', (t) => {
  inZone(t, KOLKATA, () => {
    const local = new Date(2026, 11, 5, 14, 30).getTime();
    assert.equal(lastHandoffFresh(head('2026-12-05 14:05Z'), Date.UTC(2026, 11, 5, 14, 30)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 14:05Z'), local), false);
    assert.equal(lastHandoffFresh(head('2026-12-05 14:05'), local), true);
  });
});

test('a UTC stamp across local midnight is read on its UTC day: east of UTC its date is the local yesterday, west of UTC the local tomorrow', (t) => {
  inZone(t, KOLKATA, () => {
    const now = Date.UTC(2026, 11, 5, 18, 40); // 00:10 on Dec 6, local
    assert.equal(new Date(now).getDate(), 6);
    assert.equal(lastHandoffFresh(head('2026-12-05 18:35'), now), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 18:05'), now), false);
  });
  inZone(t, BOGOTA, () => {
    const now = Date.UTC(2026, 11, 6, 1, 10); // 20:10 on Dec 5, local
    assert.equal(new Date(now).getDate(), 5);
    assert.equal(lastHandoffFresh(head('2026-12-06 01:05'), now), true);
    assert.equal(lastHandoffFresh(head('2026-12-06 00:35'), now), false);
  });
});

test('seconds after the time are read past, after a blank or a `T`, in both readings', (t) => {
  inZone(t, JOHANNESBURG, () => {
    for (const stamp of ['2026-12-05 14:05:30', '2026-12-05T14:05:30']) {
      assert.equal(lastHandoffFresh(head(stamp), Date.UTC(2026, 11, 5, 12, 20)), true, stamp);
      assert.equal(lastHandoffFresh(head(stamp), Date.UTC(2026, 11, 5, 14, 20)), true, stamp);
      assert.equal(lastHandoffFresh(head(stamp), Date.UTC(2026, 11, 5, 21, 0)), false, stamp);
    }
  });
});

test('a time with seconds or a fraction and `Z`, the ISO form in either case, is read as UTC only', (t) => {
  inZone(t, JOHANNESBURG, () => {
    for (const stamp of ['2026-12-05 14:05:30Z', '2026-12-05T14:05:30.552Z', '2026-12-05t14:05z']) {
      assert.equal(lastHandoffFresh(head(stamp), Date.UTC(2026, 11, 5, 12, 20)), false, stamp);
      assert.equal(lastHandoffFresh(head(stamp), Date.UTC(2026, 11, 5, 14, 20)), true, stamp);
    }
    assert.equal(lastHandoffFresh(head('2026-12-05T14:05:30.552Z'), Date.UTC(2026, 11, 5, 21, 0)), false);
  });
});

test('a malformed time after the date is stale, not read as the date alone', (t) => {
  inZone(t, JOHANNESBURG, () => {
    assert.equal(lastHandoffFresh(head('2026-12-05 14:055'), Date.UTC(2026, 11, 5, 12, 6)), false);
    assert.equal(lastHandoffFresh(head('2026-12-05 14:055'), Date.UTC(2026, 11, 5, 14, 6)), false);
    for (const stamp of ['2026-12-05 14:5', '2026-12-05 14:05:3', '2026-12-05 14:05:30:10']) {
      assert.equal(lastHandoffFresh(head(stamp), Date.UTC(2026, 11, 5, 12, 6)), false, stamp);
    }
  });
});

test('a one-digit hour is a time, fresh in either reading', (t) => {
  inZone(t, JOHANNESBURG, () => {
    assert.equal(lastHandoffFresh(head('2026-12-05 9:05'), Date.UTC(2026, 11, 5, 7, 10)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 9:05'), Date.UTC(2026, 11, 5, 9, 10)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05 9:05'), Date.UTC(2026, 11, 5, 14, 0)), false);
  });
});

test('text after a date that is no time leaves the heading dated-only, fresh for its local day', (t) => {
  inZone(t, JOHANNESBURG, () => {
    assert.equal(lastHandoffFresh(head('2026-12-05 3 tasks left'), Date.UTC(2026, 11, 5, 12, 6)), true);
    assert.equal(lastHandoffFresh(head('2026-12-05Tuesday'), Date.UTC(2026, 11, 5, 12, 6)), true);
  });
});

test('a timed stamp that names no instant is stale in either reading: month 13, the 31st of November', () => {
  assert.equal(lastHandoffFresh(head('2026-13-03 14:25'), Date.UTC(2027, 0, 3, 14, 25)), false);
  assert.equal(lastHandoffFresh(head('2026-11-31 00:10'), Date.UTC(2026, 11, 1, 0, 10)), false);
});
