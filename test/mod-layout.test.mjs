/**
 * omelette-fleet :: test/mod-layout.test.mjs
 * The fleet pane's terminal drawing: mods/omelette-fleet/hooks/layout.mjs turns
 * the fleet model into rows of toned segments — the kitchen from 71 cells, the
 * counter below that, on a short pane or when asked for, both in Unicode and in
 * ASCII — and gives the status-line text and the desktop's history rows. Ids
 * and times are made up.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRows, layout, plainRows, statusLine } from '../mods/omelette-fleet/hooks/layout.mjs';
import { cells, cut } from '../mods/omelette-fleet/hooks/text.mjs';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 9, 8, 9, 6, 0);
const UTC = () => 0;

/** Three agents, grok running from the orchestrator, gemini idle 12 minutes, codex without a feed, mistral never called; three links. */
function golden() {
  return {
    now: NOW,
    isOpen: true,
    usage: { contextPercent: 31, fiveHour: 11, sevenDay: 71, costUsd: 646 },
    history: [
      { at: NOW - 6 * MIN, from: 'main', to: 'a-tester', label: 'Agent' },
      { at: NOW - (3 * MIN + 10 * SEC), from: 'a-tester', to: 'main', label: 'report', ranMs: 170 * SEC },
      { at: NOW - (2 * MIN + 17 * SEC), from: 'main', to: 'unit:grok', label: 'code_review' },
    ],
    nodes: [
      { id: 'main', kind: 'orchestrator', role: 'orchestrator', model: 'claude-fable-5-2', effort: 'high', status: 'running', since: NOW - 10 * MIN, order: 0 },
      unitNode('gemini', 1, { lastEndedAt: NOW - 12 * MIN }),
      unitNode('grok', 2, { status: 'running', callerId: 'main', activity: 'code_review', activityCallId: 'g1', model: 'grok-4.7', since: NOW - (2 * MIN + 17 * SEC), openCalls: [{ callId: 'g1', callerId: 'main', tool: 'code_review', since: NOW - (2 * MIN + 17 * SEC) }] }),
      unitNode('codex', 3, { feed: 'none' }),
      unitNode('mistral', 4),
      { id: 'a-coder', kind: 'agent', role: 'omelette-coder-medium', parentId: 'main', model: 'claude-opus-5-5', effort: 'medium', status: 'running', activity: 'Bash: npm test', activityCallId: 'c1', since: NOW - MIN, startedAt: NOW - 4 * MIN, order: 5, pinned: { from: 'haiku', to: 'claude-opus-5-5' } },
      { id: 'a-tester', kind: 'agent', role: 'omelette-tester', parentId: 'main', model: 'claude-sonnet-5-5', effort: 'high', status: 'reported', since: NOW - (3 * MIN + 10 * SEC), startedAt: NOW - 6 * MIN, order: 6 },
      { id: 'a-reviewer', kind: 'agent', role: 'omelette-reviewer', parentId: 'main', model: 'claude-opus-5-5', effort: 'xhigh', status: 'running', since: NOW - 30 * SEC, startedAt: NOW - 2 * MIN, order: 7 },
    ],
  };
}

function unitNode(name, order, fields = {}) {
  return { id: `unit:${name}`, kind: 'unit', role: name, status: 'idle', since: NOW - HOUR, feed: 'ok', order, ...fields };
}
const agent = (id, fields = {}) => ({ id, kind: 'agent', role: `omelette-${id}`, parentId: 'main', status: 'running', since: NOW - MIN, startedAt: NOW - MIN, order: 10 + Number(id.replace(/\D/g, '') || 0), ...fields });
/** A quiet state: the orchestrator between turns, four idle units (`units` patches them by name), `agents`. */
const stateOf = (agents = [], units = {}, extra = {}) => ({
  now: NOW, isOpen: true, usage: {}, history: [],
  nodes: [{ id: 'main', kind: 'orchestrator', role: 'orchestrator', status: 'idle', since: NOW - MIN, order: 0 }, ...['gemini', 'grok', 'codex', 'mistral'].map((name, i) => unitNode(name, i + 1, units[name])), ...agents],
  ...extra,
});
/** `state` with the node `id` patched. */
const patch = (state, id, fields) => ({ ...state, nodes: state.nodes.map((n) => (n.id === id ? { ...n, ...fields } : n)) });

