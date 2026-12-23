/**
 * omelette-fleet :: mods/omelette-fleet/hooks/svg.mjs
 * The pane's drawing for the surfaces that draw an `Svg` (the desktop app,
 * VS Code, mobile): the terminal's kitchen as one SVG document — the cook
 * beside its phrase, the orchestrator and the meters; the agents as orders with
 * their time bars; the units as the stove's burners — and its alt text, the
 * terminal's counter. The history stands under it as text (register.tsx). What
 * it says is facts.mjs's; here is only where it stands. With `animate` it moves
 * by CSS, inside `prefers-reduced-motion: no-preference`. Pure, no imports but
 * its neighbours.
 *
 * Every string from the state is cleaned of control characters (`clean`), cut
 * to its place, then XML-escaped; none reaches an attribute or the style, where
 * every value is a number or a constant. No script, no event attribute, no
 * external reference: the only URI is the SVG namespace.
 */
import { cookSvg, fireSvg } from './cook.mjs';
import { endOf, factsOf, figuresOf, fold, windowOf } from './facts.mjs';
import { layout, noteText, plainRows } from './layout.mjs';
import { cells, clean, cut } from './text.mjs';

/** @import { Actor, Facts, Mood, Tone } from './facts.mjs' */
/** @import { FleetState } from './model.mjs' */
/** @typedef {{ fill?: string, opacity?: number, weight?: number }} Look */
/** @typedef {{ room: number, tone?: Tone, look?: Look, size?: number, anchor?: 'middle' | 'end', isUi?: boolean }} TextOptions  `room` in cells; `look` over the tone's own; `isUi` in the interface's typeface */

/** The colours that read on a light and on a dark ground; every other one is `currentColor`. */
const ACCENT = '#d97757';
const OK = '#4c9a5e';
const WARN = '#c58a14';
const BAD = '#d9485a';
/** Drawn as an isolated image, the SVG has no page colour to inherit, so a dark scheme sets its own. */
const DARK = '@media (prefers-color-scheme: dark){svg{color:#e8e6e3}}';
/** @type {Readonly<Record<Tone, Look>>} */
const LOOKS = Object.freeze({
  plain: {},
  strong: { weight: 700 },
  dim: { opacity: 0.6 },
  faint: { opacity: 0.5 },
  live: { fill: ACCENT },
  ok: { fill: OK },
  warn: { fill: WARN, weight: 700 },
  bad: { fill: BAD },
});

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const UI = '-apple-system, BlinkMacSystemFont, system-ui, Segoe UI, sans-serif';
/** px: the type, the widest cell of the MONO faces at that size, the step to a line under another, the small titles, the phrase. */
const FONT_PX = 12;
const CELL_PX = 7.4;
const LINE_PX = 16;
const TITLE_PX = 11;
const PHRASE_PX = 19;

/** px: the drawing's width and margin; where the words beside the cook start, and those of the orchestrator's row. */
const WIDTH = 620;
const MARGIN = 12;
const EDGE = WIDTH - MARGIN;
const WORDS_X = 196;
const MODEL_X = 312;
/** The cells of the phrase, at its own size, and what the orchestrator's model and its activity take at most of their row. */
const PHRASE_CELLS = 38;
const MODEL_CELLS = 24;
const DOING_CELLS = 24;
/** px: a meter's bar, and from its end to the next meter's name. */
const METER_PX = 46;
const METER_STEP = 50;

/** The first baseline under the cook. */
const BODY_Y = 176;
/** The agents drawn at most, a last row for the others included. */
const AGENTS_MAX = 12;
/** An actor's name starts after its mark, px; the name's column, in cells: the longest name or model shown, within these; a time and the gap before it, px. */
const NAME_X = 18;
const NAME_MIN = 13;
const NAME_MAX = 18;
const TIME_PX = 38;
/** px: the time bars and where they start; the orders' times end before them; the shortest bar, a round end each side. */
const BARS_PX = 220;
const BARS_X = EDGE - BARS_PX;
const TIME_END = BARS_X - 16;
const LIVE_BAR = Object.freeze({ height: 10, top: 9 });
const ENDED_BAR = Object.freeze({ height: 6, top: 7 });
const MINUTE_MS = 60_000;
/** px: between the burners. */
const BURNER_GAP = 12;

