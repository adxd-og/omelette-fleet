/**
 * omelette-fleet :: mods/omelette-fleet/hooks/facts.mjs
 * The fleet model in the words the pane says: the cook's mood and the phrase
 * beside it, each actor's row, the history, and which actors a list too long
 * for its place leaves out. Both drawings, the terminal's (layout.mjs) and the
 * desktop's (svg.mjs), read a state through here, so neither decides a mood or
 * a word itself. A tone is a word's meaning, not its style, and nothing here
 * knows a width. Pure, no imports but its neighbours; strings from outside are
 * handed on as they came, for the drawing to clean and cut.
 */
import { MAIN, forgottenRole } from './model.mjs';
import { duration, familyOf, shortModel, shortRole } from './text.mjs';

/** @import { FleetLink, FleetNode, FleetState, FleetUsage } from './model.mjs' */
/** @typedef {'worried'|'cooking'|'happy'|'waiting'|'resting'|'asleep'} Mood */
/** @typedef {'plain'|'strong'|'dim'|'faint'|'live'|'ok'|'warn'|'bad'} Tone */
/** @typedef {{ text: string, tone: Tone }} Note */
/**
 * @typedef {{ id: string, name: string, isUnit: boolean, isRunning: boolean,
 *   status: 'running'|'refused'|'waiting'|'reported'|'failed'|'stopped'|'idle',
 *   doing: string, count: string, tone: Tone, time: string, model: string[], notes: Note[],
 *   since: number, startedAt: number }} Actor
 *   `doing`: what it does, or its status in a word, in `tone`; `count`: `×2` for a unit's two open calls, else ''.
 *   `model`: the model's name and the effort, those that are known. `time`: '' on an idle unit, whose `doing` says it.
 */
/** @typedef {{ at: number, who: string, label: string, isReport: boolean, status: string, ran: string }} HistoryFact  `status`: how a report's run ended, in the agents' rows' word (`label` says it too when it was no plain report), '' on another link; `ran`: how long a report's run took, '' when unknown */
/**
 * @typedef {{ now: number, mood: Mood, phrase: string, phraseTone: Tone,
 *   main: { model: string[], doing: string, tone: Tone }, agents: Actor[], units: Actor[], history: HistoryFact[] }} Facts
 *   Agents and units by `order`; the history newest first.
 */

/** A unit call by another session, as the model writes `callerId`. */
const OTHER = 'other';
/** How long a refusal or a failure worries the cook, and how long a report pleases it. */
const WORRIED_MS = 30_000;
const HAPPY_MS = 60_000;
/** A usage figure from here on is a warning. */
const HIGH_PERCENT = 80;
/** The windows of the time bars, in minutes. */
const WINDOWS = Object.freeze([5, 10, 15, 20, 30, 45, 60, 120]);
const MINUTE_MS = 60_000;

const byOrder = (nodes) => [...nodes].sort((a, b) => a.order - b.order);

/**
 * How an id reads: the orchestrator, another session, a unit, an agent's short
 * role (a forgotten one's included), or the raw target of a SendMessage.
 * @param {FleetState} state
 * @param {string} id
 * @returns {string}
 */
export function nameOf(state, id) {
  if (id === MAIN) return 'orchestrator';
  if (id === OTHER) return 'other';
  const node = state.nodes.find((n) => n.id === id);
  if (node) return node.kind === 'agent' ? shortRole(node.role) : node.role;
  // A link made after its agent was forgotten (a SendMessage to it) still reads as its role.
  const gone = forgottenRole(state, id);
  return gone === undefined ? String(id) : shortRole(gone);
}

/**
 * Whether anything is at work: an agent or a unit runs. (The pane's fast tick
 * and the cook's quick frames go by it; the orchestrator's own turn does not count.)
 * @param {FleetState} state
 * @returns {boolean}
 */
