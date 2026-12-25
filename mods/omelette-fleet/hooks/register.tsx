/**
 * omelette-fleet :: mods/omelette-fleet/hooks/register.tsx
 * The fleet pane's hooks module (1.7.0): the one file of the mod that calls
 * `$` and draws. Each hook turns an engine event into a fleet-model event
 * (model.mjs), writes the state, and hands the engine's own result back as it
 * received it; the render hook draws layout.mjs's rows. The mod observes: it
 * never rewrites or blocks, and a failure of its own bookkeeping never reaches
 * an event (every state write goes through `apply`, which cannot throw). The
 * one refusal it answers is the rendered guard's (guard v2, 1.8.0, guard.mjs):
 * exit 2 from the script is `{ deny }`, and so is no answer from it on a
 * guarded role's call; anything else, the mod's own failures included, lets
 * the call go on. The one rewrite is a spawn's model (1.8.0, roles.mjs):
 * a guarded role spawned on a model its definition does not name runs on the
 * definition's (the pin), and one spawned on the alias of its definition's id
 * goes down with that id, unsaid. The handoff (1.8.0, handoff.mjs) adds to
 * what the session is
 * sent: the rendered guard's print as a SessionStart context entry, when the
 * settings hook's own is not there already; and, with `handoffGate` on, a
 * compaction is held while the nearest directory with a ledger of the session's own has open ledgers and no
 * fresh handoff in any of them, three times at most until one passes, the
 * model told by a row of the conversation, again after ten minutes; an
 * automatic one between turns is not. One that passes on a fresh handoff tells
 * the summarizer that the block is written.
 *
 * `$` is always spelled `$.noun.method(...)` literally: the engine scans this
 * source and refuses a call it did not see.
 */
import { read, update } from 'claude-code'
import type { AgentInfo, EngineInterface, Frozen, FsEntry, PluginOptions, Register, SessionUsage, Timer } from 'claude-code'

import type { FleetState, GateHold } from '../types'
import { isBusy } from './facts.mjs'
import { parseSnapshot, snapshotNames } from './feed.mjs'
import { askGuard, findGuardScript, printHandoff, toPreToolUse, touchedLine, touchedPath } from './guard.mjs'
import { gateReading, HANDOFF_MARKER, heldNote, ledgerProject, writtenInstructions } from './handoff.mjs'
import { historyRows, layout, statusLine } from './layout.mjs'
import { initialState, MAIN, reduce, roleOf } from './model.mjs'
import { projectDirs, sessionRoot } from './project.mjs'
import { ALIASES, namesModel, readRoleDefinitions, ROLES, runsOn, unsuffixed } from './roles.mjs'
import { svgOf } from './svg.mjs'
import { subjectOf } from './text.mjs'

const PANE = 'omelette-fleet'
const TITLE = 'Fleet'
const fleet = { plugin: 'omelette-fleet', key: 'fleet' } as const
/** The handoff gate's hold (gate-tells B): when the model was last told of it and how many skips it made; `skips: 0` once it ended. */
const handoffHold = { plugin: 'omelette-fleet', key: 'handoffHold' } as const

/**
 * The handoff gate's skip, the notice it reads as; how long after the model was
 * told a `/compact` passes and the model is not told again; how many skips a
 * hold makes at most.
 */
const GATE_SKIP = 'no handoff in the last 30 minutes: write one, then compact again'
const GATE_PASS_MS = 10 * 60 * 1000
const GATE_MAX_SKIPS = 3

/**
 * The pane's tick while it is open: every 250 ms while an agent or a unit runs
 * and motion is on (the spinner's frame), every second otherwise. The status
 * feed and the agent list are read when the pane is drawn, then at most every 2 s.
 */
const FAST_MS = 250
const SLOW_MS = 1000
const FEED_MS = 2000

/** How long a tool call waits for the agent list that names its loop's role: under the guard's own clock (guard.mjs, GUARD_TIMEOUT_MS). */
const ROLE_LIST_MS = 1000

/** A fleet-model event before its time is stamped (model.mjs, FleetEvent). */
type ModelEvent = { readonly type: string; readonly [field: string]: unknown }
/** A piece of a drawn row (layout.mjs, Segment): its tone, or on a pixel its own two colours. */
type Segment = { readonly tone: 'plain' | 'strong' | 'dim' | 'faint' | 'live' | 'ok' | 'warn' | 'bad'; readonly fg?: string; readonly bg?: string }
type Style = { readonly color?: string; readonly backgroundColor?: string; readonly bold?: boolean; readonly dimColor?: boolean }

/**
 * The tick's chain of one-shot timers: the generation it started under, and
 * its one pending timer, each tick arming the next at the rate the state asks
 * for once it is over (so a chain never overlaps itself).
 */
type Chain = { readonly generation: number; timer?: Timer }

/**
 * The tick's own state, all a module variable holds: the running chain, the
 * generation the newest chain started under, when the feed was last read, and
 * the surface the pane was last drawn on (the fast tick is the terminal's
 * spinner; a redraw four times a second would restart the SVG's own
 * animations). A reload drops them, the surface becoming unknown (the slow
 * tick) until the next draw, and `session.start` starts the tick again.
 */
let ticker: Chain | undefined
let generation = 0
/** Opens of the pane by this module (the command, autoOpen): a close that waited across one stops nothing. */
let opens = 0
/** When the closed pane's status line last refreshed the agent list. */
let agentsReadAt = -Infinity
const AGENTS_MS = 5_000
let feedReadAt = Number.NEGATIVE_INFINITY
let drawnOn: string | undefined

