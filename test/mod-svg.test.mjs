/**
 * omelette-fleet :: test/mod-svg.test.mjs
 * The fleet pane's desktop drawing: mods/omelette-fleet/hooks/svg.mjs draws the
 * fleet model as one SVG document — the cook, the orders with their time bars,
 * the stove — with the terminal's counter as its alt text. Ids and times are
 * made up.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout, plainRows } from '../mods/omelette-fleet/hooks/layout.mjs';
import { svgOf } from '../mods/omelette-fleet/hooks/svg.mjs';
import { cells } from '../mods/omelette-fleet/hooks/text.mjs';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 9, 8, 9, 6, 0);
const [ACCENT, OK, WARN, BAD] = ['#d97757', '#4c9a5e', '#c58a14', '#d9485a'];
/** px: where the time bars start and end. */
const [BARS_X, BARS_END] = [388, 608];

const unitNode = (name, order, fields = {}) => ({ id: `unit:${name}`, kind: 'unit', role: name, status: 'idle', since: NOW - HOUR, feed: 'ok', order, ...fields });
const agent = (id, fields = {}) => ({ id, kind: 'agent', role: `omelette-${id}`, parentId: 'main', status: 'running', since: NOW - MIN, startedAt: NOW - MIN, order: 10 + Number(id.replace(/\D/g, '') || 0), ...fields });
/** A quiet state: the orchestrator between turns, four idle units (`units` patches them by name), `agents`. */
const stateOf = (agents = [], units = {}, { main = {}, ...extra } = {}) => ({
  now: NOW, isOpen: true, usage: {}, history: [],
  nodes: [{ id: 'main', kind: 'orchestrator', role: 'orchestrator', status: 'idle', since: NOW - MIN, order: 0, ...main }, ...['gemini', 'grok', 'codex', 'mistral'].map((name, i) => unitNode(name, i + 1, units[name])), ...agents],
  ...extra,
});
const calling = (callerId, fields = {}) => ({ status: 'running', callerId, activity: 'code_review', since: NOW - MIN, openCalls: [{ callId: 'g1', callerId, tool: 'code_review', since: NOW - MIN }], ...fields });
const link = (from, to, label, ago) => ({ at: NOW - ago, from, to, label });

/** One of each status, notes on three of them, a unit's call by an agent and one by the orchestrator. */
const golden = () => stateOf([
  agent('a1', { role: 'omelette-coder', model: 'claude-opus-5-6', effort: 'xhigh', activity: 'Edit layout.mjs', since: NOW - 20 * SEC, startedAt: NOW - 9 * MIN, pinned: { from: 'haiku', to: 'claude-opus-5-6' }, effortFlag: { effort: 'xhigh', expected: 'high' } }),
  agent('a2', { role: 'omelette-tester', model: 'claude-sonnet-5-6', effort: 'medium', status: 'reported', since: NOW - 3 * MIN, startedAt: NOW - 6 * MIN, touched: 'touched: .omelette/reports/touched-omelette-tester-a2.md — 4 files' }),
  agent('a3', { role: 'planner', parentId: 'a1', status: 'waiting', since: NOW - 40 * SEC, startedAt: NOW - 2 * MIN }),
  agent('a4', { role: 'omelette-reviewer', status: 'reported', outcome: 'failed', model: 'claude-opus-5-6', since: NOW - 4 * MIN, startedAt: NOW - 5 * MIN }),
  agent('a5', { role: 'Explore', status: 'reported', outcome: 'killed', since: NOW - 6 * MIN, startedAt: NOW - 7 * MIN }),
], {
  gemini: { lastEndedAt: NOW - 12 * MIN },
  grok: calling('main', { model: 'grok-4.7', openCalls: [{ callId: 'g0', callerId: 'main', tool: 'x', since: NOW }, { callId: 'g1', callerId: 'main', tool: 'x', since: NOW }] }),
  codex: { feed: 'none' },
  mistral: calling('a1', { activity: 'security_review' }),
}, { main: { status: 'running', model: 'claude-fable-5-2', effort: 'xhigh' }, usage: { contextPercent: 31, fiveHour: 11, sevenDay: 91 } });