/** A flame sinks to its foot. */
const FROM_FOOT = 'transform-box:fill-box;transform-origin:50% 100%';
/**
 * The motions by the class that takes them: the period, the timing, the frames.
 * A `-late` one is the same half a period on, so that neighbours take turns.
 */
const MOTIONS = Object.freeze({
  pulse: { ms: 2000, timing: 'ease-in-out', frames: '50%{opacity:.35}' },
  bob: { ms: 1600, timing: 'ease-in-out', frames: '50%{transform:translateY(-4px)}' },
  shake: { ms: 1000, timing: 'ease-in-out', frames: '25%{transform:translateX(-1.2px)}75%{transform:translateX(1.2px)}' },
  glance: { ms: 4000, timing: 'ease-in-out', frames: '0%,45%{transform:none}50%,95%{transform:translateX(4px)}' },
  drip: { ms: 3000, timing: 'ease-in', frames: '0%{opacity:0;transform:translateY(-3px)}30%{opacity:1}100%{opacity:0;transform:translateY(12px)}' },
  flare: { ms: 900, timing: 'ease-in-out', frames: '50%{transform:scaleY(.62)}', style: FROM_FOOT },
  'flare-late': { ms: 900, timing: 'ease-in-out', frames: '0%,100%{transform:scaleY(.62)}50%{transform:none}', style: FROM_FOOT },
  snore: { ms: 3000, timing: 'linear', frames: '0%{opacity:0;transform:translate(0,5px)}40%{opacity:1}100%{opacity:0;transform:translate(6px,-9px)}' },
  'snore-late': { ms: 3000, timing: 'linear', frames: '0%,100%{opacity:.83;transform:translate(3px,-2px)}50%{opacity:0;transform:translate(6px,-9px)}50.01%{opacity:0;transform:translate(0,5px)}90%{opacity:1}' },
});

const XML = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });

/**
 * `text` as XML character data: the five markup characters escaped, and the
 * code points XML cannot carry (a lone surrogate, U+FFFE, U+FFFF) dropped.
 * @param {string} text
 * @returns {string}
 */