/** A guarded role's definition, its frontmatter's `model:` and `effort:` (roles.mjs). */
type RoleDefinition = { readonly model?: string; readonly effort?: string }

/** The directory the last `session.start` gave: where the definitions are looked up when the engine has no project root to give. */
let startedIn: string | undefined
/** The guarded roles' definitions, read at each `session.start` (a reload's too), for the agents whose spawn this module did not see, and the project root they were read under; none before one. */
let definitions: Promise<{ readonly root?: string; readonly roles: Map<string, RoleDefinition> }> | undefined
/** Each role's last definition that a spawn since the session's start read with a model (definitionOf); the start's own reads are `definitions`. */
const lastRead = new Map<string, RoleDefinition>()
/** The project root `lastRead` was filled under: a spawn under another one drops it. */
let lastReadUnder: string | undefined
/** The roles whose definition was said unreadable since this module loaded. */
const unreadSaid = new Set<string>()
/** What the definition of each agent spawned since this module loaded said at its spawn: a re-render after it changes nothing for that agent. */
const spawnedFrom = new Map<string, RoleDefinition>()
/**
 * The main conversation's turn, by its `turn.start` and `turn.complete`: the
 * id of the one that runs, `null` between turns, undefined while this module
 * has heard neither (a reload drops it). A turn whose start was refused, and
 * one still open when a session starts, get no `turn.complete`: both are over.
 */
let mainTurn: string | null | undefined
/** The runs on another model than the definition's said since this module loaded, a role and a model each. */
const otherModelSaid = new Set<string>()
/** The agents whose effort was flagged since this module loaded; the row's flag in the state keeps it once across a reload. */
const flagged = new Set<string>()

/** Whether the chain of `gen` is the one running: a tick, an open or a feed read of an older chain writes nothing. */
const isCurrent = (gen: number): boolean => ticker?.generation === gen
/** No chain runs: a close may be written. */
const isStopped = (): boolean => ticker === undefined

/** Thrown inside a write of a chain stopped since its tick or open began: `update` writes nothing. */
const STALE = new Error('the chain stopped')

/**
 * Applies model events at the engine's time in one state write (`update`
 * retries on a concurrent write), then sets the status line: the running
 * actors while the pane is closed, nothing while it is open. With `gen`, the
 * write is made only while that chain runs (or, given a check, while it holds),
 * checked at the write itself: `update` writes with `ifVersion` and re-runs the
 * check on a miss.
 * Never throws.
 */
const apply = async ($: EngineInterface, events: readonly ModelEvent[], gen?: number | (() => boolean)): Promise<FleetState | undefined> => {
  try {
    const at = await $.clock.now()
    const state: FleetState = await update($, fleet, value => {
      if (typeof gen === 'function' ? !gen() : gen !== undefined && !isCurrent(gen)) {
        throw STALE
      }

      return events.reduce((acc: FleetState, event) => reduce(acc, { ...event, at }), value ?? initialState(at))
    })

    $.ui.status(state.isOpen ? undefined : statusLine(state))

    return state
  } catch {
    return undefined
  }
}

/** The engine's usage figures as the model keeps them (the pane draws no cost); a figure the engine does not have is left out. */
const usageOf = (usage: Frozen<Pick<SessionUsage, 'context' | 'rateLimits'>>): Record<string, number> => {
  const figures: Record<string, number | undefined> = {
    contextPercent: usage.context?.percent,
    fiveHour: usage.rateLimits?.find(limit => limit.kind === 'five_hour')?.percentUsed,
    sevenDay: usage.rateLimits?.find(limit => limit.kind === 'seven_day')?.percentUsed,
  }

  return Object.fromEntries(Object.entries(figures).filter(([, value]) => typeof value === 'number')) as Record<string, number>
}

/** The engine's agent list, asked for at `askedAt` or just after, as the model's `agents` event. */
const agentsEvent = (agents: readonly AgentInfo[], askedAt: number): ModelEvent => ({
  type: 'agents',
  askedAt,
  list: agents.map(agent => ({ id: agent.id, type: agent.type, status: agent.status, parentId: agent.parentId })),
})

/** The fleet home: `$OMELETTE_HOME` trimmed, else (unset or blank) `~/.omelette`. */
const fleetHome = async ($: EngineInterface): Promise<string | undefined> => {
  const own = (await $.env.get('OMELETTE_HOME'))?.trim()

  if (own) {
    return own
  }

  const home = await $.env.get('HOME')

  return home ? `${home}/.omelette` : undefined
}

/** The units' status snapshots under the fleet home (schema 2); none when there is no home or nothing readable. */
const readFeed = async ($: EngineInterface): Promise<unknown[]> => {
  const home = await fleetHome($)

  if (!home) {
    return []
  }

  let entries: FsEntry[]

  try {
    entries = await $.fs.list(home)
  } catch {
    return []
  }

  const now = await $.clock.now()
  const snapshots: unknown[] = []

  for (const name of snapshotNames(entries.filter(entry => entry.kind === 'file').map(entry => entry.name))) {
    try {
      const snapshot = parseSnapshot(await $.fs.read(`${home}/${name}`), now)

      if (snapshot) {
        snapshots.push(snapshot)
      }
    } catch {
      // Rewritten or removed between the listing and the read: the next tick reads it.
    }
  }

  return snapshots
}

/**
 * What the pane reads beside the events, now, for the chain of `gen`: the
 * status feed, and the agent list (an idle teammate, a held background agent
 * or one the engine dropped raises no SubagentStop, so only the list says it
 * stopped running).
 * The time of the read is kept for the next one's due time, by the running
 * chain only. A source that cannot be read is left out.
 */
