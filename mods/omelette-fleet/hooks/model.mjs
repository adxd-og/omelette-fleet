/**
 * omelette-fleet :: mods/omelette-fleet/hooks/model.mjs
 * The fleet model (1.7.0): one pure reducer, (state, event) → state, from the
 * events register.tsx makes of the engine's to the nodes, links and history
 * the pane draws. It never mutates its input and imports nothing but its
 * neighbours, so `npm test` runs it without Claude Code.
 *
 * A node's `since` is when what it shows began: a unit's or a loop's current
 * call or the return of a loop's last open one (or its settling), an agent's
 * spawn, resume, stop or status change, the start or end of the main
 * conversation's turn. A tick measures an activity's age from it.
 */

/** @import { FleetSnapshot } from './feed.mjs' */

/**
 * @typedef {{ id: string, kind: 'orchestrator'|'agent'|'unit', role: string, parentId?: string,
 *   model?: string, effort?: string, status: 'running'|'waiting'|'idle'|'reported',
 *   activity?: string, activityCallId?: string, since: number, callerId?: string,
 *   feed?: 'ok'|'none', lastEndedAt?: number, order: number,
 *   openCalls?: { callId: string, callerId: string, tool: string, since: number }[],
 *   loopCalls?: { callId: string, subject: string, since: number }[],
 *   refusedAt?: number, touched?: string, pinned?: { from: string, to: string },
 *   effortFlag?: { effort: string, expected: string }, unlistedSeenAt?: number,
 *   startedAt?: number, outcome?: 'failed'|'killed' }} FleetNode
 *   `status`, the orchestrator's: running while the main conversation's turn runs.
 *   `openCalls`: a unit's calls of this session still out; the unit shows the newest.
 *   `loopCalls`: a loop's own calls still out (the main loop's or an agent's); the loop shows the newest.
 *   `refusedAt`: when the guard refused the loop's call, while its row shows `refused` (until a tick has drawn it).
 *   `touched`: a stopped agent's touched record, `touched: <path> — <n> files` (guard v2).
 *   `pinned`: the model the spawn asked for and the definition's it was pinned to (1.8.0).
 *   `effortFlag`: the first effort a step reported that is not the definition's, and the definition's (1.8.0).
 *   `unlistedSeenAt`: on a workflow's agent alone, which the engine's list never names: its last sign of life, any event of its own.
 *   `startedAt`: when an agent's present run began: its spawn, its first sight in the engine's list, or the moment it ran again after a report.
 *   `outcome`: how an agent's run ended when it was no plain report: the engine's list says so, or its aborted turn.
 */
/** @typedef {{ at: number, from: string, to: string, label: string, fromRole?: string, toRole?: string, ranMs?: number, outcome?: 'failed'|'killed' }} FleetLink  node ids, or a SendMessage's raw target; a forgotten agent's end keeps its role; on a report, `ranMs`: how long the run took, `outcome`: how it ended when it was no plain report */
/** @typedef {{ contextPercent?: number, fiveHour?: number, sevenDay?: number }} FleetUsage */
/** @typedef {{ day: string, refusals: { mod?: number, hook?: number }, pins?: number }} FleetCounts  the day's counts (UTC `YYYY-MM-DD`), started again on a new day; refusals by delivery, spawns pinned */
/** @typedef {{ nodes: FleetNode[], history: FleetLink[], usage: FleetUsage, now: number, isOpen: boolean, forgotten?: ({ id: string, role: string } | string)[], counts?: FleetCounts, lastRefusal?: { at: number, role: string } }} FleetState  `forgotten`: the agents dropped after their report or once the engine's list stopped naming them, newest last (a bare id from an older build); `lastRefusal`: the guard's newest refusal, which outlives the row's `refusedAt` */
/**
 * @typedef {{ type: 'spawn', at: number, agentId: string, role: string, parentId?: string, model?: string, workflow?: boolean }
 *   | { type: 'step', at: number, agentId: string, model?: string, effort?: string }
 *   | { type: 'call', at: number, agentId: string, callId: string, tool: string, subject?: string, target?: string }
 *   | { type: 'return', at: number, agentId: string, callId: string }
 *   | { type: 'refused', at: number, agentId: string, callId?: string, by: 'mod' | 'hook' }
 *   | { type: 'pinned', at: number, agentId?: string, from: string, to: string }
 *   | { type: 'effort-flag', at: number, agentId: string, effort: string, expected: string }
 *   | { type: 'settle', at: number, agentId: string }
 *   | { type: 'stop', at: number, agentId: string, touched?: string }
 *   | { type: 'turn-end', at: number, agentId: string, isAborted?: boolean }
 *   | { type: 'main-turn', at: number, isRunning: boolean }
 *   | { type: 'agents', at: number, askedAt?: number, list: { id: string, type: string, status: string, parentId?: string }[] }
 *   | { type: 'feed', at: number, readAt?: number, snapshots: FleetSnapshot[] }
 *   | { type: 'usage', at: number, usage: FleetUsage }
 *   | { type: 'tick' | 'open' | 'close', at: number }} FleetEvent
 *   `askedAt`: when the engine was asked for the list; without it nobody is taken for gone.
 *   `readAt`: when the feed's files were read; without it they are taken as newer than any call's end.
 */

