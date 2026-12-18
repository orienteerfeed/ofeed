// Deterministic event cover placeholder: event id -> contour lines.
// Usage: node cover.mjs <outDir> <seed> [<seed> ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 660;
const H = 300;

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildContours(id) {
  const rnd = mulberry32(fnv1a(id));
  const range = (a, b) => a + (b - a) * rnd();
  const cx = range(0.15, 0.85) * W;
  const cy = range(0.1, 0.9) * H;
  const stretch = range(1.3, 2.0);
  const rot = range(0, Math.PI);
  const harmonics = [2, 3, 5].map((k) => ({
    k,
    amp: range(0.04, 0.13),
    phase: range(0, Math.PI * 2),
  }));
  const step = range(13, 18);
  const r0 = range(6, 14);
  const count = Math.ceil(Math.hypot(W, H) / step) + 2;
  const paths = [];
  for (let i = 0; i < count; i += 1) {
    const r = r0 + i * step;
    const pts = [];
    const n = 120;
    for (let s = 0; s < n; s += 1) {
      const t = (s / n) * Math.PI * 2;
      let f = 1;
      for (const h of harmonics) f += h.amp * Math.sin(h.k * t + h.phase + i * 0.03);
      const x0 = Math.cos(t) * r * f * stretch;
      const y0 = Math.sin(t) * r * f;
      const x = cx + x0 * Math.cos(rot) - y0 * Math.sin(rot);
      const y = cy + x0 * Math.sin(rot) + y0 * Math.cos(rot);
      pts.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    paths.push({ d: `M${pts.join('L')}Z`, index: i % 5 === 4 });
  }
  return paths;
}

const THEMES = {
  light: { bg: '#F4F3F1', line: '#5A5E63', minor: 0.2, major: 0.38 },
  dark: { bg: '#17181B', line: '#A7ABB1', minor: 0.16, major: 0.3 },
};

export function coverSvg(id, theme) {
  const c = THEMES[theme];
  const lines = buildContours(id)
    .map(
      (p) =>
        `<path d="${p.d}" fill="none" stroke="${c.line}" stroke-opacity="${p.index ? c.major : c.minor}" stroke-width="${p.index ? 2.4 : 1.4}"/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${c.bg}"/>${lines}</svg>`;
}

const [outDir, ...seeds] = process.argv.slice(2);
if (outDir) {
  mkdirSync(outDir, { recursive: true });
  for (const seed of seeds) {
    for (const theme of Object.keys(THEMES)) {
      writeFileSync(join(outDir, `cover-${seed}-${theme}.svg`), coverSvg(seed, theme));
    }
  }
}