const sourcesNow = async ($: EngineInterface, gen: number): Promise<ModelEvent[]> => {
  const at = await $.clock.now()

  if (isCurrent(gen)) {
    feedReadAt = at
  }

  const snapshots = await readFeed($).catch(() => undefined)
  const agents = await $.agent.list().catch(() => undefined)

  return [...(agents ? [agentsEvent(agents, at)] : []), ...(snapshots ? [{ type: 'feed', readAt: at, snapshots }] : [])]
}

/** Whether the pane's spinner moves now: it is drawn, last on the terminal, motion is on, and an agent or a unit runs. */
const isMoving = (state: FleetState | undefined, isAnimated: boolean): boolean =>
  isAnimated && drawnOn === 'terminal' && state?.isOpen === true && isBusy(state)

/**
 * The pane is drawn, for the chain of `gen`: the model knows it, its clock
 * moves, and the status feed and the agent list are read now, not at the next
 * due tick; written only while that chain runs. Never throws.
 */
const markOpen = async ($: EngineInterface, gen: number): Promise<void> => {
  const sources = await sourcesNow($, gen).catch(() => [])

  await apply($, [{ type: 'open' }, { type: 'tick' }, ...sources], gen)
}

/**
 * One tick of the chain of `gen`: whether the pane is still open and drawn;
 * once it is drawn, the model's clock, and the status feed and the agent list
 * when they are due or the pane has just been drawn; then the chain's next
 * tick, 250 ms on while something moves, else a second. A pane opened unasked
 * on a narrow terminal waits undrawn and is seated later without an event:
 * until then a tick asks for the panes and writes nothing. A tick of a chain
 * stopped since it began (the pane closed, maybe opened again, while it waited
 * on the engine) writes nothing, stops nothing and arms nothing. Never throws.
 */
const tick = async ($: EngineInterface, gen: number, isAnimated: boolean): Promise<void> => {
  if (!isCurrent(gen)) {
    return
  }

  let next = SLOW_MS

  try {
    const opensBefore = opens
    const pane = (await $.ui.panes()).find(one => one.id === PANE)

    if (!isCurrent(gen)) {
      return
    }

    if (!pane) {
      // An open while the engine answered kept this chain: the answer is older than the pane, and the next tick asks again.
      if (opens !== opensBefore) {
        return
      }

      stopTicking()
      // Written only while no chain has started since: a reopen in the meantime wins.
      await apply($, [{ type: 'close' }], isStopped)

      return
    }

    if (!pane.isPlaced) {
      // Waiting to be seated: nothing to draw, so nothing is written — except once, when a drawn pane
      // is un-seated (a narrowed terminal), so the status line comes back while the pane is not shown.
      if ((await read($, fleet))?.isOpen === true) {
        await apply($, [{ type: 'close' }], gen)
      }

      return
    }

    const wasOpen = (await read($, fleet))?.isOpen === true
    const isDue = !wasOpen || (await $.clock.now()) - feedReadAt >= FEED_MS
    const sources = isDue ? await sourcesNow($, gen) : []
    const state = await apply($, [{ type: 'open' }, { type: 'tick' }, ...sources], gen)

    next = isMoving(state, isAnimated) ? FAST_MS : SLOW_MS
  } catch {
    // The next tick tries again.
  } finally {
    if (isCurrent(gen)) {
      arm($, gen, next, isAnimated)
    }
  }
}

/** The next tick of the chain of `gen`, `ms` from now: the one timer the chain holds; none once that chain stopped. */
const arm = ($: EngineInterface, gen: number, ms: number, isAnimated: boolean): void => {
  const chain = ticker

  if (chain?.generation !== gen) {
    return
  }

  chain.timer = $.clock.after(ms, () => {
    void tick($, gen, isAnimated)
  })
}

/** Starts a chain under the next generation unless one runs; the running chain's generation. */
const startTicking = ($: EngineInterface, isAnimated: boolean): number => {
  if (!ticker) {
    generation += 1
    ticker = { generation }
    arm($, generation, SLOW_MS, isAnimated)
  }

  return ticker.generation
}

const stopTicking = (): void => {
  ticker?.timer?.cancel()
  ticker = undefined
}

/**
 * The session's start, and every reload's: the command, the agents already
 * running (a resumed session, a hot reload), the usage so far; the tick again
 * when the pane stayed up; and, at a session's first start with `autoOpen`
 * not off, the pane asked for unasked (the engine seats it on a wide terminal).
 */
const start = async ($: EngineInterface, options: PluginOptions): Promise<void> => {
  try {
    await $.command.register({
      name: 'omelette-fleet',
      description: 'Show the fleet: agents, units and who is calling whom',
      argumentHint: '[close]',
      immediate: true,
    })
  } catch {
    // The pane still draws; the command is missing until the next reload.
  }

  try {
    const isFresh = await read($, fleet).then(
      value => value === undefined,
      () => false,
    )
    const askedAt = await $.clock.now()
    const agents = await $.agent.list().catch(() => undefined)
    const usage = await $.session.usage().catch(() => undefined)

    await apply($, [...(agents ? [agentsEvent(agents, askedAt)] : []), ...(usage ? [{ type: 'usage', usage: usageOf(usage) }] : [])])

    const panes = await $.ui.panes().catch(() => [])

    if (panes.some(one => one.id === PANE)) {
      startTicking($, options.animate !== false)
    } else if (isFresh && options.autoOpen !== false) {
      // Not awaited: the engine seats an unasked pane only on a wide terminal, and a `-p` run never answers.
      void $.ui.open({ id: PANE, title: TITLE }).then(
        async opened => {
          opens += 1
          const gen = startTicking($, options.animate !== false)

          if (opened.isPlaced) {
            await markOpen($, gen)
          }
        },
        () => undefined,
      )
    }
  } catch {
    // The model fills in from the events that follow.
  }
}

