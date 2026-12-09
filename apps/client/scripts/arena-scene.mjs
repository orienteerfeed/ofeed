// Builds the animated arena scene (src/pages/Home/arena-scene.svg) from the
// original hand-drawn illustration. Run from apps/client after the source
// drawing changes:
//   node scripts/arena-scene.mjs
//
// - strips the XML prolog, comments, ids and inline colours;
// - rounds coordinates to one decimal (the drawing is ~2500 units wide, so
//   this is invisible and halves the size);
// - tags each top-level group with a class for one race phase, and the radio
//   wave arcs with wave classes, so the scene can be animated with CSS;
// - re-composes the parts (each keeps its proportions) for the LIVE panel:
//   the top-left corner stays empty for the panel's text, the forest, radio
//   controls, start and finish fill the right side as one course, and the
//   arena with entries, IT centre and results sits on the bottom edge. The
//   bottom-frame trees and ground dots are left out.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(
  root,
  'public',
  'images',
  'illustrations',
  '2025_orienteerfeed_v03_all.svg'
);
const target = join(root, 'src', 'pages', 'Home', 'arena-scene.svg');

// Top-level groups of the source drawing, in document order.
const GROUP_CLASSES = new Map([
  ['', 'arena-scene__results'],
  ['design1', 'arena-scene__it'],
  ['design2', 'arena-scene__entries'],
  ['design3', 'arena-scene__start'],
  ['design4', 'arena-scene__radio'],
  ['design5', 'arena-scene__finish'],
  ['design6', 'arena-scene__arena'],
  ['design7', 'arena-scene__forest'],
]);

let svg = readFileSync(source, 'utf8').replace(/\r\n?/g, '\n');
svg = svg
  .replace(/<\?xml[^>]*>\s*/, '')
  .replace(/<!--[\s\S]*?-->\s*/g, '')
  .replace(/(\d+\.\d)\d+/g, '$1');

const groups = [
  ...svg.matchAll(/<g(?: id="([^"]*)")?(?: data-name="[^"]*")?>/g),
];
const seen = new Set();
for (const match of groups) {
  const id = match[1] ?? '';
  const className = GROUP_CLASSES.get(id);
  if (!className || seen.has(id)) continue;
  seen.add(id);
  svg = svg.replace(match[0], `<g class="${className}">`);
}
if (seen.size !== GROUP_CLASSES.size) {
  throw new Error(
    `Expected ${GROUP_CLASSES.size} scene groups, found ${seen.size}. ` +
      'Update GROUP_CLASSES for the new drawing.'
  );
}

// Each radio control is three wave arcs followed by the control itself.
svg = svg.replace(
  /(<g class="arena-scene__radio">)([\s\S]*?)(<\/g>)/,
  (_all, open, body, close) => {
    let index = 0;
    const tagged = body.replace(/<path/g, () => {
      const position = index % 4;
      index += 1;
      return position === 3
        ? '<path class="arena-scene__control"'
        : `<path class="arena-scene__wave arena-scene__wave--${position + 1}"`;
    });
    return `${open}${tagged}${close}`;
  }
);

// Bounding boxes of the parts in the source drawing (x, y, width, height),
// measured with getBBox(). Re-measure when the source drawing changes.
const SOURCE_BOXES = {
  results: [1231, 1172, 282, 222],
  it: [760, 1080, 351, 407],
  entries: [1641, 934, 521, 490],
  start: [1382, 367, 777, 556],
  radio: [668, 359, 450, 183],
  finish: [94, 631, 661, 830],
  arena: [896, 628, 670, 373],
  forest: [69, 40, 2365, 626],
};

// Panel composition: viewBox 0 0 4000 1690 (about the desktop panel's aspect
// ratio), anchored bottom-right. The text occupies roughly x < 2400, y < 950.
// Each part is placed by its left edge (x) and either its top (y) or its
// bottom edge (bottom).
const SCENE_WIDTH = 4000;
const SCENE_HEIGHT = 1690;
const LAYOUT = {
  // Course: the start gate sits at the forest edge, the radio controls are in
  // the forest and the finish corridor comes out of it on the right.
  forest: { x: 2450, y: 0 },
  radio: { x: 2900, y: 230 },
  start: { x: 2450, y: 470 },
  finish: { x: 3339, y: 600 },
  // Arena on the bottom edge, entries on its left, IT centre and results on
  // its right towards the finish.
  entries: { x: 640, bottom: SCENE_HEIGHT - 30 },
  arena: { x: 1260, bottom: SCENE_HEIGHT - 60 },
  it: { x: 2000, bottom: SCENE_HEIGHT - 20 },
  results: { x: 2460, bottom: SCENE_HEIGHT - 50 },
};

const translateFor = part => {
  const [bx, by, , bh] = SOURCE_BOXES[part];
  const place = LAYOUT[part];
  const dy = 'y' in place ? place.y - by : place.bottom - (by + bh);
  return `translate(${place.x - bx} ${dy})`;
};

for (const part of Object.keys(LAYOUT)) {
  svg = svg.replace(
    `<g class="arena-scene__${part}">`,
    `<g class="arena-scene__${part}" transform="${translateFor(part)}">`
  );
}

// Loose top-level paths (exactly two spaces of indentation in the source)
// are the bottom-frame trees and ground dots; the panel scene leaves them out.
svg = svg.replace(/^ {2}<path d="[^"]*"\/>\n/gm, '');

svg = svg.replace(
  /<svg[^>]*>/,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}" preserveAspectRatio="xMaxYMax meet" class="arena-scene__svg" aria-hidden="true" focusable="false">`
);

writeFileSync(target, `${svg.trim()}\n`);
console.log(`Wrote ${target} (${Buffer.byteLength(svg)} bytes)`);
