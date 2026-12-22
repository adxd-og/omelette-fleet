/**
 * omelette-fleet :: mods/omelette-fleet/tests/tester-audit-2-f.test.ts
 * Tester rows for audit 2026-12-22 wave 2, Task F: what the implementer's rows
 * leave open. The gate after a reload (turn events heard in part, or none), and
 * a late agent list on the two paths beside the tick's, and one report link for
 * a workflow agent that raises both ends. Paths and ids are made up.
 */
import { describe, expect, mock, test } from 'claude-code/testing'
import type { AgentInfo, On, SessionStartInput } from 'claude-code'

import type { FleetState } from '../types'

const NOON = new Date(2026, 9, 8, 12, 0).getTime()

describe('tester audit-2 Task F: the gate when the module heard only part of a turn', () => {
  const CWD = '/home/op/work'
  const OMELETTE = `${CWD}/.omelette`
  const SKIP = 'no handoff in the last 30 minutes: write one, then compact again'
  const COMPACTED = { messages: [{ role: 'user' as const, text: 'the summary', toolUses: [] }] }
  const GATE = { options: { handoffGate: true } }
  const STALE = ['# ledger', 'branch: main', '', '## Handoff (2020-01-01 — old)', 'next: run npm test', ''].join('\n')
  const AUTO = { trigger: 'auto', messages: [{ role: 'user', text: 'go on', toolUses: [] }] } as never
  const over = (turnId: string, agentId?: string) => ({ turnId, answer: 'done', durationMs: 1, isAborted: false, reason: 'answer', ...(agentId && { agentId }) }) as never

  /** The gate's engine: one stale open ledger, room in the context, and what `$.session.info()` answers. */
  function engine(on: On, info: unknown) {
    mock.clock(on, { now: NOON })
    const session = mock.session(on)

    on('session.usage', ($, e) => ({ value: { startedAt: NOON, context: { window: 200_000, tokens: 50_000, ...(e?.breakdown !== undefined ? { breakdown: { totalTokens: 50_000 } } : {}) }, rateLimits: [] } }) as never)
    on('session.cwd', () => ({ value: CWD }))
    on('session.info', () => info as never)
    on('fs.exists', () => ({ value: true }))
    on('fs.list', ($, e) => (e.path === OMELETTE ? { value: [{ name: 'ledger-x.md', kind: 'file' as const, size: STALE.length, mtimeMs: NOON, isLink: false }] } : ({ deny: `ENOENT: ${e.path}` } as never)))
    on('fs.read', ($, e) => (e.path === `${OMELETTE}/ledger-x.md` ? { value: STALE } : ({ deny: `ENOENT: ${e.path}` } as never)))
    on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    on('turn.complete', ($, e) => ({ text: e.answer }))
    on('session.compact', () => COMPACTED)

    return { appended: () => session.appended().length }
  }

  const BUSY = { value: { state: { status: 'busy' } } }

  test('a reload in mid-turn, then a background sub-agent\'s turn ends: the main turn is not taken for over, the compaction is held', GATE, async ($, on) => {
    engine(on, BUSY)

    await $.turn.complete(over('a1', 'agent-c1'))
    expect(await $.session.compact(AUTO)).toEqual({ skip: SKIP })
  })

  test('a reload in mid-turn, then that turn ends with a background agent still running: the compaction is between turns and passes, nothing told', GATE, async ($, on) => {
    const spy = engine(on, BUSY)

    await $.turn.complete(over('t1'))
    expect(await $.session.compact(AUTO)).toEqual(COMPACTED)
    expect(spy.appended()).toBe(0)
  })

  test('an idle compaction let through ends the hold: inside the next turn, minutes later, the next one is held and the model told again', GATE, async ($, on) => {
    const spy = engine(on, BUSY)

    on('turn.start', ($, e) => ({ turnId: e.turnId }))
    await $.turn.start({ turnId: 't1', text: 'go on' } as never)
    expect(await $.session.compact(AUTO)).toEqual({ skip: SKIP })
    await $.turn.complete(over('t1'))
    expect(await $.session.compact(AUTO), 'between turns, inside the hold\'s ten minutes').toEqual(COMPACTED)
    await $.turn.start({ turnId: 't2', text: 'go on' } as never)
    expect(await $.session.compact(AUTO)).toEqual({ skip: SKIP })
    expect(spy.appended()).toBe(2)
  })

  for (const [name, info] of [
    ['gives no state', { value: {} }],
    ['says waiting (a prompt waits on the person, inside a turn)', { value: { state: { status: 'waiting', waitingFor: 'permission prompt' } } }],
  ] as const) {
    test(`no turn heard and the engine ${name}: a turn is assumed, the compaction is held`, GATE, async ($, on) => {
      engine(on, info)

      expect(await $.session.compact(AUTO)).toEqual({ skip: SKIP })
    })
  }
})