const draw = (state, columns, rows = 40, options = {}) => layout(state, { columns, rows, tzOffsetAt: UTC, ...options });
const plain = (...args) => plainRows(draw(...args));
/** The row of `rows` that holds `text`, as segments. */
const rowWith = (rows, text) => rows.find((row) => plainRows([row])[0].includes(text)) ?? [];
/** The tone of the segment that holds `text`, in the row that holds `where`. */
const toneOf = (rows, text, where = text) => rowWith(rows, where).find((segment) => segment.text.includes(text))?.tone;

const KITCHEN_71 = [
  '      ▄▄▄▄▄▄',
  '   ▄▀▀▀▀▀▀▀▀▀▀▄',
  '   ▀▀▀▀▀▀▀▀▀▀▀▀         Cooking: 2 agents, 1 unit',
  '   ▀▀▀▀▀▀▀▀▀▀▀▀         ● orchestrator  fable-5-2 · high · thinking',
  ' ▄▀▀▀▀▀▀▀▀▀▀▀▀▀▀▄',
  ' ▄▀▀▀▀▀▀▀▀▀▀▀▀▀▀▄▄▄▄▄   ctx ━━─── 31%  5h ━──── 11%  7d ━━━━─ 71%',
  '  ▀▀▀▀▀▀▀▀▀▀▀▀▀▀',
  '   ▀▀  ▀▀▀  ▀▀',
  '',
  'orders ────────────────────────────────────────────────────────────────',
  '▶ coder-medium   Bash: npm test                                    1:00',
  '  opus · medium  pinned haiku → claude-opus-5-5',
  '✓ tester         reported · sonnet · high                          3:10',
  '▶ reviewer       thinking                                          0:30',
  '  opus · xhigh',
  '',
  'stove ─────────────────────────────────────────────────────────────────',
  '                   ▄▀▄ ▄▄▄ ▄▀▄ ▄▄▄',
  '───────────────── ━━━━━━━━━━━━━━━━━ ───────────────── ─────────────────',
  '· gemini          ▶ grok       2:17 · codex           · mistral',
  '  idle 12m          code_review       no feed           idle',
  '                    grok-4.7',
  '',
  'history ───────────────────────────────────────────────────────────────',
  '09:03:43  → grok          code_review',
  '09:02:50  ← tester        ✓ report in 2:50',
  '09:00:00  → tester        Agent',
];

const COUNTER_45 = [
  'ctx ━━─── 31%  5h ━──── 11%  7d ━━━━─ 71%',
  '',
  '(o.o)~  Cooking: 2 agents, 1 unit',
  '● orchestrator  fable-5-2 · high · thinking',
  '',
  '▶ coder-medium  opus · medium            1:00',
  '    Bash: npm test',
  '    pinned haiku → claude-opus-5-5',
  '✓ tester  sonnet · high         reported 3:10',
  '▶ reviewer  opus · xhigh                 0:30',
  '    thinking',
  '· gemini  idle 12m',
  '▶ grok  grok-4.7                         2:17',
  '    code_review',
  '· codex  no feed',
  '· mistral  idle',
  '',
  'history ─────────────────────────────────────',
  '09:03:43  → grok   code_review',
  '09:02:50  ← tester ✓ report in 2:50',
  '09:00:00  → tester Agent',
];

test('the kitchen at 71 columns and the counter at 45: a golden of each form', () => {
  assert.deepEqual(plain(golden(), 71, 30), KITCHEN_71);
  assert.deepEqual(plain(golden(), 45), COUNTER_45);
});

test('the kitchen takes 71 columns and rows for the picture, every live agent unfolded, the stove and the history\'s reserve; one less of either, or isCompact, is the counter', () => {
  const isKitchen = (state, columns, rows, options) => plain(state, columns, rows, options).some((row) => row.startsWith('stove'));
  // 9 for the picture, 2 + 5 for the orders, 6 for the lit stove, 5 for three links.
  assert.deepEqual([isKitchen(golden(), 71, 27), isKitchen(golden(), 71, 26), isKitchen(golden(), 70, 40), isKitchen(golden(), 71, 40, { isCompact: true })], [true, false, false, false]);
  // No agent and no link: the picture and a cold stove.
  assert.deepEqual([isKitchen(stateOf(), 71, 13), isKitchen(stateOf(), 71, 12)], [true, false]);
  // Agents that ended may fold: five of them need no more than the row that says so.
  const ended = stateOf(Array.from({ length: 5 }, (_, i) => agent(`a${i}`, { status: 'reported' })));
  assert.deepEqual([isKitchen(ended, 71, 16), isKitchen(ended, 71, 15)], [true, false]);
});

