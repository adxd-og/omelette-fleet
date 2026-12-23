/**
 * omelette-fleet :: mods/omelette-fleet/hooks/cook.mjs
 * The kitchen's cook and its fire: an egg drawn for this project — in its shell
 * before the first order, in a pan while the fleet works or waits, on a plate
 * once the work is done. On the terminal it is 20 × 16 pixels, two to a cell as
 * half blocks; without colour it is line art, and in a short pane a face in one
 * line. On the desktop it is the same egg in curves, 160 × 140 px, whose classes
 * name the motion svg.mjs gives them. The phrase beside it says the same in
 * words. Pure, no imports.
 */

/** @import { Mood } from './facts.mjs' */
/** @import { Canvas } from './layout.mjs' */

/** The picture's place, in cells. */
export const COOK_ROWS = 8;
const COOK_CELLS = 20;
/** The frames of a mood's picture and of the fire. */
export const FRAMES = 4;

/** What a sprite's letters are painted in; '.' is nothing. */
const PALETTE = Object.freeze({
  o: '#7a5230', // the outline
  w: '#fdf8ec', // the white, and its shade
  s: '#e2d5ba',
  y: '#f8b830', // the yolk, its light and its shade
  Y: '#ffd968',
  u: '#e39a26',
  n: '#b8773a', // the white's edge when worried
  k: '#3b2717', // eyes and mouth, and the eyes' white
  W: '#ffffff',
  p: '#f0855f', // the cheeks
  D: '#8b939f', // the pan
  d: '#5b626d',
  P: '#d9e0e7', // the plate
  Q: '#a3b1bf',
  f: '#f06a1a', // the fire
  F: '#ffc845',
  b: '#4fb3ea', // a drop of sweat
  z: '#98a0ab', // a snore
  x: '#ffcf4d', // a star
});

const YOLK_TOP = ['.....oooooo.....', '...ooYYyyyyoo...', '..oYYyyyyyyyyo..'];
/** Brows, eyes, cheeks and mouth, by expression. */
const EXPRESSIONS = Object.freeze({
  open: ['..oYykyyyykyyo..', '..oyykyyyykyyo..', '..oypyyyyyypyo..', '..oyyykyykyyyo..', '.owuyyykkyyyuwo.'],
  aside: ['..oYyykyyyykyo..', '..oyyykyyyykyo..', '..oypyyyyyypyo..', '..oyyyykyykyyo..', '.owuyyyykkyyuwo.'],
  worried: ['..oyWWyyyyWWyo..', '..oyWkyyyykWyo..', '..oyyyyyyyyyyo..', '..oyyyykkyyyyo..', '.onuyykyykyyuno.'],
  glad: ['..oYykyyyykyyo..', '..oykykyykykyo..', '..oppyyyyyyppo..', '..oyyykkkkyyyo..', '.owuyyykkyyyuwo.'],
});
/** Under the face of an egg that hops: the row its white leaves. */
const HOP = ['.owuyyyyyyyyuwo.'];
const WHITE = ['owwwuuyyyyuuwwwo', '.osswwwwwwwwsso.'];
const SHELL = [
  '......oooo......',
  '....oowwwwoo....',
  '...owWWwwwwwo...',
  '...oWWwwwwwwo...',
  '..owWwwwwwwwwo..',
  '..owwwwwwwwwwo..',
  '..owkkkwwkkkwo..',
  '..owpwwkkwwpwo..',
  '...oswwwwwwso...',
  '....osssssso....',
];
const PAN = ['DDDDDDDDDDDDDDDDdddd', '.dddddddddddddd.'];
const PLATE = ['PPPPPPPPPPPPPPPP', '...QQQQQQQQQQ...'];
const FLAMES = Object.freeze([
  ['...f...f...f....', '..fF..fFf..Ff...', '..FF..FFF..FF...'],
  ['..f.....f...f...', '..Ff..fFf..fF...', '..FF..FFF..FF...'],
]);
const STAR = ['.x.', 'xxx', '.x.'];
const DROP = ['.b', 'bb', 'bb'];
const SNORE = ['zzzz', '..z.', '.z..', 'zzzz'];