export const UNITS = Object.freeze(['gemini', 'grok', 'codex', 'mistral']);
export const MAIN = 'main';

/** The newest links kept. */
const HISTORY_CAP = 200;
/**
 * An activity older than this is a call whose return never came (an interrupted
 * turn), and a feed snapshot still listing a call after it is left by a process
 * that is gone: above the longest legitimate unit call, since a unit's timeoutS
 * has no fixed ceiling and a default deep research runs about 36 minutes.
 */
export const STALE_MS = 2 * 60 * 60 * 1000;
/** A reported agent is dropped this long after its report (operator, 2026-10-12: a workflow left 171 boxes). */
export const FORGET_MS = 10 * 60 * 1000;
/**
 * A workflow's agent with no call open and no sign of life for longer than this
 * is gone: between two calls it is inside one model response, and half an hour
 * is taken to be longer than any.
 */
export const SILENT_MS = 30 * 60 * 1000;
/** The forgotten ids kept, so the engine's list of ended agents does not bring them back. */
const FORGOTTEN_CAP = 500;
/** The open calls a unit or a loop keeps, the oldest dropped past it. */
const OPEN_CALLS_CAP = 20;
/** A feed entry that began longer than this before this session's call is another session's. */
const FEED_EARLY_MS = 2000;
/** Another session's call on a unit, as `callerId`. */
const OTHER = 'other';

/**
 * The engine's AgentStatus as the pane reads it: an ended agent has reported;
 * one held (on its own background work, a plan's approval, an Agent call) and
 * a teammate idle until a message wakes it are both waiting; one not yet
 * started is running, like a fresh spawn.
 */
const AGENT_STATUS = Object.freeze({
  pending: 'running',
  running: 'running',
  waiting: 'waiting',
  idle: 'waiting',
  completed: 'reported',
  failed: 'reported',
  killed: 'reported',
});
/** The ends the pane tells apart from a report. */
const OUTCOMES = Object.freeze(['failed', 'killed']);

const unitId = (unit) => `unit:${unit}`;

/**
 * The orchestrator (id 'main') and the four units (ids 'unit:<name>'), all idle,
 * the units without a feed; no agents, no history.
 * @param {number} now
 * @returns {FleetState}
 */
export function initialState(now) {
  return {
    nodes: [
      { id: MAIN, kind: 'orchestrator', role: 'orchestrator', status: 'idle', since: now, order: 0 },
      ...UNITS.map((unit, i) => ({ id: unitId(unit), kind: /** @type {const} */ ('unit'), role: unit, status: /** @type {const} */ ('idle'), since: now, feed: /** @type {const} */ ('none'), order: i + 1 })),
    ],
    history: [],
    usage: {},
    now,
    isOpen: false,
  };
}

/**
 * A unit's MCP tool, under any server prefix: `mcp__<server>__<unit>_<tool>`.
 * @param {string} tool
 * @returns {{ unit: string, tool: string } | null}
 */
export function unitOfTool(tool) {
  if (typeof tool !== 'string' || !tool.startsWith('mcp__')) return null;
  const sep = tool.lastIndexOf('__');
  if (sep < 'mcp__'.length) return null;
  const name = tool.slice(sep + 2);
  for (const unit of UNITS) {
    if (name.startsWith(`${unit}_`) && name.length > unit.length + 1) return { unit, tool: name.slice(unit.length + 1) };
  }
  return null;
}