/**
 * What a loop's model request says: the model and effort it names, written
 * only when they change (or the request resumes a reported or waiting agent);
 * and, when the loop still holds open calls, that they are over (a loop asks the
 * model again only once its tool results are back). Nothing to change, no write.
 */
const noteStep = async ($: EngineInterface, agentId: string, model: string, effort: string | undefined): Promise<void> => {
  try {
    const state = await read($, fleet)
    const node = state?.nodes.find(one => one.id === agentId)

    if (state && !node) {
      return
    }

    const isStepped = node !== undefined && node.model === model && node.effort === effort && (node.kind === 'agent' ? node.status === 'running' : node.status !== 'reported')
    const events: ModelEvent[] = [...(node?.loopCalls || node?.activity !== undefined ? [{ type: 'settle', agentId }] : []), ...(isStepped ? [] : [{ type: 'step', agentId, model, effort }])]

    // With no pane ticking, the status line still names the running agents: the orchestrator's own model
    // requests refresh the engine's list (at most every 5 s), so an agent that never stops does not linger, a waiting one included.
    if (agentId === MAIN && state && !state.isOpen && state.nodes.some(one => one.kind === 'agent' && (one.status === 'running' || one.status === 'waiting'))) {
      const at = await $.clock.now()

      if (at - agentsReadAt >= AGENTS_MS) {
        agentsReadAt = at

        const agents = await $.agent.list().catch(() => undefined)

        if (agents) {
          events.push(agentsEvent(agents, at))
        }
      }
    }

    if (events.length > 0) {
      await apply($, events)
    }
  } catch {
    // Bookkeeping only: the request goes on.
  }
}

/** Shows `text` as a toast; a toast that cannot be shown changes nothing. */
const toast = ($: EngineInterface, text: string): void => {
  try {
    $.ui.toast(text)
  } catch {
    // The event goes on either way.
  }
}

/**
 * CLAUDE_CODE_EFFORT_LEVEL beats every agent definition's `effort:` (rules,
 * "Spawning sub-agents"): set (and not blank), the session is told at its
 * start. Never throws.
 */
const noticeEffortLevel = async ($: EngineInterface): Promise<void> => {
  try {
    const level = (await $.env.get('CLAUDE_CODE_EFFORT_LEVEL'))?.trim()

    if (level) {
      toast($, `CLAUDE_CODE_EFFORT_LEVEL=${level} is set: it overrides every agent definition's effort (rules, "Spawning sub-agents")`)
    }
  } catch {
    // No notice: the session starts as it would.
  }
}

/**
 * The guarded roles' definitions (or `names`' alone) as their files read now,
 * of the project the session is in: its root as the engine keeps it, else the
 * directory it started in, handed back beside them, and the directories above
 * in its git work tree (project.mjs). Not the shell's: Claude Code does not
 * take its agents from where a `cd` went.
 */
const definitionsNow = async ($: EngineInterface, names: readonly string[] = ROLES): Promise<{ root?: string; roles: Map<string, RoleDefinition> }> => {
  const root = (await sessionRoot($)) ?? startedIn

  return { root, roles: await readRoleDefinitions($, await projectDirs($, [root]), names) }
}

/**
 * The definition a spawn runs under, read now, so a file re-rendered in an
 * open session is the one that counts; none for a role that is not guarded,
 * for a fork (it inherits, its model ignored) or a resume (a changed content
 * key is ignored: `resume`, in the d.ts since 2.1.312). A file that gives no
 * model now (unreadable, or cut off by a re-render in progress) and gave one
 * since the session's start, under the project root the session has now: the
 * last definition that did, said once per role.
 */
const definitionOf = async ($: EngineInterface, e: { subagentType: string; fork?: boolean; resume?: unknown }): Promise<RoleDefinition | undefined> => {
  const role = e.subagentType

  if (!ROLES.includes(role) || e.fork || e.resume !== undefined) {
    return undefined
  }

  const { root, roles } = await definitionsNow($, [role])
  const now = roles.get(role)

  if (lastReadUnder !== root) {
    lastRead.clear()
    lastReadUnder = root
  }

  if (now?.model !== undefined) {
    lastRead.set(role, now)

    return now
  }

  const started = await definitions
  const last = lastRead.get(role) ?? (started?.root === root ? started?.roles.get(role) : undefined)

  if (last?.model === undefined) {
    return now
  }

  if (!unreadSaid.has(role)) {
    unreadSaid.add(role)
    toast($, `${role}: its definition could not be read for a model, so the last one read is used (${last.model})`)
  }

  return last
}

/**
 * The pin of a spawn, or none: a guarded role asked for by a model its
 * definition does not name (roles.mjs, namesModel; the definition's context
 * suffix left out, as in runsOn) runs on the definition's.
 * None with no model asked for, no definition (definitionOf), or a definition
 * naming no model. A workflow agent is pinned (the d.ts: its `model` rewrite
 * applies), and so is a teammate (nothing says its `model` rewrite is
 * dropped). The pin is asked for here; whether it took is the engine's answer
 * (the `agent.spawn` hook).
 */
const pinOf = (model: string | undefined, definition: RoleDefinition | undefined): { from: string; to: string } | undefined => {
  const to = definition?.model

  return model && to !== undefined && !namesModel(model, to) && !namesModel(model, unsuffixed(to)) ? { from: model, to } : undefined
}

