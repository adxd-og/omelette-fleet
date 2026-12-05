# Plan: the compaction gate tells the model (the next patch release)

**Goal.** Fix the mod's `handoffGate`: the first skip of a hold tells the model to write the handoff (A), an automatic compaction is held for three requests at most (B), never inside the last tenth of the model's window (C), and a handoff is fresh in either clock and in any open ledger (D).

**Architecture.** All behaviour is in `mods/omelette-fleet/hooks/register.tsx` (`gateSkip` and three small helpers beside it) and `mods/omelette-fleet/hooks/handoff.mjs` (`lastHandoffFresh`); the hold is one new `$.state` value declared in `mods/omelette-fleet/types/index.d.ts`. The gate's rows are kit tests in `mods/omelette-fleet/tests/register.test.ts` (run by `claude plugin test`, never by `npm test`); the clock's pure rows are node tests under `test/`, where the process's zone can be pinned.

**Tech stack.** Node >= 20, zero runtime dependencies; `npm test`; the Claude Code mod API of 2.1.337 (`$.session.append`, `$.session.usage`, `$.state`, the `claude-code/testing` kit).

**Spec:** `docs/superpowers/specs/2026-12-05-gate-tells-design.md` (lines 1–100, whole; approved 2026-12-05 with its five calls). BASE `27e3bfb` on `feat/gate-tells`.

Read for this plan, at that BASE: `mods/omelette-fleet/hooks/register.tsx` 1–767 (whole); `mods/omelette-fleet/hooks/handoff.mjs` 1–148 (whole); `mods/omelette-fleet/types/index.d.ts` 1–50; `mods/omelette-fleet/.claude-plugin/plugin.json` (whole); `mods/omelette-fleet/tests/register.test.ts` 1–180, 1547–1752, 2250–2594; `test/mod-handoff-1.8.0.test.mjs` (whole); `test/tester-1.8.0-task9.test.mjs` 1–75; `test/mod-skeleton.test.mjs` 60–120; `test/tester-1.7.3-sweep.test.mjs` 125–138 (the in-repo precedent for a runtime `TZ` switch); `docs/CONFIG.md` 195–205, 661–672; `docs/MODS.md` 1–12, 89–93, 125, 146–170; `docs/ORCHESTRATION.md` 240; `docs/SECURITY.md` 545; `README.md` 148; `rules/omelette-fleet.md` 37; `CHANGELOG.md` 1–30, 119; `package.json`; `.github/workflows/test.yml` (matrix: Node 20 and 22, Ubuntu and macOS). The session's probe report (`.omelette/reports/gate-tells-probes.md` of the live checkout, read only) and the probe mod's `hooks/register.ts`. The engine's declarations for 2.1.337 (the plugin-authoring skill's `types/claude-code.d.ts`): the header 1–40; `session.usage` 3895–3935; `session.append` 4090–4106; `$.state` 4900–4942; `HookBudget` 7853–7880; `SessionAppendArgs` / `Input` / `Result` 16519–16779; `session.compact` 16827–16942; `SessionContextBreakdown` / `SessionContextUsage` 16952–17092; `SessionUsage` / `SessionUsageArgs` 18331–18386; the kit's `Mock` / `MockSession` / `test` 24823–24951, 25341–25390.

No scout map. The session's pointers, each opened and true at BASE: `register.tsx:38` (`handoffSkip`), `:41` (`GATE_SKIP`), `:42` (`GATE_PASS_MS`), `:524` (`gateSkip`), `:690` / `:697` (the hook); `handoff.mjs:38` (`lastHandoffFresh`), `:48` (the local reading), `:145` (`newestOpenLedger`) — the `STAMP` regex is at `:22`, its comment at `:21`; `register.test.ts:1555` and `:2257` (`const SKIP`).

Run by the planner: on Node 20.19.5 (macOS), `process.env.TZ = 'Asia/Kolkata'` set at run time made `new Date(2026, 11, 5, 12).getTimezoneOffset()` answer `-330`, `'America/Bogota'` `300`, `'UTC'` `0`, and `delete process.env.TZ` brought back the machine's `-120`. **Not run:** Node 22, and any Linux runner; Node's own docs give the runtime change on POSIX since v13. Every zone-pinned row checks the offset it got and skips when the runtime ignored the change (the precedent in `test/tester-1.7.3-sweep.test.mjs:126–136`).

