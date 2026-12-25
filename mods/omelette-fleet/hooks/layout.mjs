/**
 * omelette-fleet :: mods/omelette-fleet/hooks/layout.mjs
 * The pane's terminal drawing: the fleet model as rows of toned segments, in
 * one of two forms. The kitchen, from 71 cells and with rows enough: the cook
 * (cook.mjs) beside its phrase, the orchestrator and the meters, the agents as
 * orders (with time bars on a wide pane), the units as the stove's burners, the
 * history. The counter, on any other pane: the cook's face in one line and every
 * actor in one list. What either says is facts.mjs's; here is only where it
 * stands. Also the status-line text for a closed pane, and the history rows the
 * desktop shows under its drawing (svg.mjs, register.tsx).
 * Pure, no imports but its neighbours; every string is cleaned of the characters
 * a terminal acts on before it is measured (`clean`), and every width is
 * measured in terminal cells (`cells`, `cut`), never in string length.
 */
import { COOK_ROWS, FACES, FRAMES, drawCook, drawFire } from './cook.mjs';
import { endOf, factsOf, figuresOf, fold, isBusy, labelOf, nameOf, windowOf } from './facts.mjs';
import { cells, clean, clock, cut, shortRole } from './text.mjs';

/** @import { Actor, Facts, HistoryFact, Tone } from './facts.mjs' */
/** @import { FleetState, FleetUsage } from './model.mjs' */
/** @typedef {{ text: string, tone: Tone, fg?: string, bg?: string }} Segment  `fg` and `bg` (hex) on the cook's pixels and the fire's alone, which have no tone of their own */
/** @typedef {{ columns: number, rows: number, isAscii?: boolean, tzOffsetAt?: (at: number) => number, animate?: boolean, isCompact?: boolean, hasHistory?: boolean }} LayoutOptions */
/** @typedef {[text: string, tone?: Tone]} Part  a piece of a row, drawn after the one before it */
/** @typedef {{ canvas: Canvas, facts: Facts, usage: FleetUsage, sym: typeof SYMBOLS.unicode, frame: number, tzOffsetAt: (at: number) => number }} Pen  what every part of the drawing needs */

/** The narrowest pane the kitchen is drawn on: four burners of 17 cells and the gaps between them. */
const KITCHEN_MIN = 71;
/** The narrowest pane with time bars, and the share of it they take. */
const BARS_MIN = 92;
const BARS_SHARE = 0.36;
/** The narrowest pane whose actors stand in columns; below it each has its rows to itself. */
const COLUMNS_MIN = 60;
/** The picture and the blank row under it, and where the words beside it start. */
const PICTURE_ROWS = COOK_ROWS + 1;
const WORDS_X = 24;
/** The history rows the kitchen keeps free, when there are as many links. */
const HISTORY_RESERVE = 3;
/** The name's column, in cells: the longest name shown, within these. */
const NAME_MIN = 13;
const NAME_MAX = 24;
/** An actor's name starts after its glyph; a time (`9:59`, `12m`) and the gap before it. */
const NAME_X = 2;
const TIME_CELLS = 6;
/** Under COLUMNS_MIN, where what an actor does starts, on the row under its name. */
const INDENT = 4;
/** The narrowest burner that still names `security_review` whole. */
const BURNER_MIN = 17;
const MINUTE_MS = 60_000;
/** The status line's width. */
const STATUS_CELLS = 60;
/** A unit call by another session, as the model writes `callerId`. */
const OTHER = 'other';
/** A running actor's glyph when motion is on: one frame per 250 ms of the model's clock. */
const SPINNER = Object.freeze({ unicode: [...'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'], ascii: [...'|/-\\'] });
const SPIN_MS = 250;
/** The cook's frame while nothing runs: the pane is drawn once a second then. */
const IDLE_MS = 1000;

const SYMBOLS = Object.freeze({
  unicode: { orchestrator: '●', running: '▶', waiting: '◌', idle: '·', done: '✓', bad: '✗', sep: ' · ', to: '→', more: '…' },
  ascii: { orchestrator: '*', running: '>', waiting: 'o', idle: '.', done: 'v', bad: 'x', sep: ' - ', to: '->', more: '~' },
});