/** `node` with `patch` applied; a key patched to `undefined` is removed. */
function patched(node, patch) {
  const out = { ...node, ...patch };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return /** @type {FleetNode} */ (out);
}

/** `state` with the node `id` patched (no node by that id: the state as given). */
function withNode(state, id, patch) {
  if (!state.nodes.some((n) => n.id === id)) return state;
  return { ...state, nodes: state.nodes.map((n) => (n.id === id ? patched(n, patch) : n)) };
}

/** `state` with `link` appended to the history, the oldest dropped past the cap. */
function withLink(state, link) {
  return { ...state, history: [...state.history, link].slice(-HISTORY_CAP) };
}

const find = (state, id) => state.nodes.find((n) => n.id === id);
const findAgent = (state, id) => state.nodes.find((n) => n.id === id && n.kind === 'agent');
const nextOrder = (state) => Math.max(...state.nodes.map((n) => n.order)) + 1;

/**
 * The role of the agent `id`, as the pane learnt it (a spawn, the agent
 * list), a forgotten one's included; undefined for the main loop and for an
 * agent the pane never saw.
 * @param {FleetState} state
 * @param {string} id
 * @returns {string | undefined}
 */
export function roleOf(state, id) {
  return findAgent(state, id)?.role ?? forgottenRole(state, id);
}

/** `at`'s day in UTC, `YYYY-MM-DD`: the day the counts are kept for. */
function dayOf(at) {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? 'unknown' : date.toISOString().slice(0, 10);
}

/** The counts of `at`'s day: the state's when they are that day's, else a new day's. */
function countsOn(state, at) {
  const day = dayOf(at);
  return state.counts?.day === day ? state.counts : { day, refusals: {} };
}

/** What changes on an agent at `at`, beside its status, when an ended one runs again: its run starts anew and how the last one ended is over. */
const revived = (agent, at) => (agent.kind === 'agent' && agent.status === 'reported' ? { startedAt: at, outcome: undefined } : {});

/** What a node shows once its calls are over. */
const NO_ACTIVITY = Object.freeze({ activity: undefined, activityCallId: undefined, loopCalls: undefined, refusedAt: undefined });
/** A unit with no call running. */
const UNIT_IDLE = Object.freeze({ ...NO_ACTIVITY, status: 'idle', callerId: undefined, openCalls: undefined });

/** A unit's fields once `open` are its calls still out: idle when none is, else the newest shows. */
function unitHolding(open) {
  if (open.length === 0) return UNIT_IDLE;
  const newest = open.reduce((a, b) => (b.since >= a.since ? b : a));
  return { status: 'running', openCalls: open, callerId: newest.callerId, activity: newest.tool, activityCallId: newest.callId, since: newest.since };
}

/** `state` with every unit's open calls narrowed to those `keep` accepts; a unit that lost one is shown anew. */
function withUnitCalls(state, keep, idlePatch = {}) {
  let next = state;
  for (const unit of state.nodes) {
    if (unit.kind !== 'unit' || !unit.openCalls) continue;
    const open = unit.openCalls.filter(keep);
    if (open.length === unit.openCalls.length) continue;
    if (open.length === 0) {
      next = withNode(next, unit.id, { ...UNIT_IDLE, ...idlePatch });
      continue;
    }
    const holding = unitHolding(open);
    // Falling back to an older call: the model and effort were the newer one's; the feed sets them again.
    const fellBack = holding.activityCallId !== unit.activityCallId;
    next = withNode(next, unit.id, fellBack ? { ...holding, model: undefined, effort: undefined } : holding);
  }
  return next;
}

/** A loop's fields once `open` are its calls still out: no activity when none is, else the newest shows. */
function loopHolding(open) {
  if (open.length === 0) return NO_ACTIVITY;
  const newest = open.reduce((a, b) => (b.since >= a.since ? b : a));
  return { loopCalls: open, activity: newest.subject, activityCallId: newest.callId, since: newest.since, refusedAt: undefined };
}

/** `state` with the open calls of `loop` narrowed to those `keep` accepts; a loop that lost one is shown anew. */
function withLoopCalls(state, loop, keep) {
  const open = loop.loopCalls ?? [];
  const left = open.filter(keep);
  return left.length === open.length ? state : withNode(state, loop.id, loopHolding(left));
}