/**
 * The definition's id as it is written, for a spawn that names its model
 * otherwise (pinOf gives none): by an alias that stands for it (ALIASES),
 * which the client may read as another generation, or without the context
 * suffix the definition carries. It is the model that was asked for, so
 * nothing is said of it or counted. None for a definition that is an alias,
 * with a suffix or not: it has no exact id to give.
 */
const exactIdOf = (model: string | undefined, definition: RoleDefinition | undefined): string | undefined => {
  const own = definition?.model

  return model && own !== undefined && !Object.hasOwn(ALIASES, unsuffixed(own)) && namesModel(model, unsuffixed(own)) ? own : undefined
}

/**
 * Says, once per role and model, that a spawn runs on a model its definition
 * does not name (`own`, the definition's), whatever the call asked for. The
 * engine's answer does not say why — the session forces one subagent model, or
 * the client reads the alias the call named as another id than ALIASES does —
 * so both are named and neither is asserted. An answer with no model says
 * nothing.
 */
const noticeOtherModel = ($: EngineInterface, role: string, model: unknown, own: string | undefined): void => {
  if (own === undefined || typeof model !== 'string' || !model || runsOn(model, own)) {
    return
  }

  const key = `${role} ${model}`

  if (!otherModelSaid.has(key)) {
    otherModelSaid.add(key)
    toast($, `${role} runs on ${model}, not its definition's ${own}: the session's forced subagent model or the client's own alias decided it`)
  }
}

/**
 * A guarded role's step on an effort its definition does not say: one toast
 * and the row's flag, once per agent. Nothing is changed: the engine honours
 * the definition's `effort:`, and CLAUDE_CODE_EFFORT_LEVEL beats it; the flag
 * makes the exception visible. The definition is the one the agent was spawned
 * from (spawnedFrom), else the session start's. The role is the pane's (none
 * for an agent it never saw). Never throws.
 */
const flagEffort = async ($: EngineInterface, agentId: string | undefined, effort: unknown): Promise<void> => {
  if (agentId === undefined || effort === undefined || flagged.has(agentId)) {
    return
  }

  try {
    const roles = (await definitions)?.roles
    const spawned = spawnedFrom.get(agentId)
    const state = spawned || roles?.size ? await read($, fleet) : undefined
    const role = state ? roleOf(state, agentId) : undefined
    const expected = role === undefined ? undefined : (spawned ?? roles?.get(role))?.effort
    const actual = String(effort)

    if (expected === undefined || actual === expected) {
      return
    }

    flagged.add(agentId)

    if (state?.nodes.find(one => one.id === agentId)?.effortFlag === undefined) {
      toast($, `effort ${actual} on ${role} (definition says ${expected})`)
      await apply($, [{ type: 'effort-flag', agentId, effort: actual, expected }])
    }
  } catch {
    // Bookkeeping only: the request goes on.
  }
}

/**
 * The role of a loop: the pane's, without asking the engine, else the type the
 * engine's own list gives that agent — the pane's state may be lost, or older
 * than the agent. None when the list fails, does not come within ROLE_LIST_MS
 * or does not name the agent.
 */
const loopRole = async ($: EngineInterface, agentId: string): Promise<string | undefined> => {
  const state = await read($, fleet).catch(() => undefined)
  const known = state && roleOf(state, agentId)

  if (known !== undefined) {
    return known
  }

  let timer: Timer | undefined

  try {
    const late = new Promise<undefined>(resolve => {
      timer = $.clock.after(ROLE_LIST_MS, () => resolve(undefined))
    })
    const agents = await Promise.race([$.agent.list(), late])

    return agents?.find(agent => agent.id === agentId)?.type
  } catch {
    return undefined
  } finally {
    timer?.cancel()
  }
}

/**
 * The rendered guard's refusal of this call, or none: no script, no `node` or
 * exit 0 let it go on; a run past the clock, or one that ends any other way,
 * refuses a guarded role's call and no other. The directory
 * the script is told, as the settings hook tells it, is where the call runs
 * (a relative path in the call is read there): `$.session.cwd()`, "the
 * directory the session runs in"; the 2.1.312 and 2.1.316 declarations add
 * that a value read inside the hook is the hook's ("a subagent's own"), which
 * no live run has confirmed yet. It is not where the script is: a `cd` moves
 * it, and findGuardScript walks up from it to the project's. The role is
 * loopRole's (none on the main loop, or for an agent nobody can name).
 */
const guardRefusal = async ($: EngineInterface, e: { tool: unknown; agentId?: string; [key: string]: unknown }): Promise<string | undefined> => {
  const cwd = await $.session.cwd().catch(() => undefined)
  const script = await findGuardScript($, cwd)

  if (!script) {
    return undefined
  }

  const role = e.agentId === undefined ? undefined : await loopRole($, e.agentId)

  return (await askGuard($, script, toPreToolUse(e, role, cwd))).deny
}

/** The line of the touched record the guard's SubagentStop wrote for this agent, or none when there is no record to read. */
const touchedOf = async ($: EngineInterface, e: { agent_type: string; agent_id: string; cwd: string }): Promise<string | undefined> => {
  const path = touchedPath(e.agent_type, e.agent_id)

  if (!path || !e.cwd) {
    return undefined
  }

  return touchedLine(path, await $.fs.read(`${e.cwd.replace(/\/+$/, '')}/${path}`))
}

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

/**
 * Hands the model the gate's instruction (handoff.mjs, heldNote) as a `user`
 * row of the main conversation, never the system prompt (gate-tells A). Under
 * the automatic trigger it rides the request the skip lets through (gate-tells,
 * probe 2); after a skipped `/compact` it waits for the person's next prompt.
 * An automatic compaction between turns has no request to ride: gateAnswer lets
 * it pass and nothing is told. Whether the row was taken: a refusal or a
 * failure is not, and the gate then does not skip.
 */
