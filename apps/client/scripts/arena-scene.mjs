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
// ratio), drawn at the panel's full width and anchored to its bottom edge. The text occupies roughly x < 2400, y < 950.
// Each part is placed by its left edge (x) and either its top (y) or its
// bottom edge (bottom), optionally with a uniform scale.
const SCENE_WIDTH = 4000;
const SCENE_HEIGHT = 1690;
const LAYOUT = {
  // Course: the finish corridor comes out of the forest on its left, the
  // radio controls are in the forest and the start gate sits at its right
  // edge. The forest is enlarged (uniformly) so it reaches the text column.
  forest: { x: 2380, y: 0, scale: 1.2 },
  radio: { x: 2950, y: 290 },
  finish: { x: 2380, y: 700 },
  start: { x: 3150, y: 640 },
  // Arena area along the bottom edge: entries, the arena, the IT centre and
  // the results next to the finish.
  entries: { x: 130, bottom: SCENE_HEIGHT - 30 },
  arena: { x: 760, bottom: SCENE_HEIGHT - 70 },
  it: { x: 1500, bottom: SCENE_HEIGHT - 20 },
  results: { x: 1960, bottom: SCENE_HEIGHT - 60 },
};

const translateFor = part => {
  const [bx, by, , bh] = SOURCE_BOXES[part];
  const place = LAYOUT[part];
  const scale = place.scale ?? 1;
  const dx = place.x - bx * scale;
  const dy =
    'y' in place ? place.y - by * scale : place.bottom - (by + bh) * scale;
  const translate = `translate(${Math.round(dx)} ${Math.round(dy)})`;
  return scale === 1 ? translate : `${translate} scale(${scale})`;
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
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}" class="arena-scene__svg" aria-hidden="true" focusable="false">`
);

// Orienteering course overprint (start triangle, control circles, finish
// double circle, connecting legs) from the start gate through both radio
// controls to the finish gate. Points are the gate/control positions inside
// each part (measured in the source drawing) moved with the layout.
const POINTS_IN_PART = {
  start: [160, 30],
  radio2: [412, 71],
  radio1: [72, 161],
  finish: [406, 449],
};
const pointOf = (part, offset) => [
  LAYOUT[part].x + offset[0],
  LAYOUT[part].y + offset[1],
];
const course = [
  pointOf('start', POINTS_IN_PART.start),
  pointOf('radio', POINTS_IN_PART.radio2),
  pointOf('radio', POINTS_IN_PART.radio1),
  pointOf('finish', POINTS_IN_PART.finish),
];
const R = 72;
const legs = [];
for (let index = 0; index < course.length - 1; index += 1) {
  // Legs stop at the symbol outlines, as on a printed map.
  const [x1, y1] = course[index];
  const [x2, y2] = course[index + 1];
  const length = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const gap = R + 20;
  legs.push(
    `M${Math.round(x1 + ux * gap)} ${Math.round(y1 + uy * gap)}L${Math.round(x2 - ux * gap)} ${Math.round(y2 - uy * gap)}`
  );
}
const [[sx, sy], c1, c2, [fx, fy]] = course;
const triangle = [0, 120, 240]
  .map(angle => {
    const rad = ((angle - 90) * Math.PI) / 180;
    return `${Math.round(sx + Math.cos(rad) * (R + 8))},${Math.round(sy + Math.sin(rad) * (R + 8))}`;
  })
  .join(' ');
const courseMarkup =
  '<g class="arena-scene__course">' +
  `<path class="arena-scene__legs" d="${legs.join('')}"/>` +
  `<polygon points="${triangle}"/>` +
  [c1, c2].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${R}"/>`).join('') +
  `<circle cx="${fx}" cy="${fy}" r="${R}"/><circle cx="${fx}" cy="${fy}" r="${R - 26}"/>` +
  '</g>';
// GPS live tracking: a runner dot follows the course from the start (phase 2
// of the 9.6 s loop) through the radio controls to the finish (phase 4), in
// step with the highlighted phases. SMIL keeps the motion on the course path;
// CSS hides it under reduced motion.
const runnerPath = `M${course.map(([x, y]) => `${x} ${y}`).join('L')}`;
const runnerMarkup =
  '<g class="arena-scene__runner">' +
  '<circle class="arena-scene__runner-halo" r="70"/>' +
  '<circle class="arena-scene__runner-dot" r="24"/>' +
  `<animateMotion dur="9.6s" repeatCount="indefinite" calcMode="linear" keyPoints="0;0;1;1" keyTimes="0;0.1667;0.6667;1" path="${runnerPath}"/>` +
  '<animate attributeName="opacity" dur="9.6s" repeatCount="indefinite" calcMode="discrete" values="0;1;0" keyTimes="0;0.1667;0.75"/>' +
  '</g>';
svg = svg.replace('</svg>', `${courseMarkup}${runnerMarkup}</svg>`);

writeFileSync(target, `${svg.trim()}\n`);
console.log(`Wrote ${target} (${Buffer.byteLength(svg)} bytes)`);
