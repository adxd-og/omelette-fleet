/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-debt-m1.test.ts
 * Tester rows for debt M1, on the row the model reads when a compaction is
 * held: what the implementer's rows leave to a mutant. Paths are made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

describe('tester debt M1: the row the model reads', () => {
  const GATE = { options: { handoffGate: true } }
  const STALE = ['# ledger', 'branch: main', '', '## Handoff (2020-01-01 — old)', 'next: run npm test', ''].join('\n')
  const MESSAGES = [{ role: 'user' as const, text: 'Implement M1', toolUses: [] }]

  /** One project at `cwd` with one stale standing ledger, at `now`: the engine beneath the gate. */
  function engine(on: On, cwd: string, now: number): void {
    on('clock.now', () => ({ value: now }))
    on('session.usage', () => ({ value: { startedAt: now, context: { window: 200_000, tokens: 50_000 }, rateLimits: [] } }) as never)
    on('session.cwd', () => ({ value: cwd }))
    on('fs.exists', () => ({ value: true }))
    on('fs.list', ($, e) =>
      e.path === `${cwd}/.omelette` ? { value: [{ name: 'ledger-x.md', kind: 'file' as const, size: STALE.length, mtimeMs: now, isLink: false }] } : ({ deny: `ENOENT: ${e.path}` } as never),
    )
    on('fs.read', () => ({ value: STALE }))
    on('session.compact', () => ({ messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }))
  }

  const told = (session: ReturnType<typeof mock.session>) => session.appended().map(row => row.message.content.map(block => String(block.text)).join(''))

  test('the time of the hold is spelled with every part padded, as a handoff heading is', GATE, async ($, on) => {
    const session = mock.session(on)
    engine(on, '/home/op/work', new Date(2027, 0, 5, 9, 7).getTime())

    await $.session.compact({ trigger: 'manual', messages: MESSAGES } as never)
    expect(told(session)[0]?.startsWith('omelette-fleet: a compaction was held back at 2027-01-05 09:07 — no open ledger in /home/op/work/.omelette has')).toBe(true)
  })

  test('a directory whose name carries control characters goes into the row without them', GATE, async ($, on) => {
    const session = mock.session(on)
    engine(on, '/home/op/re\u001b[31mpo\u202e\u0007', new Date(2027, 0, 5, 9, 7).getTime())

    await $.session.compact({ trigger: 'manual', messages: MESSAGES } as never)
    expect(told(session)[0]?.includes(' — no open ledger in /home/op/re[31mpo/.omelette has a handoff block')).toBe(true)
  })
})
