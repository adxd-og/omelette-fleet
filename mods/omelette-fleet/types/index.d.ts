// The `$.state` contract of the fleet pane: `omelette-fleet.fleet`, the fleet
// model of hooks/model.mjs (its JSDoc typedefs are these types), and
// `omelette-fleet.handoffHold`, the compaction gate's hold (gate-tells): when
// the model was last told of it, in milliseconds since the epoch, and how many
// skips it made — 0 once it ended, `at` then the time it ended. It replaces 1.8.0's
// `handoffSkipAt`.

export type FleetNode = {
  id: string
  kind: 'orchestrator' | 'agent' | 'unit'
  role: string
  parentId?: string
  model?: string
  effort?: string
  /** The orchestrator's: running while the main conversation's turn runs. */
  status: 'running' | 'waiting' | 'idle' | 'reported'
  activity?: string
  activityCallId?: string
  since: number
  callerId?: string
  feed?: 'ok' | 'none'
  lastEndedAt?: number
  order: number
  /** A unit's calls of this session still out; the unit shows the newest. */
  openCalls?: { callId: string; callerId: string; tool: string; since: number }[]
  /** A loop's own calls still out (the main loop's or an agent's); the loop shows the newest. */
  loopCalls?: { callId: string; subject: string; since: number }[]
  /** When the guard refused the loop's call, while its row shows `refused` (until a tick has drawn it). */
  refusedAt?: number
  /** A stopped agent's touched record, `touched: <path> — <n> files` (guard v2). */
  touched?: string
  /** The model the spawn asked for and the definition's it was pinned to (1.8.0). */
  pinned?: { from: string; to: string }
  /** The first effort a step reported that is not the definition's, and the definition's (1.8.0). */
  effortFlag?: { effort: string; expected: string }
  /** On a workflow's agent alone, which the engine's list never names: its last sign of life. */
  unlistedSeenAt?: number
  /** When an agent's present run began: its spawn, its first sight in the engine's list, or the moment it ran again after a report. */
  startedAt?: number
  /** How an agent's run ended when it was no plain report: the engine's list says so, or its aborted turn. */
  outcome?: 'failed' | 'killed'
}

/** Node ids, or a SendMessage's raw target; a forgotten agent's end keeps its role; on a report, `ranMs`: how long the run took, `outcome`: how it ended when it was no plain report. */
export type FleetLink = { at: number; from: string; to: string; label: string; fromRole?: string; toRole?: string; ranMs?: number; outcome?: 'failed' | 'killed' }

export type FleetUsage = { contextPercent?: number; fiveHour?: number; sevenDay?: number }

/** The day's counts (UTC `YYYY-MM-DD`), started again on a new day: the guard's refusals by delivery, the spawns pinned. */
export type FleetCounts = { day: string; refusals: { mod?: number; hook?: number }; pins?: number }

/** `forgotten`: the agents dropped after their report or once the engine's list stopped naming them, newest last (a bare id from an older build). `lastRefusal`: the guard's newest refusal, which outlives the row's `refusedAt`. */
export type FleetState = { nodes: FleetNode[]; history: FleetLink[]; usage: FleetUsage; now: number; isOpen: boolean; forgotten?: ({ id: string; role: string } | string)[]; counts?: FleetCounts; lastRefusal?: { at: number; role: string } }

/** The compaction gate's hold: when the model was last told and the skips since a compaction last passed; `skips: 0` is no hold. */
export type GateHold = { at: number; skips: number }

declare module 'claude-code' {
  interface PluginState {
    'omelette-fleet': { fleet: FleetState; handoffHold: GateHold }
  }
}