test('each mood\'s picture and phrase meet in one drawing, in colour, in line art and as a face; only a cook at work is over a fire', () => {
  const link = (ago, label = 'Agent') => ({ history: [{ at: NOW - ago, from: 'a1', to: 'main', label }] });
  const moods = [
    ['Refused: a1', '(O_O)!', { ...stateOf([agent('a1')]), lastRefusal: { at: NOW, role: 'omelette-a1' } }, 'bad'],
    ['Cooking: 1 agent', '(o.o)~', stateOf([agent('a1')]), 'live'],
    ['Served: a1, 0:14 ago', '(^.^)*', stateOf([agent('a1', { status: 'reported' })], {}, link(14 * SEC, 'report')), 'ok'],
    ['Waiting: 1 agent', '(o.o)..', stateOf([agent('a1', { status: 'waiting' })]), 'plain'],
    ['Stove is off', '(o.o)', stateOf([], {}, link(HOUR)), 'plain'],
    ['Nothing ordered yet', '(-.-)z', stateOf(), 'plain'],
  ];
  for (const isAscii of [false, true]) {
    const pictures = moods.map(([phrase, face, state, tone]) => {
      const rows = draw(state, 71, 40, { isAscii });
      assert.equal(toneOf(rows.slice(2, 3), phrase), tone, phrase);
      assert.equal(plain(state, 45, 40, { isAscii })[2], `${face}  ${phrase}`);
      const isLit = isAscii ? plainRows(rows)[6].includes('^') : rows[7].some((segment) => segment.fg === '#f06a1a');
      assert.equal(isLit, /Refused|Cooking/.test(phrase), `${phrase}: the fire`);
      // The words beside the picture start at column 24.
      return JSON.stringify(rows.slice(0, 8).map((row) => row.filter((segment, i) => cells(plainRows([row.slice(0, i)])[0]) < 24 && !segment.text.includes(phrase) && !/orchestrator/.test(segment.text))));
    });
    assert.equal(new Set(pictures).size, moods.length, `ascii=${isAscii}: six pictures`);
  }
});

test('motion: the spinner steps every 250 ms; the cook and the fire with it while something runs, once a second otherwise; without animate nothing moves', () => {
  const orderAt = (now, options) => plain({ ...stateOf([agent('a1')]), now }, 71, 40, options).find((row) => / a1 /.test(row))[0];
  for (const [isAscii, frames] of [[false, [...'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏']], [true, [...'|/-\\']]]) {
    for (const now of [0, 249, 250, 2499, 2500, NOW, NOW + 251, NOW + 2750]) assert.equal(orderAt(now, { isAscii, animate: true }), frames[Math.floor(now / 250) % frames.length], `ascii=${isAscii} now=${now}`);
  }
  assert.match(plain({ ...stateOf([agent('a1')]), now: NOW + 250 }, 45, 40, { animate: true })[5], /^⠙ a1/, 'the counter\'s too');
  assert.equal(orderAt(NOW + 250, {}), '▶');

  const picture = (state, now, animate = true) => JSON.stringify(draw({ ...state, now }, 71, 40, { animate }).slice(0, 8));
  const fire = (state, now, animate = true) => JSON.stringify(rowWith(draw({ ...state, now }, 71, 40, { animate }).slice(9), '▄▀▄'));
  const busy = stateOf([], { grok: { status: 'running', activity: 'review' } });
  assert.notEqual(picture(busy, NOW), picture(busy, NOW + 250));
  assert.notEqual(fire(busy, NOW), fire(busy, NOW + 250));
  assert.equal(picture(busy, NOW), picture(busy, NOW + 1000), 'four frames');
  const asleep = stateOf();
  assert.equal(picture(asleep, NOW), picture(asleep, NOW + 999));
  assert.notEqual(picture(asleep, NOW), picture(asleep, NOW + 1000));
  for (const state of [busy, asleep]) assert.equal(picture(state, NOW, false), picture(state, NOW + 1250, false));
  assert.equal(fire(busy, NOW, false), fire(busy, NOW + 250, false));
});