/** A state for each mood, and what its picture holds: the phrase's colour, the dish, the tongues of fire under it. */
const served = [link('main', 'a1', 'Agent', 5 * MIN), link('a1', 'main', 'report', 14 * SEC)];
const MOODS = [
  ['worried', stateOf([agent('a1')], {}, { lastRefusal: { at: NOW - SEC, role: 'omelette-coder' } }), 'Refused: coder', BAD, 'pan', 5],
  ['cooking', stateOf([agent('a1')]), 'Cooking: 1 agent', ACCENT, 'pan', 5],
  ['happy', stateOf([agent('a1', { role: 'omelette-tester', status: 'reported', since: NOW - 14 * SEC })], {}, { history: served }), 'Served: tester, 0:14 ago', OK, 'plate', 0],
  ['waiting', stateOf([agent('a1', { status: 'waiting' })]), 'Waiting: 1 agent', undefined, 'pan', 0],
  ['resting', stateOf([], {}, { history: [link('main', 'unit:grok', 'code_review', HOUR)] }), 'Stove is off', undefined, 'plate', 0],
  ['asleep', stateOf(), 'Nothing ordered yet', undefined, 'pan', 0],
];

const attrsOf = (text) => Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
/** The attributes of every `<name …>` tag in `source`. */
const tags = (source, name) => [...source.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map(([, attrs]) => attrsOf(attrs));
const unescape = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/** Every text with its attributes, its place as numbers; the snores are the cook's. */
const textsOf = (source) => [...source.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)]
  .map(([, attrs, body]) => ({ ...attrsOf(attrs), body: unescape(body) }))
  .filter((text) => !text.class)
  .map((text) => ({ ...text, x: Number(text.x), y: Number(text.y) }));
/** The drawing's lines of text, top to bottom, the texts of each from left to right. */
function linesOf(source) {
  const lines = new Map();
  for (const text of textsOf(source)) lines.set(text.y, [...(lines.get(text.y) ?? []), text]);
  return [...lines].sort(([a], [b]) => a - b).map(([, texts]) => texts.sort((a, b) => a.x - b.x).map((text) => text.body).join(' | '));
}
const textOf = (source, body) => textsOf(source).find((text) => text.body === body);
/** The time bars: the rects past the start of their axis, above the stove. */
const barsIn = (source) => tags(source, 'rect').filter((r) => Number(r.x) >= BARS_X && ['6', '10'].includes(r.height)).map((r) => ({ from: Number(r.x), to: Number(r.x) + Number(r.width), fill: r.fill }));

test('the golden state: the phrase, the orchestrator and the meters; the orders with what each does, its time and its notes; the stove', () => {
  const { source } = svgOf(golden());
  assert.deepEqual(linesOf(source), [
    'Cooking: 1 agent, 2 units',
    'orchestrator | fable-5-2 · xhigh | thinking',
    'ctx | 31% | 5h | 11% | 7d | 91%!',
    'orders | -10m | -5m | now',
    'coder | Edit layout.mjs | 0:20',
    'opus · xhigh | pinned haiku → claude-opus-5-6',
    '! effort xhigh (definition says high)',
    'tester | reported | · sonnet · medium | 3:00',
    'touched-omelette-tester-a2.md — 4 files',
    'planner | waiting | 0:40',
    '← coder',
    'reviewer | failed | · opus | 4:00',
    'Explore | stopped | 6:00',
    'gemini | grok | 1:00 | codex | mistral | 1:00',
    'idle 12m | code_review ×2 | no feed | security_review',
    'grok-4.7 | ← coder',
  ]);
  // The colours say again what the words say.
  assert.deepEqual(['91%!', '! effort xhigh (definition says high)', '← coder', 'failed', 'reported'].map((body) => textOf(source, body).fill), [WARN, WARN, ACCENT, BAD, undefined]);
});

