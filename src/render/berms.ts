/**
 * The bound of a field's piece as a low, uneven berm of earth and grass: each run of the bound's
 * pieces (art/placement.ts `fieldEdgeLayout`) becomes one strip that follows the outline, low and wide
 * in section, rising from the ground over soft shoulders to a broad top whose height wanders along it,
 * and runs out low and narrow at its two ends, so nothing in it reads as a row of like pieces, a log,
 * a tube or a kerb. Its surface is broken, in the ground's own tones: the meadow's grass, lighter and
 * darker, with the field's earth showing through in patches along its length and at its foot, and dry
 * tufts. The renderer sets stones in it in small clumps (objects.ts). Its height stays below the knee
 * (BERM_HEIGHT). Before the third round of step 24 it was a rounded crest of one olive tone.
 */

import { BufferGeometry, Color, Float32BufferAttribute } from 'three';
import { valueNoise } from '../art/noise.ts';
import { BERM_HEIGHT } from '../art/placement.ts';
import type { EdgePiece } from '../art/placement.ts';
import { tone } from './standins.ts';

/** Across a berm: where each of its vertices lies (−1 to 1 of its half width) and how high (a share of its crest). */
const ACROSS = [-1, -0.7, -0.38, 0, 0.38, 0.7, 1] as const;
const RISE = [0, 0.26, 0.74, 1, 0.74, 0.26, 0] as const;
/** How wide a berm lies, as a share of its bound's width, and how high, as a share of its piece's height. */
export const BERM_SECTION = { wide: 1.2, low: 0.7 } as const;
/** Over this length (world units) a run's ends come down to nothing and narrow. */
const END_EASE = 0.035;
/** Along a berm its outline is cut every this far (world units), so its crest can wander. */
const ALONG_STEP = 0.008;

/** A point of a run's middle line, with the berm's half width and height there. */
interface Spine {
  x: number;
  z: number;
  half: number;
  height: number;
}

/** The middle lines of a field's runs of berm, from its pieces (one after another within a run). */
export function bermSpines(pieces: readonly EdgePiece[]): Spine[][] {
  const runs = new Map<number, EdgePiece[]>();
  for (const p of pieces) runs.set(p.run, [...(runs.get(p.run) ?? []), p]);
  const out: Spine[][] = [];
  for (const run of runs.values()) {
    const line: Spine[] = [];
    run.forEach((p, i) => {
      const ux = Math.cos(-p.rotation) * (p.length / 2);
      const uz = Math.sin(-p.rotation) * (p.length / 2);
      const h = p.height * BERM_HEIGHT;
      if (i === 0) line.push({ x: p.x - ux, z: p.y - uz, half: p.width / 2, height: h });
      else {
        // The point two pieces share: their width and height between them.
        const last = line[line.length - 1] as Spine;
        last.half = (last.half + p.width / 2) / 2;
        last.height = (last.height + h) / 2;
      }
      line.push({ x: p.x + ux, z: p.y + uz, half: p.width / 2, height: h });
    });
    out.push(line);
  }
  return out;
}

/**
 * One field's berm as a mesh in world coordinates less `origin` (so it can be placed there): its
 * height read from `ground` under each vertex. Null when it has no runs.
 */