/**
 * Whether `agent`, which the engine's list asked for at `askedAt` does not
 * name, ended without a stop. The list holds every agent but a workflow's from
 * its start until the engine drops it, so one that started before the list was
 * asked for is over; a workflow's is over once it is silent (SILENT_MS), a call
 * of its own that may still return being no silence.
 */
function isGone(agent, askedAt) {
  if (agent.status === 'reported') return false;
  if (agent.unlistedSeenAt === undefined) return agent.since < askedAt;
  const isCalling = (agent.loopCalls ?? []).some((c) => askedAt - c.since <= STALE_MS);
  return !isCalling && askedAt - agent.unlistedSeenAt > SILENT_MS;
}

/** @type {Record<string, (state: FleetState, e: any) => FleetState>} */
const ON = {
  spawn(state, e) {
    if (typeof e.agentId !== 'string' || !e.agentId) return state;
    const parentId = e.parentId || MAIN;
    const known = findAgent(state, e.agentId);
    if (!known && find(state, e.agentId)) return state;
    const fields = { role: e.role || known?.role || 'agent', parentId, model: e.model ?? known?.model, status: 'running', since: e.at, startedAt: e.at, outcome: undefined, unlistedSeenAt: e.workflow ? e.at : undefined };
    const next = known
      ? withNode(state, e.agentId, fields)
      : { ...state, nodes: [...state.nodes, patched({ id: e.agentId, kind: 'agent', ...fields, order: nextOrder(state) }, {})] };
    return forget(withLink(next, { at: e.at, from: parentId, to: e.agentId, label: 'Agent' }), e.at);
  },

  step(state, e) {
    const loop = find(state, e.agentId);
    if (!loop || loop.kind === 'unit') return state;
    const resumed = loop.status === 'reported' || loop.status === 'waiting' ? { status: 'running', since: e.at, ...revived(loop, e.at) } : {};
    return withNode(state, loop.id, { model: e.model, effort: e.effort, ...resumed });
  },

  call(state, e) {
    const unit = unitOfTool(e.tool);
    let next = state;
    const loop = find(state, e.agentId);
    if (loop && loop.kind !== 'unit') {
      const subject = e.subject || e.tool;
      // Held open until its return, like a unit's; a call with no id could never be matched by its return, so it only shows.
      const open = e.callId ? { loopCalls: [...(loop.loopCalls ?? []), { callId: e.callId, subject, since: e.at }].slice(-OPEN_CALLS_CAP) } : {};
      next = withNode(next, loop.id, { ...open, activity: subject, activityCallId: e.callId, refusedAt: undefined, status: 'running', since: e.at, ...revived(loop, e.at) });
    }
    if (unit) {
      const to = unitId(unit.unit);
      // A call with no id could never be matched by its return: it holds nothing open.
      if (e.callId) {
        const open = [...(find(next, to).openCalls ?? []), { callId: e.callId, callerId: e.agentId, tool: unit.tool, since: e.at }];
        // The model and effort were the last call's; the feed sets them again.
        next = withNode(next, to, { ...unitHolding(open.slice(-OPEN_CALLS_CAP)), model: undefined, effort: undefined });
      }
      next = withLink(next, { at: e.at, from: e.agentId, to, label: unit.tool });
    } else if (e.tool === 'SendMessage' && typeof e.target === 'string' && e.target) {
      // An agent id or 'main' is the node's id; a name no node carries stays as written.
      next = withLink(next, { at: e.at, from: e.agentId, to: e.target, label: 'SendMessage' });
    }
    return next;
  },

  return(state, e) {
    if (!e.callId) return state;
    let next = state;
    const loop = find(state, e.agentId);
    if (loop && loop.kind !== 'unit') {
      next = withLoopCalls(next, loop, (c) => c.callId !== e.callId);
      // Its last open call is back: the loop thinks from now on, not since that call began.
      if (next !== state && !find(next, loop.id).loopCalls) next = withNode(next, loop.id, { since: e.at });
    }
    return withUnitCalls(next, (c) => c.callId !== e.callId, { lastEndedAt: e.at });
  },

  // The guard refused a call before it ran (guard v2): counted for the day by delivery and kept as the last one; the loop's row shows `refused`.
  refused(state, e) {
    if (e.by !== 'mod' && e.by !== 'hook') return state;
    const today = countsOn(state, e.at);
    const role = e.agentId === MAIN ? 'orchestrator' : roleOf(state, e.agentId) ?? 'agent';
    let next = { ...state, lastRefusal: { at: e.at, role }, counts: { ...today, refusals: { ...today.refusals, [e.by]: (today.refusals?.[e.by] ?? 0) + 1 } } };
    const loop = find(next, e.agentId);
    if (loop && loop.kind !== 'unit') next = withNode(next, loop.id, { activity: 'refused', activityCallId: e.callId, refusedAt: e.at, status: 'running', since: e.at, ...revived(loop, e.at) });
    return next;
  },

  // The mod pinned a spawn to its definition's model (1.8.0): counted for the day; the agent's row keeps what was asked.
  pinned(state, e) {
    if (typeof e.from !== 'string' || typeof e.to !== 'string' || !e.to) return state;
    const today = countsOn(state, e.at);
    const next = { ...state, counts: { ...today, pins: (today.pins ?? 0) + 1 } };
    const agent = typeof e.agentId === 'string' ? findAgent(next, e.agentId) : undefined;
    return agent ? withNode(next, agent.id, { pinned: { from: e.from, to: e.to } }) : next;
  },

  // A guarded role's step reported an effort its definition does not say (1.8.0): the row is flagged, nothing is changed.
  'effort-flag'(state, e) {
    const agent = findAgent(state, e.agentId);
    if (!agent || typeof e.effort !== 'string' || typeof e.expected !== 'string') return state;
    return withNode(state, agent.id, { effortFlag: { effort: e.effort, expected: e.expected } });
  },

  // A loop asks the model again only once its tool results are back: a call still open in it is one whose return never came.
  settle(state, e) {
    const loop = find(state, e.agentId);
    // A call with no id is shown but never held: its activity is settled too.
    if (!loop || loop.kind === 'unit' || (!loop.loopCalls && loop.activity === undefined)) return state;
    // It thinks from now on. Its unit calls are over too: a unit call is one of the loop's tool calls.
    return withUnitCalls(withNode(state, loop.id, { ...NO_ACTIVITY, since: e.at }), (c) => c.callerId !== loop.id);
  },

  stop(state, e) {
    const agent = findAgent(state, e.agentId);
    if (!agent) return forget(state, e.at);
    // The touched record's line when the mod read one; a stop without one leaves none from an earlier stop.
    const touched = typeof e.touched === 'string' && e.touched ? e.touched : undefined;
    // The list may have said first how the run ended; an aborted turn (turn-end) says it itself.
    const outcome = e.isAborted === true ? 'killed' : agent.outcome;
    let next = withNode(state, agent.id, { ...NO_ACTIVITY, status: 'reported', since: e.at, touched, outcome });
    // A unit call of the stopped agent that never returned is over with it.
    next = withUnitCalls(next, (c) => c.callerId !== agent.id);
    const ran = Number.isFinite(agent.startedAt) ? { ranMs: e.at - agent.startedAt } : {};
    return forget(withLink(next, { at: e.at, from: agent.id, to: agent.parentId || MAIN, label: 'report', ...ran, ...(outcome ? { outcome } : {}) }), e.at);
  },

  // The main conversation's turn began or ended: a call sets the orchestrator running, and only this says that it stopped.
  // A call still open at the end is one whose return never came (an interrupted turn): it is over, a unit's too.
  'main-turn'(state, e) {
    const status = e.isRunning ? 'running' : 'idle';
    if (find(state, MAIN)?.status === status) return state;
    if (e.isRunning) return withNode(state, MAIN, { status, since: e.at });
    return withUnitCalls(withNode(state, MAIN, { ...NO_ACTIVITY, status, since: e.at }), (c) => c.callerId !== MAIN);
  },

  // The end of an agent's turn: a workflow's agent has no other end to see; any other's is its SubagentStop.
  'turn-end'(state, e) {
    const agent = findAgent(state, e.agentId);
    return agent?.unlistedSeenAt === undefined || agent.status === 'reported' ? state : ON.stop(state, e);
  },

  agents(state, e) {
    if (!Array.isArray(e.list)) return state;
    let next = state;
    for (const listed of e.list) {
      if (!listed || typeof listed.id !== 'string' || !listed.id) continue;
      const status = AGENT_STATUS[listed.status];
      const outcome = OUTCOMES.includes(listed.status) ? listed.status : undefined;
      const known = find(next, listed.id);
      if (!known) {
        // A forgotten agent comes back only running again: the engine lists a finished teammate as idle, an ended one as completed.
        if (status !== 'running' && forgottenRole(next, listed.id) !== undefined) continue;
        const added = patched({ id: listed.id, kind: 'agent', role: listed.type || 'agent', parentId: listed.parentId || MAIN, status: status ?? 'running', since: e.at, startedAt: e.at, outcome, order: nextOrder(next) }, {});
        next = { ...next, nodes: [...next.nodes, added] };
        continue;
      }
      if (known.kind !== 'agent' || !status) continue;
      // It changed after the list was asked for: the list is older than what the pane knows, and the next one says it again.
      if (known.since > e.askedAt) continue;
      if (status === known.status) {
        // The stop came first; the list says why only now, and the end stays when it was.
        if (outcome && outcome !== known.outcome) next = withReportOutcome(withNode(next, known.id, { outcome }), known, outcome);
        continue;
      }
      // SubagentStop said it reported; the engine lists a finished teammate as idle.
      if (known.status === 'reported' && listed.status === 'idle') continue;
      next = withNode(next, known.id, { ...(status === 'reported' ? { ...NO_ACTIVITY, outcome } : revived(known, e.at)), status, since: e.at });
      // A unit call of an agent that ended is over with it, as at its stop.
      if (status === 'reported') next = withUnitCalls(next, (c) => c.callerId !== known.id);
    }
    if (!Number.isFinite(e.askedAt)) return forget(next, e.at);
    const named = new Set(e.list.map((listed) => listed?.id));
    const gone = next.nodes.filter((n) => n.kind === 'agent' && !named.has(n.id) && isGone(n, e.askedAt));
    // A unit call of an agent that is gone is over with it.
    return forget(withUnitCalls(without(next, gone), (c) => !gone.some((n) => n.id === c.callerId)), e.askedAt);
  },

  feed(state, e) {
    const snapshots = (Array.isArray(e.snapshots) ? e.snapshots : []).filter((s) => s && typeof s === 'object');
    let next = state;
    for (const unit of UNITS) {
      const id = unitId(unit);
      const node = find(next, id);
      const own = snapshots.filter((s) => s.unit === unit);
      const isOther = node.status === 'running' && node.callerId === OTHER;
      if (own.length === 0) {
        next = withNode(next, id, { feed: 'none', ...(isOther ? UNIT_IDLE : {}) });
        continue;
      }
      const active = own.flatMap((s) => (Array.isArray(s.active) ? s.active : []));
      const ended = Math.max(...own.map((s) => (Number.isFinite(s.lastEndedAt) ? s.lastEndedAt : -Infinity)));
      /** @type {Partial<FleetNode>} */
      const patch = { feed: 'ok' };
      if (Number.isFinite(ended) && !(node.lastEndedAt >= ended)) patch.lastEndedAt = ended;
      if (node.lastEndedAt > e.readAt) {
        // Read before the unit's last call ended: what the files show running may be that call. The next read says what does.
      } else if (node.status === 'running' && !isOther) {
        // This session's call: the feed's entry for the same tool that started nearest to it. `since` may be an earlier match's, so the call's own start is asked.
        const startedAt = node.openCalls?.find((c) => c.callId === node.activityCallId)?.since ?? node.since;
        const call = nearest(active.filter((a) => a.tool === `${unit}_${node.activity}` && a.startedAt >= startedAt - FEED_EARLY_MS), startedAt);
        Object.assign(patch, { model: call?.model ?? undefined, effort: call?.effort ?? undefined, since: call?.startedAt ?? startedAt });
      } else {
        const call = active.reduce((a, b) => (a && a.startedAt >= b.startedAt ? a : b), undefined);
        if (call) {
          const tool = call.tool.startsWith(`${unit}_`) ? call.tool.slice(unit.length + 1) : call.tool;
          Object.assign(patch, { status: 'running', callerId: OTHER, activity: tool, activityCallId: undefined, since: call.startedAt, model: call.model ?? undefined, effort: call.effort ?? undefined });
        } else if (isOther) {
          Object.assign(patch, UNIT_IDLE);
        }
      }
      next = withNode(next, id, patch);
    }
    return next;
  },

  usage(state, e) {
    return { ...state, usage: { ...e.usage } };
  },

  tick(state, e) {
    const isOld = (since) => e.at - since > STALE_MS;
    const keep = (c) => !isOld(c.since);
    // A unit or a loop with open calls loses only the old ones; an activity with none (another session's call, a call with no id) goes by its since.
    const stale = (n) => n.activity !== undefined && !n.openCalls && !n.loopCalls && isOld(n.since);
    // A refusal shows for one tick: one made before the last tick has been drawn by it, and its row falls back to its open calls.
    const drawn = (n) => n.refusedAt !== undefined && n.refusedAt <= state.now;
    const next = {
      ...state,
      now: e.at,
      nodes: state.nodes.map((n) => (stale(n) ? patched(n, n.kind === 'unit' ? UNIT_IDLE : NO_ACTIVITY) : drawn(n) ? patched(n, loopHolding(n.loopCalls ?? [])) : n)),
    };
    const loops = next.nodes.filter((n) => n.kind !== 'unit');
    return forget(withUnitCalls(loops.reduce((acc, loop) => withLoopCalls(acc, loop, keep), next), keep), e.at);
  },

  open: (state) => ({ ...state, isOpen: true }),
  close: (state) => ({ ...state, isOpen: false }),
};