const tellModel = async ($: EngineInterface, text: string): Promise<boolean> => {
  try {
    const appended = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })

    return appended.deny === undefined
  } catch {
    return false
  }
}

/** A hold as `$.state` keeps it, or none: a hold has made at least one skip. */
const holdOf = (value: unknown): GateHold | undefined => {
  const { at, skips } = (value ?? {}) as { at?: unknown; skips?: unknown }

  return typeof at === 'number' && typeof skips === 'number' && skips > 0 ? { at, skips } : undefined
}

/**
 * Whether no turn of the main conversation runs. `turn.start` comes before an
 * attempt at the turn's own start (gate-tells, probe 1), so an attempt inside
 * a turn is always after it. With neither event heard, the engine's `idle`
 * says it (its `busy` may be a background agent's, so it is not asked
 * otherwise); an engine that does not say leaves a turn assumed.
 */
const isBetweenTurns = async ($: EngineInterface): Promise<boolean> =>
  mainTurn === undefined
    ? $.session.info().then(
        info => info.state?.status === 'idle',
        () => false,
      )
    : mainTurn === null

/**
 * Tells the model whether the main conversation's turn runs, as `mainTurn` has
 * it: the orchestrator's row goes by it. With no turn heard (a reload's start)
 * only an engine that says it is idle ends what the state holds. Written only
 * while that turn is still the last one heard, so an end cannot land over the
 * start that followed it. Never throws.
 */
const noteMainTurn = async ($: EngineInterface): Promise<void> => {
  const turn = mainTurn

  if (turn !== undefined || (await isBetweenTurns($).catch(() => false))) {
    await apply($, [{ type: 'main-turn', isRunning: typeof turn === 'string' }], () => mainTurn === turn)
  }
}

/** What the gate answers: `skip` holds the compaction; `fresh` is the handoff one that passes stands on; neither, it passes as it came. */
type GateAnswer = { readonly skip?: string; readonly fresh?: { readonly name: string; readonly stamp: string } }

/** Ends `hold`, where one is open: a compaction passes. */
const endHold = async ($: EngineInterface, hold: GateHold | undefined, now: number): Promise<void> => {
  if (hold !== undefined) {
    await $.state.set(handoffHold, { at: now, skips: 0 })
  }
}

/**
 * The handoff gate's answer to a manual or automatic compaction of the main
 * conversation. One with a fresh handoff in an open ledger passes on it
 * (handoff.mjs, gateReading). Whatever the hold, one passes when no ledger is
 * open, when it is automatic and between turns (nobody is there to write a
 * handoff; whoever types a `/compact` is) or when the context leaves no room
 * (hasRoom). For any other the hold decides: `skips` since a compaction last
 * passed, which no time ends, and `at`, when the model was last told.
 *
 *   skips   told          automatic               /compact
 *   0       -             skip, tell              skip, tell
 *   1, 2    <= 10 min     skip                    pass
 *   1, 2    longer ago    skip, tell again        skip, tell again
 *   3       any           pass                    pass
 *
 * A skip adds one to `skips`; one that tells sets `at`. A pass sets `skips` to
 * 0. So the fourth attempt passes at the latest, however far apart they come.
 * The model is told (tellModel) before the hold is written, and a skip that
 * should tell and cannot is a pass: a model not told is not held. A precompute
 * pass reads the hold and changes nothing (precomputeAnswer).
 */
const gateAnswer = async ($: EngineInterface, isAuto: boolean): Promise<GateAnswer> => {
  const now = await $.clock.now()
  const { dir, hasOpen, foreign = [], fresh } = await gateReading($, await $.session.cwd().catch(() => undefined), now)
  const hold = holdOf((await $.state.get(handoffHold)).value)
  const isToldLately = hold !== undefined && now - hold.at <= GATE_PASS_MS
  const isSpent = hold !== undefined && (hold.skips >= GATE_MAX_SKIPS || (!isAuto && isToldLately))
  const isPassed = fresh !== undefined || dir === undefined || !hasOpen || isSpent || (isAuto && (await isBetweenTurns($))) || !(await hasRoom($))

  if (isPassed || !(isToldLately || (await tellModel($, heldNote(now, dir, foreign))))) {
    await endHold($, hold, now)

    return { fresh }
  }

  await $.state.set(handoffHold, { at: isToldLately ? hold.at : now, skips: (hold?.skips ?? 0) + 1 })

  return { skip: GATE_SKIP }
}

/**
 * The handoff gate's answer to a precompute pass of the main conversation,
 * whose summary is kept for the next compaction: held from a hold's first skip
 * until a compaction passes, however long that is, while no handoff is fresh,
 * since a summary made before the block is written would list it as owed. It
 * tells nobody and leaves the hold as it is.
 */
const precomputeAnswer = async ($: EngineInterface): Promise<GateAnswer> => {
  if (holdOf((await $.state.get(handoffHold)).value) === undefined) {
    return {}
  }

  const { fresh } = await gateReading($, await $.session.cwd().catch(() => undefined), await $.clock.now())

  // Its summary is kept for the next compaction, so it too is told that the block is written.
  return fresh === undefined ? { skip: GATE_SKIP } : { fresh }
}

/** The text style of each tone: the theme's own colours, so the person's theme decides the shade. */
const STYLES: Readonly<Record<Segment['tone'], Style>> = {
  plain: {},
  strong: { bold: true },
  dim: { dimColor: true },
  faint: { color: 'subtle' },
  live: { color: 'claude', bold: true },
  ok: { color: 'success' },
  warn: { color: 'warning', bold: true },
  bad: { color: 'error', bold: true },
}