export function bermGeometry(pieces: readonly EdgePiece[], ground: (x: number, z: number) => number, origin: { x: number; z: number }, seed: number): BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const earth = tone('soil', 'base').lerp(tone('earth', 'base'), 0.4);
  const grassDark = tone('meadow', 'base');
  const grassLight = tone('meadow', 'light');
  const dry = tone('hill', 'base');
  const g2 = new Color();
  const c = new Color();
  for (const line of bermSpines(pieces)) {
    // Cut the line finely, with its total length, so the ends can be eased.
    const pts: Spine[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i] as Spine;
      const b = line[i + 1] as Spine;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / ALONG_STEP));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        // Smoothly between the pieces' heights (a cosine ease), so no step shows where two meet.
        const e = (1 - Math.cos(Math.PI * t)) / 2;
        pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, half: a.half + (b.half - a.half) * e, height: a.height + (b.height - a.height) * e });
      }
    }
    pts.push(line[line.length - 1] as Spine);
    if (pts.length < 2) continue;
    const along: number[] = [0];
    for (let i = 1; i < pts.length; i++) along.push((along[i - 1] as number) + Math.hypot((pts[i] as Spine).x - (pts[i - 1] as Spine).x, (pts[i] as Spine).z - (pts[i - 1] as Spine).z));
    const total = along[along.length - 1] as number;
    const base = pos.length / 3;
    pts.forEach((p, i) => {
      const prev = pts[Math.max(0, i - 1)] as Spine;
      const next = pts[Math.min(pts.length - 1, i + 1)] as Spine;
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const s = along[i] as number;
      const end = Math.min(1, Math.min(s, total - s) / END_EASE);
      const ease = end * end * (3 - 2 * end);
      // The crest wanders in height and a little to either side; lumps of earth and tufts of grass.
      const lump = 0.7 + 0.6 * valueNoise(p.x * 40, p.z * 40, seed);
      const sway = (valueNoise(p.x * 25, p.z * 25, seed + 3) - 0.5) * 0.4;
      const half = BERM_SECTION.wide * p.half * (0.55 + 0.45 * ease) * (0.85 + 0.3 * valueNoise(p.x * 30, p.z * 30, seed + 5));
      const h = BERM_SECTION.low * p.height * ease * lump;
      // Along its length the grass is broken: where this is low, the earth shows through.
      const worn = valueNoise(p.x * 16, p.z * 16, seed + 17) * 0.7 + valueNoise(p.x * 55, p.z * 55, seed + 19) * 0.3;
      ACROSS.forEach((a, j) => {
        const off = (a + (RISE[j] as number) * sway) * half;
        const x = p.x + nx * off;
        const z = p.z + nz * off;
        const r = RISE[j] as number;
        // At the foot the berm sinks a little into the land, so no seam shows on a slope.
        pos.push(x - origin.x, ground(x, z) + h * r - (r === 0 ? 0.002 : 0), z - origin.z);
        // Earth at the foot and where the grass is worn, the meadow's grass lighter and darker in
        // tufts over the rest, dry tufts here and there.
        const g = valueNoise(x * 140, z * 140, seed + 7) * 0.6 + valueNoise(x * 35, z * 35, seed + 11) * 0.4;
        const cover = Math.max(0, Math.min(1, 0.35 + r * 0.5 + (worn - 0.45) * 2.2 + (g - 0.5) * 0.9));
        g2.copy(grassDark).lerp(grassLight, valueNoise(x * 70, z * 70, seed + 21));
        c.copy(earth)
          .lerp(g2, cover)
          .lerp(dry, Math.max(0, valueNoise(x * 22, z * 22, seed + 9) - 0.5) * 1.1)
          .multiplyScalar(0.9 + 0.2 * valueNoise(x * 90, z * 90, seed + 13));
        col.push(c.r, c.g, c.b);
      });
      if (i > 0) {
        const o = base + (i - 1) * ACROSS.length;
        for (let j = 0; j + 1 < ACROSS.length; j++) {
          const a = o + j;
          const b = o + j + 1;
          const d = a + ACROSS.length;
          const e = b + ACROSS.length;
          index.push(a, d, b, b, d, e);
        }
      }
    });
  }
  if (index.length === 0) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Each triangle wound so it faces up: flip any that face down.
  const p = g.getAttribute('position');
  const ix = g.getIndex();
  if (ix) {
    for (let t = 0; t < ix.count; t += 3) {
      const a = ix.getX(t);
      const b = ix.getX(t + 1);
      const d = ix.getX(t + 2);
      const ux = p.getX(b) - p.getX(a);
      const uz = p.getZ(b) - p.getZ(a);
      const vx = p.getX(d) - p.getX(a);
      const vz = p.getZ(d) - p.getZ(a);
      // The y of (b − a) × (d − a) is positive for a face whose front (counter-clockwise) looks up.
      if (uz * vx - ux * vz < 0) {
        ix.setX(t + 1, d);
        ix.setX(t + 2, b);
      }
    }
    g.computeVertexNormals();
  }
  return g;
}