/** The drawing's own characters in the ASCII form: what is alive keeps a heavier line than what is not. */
const TO_ASCII = Object.freeze({ '→': '->', '←': '<-', '×': 'x', '…': '~', '·': '-', '—': '-', '─': '-', '┄': '-', '━': '=', '├': '+', '┤': '+', '•': 'o' });

/**
 * The pane as rows of segments, never more than `rows` of them and none wider
 * than `columns` cells: the kitchen where it fits, else, or with `isCompact`,
 * the counter; without its history when `hasHistory` is false, for a surface
 * that shows it elsewhere. `tzOffsetAt(at)` is
 * `Date.prototype.getTimezoneOffset` at that instant, so each history time is
 * shown in the zone it fell in. With `animate`, the spinner, the cook and the
 * fire show their frame for `state.now`, so the drawing stays a function of the
 * state; without it a static ▶ and their first.
 * @param {FleetState} state
 * @param {LayoutOptions} options
 * @returns {Segment[][]}
 */
export function layout(state, { columns, rows, isAscii = false, tzOffsetAt = () => 0, animate = false, isCompact = false, hasHistory = true }) {
  const width = Math.floor(columns);
  const height = Math.floor(rows);
  if (!(width > 0) || !(height > 0)) return [];
  const base = isAscii ? SYMBOLS.ascii : SYMBOLS.unicode;
  /** @type {Pen} */
  const pen = {
    canvas: canvasOf(width, isAscii),
    facts: factsOf(state),
    usage: state.usage ?? {},
    sym: animate ? { ...base, running: spinnerOf(state.now, isAscii) } : base,
    frame: animate ? frameAt(state.now, isBusy(state) ? SPIN_MS : IDLE_MS, FRAMES) : 0,
    tzOffsetAt,
  };
  const ordersRoom = isCompact || width < KITCHEN_MIN ? -1 : ordersRoomOf(pen.facts, height);
  const y = ordersRoom < 0 ? drawCounter(pen, height) : drawKitchen(pen, ordersRoom);
  if (hasHistory) drawHistory(pen, y, height - y);
  return pen.canvas.rows().slice(0, height);
}

/**
 * The history, newest first, at most `count` links, one row each cut to
 * `columns`: `HH:MM:SS <from role> → <to role> · <label>`, each time in the
 * zone `tzOffsetAt` gives for it: what the other surfaces draw under the Svg.
 * @param {FleetState} state
 * @param {{ columns: number, count: number, isAscii?: boolean, tzOffsetAt?: (at: number) => number }} options
 * @returns {Segment[][]}
 */
export function historyRows(state, { columns, count, isAscii = false, tzOffsetAt = () => 0 }) {
  const sym = isAscii ? SYMBOLS.ascii : SYMBOLS.unicode;
  const history = Array.isArray(state.history) ? state.history : [];
  const max = Math.floor(count);
  if (!(max > 0)) return [];
  return history.slice(-max).reverse().map((link) => textRow(fitted(
    `${clock(link.at, tzOffsetAt(link.at))} ${link.fromRole ? shortRole(link.fromRole) : nameOf(state, link.from)} ${sym.to} ${link.toRole ? shortRole(link.toRole) : nameOf(state, link.to)}${sym.sep}${labelOf(link)}`,
    Math.floor(columns),
    sym,
  )));
}

/**
 * A note for `width` cells: whole when it fits; a touched record's line
 * that does not is its file name and count, its directory and label dropped
 * (the file is always under .omelette/reports/); the caller cuts what still
 * does not fit.
 * @param {string} line
 * @param {number} width
 * @returns {string}
 */
export function noteText(line, width) {
  return cells(clean(line)) <= width ? line : line.replace(/^touched: (?:[^ ]*\/)?/, '');
}

/**
 * Each row's segments joined, its right end trimmed (for tests, and for the
 * SVG's alt text).
 * @param {Segment[][]} rows
 * @returns {string[]}
 */
export function plainRows(rows) {
  return rows.map((row) => row.map((segment) => segment.text).join('').trimEnd());
}