test('actors stand by `order`, whatever the order of the nodes array', () => {
  const state = golden();
  assert.deepEqual(plain({ ...state, nodes: [...state.nodes].reverse() }, 71, 30), KITCHEN_71);
});

test('the meters: bars of ten cells, else of five, else the figures alone, the first that fits; from 80 % a warning; a figure that is missing is left out, the cost never drawn', () => {
  const header = (usage, columns) => draw({ ...golden(), usage }, columns, 8)[0];
  const { usage } = golden();
  const [ten, five] = ['ctx ━━━─────── 31%   5h ━───────── 11%   7d ━━━━━━━─── 71%', 'ctx ━━─── 31%  5h ━──── 11%  7d ━━━━─ 71%'];
  for (const [columns, want] of [[200, ten], [cells(ten), ten], [cells(ten) - 1, five], [cells(five), five], [cells(five) - 1, 'ctx 31% · 5h 11% · 7d 71%'], [20, 'ctx 31% · 5h 11% · …']]) {
    assert.equal(plainRows([header(usage, columns)])[0], want, `${columns}`);
  }
  for (const columns of [60, 45, 30]) {
    const row = header({ contextPercent: 79.4, sevenDay: 79.5 }, columns);
    assert.match(plainRows([row])[0], /^ctx .*79%[^!].*7d .*80%!$/, `${columns}`);
    assert.deepEqual([toneOf([row], '80%!'), toneOf([row], '79%')], ['warn', 'plain'], `${columns}`);
  }
  assert.deepEqual(header({}, 60), []);
});

test('an order\'s name column holds the longest name and model line shown, from 13 to 24 cells; a unit\'s name and `security_review` are whole at 71', () => {
  const nameEndsAt = (...agents) => plain(stateOf(agents), 71).find((row) => row.includes('DOES')).indexOf('DOES');
  const one = (role, fields = {}) => agent('a1', { role, activity: 'DOES', ...fields });
  assert.equal(nameEndsAt(one('x')), 2 + 13 + 2);
  assert.equal(nameEndsAt(one('general-purpose')), 2 + 15 + 2);
  assert.equal(nameEndsAt(one('x', { model: 'claude-opus-5-5', effort: 'a-long-effort' })), 2 + 20 + 2);
  assert.equal(nameEndsAt(one('r'.repeat(200))), 2 + 24 + 2);
  assert.equal(nameEndsAt(one('x'), agent('a2', { role: 'general-purpose', status: 'reported' })), 2 + 15 + 2, 'the column is one for all');

  const called = (n, callerId) => ({ status: 'running', activity: 'security_review', callerId, openCalls: Array.from({ length: n }, (_, i) => ({ callId: `c${i}`, callerId, tool: 'security_review', since: NOW })) });
  const rows = plain(stateOf([agent('a1')], { gemini: called(1, 'a1'), codex: called(2, 'other') }), 71);
  const at = rows.findIndex((row) => row.startsWith('▶ gemini'));
  assert.deepEqual(rows.slice(at + 1, at + 3), ['  security_review   idle              security_re… ×2   idle', '  ← a1                                ← other']);
  // Two cells between the burners once that leaves each its 17: at 74 columns, not at 73.
  assert.deepEqual([73, 74].map((columns) => plain(stateOf(), columns).find((row) => /^─+ /.test(row)).match(/─ +─/)[0].length - 2), [1, 2]);
});

