/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-debt-MOD2.test.ts
 * Tester rows for the debt plan's mod fix round: the gate's note where no name,
 * or not the newest, is one `ledger open` could have given. Paths and names are
 * made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

describe('tester debt MOD2: the note about the ledgers git tracks', () => {
  const CWD = '/home/op/work'
  const OMELETTE = `${CWD}/.omelette`
  const NOON = new Date(2026, 9, 8, 12, 0).getTime()
  const GATE = { options: { handoffGate: true } }
  const STALE = 'branch: main\n\n## Handoff (2020-01-01 — old)\n'

  /** The sentence of the note about the ledgers git tracks, up to the advice after it: `theirs` are tracked, the first the newest, beside the session's own stale one. */
  async function sentenceFor($: { session: { compact: (e: never) => Promise<unknown> } }, on: On, theirs: string[]): Promise<string> {
    const session = mock.session(on)
    const names = ['ledger-mine.md', ...theirs]
    const out = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    mock.env(on, { PATH: '/usr/bin' })
    on('clock.now', () => ({ value: NOON }))
    on('session.usage', () => ({ value: { startedAt: NOON, context: { window: 200_000, tokens: 50_000 }, rateLimits: [] } }) as never)
    on('session.cwd', () => ({ value: CWD }))
    on('fs.exists', () => ({ value: true }))
    on('fs.list', ($, e) =>
      e.path !== OMELETTE
        ? ({ deny: `ENOENT: ${e.path}` } as never)
        : { value: names.map((name, i) => ({ name, kind: 'file' as const, size: STALE.length, mtimeMs: name === 'ledger-mine.md' ? NOON - 1000 : NOON - i, isLink: false })) },
    )
    on('fs.read', () => ({ value: STALE }))
    on('process.run', () => out(theirs.map(name => `.omelette/${name}\0`).join('')))
    on('session.compact', () => ({ messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }))

    await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'x', toolUses: [] }] } as never)
    const note = session.appended()[0]?.message.content.map(block => String(block.text)).join('') ?? ''

    return /(git tracks .*?) there, so/.exec(note)?.[1] ?? note
  }

  test('two, neither a name `ledger open` could have given: counted in the plural', GATE, async ($, on) => {
    expect(await sentenceFor($ as never, on, ['ledger-a b.md', 'ledger-.x.md'])).toBe('git tracks 2 ledgers')
  })

  test('the three newest are such names: the older one that `ledger open` could have given is still named', GATE, async ($, on) => {
    expect(await sentenceFor($ as never, on, ['ledger-a b.md', 'ledger-.x.md', 'ledger-c d.md', 'ledger-plan.md'])).toBe('git tracks ledger-plan.md and 3 more')
  })
})