| Task | What | Files | Coder |
|---|---|---|---|
| [1](#task-1--a-handoffs-time-in-either-clock) | D, the clock: `HH:MM` local or UTC, `HH:MMZ` UTC only | `handoff.mjs`, `test/mod-handoff-clocks.test.mjs` (new), two node tests, one kit row | `omelette-coder-medium` |
| [2](#task-2--every-open-ledger-is-asked) | D, the ledger: every open ledger is asked | `register.tsx`, `handoff.mjs`, kit rows | `omelette-coder-medium` |
| [3](#task-3--never-a-full-context) | C: never held within a tenth of the model's window | `register.tsx`, kit helpers and rows | `omelette-coder-medium` |
| [4](#task-4--the-model-is-told) | A: the skip appends the instruction | `register.tsx`, kit rows | `omelette-coder` — the kit's `mock.session` and an awaited `$.session.append` were never run here |
| [5](#task-5--the-hold) | B: three skips for an automatic compaction in a hold of ten minutes, the instruction once per hold, a hold past its ten minutes starting over | `register.tsx`, `types/index.d.ts`, kit rows | `omelette-coder-medium` |
| [6](#task-6--the-options-description) | The option's description in the manifest | `plugin.json`, `test/mod-skeleton.test.mjs` | a cheaper model, one docs dispatch for 6–8, after 1–5 are committed |
| [7](#task-7--the-docs) | CONFIG (both places), MODS, ORCHESTRATION, SECURITY, README | docs | the same docs dispatch |
| [8](#task-8--changelog-and-version) | CHANGELOG entry; the version bump at the release | `CHANGELOG.md`, `package.json`, `plugin.json` | the same docs dispatch (entry); the session (number, bump) |

Tasks run in order and each leaves both suites green; each is one commit by the session. Line numbers are BASE's; from Task 2 on an edit finds its place by the old text or the test title quoted beside the number, since earlier tasks move the lines. The commit commands below end in `-m "$TRAILERS"`: the committing session's own two attribution lines (`Co-Authored-By`, `Claude-Session`).

## Global constraints

The spec's values, verbatim:

- The instruction: `omelette-fleet: a compaction was held back — no open ledger has a handoff block of the last 30 minutes. Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine's clock, six fields); the next compaction will pass.`
- «The first skip of a hold hands the model one instruction, from the `session.compact` hook itself as it answers `{ skip }`: `$.session.append` with a `user` row (probe 2 — the row is stored at once and goes out with the very request the skip lets through, as a conversation message, not in the system prompt).»
- «Once per hold, on the first skip: a second and a third skip say nothing more. A skipped `/compact` appends it too, so it rides the person's next prompt.»
- B, as the session amended it on 2026-12-05 (the spec's row «the fourth inside those ten minutes, or any after them → passes», read literally, lets a `/compact` skipped in the morning buy the afternoon's automatic compaction a free pass; the shipped gate skips again after its ten minutes, and so does this one):

  | Attempt | The open ledgers | Answer |
  |---|---|---|
  | any | one has a fresh handoff | passes, and the hold ends |
  | no hold, or a hold whose first skip is more than ten minutes old | none fresh | a new hold: skip, the instruction of A |
  | inside a hold's ten minutes, an automatic attempt while the hold's skips are fewer than three | none fresh | skip, silently |
  | inside a hold's ten minutes, a `/compact` | — | passes (its limit of one is used by any skip of the hold) |
  | inside a hold's ten minutes, the fourth attempt (three skips made) | — | passes, whatever was written |

  A compaction that passes ends the hold. The bound against a model that ignores every instruction is C, not B.

- «For `/compact` the count does not change: one skip, the person's second `/compact` within ten minutes passes.»
- C: «A compaction is not skipped when the context is within 10 % of the model's own window, read inside the hook with `$.session.usage({ breakdown: 'summary' })` — `session.measure` does not fire at an attempt (probe 4). […] A reading that fails or carries no window: the gate does not skip.»
- D, the clock: «A heading's `<date> HH:MM` is fresh when it lies within 30 minutes of now read as local time **or** read as UTC; `HH:MMZ` is read as UTC only. The date is taken with the same reading (a UTC stamp just after local midnight belongs to the UTC day). The rules line and the instruction of A keep asking for the machine's time (`date`), which stays the form to write.»
- D, the ledger: «The gate asks every open ledger, and one fresh last handoff among them passes. «The newest open ledger» leaves the notice's reasoning and the docs.»
- Stays out: «The 30 minutes, a heading with a date and no time (fresh for its day, as today), the notice's text, the option and its default (off). `precompute` and `plugin` compactions and a sub-agent's own: never gated, as today. The mod writing a handoff itself: its content is the model's. Starting a turn after a skipped `/compact`: the person is at the prompt and reads the notice.»
- A failure even if it works: «A message to the model that rewrites the system prompt or anything else ahead of the conversation, so that the step before a compaction is paid at the uncached price. A gate that can hold a session whose context is full. A hold with no bound.»

The session's, binding on every task:

- No new option, no change of the option's default (off), of the notice's text (`no handoff in the last 30 minutes: write one, then compact again`), of the 30 minutes, of the `precompute` / `plugin` / sub-agent exemptions. Never `prompt.compose`.
- The gate fails open: an error reading usage, ledgers or state, or appending, lets the compaction through (the hook keeps `gateSkip(...).catch(() => undefined)`), and an append that throws never crashes the hook.
- `$` is spelled `$.noun.method(...)` literally, as the file's header says.
- Tests: `npm test`; one node file `npm run test:file -- test/x.test.mjs`, never a bare `node --test` (it leaves its scratch in the OS temp directory). The kit: `claude plugin test mods/omelette-fleet` from the worktree's root. A test only where it earns its place; no test on the text of a source file or a doc. Kit rows stay zone-independent by construction: the kit runs in the engine's process, whose zone a test cannot set.
- Probes a coder runs: no shell loops, every child process under a 5 s timeout, no nested `claude` session (`claude plugin test` and `claude plugin validate` are runners, not sessions).
- Everything runs in the `feat/gate-tells` worktree, never in the live checkout (the operator's sessions load the mod from it). Coders never commit. No absolute home path and no personal data in any committed file.

## Review focus

Input classes no task's tests cover, each with the task that should answer for it:

- **An awaited `$.session.append` in a real session.** The probe never awaited it; its promise settled after `session.compact out` and before the next `turn.step`. If a real engine resolves it only after the hook returns, every first skip stalls for the hook budget (10 s) and then passes. → Task 4; the live gate.
- **An interactive session's automatic compaction** (all probes were `-p`). → Task 5; the live gate.
- **A model that ignores every instruction, its automatic attempts more than ten minutes apart**: each attempt finds its hold over and opens a new one — skipped, told again — so none passes until C lets one through at 90 % of the window, the latest a compaction can run. → Task 5 (the eleven-minute row) and Task 3 (the boundary rows); the live gate.
- **A clock that moves back mid-hold** (`now < at`): the age is negative, the hold goes on until its skips are spent. → Task 5.
- **A hot reload of the mod mid-hold**: `$.state` keeps `handoffHold` and the new module reads it. → Task 5.
- **A heading stamped the ISO way**, `## Handoff (2026-12-05T13:13Z — …)`, the form of the hook's own `## Compaction` stamps: `STAMP` needs a blank before the time, so it reads a date alone, fresh all local day — today's behaviour, unchanged. → Task 1 ([open question 4](#open-questions)).
- **A lowercase `z`** after the time: `STAMP` is case-insensitive, so `14:05z` is UTC only too. → Task 1.
- **A local time in a daylight-saving gap or overlap** (`02:30` on a spring-forward day): `new Date(y, m, d, h, mi)` moves it by the hour; the UTC reading is unaffected. → Task 1.
- **One of several open ledgers whose read fails**: `openLedgers` skips it and the others decide. → Task 2.
- **A reading with `tokens` and no `breakdown`** (no session bound): the gate measures by `tokens` alone. → Task 3.

## Task 1 — a handoff's time in either clock

Coder: `omelette-coder-medium`.

**Consumes:** `lastHandoffFresh(text: string, now: number): boolean`, `STAMP`, `FRESH_MS` (`mods/omelette-fleet/hooks/handoff.mjs:15–49`).
**Produces:** the same signature under the new rule; `STAMP`'s group 6 is the `Z`. Tasks 2–5 rely on it only through `lastHandoffFresh`.

**Files:**
- Modify `mods/omelette-fleet/hooks/handoff.mjs:21–22` (`STAMP`) and `:27–49` (`lastHandoffFresh` and its doc).
- Create `test/mod-handoff-clocks.test.mjs`.
- Modify `test/mod-handoff-1.8.0.test.mjs:1–8` (header) and after `:19` (the zone pin).
- Modify `test/tester-1.8.0-task9.test.mjs` after `:22` (the zone pin) and `:29–32` (the midnight row).
- Modify `mods/omelette-fleet/tests/register.test.ts:2270` (a helper after it) and `:2446–2453` (one row).

Why the two existing node files are pinned: under the new rule a stale row must be stale in both readings, and four of their rows (`mod-handoff-1.8.0` 14:40 and 13:30; `tester-1.8.0-task9` 14:35:01 and the 09:00-at-18:00 row) turn fresh in the UTC reading on a zone between UTC+0:01 and UTC+1:05 or near UTC−1 (CET among them). At UTC+5:30 (Asia/Kolkata, no daylight saving) every row of both files holds, each checked by hand against both readings; on a UTC runner both readings coincide and every row holds too.

- [ ] **Step 1: the new node test file.** Create `test/mod-handoff-clocks.test.mjs`:

```js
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

test('a timed stamp that names no instant is stale in either reading: month 13, the 31st of November', () => {
  assert.equal(lastHandoffFresh(head('2026-13-03 14:25'), Date.UTC(2027, 0, 3, 14, 25)), false);
  assert.equal(lastHandoffFresh(head('2026-11-31 00:10'), Date.UTC(2026, 11, 1, 0, 10)), false);
});
```

The last row needs no zone: without the check it guards, the UTC reading alone (`Date.UTC` rolls month 13 into January and the 31st of November into December 1) is fresh in any zone.

- [ ] **Step 2: pin the two existing node files, flip the midnight row.**

In `test/mod-handoff-1.8.0.test.mjs`, header lines 3–5, old:

```
 * The handoff's pure half in the mod (1.8.0, Task 9): `lastHandoffFresh`, the
 * compaction gate's freshness rule (the last handoff heading, its local date,
 * its HH:MM within 30 minutes), and the marker by which the mod knows the
```

new:

```
 * The handoff's pure half in the mod (1.8.0, Task 9): `lastHandoffFresh`, the
 * compaction gate's freshness rule (the last handoff heading, its local date,
 * its HH:MM within 30 minutes, read locally or as UTC since gate-tells), and the marker by which the mod knows the
```

and after line 19 (`const ROOT = …`), insert:

```js

// gate-tells D reads HH:MM in either clock, so a stale row must be stale read locally and read as UTC. Pinned at
// UTC+5:30 (no daylight saving), where every row below holds; on a zone about an hour from UTC some would not.
process.env.TZ = 'Asia/Kolkata';
```

The guard runs these files spawn get an explicit `env` without `TZ`, so the pin stays in the test process.

In `test/tester-1.8.0-task9.test.mjs`, after line 22 (`const ROOT = …`), insert the same three lines (comment and `process.env.TZ = 'Asia/Kolkata';`). Then lines 29–32, old:

```js
test('a heading dated yesterday is stale even 11 minutes old across midnight (the date must be today)', () => {
  assert.equal(lastHandoffFresh('## Handoff (2026-11-04 23:59 — x)\n', at('2026-11-05', 0, 10)), false);
  assert.equal(lastHandoffFresh('## Handoff (2026-11-04 23:59 — x)\n', at('2026-11-04', 23, 59, 30)), true);
});
```

new:

```js
test('a timed heading 11 minutes old across local midnight is fresh, its date read with its time (gate-tells D); 50 minutes old it is stale', () => {
  assert.equal(lastHandoffFresh('## Handoff (2026-11-04 23:59 — x)\n', at('2026-11-05', 0, 10)), true);
  assert.equal(lastHandoffFresh('## Handoff (2026-11-04 23:59 — x)\n', at('2026-11-04', 23, 59, 30)), true);
  assert.equal(lastHandoffFresh('## Handoff (2026-11-04 23:20 — x)\n', at('2026-11-05', 0, 10)), false);
});
```

- [ ] **Step 3: the kit row, made zone-independent.** In `mods/omelette-fleet/tests/register.test.ts`, after line 2270 (`const heading = (at: number) => …`), insert:

```ts
  /** `at`'s date and time in UTC, as a heading spells them; with `Z` after it the gate reads UTC only. */
  const utcStamp = (at: number) => {
    const d = new Date(at)

    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  }
```

Lines 2446–2453, old:

```ts
  test('a fresh heading with a time 5 minutes old passes, spends no allowance, and a heading 31 minutes old is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const ledgers: Record<string, Entry> = { 'ledger-x.md': { text: ledgerOf('main', heading(NOON - 5 * MIN)), mtimeMs: NOON } }
    engine(on, { ledgers })
    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
    ledgers['ledger-x.md'] = { text: ledgerOf('main', heading(NOON - 31 * MIN)), mtimeMs: NOON }
    expect(await $.session.compact(compact('manual')), 'the earlier pass did not use the allowance').toEqual({ skip: SKIP })
  })
```

new:

```ts
  test('a heading 5 minutes old by the machine\'s clock passes, one 5 minutes old by UTC passes, neither spends the allowance, and a `Z` heading 31 minutes old is skipped (each holds in any zone)', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const ledgers: Record<string, Entry> = { 'ledger-x.md': { text: ledgerOf('main', heading(NOON - 5 * MIN)), mtimeMs: NOON } }
    engine(on, { ledgers })
    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
    ledgers['ledger-x.md'] = { text: ledgerOf('main', `## Handoff (${utcStamp(NOON - 5 * MIN)} — written in UTC)`), mtimeMs: NOON }
    expect(await $.session.compact(compact('manual')), 'the UTC reading').toEqual(COMPACTED)
    ledgers['ledger-x.md'] = { text: ledgerOf('main', `## Handoff (${utcStamp(NOON - 31 * MIN)}Z — written in UTC)`), mtimeMs: NOON }
    expect(await $.session.compact(compact('manual')), 'the earlier passes did not use the allowance').toEqual({ skip: SKIP })
  })
```

(A bare UTC stamp 31 minutes old would not do: its local reading is fresh on a zone about an hour from UTC. The `Z` stamp has one reading.)

- [ ] **Step 4: run, expect failures.** `npm run test:file -- test/mod-handoff-clocks.test.mjs test/mod-handoff-1.8.0.test.mjs test/tester-1.8.0-task9.test.mjs` — `# fail 5`: four rows of the new file (the spec's case, the UTC clock, `Z`, the midnight row) and the flipped midnight row; the new file's local-clock and malformed rows pass already. `claude plugin test mods/omelette-fleet` — on a machine not in UTC, 1 failure: the row above, at `'the UTC reading'`.

- [ ] **Step 5: implement.** `mods/omelette-fleet/hooks/handoff.mjs` lines 21–22, old:

```js
/** The heading's stamp: `## Handoff (2026-11-03 — title)` or `## Handoff (2026-11-03 14:05 — title)`. */
const STAMP = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4})-(\d{2})-(\d{2})(?:[ \t]+(\d{2}):(\d{2}))?(?![\d:])/i;
```

new:

```js
/** The heading's stamp: `## Handoff (2026-11-03 — title)`, `## Handoff (2026-11-03 14:05 — title)`, or `14:05Z` for a time in UTC. */
const STAMP = /^##[ \t]+handoff[ \t]*\([ \t]*(\d{4})-(\d{2})-(\d{2})(?:[ \t]+(\d{2}):(\d{2})(Z)?)?(?![\d:])/i;
```

Lines 27–49 (the doc comment and the function), old: from `/**` above `export function lastHandoffFresh` through its closing `}`. New:

```js
/**
 * Whether the last handoff heading anywhere in `text` is fresh at `now`. A
 * heading with a date alone is fresh for that local date. A heading with
 * HH:MM is fresh when its date and time lie within FRESH_MS of `now` (before
 * it, or ahead by a skew of at most as much) read as the machine's local time
 * or read as UTC; with `Z` after the time, read as UTC only. The date goes
 * with the time's reading, so a UTC stamp just past local midnight counts on
 * its UTC day. A date and time that name no instant (month 13, the 31st of
 * November, hour 24) are stale. No heading, or a last heading with no date, is
 * stale. The mod reads a ledger whole, under `$.fs.read`'s 4 MiB bound: a
 * longer one is never read and is stale (openLedgers hands it on with no text).
 * @param {string} text the ledger
 * @param {number} now milliseconds since the epoch
 * @returns {boolean}
 */
export function lastHandoffFresh(text, now) {
  const last = String(text ?? '').split(LINE_BREAK).findLast((line) => HANDOFF_HEADING.test(line));
  const stamp = last === undefined ? null : STAMP.exec(last);
  if (!stamp) return false;
  const [year, month, day] = [stamp[1], stamp[2], stamp[3]].map(Number);
  if (stamp[4] === undefined) {
    const today = new Date(now);
    return year === today.getFullYear() && month === today.getMonth() + 1 && day === today.getDate();
  }
  const [hours, minutes] = [Number(stamp[4]), Number(stamp[5])];
  const utc = new Date(Date.UTC(year, month - 1, day, hours, minutes));
  if (hours > 23 || minutes > 59 || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return false;
  const readings = stamp[6] === undefined ? [utc.getTime(), new Date(year, month - 1, day, hours, minutes).getTime()] : [utc.getTime()];
  return readings.some((at) => Math.abs(now - at) <= FRESH_MS);
}
```

- [ ] **Step 6: run, expect green.** The three node files: `# fail 0`, the new file's 6 tests passing (a `# skipped` count above 0 means the runtime ignored `TZ`: report it). `npm test`: `# fail 0`, 6 tests more than the baseline. `claude plugin test mods/omelette-fleet`: 0 failures, the same test count as the baseline. If `claude` is not available, say so under `OPEN QUESTIONS`; the session runs it before the commit.

- [ ] **Step 7: commit (the session).**

```
git add mods/omelette-fleet/hooks/handoff.mjs test/mod-handoff-clocks.test.mjs test/mod-handoff-1.8.0.test.mjs test/tester-1.8.0-task9.test.mjs mods/omelette-fleet/tests/register.test.ts
git commit -m "fix: the compaction gate reads a handoff's time by the machine's clock or by UTC" -m "A session copies the hook's UTC stamps: on a machine two hours ahead its handoff read as two hours old, and the gate refused a /compact typed a minute after it. HH:MMZ is UTC only; the date goes with the time's reading; a timed stamp that names no instant stays stale." -m "$TRAILERS"
```

## Task 2 — every open ledger is asked

Coder: `omelette-coder-medium`. After Task 1.

**Consumes:** `openLedgers($, cwd): Promise<{ name: string, mtimeMs: number, text: string }[]>` (`handoff.mjs:113`), `lastHandoffFresh` (Task 1).
**Produces:** `lacksHandoff($: EngineInterface, now: number): Promise<boolean>` in `register.tsx`, used by Tasks 3–5; `newestOpenLedger` is gone.

**Files:**
- Modify `mods/omelette-fleet/hooks/register.tsx:15–16` (header), `:27` (import), `:517–541` (`gateSkip` and its doc), `:688–689` (the hook's comment).
- Modify `mods/omelette-fleet/hooks/handoff.mjs:139–148` (delete `newestOpenLedger`).
- Modify `mods/omelette-fleet/tests/register.test.ts:2455–2467` (one row replaced by three).

- [ ] **Step 1: the kit rows.** Replace lines 2455–2467 (the test `only the NEWEST open ledger decides: …`, whole) with:

```ts
  /** Three open ledgers on main, in this listing order, modified at `at`: each stale but `fresh`, whose last handoff is a minute old. */
  const three = (fresh: string | undefined, at: readonly [number, number, number]): Record<string, Entry> =>
    Object.fromEntries(
      ['ledger-a.md', 'ledger-b.md', 'ledger-c.md'].map((name, i) => [name, { text: ledgerOf('main', name === fresh ? heading(NOON - MIN) : '## Handoff (2020-01-01 — stale)'), mtimeMs: at[i] }]),
    )
  const SAME_TIME = [NOON, NOON, NOON] as const

  test('gate-tells D: three open ledgers stamped in the same millisecond, none fresh: skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, { ledgers: three(undefined, SAME_TIME) })

    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
  })

  test('gate-tells D: three open ledgers stamped in the same millisecond, the middle one in the listing fresh: passes', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, { ledgers: three('ledger-b.md', SAME_TIME) })

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
  })

  test('gate-tells D: the oldest open ledger fresh, the two modified after it stale: passes', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, { ledgers: three('ledger-a.md', [NOON - 90 * MIN, NOON - 60 * MIN, NOON - 30 * MIN]) })

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
  })
```

Each row makes one attempt, so none depends on the hold rule Task 5 changes. The middle-fresh row kills a tie-break to either end of the listing; the oldest-fresh row kills "the newest decides".

- [ ] **Step 2: run, expect failures.** `claude plugin test mods/omelette-fleet`: 2 failures, the middle-fresh and oldest-fresh rows (today's gate reads `ledger-a.md` on the tie and `ledger-c.md` by mtime, both stale).

- [ ] **Step 3: implement.** `register.tsx` line 27, old: `import { HANDOFF_MARKER, lastHandoffFresh, newestOpenLedger } from './handoff.mjs'` — new: `import { HANDOFF_MARKER, lastHandoffFresh, openLedgers } from './handoff.mjs'`.

Lines 517–541 (from `/**` above `const gateSkip` through its closing `}`), new:

```ts
/** Whether the gate has a handoff to ask for: an open ledger, and none of them with a fresh last handoff (handoff.mjs). */
const lacksHandoff = async ($: EngineInterface, now: number): Promise<boolean> => {
  const ledgers = await openLedgers($, await $.session.cwd())

  return ledgers.length > 0 && !ledgers.some(ledger => lastHandoffFresh(ledger.text, now))
}

/**
 * The handoff gate's skip for a compaction it covers, or none (the compaction
 * goes on): a skip while no skip of the last GATE_PASS_MS stands and the gate
 * has a handoff to ask for (lacksHandoff); the skip's time is written first,
 * so the next compaction within GATE_PASS_MS passes.
 */
const gateSkip = async ($: EngineInterface): Promise<string | undefined> => {
  const now = await $.clock.now()
  const { value: skippedAt } = await $.state.get(handoffSkip)

  if (typeof skippedAt === 'number' && now - skippedAt <= GATE_PASS_MS) {
    return undefined
  }

  if (!(await lacksHandoff($, now))) {
    return undefined
  }

  await $.state.set(handoffSkip, now)

  return GATE_SKIP
}
```

Lines 15–16, old:

```
 * settings hook's own is not there already; and, with `handoffGate` on, one
 * compaction is skipped while the newest open ledger has no fresh handoff.
```

new:

```
 * settings hook's own is not there already; and, with `handoffGate` on, one
 * compaction is skipped while no open ledger has a fresh handoff.
```

Lines 688–689, old:

```
  // The handoff gate, off by default: a manual or automatic compaction of the main conversation is skipped once while
  // the newest open ledger has no handoff of the last 30 minutes. A sub-agent's own, a plugin's and a precompute pass.
```

new:

```
  // The handoff gate, off by default: a manual or automatic compaction of the main conversation is skipped once while
  // no open ledger has a handoff of the last 30 minutes. A sub-agent's own, a plugin's and a precompute pass.
```

`handoff.mjs` lines 139–148: delete the doc comment `The open ledger modified last (openLedgers), or none.` and `export async function newestOpenLedger` with its body, and the blank line before them. Nothing else imports it (`git grep newestOpenLedger` empty afterwards, `docs/superpowers` aside).

- [ ] **Step 4: run, expect green.** `claude plugin test mods/omelette-fleet`: 0 failures, 2 tests more than after Task 1. `claude plugin validate mods/omelette-fleet`: no new error. `npm test`: `# fail 0`.

- [ ] **Step 5: commit (the session).**

```
git add mods/omelette-fleet/hooks/register.tsx mods/omelette-fleet/hooks/handoff.mjs mods/omelette-fleet/tests/register.test.ts
git commit -m "fix: the compaction gate passes on a fresh handoff in any open ledger" -m "The PreCompact stamp gives every open ledger one modification time, so the newest was a tie: with four open, the gate read one whose last handoff was six days old, not the one just written." -m "$TRAILERS"
```

## Task 3 — never a full context

Coder: `omelette-coder-medium`. After Task 2.

**Consumes:** `$.session.usage(args?: SessionUsageArgs): Promise<SessionUsage>` — `context.window` (the model's window), `context.tokens` (the last response's input, absent before one), `context.breakdown?.totalTokens` (present only when the call passed `breakdown`); `lacksHandoff` (Task 2).
**Produces:** `hasRoom($: EngineInterface): Promise<boolean>`; in the kit file, `type Reading`, `ROOM`, `usageFor(on: On, now: () => Reading | 'fails'): void`, a `usage?: () => Reading | 'fails'` option on both gate describes' engine helpers, and `STALE_LEDGER: Entry`. Tasks 4 and 5 use all of them.

The figure (a [resolved ambiguity](#open-questions)): the larger of the breakdown's estimate and the last response's input, against nine tenths of `context.window`, compared in integers (`size * 10 < window * 9`). No figure at all, no window, `NaN`, or a refused call: no room, so the gate does not skip. The check runs before the ledgers are read.

**Files:**
- Modify `mods/omelette-fleet/hooks/register.tsx`: the `gateSkip` region Task 2 left (from `/** Whether the gate has a handoff to ask for` through the end of `gateSkip`).
- Modify `mods/omelette-fleet/tests/register.test.ts`: after line 166 (`const STOP = …`); `:1563–1571` (`handoffOf`); `:2276–2279` (`engine` of the Task 9 describe); new rows before line 2519 (the describe's closing `})`).

Every existing gate row that expects a skip needs a reading with room once the gate asks: the kit's bottom hook throws on an unanswered `session.usage`, and a failed reading passes. Step 1 gives both helpers `ROOM` by default.

- [ ] **Step 1: the kit helpers.** After line 166, insert:

```ts

/** A context reading as `$.session.usage` answers it (gate-tells C): `tokens`, the last response's input; `total`, the breakdown's estimate; `window`, the model's own. */
type Reading = { tokens?: number; total?: number; window?: number }

/** 70 000 tokens of a 200 000 window: room, so the gate may hold (it never holds from 180 000). */
const ROOM: Reading = { tokens: 70_000, total: 72_000, window: 200_000 }

/**
 * The test's `session.usage` for the gate: the reading `now()` gives, with its
 * breakdown only when the call asks for one (as the engine answers); `'fails'`
 * refuses the call.
 */
function usageFor(on: On, now: () => Reading | 'fails'): void {
  on('session.usage', ($, e) => {
    const reading = now()

    if (reading === 'fails') {
      return { deny: 'no session is bound' } as never
    }

    const breakdown = e?.breakdown !== undefined && reading.total !== undefined ? { breakdown: { totalTokens: reading.total, rawMaxTokens: reading.window } } : {}

    return { value: { startedAt: NOW, context: { window: reading.window, tokens: reading.tokens, ...breakdown }, rateLimits: [] } } as never
  })
}
```

`handoffOf` (lines 1563–1571), old:

```ts
  /**
   * The engine beneath: the loop's directory, the rendered scripts that exist,
   * what `node <script>` answers, the ledgers under `.omelette/` (their text and
   * mtime), and the branches `git show-ref` finds.
   */
  function handoffOf(on: On, { scripts = [SCRIPT], answer = { stdout: '' }, ledgers = {}, branches = [] }: { scripts?: string[]; answer?: Answer; ledgers?: Record<string, Ledger>; branches?: string[] } = {}): Seen {
    const seen: Seen = { runs: [], gits: [] }

    on('session.cwd', () => ({ value: CWD }))
```

new:

```ts
  /**
   * The engine beneath: the loop's directory, the rendered scripts that exist,
   * what `node <script>` answers, the ledgers under `.omelette/` (their text and
   * mtime), the branches `git show-ref` finds, and the context reading (ROOM
   * unless given).
   */
  function handoffOf(on: On, { scripts = [SCRIPT], answer = { stdout: '' }, ledgers = {}, branches = [], usage = () => ROOM }: { scripts?: string[]; answer?: Answer; ledgers?: Record<string, Ledger>; branches?: string[]; usage?: () => Reading | 'fails' } = {}): Seen {
    const seen: Seen = { runs: [], gits: [] }

    usageFor(on, usage)
    on('session.cwd', () => ({ value: CWD }))
```

`engine` (lines 2276–2279), old:

```ts
  function engine(on: On, { scripts = [SCRIPT], stdout = asJson(PRINT), exitCode = 0, ledgers = {}, branches = [], listFails = false }: { scripts?: string[]; stdout?: string; exitCode?: number; ledgers?: Record<string, Entry>; branches?: string[]; listFails?: boolean } = {}): Spy {
    const spy: Spy = { gits: [], runs: 0, nodeArgv: [], reads: [], compactions: 0 }

    on('session.cwd', () => ({ value: CWD }))
```

new:

```ts
  function engine(on: On, { scripts = [SCRIPT], stdout = asJson(PRINT), exitCode = 0, ledgers = {}, branches = [], listFails = false, usage = () => ROOM }: { scripts?: string[]; stdout?: string; exitCode?: number; ledgers?: Record<string, Entry>; branches?: string[]; listFails?: boolean; usage?: () => Reading | 'fails' } = {}): Spy {
    const spy: Spy = { gits: [], runs: 0, nodeArgv: [], reads: [], compactions: 0 }

    usageFor(on, usage)
    on('session.cwd', () => ({ value: CWD }))
```

- [ ] **Step 2: the kit rows.** Before line 2519 (the closing `})` of `tester 1.8.0 Task 9: …`), insert:

```ts

  // ---- the room (gate-tells C)

  /** An open ledger on main whose last handoff is years old. */
  const STALE_LEDGER: Entry = { text: ledgerOf('main', '## Handoff (2020-01-01 — old)'), mtimeMs: NOON }

  test('gate-tells C: an estimate at nine tenths of the model\'s window compacts, one token under it is skipped; the estimate is the breakdown the gate asks for', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    let reading: Reading = { tokens: 100_000, total: 180_000, window: 200_000 }
    engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER }, usage: () => reading })

    expect(await $.session.compact(compact('auto')), '180 000 of 200 000').toEqual(COMPACTED)
    reading = { tokens: 100_000, total: 179_999, window: 200_000 }
    expect(await $.session.compact(compact('auto')), '179 999 of 200 000').toEqual({ skip: SKIP })
  })

  test('gate-tells C: the last response\'s input past nine tenths compacts even when the estimate is lower', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER }, usage: () => ({ tokens: 190_000, total: 150_000, window: 200_000 }) })

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
  })

  const unreadable: [string, Reading | 'fails'][] = [
    ['a reading the engine refuses', 'fails'],
    ['a reading with no window', { tokens: 1_000, total: 1_000 }],
    ['a reading with no figure', { window: 200_000 }],
  ]

  for (const [name, reading] of unreadable) {
    test(`gate-tells C: ${name} lets the compaction through`, GATE, async ($, on) => {
      mock.clock(on, { now: NOON })
      const spy = engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER }, usage: () => reading })

      expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
      expect(spy.compactions).toBe(1)
    })
  }
```

What each kills: the first row, `>` for `>=` at the boundary, an off-by-one the other way, and a gate that calls `$.session.usage()` without `breakdown` (the mock then answers no estimate, the 100 000 alone leaves room, and the first attempt skips); the second, a gate that reads the estimate alone; the loop, a gate that skips on a reading it cannot use (the spec's «fails or carries no window», and the no-figure case this plan rules).

- [ ] **Step 3: run, expect failures.** `claude plugin test mods/omelette-fleet`: 5 failures, the five new rows; every existing row still passes (the helpers answer `ROOM`, which today's gate never asks).

- [ ] **Step 4: implement.** In `register.tsx`, between `lacksHandoff` and the `gateSkip` doc comment, insert:

```ts
/**
 * Whether the context leaves the gate room to hold a compaction (gate-tells
 * C): the larger of the summary breakdown's estimate and the last response's
 * input is under nine tenths of the model's own window. A reading that fails,
 * or carries no window or no figure, leaves none: the gate does not skip.
 */
const hasRoom = async ($: EngineInterface): Promise<boolean> => {
  try {
    const { context } = await $.session.usage({ breakdown: 'summary' })
    const sizes = [context.breakdown?.totalTokens, context.tokens].filter((size): size is number => typeof size === 'number')

    return sizes.length > 0 && Math.max(...sizes) * 10 < context.window * 9
  } catch {
    return false
  }
}
```

(A missing window is `undefined * 9`, `NaN`; a `NaN` size makes the maximum `NaN`: either comparison is false, so no room.)

The `gateSkip` doc comment, new:

```ts
/**
 * The handoff gate's skip for a compaction it covers, or none (the compaction
 * goes on): a skip while no skip of the last GATE_PASS_MS stands, the context
 * leaves room (hasRoom) and the gate has a handoff to ask for (lacksHandoff);
 * the skip's time is written first, so the next compaction within GATE_PASS_MS
 * passes.
 */
```

and in its body, old:

```ts
  if (!(await lacksHandoff($, now))) {
    return undefined
  }
```

new:

```ts
  if (!(await hasRoom($)) || !(await lacksHandoff($, now))) {
    return undefined
  }
```

- [ ] **Step 5: run, expect green.** `claude plugin test mods/omelette-fleet`: 0 failures, 5 tests more than after Task 2. `claude plugin validate mods/omelette-fleet`: no new error. `npm test`: `# fail 0`.

- [ ] **Step 6: commit (the session).**

```
git add mods/omelette-fleet/hooks/register.tsx mods/omelette-fleet/tests/register.test.ts
git commit -m "fix: the compaction gate never holds a context within a tenth of the model's window" -m "Skipped near the window, the engine ends the turn with Prompt is too long (probe 3). The size is read inside the hook, since session.measure does not fire at an attempt (probe 4); a reading the gate cannot use lets the compaction through." -m "$TRAILERS"
```

## Task 4 — the model is told

Coder: `omelette-coder` — the kit's `mock.session` and an `$.session.append` awaited inside the hook were never run here; if either behaves otherwise than below (the row not recorded, the call never settling), report it under `OPEN QUESTIONS` with the kit's output, and do not drop the `await`.

**Consumes:** `$.session.append(args: SessionAppendArgs): Promise<SessionAppendResult>` — `{ message: { type: 'user', content: ApiContentBlock[] } }`, resolving `{ message, uuid }` or `{ deny }`; the kit's `mock.session(on).appended(): readonly SessionAppendInput[]`; `hasRoom`, `lacksHandoff`, `STALE_LEDGER`, `engine` (Task 3).
**Produces:** `GATE_TELL` and `tellModel($: EngineInterface): Promise<boolean>` in `register.tsx`; `TELL` and `told(session)` in the kit's Task 9 describe. Task 5 uses all four.

The order the code keeps: the model is told before the skip is recorded, and a model not told is not held (the session's fail-open rule: an append refused or thrown lets the compaction through, and no hold is left behind to skip silently).

**Files:**
- Modify `mods/omelette-fleet/hooks/register.tsx:40–42` (a constant after them) and the `gateSkip` region Task 3 left.
- Modify `mods/omelette-fleet/tests/register.test.ts`: new rows after Task 3's rows, before the describe's closing `})`.

- [ ] **Step 1: the kit rows.** After Task 3's `for (const [name, reading] of unreadable) { … }` block, insert:

```ts

  // ---- the model is told (gate-tells A)

  const TELL = 'omelette-fleet: a compaction was held back — no open ledger has a handoff block of the last 30 minutes. Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine\'s clock, six fields); the next compaction will pass.'
  /** The rows the plugin appended, oldest first, as `<row type>: <its text>`. */
  const told = (session: ReturnType<typeof mock.session>) => session.appended().map(row => `${row.message.type}: ${row.message.content.map(block => String(block.text)).join('')}`)

  test('gate-tells A: a pass appends nothing; the skip appends the instruction once, as a user row; the /compact after it passes and appends nothing more', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    const ledgers: Record<string, Entry> = { 'ledger-x.md': { text: ledgerOf('main', heading(NOON - 5 * MIN)), mtimeMs: NOON } }
    engine(on, { ledgers })

    expect(await $.session.compact(compact('manual')), 'a fresh handoff').toEqual(COMPACTED)
    expect(told(session)).toEqual([])
    ledgers['ledger-x.md'] = STALE_LEDGER
    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`])
    expect(await $.session.compact(compact('manual')), 'the second /compact').toEqual(COMPACTED)
    expect(told(session)).toEqual([`user: ${TELL}`])
  })

  test('gate-tells A: an instruction refused beneath the plugin lets the compaction through and leaves no hold: the next /compact is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const spy = engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER } })
    let isRefused = true
    on('session.append', ($, e, next) => (isRefused ? ({ deny: 'a policy holds plugin notes' } as never) : next(e)))

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
    expect(spy.compactions).toBe(1)
    isRefused = false
    expect(await $.session.compact(compact('manual')), 'no hold was written: a first skip').toEqual({ skip: SKIP })
  })
```

Both rows use `/compact` on purpose: a hold written before the refusal would make the second `/compact` pass under today's ten-minute rule and under Task 5's one-skip rule alike, so the row tells the order apart in both.

- [ ] **Step 2: run, expect failures.** `claude plugin test mods/omelette-fleet`: 2 failures, the two new rows (nothing is appended; the refused instruction does not stop the skip).

- [ ] **Step 3: implement.** After line 42 (`const GATE_PASS_MS = 10 * 60 * 1000`), insert:

```ts

/** What a skip hands the model, as a `user` row of the conversation (gate-tells A): never the system prompt. */
const GATE_TELL = 'omelette-fleet: a compaction was held back — no open ledger has a handoff block of the last 30 minutes. Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine\'s clock, six fields); the next compaction will pass.'
```

After `hasRoom`, insert:

```ts
/**
 * Hands the model the gate's instruction (GATE_TELL) as a `user` row of the
 * main conversation: it rides the next request, the one the skip lets through
 * (gate-tells, probe 2). Whether the row was taken: a refusal or a failure is
 * not, and the gate then does not skip.
 */
const tellModel = async ($: EngineInterface): Promise<boolean> => {
  try {
    const appended = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: GATE_TELL }] } })

    return appended.deny === undefined
  } catch {
    return false
  }
}
```

The `gateSkip` doc comment, new:

```ts
/**
 * The handoff gate's skip for a compaction it covers, or none (the compaction
 * goes on): a skip while no skip of the last GATE_PASS_MS stands, the context
 * leaves room (hasRoom) and the gate has a handoff to ask for (lacksHandoff).
 * The model is told first (tellModel), and a model not told is not held; then
 * the skip's time is written, so the next compaction within GATE_PASS_MS
 * passes.
 */
```

and in its body, old:

```ts
  if (!(await hasRoom($)) || !(await lacksHandoff($, now))) {
    return undefined
  }
```

new:

```ts
  if (!(await hasRoom($)) || !(await lacksHandoff($, now)) || !(await tellModel($))) {
    return undefined
  }
```

- [ ] **Step 4: run, expect green.** `claude plugin test mods/omelette-fleet`: 0 failures, 2 tests more than after Task 3. `claude plugin validate mods/omelette-fleet`: no new error; its calls list now names `session.append`. `npm test`: `# fail 0`.

- [ ] **Step 5: commit (the session).**

```
git add mods/omelette-fleet/hooks/register.tsx mods/omelette-fleet/tests/register.test.ts
git commit -m "fix: a compaction the gate skips tells the model to write the handoff" -m "The skip's notice is drawn for the person; under the automatic trigger nobody read it, and the next attempt compacted without a handoff. The instruction is a user row that rides the request the skip lets through (probe 2), never the system prompt; an instruction not taken lets the compaction through." -m "$TRAILERS"
```

## Task 5 — the hold

Coder: `omelette-coder-medium`. After Task 4.

**Consumes:** `hasRoom`, `lacksHandoff`, `tellModel`, `GATE_SKIP`, `GATE_PASS_MS`, `GATE_TELL`; the kit's `TELL`, `told`, `STALE_LEDGER`, `Reading`, `engine`.
**Produces:** the `$.state` value `omelette-fleet.handoffHold` of type `GateHold = { at: number; skips: number }` (replacing `handoffSkipAt`); `GATE_AUTO_SKIPS = 3`; `holdOf(value: unknown): GateHold | undefined`; `gateSkip($: EngineInterface, isAuto: boolean): Promise<string | undefined>`.

The rule, every case of it in one place:

- A **hold** is `{ at, skips }`: the time of its first skip and the skips it made; `skips: 0` (or nothing stored) is no hold. A hold whose first skip is more than `GATE_PASS_MS` old is **over** and counts as none: it gives no pass (B as the session amended it).
- An attempt inside a standing hold **passes and ends the hold** when the hold has made its skips for this attempt's trigger: `GATE_AUTO_SKIPS` for `auto` (the fourth attempt), 1 for `manual` (any skip of the hold uses a `/compact`'s one).
- Otherwise, with or without a hold, an attempt **passes** when the context leaves no room (C), no ledger is open, or an open ledger's last handoff is fresh (D); a stored hold then ends (B's «passes, and the hold ends»).
- Otherwise it **skips**: with no hold standing (none stored, or one that is over) it first tells the model (A) — not told, it passes and opens no hold — and opens the hold `{ at: now, skips: 1 }`; inside a standing hold it adds a skip, silently.
- One hold counts both triggers ([a resolved ambiguity](#open-questions)): after a `/compact`'s skip an automatic attempt may make the hold's second and third; after any skip a `/compact` passes.
- Ending a hold writes `{ at: now, skips: 0 }` (`$.state.set` takes no `undefined`). Every failure is still a pass (the hook's `.catch`).

**Files:**
- Modify `mods/omelette-fleet/types/index.d.ts:1–4` and `:46–50`.
- Modify `mods/omelette-fleet/hooks/register.tsx`: header `:13–16`, the type import `:24`, `:37–42` plus Task 4's `GATE_TELL`, the `gateSkip` region Task 4 left, the hook `:688–698`.
- Modify `mods/omelette-fleet/tests/register.test.ts`: `:1697–1708` (one row's second attempt), `:2412–2423` (one row deleted), new rows after Task 4's.

- [ ] **Step 1: the kit rows.** Lines 1697–1708, old title and second attempt:

```ts
  test('(gate) handoffGate on, a stale open ledger: the compaction is skipped once; a second one a minute later passes', { options: { handoffGate: true } }, async ($, on) => {
```

```ts
    expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
```

new:

```ts
  test('(gate) handoffGate on, a stale open ledger: a /compact is skipped once; a second one a minute later passes', { options: { handoffGate: true } }, async ($, on) => {
```

```ts
    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
```

Delete lines 2412–2423, the test `the allowance window: a compaction 9 min 59 s after the skip passes, …` (whole): the hold's own row below replaces it.

After Task 4's two rows, insert:

```ts

  // ---- the hold (gate-tells B)

  test('gate-tells B: an automatic compaction is skipped three times and told once; the fourth attempt compacts and ends the hold, so the fifth is a new hold, told again', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    const spy = engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER } })

    for (const attempt of ['first', 'second', 'third']) {
      expect(await $.session.compact(compact('auto')), attempt).toEqual({ skip: SKIP })
    }

    expect(told(session)).toEqual([`user: ${TELL}`])
    expect(await $.session.compact(compact('auto')), 'the fourth').toEqual(COMPACTED)
    expect(spy.compactions).toBe(1)
    expect(await $.session.compact(compact('auto')), 'the fifth, a new hold').toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`, `user: ${TELL}`])
  })

  test('gate-tells B: a hold lasts ten minutes from its first skip — at 9 min 59 s an automatic attempt is skipped untold; at 10 min 1 s the hold is over and the attempt opens a new one, skipped and told again', GATE, async ($, on) => {
    const clock = mock.clock(on, { now: NOON })
    const session = mock.session(on)
    engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER } })

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    await clock.advance(10 * MIN - 1000)
    expect(await $.session.compact(compact('auto')), 'inside the ten minutes').toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`])
    await clock.advance(2000)
    expect(await $.session.compact(compact('auto')), 'past them: a new hold').toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`, `user: ${TELL}`])
    expect(await $.session.compact(compact('auto')), 'the new hold\'s second skip').toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`, `user: ${TELL}`])
  })

  test('gate-tells B: a hold eleven minutes old gives no pass: the attempt skips and the instruction is appended again — a /compact after a /compact\'s hold, an automatic compaction after that one\'s', GATE, async ($, on) => {
    const clock = mock.clock(on, { now: NOON })
    const session = mock.session(on)
    const spy = engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER } })

    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
    await clock.advance(11 * MIN)
    expect(await $.session.compact(compact('manual')), 'a /compact eleven minutes later').toEqual({ skip: SKIP })
    await clock.advance(11 * MIN)
    expect(await $.session.compact(compact('auto')), 'an automatic compaction eleven minutes after that').toEqual({ skip: SKIP })
    expect(spy.compactions).toBe(0)
    expect(told(session)).toEqual([`user: ${TELL}`, `user: ${TELL}`, `user: ${TELL}`])
  })

  test('gate-tells B: a fresh handoff compacts mid-hold and ends the hold: the next attempt without one is a first skip, told again', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    const ledgers: Record<string, Entry> = { 'ledger-x.md': STALE_LEDGER }
    engine(on, { ledgers })

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    ledgers['ledger-x.md'] = { text: ledgerOf('main', heading(NOON - MIN)), mtimeMs: NOON }
    expect(await $.session.compact(compact('auto')), 'the handoff written').toEqual(COMPACTED)
    ledgers['ledger-x.md'] = STALE_LEDGER
    expect(await $.session.compact(compact('auto')), 'a new hold').toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`, `user: ${TELL}`])
  })

  test('gate-tells B: one hold counts both triggers — after a /compact\'s skip an automatic attempt is skipped untold, and a /compact after that compacts', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER } })

    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('auto')), 'the hold\'s second skip').toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('manual')), 'past a /compact\'s one skip').toEqual(COMPACTED)
    expect(told(session)).toEqual([`user: ${TELL}`])
  })

  test('gate-tells B and C: a context within a tenth of the window compacts mid-hold and ends the hold; the next attempt with room is a first skip, told again', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    let reading: Reading = { tokens: 150_000, total: 150_000, window: 200_000 }
    engine(on, { ledgers: { 'ledger-x.md': STALE_LEDGER }, usage: () => reading })

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    reading = { tokens: 185_000, total: 185_000, window: 200_000 }
    expect(await $.session.compact(compact('auto')), '185 000 of 200 000').toEqual(COMPACTED)
    reading = { tokens: 150_000, total: 150_000, window: 200_000 }
    expect(await $.session.compact(compact('auto')), 'a new hold').toEqual({ skip: SKIP })
    expect(told(session)).toEqual([`user: ${TELL}`, `user: ${TELL}`])
  })