test('time bars from 92 columns: from the start to now, or to the end; the window is the shortest that holds every shown start', () => {
  const minutes = (n) => NOW - n * MIN;
  const state = stateOf([
    agent('a1', { startedAt: minutes(10), status: 'reported', since: minutes(5) }),
    agent('a2', { startedAt: minutes(5), status: 'reported', outcome: 'failed', since: NOW }),
    agent('a3', { startedAt: minutes(5) }),
    agent('a4', { startedAt: minutes(5), refusedAt: NOW }),
    agent('a5', { startedAt: minutes(5), status: 'waiting' }),
  ]);
  const rows = draw(state, 92);
  // floor(92 × 0.36) = 33 cells: the start of the window at 59, its middle at 75, now at 91.
  const barOf = (id) => [plainRows([rowWith(rows, ` ${id} `)])[0].slice(59), rowWith(rows, ` ${id} `).at(-1).tone];
  assert.equal(plainRows([rowWith(rows, 'orders')])[0].slice(57), '─ -10m           -5m            now');
  assert.deepEqual(barOf('a1'), [`├${'─'.repeat(15)}┤`, 'plain']);
  assert.deepEqual(barOf('a2'), [`${' '.repeat(16)}├${'─'.repeat(15)}┤`, 'bad']);
  assert.deepEqual(barOf('a3'), [`${' '.repeat(16)}${'━'.repeat(17)}`, 'live']);
  assert.deepEqual(barOf('a4'), [`${' '.repeat(16)}${'━'.repeat(16)}✗`, 'bad']);
  assert.deepEqual(barOf('a5'), [`${' '.repeat(16)}${'┄'.repeat(17)}`, 'plain']);
  assert.ok(!plain(state, 91).some((row) => /[━┄├]/.test(row) || row.includes('now')), 'none at 91');
  const windowOf = (ago) => plain(stateOf([agent('a1', { startedAt: NOW - ago })]), 92).find((row) => row.startsWith('orders')).match(/-(\d+)m/)[1];
  assert.deepEqual([0, 5 * MIN, 5 * MIN + 1, 16 * MIN, 61 * MIN, 9 * HOUR].map(windowOf), ['5', '5', '10', '20', '120', '120']);
});

test('the fold in both forms: a running agent is never behind an ended one, and the row says how many of the hidden run', () => {
  // A workflow: forty agents in ten minutes, the five that run the oldest.
  const state = stateOf(Array.from({ length: 40 }, (_, i) => agent(`a${i}`, { role: `role${i}`, status: i < 5 ? 'running' : 'reported', since: NOW - (40 - i) * 10 * SEC })), {}, { history: [{ at: NOW, from: 'main', to: 'a1', label: 'Agent' }] });
  const shownIn = (rows) => rows.flatMap((row) => row.match(/^[▶✓] role(\d+)/)?.[1] ?? []).map(Number);
  // 93 × 50: 50 - 9 - 4 - 3 leaves the orders 32 rows under their title: ten of the running five, the newest 21, the fold.
  const kitchen = plain(state, 93, 50);
  assert.deepEqual(shownIn(kitchen), [0, 1, 2, 3, 4, ...Array.from({ length: 21 }, (_, i) => 19 + i)]);
  assert.ok(kitchen.includes('… +14 more'));
  assert.match(kitchen.at(-1), /→ role1/, 'the history\'s reserve is kept');
  // 71 × 24 is the counter: 19 rows, units in the same list and the idle ones the first to go.
  const counter = plain(state, 71, 24);
  assert.deepEqual(shownIn(counter), [0, 1, 2, 3, 4, ...Array.from({ length: 8 }, (_, i) => 32 + i)]);
  assert.equal(counter.at(-1), '… +31 more');
  const tight = draw(state, 71, 11);
  assert.deepEqual(shownIn(plainRows(tight)), [0, 1]);
  assert.deepEqual(tight.at(-1), [{ text: '… +42 more, 3 running', tone: 'plain' }]);
});

test('the history: when, who and what in columns, newest first, each time in the zone it fell in; it fills the rows left and no more', () => {
  const at = (h, m, s) => Date.UTC(2026, 9, 8, h, m, s);
  const state = stateOf([agent('a1', { role: 'omelette-coder-medium' }), agent('a2')], {}, {
    history: [
      { at: at(9, 4, 10), from: 'main', to: 'a1', label: 'Agent' },
      { at: at(9, 4, 40), from: 'a1', to: 'unit:grok', label: 'code_review' },
      { at: at(9, 4, 52), from: 'a1', to: 'main', label: 'report', ranMs: 42 * SEC },
      { at: at(9, 5, 40), from: 'main', to: 'helper@team', label: 'SendMessage' },
      { at: at(9, 5, 41), from: 'a2', to: 'main', label: 'report' },
    ],
  });
  const rows = draw(state, 71, 60, { tzOffsetAt: (when) => (when < at(9, 5, 0) ? -120 : -180) });
  assert.deepEqual(plainRows(rows).slice(-5), [
    '12:05:41  ← a2                 ✓ report',
    '12:05:40  → helper@team        SendMessage',
    '11:04:52  ← coder-medium       ✓ report in 0:42',
    '11:04:40  coder-medium → grok  code_review',
    '11:04:10  → coder-medium       Agent',
  ]);
  assert.deepEqual(rowWith(rows, 'report in').map((segment) => segment.tone), ['dim', 'plain', 'ok', 'dim']);
  const long = { ...golden(), history: Array.from({ length: 30 }, (_, i) => ({ ...golden().history[0], at: NOW - (30 - i) * SEC })) };
  for (const [columns, height] of [[71, 27], [71, 40], [45, 24], [45, 40]]) {
    const drawn = plain(long, columns, height);
    assert.equal(drawn.length, height);
    assert.match(drawn[drawn.findIndex((row) => row.startsWith('history')) + 1], /^09:05:59 /);
  }
});