/** `state` without the agents reported more than FORGET_MS before `at`: at a tick and, since none runs with the pane closed, at a spawn, a stop and an agent list. */
function forget(state, at) {
  return without(state, state.nodes.filter((n) => n.kind === 'agent' && n.status === 'reported' && at - n.since > FORGET_MS));
}

/** `state` without `agents`; the history keeps their roles. */
function without(state, agents) {
  if (agents.length === 0) return state;
  const gone = new Map(agents.map((n) => [n.id, n.role]));
  const history = state.history.map((l) => (gone.has(l.from) || gone.has(l.to) ? patched(l, { fromRole: l.fromRole ?? gone.get(l.from), toRole: l.toRole ?? gone.get(l.to) }) : l));
  return { ...state, history, nodes: state.nodes.filter((n) => !gone.has(n.id)), forgotten: [...(state.forgotten ?? []).filter((f) => !gone.has(typeof f === 'string' ? f : f?.id)), ...[...gone].map(([id, role]) => ({ id, role }))].slice(-FORGOTTEN_CAP) };
}

/**
 * The role a forgotten agent had, or undefined when `id` was not forgotten; a bare id from an older build reads as 'agent'.
 * @param {FleetState} state
 * @param {string} id
 * @returns {string | undefined}
 */
export function forgottenRole(state, id) {
  // Newest first: an agent forgotten again carries its latest role.
  for (const f of [...(state.forgotten ?? [])].reverse()) {
    if (f === id) return 'agent';
    if (f && typeof f === 'object' && f.id === id) return f.role;
  }
  return undefined;
}

/** `state` with `outcome` on the report `agent` ended with; none when the engine's list alone said that it ended, its last report being an earlier run's. */
function withReportOutcome(state, agent, outcome) {
  const i = state.history.findLastIndex((l) => l.label === 'report' && l.from === agent.id);
  return state.history[i]?.at === agent.since ? { ...state, history: state.history.with(i, { ...state.history[i], outcome }) } : state;
}

/** The entry of `calls` whose start is nearest to `at`. */
function nearest(calls, at) {
  return calls.reduce((a, b) => (a && Math.abs(a.startedAt - at) <= Math.abs(b.startedAt - at) ? a : b), undefined);
}

/**
 * The model after one event. Pure: returns a new state and never mutates its
 * input; an unknown event type returns the state as given.
 * @param {FleetState} state
 * @param {FleetEvent} event
 * @returns {FleetState}
 */
export function reduce(state, event) {
  const type = event?.type;
  if (typeof type !== 'string' || !Object.hasOwn(ON, type)) return state;
  const next = ON[type](state, event);
  return find(next, event.agentId)?.unlistedSeenAt === undefined ? next : withNode(next, event.agentId, { unlistedSeenAt: event.at });
}
