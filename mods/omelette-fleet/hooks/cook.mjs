/**
 * omelette-fleet :: mods/omelette-fleet/hooks/cook.mjs
 * The kitchen's cook and its fire: an egg drawn for this project — in its shell
 * before the first order, in a pan while the fleet works or waits, on a plate
 * once the work is done. On the terminal it is 20 × 16 pixels, two to a cell as
 * half blocks; without colour it is line art, and in a short pane a face in one
 * line. The phrase beside it says the same in words. Pure, no imports.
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
