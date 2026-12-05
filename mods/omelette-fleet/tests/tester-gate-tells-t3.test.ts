/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-gate-tells-t3.test.ts
 * Tester rows for gate-tells Task 3 (design C, the room): what the
 * implementer's rows leave to a mutant: a single figure, a figure of 0, the
 * model's own window, a refused compaction that must not spend the allowance.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

type Reading = { tokens?: number; total?: number; window?: number; raw?: number }

describe('tester gate-tells Task 3: the room at the engine edge', () => {
  const CWD = '/home/op/work'
  const OMELETTE = `${CWD}/.omelette`
  const SKIP = 'no handoff in the last 30 minutes: write one, then compact again'
  const COMPACTED = { messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }
  const MESSAGES = [{ role: 'user' as const, text: 'Implement Task 3', toolUses: [] }]
  const compact = (trigger: string) => ({ trigger, messages: MESSAGES }) as never
  const NOON = new Date(2026, 9, 8, 12, 0).getTime()
  const GATE = { options: { handoffGate: true } }
  const LEDGER = ['# ledger', 'branch: main', '', '## Handoff (2020-01-01 — old)', 'next: run npm test', ''].join('\n')

  function engine(on: On, usage: () => Reading): { compactions: number } {
    const spy = { compactions: 0 }

    on('session.usage', ($, e) => {
      const reading = usage()
      const breakdown = e?.breakdown !== undefined && reading.total !== undefined ? { breakdown: { totalTokens: reading.total, rawMaxTokens: reading.raw } } : {}

      return { value: { startedAt: NOON, context: { window: reading.window, tokens: reading.tokens, ...breakdown }, rateLimits: [] } } as never
    })
    on('session.cwd', () => ({ value: CWD }))
    on('fs.exists', () => ({ value: true }))
    on('fs.list', ($, e) =>
      e.path !== OMELETTE ? ({ deny: `ENOENT: ${e.path}` } as never) : { value: [{ name: 'ledger-x.md', kind: 'file' as const, size: LEDGER.length, mtimeMs: NOON, isLink: false }] },
    )
    on('fs.read', ($, e) => (e.path === `${OMELETTE}/ledger-x.md` ? { value: LEDGER } : ({ deny: `ENOENT: ${e.path}` } as never)))
    on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    on('session.compact', () => {
      spy.compactions += 1

      return COMPACTED
    })

    return spy
  }

  test('only the last response\'s input is read (no breakdown): under nine tenths it is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ tokens: 100_000, window: 200_000 }))

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
  })

  test('only the breakdown\'s estimate is read (no last response yet): under nine tenths it is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ total: 100_000, window: 200_000 }))

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
  })

  test('only the last response\'s input at nine tenths compacts', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const spy = engine(on, () => ({ tokens: 180_000, window: 200_000 }))

    expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
    expect(spy.compactions).toBe(1)
  })

  test('a figure of 0 is a figure: an empty context has room and is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ tokens: 0, window: 200_000 }))

    expect(await $.session.compact(compact('auto'))).toEqual({ skip: SKIP })
  })

  test('the window is the model\'s own: 500 000 of 1 000 000 is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ tokens: 500_000, total: 500_000, window: 1_000_000 }))

    expect(await $.session.compact(compact('manual')), '500 000 of 1 000 000').toEqual({ skip: SKIP })
  })

  test('a small window: 95 000 of 100 000 compacts', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ tokens: 95_000, total: 95_000, window: 100_000 }))

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
  })

  test('a window of 0 leaves no room', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ tokens: 0, total: 0, window: 0 }))

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
  })

  test('a compaction let through for want of room does not spend the allowance: the next one with room is still skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    let reading: Reading = { tokens: 190_000, total: 190_000, window: 200_000 }
    engine(on, () => reading)

    expect(await $.session.compact(compact('auto')), 'full').toEqual(COMPACTED)
    reading = { tokens: 50_000, total: 50_000, window: 200_000 }
    expect(await $.session.compact(compact('auto')), 'room again').toEqual({ skip: SKIP })
  })

  test('the window compared against is the reading\'s own `window`: room in it, none in a smaller limit the breakdown names, is skipped', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ total: 500_000, window: 1_000_000, raw: 200_000 }))

    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
  })

  test('the window compared against is the reading\'s own `window`: none in it, room in a larger limit the breakdown names, compacts', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    engine(on, () => ({ total: 190_000, window: 200_000, raw: 1_000_000 }))

    expect(await $.session.compact(compact('manual'))).toEqual(COMPACTED)
  })
})