export function isBusy(state) {
  return state.nodes.some((n) => n.kind !== 'orchestrator' && n.status === 'running');
}

/** How a run ended when it was no plain report, in the pane's words. */
const ENDED = Object.freeze({ failed: 'failed', killed: 'stopped' });

/** An agent's status in the pane's words: a refusal shows over the running, a failure and a kill over the report. */
function agentStatus(node) {
  if (node.status === 'running') return node.refusedAt === undefined ? 'running' : 'refused';
  if (node.status !== 'reported') return 'waiting';
  return node.outcome ? ENDED[node.outcome] : 'reported';
}

/**
 * What a link says it was: its label, or, on the report of a run that failed or was stopped, that word.
 * @param {FleetLink} link
 * @returns {string}
 */
export const labelOf = (link) => (link.outcome ? ENDED[link.outcome] : link.label);

/** The notes that hang under an agent: who spawned it when that was an agent, its pin, its effort against the definition's, and, once it ended, the files it touched. */
function notesOf(state, node) {
  /** @type {(Note | false | undefined)[]} */
  const notes = [
    node.status !== 'reported' && node.parentId && node.parentId !== MAIN && { text: `← ${nameOf(state, node.parentId)}`, tone: 'live' },
    node.pinned && { text: `pinned ${node.pinned.from} → ${node.pinned.to}`, tone: 'dim' },
    node.effortFlag && { text: `! effort ${node.effortFlag.effort} (definition says ${node.effortFlag.expected})`, tone: 'warn' },
    // A running agent's record is its last run's.
    node.status === 'reported' && typeof node.touched === 'string' && node.touched && { text: node.touched, tone: 'dim' },
  ];
  return /** @type {Note[]} */ (notes.filter(Boolean));
}

/** @returns {Actor} */
function agentFact(state, node) {
  const status = agentStatus(node);
  const isBad = status === 'refused' || status === 'failed';
  return {
    id: node.id,
    name: shortRole(node.role),
    isUnit: false,
    isRunning: node.status === 'running',
    status,
    doing: status === 'running' ? node.activity || 'thinking' : status,
    count: '',
    tone: isBad ? 'bad' : status === 'running' ? 'plain' : 'dim',
    time: duration(state.now - node.since),
    model: [node.model ? familyOf(node.model) : '', node.effort ?? ''].filter(Boolean),
    notes: notesOf(state, node),
    since: node.since,
    // A state written before `startedAt` was kept: the last thing known to have begun.
    startedAt: node.startedAt ?? node.since,
  };
}

/** A unit's model without the vendor its own name says: 'Gemini Helium (High)' on gemini is 'Helium (High)'. */
function vendorless(model, unit) {
  return model.toLowerCase().startsWith(`${unit} `) ? model.slice(unit.length + 1) : model;
}

/** @returns {Actor} */
function unitFact(state, node) {
  const isRunning = node.status === 'running';
  const open = node.openCalls?.length ?? 0;
  const idle = Number.isFinite(node.lastEndedAt) ? `idle ${duration(state.now - node.lastEndedAt)}` : node.feed === 'ok' ? 'idle' : 'no feed';
  const isCalledByMain = !node.callerId || node.callerId === MAIN;
  return {
    id: node.id,
    name: node.role,
    isUnit: true,
    isRunning,
    status: isRunning ? 'running' : 'idle',
    doing: isRunning ? node.activity ?? '' : idle,
    count: isRunning && open > 1 ? `×${open}` : '',
    tone: isRunning ? 'plain' : 'dim',
    time: isRunning ? duration(state.now - node.since) : '',
    model: isRunning && node.model ? [vendorless(node.model, node.role)] : [],
    notes: isRunning && !isCalledByMain ? [{ text: `← ${nameOf(state, node.callerId)}`, tone: 'live' }] : [],
    since: node.since,
    startedAt: node.since,
  };
}