```

What each kills: the three-skip row, a limit of 2 or 4, an instruction on every skip, and a pass at the limit that leaves the hold standing (the fifth attempt would then pass); the ten-minute row, a hold timed from its latest skip or never over (10 min 1 s would then be its third skip, untold), an expired hold that lets the attempt through (the reading the session overturned), and a new hold that keeps the old one's first skip (`at: stored.at`: its second attempt would find it over again and tell a third time); the eleven-minute row, the same pass after a `/compact`'s hold, and a limit read off the expired hold instead of the live one (the `/compact` eleven minutes later would find the old skip and pass); the fresh row and the room row, a pass that leaves the hold standing (the next attempt would skip untold); the mixed row, a hold whose limit is its opener's (the automatic attempt would pass).

- [ ] **Step 2: run, expect failures.** `claude plugin test mods/omelette-fleet`: 5 failures among the six new rows, every row that makes a second attempt inside ten minutes (today it passes). The eleven-minute row passes on Task 4's code: today's gate skips again after its ten minutes, and the row keeps that. The edited `(gate)` row passes before and after.

- [ ] **Step 3: the state contract.** `mods/omelette-fleet/types/index.d.ts` lines 1–4, new:

```ts
// The `$.state` contract of the fleet pane: `omelette-fleet.fleet`, the fleet
// model of hooks/model.mjs (its JSDoc typedefs are these types), and
// `omelette-fleet.handoffHold`, the compaction gate's hold (gate-tells): when
// its first skip was, in milliseconds since the epoch, and how many skips it
// made, 0 once it ended. It replaces 1.8.0's `handoffSkipAt`.
```

Lines 46–50, old:

```ts
declare module 'claude-code' {
  interface PluginState {
    'omelette-fleet': { fleet: FleetState; handoffSkipAt: number }
  }
}
```

new:

```ts
/** The compaction gate's hold: its first skip's time and its skips so far; `skips: 0` is no hold. */
export type GateHold = { at: number; skips: number }

