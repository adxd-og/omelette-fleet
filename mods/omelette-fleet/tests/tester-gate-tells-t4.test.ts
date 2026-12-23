/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-gate-tells-t4.test.ts
 * Tester rows for gate-tells Task 4 (design A, the model is told): what the
 * implementer's rows leave to a mutant: a compaction the gate does not skip
 * appends nothing, both triggers tell.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

describe('tester gate-tells Task 4: the instruction at the engine edge', () => {
  const CWD = '/home/op/work'
  const OMELETTE = `${CWD}/.omelette`
  const SKIP = 'no handoff in the last 30 minutes: write one, then compact again'
  const TELL = `omelette-fleet: a compaction was held back at 2026-10-08 12:00 — no open ledger in ${OMELETTE} has a handoff block of the last 30 minutes. Append the handoff block now, in this response and in one tool call (## Handoff (<date> HH:MM — <title>), the time from the machine's clock, six fields); the next compaction will pass. A block of that time or later answers this note.`
  const COMPACTED = { messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }
  const MESSAGES = [{ role: 'user' as const, text: 'Implement Task 4', toolUses: [] }]
  const compact = (trigger: string, more: Record<string, unknown> = {}) => ({ trigger, messages: MESSAGES, ...more }) as never
  const NOON = new Date(2026, 9, 8, 12, 0).getTime()
  const GATE = { options: { handoffGate: true } }
  const STALE = ['# ledger', 'branch: main', '', '## Handoff (2020-01-01 — old)', 'next: run npm test', ''].join('\n')

  type Opts = { ledger?: boolean; tokens?: number }

  function engine(on: On, { ledger = true, tokens = 50_000 }: Opts = {}): { compactions: number } {
    const spy = { compactions: 0 }

    on('session.usage', ($, e) => ({ value: { startedAt: NOON, context: { window: 200_000, tokens, ...(e?.breakdown !== undefined ? { breakdown: { totalTokens: tokens } } : {}) }, rateLimits: [] } }) as never)
    on('session.cwd', () => ({ value: CWD }))
    on('fs.exists', () => ({ value: true }))
    on('fs.list', ($, e) =>
      e.path !== OMELETTE ? ({ deny: `ENOENT: ${e.path}` } as never) : { value: ledger ? [{ name: 'ledger-x.md', kind: 'file' as const, size: STALE.length, mtimeMs: NOON, isLink: false }] : [] },
    )
    on('fs.read', ($, e) => (e.path === `${OMELETTE}/ledger-x.md` ? { value: STALE } : ({ deny: `ENOENT: ${e.path}` } as never)))
    on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    on('session.compact', () => {
      spy.compactions += 1

      return COMPACTED
    })

    return spy
  }

  const texts = (session: ReturnType<typeof mock.session>) => session.appended().map(row => `${row.message.type}: ${row.message.content.map(block => String(block.text)).join('')}`)

  for (const trigger of ['manual', 'auto']) {
    test(`a ${trigger} skip appends the instruction once, as a user row of the main conversation`, GATE, async ($, on) => {
      mock.clock(on, { now: NOON })
      const session = mock.session(on)
      engine(on)

      expect(await $.session.compact(compact(trigger))).toEqual({ skip: SKIP })
      expect(texts(session)).toEqual([`user: ${TELL}`])
      expect(session.appended()[0]?.agentId, 'the main conversation, not a sub-agent\'s').toBeUndefined()
    })
  }

  test('a compaction of a sub-agent, a plugin or a precompute passes and appends nothing; the next manual one still skips and tells once', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    engine(on)

    expect(await $.session.compact(compact('auto', { agentId: 'agent-c1' }))).toEqual(COMPACTED)
    expect(await $.session.compact(compact('manual', { agentId: 'agent-c1' }))).toEqual(COMPACTED)
    expect(await $.session.compact(compact('plugin'))).toEqual(COMPACTED)
    expect(await $.session.compact(compact('precompute'))).toEqual(COMPACTED)
    expect(texts(session), 'nothing told').toEqual([])
    expect(await $.session.compact(compact('manual'))).toEqual({ skip: SKIP })
    expect(texts(session)).toEqual([`user: ${TELL}`])
  })

  test('the gate off: the compaction passes and nothing is appended', async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    engine(on)

    expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
    expect(texts(session)).toEqual([])
  })

  test('no open ledger: the compaction passes and nothing is appended', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    engine(on, { ledger: false })

    expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
    expect(texts(session)).toEqual([])
  })

  test('a full context: the compaction passes and nothing is appended', GATE, async ($, on) => {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)
    engine(on, { tokens: 190_000 })

    expect(await $.session.compact(compact('auto'))).toEqual(COMPACTED)
    expect(texts(session)).toEqual([])
  })
})