/** A link's two ends in as few words as say it: `→ grok` out of the orchestrator, `← tester` back to it, `a → b` between two others. */
function whoOf(state, link) {
  const from = link.fromRole ? shortRole(link.fromRole) : nameOf(state, link.from);
  const to = link.toRole ? shortRole(link.toRole) : nameOf(state, link.to);
  if (link.from === MAIN) return `→ ${to}`;
  return link.to === MAIN ? `← ${from}` : `${from} → ${to}`;
}

/** `2 agents`, `1 unit`; '' for none. */
const counted = (n, noun) => (n > 0 ? `${n} ${noun}${n === 1 ? '' : 's'}` : '');

/**
 * The mood and its phrase, the first that holds: trouble of the last half
 * minute, the newer of a refusal and a failure; work under way; a report of the
 * last minute; the orchestrator's own turn; agents that wait; work done; none yet.
 * @returns {{ mood: Mood, phrase: string, phraseTone: Tone }}
 */
function moodOf(state, agents, units) {
  const isYounger = (at, span) => state.now - at < span;
  const failed = agents.filter((a) => a.status === 'failed').reduce((a, b) => (a && a.since >= b.since ? a : b), undefined);
  const trouble = [
    state.lastRefusal && { at: state.lastRefusal.at, phrase: `Refused: ${shortRole(state.lastRefusal.role)}` },
    failed && { at: failed.since, phrase: `Failed: ${failed.name}` },
  ].filter((t) => t && isYounger(t.at, WORRIED_MS)).sort((a, b) => b.at - a.at)[0];
  if (trouble) return { mood: 'worried', phrase: trouble.phrase, phraseTone: 'bad' };

  if (isBusy(state)) {
    const load = [counted(agents.filter((a) => a.isRunning).length, 'agent'), counted(units.filter((u) => u.isRunning).length, 'unit')];
    return { mood: 'cooking', phrase: `Cooking: ${load.filter(Boolean).join(', ')}`, phraseTone: 'live' };
  }

  const report = state.history.findLast((l) => l.label === 'report');
  if (report && isYounger(report.at, HAPPY_MS) && !report.outcome) {
    const name = report.fromRole ? shortRole(report.fromRole) : nameOf(state, report.from);
    return { mood: 'happy', phrase: `Served: ${name}, ${duration(state.now - report.at)} ago`, phraseTone: 'ok' };
  }

  if (state.nodes.find((n) => n.id === MAIN)?.status === 'running') return { mood: 'cooking', phrase: 'Cooking: orchestrator', phraseTone: 'live' };
  const waiting = agents.filter((a) => a.status === 'waiting').length;
  if (waiting > 0) return { mood: 'waiting', phrase: `Waiting: ${counted(waiting, 'agent')}`, phraseTone: 'plain' };
  if (state.history.length > 0 || agents.length > 0) return { mood: 'resting', phrase: 'Stove is off', phraseTone: 'plain' };
  return { mood: 'asleep', phrase: 'Nothing ordered yet', phraseTone: 'plain' };
}

/** The orchestrator's row: model and effort, and what it does while its turn runs. */
function mainFact(node) {
  const isRefused = node?.refusedAt !== undefined;
  return {
    model: [node?.model ? shortModel(node.model) : '', node?.effort ?? ''].filter(Boolean),
    doing: node?.status === 'running' ? node.activity || 'thinking' : '',
    tone: /** @type {Tone} */ (isRefused ? 'bad' : 'plain'),
  };
}

/**
 * The state as the pane says it.
 * @param {FleetState} state
 * @returns {Facts}
 */
