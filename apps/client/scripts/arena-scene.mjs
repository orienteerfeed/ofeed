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
  finish: { x: 2380, y: 800 },
  start: { x: 3150, y: 760 },
  // Arena area along the bottom edge: entries, the arena with the results
  // screen above it, and the IT centre.
  entries: { x: 130, bottom: SCENE_HEIGHT - 30 },
  arena: { x: 760, bottom: SCENE_HEIGHT - 70 },
  it: { x: 1500, bottom: SCENE_HEIGHT - 20 },
  results: { x: 960, bottom: 1230 },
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
// controls and the run-in control to the finish gate; the last leg runs
// along the centre of the finish corridor. Points are the gate/control positions inside
// each part (measured in the source drawing) moved with the layout.
const POINTS_IN_PART = {
  start: [160, 30],
  // Centres of the two control prisms in the radio part.
  radio2: [395, 63],
  radio1: [57, 144],
};
// Centre line of the fenced finish corridor in the finish part, from the last
// control at its entry to the finish gate (measured on the source drawing).
const FINISH_CORRIDOR = [
  // Last control: the control flag drawn at the corridor entry.
  [283, 77],
  [258, 112],
  [188, 192],
  [148, 262],
  [168, 332],
  [238, 392],
  [338, 442],
  [408, 492],
];
const pointOf = (part, offset) => [
  LAYOUT[part].x + offset[0],
  LAYOUT[part].y + offset[1],
];
const corridor = FINISH_CORRIDOR.map(offset => pointOf('finish', offset));
const course = [
  pointOf('start', POINTS_IN_PART.start),
  pointOf('radio', POINTS_IN_PART.radio2),
  pointOf('radio', POINTS_IN_PART.radio1),
  corridor[0],
  corridor.at(-1),
];
const R = 72;
const legs = [];
// Straight legs stop at the symbol outlines, as on a printed map.
const trim = ([x1, y1], [x2, y2], startGap, endGap) => {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  return [
    [Math.round(x1 + ux * startGap), Math.round(y1 + uy * startGap)],
    [Math.round(x2 - ux * endGap), Math.round(y2 - uy * endGap)],
  ];
};
const GAP = R + 20;
// Cuts a polyline by arc length at both ends.
const trimPolyline = (points, startGap, endGap) => {
  const cut = (line, gap) => {
    let remaining = gap;
    for (let index = 0; index < line.length - 1; index += 1) {
      const [x1, y1] = line[index];
      const [x2, y2] = line[index + 1];
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (remaining < length) {
        const t = remaining / length;
        return [
          [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t],
          ...line.slice(index + 1),
        ];
      }
      remaining -= length;
    }
    return line.slice(-1);
  };
  return cut(cut(points, startGap).reverse(), endGap).reverse();
};

// Solid straight legs from the start to the run-in control; from there the
// dashed marked route follows the centre of the finish corridor.
for (let index = 0; index < course.length - 2; index += 1) {
  const [a, b] = trim(course[index], course[index + 1], GAP, GAP);
  legs.push(`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`);
}
const runIn = trimPolyline(corridor, GAP, GAP)
  .map(
    ([x, y], index) => `${index ? 'L' : 'M'}${Math.round(x)} ${Math.round(y)}`
  )
  .join('');
const [[sx, sy], ...rest] = course;
const controls = rest.slice(0, -1);
const [fx, fy] = course.at(-1);
const triangle = [0, 120, 240]
  .map(angle => {
    const rad = ((angle - 90) * Math.PI) / 180;
    return `${Math.round(sx + Math.cos(rad) * (R + 8))},${Math.round(sy + Math.sin(rad) * (R + 8))}`;
  })
  .join(' ');
// Control numbers beside the circles, on the side facing away from the legs
// (as printed on a map). Neighbours of control N are course points N-1 and
// N+1; for the run-in control the next point is along the corridor.
const unit = ([x, y]) => {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
};
const controlNumbers = controls
  .map(([x, y], index) => {
    const previous = course[index];
    const next =
      index === controls.length - 1 ? corridor[2] : course[index + 2];
    const toPrevious = unit([previous[0] - x, previous[1] - y]);
    const toNext = unit([next[0] - x, next[1] - y]);
    let away = [-(toPrevious[0] + toNext[0]), -(toPrevious[1] + toNext[1])];
    if (Math.hypot(...away) < 0.3) {
      // Legs nearly opposite: use the perpendicular pointing up.
      away = [toNext[1], -toNext[0]];
      if (away[1] > 0) away = [-away[0], -away[1]];
    }
    const [ux, uy] = unit(away);
    const distance = R + 75;
    return `<text class="arena-scene__control-number" x="${Math.round(x + ux * distance)}" y="${Math.round(y + uy * distance)}" text-anchor="middle" dominant-baseline="central">${index + 1}</text>`;
  })
  .join('');
const courseMarkup =
  '<g class="arena-scene__course">' +
  `<path class="arena-scene__legs" d="${legs.join('')}"/>` +
  `<path class="arena-scene__route" d="${runIn}"/>` +
  `<polygon points="${triangle}"/>` +
  controls.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${R}"/>`).join('') +
  `<circle cx="${fx}" cy="${fy}" r="${R}"/><circle cx="${fx}" cy="${fy}" r="${R - 26}"/>` +
  controlNumbers +
  '</g>';