test('the history says a run that failed or was stopped in its agents\' rows\' word and under their mark; the desktop\'s in the word alone', () => {
  const report = (outcome, ranMs) => ({ at: NOW, from: 'a1', to: 'main', label: 'report', ...(outcome && { outcome }), ...(ranMs && { ranMs }) });
  const state = stateOf([agent('a1')], {}, { history: [report('killed'), report('failed', 42 * SEC), report()] });
  const tail = (options) => draw(state, 71, 60, options).slice(-3);
  assert.deepEqual(plainRows(tail()).map((row) => row.slice(26)), ['✓ report', '✗ failed in 0:42', '· stopped']);
  assert.deepEqual(tail().map((row) => row.find((segment) => /[✓✗·]/.test(segment.text)).tone), ['ok', 'bad', 'dim']);
  assert.deepEqual(plainRows(tail({ isAscii: true })).map((row) => row.slice(26)), ['v report', 'x failed in 0:42', '. stopped']);
  assert.deepEqual(plainRows(historyRows(state, { columns: 60, count: 9 })).map((row) => row.split(' · ')[1]), ['report', 'failed', 'stopped']);
});

test('no row is wider than the pane and no pane taller than asked, at every width from 1 to 200, in both forms and both alphabets; the ASCII one holds printable ASCII alone', () => {
  const hostile = '\u001b[2J\u001b]0;pwned\u0007x\u202e.mjs';
  const flood = `a${'\u0301'.repeat(2000)}`;
  const long = Array.from({ length: 50 }, (_, i) => ({ at: NOW - i * SEC, from: 'a1', to: i % 2 ? 'unit:codex' : `${hostile}@team`, label: 'a_rather_long_tool_label_日本語' }));
  const states = [
    golden(),
    stateOf(),
    {
      ...golden(),
      usage: { contextPercent: 100, fiveHour: 100, sevenDay: 1e6 },
      history: long,
      nodes: [
        ...patch(patch(golden(), 'main', { model: `claude-fable\u0007-5-1`, effort: 'high\u009b', activity: hostile }), 'unit:grok', { activity: `日本語${hostile}`, callerId: 'a1', model: flood }).nodes,
        agent('a1', { role: `omelette-${hostile}`, activity: 'Edit 日本語のファイル名.mjs', model: `claude-${hostile}`, effort: 'hi\u001bgh', parentId: 'a2', effortFlag: { effort: hostile, expected: '高' } }),
        agent('a2', { role: '日本語のとても長い役割の名前', status: 'waiting', parentId: 'a1' }),
        agent('a3', { role: 'r'.repeat(200), status: 'reported', touched: `touched: .omelette/reports/${'日'.repeat(60)}.md — 2 files` }),
        agent('a4', { role: '☀\ufe0f coder', activity: flood, refusedAt: NOW }),
        agent('a5', { role: flood, status: 'reported', outcome: 'failed' }),
      ],
    },
  ];
  const forbidden = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
  for (const state of states) {
    for (let columns = 1; columns <= 200; columns++) {
      for (const height of [1, 6, 13, 24, 48]) {
        for (const isAscii of [false, true]) {
          for (const isCompact of [false, true]) {
            const rows = draw(state, columns, height, { isAscii, isCompact, animate: true });
            const where = `${columns}x${height} ascii=${isAscii} compact=${isCompact}`;
            assert.ok(rows.length <= height, `${where}: ${rows.length} rows`);
            for (const text of plainRows(rows)) {
              assert.ok(cells(text) <= columns, `${where}: ${cells(text)} cells: ${text}`);
              // `cut` keeps four code points a cell and one more, in each piece of a row.
              assert.ok([...text].length <= 5 * columns, `${where}: ${[...text].length} code points`);
              if (forbidden.test(text) || (isAscii && /[^\x20-\x7e]/.test(text))) assert.fail(`${where}: ${JSON.stringify(text)}`);
            }
          }
        }
      }
    }
  }
  const [, , state] = states;
  assert.ok(plain(state, 71, 60).some((row) => row.startsWith('▶ [2J]0;pwnedx.mjs')), 'what is left of a hostile role');
  assert.ok(plain(state, 71, 60, { isAscii: true }).some((row) => row.startsWith('o ??????')), 'a wide character is two cells in ASCII too');
});

