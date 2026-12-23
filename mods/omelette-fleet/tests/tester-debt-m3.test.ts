/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-debt-m3.test.ts
 * Debt M3, ruling a: a context suffix in the call that the definition does not
 * have is a pin as before. Run by `claude plugin test`. Paths and ids are made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'

const NOW = Date.UTC(2026, 11, 23, 9, 0, 0)
const HOME = '/home/op'
const WORK = `${HOME}/work`
const CODER = `${WORK}/.claude/agents/omelette-coder.md`

describe('tester debt M3', () => {
  test('a [1m] suffix in the call that the definition does not have, on its id or its alias, is a pin: the definition\'s id goes down, said and counted', async ($, on) => {
    const models: (string | undefined)[] = []
    const toasts: string[] = []
    let pins: number | undefined

    mock.clock(on, { now: NOW })
    mock.env(on, { HOME })
    on('session.cwd', () => ({ value: WORK }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 200_000, tokens: 1_000 }, rateLimits: [] } }) as never)
    on('agent.list', () => ({ value: [] }))
    on('ui.status', () => ({ value: undefined }))
    on('ui.toast', ($, e) => {
      toasts.push(e.text)

      return { value: undefined }
    })
    on('state.set', ($, e, next) => {
      if (e.key === 'fleet') {
        pins = (e.value as { counts?: { pins?: number } }).counts?.pins
      }

      return next(e)
    })
    on('fs.read', ($, e) => (e.path === CODER ? { value: '---\nmodel: claude-opus-5-6\n---\n' } : ({ deny: 'ENOENT' } as never)))
    on('agent.spawn', ($, e) => {
      models.push(e.model)

      return { model: e.model ?? 'claude-opus-5-6', agentId: `agent-${models.length}` }
    })
    await $.session.start({ cwd: WORK, surface: 'terminal', isInteractive: true })

    for (const model of ['claude-opus-5-6[1m]', 'opus[1m]']) {
      await $.agent.spawn({ tool_use_id: 'toolu_s', prompt: 'p', description: 'd', subagentType: 'omelette-coder', model, provider: { plugin: 'project', tier: 'user' }, parentModel: 'claude-fable-5-2', background: false, fork: false } as never)
    }

    expect(models).toEqual(['claude-opus-5-6', 'claude-opus-5-6'])
    expect(toasts).toEqual(['pinned omelette-coder to claude-opus-5-6', 'pinned omelette-coder to claude-opus-5-6'])
    expect(pins).toBe(2)
  })
})