/**
 * What the status line shows while the pane is closed: `fleet: ` and the
 * running agents' roles and running units, cut to 60 cells; undefined when
 * nothing runs. Another session's unit is left out: with the pane closed
 * nothing reads the feed, so nothing would take it off.
 * @param {FleetState} state
 * @returns {string | undefined}
 */
export function statusLine(state) {
  const running = byOrder(state.nodes).filter((n) => n.status === 'running');
  const parts = [
    ...running.filter((n) => n.kind === 'agent').map((n) => shortRole(n.role)),
    ...running.filter((n) => n.kind === 'unit' && n.callerId !== OTHER).map((n) => n.role),
  ];
  return parts.length ? cut(clean(`fleet: ${parts.join(', ')}`), STATUS_CELLS) : undefined;
}

// ---------------------------------------------------------------------------
// Words

/**
 * `text` cleaned (roles, models and file names come from outside), then cut to
 * `width` cells; in the ASCII form the cut's ellipsis is '~'. The desktop's
 * history rows pass here; what the two forms draw passes the canvas.
 */
function fitted(raw, width, sym) {
  const text = clean(raw);
  const out = cut(text, width);
  return out !== text && sym.more !== '…' && out.endsWith('…') ? `${out.slice(0, -1)}${sym.more}` : out;
}

/** One row of one plain segment; an empty text is an empty row. */
const textRow = (text) => (text ? [{ text, tone: /** @type {Tone} */ ('plain') }] : []);

/** The spinner's frame for the model's time `now`: the next frame every 250 ms. */
function spinnerOf(now, isAscii) {
  const frames = isAscii ? SPINNER.ascii : SPINNER.unicode;
  return frames[frameAt(now, SPIN_MS, frames.length)];
}

/** Which of `count` frames `now` falls in, each `period` ms long. */
function frameAt(now, period, count) {
  const step = Number.isFinite(now) ? Math.floor(now / period) : 0;
  return ((step % count) + count) % count;
}

const byOrder = (nodes) => [...nodes].sort((a, b) => a.order - b.order);

// ---------------------------------------------------------------------------
// The canvas

/**
 * A grid of cells `width` wide that grows downwards. `put` draws `text` at
 * (`y`, `x`) in at most `room` cells and answers the column after it; `right`
 * ends it at column `edge` (exclusive), or draws nothing when it does not fit;
 * `parts` draws pieces one after another, cut as one text; `pixels` puts two
 * pixels in one cell, an undefined one being the pane's ground; `measure` is the
 * cells a text takes.
 * @typedef {{ width: number, isAscii: boolean,
 *   put: (y: number, x: number, text: string, tone?: Tone, room?: number) => number,
 *   right: (y: number, edge: number, text: string, tone?: Tone) => void,
 *   parts: (y: number, x: number, parts: Part[], room?: number) => number,
 *   pixels: (y: number, x: number, top: string | undefined, bottom: string | undefined) => void,
 *   measure: (text: string) => number, rows: () => Segment[][] }} Canvas
 */

/** Variation selector 16: after a one-cell code point, the pair is an emoji two cells wide (`cells` counts it so). */
const VS16 = '\ufe0f';