/** `sprite` with `part` laid over it, its top-left pixel at (`x`, `y`); what falls outside is dropped. */
function over(sprite, part, x, y) {
  const grid = sprite.map((row) => [...row]);
  part.forEach((row, dy) => [...row].forEach((letter, dx) => {
    if (letter !== '.' && grid[y + dy]?.[x + dx] !== undefined) grid[y + dy][x + dx] = letter;
  }));
  return grid.map((row) => row.join(''));
}

const EMPTY = Array.from({ length: 2 * COOK_ROWS }, () => '.'.repeat(COOK_CELLS));
const egg = (expression) => over(over(EMPTY, [...YOLK_TOP, ...EXPRESSIONS[expression]], 0, 1), WHITE, 0, 9);
const hopping = (expression) => over(over(EMPTY, [...YOLK_TOP, ...EXPRESSIONS[expression], ...HOP], 0, 0), WHITE, 0, 9);
const inPan = (body) => over(body, PAN, 0, 11);
const onFire = (body, flames) => over(inPan(body), FLAMES[flames], 0, 13);
const onPlate = (body) => over(body, PLATE, 0, 11);

const SHELLED = inPan(over(EMPTY, SHELL, 0, 1));
const PROUD = onPlate(egg('glad'));
const AT_REST = onPlate(egg('open'));

/** Each mood's four frames. */
const SPRITES = Object.freeze({
  worried: [onFire(over(egg('worried'), DROP, 16, 1), 0), onFire(over(egg('worried'), DROP, 16, 1), 1), onFire(over(egg('worried'), DROP, 16, 3), 0), onFire(over(egg('worried'), DROP, 16, 3), 1)],
  cooking: [onFire(egg('open'), 0), onFire(hopping('open'), 1), onFire(egg('aside'), 0), onFire(egg('aside'), 1)],
  happy: [over(PROUD, STAR, 16, 1), over(PROUD, STAR, 16, 1), over(PROUD, STAR, 17, 5), over(PROUD, STAR, 17, 5)],
  waiting: [inPan(egg('open')), inPan(egg('open')), inPan(egg('aside')), inPan(egg('aside'))],
  resting: [AT_REST, AT_REST, AT_REST, AT_REST],
  asleep: [over(SHELLED, SNORE, 15, 5), over(SHELLED, SNORE, 15, 4), over(SHELLED, SNORE, 16, 1), over(SHELLED, SNORE, 16, 0)],
});

const EGG_ART = ['      ___', '    / o o \\', '   |   u   |', ' _(_________)_'];
const PAN_ART = [' \\___________/====', '  \\_________/'];
const PLATE_ART = [' \\___________/', '    -------'];
/** The cook without colour (`NO_COLOR`, `TERM=dumb`): printable ASCII, one picture a mood. */
const LINE_ART = Object.freeze({
  worried: ["      ___    '", "    / O O \\  '", '   |   ~   |', ' _(_________)_', ...PAN_ART, '   ^^^^^^^^^'],
  cooking: [...EGG_ART, ...PAN_ART, '   ^ ^ ^ ^ ^'],
  happy: ['      ___     *', '    / ^ ^ \\', '   |  \\_/  |  *', ' _(_________)_', ...PLATE_ART],
  waiting: [...EGG_ART, ...PAN_ART],
  resting: ['      ___', '    / o o \\', '   |   -   |', ' _(_________)_', ...PLATE_ART],
  asleep: ['      ___     z', '     /   \\  z', '    | - - |', '     \\_o_/', ...PAN_ART],
});

/** The cook in one line, for a pane too small for its picture. */
export const FACES = Object.freeze({ worried: '(O_O)!', cooking: '(o.o)~', happy: '(^.^)*', waiting: '(o.o)..', resting: '(o.o)', asleep: '(-.-)z' });

/**
 * Draws the cook in `mood` with its top-left cell at (`y`, `x`).
 * @param {Canvas} canvas
 * @param {number} y
 * @param {number} x
 * @param {Mood} mood
 * @param {number} frame
 */
export function drawCook(canvas, y, x, mood, frame) {
  if (canvas.isAscii) {
    LINE_ART[mood].forEach((line, i) => canvas.put(y + i, x, line));
    return;
  }
  const sprite = SPRITES[mood][frame % FRAMES];
  for (let row = 0; row < COOK_ROWS; row++) {
    for (let col = 0; col < COOK_CELLS; col++) {
      canvas.pixels(y + row, x + col, PALETTE[sprite[2 * row][col]], PALETTE[sprite[2 * row + 1][col]]);
    }
  }
}

