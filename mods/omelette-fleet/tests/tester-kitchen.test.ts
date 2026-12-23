/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-kitchen.test.ts
 * Tester row for pane-kitchen Task 1, what the implementer's rows leave to a
 * mutant: the orchestrator's row when a turn's end is still being written as
 * the next one starts. Ids are made up.
 */
import { describe, expect, test } from 'claude-code/testing'

import type { FleetState } from '../types'

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0)

describe('tester pane-kitchen: the main turn', () => {
  test('a turn\'s end still being written when the next turn starts does not leave the orchestrator idle', { options: { autoOpen: false } }, async ($, on) => {
    let fleet: FleetState | undefined
    let isHeld = false
    let release = () => {}
    let reach = () => {}
    const gate = new Promise<void>(resolve => (release = resolve))
    const reached = new Promise<void>(resolve => (reach = resolve))

    on('clock.now', async () => {
      if (isHeld) {
        isHeld = false
        reach()
        await gate
      }

      return { value: NOW }
    })
    on('state.set', ($, e, next) => {
      if (e.key === 'fleet') {
        fleet = e.value as FleetState
      }

      return next(e)
    })
    on('turn.start', ($, e) => ({ turnId: e.turnId }))
    on('turn.complete', ($, e) => ({ text: e.answer }))

    const status = () => fleet?.nodes.find(node => node.id === 'main')?.status

    await $.turn.start({ turnId: 't1', text: 'go on' } as never)
    expect(status()).toBe('running')
    isHeld = true

    const ended = $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: true, reason: 'answer' } as never)

    await reached
    await $.turn.start({ turnId: 't2', text: 'and this' } as never)
    release()
    await ended
    expect(status()).toBe('running')
  })
})