/** @returns {Canvas} */
function canvasOf(width, isAscii) {
  /** @type {{ ch: string, tone: Tone, fg?: string, bg?: string }[][]} a wide character's second cell is '' */
  const grid = [];
  const rowAt = (y) => {
    while (grid.length <= y) grid.push(Array.from({ length: width }, () => ({ ch: ' ', tone: /** @type {Tone} */ ('plain') })));
    return grid[y];
  };
  // Every string of the drawing passes here: roles, models, tools and file names come from outside.
  const lettersOf = (raw) => (isAscii ? asciiOf(clean(raw)) : clean(raw));
  const measure = (text) => cells(lettersOf(text));

  // In the ASCII form the only `…` left is the cut's own.
  const cutTo = (letters, room) => (isAscii ? cut(letters, room).replace('…', '~') : cut(letters, room));

  /** Writes `text`, already cleaned and cut to the row, by cells: a wide character takes two, and so does a one-cell one with the VS16 after it. */
  const write = (y, x, text, tone = /** @type {Tone} */ ('plain')) => {
    const row = rowAt(y);
    const points = [...text];
    let col = x;
    for (let i = 0; i < points.length; i++) {
      let ch = points[i];
      let w = cells(ch);
      if (w === 0) {
        // A combining mark joins the cell before it.
        if (col > x) row[col - 1].ch += ch;
        continue;
      }
      if (w === 1 && points[i + 1] === VS16) {
        ch += VS16;
        w = 2;
        i += 1;
      }
      row[col] = { ch, tone };
      if (w === 2) row[col + 1] = { ch: '', tone };
      col += w;
    }
    return col;
  };
  const put = (y, x, text, tone, room = width - x) => write(y, x, cutTo(lettersOf(text), Math.min(room, width - x)), tone);

  return {
    width,
    isAscii,
    put,
    measure,
    right(y, edge, text, tone) {
      const x = edge - measure(text);
      if (x >= 0) put(y, x, text, tone);
    },
    parts(y, x, parts, room = width - x) {
      const pieces = parts.map(([text, tone]) => ({ letters: lettersOf(text), tone }));
      let left = cutTo(pieces.map((piece) => piece.letters).join(''), Math.min(room, width - x));
      return pieces.reduce((col, { letters, tone }) => {
        const own = left.slice(0, letters.length);
        left = left.slice(own.length);
        return write(y, col, own, tone);
      }, x);
    },
    pixels(y, x, top, bottom) {
      if (!top && !bottom) return;
      const colours = top && bottom ? { fg: top, bg: bottom } : { fg: top ?? bottom };
      rowAt(y)[x] = { ch: top ? '▀' : '▄', tone: 'plain', ...colours };
    },
    rows: () => grid.map(segmentsOf),
  };
}

/** `text` in printable ASCII: the drawing's own characters as TO_ASCII has them, a `?` for each cell of any other. */
function asciiOf(text) {
  return text.replace(/[^\x20-\x7e]/gu, (ch) => TO_ASCII[ch] ?? '?'.repeat(cells(ch)));
}