declare module 'claude-code' {
  interface PluginState {
    'omelette-fleet': { fleet: FleetState; handoffHold: GateHold }
  }
}
```

- [ ] **Step 4: implement.** `register.tsx` line 24, old: `import type { FleetState } from '../types'` — new: `import type { FleetState, GateHold } from '../types'`.

Lines 37–38, old:

```ts
/** When the handoff gate last skipped a compaction (1.8.0): the next one within GATE_PASS_MS passes. */
const handoffSkip = { plugin: 'omelette-fleet', key: 'handoffSkipAt' } as const
```

new:

```ts
/** The handoff gate's hold (gate-tells B): when its first skip was and how many skips it made; `skips: 0` once it ended. */
const handoffHold = { plugin: 'omelette-fleet', key: 'handoffHold' } as const
```

Lines 40–42 and Task 4's `GATE_TELL` after them, new:

```ts
/**
 * The handoff gate's skip, the notice it reads as; how long a hold lasts from
 * its first skip; how many skips a hold makes at most for an automatic
 * compaction (a `/compact` makes one).
 */
const GATE_SKIP = 'no handoff in the last 30 minutes: write one, then compact again'
const GATE_PASS_MS = 10 * 60 * 1000
const GATE_AUTO_SKIPS = 3

/** What the first skip of a hold hands the model, as a `user` row of the conversation (gate-tells A): never the system prompt. */
const GATE_TELL = 'omelette-fleet: a compaction was held back — no open ledger has a handoff block of the last 30 minutes. Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine\'s clock, six fields); the next compaction will pass.'
```

The `gateSkip` doc comment and function (as Task 4 left them, from `/**` above `const gateSkip` through its closing `}`), new:

```ts
/** A hold as `$.state` keeps it, or none: a hold has made at least one skip. */
const holdOf = (value: unknown): GateHold | undefined => {
  const { at, skips } = (value ?? {}) as { at?: unknown; skips?: unknown }

  return typeof at === 'number' && typeof skips === 'number' && skips > 0 ? { at, skips } : undefined
}

