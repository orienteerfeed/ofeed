/**
 * Deterministic event cover: contour lines derived from the event id.
 * Mirrors docs/design/tools/cover-placeholder.mjs (AC-03): FNV-1a seeds
 * mulberry32; centre, stretch, rotation, three harmonics and line spacing
 * come from the seed; every fifth line is an index contour.
 */

export const COVER_WIDTH = 660;
export const COVER_HEIGHT = 300;

export interface ContourPath {
  d: string;
  index: boolean;
}

export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map<string, ContourPath[]>();

export function buildContours(id: string): ContourPath[] {
  const cached = cache.get(id);
  if (cached) return cached;

  const rnd = mulberry32(fnv1a(id));
  const range = (min: number, max: number) => min + (max - min) * rnd();
  const cx = range(0.15, 0.85) * COVER_WIDTH;
  const cy = range(0.1, 0.9) * COVER_HEIGHT;
  const stretch = range(1.3, 2.0);
  const rot = range(0, Math.PI);
  const harmonics = [2, 3, 5].map(k => ({
    k,
    amp: range(0.04, 0.13),
    phase: range(0, Math.PI * 2),
  }));
  const step = range(13, 18);
  const r0 = range(6, 14);
  const count = Math.ceil(Math.hypot(COVER_WIDTH, COVER_HEIGHT) / step) + 2;
  const samples = 120;
  const cosRot = Math.cos(rot);
  const sinRot = Math.sin(rot);

  const paths: ContourPath[] = [];
  for (let i = 0; i < count; i += 1) {
    const r = r0 + i * step;
    const points: string[] = [];
    for (let s = 0; s < samples; s += 1) {
      const t = (s / samples) * Math.PI * 2;
      let f = 1;
      for (const h of harmonics) {
        f += h.amp * Math.sin(h.k * t + h.phase + i * 0.03);
      }
      const x0 = Math.cos(t) * r * f * stretch;
      const y0 = Math.sin(t) * r * f;
      const x = cx + x0 * cosRot - y0 * sinRot;
      const y = cy + x0 * sinRot + y0 * cosRot;
      points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    paths.push({ d: `M${points.join('L')}Z`, index: i % 5 === 4 });
  }

  cache.set(id, paths);
  return paths;
}