test('a cut inside a row of several pieces ends in the ellipsis, wherever it falls, ~ in ASCII', () => {
  for (const [columns, want] of [[34, '● orchestrator  fable-5-2 · high …'], [33, '● orchestrator  fable-5-2 · high…'], [20, '● orchestrator  fab…']]) assert.equal(plain(golden(), columns)[3], want);
  assert.equal(plain(golden(), 20, 40, { isAscii: true })[3], '* orchestrator  fab~');
});

test('plainRows joins a row\'s segments and trims its right end', () => {
  assert.deepEqual(plainRows([[{ text: 'ab ', tone: 'plain' }, { text: 'c  ', tone: 'dim' }], []]), ['ab c', '']);
});

test('statusLine: running roles and units, with no time, at most 60 cells; nothing when nothing runs, another session\'s unit left out', () => {
  assert.equal(statusLine(golden()), 'fleet: coder-medium, reviewer, grok');
  assert.equal(statusLine(stateOf([agent('a1', { status: 'waiting' })], { codex: { status: 'running', callerId: 'other', activity: 'review' } })), undefined, 'neither the orchestrator nor a waiting agent is "running" here');
  const many = statusLine(stateOf(Array.from({ length: 12 }, (_, i) => agent(`role${i}`))));
  assert.ok(cells(many) <= 60 && many.startsWith('fleet: role0, role1') && many.endsWith('…'), many);
  assert.equal(statusLine(stateOf([agent('a1', { role: 'omelette-\u001b[2J\u202ex' })])), 'fleet: [2Jx');
});

test('cut keeps at most 4 × cells + 1 code points, so a role of zero-width marks cannot make the status line unbounded', () => {
  const flood = 'a' + '\u0301'.repeat(100_000);
  for (const width of [1, 3, 14, 60]) {
    const out = cut(flood, width);
    assert.ok([...out].length <= 4 * width + 1, `${width}: ${[...out].length} code points`);
    assert.ok(out.endsWith('…'), `${width}: a text past the bound is cut`);
  }
  assert.equal(cut('a\u0301\u0301\u0301\u0301', 1), 'a\u0301\u0301\u0301\u0301', 'five code points in one cell are within the bound');
  const line = statusLine(stateOf([agent('a1', { role: flood })]));
  assert.ok([...line].length <= 4 * 60 + 1, `${[...line].length} code points`);
});

test('historyRows, the desktop\'s one string a link: from → to · label, newest first, cut to the pane, cleaned, a forgotten role kept, an unknown target as written', () => {
  const state = {
    ...stateOf([agent('a1', { role: 'omelette-coder' })]),
    forgotten: [{ id: 'a7c0de01', role: 'omelette-tester' }],
    history: [
      { at: NOW, from: 'main', to: 'a1', label: 'Agent' },
      { at: NOW + SEC, from: 'a7c0de02', to: 'main', label: 'report', fromRole: 'omelette-planner' },
      { at: NOW + 2 * SEC, from: 'main', to: 'a7c0de01', label: 'SendMessage' },
      { at: NOW + 3 * SEC, from: 'a1', to: 'name\u001b]8;;x\u0007@team', label: 'Send\u2066Message' },
    ],
  };
  const rows = (options) => plainRows(historyRows(state, { columns: 60, count: 9, tzOffsetAt: () => -180, ...options }));
  assert.deepEqual(rows(), [
    '12:06:03 coder → name]8;;x@team · SendMessage',
    '12:06:02 orchestrator → tester · SendMessage',
    '12:06:01 planner → orchestrator · report',
    '12:06:00 orchestrator → coder · Agent',
  ]);
  assert.deepEqual(rows({ columns: 20, count: 1, isAscii: true }), ['12:06:03 coder -> n~']);
});