/** A tongue of the burners' fire is three cells and a gap. */
const TONGUE = 4;
const FIRE_ART = ['^v^ ', 'v^v '];

/**
 * Draws a burner's fire in one row, `width` cells from (`y`, `x`): tongues that
 * take turns to flare from frame to frame, in the colours of the cook's own.
 * @param {Canvas} canvas
 * @param {number} y
 * @param {number} x
 * @param {number} width
 * @param {number} frame
 */
export function drawFire(canvas, y, x, width, frame) {
  const count = Math.floor((width + 1) / TONGUE);
  const left = x + Math.floor((width - (count * TONGUE - 1)) / 2);
  if (canvas.isAscii) {
    canvas.put(y, left, FIRE_ART[frame % 2].repeat(count).trimEnd());
    return;
  }
  for (let i = 0; i < count; i++) {
    const at = left + i * TONGUE;
    const isFlaring = (i + frame) % 2 === 0;
    canvas.pixels(y, at, undefined, PALETTE.f);
    canvas.pixels(y, at + 1, isFlaring ? PALETTE.f : undefined, PALETTE.F);
    canvas.pixels(y, at + 2, undefined, PALETTE.f);
  }
}

// ---------------------------------------------------------------------------
// The desktop's: SVG markup of numbers and constants alone, nothing of the state in it

/** What the curves need besides the palette: the yolk's light, the pan's handle, an open mouth, the white's edge when worried. */
const LIGHT = '#ffe08a';
const HANDLE = '#4d545e';
const MOUTH = '#a83a2a';
const WORRIED_EDGE = '#a8622c';

const PAN_HANDLE = `<rect x="112" y="97" width="46" height="9" rx="4.5" fill="${HANDLE}"/>`;
const PAN_BOWL = `<path d="M8 100H122L113 121Q111 126 105 126H25Q19 126 17 121Z" fill="${PALETTE.d}"/><rect x="3" y="95" width="124" height="8" rx="4" fill="${PALETTE.D}"/>`;
const PLATE_SVG = `<path d="M22 104H108Q100 116 84 117H46Q30 116 22 104Z" fill="${PALETTE.Q}"/><rect x="2" y="97" width="126" height="8" rx="4" fill="${PALETTE.P}"/>`;
const YOLK_SVG = `<path d="M65 24C86 24 98 42 98 60C98 79 84 88 65 88C46 88 32 79 32 60C32 42 44 24 65 24Z" fill="${PALETTE.y}" stroke="${PALETTE.o}" stroke-width="2"/><path d="M42 50C44 38 52 32 60 31" fill="none" stroke="${LIGHT}" stroke-width="5" stroke-linecap="round"/>`;
const SHELL_SVG = `<path d="M65 22C84 22 99 50 99 68C99 87 84 97 65 97C46 97 31 87 31 68C31 50 46 22 65 22Z" fill="${PALETTE.w}" stroke="${PALETTE.o}" stroke-width="2"/><path d="M43 56C46 44 52 36 59 33" fill="none" stroke="${PALETTE.W}" stroke-width="5" stroke-linecap="round"/>`;