// GPS live tracking. Runners start at a fixed interval in an endless loop.
// Each one follows its own wandering GPS trace (deterministic noise) that
// passes exactly through every control and then runs the same line through
// the finish corridor, and a split bubble (loss "+" or
// gain "−" against the leader) pops up at each control and at the finish.
// SMIL moves the runners along their traces; CSS hides everything under
// reduced motion.
const LOOP_SECONDS = 12;
const START_INTERVAL_SECONDS = 3;
const RUNNERS = [
  { seed: 11, run: 7.2, splits: ['+0:04', '−0:06', '+0:03', '+0:09'] },
  { seed: 23, run: 6.6, splits: ['−0:03', '−0:08', '−0:10', '−0:12'] },
  { seed: 37, run: 8.0, splits: ['+0:11', '+0:15', '+0:22', '+0:27'] },
  { seed: 53, run: 7.6, splits: ['+0:02', '−0:01', '+0:01', '+0:05'] },
];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Points of one GPS trace: wobble perpendicular to each leg, zero at the
// controls so the trace always hits them.
function tracePoints(seed) {
  const random = rng(seed);
  // Free running from the start to the last control at the corridor entry;
  // everyone then follows the same corridor line to the finish.
  const waypoints = course.slice(0, -1);
  const points = [waypoints[0]];
  for (let leg = 0; leg < waypoints.length - 1; leg += 1) {
    const [x1, y1] = waypoints[leg];
    const [x2, y2] = waypoints[leg + 1];
    const length = Math.hypot(x2 - x1, y2 - y1);
    const nx = -(y2 - y1) / length;
    const ny = (x2 - x1) / length;
    const steps = Math.max(3, Math.round(length / 110));
    const sweep = (random() * 2 - 1) * Math.min(130, length * 0.16);
    for (let step = 1; step < steps; step += 1) {
      const t = step / steps;
      const envelope = Math.sin(Math.PI * t);
      const offset = (sweep + (random() * 2 - 1) * 45) * envelope;
      points.push([
        x1 + (x2 - x1) * t + nx * offset,
        y1 + (y2 - y1) * t + ny * offset,
      ]);
    }
    points.push(waypoints[leg + 1]);
  }
  return [...points, ...corridor.slice(1)];
}

// Catmull-Rom spline through the points as cubic Béziers.
function smoothSegments(points) {
  const at = index => points[Math.max(0, Math.min(points.length - 1, index))];
  const segments = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = at(index - 1);
    const p1 = at(index);
    const p2 = at(index + 1);
    const p3 = at(index + 2);
    segments.push([
      p1,
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ]);
  }
  return segments;
}

function bezierLength([p0, c1, c2, p3]) {
  let length = 0;
  let previous = p0;
  for (let step = 1; step <= 24; step += 1) {
    const t = step / 24;
    const u = 1 - t;
    const point = [0, 1].map(
      axis =>
        u * u * u * p0[axis] +
        3 * u * u * t * c1[axis] +
        3 * u * t * t * c2[axis] +
        t * t * t * p3[axis]
    );
    length += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
    previous = point;
  }
  return length;
}

const round = value => Math.round(value);
const fraction = value => Number(value.toFixed(4));

const tracking = RUNNERS.map((runner, index) => {
  const points = tracePoints(runner.seed);
  const segments = smoothSegments(points);
  const path =
    `M${round(points[0][0])} ${round(points[0][1])}` +
    segments
      .map(
        ([, c1, c2, p]) =>
          `C${round(c1[0])} ${round(c1[1])} ${round(c2[0])} ${round(c2[1])} ${round(p[0])} ${round(p[1])}`
      )
      .join('');
  const lengths = segments.map(bezierLength);
  const total = lengths.reduce((sum, value) => sum + value, 0);
  const runFraction = runner.run / LOOP_SECONDS;
  const begin = `-${index * START_INTERVAL_SECONDS}s`;
  const timing = `dur="${LOOP_SECONDS}s" begin="${begin}" repeatCount="indefinite"`;

  // Times at which the runner reaches each control and the finish.
  const arrivals = [];
  let travelled = 0;
  for (let segment = 0; segment < segments.length; segment += 1) {
    travelled += lengths[segment];
    const end = segments[segment][3];
    if (course.slice(1).some(([x, y]) => x === end[0] && y === end[1])) {
      arrivals.push(fraction((travelled / total) * runFraction));
    }
  }

  const runnerMarkup =
    `<g class="arena-scene__runner arena-scene__runner--${index + 1}" opacity="0">` +
    '<circle class="arena-scene__runner-halo" r="62"/>' +
    '<circle class="arena-scene__runner-dot" r="22"/>' +
    `<animateMotion ${timing} calcMode="linear" keyPoints="0;1;1" keyTimes="0;${fraction(runFraction)};1" path="${path}"/>` +
    `<animate attributeName="opacity" ${timing} calcMode="discrete" values="1;0" keyTimes="0;${fraction(runFraction + 0.02)}"/>` +
    '</g>';

  const bubbles = arrivals
    .map((arrival, control) => {
      const [x, y] = course[control + 1];
      const split = runner.splits[control];
      const kind = split.startsWith('+') ? 'loss' : 'gain';
      // Above the control, or below it near the top edge (which can be clipped).
      const shown = Math.min(arrival + 0.12, 0.999);
      return (
        `<g class="arena-scene__split arena-scene__split--${kind}" opacity="0" transform="translate(${x + 120} ${y < 600 ? y + 130 : y - 120})">` +
        '<rect x="-135" y="-52" width="270" height="104" rx="52"/>' +
        `<text text-anchor="middle" dominant-baseline="central">${split}</text>` +
        `<animate attributeName="opacity" ${timing} calcMode="discrete" values="0;1;0" keyTimes="0;${arrival};${fraction(shown)}"/>` +
        '</g>'
      );
    })
    .join('');

  return runnerMarkup + bubbles;
}).join('');

svg = svg.replace(
  '</svg>',
  `${courseMarkup}<g class="arena-scene__tracking">${tracking}</g></svg>`
);

writeFileSync(target, `${svg.trim()}\n`);
console.log(`Wrote ${target} (${Buffer.byteLength(svg)} bytes)`);