describe('tester audit-2 Task F: an agent the list does not name', () => {
  const HOME = '/home/op'
  const SESSION: SessionStartInput = { cwd: '/home/op/work', surface: 'terminal', isInteractive: true }
  const SPAWN = {
    tool_use_id: 'toolu_spawn1',
    prompt: 'Run the suite',
    description: 'Run the suite',
    subagentType: 'Explore',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'claude-fable-5-2',
    background: false,
    fork: false,
  }
  const SPAWNED = { model: 'claude-opus-5-5', agentId: 'agent-c1' }
  const LISTED = { id: 'agent-c1', type: 'Explore', status: 'running', description: 'Run the suite' } as AgentInfo

  type World = { fleet: FleetState | undefined; agents: AgentInfo[]; held: Promise<void> | undefined; lists: number }

  /** The engine beneath: the agent list answers as of the call, after `held` when one is set. */
  function worldOf(on: On): World {
    const world: World = { fleet: undefined, agents: [], held: undefined, lists: 0 }

    mock.env(on, { HOME })
    on('state.set', ($, e, next) => {
      if (e.plugin === 'omelette-fleet' && e.key === 'fleet') {
        world.fleet = e.value as FleetState
      }

      return next(e)
    })
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('agent.list', async () => {
      const agents = world.agents

      world.lists += 1
      await world.held

      return { value: agents }
    })
    on('session.usage', () => ({ value: { startedAt: NOON, context: { window: 1_000_000, percent: 31 }, rateLimits: [] } }) as never)
    on('ui.panes', () => ({ value: [] }))
    on('ui.status', () => ({ value: undefined }))
    on('fs.list', () => ({ value: [] }))
    on('fs.read', ($, e) => ({ deny: `ENOENT: ${e.path}` }) as never)
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('agent.spawn', () => SPAWNED)
    on('turn.step', async function* () {
      return { turnId: 't1', index: 0, answer: '', toolUses: [], stopReason: 'end_turn', usage: null } as never
    })
    on('turn.complete', ($, e) => ({ text: e.answer }))
    on('classic.SubagentStop', () => ({}))

    return world
  }

  const node = (world: World) => world.fleet?.nodes.find(one => one.id === 'agent-c1')
  const mainStep = async ($: { turn: { step: (e: never) => AsyncGenerator<unknown, unknown> } }) => {
    const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 3 } as never)

    while (!(await stream.next()).done) {
      // read to the end
    }
  }
  const QUIET = { options: { autoOpen: false } }

  test('pane closed: an agent spawned while the orchestrator\'s own list read is still out is not taken for gone', QUIET, async ($, on) => {
    const world = worldOf(on)
    const clock = mock.clock(on, { now: NOON })
    let release: () => void = () => undefined

    world.agents = [{ ...LISTED, id: 'agent-old' }]
    await $.session.start(SESSION)
    world.held = new Promise(resolve => (release = resolve))

    const stepped = mainStep($ as never)

    await clock.settle()
    expect(world.lists, 'the step is waiting on the list').toBe(2)
    await clock.advance(500)
    await $.agent.spawn(SPAWN as never)
    await clock.advance(500)
    release()
    await stepped
    expect(node(world)?.status).toBe('running')
  })

  test('a reload: an agent spawned while the start\'s list read is still out is not taken for gone', QUIET, async ($, on) => {
    const world = worldOf(on)
    const clock = mock.clock(on, { now: NOON })
    let release: () => void = () => undefined

    world.held = new Promise(resolve => (release = resolve))

    const started = $.session.start(SESSION)

    await clock.settle()
    expect(world.lists, 'the start is waiting on the list').toBe(1)
    await clock.advance(500)
    await $.agent.spawn(SPAWN as never)
    await clock.advance(500)
    release()
    await started
    expect(node(world)?.status).toBe('running')
  })

  test('a workflow\'s agent whose SubagentStop and turn end are both seen reports once', QUIET, async ($, on) => {
    const world = worldOf(on)

    mock.clock(on, { now: NOON })
    await $.session.start(SESSION)
    await $.agent.spawn({ ...SPAWN, workflow: { runId: 'wf_1', agentIndex: 1 } } as never)
    await $.classic.SubagentStop({ agent_id: 'agent-c1', agent_type: 'Explore', agent_transcript_path: '', stop_hook_active: false } as never)
    await $.turn.complete({ turnId: 'a1', agentId: 'agent-c1', answer: 'found it', durationMs: 1, isAborted: false, reason: 'answer' } as never)
    expect((world.fleet?.history ?? []).filter(link => link.label === 'report')).toHaveLength(1)
    expect(node(world)?.status).toBe('reported')
  })
})