test('each mood: its phrase in its colour, the cook in a pan or on a plate, fire only where something cooks', () => {
  for (const [mood, state, phrase, fill, dish, tongues] of MOODS) {
    const { source } = svgOf(state);
    assert.equal(textOf(source, phrase)?.fill, fill, mood);
    assert.deepEqual({ pan: source.includes('#8b939f'), plate: source.includes('#d9e0e7') }, { pan: dish === 'pan', plate: dish === 'plate' }, mood);
    assert.equal(source.split('#f06a1a').length - 1, tongues, `${mood}: tongues of fire`);
    assert.equal(source.includes('#f8b830'), mood !== 'asleep', `${mood}: out of its shell`);
  }
  assert.equal(new Set(MOODS.map(([, state]) => svgOf(state).source.match(/translate\(12 2\)">.*?<text x="196"/)[0])).size, 6, 'six pictures');
});

test('a time bar runs from its agent\'s start to now, or to its end, in the colour of its mark; none leaves the axis, however short or old', () => {
  const at = (minutes) => BARS_END - Math.round(22 * minutes);
  assert.deepEqual(barsIn(svgOf(golden()).source), [
    { from: at(9), to: BARS_END, fill: ACCENT },
    { from: at(6), to: at(3), fill: OK },
    { from: at(2), to: BARS_END, fill: 'currentColor' },
    { from: at(5), to: at(4), fill: BAD },
    { from: at(7), to: at(6), fill: 'currentColor' },
  ]);
  const refused = stateOf([agent('a1', { refusedAt: NOW, activity: 'refused' })]);
  assert.deepEqual(barsIn(svgOf(refused).source).map((b) => b.fill), [BAD]);

  const edges = stateOf([
    agent('a1', { startedAt: NOW, since: NOW }), agent('a2', { startedAt: NOW + MIN, since: NOW + MIN }), agent('a3', { status: 'reported', startedAt: NOW, since: NOW }),
    agent('a4', { status: 'reported', startedAt: NOW - 5 * HOUR, since: NOW - 4 * HOUR }), agent('a5', { startedAt: undefined, since: NOW - 3 * HOUR }),
  ]);
  const bars = barsIn(svgOf(edges).source);
  assert.equal(bars.length, 5);
  for (const { from, to } of bars) assert.ok(from >= BARS_X && to <= BARS_END && to - from >= 6, `${from}..${to}`);
});

test('the bars\' window and its marks are the terminal\'s, whatever the oldest shown start', () => {
  for (const minutes of [1, 5, 6, 14, 16, 31, 50, 100, 300]) {
    const state = stateOf([agent('a1', { startedAt: NOW - minutes * MIN })]);
    const axis = plainRows(layout(state, { columns: 100, rows: 40 })).find((row) => row.startsWith('orders')).match(/-\d+m|now/g);
    assert.deepEqual(linesOf(svgOf(state).source).find((line) => line.startsWith('orders')).split(' | ').slice(1), axis, `${minutes} minutes`);
  }
});

test('at most twelve rows of agents: twelve are all drawn, thirteen are eleven and a row that says who is not, the running first', () => {
  const drawn = (count, running) => {
    const agents = Array.from({ length: count }, (_, i) => agent(`r${i + 1}`, i >= count - running ? {} : { status: 'reported', since: NOW - (count - i) * MIN }));
    const lines = linesOf(svgOf(stateOf(agents)).source);
    return { names: lines.map((line) => line.split(' | ')[0]).filter((name) => /^r\d+$/.test(name)), more: lines.filter((line) => line.startsWith('…')) };
  };
  const names = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `r${from + i}`);
  assert.deepEqual(drawn(12, 1), { names: names(1, 12), more: [] });
  assert.deepEqual(drawn(13, 1), { names: names(3, 13), more: ['… +2 more'] });
  assert.deepEqual(drawn(40, 14), { names: names(27, 37), more: ['… +29 more, 3 running'] });
});

test('forty agents, their roles and their notes runs of 30 000 marks or of characters that escape long: the source stays under 131 072 characters', () => {
  for (const run of ['\u0301'.repeat(30_000), '"'.repeat(30_000), '\u{1F600}'.repeat(30_000)]) {
    const agents = Array.from({ length: 40 }, (_, i) => agent(`a${i}`, { role: `r${i}${run}`, parentId: i > 0 ? 'a0' : 'main', activity: run, model: run, effort: run, pinned: { from: run, to: run }, effortFlag: { effort: run, expected: run } }));
    const { source } = svgOf(stateOf(agents, { grok: calling('a0', { activity: run }) }, { main: { status: 'running', model: run, activity: run } }), { animate: true });
    assert.ok(source.length < 131_072, `${source.length} characters`);
    assert.ok(textsOf(source).some((text) => text.body === '… +29 more, 29 running'));
  }
});

test('no two texts of a line meet and none leaves the drawing, with roles, models and activities of any length or script', () => {
  const long = { ascii: 'W'.repeat(200), wide: '料理長の補助'.repeat(30), escape: `\u001b[31m${'ab '.repeat(80)}` };
  for (const [name, run] of Object.entries(long)) {
    const patched = { role: run, model: run, activity: run, pinned: { from: run, to: run } };
    const agents = [agent('a1', patched), agent('a2', { ...patched, status: 'reported', outcome: 'failed', since: NOW - 10 * SEC }), agent('a3', { ...patched, parentId: 'a1', status: 'waiting' })];
    const { source, width, height } = svgOf(stateOf(agents, { grok: calling('a1', { model: run, activity: run }) }, { main: { status: 'running', model: run, activity: run }, usage: { contextPercent: 100, fiveHour: 100, sevenDay: 100 } }));
    const ends = new Map();
    for (const { x, y, body, anchor = 'start', ...rest } of textsOf(source).map((t) => ({ ...t, anchor: t['text-anchor'] })).sort((a, b) => a.y - b.y || a.x - b.x)) {
      // The widest monospaced cell of the faces asked for; the interface's typeface runs narrower.
      const span = cells(body) * Number(rest['font-size'] ?? 12) * (rest['font-family'] ? 0.56 : 0.617);
      const left = anchor === 'end' ? x - span : anchor === 'middle' ? x - span / 2 : x;
      assert.ok(left >= (ends.get(y) ?? 0), `${name}: "${body}" meets the text before it`);
      assert.ok(left + span <= width && y < height, `${name}: "${body}" leaves the drawing`);
      ends.set(y, left + span);
    }
    for (const r of tags(source, 'rect').map((t) => ['x', 'y', 'width', 'height'].map((k) => Number(t[k])))) assert.ok(r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= width && r[1] + r[3] <= height, `${name}: a rect leaves the drawing`);
    assert.ok(textsOf(source).some((text) => text.body.endsWith('…')));
  }
});

/** The elements the document may hold, and their attributes; a value that is not a number is one of the constants. */
const ALLOWED = {
  svg: ['xmlns', 'width', 'height', 'viewBox', 'font-family', 'font-size', 'fill'], style: [], g: ['class', 'fill', 'font-weight', 'transform'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'fill', 'opacity'], circle: ['class', 'cx', 'cy', 'r', 'fill', 'opacity', 'stroke', 'stroke-width', 'stroke-dasharray'], ellipse: ['cx', 'cy', 'rx', 'ry', 'fill'],
  path: ['class', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin'], text: ['class', 'x', 'y', 'fill', 'opacity', 'font-weight', 'font-size', 'font-family', 'text-anchor'],
};
const CONSTANT = {
  xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/, viewBox: /^0 0 \d+ \d+$/, 'font-family': /^[A-Za-z ,-]+$/, fill: /^(#[0-9a-f]{3,6}|none|currentColor)$/, stroke: /^(#[0-9a-f]{3,6}|currentColor)$/,
  class: /^[a-z-]+$/, d: /^[MmLlHhVvCcSsQqTtZz\d .-]+$/, transform: /^translate\(\d+ \d+\)$/, 'stroke-dasharray': /^2\.5 2$/, 'stroke-linecap': /^round$/, 'stroke-linejoin': /^round$/, 'text-anchor': /^(middle|end)$/,
};

test('strings from outside are cleaned, then XML-escaped, and never leave the element text: the expected elements and attributes only, balanced, every value a number or a constant, no reference outside', () => {
  const hostile = '"><script>alert(1)</script><a href="http://x" onload="y">\'&\u001b[31m\u202e\u0007';
  const all = { role: `omelette-${hostile}`, model: hostile, effort: hostile, activity: hostile, pinned: { from: hostile, to: hostile }, effortFlag: { effort: hostile, expected: hostile } };
  const agents = [agent('a1', { ...all, parentId: hostile }), agent('a2', { ...all, role: '<b>&"\'', parentId: 'a1', status: 'reported', touched: hostile }), agent(hostile, all)];
  const state = stateOf(agents, { grok: calling(hostile, { ...all, role: 'grok' }) }, { main: { ...all, status: 'running' }, lastRefusal: { at: NOW, role: hostile } });
  const { source } = svgOf(state, { animate: true });

  const TAG = /<(\/?)([A-Za-z][\w-]*)((?:\s+[\w:-]+="[^"<>]*")*)\s*(\/?)>/g;
  const open = [];
  for (const [, close, name, attrs, selfClose] of source.matchAll(TAG)) {
    assert.ok(Object.hasOwn(ALLOWED, name), `element ${name}`);
    for (const [attr, value] of Object.entries(attrsOf(attrs))) {
      assert.ok(ALLOWED[name].includes(attr), `${name}@${attr}`);
      assert.match(value, CONSTANT[attr] ?? /^-?[\d.]+$/, `${name}@${attr}`);
    }
    if (close) assert.equal(open.pop(), name);
    else if (!selfClose) open.push(name);
  }
  assert.deepEqual(open, [], 'every element closed');
  const between = source.replace(TAG, '');
  assert.doesNotMatch(between, /[<>]/, 'no markup character outside a tag');
  assert.doesNotMatch(between.replace(/&(?:amp|lt|gt|quot|#39);/g, ''), /&/, 'every & starts an entity');
  assert.ok(source.includes('>&lt;b&gt;&amp;&quot;&#39;</text>'), 'all five characters escaped');
  assert.doesNotMatch(source, /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/, 'no control or bidi character');
  assert.doesNotMatch(source.match(/<style>(.*?)<\/style>/)[1], /script|alert|url\(|@import/, 'nothing of the state in the style');
});

test('every character the document holds is one XML 1.0 can carry: U+FFFE, U+FFFF, lone surrogates and controls are gone, a valid astral pair stays, an already-escaped & is escaped again', () => {
  const C = 'g\u202eh\u0085i\u007fj\u0000k';
  const { source } = svgOf(stateOf([agent('a1', { role: 'a\uFFFEb\uFFFFc', model: 'd\uD800e\uDC00f', activity: '\u{1F600}]]>&amp;' })], { grok: calling('a1', { activity: C }) }, { main: { model: '\uFFFE', effort: C } }));
  const bad = [...source].filter((ch) => {
    const c = ch.codePointAt(0);
    return !(c === 0x9 || c === 0xa || c === 0xd || (c >= 0x20 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || c >= 0x10000);
  });
  assert.deepEqual(bad, []);
  for (const text of ['>\u{1F600}]]&gt;&amp;amp;<', '>abc<', '>ghijk<']) assert.ok(source.includes(text), text);
  assert.doesNotMatch(source, /<text\b[^>]*><\/text>/, 'a text with nothing left in it is not written');
});

test('alt is the terminal\'s counter at 100 columns and 40 rows without its history, whose links still make the mood', () => {
  const state = { ...golden(), history: [link('main', 'a1', 'Agent', MIN)] };
  const [counter, history] = plainRows(layout(state, { columns: 100, rows: 40, isCompact: true })).join('\n').split('\n\nhistory ');
  assert.ok(history.includes('→ coder'));
  assert.equal(svgOf(state).alt, counter);
  assert.match(counter, /^ctx .*\n\n\(o\.o\)~ {2}Cooking: 1 agent, 2 units\n/);
  assert.match(svgOf(MOODS.find(([mood]) => mood === 'resting')[1]).alt, /Stove is off/);
});

test('motion sits only inside the reduced-motion query, and only where asked for: nothing else differs', () => {
  const QUERY = '@media (prefers-reduced-motion: no-preference){';
  for (const [mood, state] of [...MOODS, ['golden', golden()]]) {
    const still = svgOf(state).source;
    const moving = svgOf(state, { animate: true }).source;
    assert.doesNotMatch(still, /animation|@keyframes|prefers-reduced-motion/, mood);
    if (mood === 'resting') {
      assert.equal(moving, still, 'nothing moves at rest');
      continue;
    }
    const [before, after] = moving.split(QUERY);
    assert.equal(`${before}${after.slice(after.indexOf('</style>'))}`, still, mood);
    assert.match(after, /^\.[\w-]+\{animation:/, mood);
    const css = after.slice(0, after.indexOf('</style>'));
    assert.equal(css.split('}').length - css.split('{').length, 1, `${mood}: the query is closed last`);
    // Every class of the drawing has its motion, and every motion its frames.
    const classes = [...new Set([...still.matchAll(/class="([^"]+)"/g)].map(([, name]) => name))].sort();
    assert.deepEqual([...css.matchAll(/\.([\w-]+)\{animation:([\w-]+) /g)].map(([, name, frames]) => (name === frames && css.includes(`@keyframes ${name}{`) ? name : '')).sort(), classes, mood);
  }
});

test('a redraw goes on where the last one was: every animation is delayed by minus now, modulo its period; a cook at rest or asleep draws the same from one tick to the next', () => {
  const animationsOf = (state, now) => [...svgOf({ ...state, now }, { animate: true }).source.matchAll(/animation:([\w-]+) (\d+)ms [\w-]+(?: -(\d+)ms)? infinite/g)].map(([, name, period, delay]) => ({ name, period: Number(period), delay: delay && Number(delay) }));
  for (const [mood, state] of [...MOODS, ['golden', golden()]]) {
    if (mood === 'resting' || mood === 'asleep') {
      assert.equal(svgOf({ ...state, now: NOW + 1234 }, { animate: true }).source, svgOf(state, { animate: true }).source, mood);
      continue;
    }
    for (const now of [NOW, NOW + 1234]) {
      const animations = animationsOf(state, now);
      assert.ok(animations.length > 0, mood);
      for (const { name, period, delay } of animations) assert.equal(delay, now % period, `${mood}: ${name}`);
    }
  }
});