export function factsOf(state) {
  const nodes = byOrder(state.nodes);
  const agents = nodes.filter((n) => n.kind === 'agent').map((n) => agentFact(state, n));
  const units = nodes.filter((n) => n.kind === 'unit').map((n) => unitFact(state, n));
  const history = [...state.history].reverse().map((link) => ({
    at: link.at,
    who: whoOf(state, link),
    label: labelOf(link),
    isReport: link.label === 'report',
    status: link.label !== 'report' ? '' : link.outcome ? ENDED[link.outcome] : 'reported',
    ran: Number.isFinite(link.ranMs) ? duration(link.ranMs) : '',
  }));
  return { now: state.now, ...moodOf(state, agents, units), main: mainFact(nodes.find((n) => n.id === MAIN)), agents, units, history };
}

/**
 * The usage figures that are known: each one's name, its value for a bar, and
 * its words, a high one a warning in tone and by its `!`.
 * @param {FleetUsage} usage
 * @returns {{ name: string, value: number, text: string, tone: Tone }[]}
 */
export function figuresOf(usage) {
  const figures = /** @type {[string, number | undefined][]} */ ([['ctx', usage.contextPercent], ['5h', usage.fiveHour], ['7d', usage.sevenDay]]);
  return figures.flatMap(([name, value]) => {
    if (value === undefined || !Number.isFinite(value)) return [];
    const percent = Math.round(value);
    const isHigh = percent >= HIGH_PERCENT;
    return [{ name, value, text: `${percent}%${isHigh ? '!' : ''}`, tone: /** @type {Tone} */ (isHigh ? 'warn' : 'plain') }];
  });
}

/**
 * The window of the time bars, in minutes: the shortest that holds the start of
 * every one of `actors`; `middle` is its axis's middle mark, 0 on one too short for it.
 * @param {number} now
 * @param {Actor[]} actors
 * @returns {{ minutes: number, middle: number }}
 */
export function windowOf(now, actors) {
  const oldest = Math.min(now, ...actors.map((a) => a.startedAt));
  const minutes = WINDOWS.find((m) => m * MINUTE_MS >= now - oldest) ?? WINDOWS[WINDOWS.length - 1];
  return { minutes, middle: minutes > WINDOWS[0] ? Math.round(minutes / 2) : 0 };
}

/**
 * Where an actor's time bar ends: now while it runs or waits, else when it ended.
 * @param {Actor} actor
 * @param {number} now
 * @returns {number}
 */
export function endOf(actor, now) {
  return actor.isRunning || actor.status === 'waiting' ? now : actor.since;
}

/** Who keeps a place in a list too long for it, the first first: what runs, who waits, the other agents, idle units. */
function rankOf(actor) {
  if (actor.isRunning) return 0;
  if (actor.status === 'waiting') return 1;
  return actor.isUnit ? 3 : 2;
}

/**
 * The actors a list of `rows` rows shows, each taking `rowsOf` of them: all when
 * they fit, else, one row kept for `more`, the first by rank (among the ended
 * agents the newest) until one does not fit, so that nobody left out ranks above
 * one shown. They keep the order they came in.
 * @param {Actor[]} actors
 * @param {number} rows
 * @param {(actor: Actor) => number} rowsOf
 * @returns {{ shown: Actor[], more: string, isMoreRunning: boolean }} `more`: `… +N more`, with `, M running` when M of those left out run; '' when all are shown
 */
export function fold(actors, rows, rowsOf) {
  const total = actors.reduce((sum, a) => sum + rowsOf(a), 0);
  if (total <= rows) return { shown: actors, more: '', isMoreRunning: false };
  const ranked = [...actors].sort((a, b) => rankOf(a) - rankOf(b) || (rankOf(a) === 2 ? b.since - a.since : 0));
  const kept = new Set();
  let room = rows - 1;
  for (const actor of ranked) {
    room -= rowsOf(actor);
    if (room < 0) break;
    kept.add(actor);
  }
  const hidden = actors.filter((a) => !kept.has(a));
  const running = hidden.filter((a) => a.isRunning).length;
  return { shown: actors.filter((a) => kept.has(a)), more: `… +${hidden.length} more${running ? `, ${running} running` : ''}`, isMoreRunning: running > 0 };
}
