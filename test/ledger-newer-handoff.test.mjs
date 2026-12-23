/**
 * omelette-fleet :: test/ledger-newer-handoff.test.mjs
 * honest-runs E, the reading: the last handoff of the archived ledgers, later than the handoff the print shows — by
 * date, then HH:MM; a missing time 00:00 on the shown side and 23:59 on the archived side; a tie counts — read from the
 * newest twenty archived ledgers by modification time, each from its last MiB, archive/ by lstat.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { handoffStamp, laneArchiveName, newerArchivedHandoff } from '../core/ledger.mjs';
import { ledger, project } from './fixtures/ledger-1.7.3.mjs';

/** An archived ledger whose last handoff heading is `heading`, its mtime `at` when given. */
const archived = (p, name, heading, at) => {
  const path = p.write(`.omelette/archive/${name}`, ledger('feat/gone', heading, 'state', 'closed 2026-12-05T21:10:00.000Z by sweep — 0 binding rulings → .omelette/decisions.md'));
  if (at) utimesSync(path, at, at);
  return path;
};
const day = (n) => new Date(Date.UTC(2026, 11, 1) + n * 86_400_000);

test('handoffStamp reads the heading\'s date, time and title; a heading with no date is none', () => {
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 21:03 — release out)'), { date: '2026-12-05', time: '21:03', title: 'release out' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 — no time)'), { date: '2026-12-05', time: null, title: 'no time' });
  assert.deepEqual(handoffStamp('## handoff (2026-12-05 21:03Z - utc (with parens))'), { date: '2026-12-05', time: '21:03Z', title: 'utc (with parens)' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05)'), { date: '2026-12-05', time: null, title: '' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 00:93 — no such time)'), { date: '2026-12-05', time: null, title: 'no such time' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 24:10 — no such hour)'), { date: '2026-12-05', time: null, title: 'no such hour' });
  assert.deepEqual(handoffStamp('## Handoff (2028-02-29)'), { date: '2028-02-29', time: null, title: '' });
  for (const none of ['## Handoff (2026-99-01)', '## Handoff (2026-02-29 — no such day)', '## Handoff', '## Handoff (2026-12-051 - x)', '## Handoffs (2026-12-05)', 'text']) assert.equal(handoffStamp(none), null, none);
});

test('handoffStamp reads the times the compaction gate reads: seconds and their fraction read past, one digit of hour, a T before the time; 9:05 is before 10:00', () => {
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 21:03:45 — test)'), { date: '2026-12-05', time: '21:03', title: 'test' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05 9:05 — early)'), { date: '2026-12-05', time: '09:05', title: 'early' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05T21:03:09.552Z — the hook\'s shape)'), { date: '2026-12-05', time: '21:03Z', title: 'the hook\'s shape' });
  assert.deepEqual(handoffStamp('## Handoff (2026-12-05T21:03)'), { date: '2026-12-05', time: '21:03', title: '' });
  const p = project({ git: false });
  archived(p, 'ledger-gate.md', '## Handoff (2026-12-05 9:05 — early)');
  assert.equal(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 10:00 — lane)' }), null);
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 9:04 — lane)' }), { name: 'ledger-gate.md', date: '2026-12-05', time: '09:05', title: 'early' });
});

test('a lane cut\'s fragment of a standing ledger is no candidate; a closed plan\'s ledger whose name ends in a date is', () => {
  const p = project({ git: false });
  const fragment = laneArchiveName('ledger-lane.md', '2026-12-05');
  p.write('.omelette/ledger-lane.md', ledger('main', `earlier lines: archive/${fragment}`, '', '## Handoff (2026-12-05 — kept)', 'state'));
  p.write(`.omelette/archive/${fragment}`, ledger('main', '## Handoff (2026-12-05 — first)', 'a', '## Handoff (2026-12-05 — cut)', 'b'));
  assert.equal(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 — kept)' }), null);
  archived(p, 'ledger-release-2026-12-05.md', '## Handoff (2026-12-05 — release out)');
  p.write('.omelette/ledger-release.md', ledger('feat/release', '## Handoff (2026-12-04 — a plan of that name, not standing)'));
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 — kept)' }), { name: 'ledger-release-2026-12-05.md', date: '2026-12-05', time: null, title: 'release out' });
});