/**
 * The handoff gate's skip for a compaction it covers, or none (the compaction
 * goes on). A hold lasts GATE_PASS_MS from its first skip; an older one is
 * over and counts for nothing, so the next attempt opens a new hold. Inside a
 * hold an automatic compaction is skipped until the hold has made
 * GATE_AUTO_SKIPS skips, and a `/compact` is not skipped again. Whatever the
 * hold, an attempt passes when the context leaves no room (hasRoom) or the
 * gate has no handoff to ask for (lacksHandoff). A pass ends the hold. The
 * first skip of a hold tells the model (tellModel) before the hold is written:
 * a model not told is not held.
 */
const gateSkip = async ($: EngineInterface, isAuto: boolean): Promise<string | undefined> => {
  const now = await $.clock.now()
  const stored = holdOf((await $.state.get(handoffHold)).value)
  const hold = stored !== undefined && now - stored.at <= GATE_PASS_MS ? stored : undefined
  const isSpent = hold !== undefined && hold.skips >= (isAuto ? GATE_AUTO_SKIPS : 1)

  if (isSpent || !(await hasRoom($)) || !(await lacksHandoff($, now))) {
    if (stored !== undefined) {
      await $.state.set(handoffHold, { at: now, skips: 0 })
    }

    return undefined
  }

  if (hold === undefined && !(await tellModel($))) {
    return undefined
  }

  await $.state.set(handoffHold, { at: hold?.at ?? now, skips: (hold?.skips ?? 0) + 1 })

  return GATE_SKIP
}
```

The hook (lines 688–698 as Task 2 left them), new:

```ts
  // The handoff gate, off by default: a manual or automatic compaction of the main conversation is held while no open
  // ledger has a handoff of the last 30 minutes (gateSkip). A sub-agent's own, a plugin's and a precompute pass.
  on('session.compact', async ($, e, next) => {
    if (options.handoffGate !== true || (e.trigger !== 'manual' && e.trigger !== 'auto') || e.agentId !== undefined) {
      return next(e)
    }

    const skip = await gateSkip($, e.trigger === 'auto').catch(() => undefined)

    return skip === undefined ? next(e) : { skip }
  }).catch(($, e, next) => next(e))
