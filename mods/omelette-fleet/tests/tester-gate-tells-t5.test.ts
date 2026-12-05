/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-gate-tells-t5.test.ts
 * Tester rows for gate-tells Task 5 (design B, the gate holds for three
 * requests at most): what the implementer's rows leave to a mutant — the
 * ten-minute edge to the millisecond and its anchor at the hold's FIRST skip,
 * a clock stepped back, a stored value that is not a hold, a hold begun by an
 * automatic attempt and ended by a /compact, an instruction refused while an
 * expired hold is still stored.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

describe('tester gate-tells Task 5: the hold as sequences', () => {
  const CWD = '/home/op/work'
  const OMELETTE = `${CWD}/.omelette`
  const SKIP = 'no handoff in the last 30 minutes: write one, then compact again'
  const COMPACTED = { messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }
  const MESSAGES = [{ role: 'user' as const, text: 'Implement Task 5', toolUses: [] }]
  const compact = (trigger: string) => ({ trigger, messages: MESSAGES }) as never
  const NOON = new Date(2026, 9, 8, 12, 0).getTime()
  const MIN = 60_000
  const GATE = { options: { handoffGate: true } }
  const STALE = ['# ledger', 'branch: main', '', '## Handoff (2020-01-01 — old)', 'next: run npm test', ''].join('\n')

  /** The engine beneath the plugin: one stale open ledger, room in the context, a clock the test sets, and the plugin's own `handoffHold` kept by the test (what it holds is the test's to choose). */
  function world(on: On, { stored }: { stored?: unknown } = {}) {
    const w = { now: NOON, compactions: 0, held: stored as unknown }

    on('clock.now', () => ({ value: w.now }))
    on('state.get', ($, e, next) => (e.plugin === 'omelette-fleet' && e.key === 'handoffHold' ? ({ value: { value: w.held, version: 1 } } as never) : next(e)))
    on('state.set', ($, e, next) => {
      if (e.plugin === 'omelette-fleet' && e.key === 'handoffHold') {
        w.held = e.value

        return { value: { isSet: true, version: 2 } } as never
      }

      return next(e)
    })
    on('session.usage', ($, e) => ({ value: { startedAt: NOON, context: { window: 200_000, tokens: 50_000, ...(e?.breakdown !== undefined ? { breakdown: { totalTokens: 50_000 } } : {}) }, rateLimits: [] } }) as never)
    on('session.cwd', () => ({ value: CWD }))
    on('fs.exists', () => ({ value: true }))
    on('fs.list', ($, e) =>
      e.path !== OMELETTE ? ({ deny: `ENOENT: ${e.path}` } as never) : { value: [{ name: 'ledger-x.md', kind: 'file' as const, size: STALE.length, mtimeMs: NOON, isLink: false }] },
    )
    on('fs.read', ($, e) => (e.path === `${OMELETTE}/ledger-x.md` ? { value: STALE } : ({ deny: `ENOENT: ${e.path}` } as never)))
    on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    on('session.compact', () => {
      w.compactions += 1

      return COMPACTED
    })

    return w
  }

  const count = (session: ReturnType<typeof mock.session>) => session.appended().length

  test('the edge is the millisecond and the anchor is the first skip: at exactly ten minutes the hold still stands (a silent skip), one millisecond later it is over — a new hold, told again', GATE, async ($, on) => {
    const session = mock.session(on)
    const w = world(on)

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    w.now = NOON + 10 * MIN
    expect(await $.session.compact(compact('auto')), 'exactly ten minutes').toEqual({ skip: SKIP })
    expect(count(session), 'not told again').toBe(1)
    w.now = NOON + 10 * MIN + 1
    expect(await $.session.compact(compact('auto')), 'a millisecond past, measured from the first skip and not the second').toEqual({ skip: SKIP })
    expect(count(session), 'a new hold, told').toBe(2)
    w.now += MIN
    expect(await $.session.compact(compact('auto')), 'the new hold\'s own second skip').toEqual({ skip: SKIP })
    expect(count(session)).toBe(2)
    expect(w.compactions).toBe(0)
  })

  test('a clock stepped back inside a hold: the stored time is ahead of now and the hold stands — silent skips up to the third, the fourth passes (bounded by the count)', GATE, async ($, on) => {
    const session = mock.session(on)
    const w = world(on)

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    w.now = NOON - 60 * MIN
    expect(await $.session.compact(compact('auto')), 'second').toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('auto')), 'third').toEqual({ skip: SKIP })
    expect(count(session)).toBe(1)
    expect(await $.session.compact(compact('auto')), 'fourth').toEqual(COMPACTED)
  })

  // What `$.state` may hold under the key and still be no hold: each row is the one that kills its mutant of `holdOf` (null: a guard that answers only `undefined`; a numeric string `at` and a string `skips`: no `typeof` clause, both of which coerce in a comparison).
  for (const [name, stored] of [
    ['null', null],
    ['a time as a numeric string', { at: String(NOON), skips: 2 }],
    ['a count as a string', { at: NOON, skips: '2' }],
  ] as const) {
    test(`a stored value that is not a hold (${name}) is no hold: the first attempt skips and tells, the fourth passes`, GATE, async ($, on) => {
      const session = mock.session(on)
      const w = world(on, { stored })

      for (const attempt of ['first', 'second', 'third']) {
        expect(await $.session.compact(compact('auto')), attempt).toEqual({ skip: SKIP })
      }

      expect(count(session), 'told once').toBe(1)
      expect(await $.session.compact(compact('auto')), 'the fourth').toEqual(COMPACTED)
      expect(w.compactions).toBe(1)
    })
  }

  test('a stored hold that has already made more than three skips is spent: the attempt passes, and the one after it is a new hold, told', GATE, async ($, on) => {
    const session = mock.session(on)
    const w = world(on, { stored: { at: NOON - MIN, skips: 1_000_000_000 } })

    expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
    expect(await $.session.compact(compact('auto')), 'the hold ended').toEqual({ skip: SKIP })
    expect(count(session)).toBe(1)
    expect(w.compactions).toBe(1)
  })

  test('an automatic skip begins a hold and a /compact inside it passes, ending it; the next automatic attempt is a new hold, told again — and a /compact that begins a hold lets three automatic attempts through before it is spent: skip, skip, skip, pass', GATE, async ($, on) => {
    const session = mock.session(on)
    const w = world(on)

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('manual')), 'a /compact after an automatic skip').toEqual(COMPACTED)
    expect(await $.session.compact(compact('auto')), 'a new hold').toEqual({ skip: SKIP })
    expect(count(session)).toBe(2)
    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)

    // a hold begun by a /compact: one skip of its own, two more automatic ones, then the fourth attempt passes
    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    expect(await $.session.compact(compact('auto')), 'the hold\'s fourth attempt').toEqual(COMPACTED)
    expect(count(session)).toBe(3)
    expect(w.compactions).toBe(3)
  })

  test('an instruction refused while an expired hold is still stored: the attempt passes and holds nothing; once the append is taken the next attempt is a full new hold — three skips, one telling', GATE, async ($, on) => {
    const w = world(on)
    const appended: unknown[] = []
    let isRefused = false
    on('session.append', ($, e, next) => {
      if (isRefused) {
        return { deny: 'a policy holds plugin notes' } as never
      }

      appended.push(e)

      return next(e)
    })

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
    w.now = NOON + 11 * MIN
    isRefused = true
    expect(await $.session.compact(compact('auto')), 'refused: not told, not held').toEqual(COMPACTED)
    isRefused = false
    w.now += MIN

    for (const attempt of ['first', 'second', 'third']) {
      expect(await $.session.compact(compact('auto')), attempt).toEqual({ skip: SKIP })
    }

    expect(appended.length, 'the first hold\'s, and the new one\'s').toBe(2)
    expect(await $.session.compact(compact('auto')), 'the fourth').toEqual(COMPACTED)
  })
})