test('the spec\'s first fixture, same day: by HH:MM; with no times the shown counts 00:00 and the archived 23:59; a tie counts', () => {
  const p = project({ git: false });
  archived(p, 'ledger-gate.md', '## Handoff (2026-12-05 21:03 — gate-tells merged)');
  const found = { name: 'ledger-gate.md', date: '2026-12-05', time: '21:03', title: 'gate-tells merged' };
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 15:00 — lane)' }), found);
  assert.equal(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 21:30 — lane)' }), null);
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 21:03 — lane)' }), found, 'a tie');
  assert.deepEqual(newerArchivedHandoff(p.dir, { shown: '## Handoff (2026-12-05 — lane)' }), found, 'the shown date alone is 00:00');
  const q = project({ git: false });
  archived(q, 'ledger-gate.md', '## Handoff (2026-12-05 — no time)');
  assert.deepEqual(newerArchivedHandoff(q.dir, { shown: '## Handoff (2026-12-05 23:58 — lane)' }), { name: 'ledger-gate.md', date: '2026-12-05', time: null, title: 'no time' }, 'the archived date alone is 23:59');
  assert.equal(newerArchivedHandoff(q.dir, { shown: '## Handoff (2026-12-06 — next day)' }), null);
  assert.equal(newerArchivedHandoff(q.dir, { shown: '## Handoff' }), null, 'a shown heading with no date: nothing to compare');
});

test('no handoff shown: the latest archived handoff by its stamp, whatever the files\' order', () => {
  const p = project({ git: false });
  archived(p, 'ledger-a.md', '## Handoff (2026-12-04 09:00 — a)', day(10));
  archived(p, 'ledger-b.md', '## Handoff (2026-12-05 08:00 — b)', day(1));
  archived(p, 'ledger-c.md', '## Handoff', day(20));
  assert.deepEqual(newerArchivedHandoff(p.dir), { name: 'ledger-b.md', date: '2026-12-05', time: '08:00', title: 'b' });
});

test('only the newest twenty archived ledgers by modification time are read', () => {
  const p = project({ git: false });
  archived(p, 'ledger-a00.md', '## Handoff (2026-12-31 — oldest file, latest stamp)', day(0));
  for (let i = 1; i <= 20; i++) archived(p, `ledger-a${String(i).padStart(2, '0')}.md`, `## Handoff (2026-12-${String(i).padStart(2, '0')} — ${i})`, day(i));
  assert.equal(newerArchivedHandoff(p.dir).name, 'ledger-a20.md');
  const path = join(p.dir, '.omelette', 'archive', 'ledger-a00.md');
  utimesSync(path, day(30), day(30));
  assert.equal(newerArchivedHandoff(p.dir).name, 'ledger-a00.md');
});

test('each archived ledger is read from its last MiB, its last handoff the one outside a fence', () => {
  const p = project({ git: false });
  const filler = Array.from({ length: 12_000 }, (_, i) => `- line ${i} ${'x'.repeat(90)}`);
  p.write('.omelette/archive/ledger-head.md', ledger('feat/gone', '## Handoff (2026-12-30 — above the last MiB)', ...filler));
  p.write('.omelette/archive/ledger-tail.md', ledger('feat/gone', ...filler, '## Handoff (2026-12-10 — at the end)', 'state'));
  p.write('.omelette/archive/ledger-fenced.md', ledger('feat/gone', '## Handoff (2026-12-09 — real)', 'state', '```', '## Handoff (2026-12-29 — quoted)', '```'));
  assert.deepEqual(newerArchivedHandoff(p.dir), { name: 'ledger-tail.md', date: '2026-12-10', time: null, title: 'at the end' });
});

test('archive/ and .omelette are taken by lstat: a link is not followed; a directory named like a ledger, or another name, is no ledger', () => {
  const p = project({ git: false });
  const elsewhere = project({ git: false });
  archived(elsewhere, 'ledger-x.md', '## Handoff (2026-12-05 21:03 — elsewhere)');
  symlinkSync(join(elsewhere.dir, '.omelette', 'archive'), join(p.dir, '.omelette', 'archive'));
  assert.equal(newerArchivedHandoff(p.dir), null);
  const q = project({ git: false });
  mkdirSync(join(q.dir, '.omelette', 'archive', 'ledger-dir.md'), { recursive: true });
  q.write('.omelette/archive/notes.md', '## Handoff (2026-12-05 — not a ledger name)\n');
  assert.equal(newerArchivedHandoff(q.dir), null);
});

test('several shown headings, every open ledger\'s: the archived one must be no earlier than each dated one', () => {
  const p = project({ git: false });
  archived(p, 'ledger-gate.md', '## Handoff (2026-12-05 21:03 — gate-tells merged)');
  const lane = '## Handoff (2026-12-05 15:00 — lane)';
  assert.equal(newerArchivedHandoff(p.dir, { shown: [lane, '## Handoff (2026-12-06 10:00 — a later plan)'] }), null, 'one open ledger is later');
  assert.equal(newerArchivedHandoff(p.dir, { shown: [lane, '## Handoff'] }).name, 'ledger-gate.md', 'an undated one beside a dated one is passed over');
  assert.equal(newerArchivedHandoff(p.dir, { shown: ['## Handoff'] }), null, 'none dated: nothing to compare');
  assert.equal(newerArchivedHandoff(p.dir, { shown: [] }).name, 'ledger-gate.md', 'none shown');
});