```

Header lines 13–16 (as Task 2 left them), new:

```
 * definition's. The handoff (1.8.0, handoff.mjs) adds to what the session is
 * sent: the rendered guard's print as a SessionStart context entry, when the
 * settings hook's own is not there already; and, with `handoffGate` on, a
 * compaction is held while no open ledger has a fresh handoff, three requests
 * at most in a hold of ten minutes, the model told once per hold by a row of
 * the conversation.
```

After this step `git grep -n "handoffSkip" -- mods` is empty.

- [ ] **Step 5: run, expect green.** `claude plugin test mods/omelette-fleet`: 0 failures, 5 tests more than after Task 4 (6 new, 1 deleted). `claude plugin validate mods/omelette-fleet`: no new error; its state list names `handoffHold` and no longer `handoffSkipAt`. `npm test`: `# fail 0`.

- [ ] **Step 6: commit (the session).**

```
git add mods/omelette-fleet/types/index.d.ts mods/omelette-fleet/hooks/register.tsx mods/omelette-fleet/tests/register.test.ts
git commit -m "fix: the compaction gate holds an automatic compaction for three requests, telling the model once" -m "One skip bought one request and its tool round (probe 1), not always enough to read the tree and write the block. A /compact still skips once; a fresh handoff, the fourth attempt or a context near the window ends the hold, and a hold over ten minutes old starts again with the instruction, as the shipped gate skipped again after its ten minutes." -m "$TRAILERS"
```