function xml(text) {
  return text.replace(/[\uD800-\uDFFF\uFFFE\uFFFF]/gu, '').replace(/[&<>"']/g, (ch) => XML[ch]);
}

/** The cells a string from the state takes once it is drawn. */
const measure = (raw) => cells(clean(raw));
/** The cells that `px` hold. */
const roomOf = (px) => Math.floor(px / CELL_PX);

/**
 * One line of text at (`x`, `y`), cleaned, cut to its room and escaped; nothing
 * when there is nothing to say.
 * @param {number} x
 * @param {number} y
 * @param {string} raw
 * @param {TextOptions} options
 * @returns {string}
 */
function textSvg(x, y, raw, { room, tone = 'plain', look, size, anchor, isUi = false }) {
  const text = xml(cut(clean(raw), room));
  if (!text) return '';
  const { fill, opacity, weight } = { ...LOOKS[tone], ...look };
  const attributes = [
    fill && ` fill="${fill}"`,
    opacity && ` opacity="${opacity}"`,
    weight && ` font-weight="${weight}"`,
    size && ` font-size="${size}"`,
    anchor && ` text-anchor="${anchor}"`,
    isUi && ` font-family="${UI}"`,
  ].filter(Boolean);
  return `<text x="${x}" y="${y}"${attributes.join('')}>${text}</text>`;
}

/** A small title over a part of the drawing, or on its axis. */
const titleSvg = (x, y, text, anchor) => textSvg(x, y, text, { room: 10, tone: 'faint', size: TITLE_PX, anchor, isUi: true });

/** An actor's mark, its middle at (`x`, `y`): the terminal's glyphs, drawn. */
function markSvg(x, y, status) {
  switch (status) {
    case 'running': return `<circle class="pulse" cx="${x}" cy="${y}" r="4" fill="${ACCENT}"/>`;
    case 'refused':
    case 'failed': return `<path d="M${x - 3.5} ${y - 3.5}l7 7m0 -7l-7 7" stroke="${BAD}" stroke-width="2" stroke-linecap="round"/>`;
    case 'waiting': return `<circle cx="${x}" cy="${y}" r="3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.5 2"/>`;
    case 'reported': return `<path d="M${x - 4} ${y}l3 3.5l5.5 -7" fill="none" stroke="${OK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
    default: return `<circle cx="${x}" cy="${y}" r="1.8" opacity="0.5"/>`;
  }
}

/** The cook, and beside it the phrase, the orchestrator with what it does, the meters. */
function headSvg({ mood, phrase, phraseTone, main }, usage) {
  const model = main.model.join(' · ');
  // The activity gives way to the model and the effort, which are short, and are cut for good when they are cut.
  const doingCells = Math.min(DOING_CELLS, roomOf(EDGE - MODEL_X) - Math.min(MODEL_CELLS, measure(model)) - 2);
  return [
    cookSvg(MARGIN, 2, mood),
    textSvg(WORDS_X, 48, phrase, { room: PHRASE_CELLS, tone: phraseTone, look: { weight: 650 }, size: PHRASE_PX, isUi: true }),
    `<circle cx="${WORDS_X + 5}" cy="68" r="4" fill="${ACCENT}"/>`,
    textSvg(WORDS_X + 16, 72, 'orchestrator', { room: 12 }),
    textSvg(MODEL_X, 72, model, { room: MODEL_CELLS, tone: 'dim' }),
    textSvg(EDGE, 72, main.doing, { room: doingCells, tone: main.tone, anchor: 'end' }),
    metersSvg(WORDS_X, 104, usage),
  ].join('');
}

/** The usage figures in a row, each with its bar. */
function metersSvg(x, y, usage) {
  return figuresOf(usage).map(({ name, value, text, tone }) => {
    const barX = x + Math.ceil(name.length * CELL_PX) + 6;
    const filled = Math.round((Math.min(100, Math.max(0, value)) / 100) * METER_PX);
    const bar = (width, look) => `<rect x="${barX}" y="${y - 7}" width="${width}" height="5" rx="2.5" ${look}/>`;
    x = barX + METER_PX + METER_STEP;
    return [
      textSvg(barX - 6, y, name, { room: 3, tone: 'dim', anchor: 'end' }),
      bar(METER_PX, 'opacity="0.16"'),
      value > 0 ? bar(Math.max(3, filled), `fill="${LOOKS[tone].fill ?? 'currentColor'}"`) : '',
      textSvg(barX + METER_PX + 7, y, text, { room: 5, tone }),
    ].join('');
  }).join('');
}

/** The rows an agent takes: its first, and one a note, a running one's first note standing beside its model. */
const linesOf = (agent) => (agent.isRunning ? 1 + Math.max(1, agent.notes.length) : 1 + agent.notes.length);

/**
 * The agents, their title's baseline at `top`: a mark and a name, what each
 * does, its time, its time bar; under a running one its model; its notes. `end`
 * is the first baseline under them.
 * @param {Facts} facts
 * @param {number} top
 * @returns {{ svg: string, end: number }}
 */
function ordersSvg({ agents, now }, top) {
  if (agents.length === 0) return { svg: '', end: top };
  const list = fold(agents, AGENTS_MAX, () => 1);
  const longest = Math.max(...list.shown.map((a) => Math.max(measure(a.name), a.isRunning ? measure(a.model.join(' · ')) : 0)));
  const nameCells = Math.min(NAME_MAX, Math.max(NAME_MIN, longest));
  const nameX = MARGIN + NAME_X;
  const doingX = nameX + Math.ceil(nameCells * CELL_PX) + 12;
  const doingRoom = roomOf(TIME_END - TIME_PX - doingX);
  const bars = barsOf(now, list.shown);

  const rows = [];
  let y = top + LINE_PX + 6;
  for (const agent of list.shown) {
    const model = agent.model.join(' · ');
    const tone = agent.isRunning ? 'plain' : 'dim';
    rows.push(
      markSvg(MARGIN + 6, y - 4, agent.status),
      textSvg(nameX, y, agent.name, { room: nameCells, tone: agent.isRunning ? 'strong' : 'plain' }),
      textSvg(doingX, y, agent.doing, { room: doingRoom, tone: agent.tone }),
      textSvg(TIME_END, y, agent.time, { room: roomOf(TIME_PX), tone, anchor: 'end' }),
      bars.barSvg(y, agent),
    );
    if (agent.isRunning) {
      rows.push(textSvg(nameX, y + LINE_PX, model, { room: nameCells, tone: 'dim' }));
    } else if (model) {
      // One of the pane's own words stands before it: `reported · opus · high`.
      const saidCells = agent.doing.length + 1;
      rows.push(textSvg(doingX + Math.round(saidCells * CELL_PX), y, `· ${model}`, { room: doingRoom - saidCells, tone: 'dim' }));
    }
    const noteRoom = roomOf(EDGE - doingX);
    agent.notes.forEach((note, i) => rows.push(textSvg(doingX, y + (i + 1) * LINE_PX, noteText(note.text, noteRoom), { room: noteRoom, tone: note.tone })));
    y += linesOf(agent) * LINE_PX + 6;
  }
  const svg = [titleSvg(MARGIN, top, 'orders'), bars.axisSvg(top, y - LINE_PX), ...rows];
  if (list.more) {
    svg.push(textSvg(nameX, y, list.more, { room: roomOf(EDGE - nameX), tone: list.isMoreRunning ? 'plain' : 'dim' }));
    y += LINE_PX + 6;
  }
  return { svg: svg.join(''), end: y + 6 };
}

/** An actor's time bar by its status: its mark's colour, pale once there is nothing to look at. */
const BAR_LOOKS = Object.freeze({
  running: `fill="${ACCENT}"`,
  refused: `fill="${BAD}"`,
  failed: `fill="${BAD}"`,
  reported: `fill="${OK}" opacity="0.55"`,
  waiting: 'fill="currentColor" opacity="0.3"',
  stopped: 'fill="currentColor" opacity="0.55"',
});

/**
 * The time bars of `agents`: their axis, its marks at baseline `y` and its lines
 * down to `bottom`, and an agent's own bar in the row at `y`, from its start to
 * now or to its end, in the window that holds them all (`windowOf`).
 */
function barsOf(now, agents) {
  const { minutes, middle } = windowOf(now, agents);
  const xOf = (at) => BARS_X + Math.round(Math.max(0, Math.min(1, 1 - (now - at) / (minutes * MINUTE_MS))) * BARS_PX);
  return {
    axisSvg(y, bottom) {
      const middleX = xOf(now - middle * MINUTE_MS);
      const line = (x, opacity) => `<path d="M${x} ${y + 8}V${bottom}" stroke="currentColor" stroke-opacity="${opacity}"/>`;
      return [
        line(BARS_X, 0.12), titleSvg(BARS_X, y, `-${minutes}m`),
        ...(middle > 0 ? [line(middleX, 0.12), titleSvg(middleX, y, `-${middle}m`, 'middle')] : []),
        line(EDGE, 0.4), titleSvg(EDGE, y, 'now', 'end'),
      ].join('');
    },
    barSvg(y, agent) {
      const { height, top } = agent.isRunning ? LIVE_BAR : ENDED_BAR;
      const end = xOf(endOf(agent, now));
      // One too short to see grows backwards, and forwards at the axis's start.
      const x = Math.max(BARS_X, Math.min(xOf(agent.startedAt), end - height));
      const width = Math.max(height, end - x);
      const bar = `<rect x="${x}" y="${y - top}" width="${width}" height="${height}" rx="${height / 2}" ${BAR_LOOKS[agent.status]}/>`;
      return agent.isRunning ? `${bar}<circle class="pulse" cx="${x + width - 5}" cy="${y - 4}" r="2.6" fill="#fff"/>` : bar;
    },
  };
}

/**
 * The units as burners across the width, from `top`: a running one's fire, a
 * line, its name and time, its tool, who called it or its model. `end` is under them.
 * @param {Actor[]} units
 * @param {number} top
 * @returns {{ svg: string, end: number }}
 */
function stoveSvg(units, top) {
  const width = Math.floor((WIDTH - 2 * MARGIN - BURNER_GAP * (units.length - 1)) / units.length);
  const room = roomOf(width - NAME_X);
  const lineY = top + 22;
  const nameY = lineY + 22;
  const svg = units.map((unit, i) => {
    const x = MARGIN + i * (width + BURNER_GAP);
    const count = unit.count ? ` ${unit.count}` : '';
    // The count of open calls is never what a cut takes.
    const doing = `${cut(clean(unit.doing), room - measure(count))}${count}`;
    const under = unit.notes[0] ?? { text: unit.model.join(' · '), tone: /** @type {Tone} */ ('dim') };
    return [
      unit.isRunning ? fireSvg(x, lineY - 1, width) : '',
      `<rect x="${x}" y="${lineY}" width="${width}" ${unit.isRunning ? `height="4" rx="2" fill="${ACCENT}"` : 'height="2" rx="1" opacity="0.25"'}/>`,
      markSvg(x + 6, nameY - 4, unit.status),
      textSvg(x + NAME_X, nameY, unit.name, { room: room - roomOf(TIME_PX), tone: unit.isRunning ? 'strong' : 'dim' }),
      textSvg(x + width, nameY, unit.time, { room: roomOf(TIME_PX), anchor: 'end' }),
      textSvg(x + NAME_X, nameY + LINE_PX, doing, { room, tone: unit.tone }),
      textSvg(x + NAME_X, nameY + 2 * LINE_PX, under.text, { room, tone: under.tone }),
    ].join('');
  });
  const lines = units.some((u) => u.isRunning) ? 2 : 1;
  return { svg: svg.join(''), end: nameY + lines * LINE_PX + MARGIN };
}

/**
 * The style of the motions that `body` has a class for. A host that gets a new
 * source starts its animations anew, and while the pane counts seconds it gets
 * one every second: so each is told, by its delay, to be where `now` finds it in
 * its period. Not for a cook at rest or asleep over units that count no seconds
 * (`idle 0:31`): that drawing stays the same from one tick to the next.
 * @param {string} body
 * @param {number} now
 * @param {Mood} mood
 * @returns {string}
 */
function motionCss(body, now, mood) {
  const isStill = (mood === 'resting' || mood === 'asleep') && !/\d:\d\d/.test(body);
  const rules = Object.entries(MOTIONS).filter(([name]) => body.includes(`class="${name}"`)).map(([name, { ms, timing, frames, style }]) => {
    const delay = isStill ? '' : ` -${((Math.floor(now) % ms) + ms) % ms}ms`;
    return `.${name}{animation:${name} ${ms}ms ${timing}${delay} infinite${style ? `;${style}` : ''}}@keyframes ${name}{${frames}}`;
  });
  return rules.length > 0 ? `@media (prefers-reduced-motion: no-preference){${rules.join('')}}` : '';
}

/**
 * The fleet as one SVG document, at most twelve rows of agents, without its
 * history. `alt` is the terminal's counter at 100 columns and 40 rows, without
 * the history too. `animate` adds the motion and changes nothing else. `width`
 * and `height` are the document's size in CSS pixels.
 * @param {FleetState} state
 * @param {{ animate?: boolean }} [options]
 * @returns {{ source: string, alt: string, width: number, height: number }}
 */
export function svgOf(state, { animate = false } = {}) {
  const facts = factsOf(state);
  const orders = ordersSvg(facts, BODY_Y);
  const stove = stoveSvg(facts.units, orders.end);
  const body = `${headSvg(facts, state.usage ?? {})}${orders.svg}${stove.svg}`;
  const height = stove.end;
  const source = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" font-family="${MONO}" font-size="${FONT_PX}" fill="currentColor">`,
    `<style>${DARK}${animate ? motionCss(body, facts.now, facts.mood) : ''}</style>`,
    body,
    '</svg>',
  ].join('');
  const alt = plainRows(layout(state, { columns: 100, rows: 40, isCompact: true, hasHistory: false })).join('\n');
  return { source, alt, width: WIDTH, height };
}