/** A segment's text style; none in the ASCII form, where the glyphs and the words say it alone. */
const styleOf = ({ tone, fg, bg }: Segment, isAscii: boolean): Style => {
  if (isAscii) {
    return {}
  }

  return fg === undefined ? STYLES[tone] : { color: fg, ...(bg !== undefined && { backgroundColor: bg }) }
}

/** `Date.prototype.getTimezoneOffset` at `at`: each history time in the zone it fell in. */
const tzOffsetAt = (at: number): number => {
  try {
    return new Date(at).getTimezoneOffset()
  } catch {
    return 0
  }
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    // Not when no turn was heard: this may be a reload's start in mid-turn, and the engine is asked then.
    if (mainTurn !== undefined) {
      mainTurn = null
    }

    startedIn = e.cwd
    lastRead.clear()
    // Not awaited: a step waits for the definitions, the session's start does not.
    definitions = definitionsNow($).catch(() => ({ roles: new Map() }))
    await start($, options)
    await noteMainTurn($)
    await noticeEffortLevel($)

    return next(e)
  })

  // Answers its own command: one line of text, never `next`.
  on('command.run', { command: 'omelette-fleet' }, async ($, e) => {
    if (e.args.trim() === 'close') {
      await $.ui.close({ id: PANE })

      return { text: 'Fleet pane closed.' }
    }

    const opened = await $.ui.open({ id: PANE, title: TITLE })
    opens += 1
    const gen = startTicking($, options.animate !== false)

    if (opened.isPlaced) {
      await markOpen($, gen)
    }

    return { text: opened.isPlaced ? 'Fleet pane opened.' : `Fleet pane waits: ${opened.reason}` }
  }).catch(() => ({ text: 'Fleet pane: the command failed (the debug log says why).' }))

  // The pin rewrites the spawn before the engine resolves its model, and took only when the engine's answer names
  // the definition's model (`inherit` names the parent's): a session that forces one subagent model outranks a hook's
  // (the d.ts, AgentSpawnInput's `model`) and the definition's alike, said once per role and model whether or not
  // there was a pin (noticeOtherModel), and never counted; an answer with no model is not taken either, and says nothing.
  // The bookkeeping follows the engine's answer.
  on('agent.spawn', async ($, e, next) => {
    const definition = await definitionOf($, e).catch(() => undefined)
    const pin = pinOf(e.model, definition)
    const model = pin?.to ?? exactIdOf(e.model, definition)
    const result = await next(model === undefined ? e : { ...e, model })

    if (result.deny === undefined) {
      const own = definition?.model === 'inherit' ? e.parentModel : definition?.model
      const took = pin !== undefined && runsOn(result.model, own)

      if (took) {
        toast($, `pinned ${e.subagentType} to ${pin.to}`)
      } else {
        noticeOtherModel($, e.subagentType, result.model, own)
      }

      if (definition && result.agentId !== undefined) {
        spawnedFrom.set(result.agentId, definition)
      }

      const spawned: ModelEvent[] = result.agentId === undefined ? [] : [{ type: 'spawn', agentId: result.agentId, role: e.subagentType, parentId: e.parentAgentId, model: result.model, workflow: e.workflow !== undefined }]
      const pinned: ModelEvent[] = took ? [{ type: 'pinned', agentId: result.agentId, from: pin.from, to: pin.to }] : []

      if (spawned.length + pinned.length > 0) {
        await apply($, [...spawned, ...pinned])
      }
    }

    return result
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      return next(e)
    }

    mainTurn = e.turnId
    await noteMainTurn($)

    try {
      return await next(e)
    } catch (error) {
      // Refused beneath: the turn never runs, so no `turn.complete` ends it.
      if (mainTurn === e.turnId) {
        mainTurn = null
        await noteMainTurn($)
      }

      throw error
    }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      await apply($, [{ type: 'turn-end', agentId: e.agentId, isAborted: e.isAborted }])
    } else if (mainTurn === undefined || mainTurn === e.turnId) {
      // An interrupted turn's end may come after the next one's start: that one still runs.
      mainTurn = null
      await noteMainTurn($)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    await noteStep($, e.agentId ?? MAIN, e.model, e.effort === undefined ? undefined : String(e.effort))
    await flagEffort($, e.agentId, e.effort)

    return yield* next(e)
  })

  // Guard v2, on the tools the guard reads: registered before the bookkeeping hook, so it runs first; a refusal is
  // drawn here, as the call never goes on. Monitor runs a shell command too: the guard is asked about it as the Bash call
  // Claude Code's own `Bash` matcher hands a settings hook for it (since 2.1.314).
  on('tool.call', { tool: ['Bash', 'Monitor', 'Write', 'Edit', 'NotebookEdit'] }, async ($, e, next) => {
    const deny = await guardRefusal($, e.tool === 'Monitor' ? { ...e, tool: 'Bash' } : e).catch(() => undefined)

    if (deny === undefined) {
      return next(e)
    }

    await apply($, [{ type: 'refused', agentId: e.agentId ?? MAIN, callId: e.tool_use_id, by: 'mod' }])

    return { deny }
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const agentId = e.agentId ?? MAIN
    const callId = e.tool_use_id

    try {
      const tool = String(e.tool)
      const target = e.tool === 'SendMessage' && typeof e.to === 'string' ? e.to : undefined

      await apply($, [{ type: 'call', agentId, callId, tool, subject: subjectOf(tool, e), target }])
    } catch {
      // Bookkeeping only: the call goes on.
    }

    try {
      return await next(e)
    } finally {
      await apply($, [{ type: 'return', agentId, callId }])
    }
  }).catch(($, e, next) => next(e))

  on('classic.SubagentStop', async ($, e, next) => {
    const result = await next(e)

    // A hook beneath that blocks the stop keeps the agent running. The settings hook beneath has written the touched record by now.
    if (!result?.block) {
      const touched = await touchedOf($, e).catch(() => undefined)

      await apply($, [{ type: 'stop', agentId: e.agent_id, ...(touched === undefined ? {} : { touched }) }])
    }

    return result
  }).catch(($, e, next) => next(e))

  // The handoff's one copy, on every source: the settings hook beneath prints on compact and clear (its entry is the one
  // its marker leads); where it did not (startup, resume, or no hook wired), the rendered guard's print is added as a
  // SessionStart context entry, which no sub-agent inherits. A sub-agent's own SessionStart (after its compaction) gets
  // none: the handoff is the main conversation's. Nothing printed, the answer beneath as it came.
  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)

    // A cleared conversation starts with no hold: the one before it was held for work that is gone from it.
    if (options.handoffGate === true && e.source === 'clear' && e.agent_id === undefined) {
      await endHold($, holdOf((await $.state.get(handoffHold)).value), await $.clock.now()).catch(() => undefined)
    }

    if (e.agent_id !== undefined || result.additionalContext?.some(entry => entry.startsWith(HANDOFF_MARKER))) {
      return result
    }

    const script = await findGuardScript($, e.cwd).catch(() => undefined)
    // The print reads the `.omelette/` of the directory it is told: from a subdirectory, the project's.
    const project = script ? await ledgerProject($, e.cwd).catch(() => undefined) : undefined
    const text = script ? await printHandoff($, script, project ?? e.cwd) : ''

    return text ? { ...result, additionalContext: [...(result.additionalContext ?? []), text] } : result
  }).catch(($, e, next) => next(e))

  // The handoff gate, off by default. A manual or automatic compaction of the main conversation is held while the nearest
  // directory with a ledger of the session's own has an open one and no open one has a handoff of the last 30 minutes. It
  // passes once the hold is spent, when the context has no room left and, an automatic one, between turns (gateAnswer). One
  // that passes on a fresh handoff tells the summarizer that the block is written; any other keeps its own instructions. A
  // precompute pass is held only inside an open hold (precomputeAnswer). A sub-agent's own compaction and a plugin's always
  // pass, and so does everything when the gate fails or is off; a plugin's of the main conversation ends the hold, as any
  // compaction that passes.
  on('session.compact', async ($, e, next) => {
    const isGated = e.trigger === 'manual' || e.trigger === 'auto' || e.trigger === 'precompute'

    if (options.handoffGate !== true || e.agentId !== undefined) {
      return next(e)
    }

    if (!isGated) {
      await endHold($, holdOf((await $.state.get(handoffHold)).value), await $.clock.now()).catch(() => undefined)

      return next(e)
    }

    const answer = await (e.trigger === 'precompute' ? precomputeAnswer($) : gateAnswer($, e.trigger === 'auto')).catch((): GateAnswer => ({}))

    if (answer.skip !== undefined) {
      return { skip: answer.skip }
    }

    return next(answer.fresh === undefined ? e : { ...e, instructions: writtenInstructions(e.instructions, answer.fresh) })
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    await apply($, [{ type: 'usage', usage: usageOf(e) }])

    return next(e)
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const opensBefore = opens
    const result = await next(e)
    // The engine's list says whether the pane closed: a hook beneath may keep it by answering without next.
    const isClosed = await $.ui.panes().then(
      panes => !panes.some(one => one.id === PANE),
      () => false,
    )

    // A reopen while the engine answered (it may keep the same chain): this close is not the pane's any more.
    if (isClosed && opens === opensBefore) {
      stopTicking()
      await apply($, [{ type: 'close' }], isStopped)
    }

    return result
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    drawnOn = e.surface
    const state = (await read($, fleet)) ?? initialState(await $.clock.now())
    const columns = e.props.bodyColumns
    const bodyRows = e.props.scroll?.bodyRows ?? e.viewport?.rows ?? 24

    // The desktop, VS Code and mobile draw the kitchen as one Svg, over the history as text.
    if (e.surface !== 'terminal') {
      const { Box, Svg, Text } = $.ui.resolve(e)
      const drawing = svgOf(state, { animate: options.animate !== false })
      // How tall the Svg is in rows is the surface's to say: the history gets the pane's rows, at least three.
      const history = historyRows(state, { columns, count: Math.max(3, bodyRows), tzOffsetAt })

      return (
        <Box flexDirection="column">
          <Svg source={drawing.source} alt={drawing.alt} width={drawing.width} />
          {history.length > 0 ? (
            <Box flexDirection="column" marginTop={1}>
              {history.map(row => (
                <Text wrap="truncate-end">{row.map(segment => segment.text).join('')}</Text>
              ))}
            </Box>
          ) : null}
        </Box>
      )
    }

    const { Box, Text } = $.ui.resolve(e)
    // An environment that cannot be read asks for nothing: the pane is drawn.
    const noColor = await $.env.get('NO_COLOR').catch(() => undefined)
    const isAscii = Boolean(noColor) || (await $.env.get('TERM').catch(() => undefined)) === 'dumb'
    const rows = layout(state, { columns, rows: bodyRows, isAscii, tzOffsetAt, animate: options.animate !== false })

    return (
      <Box flexDirection="column">
        {rows.map(row => (
          <Text wrap="truncate-end">
            {row.length === 0 ? ' ' : row.map(segment => <Text {...styleOf(segment, isAscii)}>{segment.text}</Text>)}
          </Text>
        ))}
      </Box>
    )
  })
}