/** A grid row as segments: trailing blanks dropped, runs of one look joined. */
function segmentsOf(row) {
  let end = row.length;
  while (end > 0 && row[end - 1].ch === ' ') end -= 1;
  /** @type {Segment[]} */
  const out = [];
  for (const { ch, ...look } of row.slice(0, end)) {
    const last = out[out.length - 1];
    if (last && last.tone === look.tone && last.fg === look.fg && last.bg === look.bg) last.text += ch;
    else out.push({ text: ch, ...look });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The two forms. Each part draws from row `y` down and answers the first free row.

/**
 * The rows the kitchen's orders may take, their title and the blank row under
 * them included, once the picture, the stove and the history's reserve have
 * theirs; -1 when `height` does not hold the kitchen: every running and waiting
 * agent is shown there, and a row says how many others are not.
 */
function ordersRoomOf(facts, height) {
  const reserve = facts.history.length > 0 ? Math.min(HISTORY_RESERVE, facts.history.length) + 2 : 0;
  const room = height - PICTURE_ROWS - stoveRowsOf(facts) - reserve;
  const rowsIn = (agents) => agents.reduce((sum, a) => sum + columnRowsOf(a), 0);
  const alive = facts.agents.filter((a) => a.isRunning || a.status === 'waiting');
  const needed = facts.agents.length > 0 ? 2 + Math.min(rowsIn(facts.agents), rowsIn(alive) + 1) : 0;
  return room >= needed ? room : -1;
}

/** The kitchen: the picture and the words beside it, the orders, the stove. */
function drawKitchen(pen, ordersRoom) {
  const { canvas, facts } = pen;
  drawCook(canvas, 0, 1, facts.mood, pen.frame);
  canvas.put(2, WORDS_X, facts.phrase, facts.phraseTone);
  drawOrchestrator(pen, 3, WORDS_X);
  drawMeters(pen, 5, WORDS_X);
  let y = PICTURE_ROWS;
  if (facts.agents.length > 0) y = drawOrders(pen, y, ordersRoom - 2) + 1;
  return drawStove(pen, y);
}

/** The counter: the meters, the cook's face and its phrase, the orchestrator, agents and units in one list. */
function drawCounter(pen, height) {
  const { canvas, facts } = pen;
  drawMeters(pen, 0, 0);
  canvas.parts(2, 0, [[FACES[facts.mood], facts.phraseTone], ['  '], [facts.phrase, facts.phraseTone]]);
  drawOrchestrator(pen, 3, 0);
  const isInColumns = canvas.width >= COLUMNS_MIN;
  const list = fold([...facts.agents, ...facts.units], height - 5, isInColumns ? columnRowsOf : stackRowsOf);
  return isInColumns ? drawColumns(pen, 5, list, canvas.width) : drawStacks(pen, 5, list);
}

/** `● orchestrator  fable-5-2 · xhigh · code_review`. */
function drawOrchestrator({ canvas, facts, sym }, y, x) {
  const { model, doing, tone } = facts.main;
  canvas.parts(y, x, [[sym.orchestrator, 'live'], [' orchestrator  '], [model.join(sym.sep), 'dim'], [model.length > 0 && doing ? sym.sep : '', 'dim'], [doing, tone]]);
}

/**
 * The usage figures in one row from (`y`, `x`): each with a bar of ten cells,
 * else of five, else none, whichever is the first to fit what is left of the row.
 */
function drawMeters({ canvas, usage, sym }, y, x) {
  const figures = figuresOf(usage);
  const withBars = (size, gap) => figures.flatMap(({ name, value, text, tone }, i) => {
    const filled = Math.min(size, Math.max(value > 0 ? 1 : 0, Math.round((value / 100) * size)));
    return /** @type {Part[]} */ ([[i > 0 ? ' '.repeat(gap) : ''], [`${name} `, 'dim'], ['━'.repeat(filled), tone], ['─'.repeat(size - filled), 'faint'], [` ${text}`, tone]]);
  });
  const bare = figures.flatMap(({ name, text, tone }, i) => /** @type {Part[]} */ ([[i > 0 ? sym.sep : ''], [`${name} ${text}`, tone]]));
  const fits = (parts) => parts.reduce((sum, [text]) => sum + canvas.measure(text), 0) <= canvas.width - x;
  canvas.parts(y, x, [withBars(10, 3), withBars(5, 2)].find(fits) ?? bare);
}

/** A section's title and the rule after it. */
function drawTitle({ canvas }, y, title) {
  const x = canvas.put(y, 0, `${title} `, 'dim');
  canvas.put(y, x, '─'.repeat(canvas.width - x), 'faint');
}

/** The agents, in at most `room` rows under their title; from BARS_MIN cells with their time bars. */
function drawOrders(pen, y, room) {
  const { canvas, facts } = pen;
  const list = fold(facts.agents, room, columnRowsOf);
  drawTitle(pen, y, 'orders');
  if (canvas.width < BARS_MIN) return drawColumns(pen, y + 1, list, canvas.width);
  const width = Math.floor(canvas.width * BARS_SHARE);
  const bars = barsOf(pen, canvas.width - width, width, list.shown);
  bars.axis(y);
  return drawColumns(pen, y + 1, list, canvas.width - width - 2, bars.bar);
}

// ---------------------------------------------------------------------------
// The actors' rows

/** An actor's glyph and its tone. @returns {Part} */
function glyphOf(actor, sym) {
  switch (actor.status) {
    case 'running': return [sym.running, 'live'];
    case 'refused':
    case 'failed': return [sym.bad, 'bad'];
    case 'waiting': return [sym.waiting];
    case 'reported': return [sym.done, 'ok'];
    default: return [sym.idle, 'dim'];
  }
}

/** @returns {Tone} */
const nameToneOf = (actor) => (actor.isRunning ? 'strong' : actor.status === 'idle' ? 'dim' : 'plain');

/** Draws what an actor does in `room` cells, `after` following it; the count of a unit's open calls is never what a cut takes. */
function drawDoing(canvas, y, x, actor, room, after = '') {
  const count = actor.count ? ` ${actor.count}` : '';
  const end = canvas.put(y, x, actor.doing, actor.tone, room - canvas.measure(count));
  canvas.parts(y, end, [[count, actor.tone], [after, 'dim']], room - (end - x));
}

/** An actor's rows in columns: two while it runs, its first note on the second; one otherwise; one for each further note. */
const columnRowsOf = (actor) => (actor.isRunning ? 1 + Math.max(1, actor.notes.length) : 1 + actor.notes.length);

/** The row that says who was left out, when somebody was. */
function drawMore(canvas, y, { more, isMoreRunning }) {
  if (!more) return y;
  canvas.put(y, 0, more, isMoreRunning ? 'plain' : 'dim');
  return y + 1;
}

/**
 * Actors in columns, their times ending at `timeEnd`: glyph and name, what each
 * does, its time; under a running one its model, beside it the first note.
 * `bar` draws an actor's time bar on its first row.
 */
function drawColumns({ canvas, sym }, y, list, timeEnd, bar) {
  const longest = Math.max(0, ...list.shown.map((a) => Math.max(canvas.measure(a.name), a.isRunning ? canvas.measure(a.model.join(sym.sep)) : 0)));
  const nameCells = Math.min(NAME_MAX, Math.max(NAME_MIN, longest));
  const x = NAME_X + nameCells + 2;
  for (const actor of list.shown) {
    const model = actor.model.join(sym.sep);
    canvas.put(y, 0, ...glyphOf(actor, sym));
    canvas.put(y, NAME_X, actor.name, nameToneOf(actor), nameCells);
    drawDoing(canvas, y, x, actor, timeEnd - TIME_CELLS - x, actor.isRunning || !model ? '' : `${sym.sep}${model}`);
    canvas.right(y, timeEnd, actor.time, actor.isRunning ? 'plain' : 'dim');
    bar?.(y, actor);
    if (actor.isRunning) canvas.put(y + 1, NAME_X, model, 'dim', nameCells);
    actor.notes.forEach((note, i) => canvas.put(y + 1 + i, x, noteText(note.text, canvas.width - x), note.tone));
    y += columnRowsOf(actor);
  }
  return drawMore(canvas, y, list);
}

/** An actor's rows on a narrow pane: what it does under its name while it runs, and a row for each note. */
const stackRowsOf = (actor) => (actor.isRunning ? 2 : 1) + actor.notes.length;

/** Actors on a narrow pane: glyph, name, model and time in one row; under a running one what it does, whole or as much as fits. */
function drawStacks({ canvas, sym }, y, list) {
  for (const actor of list.shown) {
    // One that does not run says so beside its time; an idle unit, whose words hold the time, after its name.
    const said = actor.isRunning || !actor.time ? actor.time : `${actor.doing} ${actor.time}`;
    const detail = actor.time ? actor.model.join(sym.sep) : actor.doing;
    // The name comes first: on the narrowest panes the word goes (the glyph says it), then the time.
    const besideName = canvas.width - NAME_X - Math.min(NAME_MAX, canvas.measure(actor.name)) - 1;
    const time = [said, actor.time].find((text) => canvas.measure(text) <= besideName) ?? '';
    const room = canvas.width - (time ? canvas.measure(time) + 1 : 0);
    canvas.parts(y, 0, [glyphOf(actor, sym), [' '], [actor.name, nameToneOf(actor)], ['  '], [detail, 'dim']], room);
    canvas.right(y, canvas.width, time, actor.isRunning ? 'plain' : actor.tone);
    if (actor.isRunning) drawDoing(canvas, y + 1, INDENT, actor, canvas.width - INDENT);
    actor.notes.forEach((note, i) => canvas.put(y + stackRowsOf(actor) - actor.notes.length + i, INDENT, noteText(note.text, canvas.width - INDENT), note.tone));
    y += stackRowsOf(actor);
  }
  return drawMore(canvas, y, list);
}

/**
 * The time bars, `width` cells from column `x`: their axis, for the section's
 * rule, and an actor's own bar, from its start to now or to its end, in the
 * window that holds every one of `actors` (`windowOf`).
 */
function barsOf({ canvas, facts, sym }, x, width, actors) {
  const { now } = facts;
  const { minutes, middle } = windowOf(now, actors);
  const columnOf = (at) => x + Math.max(0, Math.min(width - 1, Math.round((1 - (now - at) / (minutes * MINUTE_MS)) * (width - 1))));
  return {
    axis(y) {
      canvas.put(y, x - 1, ' '.repeat(width + 1));
      canvas.put(y, x, `-${minutes}m`, 'dim');
      if (middle > 0) canvas.put(y, columnOf(now - middle * MINUTE_MS) - 1, `-${middle}m`, 'dim');
      canvas.right(y, x + width, 'now', 'dim');
    },
    bar(y, actor) {
      const from = columnOf(actor.startedAt);
      const span = columnOf(endOf(actor, now)) - from + 1;
      if (actor.status === 'waiting') canvas.put(y, from, '┄'.repeat(span));
      else if (actor.status === 'refused') canvas.put(y, from, `${'━'.repeat(span - 1)}${sym.bad}`, 'bad');
      else if (actor.isRunning) canvas.put(y, from, '━'.repeat(span), 'live');
      else canvas.put(y, from, span > 1 ? `├${'─'.repeat(span - 2)}┤` : '•', actor.status === 'failed' ? 'bad' : 'plain');
    },
  };
}

// ---------------------------------------------------------------------------
// The stove and the history

/** The stove's rows: its title, a line, a name and a word; while a unit runs, its fire and who called it too. */
const stoveRowsOf = (facts) => (facts.units.some((u) => u.isRunning) ? 6 : 4);

/** The units as burners across the width: under a running one's fire a heavy line, its name and time, its tool, who called it or its model. */
function drawStove(pen, y) {
  const { canvas, facts, sym } = pen;
  const { units } = facts;
  drawTitle(pen, y, 'stove');
  const cellsWith = (gap) => Math.floor((canvas.width - gap * (units.length - 1)) / units.length);
  const gap = cellsWith(2) < BURNER_MIN ? 1 : 2;
  const width = cellsWith(gap);
  // The burners stand on one line, lit or not.
  const top = y + (units.some((u) => u.isRunning) ? 2 : 1);
  units.forEach((unit, i) => {
    const x = i * (width + gap);
    const room = width - NAME_X;
    if (unit.isRunning) drawFire(canvas, top - 1, x, width, pen.frame);
    canvas.put(top, x, (unit.isRunning ? '━' : '─').repeat(width), unit.isRunning ? 'live' : 'faint');
    canvas.parts(top + 1, x, [glyphOf(unit, sym), [' '], [unit.name, nameToneOf(unit)]], width - (unit.time ? TIME_CELLS : 0));
    canvas.right(top + 1, x + width, unit.time);
    drawDoing(canvas, top + 2, x + NAME_X, unit, room);
    if (unit.notes.length > 0) canvas.put(top + 3, x + NAME_X, unit.notes[0].text, unit.notes[0].tone, room);
    else canvas.put(top + 3, x + NAME_X, unit.model.join(sym.sep), 'dim', room);
  });
  return y + stoveRowsOf(facts);
}

/** The history in the `room` rows from `y`, newest first: a blank row, the title, then when, who, and what, a report under the mark its agent's row has, with how long its run took. */
function drawHistory(pen, y, room) {
  const { canvas, facts, sym, tzOffsetAt } = pen;
  const shown = facts.history.slice(0, Math.max(0, room - 2));
  if (shown.length === 0) return;
  drawTitle(pen, y + 1, 'history');
  const whoX = 10;
  const gap = canvas.width < COLUMNS_MIN ? 1 : 2;
  // The label keeps 16 cells where the pane has them.
  const whoCells = Math.min(Math.max(canvas.width < COLUMNS_MIN ? 0 : 14, ...shown.map((h) => canvas.measure(h.who))), Math.max(14, canvas.width - whoX - gap - 16));
  shown.forEach((link, i) => {
    const row = y + 2 + i;
    canvas.put(row, 0, clock(link.at, tzOffsetAt(link.at)), 'dim');
    canvas.put(row, whoX, link.who, 'plain', whoCells);
    const [mark, tone] = glyphOf(link, sym);
    const what = link.isReport ? /** @type {Part[]} */ ([[`${mark} `, tone], [link.ran ? `${link.label} in ${link.ran}` : link.label, 'dim']]) : /** @type {Part[]} */ ([[link.label, 'dim']]);
    canvas.parts(row, whoX + whoCells + gap, what);
  });
}