const whiteSvg = (edge) => `<path d="M10 90C6 78 24 76 32 80C44 72 86 72 98 80C108 75 124 79 120 90C117 99 100 98 90 97H38C28 98 13 100 10 90Z" fill="${PALETTE.w}" stroke="${edge}" stroke-width="2"/>`;
const cheeksSvg = (y) => `<ellipse cx="45" cy="${y}" rx="5" ry="3.2" fill="${PALETTE.p}"/><ellipse cx="85" cy="${y}" rx="5" ry="3.2" fill="${PALETTE.p}"/>`;
const strokeSvg = (d) => `<path d="${d}" fill="none" stroke="${PALETTE.k}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const eyesSvg = (r) => `<circle cx="53" cy="60" r="${r}" fill="${PALETTE.k}"/><circle cx="77" cy="60" r="${r}" fill="${PALETTE.k}"/>`;
const wideEyeSvg = (x, pupilX) => `<circle cx="${x}" cy="61" r="5.5" fill="${PALETTE.W}" stroke="${PALETTE.k}" stroke-width="1.6"/><circle cx="${pupilX}" cy="62" r="2.2" fill="${PALETTE.k}"/>`;
const SMILE = strokeSvg('M60 68q5 5 10 0');

/** One tongue of fire, 11 px wide and 17 high, its foot at (`x`, `y`); every other one flares while its neighbours sink. */
const flameSvg = (x, y, i) => `<g class="${i % 2 === 0 ? 'flare' : 'flare-late'}"><path d="M${x} ${y}q-8 -1 -6 -8q2 -4 5 -9q1 5 4 6q3 3 2 7q-1 4 -5 4z" fill="${PALETTE.f}"/><path d="M${x} ${y}q-3.5 -0.5 -2.5 -4l2.5 -4l2.5 4q1 3.5 -2.5 4z" fill="${PALETTE.F}"/></g>`;
const PAN_FIRE = [22, 43, 65, 87, 108].map((x, i) => flameSvg(x, 137, i)).join('');

const DROP_SVG = `<path class="drip" d="M108 34q-7 10 0 13q7 -3 0 -13z" fill="${PALETTE.b}"/>`;
const STARS_SVG = `<g class="pulse" fill="${PALETTE.x}"><path d="M116 22l2.5 7l7 2.5l-7 2.5l-2.5 7l-2.5 -7l-7 -2.5l7 -2.5z"/><path d="M16 40l1.6 4.4l4.4 1.6l-4.4 1.6l-1.6 4.4l-1.6 -4.4l-4.4 -1.6l4.4 -1.6z"/></g>`;
const SNORE_SVG = `<g fill="${PALETTE.z}" font-weight="700"><text class="snore" x="106" y="44" font-size="15">z</text><text class="snore-late" x="118" y="28" font-size="20">z</text></g>`;

const friedSvg = (face, motion = '') => `${whiteSvg(PALETTE.o)}<g${motion ? ` class="${motion}"` : ''}>${YOLK_SVG}${cheeksSvg(69)}${face}</g>`;

/** Each mood's picture; its fire, its dish and its face are the terminal's. */
const PICTURES = Object.freeze({
  worried: `${PAN_HANDLE}${PAN_BOWL}${PAN_FIRE}${whiteSvg(WORRIED_EDGE)}<g class="shake">${YOLK_SVG}${strokeSvg('M44 53l11 -6M86 53l-11 -6')}${wideEyeSvg(53, 54)}${wideEyeSvg(77, 76)}${strokeSvg('M56 75q3 -4 6 0t6 0t6 0')}</g>${DROP_SVG}`,
  cooking: `${PAN_HANDLE}${PAN_BOWL}${PAN_FIRE}${friedSvg(eyesSvg(3.6) + SMILE, 'bob')}`,
  happy: `${PLATE_SVG}${friedSvg(`${strokeSvg('M47 62l6 -6l6 6M71 62l6 -6l6 6')}<path d="M57 67q8 11 16 0z" fill="${MOUTH}" stroke="${PALETTE.k}" stroke-width="2.2" stroke-linejoin="round"/>`)}${STARS_SVG}`,
  waiting: `${PAN_HANDLE}${PAN_BOWL}${friedSvg(`<g class="glance">${eyesSvg(3.6)}</g>${SMILE}`)}`,
  resting: `${PLATE_SVG}${friedSvg(eyesSvg(3.4) + strokeSvg('M61 70h8'))}`,
  // The shell sits in the pan, behind its rim.
  asleep: `${PAN_HANDLE}${SHELL_SVG}${strokeSvg('M46 66q5.5 5 11 0M73 66q5.5 5 11 0')}${cheeksSvg(76)}<circle cx="65" cy="77" r="2.3" fill="${PALETTE.k}"/>${PAN_BOWL}${SNORE_SVG}`,
});

/**
 * The cook in `mood` for the desktop, its top-left corner at (`x`, `y`) px.
 * @param {number} x
 * @param {number} y
 * @param {Mood} mood
 * @returns {string}
 */
export function cookSvg(x, y, mood) {
  return `<g transform="translate(${x} ${y})">${PICTURES[mood]}</g>`;
}

/**
 * A burner's fire for the desktop: four tongues over `width` px from `x`, their feet at `y`.
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @returns {string}
 */
export function fireSvg(x, y, width) {
  return [0.2, 0.4, 0.6, 0.8].map((part, i) => flameSvg(Math.round(x + part * width), y, i)).join('');
}