## Task 6 — the option's description

After Tasks 1–5 are committed. Docs dispatch (a cheaper model), its own commit.

**Files:** `mods/omelette-fleet/.claude-plugin/plugin.json` (the `handoffGate.description` value); `test/mod-skeleton.test.mjs:78` (the same string, pinned). The title (`Refuse a compaction without a fresh handoff`), type and default stay.

The new description, in both files, verbatim:

```
On: a manual or automatic compaction is held for three requests at most, the model told at the first, while no open ledger has a handoff block of the last 30 minutes (a dated heading counts for its day); a /compact is held once, a hold over 10 minutes old starts over, and nothing is held within 10% of the model's window. Off: nothing is held
```

- [ ] Change the test's string first; `npm run test:file -- test/mod-skeleton.test.mjs`: `# fail 1` (the manifest row). Change the manifest; the same command: `# fail 0`.
- [ ] Commit (the session):

```
git add mods/omelette-fleet/.claude-plugin/plugin.json test/mod-skeleton.test.mjs
git commit -m "fix: the gate option's description says it holds a compaction for three requests at most" -m "The plugin config menu said a compaction is refused once when the newest open ledger has no fresh handoff; since gate-tells the gate holds, tells the model and asks every open ledger." -m "$TRAILERS"
```

## Task 7 — the docs

After Task 6. Docs dispatch. Anchors and headings stay as they are (links point at them). Every place below states the old rule; each gets the new text given here, kept to the doc's own form (CONFIG and MODS tables stay one row).

- `docs/CONFIG.md:203` (the paragraph `**The compaction gate is not in this block.** …`), replaced by:

  ```
  **The compaction gate is not in this block.** `handoffGate` belongs to the fleet pane mod, not to `fleet.config.json`: a boolean `userConfig` option of the plugin, default `false`, a row in Claude Code's plugin config menu titled **Refuse a compaction without a fresh handoff**, described there as *"On: a manual or automatic compaction is held for three requests at most, the model told at the first, while no open ledger has a handoff block of the last 30 minutes (a dated heading counts for its day); a /compact is held once, a hold over 10 minutes old starts over, and nothing is held within 10% of the model's window. Off: nothing is held"*. Why and how it is measured: [ORCHESTRATION, "Ledger and handoff"](ORCHESTRATION.md#ledger-and-handoff).

  - **Fresh.** A heading's date and time within 30 minutes of now, read as the machine's local time or as UTC (`## Handoff (2026-11-03 14:05 — title)`); with `Z` after the time (`14:05Z`), as UTC only. The date goes with the time's reading: a UTC stamp just past local midnight counts on its UTC day. A date-only heading counts for its whole local day. Write the machine's time (`date`): the UTC reading is there because the hook's own stamps are UTC and a session copies them.
  - **Which ledgers.** The **last** `## Handoff (` heading of every open ledger, a fenced code block included; one fresh among them passes. The guard's print skips a fenced heading, so a heading written inside a fence makes the two disagree.
  - **The hold.** While no open ledger is fresh the mod answers `session.compact` with `{ skip }` and the notice `no handoff in the last 30 minutes: write one, then compact again`. The first skip of a hold hands the model one instruction, a row of the conversation sent with the next request (never the system prompt): append the handoff block now, in one tool call. An automatic compaction is held for three requests at most: the fourth attempt within 10 minutes of the first skip passes whatever was written. A `/compact` is held once; the second within 10 minutes passes. After those 10 minutes the hold is over: the next attempt starts a new one and the model is told again. A fresh handoff passes at any point, and any compaction that passes ends the hold.
  - **Never held.** A context within 10 % of the model's own window, or one whose size the mod cannot read; a sub-agent's own compaction, a plugin's, a precompute; a project with no open ledger.
  ```

  (The map row at `docs/CONFIG.md:22`, «How do I make the mod refuse a compaction that has no fresh handoff?», stays: it names the option's title.)
- `docs/CONFIG.md:671`, the `handoffGate` row's Meaning cell, new:

  ```
  Hold a manual or automatic compaction while no open ledger has a handoff block of the last 30 minutes: three requests at most for an automatic one, the model told at the first, a `/compact` once; a hold over 10 minutes old starts again, the model told again; never within 10 % of the model's window. [Handoff settings](#handoff-settings) has the freshness rule.
  ```

- `docs/MODS.md:3`, the intro's clause `skips a compaction that has no fresh handoff`, new: `holds a compaction that has no fresh handoff and tells the model to write one`.
- `docs/MODS.md:92`, the bullet that opens `- **The skip, off by default.**`, replaced by:

  ```
  - **The hold, off by default.** With the `handoffGate` option on, a manual or automatic compaction of the main conversation is held (the plugin config menu calls the option "Refuse a compaction"; the mechanism is the engine's `{ skip }`, with the notice `no handoff in the last 30 minutes: write one, then compact again`) while no open ledger has a fresh handoff. The first skip appends one instruction to the conversation, a `user` row sent with the next request; an automatic compaction is held for three requests at most within 10 minutes of the first skip, a `/compact` once; after those 10 minutes a new hold starts and the model is told again. A context within 10 % of the model's window, or one the mod cannot measure, is never held. What fresh means, the two clocks and the fenced-heading caveat: [CONFIG, "Handoff settings"](CONFIG.md#handoff-settings). A sub-agent's own compaction, a plugin's and a precompute pass are never held.
  ```

- `docs/MODS.md:125`, the `handoffGate` row's last cell, new:

  ```
  `true` holds a manual or automatic compaction while no open ledger has a handoff block of the last 30 minutes (a date-only heading counts for its whole day): three requests at most for an automatic one, the model told at the first, a `/compact` once.
  ```

- `docs/MODS.md:162`, the paragraph's first sentence (`It writes only its own pane state (… the time of the gate's last skip).`), new; the rest of the paragraph stays:

  ```
  It writes its own pane state (`$.state`, so a reload redraws from it, and the gate's hold) and, with `handoffGate` on, one row of the conversation per hold: the gate's instruction to the model.
  ```

- `docs/MODS.md:167`, the bullet that opens `- **The one thing of its own it holds back is a compaction.**`, new:

  ```
  - **The one thing of its own it holds back is a compaction.** With `handoffGate` on, `session.compact` returns `{ skip }` for a manual or automatic compaction of the main conversation, three times at most for an automatic one and once for a `/compact` ([The handoff entry and the compaction skip](#the-handoff-entry-and-the-compaction-skip)); no tool call and nothing else is held back.
  ```

- `docs/ORCHESTRATION.md:240`, the paragraph that opens `**The compaction skip, off by default.**`, replaced by:

  ```
  **The compaction hold, off by default.** The mod's option `handoffGate` ([CONFIG, "Handoff settings"](CONFIG.md#handoff-settings)) holds a manual or automatic compaction of the main conversation, with `no handoff in the last 30 minutes: write one, then compact again`, while no open ledger has a fresh handoff: the first skip tells the model, by a row sent with the next request, to append the block now in one tool call; an automatic compaction is held for three requests at most within 10 minutes of the first skip (after them a new hold starts, the model told again), a `/compact` once, and none within 10 % of the model's window. A heading is **fresh** when its date and time lie within 30 minutes of now read as the machine's time or as UTC (`Z` after the time: UTC only); a date-only heading counts for its whole day, which is why a block written under the gate carries the time. The gate reads the **last** `## Handoff (` heading of every open ledger, a fenced code block included, while the guard's print skips a fenced heading: a handoff heading written inside a fence makes the two disagree about which block is last.
  ```

- `docs/SECURITY.md:545`, one clause, old (first line) then new (second line):

  ```
  and, with `handoffGate` on, skips a compaction once
  and, with `handoffGate` on, holds a compaction for three requests at most and appends one instruction row to the conversation per hold
  ```

- `README.md:148`, one clause, old (first line) then new (second line):

  ```
  only the pane mod's opt-in `handoffGate` skips one
  only the pane mod's opt-in `handoffGate` holds one, three requests at most
  ```

- `rules/omelette-fleet.md:37` stays as it is (the spec; `test/rules-size.test.mjs:240` pins it).

- [ ] `npm test`: `# fail 0` (no test reads these docs).
- [ ] Commit (the session):

```
git add docs/CONFIG.md docs/MODS.md docs/ORCHESTRATION.md docs/SECURITY.md README.md
git commit -m "docs: CONFIG, MODS, ORCHESTRATION, SECURITY and README — the gate holds, tells the model, reads either clock and every open ledger" -m "Every place said the gate skips once on the newest open ledger, read by the local clock." -m "$TRAILERS"
```

## Task 8 — CHANGELOG and version

The docs dispatch writes the entry under a heading the session completes; the session fills the release number and date and bumps the version at the release (1.14.4 is held by another branch that may merge first). A version bump touches: `package.json:3` (`"version"`), `mods/omelette-fleet/.claude-plugin/plugin.json:3` (`"version"`; `test/mod-skeleton.test.mjs:66` pins the two equal), and `CHANGELOG.md`'s new heading; at the live gate the session adds the release's rows to `docs/MEASUREMENTS.md` (the vendor CLI matrix and the units line). `.claude-plugin/marketplace.json` carries no version.

The entry, at the top of `CHANGELOG.md` under `# Changelog` (`<X.Y.Z>` and `<YYYY-MM-DD>` are the session's to fill at the release):

```
## <X.Y.Z> — <YYYY-MM-DD>

The compaction gate (`handoffGate`, off by default) now tells the model to write the handoff, holds an automatic compaction until it could, never holds a nearly full context, and finds a handoff written in UTC or in another open ledger. Map: [CONFIG, "Handoff settings"](docs/CONFIG.md#handoff-settings) for the rule; [MODS, "The handoff entry and the compaction skip"](docs/MODS.md#the-handoff-entry-and-the-compaction-skip) for what the mod does.

- **What was wrong (seen 2026-12-05).** A skipped automatic compaction told nobody: the notice is drawn for the person, the session wrote no handoff, and the next attempt, one request later and inside the 10 minutes, compacted. A handoff written a minute before a `/compact` was not found: its time was in UTC on a machine two hours ahead, and with four open ledgers stamped in one millisecond the gate read one whose last handoff was six days old.
- **The model is told.** The first skip of a hold appends one `user` row to the conversation, sent with the next request and never in the system prompt: append the handoff block now, in one tool call. An instruction the session does not take lets the compaction through.
- **Three requests at most.** An automatic compaction is held for three requests; the fourth attempt within 10 minutes of the first skip passes. After those 10 minutes the hold is over: the next attempt starts a new one and the model is told again, as the gate skipped again after its 10 minutes before. A `/compact` is held once, as before. A fresh handoff passes at any point and ends the hold. A model that ignores every instruction is let through by the window rule below.
- **Never a nearly full context.** Nothing is held within 10 % of the model's own window, or when the mod cannot read the context's size: held there, a turn ends with «Prompt is too long».
- **Either clock, any ledger.** A heading's `<date> HH:MM` is fresh within 30 minutes read as the machine's time or as UTC (`HH:MMZ`: UTC only); every open ledger is asked, and one fresh handoff passes. Write the machine's time, as the rules say.
- **Upgrading.** Reload the mod where it is installed: `/reload-plugins` in the terminal; in the desktop app `claude plugin marketplace update omelette-fleet`, `claude plugin update omelette-fleet@omelette-fleet`, then restart. Nothing to re-render; the option and its default are unchanged.
```

- [ ] The session, at the release: fill the heading, set `"version": "<X.Y.Z>"` in both files; `npm test`: `# fail 0`.
- [ ] Commit (the session): `git add CHANGELOG.md package.json mods/omelette-fleet/.claude-plugin/plugin.json && git commit -m "chore: <X.Y.Z> — version and CHANGELOG" -m "$TRAILERS"` (the number filled).

## Open questions

Each one is ruled here so no task waits on it; the session may overturn any.

1. **A hold past its ten minutes.** Ruled by the session on 2026-12-05, overturning this plan's first reading (that «any after them passes» lets an attempt after the ten minutes through): a hold whose first skip is more than ten minutes old is over and gives nothing. The next attempt without a fresh handoff is judged as a first one — a new hold, a skip, the instruction of A appended again — as the shipped gate skips again after its ten minutes; a `/compact` skipped in the morning buys the afternoon's automatic compaction no pass. The session amends the spec's row (Global constraints, B); the bound against a model that ignores every instruction is C. Task 5 carries it (`gateSkip`, the ten-minute and eleven-minute rows); Tasks 6–8 say it.
2. **Two triggers, one hold.** A hold counts the skips of both triggers and each attempt is bounded by its own trigger's limit (3 for `auto`, 1 for `manual`). After a `/compact`'s skip the automatic attempt at the next turn's start comes before the request that carries the instruction (probe 1), so holding it lets the model read the instruction first; after any skip, a `/compact` passes («the person's second `/compact`»). The existing row `(gate) … a second one a minute later passes` asserted an automatic pass after a `/compact`'s skip; Task 5 makes its second attempt a `/compact`. Cost if wrong: one more held request after a skipped `/compact`.
3. **Awaiting the append.** `tellModel` awaits `$.session.append` so a refusal or failure can let the compaction through, as the session's fail-open rule asks; the probe never awaited it, and the d.ts says a plugin's `user` row «resolves once it is accepted». If the live gate shows the awaited call settling only after the hook returns (each first skip stalls 10 s, then passes), the fallback is the probe's unawaited call with a `.catch`, and the skip then stands whether or not the row was taken.
4. **An ISO stamp.** `## Handoff (2026-12-05T13:13Z — …)`, the form of the hook's own `## Compaction` stamps, reads as a date alone, fresh all local day — unchanged, as the spec leaves «a heading with a date and no time» as it is. Reading it as a time is a one-group change to `STAMP` if the session wants it.
5. **The figure for C.** The larger of the breakdown's `totalTokens` and `context.tokens`, against `context.window` (the model's window, not the breakdown's `rawMaxTokens`, which is the compaction window under `CLAUDE_CODE_AUTO_COMPACT_WINDOW`). A reading with neither figure passes, as one that «carries no window» does.
6. **Where the clock rows live.** The spec puts every row in the mod's suite; the kit runs in the engine's process, whose zone a test cannot set, so the zone-pinned rows are node tests (`test/mod-handoff-clocks.test.mjs`, Task 1) and the kit keeps the rows that hold in any zone (a local heading and a bare UTC stamp 5 minutes old pass, a `Z` stamp 31 minutes old is skipped).
7. **Docs beyond CONFIG.** The brief named CONFIG's two places, the manifest and CHANGELOG; MODS (four places), ORCHESTRATION, SECURITY and README state «skipped once» or «the newest open ledger» too, and D says that phrase «leaves … the docs». Task 7 includes them; the session may cut.
8. **The state key.** `handoffSkipAt` (a number) is replaced by `handoffHold` (`{ at, skips }`) rather than retyped, so a value of the old shape left in a running session at a hot reload is ignored, not misread.

## Self-review

**Spec coverage**, line by line:

| Spec line | Task |
|---|---|
| A: the instruction, verbatim, by `$.session.append`, a `user` row, from the hook as it answers `{ skip }` | 4 (`GATE_TELL`, `tellModel`; row A1 compares the text whole) |
| A: once per hold, on the first skip; the second and third say nothing; a skipped `/compact` appends it too | 5 (three-skip row, mixed row); 4 (A1, a `/compact`) |
| B, as the session amended it: a fresh handoff passes and ends the hold; no hold or one over ten minutes old → a new hold, told; inside it an automatic attempt below three skips is skipped silently, a `/compact` passes, the fourth attempt passes; a pass ends the hold | 5 (three-skip row and its fifth attempt, ten-minute row, eleven-minute row, fresh-mid-hold row, mixed row) |
| B: `/compact` one skip, the second within ten minutes passes | 5 (the edited `(gate)` row; existing `the skip does not call the engine beneath`) |
| C: never within 10 % of the model's window, read with `$.session.usage({ breakdown: 'summary' })` in the hook | 3 (boundary rows, the breakdown mutant); 5 (mid-hold row) |
| C: a reading that fails or carries no window does not skip | 3 (the `unreadable` loop) |
| D: local or UTC, `HH:MMZ` UTC only, the date with the reading | 1 (node file: the spec's case, both clocks east and west, `Z`, midnight both ways; flipped row) |
| D: every open ledger, one fresh passes; «the newest» leaves the docs | 2 (three rows); 7 |
| Stays out: 30 minutes, date-only rule, notice text, option and default, exemptions | untouched in code; existing rows `(gate) trigger precompute`, `… sub-agent's own`, `the option off`, `precompute and plugin compactions pass …` stay green |
| Failure even if it works: no system prompt, no full context, no unbounded hold | 4 (a conversation row only); 3 (C, the bound on a model that ignores every instruction); 5 (three skips a hold, a hold over after ten minutes) |
| Tests and acceptance: every listed row | 1–5 as above; the live gate is the session's |
| Docs: CONFIG and the manifest say «held for three requests at most, the model told at the first»; CHANGELOG | 6, 7, 8 |

**Placeholder scan.** The only placeholders are `<X.Y.Z>` and `<YYYY-MM-DD>` in Task 8, which the brief asks for, and `$TRAILERS`, defined above the Global constraints. Every code step prints its code; every edit names its old text or its line range at BASE and the anchor that survives earlier tasks.

**Type and name consistency across tasks.** `lacksHandoff($, now)` (2) is called by 3, 4 and 5 with the same signature; `hasRoom($)` (3) by 4 and 5; `tellModel($)` and `GATE_TELL` (4) by 5, where `GATE_TELL`'s doc comment changes and its value does not; `gateSkip` takes `($)` in 2–4 and `($, isAuto)` from 5, its one caller changed in the same task; `handoffSkip` / `handoffSkipAt` live until 5, which removes both from code and contract together; `GateHold` is exported by the contract and imported by `register.tsx` in 5. In the kit file: `Reading`, `ROOM`, `usageFor` (top level, 3); `STALE_LEDGER` (3) used by 4 and 5; `TELL`, `told` (4) used by 5; `utcStamp` (1) and `three`, `SAME_TIME` (2) used only where defined; none clashes with a name already in the file. Each kit row of tasks 1–4 makes its decisive attempt with no hold standing, or uses `/compact` where a hold matters, and none moves the clock, so it holds under Task 5's rule too, the hold's ten minutes included. In Task 5's `gateSkip`, `stored` is what `$.state` holds and `hold` the live one (`undefined` once over): the limit is read off `hold`, the end of a hold is written whenever `stored` exists, and a new hold takes `at: now`.

**Tests, each earning its place.** Every new row pins a spec line or a ruling of this plan, or kills a named mutant (said beside each block). No row reads a source file or a doc. Two existing rows change because they pin the old rule (`(gate) … a second one a minute later passes`, the midnight row of `tester-1.8.0-task9`); one is replaced (`only the NEWEST open ledger decides`), one deleted (`the allowance window`, whose 9 min 59 s pass the hold reverses; its «10 min 1 s is skipped again» lives on in the ten-minute row), one made zone-independent (`a fresh heading with a time 5 minutes old …`).
